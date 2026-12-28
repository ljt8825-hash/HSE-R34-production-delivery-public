/**
 * HSE-R05 WP-B：业务写路由契约与独立守卫（不依赖 routeRbac 矩阵预置即可独立运行）。
 *
 * 导出契约数组：
 * - MOBILE_BIZ_WRITE_ROUTES：移动端全部写端点（area='mobile', method='POST'|'PUT', operation='write'）
 * - PC_BIZ_WRITE_ROUTES：PC 端全部写端点（area='hse', method='POST'|'PUT', operation='write'）
 * - BIZ_WRITE_ROUTE_CONTRACT：上述两数组合并数组，携带非枚举属性 disabledErrorCode='WRITE_ENDPOINT_BLOCKED'
 *   与非枚举属性 readRoutes（只读路由契约，供 Integration Owner 一并登记到矩阵）。
 * - ALL_BIZ_ROUTE_CONTRACT / BIZ_READ_ROUTE_CONTRACT：全量（写+读）与仅读契约。
 *
 * 集成说明：
 * - Integration Owner 可将 ALL_BIZ_ROUTE_CONTRACT（含只读）或 BIZ_WRITE_ROUTE_CONTRACT（仅写）+ readRoutes
 *   以 `{ ...entry, mounted: true }` 写入 routeRbac.ROUTE_RBAC_MATRIX / PC_ROUTE_RBAC_MATRIX（routeKey 全局唯一）。
 * - 若挂在 apiPermissionGuard 之后，需将 contract 中已启用的路由从 BLOCKED_WRITE_MATRIX 硬阻断中按开关放行
 *   （BLOCKED_WRITE_MATRIX 项在开关 OFF 时仍优先返回 403 WRITE_ENDPOINT_BLOCKED）。
 * - 本模块加载期【不】读取 routeRbac.UNIFIED_PERMISSION_MAP（保持 f23a305 延迟初始化语义），请求时才读取。
 */
'use strict';

const { isFeatureEnabled } = require('../services/bizWrite/featureFlags');

const FORMAL_CODE_RE = /^[a-z][a-z0-9-]*(?::[a-z0-9-]+)+$/;
const DISABLED_ERROR_CODE = 'WRITE_ENDPOINT_BLOCKED';

const PRIVILEGED_ROLES = Object.freeze(['admin', 'hse_manager']);
const PATROL_SUBMIT_ROLES = Object.freeze([
  'admin', 'hse_manager', 'township_manager', 'manager', 'production', 'grid_inspector',
]);
const PATROL_VIEW_ROLES = Object.freeze([
  'admin', 'hse_manager', 'production', 'group_admin', 'township_manager', 'manager', 'grid_inspector',
]);
const SELF_SERVICE_ROLES = Object.freeze([
  'system_admin', 'admin', 'hse_manager', 'township_manager', 'manager',
  'production', 'grid_inspector', 'group_admin', 'viewer',
]);
const HAZARD_REPORT_ROLES = Object.freeze(['admin', 'hse_manager', 'township_manager', 'manager']);
const HAZARD_RECTIFY_ROLES = Object.freeze([
  'admin', 'hse_manager', 'township_manager', 'manager', 'production', 'grid_inspector',
]);
const ADMIN_ONLY_ROLES = Object.freeze(['admin']);

function entry(spec) {
  const isWrite = spec.method === 'POST' || spec.method === 'PUT';
  const item = {
    area: spec.area,
    method: spec.method,
    path: spec.path,
    routeKey: spec.routeKey,
    permission: spec.permission,
    roles: Object.freeze(spec.roles.slice()),
    scope: spec.scope,
    featureFlag: spec.featureFlag || null,
    pendingDecision: spec.pendingDecision || null,
    operation: isWrite ? 'write' : 'read',
  };
  if (isWrite) item.disabledErrorCode = DISABLED_ERROR_CODE;
  return Object.freeze(item);
}

const ALL_BIZ_ROUTE_CONTRACT = Object.freeze([
  // ── 移动端写路由 ──
  entry({
    area: 'mobile', method: 'POST', path: '/patrol/records', routeKey: 'bizWrite/mobile/patrolCreate',
    permission: 'hse:mobile:patrol:submit', roles: PATROL_SUBMIT_ROLES,
    scope: 'TOWNSHIP_SCOPE_RESOLVED_SELF_TOWN', featureFlag: 'HSE_WRITE_PATROL_ENABLED', pendingDecision: 'C-03/C-06/C-07',
  }),
  entry({
    area: 'mobile', method: 'PUT', path: '/patrol/records/:id', routeKey: 'bizWrite/mobile/patrolUpdate',
    permission: 'hse:mobile:patrol:submit', roles: PATROL_SUBMIT_ROLES,
    scope: 'PRIVILEGED_ALL_OR_SELF_OWNER', featureFlag: 'HSE_WRITE_PATROL_ENABLED', pendingDecision: 'C-03/C-06/C-07',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/patrol/records/:id/review', routeKey: 'bizWrite/mobile/patrolReview',
    permission: 'hse:mobile:patrol:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: 'HSE_WRITE_PATROL_ENABLED', pendingDecision: 'C-03',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/hazard/report', routeKey: 'bizWrite/mobile/hazardReport',
    permission: 'hse:mobile:hazard:report', roles: HAZARD_REPORT_ROLES,
    scope: 'REPORTER_SELF_MASTER_GATED', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-05/C-07/HAZARD_MASTER',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/hazard/:id/assign', routeKey: 'bizWrite/mobile/hazardAssign',
    permission: 'hse:mobile:hazard:assign', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS_MASTER_GATED', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/C-07/HAZARD_MASTER',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/hazard/:id/rectify', routeKey: 'bizWrite/mobile/hazardRectify',
    permission: 'hse:mobile:hazard:rectify', roles: HAZARD_RECTIFY_ROLES,
    scope: 'ASSIGNEE_OR_PRIVILEGED_MASTER_GATED', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/C-07/HAZARD_MASTER',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/hazard/:id/review', routeKey: 'bizWrite/mobile/hazardReview',
    permission: 'hse:mobile:hazard:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS_MASTER_GATED', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/C-07/HAZARD_MASTER',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/training/activities/:id/review', routeKey: 'bizWrite/mobile/trainingActivityReview',
    permission: 'hse:mobile:activity:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: 'HSE_WRITE_TRAINING_REVIEW_ENABLED', pendingDecision: 'C-03',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/three-violations', routeKey: 'bizWrite/mobile/threeViolationCreate',
    permission: 'hse:site:violations:create', roles: ADMIN_ONLY_ROLES,
    scope: 'SCOPE_TOWNSHIP_WRITE_SERVER_CREATOR', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED', pendingDecision: 'C-03/C-06/C-07/VEHICLE_MASTER',
  }),
  entry({
    area: 'mobile', method: 'PUT', path: '/three-violations/:id', routeKey: 'bizWrite/mobile/threeViolationUpdate',
    permission: 'hse:site:violations:update', roles: ADMIN_ONLY_ROLES,
    scope: 'PENDING_REVIEW_ROWS', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED', pendingDecision: 'C-03/C-06/C-07/VEHICLE_MASTER',
  }),
  entry({
    area: 'mobile', method: 'POST', path: '/three-violations/:id/review', routeKey: 'bizWrite/mobile/threeViolationReview',
    permission: 'hse:site:violations:update', roles: ADMIN_ONLY_ROLES,
    scope: 'PENDING_REVIEW_ROWS', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED', pendingDecision: 'C-03/C-06/C-07',
  }),
  entry({
    area: 'mobile', method: 'PUT', path: '/me/profile', routeKey: 'bizWrite/mobile/profileUpdate',
    permission: 'hse:mobile:profile:view', roles: SELF_SERVICE_ROLES,
    scope: 'SELF_NON_IDENTITY_FIELDS', featureFlag: null, pendingDecision: null,
  }),
  // 移动端只读
  entry({
    area: 'mobile', method: 'GET', path: '/patrol/records/:id', routeKey: 'bizWrite/mobile/patrolDetail',
    permission: 'hse:mobile:patrol:view', roles: PATROL_VIEW_ROLES,
    scope: 'PRIVILEGED_ALL_ELSE_SELF', featureFlag: null, pendingDecision: null,
  }),
  entry({
    area: 'mobile', method: 'GET', path: '/attachments/:id/content', routeKey: 'bizWrite/mobile/attachmentContent',
    permission: 'hse:mobile:attachment:view', roles: SELF_SERVICE_ROLES,
    scope: 'ATTACHMENT_ACL_IN_SERVICE', featureFlag: null, pendingDecision: null,
  }),

  // ── PC 端写路由（与移动端共用 bizWriteService 同一服务函数） ──
  entry({
    area: 'hse', method: 'POST', path: '/training/activities/:id/review', routeKey: 'bizWrite/hse/trainingActivityReview',
    permission: 'hse:mobile:activity:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: 'HSE_WRITE_TRAINING_REVIEW_ENABLED', pendingDecision: 'C-03',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/patrol/records/:id/review', routeKey: 'bizWrite/hse/patrolReview',
    permission: 'hse:mobile:patrol:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: 'HSE_WRITE_PATROL_ENABLED', pendingDecision: 'C-03',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/report', routeKey: 'bizWrite/hse/hazardReport',
    permission: 'hse:hazard:create', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_REPORT_STAFF_SCOPE', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/assign', routeKey: 'bizWrite/hse/hazardAssign',
    permission: 'hse:hazard:update', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_ASSIGN', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/rectify', routeKey: 'bizWrite/hse/hazardRectify',
    permission: 'hse:hazard:update', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_WITH_AUDITED_OVERRIDE', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/C-05/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/review', routeKey: 'bizWrite/hse/hazardReview',
    permission: 'hse:hazard:review', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_REVIEW', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/HAZARD_MASTER',
  }),
  // R29：PC 剩余隐患写操作统一接入同一 PG 服务（编辑 / 软删除 / 附件绑定 / 附件软删除）
  entry({
    area: 'hse', method: 'PUT', path: '/hazard/:id', routeKey: 'bizWrite/hse/hazardUpdate',
    permission: 'hse:hazard:update', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_EDIT', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/delete', routeKey: 'bizWrite/hse/hazardDelete',
    permission: 'hse:hazard:delete', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_SOFT_DELETE', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/attachments', routeKey: 'bizWrite/hse/hazardAttachmentUpload',
    permission: 'hse:hazard:create', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_ATTACHMENT_BIND', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/hazard/:id/attachments/:aid/delete', routeKey: 'bizWrite/hse/hazardAttachmentDelete',
    permission: 'hse:hazard:delete', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_HAZARD_ATTACHMENT_SOFT_DELETE', featureFlag: 'HSE_HAZARD_WRITE_ENABLED', pendingDecision: 'C-03/HAZARD_MASTER',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/three-violations', routeKey: 'bizWrite/hse/threeViolationCreate',
    permission: 'hse:site:update', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_THREE_VIOLATION_CREATE', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED', pendingDecision: 'C-03/C-06/C-07',
  }),
  entry({
    area: 'hse', method: 'POST', path: '/three-violations/:id/review', routeKey: 'bizWrite/hse/threeViolationReview',
    permission: 'hse:site:update', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_THREE_VIOLATION_REVIEW', featureFlag: 'HSE_WRITE_THREE_VIOLATION_ENABLED', pendingDecision: 'C-03/C-06',
  }),
  // PC 端只读（不受写开关限制）
  entry({
    area: 'hse', method: 'GET', path: '/stats/overview', routeKey: 'bizWrite/hse/statsOverview',
    permission: 'hse:overview:view', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: null, pendingDecision: null,
  }),
  entry({
    area: 'hse', method: 'GET', path: '/patrol/records/:id', routeKey: 'bizWrite/hse/patrolDetail',
    permission: 'hse:site:grid:view', roles: PRIVILEGED_ROLES,
    scope: 'PRIVILEGED_ALL_ROWS', featureFlag: null, pendingDecision: null,
  }),
]);

const MOBILE_BIZ_WRITE_ROUTES = Object.freeze(ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.area === 'mobile' && e.operation === 'write'));
const PC_BIZ_WRITE_ROUTES = Object.freeze(ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.area === 'hse' && e.operation === 'write'));
const BIZ_READ_ROUTE_CONTRACT = Object.freeze(ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.operation === 'read'));

const BIZ_WRITE_ROUTE_CONTRACT = [...MOBILE_BIZ_WRITE_ROUTES, ...PC_BIZ_WRITE_ROUTES];
Object.defineProperty(BIZ_WRITE_ROUTE_CONTRACT, 'disabledErrorCode', {
  value: DISABLED_ERROR_CODE, enumerable: false, writable: false, configurable: false,
});
Object.defineProperty(BIZ_WRITE_ROUTE_CONTRACT, 'readRoutes', {
  value: BIZ_READ_ROUTE_CONTRACT, enumerable: false, writable: false, configurable: false,
});
Object.freeze(BIZ_WRITE_ROUTE_CONTRACT);

function getContractEntry(area, method, path) {
  const m = String(method || '').toUpperCase();
  return ALL_BIZ_ROUTE_CONTRACT.find((e) => e.area === area && e.method === m && e.path === path) || null;
}

function hasPermissionCode(role, permission, unifiedMap) {
  const perms = unifiedMap && Object.prototype.hasOwnProperty.call(unifiedMap, role)
    ? unifiedMap[role]
    : null;
  if (!Array.isArray(perms)) return false;
  return perms.includes('*') || perms.includes(permission);
}

function evaluateBizWriteAccess(entryObj, req, { env = process.env, unifiedMap = null } = {}) {
  const user = req && req.user && typeof req.user === 'object' ? req.user : null;
  if (!user || user.id == null) {
    return {
      allowed: false,
      status: 401,
      body: { ok: false, success: false, code: 401, errorCode: 'AUTH_REQUIRED', message: '请先登录' },
    };
  }

  if (entryObj.featureFlag && !isFeatureEnabled(entryObj.featureFlag, env)) {
    return {
      allowed: false,
      status: 403,
      body: {
        ok: false,
        success: false,
        code: 403,
        errorCode: DISABLED_ERROR_CODE,
        disabledErrorCode: DISABLED_ERROR_CODE,
        reason: 'WRITE_FEATURE_DISABLED',
        featureFlag: entryObj.featureFlag,
        message: `该业务写接口功能开关未开启（${entryObj.featureFlag}，fail-closed）`,
      },
    };
  }

  const actor = req.actor && typeof req.actor === 'object' ? req.actor : null;
  const userRole = typeof user.role === 'string' && user.role ? user.role : null;
  const actorRole = actor && typeof actor.role === 'string' && actor.role ? actor.role : null;
  if (userRole && actorRole && userRole !== actorRole) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '身份角色上下文不一致' },
    };
  }
  if (actor && actor.userId != null && Number(user.id) !== Number(actor.userId)) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '身份主体上下文不一致' },
    };
  }

  const role = userRole || actorRole;
  let map = unifiedMap;
  if (!map) {
    try {
      map = require('./routeRbac').UNIFIED_PERMISSION_MAP;
    } catch (_e) {
      map = null;
    }
  }

  if (!role || !entryObj.roles.includes(role)) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '当前角色无权访问该接口' },
    };
  }
  if (!map || !Object.prototype.hasOwnProperty.call(map, role) || !hasPermissionCode(role, entryObj.permission, map)) {
    return {
      allowed: false,
      status: 403,
      body: { ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '当前角色缺少访问该接口所需权限' },
    };
  }

  return { allowed: true, status: 200, body: null };
}

function createBizWriteGuard(entryObj, { getDbPool, env } = {}) {
  if (!entryObj || !entryObj.routeKey) {
    throw new Error('createBizWriteGuard 缺少有效 route contract entry');
  }
  return async function bizWriteRouteGuard(req, res, next) {
    try {
      const activeEnv = env || process.env;
      const decision = evaluateBizWriteAccess(entryObj, req, { env: activeEnv });
      if (!decision.allowed) {
        return res.status(decision.status).json(decision.body);
      }

      if (entryObj.featureFlag === 'HSE_HAZARD_WRITE_ENABLED') {
        const { getApprovedHazardTable } = require('../services/bizWriteService');
        const pool = typeof getDbPool === 'function' ? getDbPool() : getDbPool;
        try {
          await getApprovedHazardTable(pool, activeEnv);
        } catch (e) {
          const status = e && e.httpStatus ? e.httpStatus : 403;
          return res.status(status).json({
            ok: false,
            success: false,
            code: status,
            errorCode: 'HAZARD_MASTER_NOT_APPROVED',
            featureFlag: 'HSE_HAZARD_WRITE_ENABLED',
            message: (e && e.message) || '隐患正式主表未获批准或不可用',
          });
        }
      }

      return next();
    } catch (_err) {
      return res.status(403).json({
        ok: false,
        success: false,
        code: 403,
        errorCode: 'ROLE_NOT_PERMITTED',
        message: '权限校验未通过（fail-closed）',
      });
    }
  };
}

function validateBizWriteRouteContract() {
  const routeRbac = require('./routeRbac');
  const unifiedMap = routeRbac.UNIFIED_PERMISSION_MAP;
  const validRoles = Object.keys(unifiedMap);
  const errors = [];
  const seenKeys = { mobile: new Set(), hse: new Set() };
  const seenGlobalRouteKeys = new Set();
  const seenMobileMethodPaths = new Set();

  for (const e of ALL_BIZ_ROUTE_CONTRACT) {
    const label = `${e.area}:${e.method} ${e.path}`;
    if (e.area !== 'mobile' && e.area !== 'hse') errors.push(`${label} area 非法`);
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(e.method)) errors.push(`${label} method 非法`);
    if (typeof e.path !== 'string' || !e.path.startsWith('/')) errors.push(`${label} path 非法`);
    if (typeof e.routeKey !== 'string' || !e.routeKey) errors.push(`${label} routeKey 缺失`);
    if (seenGlobalRouteKeys.has(e.routeKey)) errors.push(`${label} routeKey 全局重复: ${e.routeKey}`);
    seenGlobalRouteKeys.add(e.routeKey);
    if (seenKeys[e.area] && seenKeys[e.area].has(e.routeKey)) errors.push(`${label} routeKey 域内重复: ${e.routeKey}`);
    if (seenKeys[e.area]) seenKeys[e.area].add(e.routeKey);
    if (e.area === 'mobile' && (e.method === 'POST' || e.method === 'PUT')) {
      const mp = `${e.method} ${e.path}`;
      if (seenMobileMethodPaths.has(mp)) errors.push(`${label} 写路径重复`);
      seenMobileMethodPaths.add(mp);
    }

    if (e.area === 'mobile' && e.operation === 'write' && e.method !== 'POST' && e.method !== 'PUT') {
      errors.push(`${label} 写契约 method 非 POST/PUT`);
    }
    if (typeof e.permission !== 'string' || !FORMAL_CODE_RE.test(e.permission)) {
      errors.push(`${label} permission 非正式权限码: ${e.permission}`);
    }
    if (!Array.isArray(e.roles) || e.roles.length === 0) {
      errors.push(`${label} roles 为空`);
    } else {
      for (const r of e.roles) {
        if (!validRoles.includes(r)) {
          errors.push(`${label} 含未知角色 ${r}`);
        } else if (!hasPermissionCode(r, e.permission, unifiedMap)) {
          errors.push(`${label} 角色 ${r} 在 UNIFIED_PERMISSION_MAP 中不具备权限码 ${e.permission}`);
        }
      }
    }
    if (typeof e.scope !== 'string' || !e.scope || e.scope === 'ALL_AUTHENTICATED') {
      errors.push(`${label} scope 含糊或非法`);
    }
    if (e.featureFlag !== null && !/^HSE_[A-Z0-9_]+_ENABLED$/.test(e.featureFlag)) {
      errors.push(`${label} featureFlag 命名非法: ${e.featureFlag}`);
    }
  }

  if (BIZ_WRITE_ROUTE_CONTRACT.disabledErrorCode !== DISABLED_ERROR_CODE) {
    errors.push('BIZ_WRITE_ROUTE_CONTRACT.disabledErrorCode 非 WRITE_ENDPOINT_BLOCKED');
  }
  for (const e of BIZ_WRITE_ROUTE_CONTRACT) {
    if (e.operation !== 'write' || e.disabledErrorCode !== DISABLED_ERROR_CODE || (e.method !== 'POST' && e.method !== 'PUT')) {
      errors.push(`BIZ_WRITE_ROUTE_CONTRACT 含非标准写项: ${e.routeKey}`);
    }
  }

  const mergedMobile = { ...routeRbac.ROUTE_RBAC_MATRIX };
  const mergedPc = { ...routeRbac.PC_ROUTE_RBAC_MATRIX };
  for (const e of ALL_BIZ_ROUTE_CONTRACT) {
    const target = e.area === 'mobile' ? mergedMobile : mergedPc;
    if (Object.prototype.hasOwnProperty.call(target, e.routeKey)) {
      errors.push(`routeKey 覆盖既有矩阵键: ${e.area}/${e.routeKey}`);
    }
    target[e.routeKey] = {
      area: e.area, method: e.method, path: e.path, operation: e.operation,
      mounted: true, permission: e.permission, roles: e.roles.slice(), scope: e.scope,
    };
  }

  for (const [name, matrix] of [['mergedMobile', mergedMobile], ['mergedPc', mergedPc]]) {
    for (const [key, item] of Object.entries(matrix)) {
      if (!item.permission || !FORMAL_CODE_RE.test(item.permission)) errors.push(`${name}.${key} 合并后 permission 非法`);
      if (!Array.isArray(item.roles) || item.roles.length === 0) errors.push(`${name}.${key} 合并后 roles 为空`);
      for (const r of item.roles || []) {
        if (!validRoles.includes(r)) errors.push(`${name}.${key} 合并后含未知角色 ${r}`);
        else if (!hasPermissionCode(r, item.permission, unifiedMap)) {
          errors.push(`${name}.${key} 合并后角色 ${r} 不具备 ${item.permission}`);
        }
      }
      if (!item.scope || item.scope === 'ALL_AUTHENTICATED') errors.push(`${name}.${key} 合并后 scope 非法`);
    }
  }

  const blockedKeysToRemove = [];
  for (const e of MOBILE_BIZ_WRITE_ROUTES) {
    const key = `${e.method} ${e.path}`;
    if (Object.prototype.hasOwnProperty.call(routeRbac.BLOCKED_WRITE_MATRIX, key)) {
      blockedKeysToRemove.push(key);
    }
  }

  const mobileCount = ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.area === 'mobile').length;
  const hseCount = ALL_BIZ_ROUTE_CONTRACT.filter((e) => e.area === 'hse').length;

  return {
    ok: errors.length === 0,
    errors,
    entryCount: ALL_BIZ_ROUTE_CONTRACT.length,
    writeEntryCount: BIZ_WRITE_ROUTE_CONTRACT.length,
    mobileWriteCount: MOBILE_BIZ_WRITE_ROUTES.length,
    hseWriteCount: PC_BIZ_WRITE_ROUTES.length,
    mobileCount,
    hseCount,
    blockedKeysToRemove,
  };
}

module.exports = {
  MOBILE_BIZ_WRITE_ROUTES,
  PC_BIZ_WRITE_ROUTES,
  BIZ_WRITE_ROUTE_CONTRACT,
  BIZ_READ_ROUTE_CONTRACT,
  ALL_BIZ_ROUTE_CONTRACT,
  FORMAL_CODE_RE,
  getContractEntry,
  evaluateBizWriteAccess,
  createBizWriteGuard,
  validateBizWriteRouteContract,
};
