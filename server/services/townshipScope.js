/**
 * HSE-R04-P05/P06 WP-A：W-12 乡镇数据范围服务端裁决（fail-closed）
 *
 * P05 旧接口（逐字节保持兼容，不增删返回键、不改错误码）：
 * - resolveTownQueryScope(actor, queryTownshipCode)：特权全量/显式过滤，非特权强制 SELF，actor 缺失抛 403。
 * - assertRecordInScope(actor, record)：详情归属校验（非特权仅本人记录）。
 *
 * P06 新增映射感知接口（在显式传入可信唯一映射解析器后启用 MAPPED）：
 * - resolveTownQueryScopeWithMapping(actor, queryTownshipCode, mappingResolver, options)
 *   四态裁决：
 *     UNBOUND    ：actor / employeeId 缺失或非法 → selfEmployeeId=null, townshipCode=null，附 httpStatus=403 /
 *                  errorCode='TOWNSHIP_SCOPE_UNBOUND'；调用方必须立即配合 assertTownQueryScopeAllowed(scope) 抛 403，
 *                  严禁将 {selfEmployeeId:null, townshipCode:null} 直接传给 Repository（会退化为全表查询！）。
 *     PRIVILEGED ：admin / hse_manager → 全量或客户端显式 townshipCode 过滤，不查映射表。
 *     MAPPED     ：非特权且角色允许 MAPPED（options.mappableRoles 可限定角色集）且解析到唯一有效
 *                  approved/active 未过期映射 → selfEmployeeId=null, townshipCode=映射乡镇；
 *                  客户端 queryTownshipCode 一律忽略（不作为授权依据）。
 *     SELF       ：其余非特权（无映射/映射冲突/未审核/离职/缺表/resolver 异常/角色不在 mappableRoles 内）
 *                  → 强制 selfEmployeeId=actor.employeeId, townshipCode=null，忽略客户端乡镇参数。
 * - assertRecordInScope(actor, record, scope) 可选第 3 参传入上述裁决结果：
 *     UNBOUND → 403 TOWNSHIP_SCOPE_UNBOUND；PRIVILEGED → 放行；
 *     MAPPED → 记录 township_code（或 townshipCode）必须与 scope.townshipCode 相等，缺失或不一致一律 403
 *              TOWNSHIP_SCOPE_FORBIDDEN（无乡镇字段绝不回退按人放行）；
 *     SELF → 沿用本人归属校验。
 *
 * 特权角色来源：req.actor.role 由 mobileAuthGuard 从 JWT（authMiddleware 验签）注入，客户端无法伪造；
 * 不修改 JWT 基础设施。authMiddleware 每请求实时查 users 表校验 is_active 并以库内最新 role 覆盖 JWT 快照角色；
 * 映射/离职/解绑状态同样由每次请求实时查询裁决，不依赖 JWT 内快照。
 */
'use strict';

const failClosedObs = require('./failClosedObservability');

const PRIVILEGED_ROLES = ['admin', 'hse_manager'];

const IDENTITY_STATES = Object.freeze({
  SELF: 'SELF',
  MAPPED: 'MAPPED',
  UNBOUND: 'UNBOUND',
  PRIVILEGED: 'PRIVILEGED',
});

class TownshipScopeError extends Error {
  constructor(code, httpStatus, message) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function isPrivileged(actor) {
  return Boolean(actor) && PRIVILEGED_ROLES.includes(actor.role);
}

function isPositiveEmployeeId(value) {
  if (value == null || value === '' || typeof value === 'boolean') return false;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0;
}

/**
 * P05 旧接口：列表查询的乡镇范围裁决（签名与返回键保持不变）。
 * @returns {{ selfEmployeeId: number|null, townshipCode: string|null }}
 */
function resolveTownQueryScope(actor, queryTownshipCode) {
  if (!actor || actor.employeeId == null) {
    throw new TownshipScopeError('TOWNSHIP_SCOPE_UNRESOLVED', 403, '身份缺少可裁决的数据范围（fail-closed）');
  }
  if (isPrivileged(actor)) {
    return { selfEmployeeId: null, townshipCode: queryTownshipCode || null };
  }
  return { selfEmployeeId: actor.employeeId, townshipCode: null };
}

/**
 * 详情/单条记录的乡镇范围校验。第 3 参 options 省略时与 P05 行为完全一致。
 */
function assertRecordInScope(actor, record, options) {
  if (options && typeof options.identityState === 'string' && options.identityState !== '') {
    const state = options.identityState;
    if (state === IDENTITY_STATES.UNBOUND) {
      throw new TownshipScopeError('TOWNSHIP_SCOPE_UNBOUND', 403, '身份未绑定员工或范围未裁决（fail-closed）');
    }
    if (state === IDENTITY_STATES.PRIVILEGED || isPrivileged(actor)) return;
    if (!record) return; // 404 由调用方处理
    if (state === IDENTITY_STATES.MAPPED) {
      const scopeTown = typeof options.townshipCode === 'string' ? options.townshipCode.trim() : '';
      const recRaw = record.township_code != null ? record.township_code : record.townshipCode;
      const recTown = recRaw != null ? String(recRaw).trim() : '';
      if (!scopeTown || !recTown || recTown !== scopeTown) {
        throw new TownshipScopeError('TOWNSHIP_SCOPE_FORBIDDEN', 403, '记录不在授权乡镇范围内或缺少乡镇归属字段');
      }
      return;
    }
    if (state !== IDENTITY_STATES.SELF) {
      throw new TownshipScopeError('TOWNSHIP_SCOPE_FORBIDDEN', 403, '未知身份范围状态（fail-closed）');
    }
    // SELF：落入下方本人归属校验
  }

  if (!record) return; // 404 由调用方处理
  if (isPrivileged(actor)) return;
  if (!actor || actor.employeeId == null) {
    throw new TownshipScopeError('TOWNSHIP_SCOPE_UNRESOLVED', 403, '身份缺少可裁决的数据范围（fail-closed）');
  }
  const ownerIds = [record.inspector_employee_id, record.violator_employee_id]
    .filter((v) => v != null)
    .map(Number);
  if (ownerIds.length === 0 || !ownerIds.includes(Number(actor.employeeId))) {
    throw new TownshipScopeError('TOWNSHIP_SCOPE_FORBIDDEN', 403, '无权访问该乡镇/他人数据');
  }
}

/**
 * 立即将 UNBOUND 裁决结果转为 403 异常，防止 {selfEmployeeId:null, townshipCode:null} 被误传给查询构造器退化为全量查询。
 */
function assertTownQueryScopeAllowed(scope) {
  if (!scope || typeof scope !== 'object' || scope.identityState === IDENTITY_STATES.UNBOUND) {
    throw new TownshipScopeError('TOWNSHIP_SCOPE_UNBOUND', 403, '身份未绑定员工或范围未裁决（fail-closed）');
  }
  return scope;
}

async function invokeMappingResolver(mappingResolver, employeeId, options) {
  const callOpts = { asOfDate: options.asOfDate };
  try {
    if (mappingResolver == null) {
      const orgMapping = require('./orgMapping');
      return await orgMapping.resolveEmployeeTownship(employeeId, {
        db: options.db,
        asOfDate: options.asOfDate,
        logger: options.logger,
        source: options.source,
        requestId: options.requestId,
      });
    }
    if (typeof mappingResolver === 'function') {
      return await mappingResolver(employeeId, callOpts);
    }
    if (typeof mappingResolver.resolveMapping === 'function') {
      return await mappingResolver.resolveMapping(employeeId, callOpts);
    }
    if (typeof mappingResolver.resolveEmployeeTownship === 'function') {
      return await mappingResolver.resolveEmployeeTownship(employeeId, { ...callOpts, db: options.db });
    }
    return null;
  } catch (err) {
    failClosedObs.emitFailClosedLog({
      component: 'township_scope',
      operation: 'invoke_mapping_resolver',
      errorCode: 'TOWNSHIP_SCOPE_RESOLVER_ERROR',
      outcome: 'query_failed',
      failureCategory: failClosedObs.classifyFailureCategory(err),
      sqlState: failClosedObs.extractSqlState(err),
      level: 'warn',
      source: options.source,
      logger: options.logger,
      requestId: options.requestId,
    });
    // 解析器异常一律 fail-closed 当作无映射（SELF），绝不抛出导致 500 或默认乡镇
    return null;
  }
}

function normalizeValidMapping(mapping, employeeId) {
  if (!mapping || typeof mapping !== 'object') return null;
  if (mapping.employeeId != null && Number(mapping.employeeId) !== employeeId) return null;
  if (mapping.employmentStatus != null && mapping.employmentStatus !== 'active') return null;
  if (mapping.reviewStatus != null && mapping.reviewStatus !== 'approved') return null;
  if (mapping.recordStatus != null && mapping.recordStatus !== 'active') return null;
  if (typeof mapping.townshipCode !== 'string') return null;
  const code = mapping.townshipCode.trim();
  if (!code || code.length > 64) return null;
  return code;
}

/**
 * P06 映射感知乡镇范围裁决（四态：UNBOUND / PRIVILEGED / MAPPED / SELF）。
 * @param {object|null} actor req.actor（至少含 employeeId、role）
 * @param {string|undefined} queryTownshipCode 客户端传入的乡镇参数（非特权一律不作为授权依据）
 * @param {function|object|null} [mappingResolver] 函数 (employeeId, {asOfDate}) => mapping|null，或含 resolveMapping/resolveEmployeeTownship 方法的对象
 * @param {object} [options]
 * @param {string[]} [options.mappableRoles] 允许进入 MAPPED 的角色白名单（不传=所有非特权角色按映射裁决；传数组则不在其中的角色直接 SELF 且不查映射）
 * @param {string} [options.asOfDate] 业务裁决基准日 YYYY-MM-DD（默认当天；主要供历史时点重放/审计与测试）
 * @param {object} [options.db] 默认 resolver 使用的 pg Pool/Client（仅未传 mappingResolver 时生效）
 */
async function resolveTownQueryScopeWithMapping(actor, queryTownshipCode, mappingResolver, options = {}) {
  const opts = options || {};
  if (!actor || !isPositiveEmployeeId(actor.employeeId)) {
    return {
      identityState: IDENTITY_STATES.UNBOUND,
      selfEmployeeId: null,
      townshipCode: null,
      httpStatus: 403,
      errorCode: 'TOWNSHIP_SCOPE_UNBOUND',
      reason: 'ACTOR_OR_EMPLOYEE_MISSING',
    };
  }

  const employeeId = Number(actor.employeeId);

  if (isPrivileged(actor)) {
    return {
      identityState: IDENTITY_STATES.PRIVILEGED,
      selfEmployeeId: null,
      townshipCode: queryTownshipCode || null,
      reason: 'PRIVILEGED_ROLE',
    };
  }

  if (Array.isArray(opts.mappableRoles) && !opts.mappableRoles.includes(actor.role)) {
    return {
      identityState: IDENTITY_STATES.SELF,
      selfEmployeeId: employeeId,
      townshipCode: null,
      reason: 'ROLE_NOT_MAPPABLE',
    };
  }

  const mapping = await invokeMappingResolver(mappingResolver, employeeId, opts);
  const townshipCode = normalizeValidMapping(mapping, employeeId);

  if (townshipCode) {
    return {
      identityState: IDENTITY_STATES.MAPPED,
      selfEmployeeId: null,
      townshipCode,
      reason: 'UNIQUE_ACTIVE_MAPPING',
    };
  }

  failClosedObs.emitFailClosedLog({
    component: 'township_scope',
    operation: 'resolve_town_query_scope',
    errorCode: 'TOWNSHIP_SCOPE_MAPPING_UNAVAILABLE',
    outcome: 'degraded_to_self',
    failureCategory: 'data_mapping',
    level: 'warn',
    source: opts.source,
    logger: opts.logger,
    requestId: opts.requestId,
  });

  return {
    identityState: IDENTITY_STATES.SELF,
    selfEmployeeId: employeeId,
    townshipCode: null,
    reason: 'MAPPING_UNAVAILABLE',
  };
}

module.exports = {
  PRIVILEGED_ROLES,
  IDENTITY_STATES,
  TownshipScopeError,
  isPrivileged,
  resolveTownQueryScope,
  assertRecordInScope,
  assertTownQueryScopeAllowed,
  resolveTownQueryScopeWithMapping,
};
