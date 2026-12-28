/**
 * HSE-R05 WP-B：核心业务写闭环服务（PostgreSQL 唯一写入底座，绝不写飞书）
 *
 * 身份链：req.user.id / req.actor.userId → public.users.employee_id（或经 mobileAuthGuard 服务端解析的 req.actor.employeeId）→ employee.id。
 * 绝不采信客户端传入的 employeeId / inspector_employee_id / submitterEmployeeId / townshipCode / reviewerId / role 扩权。
 * 角色仅使用正式角色（admin / hse_manager 等），绝不使用 safety_manager。
 *
 * 副作用边界：
 * - 巡查新建/修改/审核、三违新建/修改/审核：只写 PG 业务表、附件绑定、审核历史与必要 Outbox 边界内数据。
 *   本服务【不】向 pg_sync_outbox 写 patrol/three_violation/hazard 事件：
 *     1) 红线禁止写请求同步飞书；当前仓库 Outbox 消费端面向飞书；
 *     2) AGGREGATE_TABLE_MAP.patrol 仍指向 legacy grid_inspection_records，对 r04_ 表入队会错表读取；
 *     3) three_violation 被 3 处 DB CHECK 明确拒绝。
 *   （培训上报仍走既有 POST /api/mobile/v1/activities 的 activityService，不在本文件重复造。）
 * - 三违绝不计算/写入任何考核分数。
 * - 隐患状态机唯一权威为 server/r04-modules/t2-hazard/stateMachine.js（applyTransition）；
 *   主表 status 列写 legacy 四态词表（供既有只读查询兼容），精确 t2 七态存于 r04_biz_hazard_workflow。
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getPermissionsForRole } = require('../middleware/auth');
const { hasAnyPermission, ContractError } = require('../constants/r03Contracts');
const townshipScope = require('./townshipScope');
const orgMapping = require('./orgMapping');
const {
  bindAttachments,
  uploadAttachment: storageUploadAttachment,
  getAttachmentContent: storageGetContent,
} = require('./attachmentService');
const { PG_WRAPPED_ERROR_CODES } = require('../r04-modules/repository/pgRepositoryBase');
const { shouldMaskRepoMessage, safeMessageFor } = require('../r04-modules/repository/repoErrorHttpResponse');
const { toCanonicalStatus } = require('./hazardStatusVocab');
const t2sm = require('../r04-modules/t2-hazard/stateMachine');
const {
  getContractEntry,
  evaluateBizWriteAccess,
} = require('../middleware/bizWriteRouteContract');

const PG_WRAPPED_CODE_SET = new Set(PG_WRAPPED_ERROR_CODES);
const MAPPABLE_ROLES = Object.freeze(['township_manager']);
const PRIVILEGED_ROLES = Object.freeze(['admin', 'hse_manager']);
const HAZARD_TABLE_NAME_RE = /^[a-z][a-z0-9_]{1,62}$/;
// HSE-R30 WP-A：public.hazards 为唯一正式隐患业务主表；hazard_record 不属于统一隐患写链。
const HAZARD_ALLOWED_MASTER_TABLES = Object.freeze(['hazards']);
const HAZARD_SOURCE_LABEL = 'hazards_unified_master';

class BizError extends Error {
  constructor(httpStatus, errorCode, message, extra = null) {
    super(message || errorCode);
    this.name = 'BizError';
    this.httpStatus = httpStatus || 400;
    this.errorCode = errorCode || 'REQUEST_ERROR';
    this.code = this.errorCode;
    if (extra && typeof extra === 'object') Object.assign(this, extra);
  }
}

function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function isPositiveInt(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return false;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0;
}

function parsePositiveId(raw, fieldName, { optional = false } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return null;
    throw new BizError(400, 'INVALID_ID', `${fieldName} 必须为正整数`);
  }
  if (!isPositiveInt(raw)) {
    throw new BizError(400, 'INVALID_ID', `${fieldName} 必须为正整数`);
  }
  return Number(raw);
}

function optionalText(value, fieldName, maxLen) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BizError(400, 'INVALID_TEXT', `${fieldName} 必须为字符串`);
  }
  const t = value.trim();
  if (t.length > maxLen) {
    throw new BizError(400, 'TEXT_TOO_LONG', `${fieldName} 长度不能超过 ${maxLen} 字符`);
  }
  return t === '' ? null : t;
}

function requiredText(value, fieldName, maxLen) {
  const t = optionalText(value, fieldName, maxLen);
  if (!t) throw new BizError(400, 'FIELD_REQUIRED', `${fieldName} 不能为空`);
  return t;
}

function parseDateValue(value, fieldName, { defaultNow = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (defaultNow) return new Date().toISOString();
    return null;
  }
  if (typeof value !== 'string' && typeof value !== 'number' && !(value instanceof Date)) {
    throw new BizError(400, 'INVALID_DATE', `${fieldName} 日期格式非法`);
  }
  const d = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(d.getTime())) {
    throw new BizError(400, 'INVALID_DATE', `${fieldName} 日期格式非法`);
  }
  return d.toISOString();
}

function isValidIsoDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms).toISOString().slice(0, 10) === value;
}

function parseDateOnly(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  if (!isValidIsoDateOnly(value)) {
    throw new BizError(400, 'INVALID_DATE', `${fieldName} 必须为合法 YYYY-MM-DD 日期`);
  }
  return value;
}

function todayDateOnly() {
  return new Date().toISOString().slice(0, 10);
}

function toIsoFromDb(value) {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}

function safeFingerprintEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function normalizeError(err) {
  if (err instanceof BizError) return err;
  if (err && (err.name === 'RepositoryError' || PG_WRAPPED_CODE_SET.has(err.code))) {
    const code = PG_WRAPPED_CODE_SET.has(err.code) ? err.code : 'DB_ERROR';
    const status = Number.isInteger(err.httpStatus) && err.httpStatus >= 400 && err.httpStatus < 600
      ? err.httpStatus
      : (code === 'DUPLICATE_KEY' || code === 'FK_VIOLATION' || code === 'SERIALIZATION_FAILURE' || code === 'DEADLOCK_DETECTED' ? 409 : 503);
    const msgMap = {
      DUPLICATE_KEY: '唯一约束冲突（相同标识已存在）',
      FK_VIOLATION: '关联外键数据不存在或已被引用',
      STORAGE_NOT_PROVISIONED: '数据表未就绪',
      SERIALIZATION_FAILURE: '并发写入冲突，请稍后重试',
      DEADLOCK_DETECTED: '并发写入冲突，请稍后重试',
      CONNECTION_FAILED: '数据服务连接暂不可用，请稍后重试',
    };
    return new BizError(status, code, msgMap[code] || (status >= 500 ? '服务器内部错误' : '请求处理失败'));
  }
  if (err && err.name === 'ContractError') {
    return new BizError(err.httpStatus || 400, err.errorCode || 'CONTRACT_ERROR', err.message || '请求不符合契约');
  }
  if (err && err.name === 'TownshipScopeError') {
    return new BizError(err.httpStatus || 403, err.code || 'TOWNSHIP_SCOPE_FORBIDDEN', err.message || '数据范围校验未通过');
  }
  if (err && err.name === 'StateMachineError') {
    const rawCode = String(err.code || 'ILLEGAL_TRANSITION');
    const baseCode = rawCode.split(':')[0];
    return new BizError(err.httpStatus || 409, baseCode, rawCode, { stateMachineCode: rawCode });
  }
  if (err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
    switch (err.code) {
      case '23505': return new BizError(409, 'DUPLICATE_KEY', '唯一约束冲突（相同标识已存在）');
      case '23503': return new BizError(409, 'FK_VIOLATION', '关联外键数据不存在或已被引用');
      case '23514': return new BizError(400, 'CHECK_VIOLATION', '数据违反数据库 CHECK 约束');
      case '23502': return new BizError(400, 'NOT_NULL_VIOLATION', '必填字段不能为空');
      case '22P02': return new BizError(400, 'INVALID_INPUT_FORMAT', '字段输入格式非法');
      case '22001': return new BizError(400, 'VALUE_TOO_LONG', '字段长度超出数据库限制');
      case '42P01': return new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据表未就绪');
      case '42703': return new BizError(503, 'SCHEMA_COLUMN_MISSING', '数据表结构列缺失');
      case '40001':
      case '40P01': return new BizError(409, 'CONCURRENT_CONFLICT', '并发写入冲突，请稍后重试');
      case '55000': return new BizError(409, 'APPEND_ONLY_FORBIDDEN', '审计历史表为只追加表，禁止修改或删除');
      default: break;
    }
  }
  if (err && typeof err.httpStatus === 'number' && err.httpStatus >= 400 && err.httpStatus < 600) {
    if (shouldMaskRepoMessage(err)) {
      return new BizError(err.httpStatus, err.code || 'REQUEST_ERROR', err.httpStatus >= 500 ? '服务器内部错误' : safeMessageFor(err));
    }
    return new BizError(err.httpStatus, err.code || 'REQUEST_ERROR', err.message || '请求处理失败');
  }
  console.error('[bizWriteService] 未预期内部错误:', err && err.name, err && err.code, err && err.httpStatus);
  return new BizError(500, 'INTERNAL_ERROR', '服务器内部错误');
}

async function runInTransaction(dbPool, fn) {
  if (!dbPool || typeof dbPool.connect !== 'function') {
    throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据库连接池未注入');
  }
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_rbErr) { /* 保留原始错误 */ }
    throw normalizeError(err);
  } finally {
    client.release();
  }
}

function toCtxQueryUser(user) {
  return user && typeof user === 'object' ? user : {};
}

/**
 * 从服务端会话解析身份（绝不读客户端 body 中的 userId/employeeId）。
 */
async function resolveActorContext(db, { user, actor } = {}) {
  const u = toCtxQueryUser(user);
  const userIdRaw = u.id != null ? u.id : (actor && actor.userId != null ? actor.userId : null);
  const userId = parsePositiveId(userIdRaw, '认证用户 ID');
  const res = await db.query(
    'SELECT id, username, role, department, employee_id, is_active FROM public.users WHERE id = $1',
    [userId]
  );
  const row = res.rows && res.rows[0];
  if (!row) throw new BizError(401, 'USER_NOT_FOUND', '当前登录用户不存在');
  if (row.is_active === false) throw new BizError(403, 'ACCOUNT_DISABLED', '当前账号已被禁用');

  if (actor && actor.userId != null && Number(actor.userId) !== userId) {
    throw new BizError(403, 'ROLE_NOT_PERMITTED', '身份主体上下文不一致');
  }
  if (actor && actor.role && row.role && actor.role !== row.role) {
    throw new BizError(403, 'ROLE_NOT_PERMITTED', '身份角色上下文不一致');
  }

  let employeeId = null;
  if (actor && actor.employeeId != null && actor.employeeId !== '') {
    employeeId = parsePositiveId(actor.employeeId, '员工身份');
  } else if (row.employee_id != null) {
    employeeId = parsePositiveId(row.employee_id, '员工身份');
  }

  return {
    userId,
    employeeId,
    role: row.role || u.role || null,
    username: row.username || u.username || null,
    department: row.department || null,
    employeeName: (actor && actor.employeeName) || null,
  };
}

function assertServiceAccess(area, method, path, user, actor) {
  const contract = getContractEntry(area, method, path);
  if (!contract) throw new BizError(500, 'ROUTE_CONTRACT_MISSING', '路由契约未登记');
  const reqLike = { user: { id: user && user.id, role: user && user.role }, actor: actor || null };
  const decision = evaluateBizWriteAccess({ ...contract, featureFlag: null }, reqLike);
  if (!decision.allowed) {
    throw new BizError(decision.status, decision.body.errorCode, decision.body.message);
  }
  return contract;
}

const orgResolverCache = new Map();
function getOrgMappingResolver(dbPool) {
  const tableName = process.env.R04_ORG_MAPPING_TABLE || null;
  if (!tableName) return null;
  const key = String(tableName);
  if (!orgResolverCache.has(key)) {
    orgResolverCache.set(key, orgMapping.createOrgMappingResolver({
      db: dbPool,
      tableName: key,
      logger: console,
    }));
  }
  return orgResolverCache.get(key);
}

async function resolveAuthorizedScope(dbPool, ctx, queryTownshipCode) {
  const actorLike = { role: ctx.role, employeeId: ctx.employeeId };
  const resolver = getOrgMappingResolver(dbPool);
  const scope = await townshipScope.resolveTownQueryScopeWithMapping(
    actorLike,
    queryTownshipCode,
    resolver,
    { mappableRoles: MAPPABLE_ROLES.slice(), db: dbPool }
  );
  return townshipScope.assertTownQueryScopeAllowed(scope);
}

/**
 * 服务端权威乡镇解析：仅接受经批准(approved)、有效(active)、在职(active)且唯一的组织映射。
 * 绝不使用 users.department / 部门文字 / 后缀处理推导乡镇；任何查询异常或无映射一律返回 null。
 */
async function resolveAuthoritativeTownCode(dbPool, employeeId) {
  if (!isPositiveInt(employeeId)) return null;
  try {
    const m = await orgMapping.resolveEmployeeTownship(Number(employeeId), { db: dbPool, source: 'service:biz_write_town_resolve' });
    if (!m || typeof m !== 'object') return null;
    if (m.employeeId != null && Number(m.employeeId) !== Number(employeeId)) return null;
    if (m.reviewStatus != null && m.reviewStatus !== 'approved') return null;
    if (m.recordStatus != null && m.recordStatus !== 'active') return null;
    if (m.employmentStatus != null && m.employmentStatus !== 'active') return null;
    if (typeof m.townshipCode !== 'string') return null;
    const code = m.townshipCode.trim();
    if (!code || code.length > 64) return null;
    return code;
  } catch (_err) {
    return null;
  }
}

/**
 * 写路径乡镇裁决（township_code NOT NULL，fail-closed）：
 * - 乡镇归属唯一依据为服务端权威映射（含特权角色，绝不采信部门文字或客户端自报）；
 * - 客户端 townshipCode 仅在提供时用于「与权威值一致性核对」，不一致一律 403，绝不作为授权来源；
 * - 无权威映射（含 SELF、无映射特权、映射冲突/未审核/失效）一律拒绝乡镇归属写入 403，不猜测、不回退。
 */
async function resolveWriteTownship(dbPool, ctx, scope, rawTownshipCode) {
  const bodyTown = optionalText(rawTownshipCode, 'townshipCode', 64);
  const mappedScopeTown = scope && scope.identityState === 'MAPPED' && scope.townshipCode
    ? String(scope.townshipCode).trim()
    : null;
  const authoritativeTown = mappedScopeTown || await resolveAuthoritativeTownCode(dbPool, ctx.employeeId);

  if (bodyTown && (!authoritativeTown || bodyTown !== authoritativeTown)) {
    throw new BizError(403, 'TOWNSHIP_SCOPE_FORBIDDEN', '客户端 townshipCode 与权威映射不一致，拒绝作为写入归属');
  }
  if (!authoritativeTown) {
    throw new BizError(403, 'TOWNSHIP_SCOPE_UNMAPPED', '无经批准且唯一有效的权威乡镇映射，拒绝写入乡镇归属字段（fail-closed）');
  }
  return authoritativeTown;
}

function normalizeAttachmentInput(body) {
  const raw = body.attachmentIds !== undefined ? body.attachmentIds : body.attachments;
  const ids = [];
  const slotAssignments = {};
  if (raw === undefined || raw === null || raw === '') return { ids, slotAssignments };

  const pushOne = (id, slot) => {
    if (id === undefined || id === null || id === '') return;
    ids.push(id);
    if (slot !== undefined && slot !== null && String(slot).trim() !== '') {
      slotAssignments[String(id).trim()] = String(slot).trim();
    }
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isPlainObject(item)) pushOne(item.attachmentId ?? item.id, item.slot);
      else pushOne(item);
    }
  } else if (isPlainObject(raw)) {
    for (const [slot, listRaw] of Object.entries(raw)) {
      const list = Array.isArray(listRaw) ? listRaw : [listRaw];
      for (const id of list) pushOne(id, slot);
    }
  } else {
    throw new BizError(400, 'INVALID_ATTACHMENT_IDS', '附件 ID 列表格式错误');
  }

  // 提前规范化 ID 格式，非数字直接 400（bindAttachments 也会二次校验）
  const normalized = ids.map((v) => String(v).trim());
  for (const idStr of normalized) {
    if (!/^\d+$/.test(idStr) || Number(idStr) <= 0) {
      throw new BizError(400, 'INVALID_ATTACHMENT_ID', '附件 ID 必须为正整数');
    }
  }
  return { ids: normalized, slotAssignments };
}

async function assertEmployeeActive(queryable, employeeId, fieldName) {
  if (employeeId == null) return;
  const r = await queryable.query(
    'SELECT id FROM public.employee WHERE id = $1 AND is_deleted = false',
    [employeeId]
  );
  if (!r.rows || r.rows.length === 0) {
    throw new BizError(400, 'EMPLOYEE_NOT_FOUND', `${fieldName} 对应的员工不存在或已离职删除`);
  }
}

// ═══════════════════════ 巡查闭环 ═══════════════════════

function parsePatrolCreate(body = {}, headers = {}) {
  const rawKey = body.clientRequestId ?? body.client_request_id ?? headers['idempotency-key'];
  let clientRequestId;
  if (rawKey === undefined || rawKey === null || rawKey === '') {
    clientRequestId = crypto.randomUUID();
  } else {
    clientRequestId = optionalText(rawKey, 'clientRequestId', 64);
    if (!clientRequestId) throw new BizError(400, 'INVALID_CLIENT_REQUEST_ID', 'clientRequestId 不能为空');
  }
  const content = requiredText(body.content, 'content', 2000);
  const hasInspectedAt = body.inspectedAt !== undefined || body.inspected_at !== undefined;
  const inspectedAt = parseDateValue(body.inspectedAt ?? body.inspected_at, 'inspectedAt', { defaultNow: true });
  const rawTownship = body.townshipCode ?? body.township_code;
  const attachments = normalizeAttachmentInput(body);
  return { clientRequestId, content, inspectedAt, hasInspectedAt, rawTownship, attachments };
}

function patrolFingerprint({ inspectorEmployeeId, townshipCode, inspectedAtIso, content, attachmentIds }) {
  const sortedIds = (attachmentIds || []).map(String).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256Hex({ inspectorEmployeeId, townshipCode, inspectedAtIso, content, attachmentIds: sortedIds });
}

async function createPatrol({ dbPool, user, actor, body = {}, headers = {} }) {
  assertServiceAccess('mobile', 'POST', '/patrol/records', user, actor);
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!ctx.employeeId) throw new BizError(403, 'EMPLOYEE_NOT_BOUND', '当前账号未绑定员工档案');

  const parsed = parsePatrolCreate(body, headers);
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);
  const townshipCode = await resolveWriteTownship(dbPool, ctx, scope, parsed.rawTownship);

  return runInTransaction(dbPool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`r05:patrol:${parsed.clientRequestId}`]);
    const dup = await client.query(
      'SELECT * FROM public.r04_grid_inspection_records WHERE client_request_id = $1',
      [parsed.clientRequestId]
    );
    const existing = dup.rows && dup.rows[0];
    if (existing) {
      if (Number(existing.inspector_employee_id) !== Number(ctx.employeeId)) {
        throw new BizError(409, 'IDEMPOTENCY_CONFLICT', '相同 client_request_id 已被其他员工使用');
      }
      const bound = await client.query(
        "SELECT id FROM public.biz_attachments WHERE biz_type = 'patrol' AND biz_id = $1 AND status = 'bound'",
        [Number(existing.id)]
      );
      const existHash = patrolFingerprint({
        inspectorEmployeeId: Number(existing.inspector_employee_id),
        townshipCode: String(existing.township_code),
        // 客户端未显式指定 inspectedAt 时服务端按 now() 落库，重放时不因服务端时钟差异误判冲突
        inspectedAtIso: parsed.hasInspectedAt ? toIsoFromDb(existing.inspected_at) : null,
        content: String(existing.content),
        attachmentIds: (bound.rows || []).map((r) => String(r.id)),
      });
      const reqHash = patrolFingerprint({
        inspectorEmployeeId: ctx.employeeId,
        townshipCode,
        inspectedAtIso: parsed.hasInspectedAt ? parsed.inspectedAt : null,
        content: parsed.content,
        attachmentIds: parsed.attachments.ids,
      });
      if (!safeFingerprintEqual(existHash, reqHash)) {
        throw new BizError(409, 'IDEMPOTENCY_CONFLICT', '相同幂等键对应的请求内容不一致');
      }
      return { record: existing, idempotent: true, boundAttachmentCount: (bound.rows || []).length };
    }

    const ins = await client.query(
      `INSERT INTO public.r04_grid_inspection_records
         (client_request_id, township_code, inspector_employee_id, inspected_at, content)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [parsed.clientRequestId, townshipCode, ctx.employeeId, parsed.inspectedAt, parsed.content]
    );
    const row = ins.rows[0];

    let boundCount = 0;
    if (parsed.attachments.ids.length > 0) {
      const boundRes = await bindAttachments(client, {
        attachmentIds: parsed.attachments.ids,
        bizType: 'patrol',
        bizId: Number(row.id),
        slotAssignments: parsed.attachments.slotAssignments,
        userId: ctx.userId,
      });
      boundCount = boundRes.boundCount;
    }

    return { record: row, idempotent: false, boundAttachmentCount: boundCount };
  });
}

async function updatePatrol({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('mobile', 'PUT', '/patrol/records/:id', user, actor);
  const patrolId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!ctx.employeeId) throw new BizError(403, 'EMPLOYEE_NOT_BOUND', '当前账号未绑定员工档案');
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);

  return runInTransaction(dbPool, async (client) => {
    const cur = await client.query('SELECT * FROM public.r04_grid_inspection_records WHERE id = $1 FOR UPDATE', [patrolId]);
    const row = cur.rows && cur.rows[0];
    if (!row) throw new BizError(404, 'PATROL_NOT_FOUND', '巡查记录不存在');

    const isPriv = PRIVILEGED_ROLES.includes(ctx.role);
    if (!isPriv && Number(row.inspector_employee_id) !== Number(ctx.employeeId)) {
      throw new BizError(403, 'TOWNSHIP_SCOPE_FORBIDDEN', '非本人巡查记录不可修改');
    }
    if (!isPriv && scope.identityState === 'MAPPED' && row.township_code !== scope.townshipCode) {
      throw new BizError(403, 'TOWNSHIP_SCOPE_FORBIDDEN', '记录不在授权乡镇范围内');
    }
    if (row.review_status && row.review_status !== 'pending') {
      throw new BizError(409, 'PATROL_ALREADY_REVIEWED', '巡查记录已完成复核，禁止修改');
    }

    const expectedVersion = body.expectedVersion ?? body.version;
    if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '') {
      if (!isPositiveInt(expectedVersion) || Number(expectedVersion) !== Number(row.version)) {
        throw new BizError(409, 'VERSION_CONFLICT', '巡查记录版本已变化，请刷新后重试');
      }
    }

    const nextContent = body.content !== undefined
      ? requiredText(body.content, 'content', 2000)
      : row.content;
    const nextInspectedAt = (body.inspectedAt !== undefined || body.inspected_at !== undefined)
      ? parseDateValue(body.inspectedAt ?? body.inspected_at, 'inspectedAt')
      : toIsoFromDb(row.inspected_at);
    const rawTown = body.townshipCode ?? body.township_code;
    const nextTown = rawTown !== undefined
      ? await resolveWriteTownship(dbPool, ctx, scope, rawTown)
      : row.township_code;

    if (body.content === undefined && body.inspectedAt === undefined && body.inspected_at === undefined && rawTown === undefined) {
      throw new BizError(400, 'NO_FIELDS_TO_UPDATE', '没有可更新的字段');
    }

    const upd = await client.query(
      `UPDATE public.r04_grid_inspection_records
          SET content = $2, inspected_at = $3, township_code = $4,
              version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $5
        RETURNING *`,
      [patrolId, nextContent, nextInspectedAt, nextTown, Number(row.version)]
    );
    if (!upd.rows || upd.rows.length === 0) {
      throw new BizError(409, 'VERSION_CONFLICT', '并发更新冲突，请重试');
    }
    return { record: upd.rows[0], idempotent: false };
  });
}

async function getPatrolDetail({ dbPool, user, actor, id }) {
  assertServiceAccess('mobile', 'GET', '/patrol/records/:id', user, actor);
  const patrolId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);

  const r = await dbPool.query('SELECT * FROM public.r04_grid_inspection_records WHERE id = $1', [patrolId]);
  const row = r.rows && r.rows[0];
  if (!row) throw new BizError(404, 'PATROL_NOT_FOUND', '巡查记录不存在');

  try {
    townshipScope.assertRecordInScope({ role: ctx.role, employeeId: ctx.employeeId }, row, scope);
  } catch (e) {
    throw normalizeError(e);
  }

  const att = await dbPool.query(
    `SELECT id, slot, mime_type, size_bytes, original_name, created_at
       FROM public.biz_attachments
      WHERE biz_type = 'patrol' AND biz_id = $1 AND status = 'bound'
      ORDER BY id ASC`,
    [patrolId]
  );
  return { record: row, attachments: att.rows || [] };
}

/**
 * 通用乐观锁 + 幂等审核（培训/巡查/三违共用同一事务与审计语义）。
 * - 同结果重放：即使携带旧 expectedVersion 也幂等返回，不重复写审计；
 * - 已审核不同 decision（改判）：一律 409 REVIEW_ALREADY_DECIDED；
 * - 待审核状态下 expectedVersion 不符：409 VERSION_CONFLICT。
 */
async function reviewRecordInTx(client, {
  tableName, idColumn = 'id', id, ctx, decision, comment, expectedVersion,
  requireExpectedVersion, maxCommentLen, bizType, notFoundCode, isTraining = false,
}) {
  const toStatus = decision === 'approved' || decision === 'rejected' ? decision : null;
  if (!toStatus) throw new BizError(400, 'INVALID_DECISION', "decision 只能是 'approved' 或 'rejected'");
  if (comment !== undefined && comment !== null && typeof comment !== 'string') {
    throw new BizError(400, 'INVALID_COMMENT', 'comment 必须为字符串');
  }
  const cleanComment = comment ? String(comment).trim() : null;
  if (cleanComment && cleanComment.length > maxCommentLen) {
    throw new BizError(400, 'INVALID_COMMENT', `审核意见长度不能超过 ${maxCommentLen} 字符`);
  }

  let expVer = null;
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '') {
    if (!isPositiveInt(expectedVersion)) throw new BizError(400, 'INVALID_EXPECTED_VERSION', 'expectedVersion 必须为正整数');
    expVer = Number(expectedVersion);
  } else if (requireExpectedVersion) {
    throw new BizError(400, 'INVALID_EXPECTED_VERSION', 'expectedVersion 必填（乐观锁并发保护）');
  }

  const cur = await client.query(`SELECT * FROM ${tableName} WHERE ${idColumn} = $1 FOR UPDATE`, [id]);
  const row = cur.rows && cur.rows[0];
  if (!row) throw new BizError(404, notFoundCode, '目标业务记录不存在');

  if (isTraining && row.record_status !== 'active') {
    throw new BizError(409, 'RECORD_NOT_ACTIVE', '培训记录已作废或非有效状态，禁止审核');
  }

  if (row.review_status !== 'pending') {
    if (row.review_status === toStatus) {
      return { record: row, idempotent: true };
    }
    throw new BizError(409, 'REVIEW_ALREADY_DECIDED', '该记录已完成审核，不允许改判');
  }

  if (expVer !== null && expVer !== Number(row.version)) {
    throw new BizError(409, 'VERSION_CONFLICT', '记录版本已变化，请刷新后重新审核');
  }

  let updSql;
  let params;
  if (isTraining) {
    let reviewerName = null;
    if (ctx.employeeId) {
      const er = await client.query('SELECT name FROM public.employee WHERE id = $1', [ctx.employeeId]);
      reviewerName = (er.rows && er.rows[0] && er.rows[0].name ? String(er.rows[0].name) : null);
    }
    updSql = `UPDATE public.training_activity_records
                 SET review_status = $2, reviewer_employee_id = $3, reviewer_name = $4,
                     reviewed_at = now(), review_note = $5, reject_reason = $6,
                     version = version + 1, updated_at = now()
               WHERE id = $1 AND version = $7 AND review_status = 'pending' AND record_status = 'active'
               RETURNING *`;
    params = [
      id, toStatus, ctx.employeeId, reviewerName,
      cleanComment, toStatus === 'rejected' ? cleanComment : null,
      Number(row.version),
    ];
  } else {
    updSql = `UPDATE ${tableName}
                 SET review_status = $2, reviewer_employee_id = $3,
                     reviewed_at = now(), review_comment = $4,
                     version = version + 1, updated_at = now()
               WHERE id = $1 AND version = $5 AND review_status = 'pending'
               RETURNING *`;
    params = [id, toStatus, ctx.employeeId, cleanComment, Number(row.version)];
  }

  const upd = await client.query(updSql, params);
  if (!upd.rows || upd.rows.length === 0) {
    throw new BizError(409, 'VERSION_CONFLICT', '并发审核冲突，请刷新后重试');
  }

  await client.query(
    `INSERT INTO public.r04_biz_review_audit
       (biz_type, biz_id, from_status, to_status, actor_user_id, actor_employee_id, comment)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [bizType, id, row.review_status, toStatus, ctx.userId, ctx.employeeId, cleanComment]
  );
  // 同步写入 r05_biz_review_audit（061 迁移统一审核审计表），同事务提交/回滚
  await client.query(
    `INSERT INTO public.r05_biz_review_audit
       (biz_domain, biz_id, action, from_status, to_status, actor_user_id, actor_employee_id, comment, client_request_id)
     VALUES ($1, $2, 'review', $3, $4, $5, $6, $7, NULL)`,
    [bizType, Number(id), row.review_status, toStatus, ctx.userId, ctx.employeeId, cleanComment]
  );

  return { record: upd.rows[0], idempotent: false };
}

async function reviewTraining({ dbPool, user, actor, id, body = {} }) {
  const contract = assertServiceAccess(
    getContractAreaForTraining(actor), 'POST', '/training/activities/:id/review', user, actor
  );
  if (!contract) throw new BizError(403, 'ROLE_NOT_PERMITTED', '无培训审核权限');
  const trainingId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  const decision = body.decision;
  return runInTransaction(dbPool, async (client) => {
    const out = await reviewRecordInTx(client, {
      tableName: 'public.training_activity_records',
      id: trainingId,
      ctx,
      decision,
      comment: body.comment,
      expectedVersion: body.expectedVersion,
      requireExpectedVersion: true,
      maxCommentLen: 200,
      bizType: 'training_activity',
      notFoundCode: 'TRAINING_NOT_FOUND',
      isTraining: true,
    });
    return { ...out, bizType: 'training_activity' };
  });
}

function getContractAreaForTraining(actor) {
  // 移动端有 req.actor（mobileAuthGuard 注入）；PC 端无 req.actor，走 hse 域契约（两者 permission/roles 完全一致）
  return actor && actor.userId ? 'mobile' : 'hse';
}

async function reviewPatrol({ dbPool, user, actor, id, body = {} }) {
  const area = actor && actor.userId ? 'mobile' : 'hse';
  assertServiceAccess(area, 'POST', '/patrol/records/:id/review', user, actor);
  const patrolId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!PRIVILEGED_ROLES.includes(ctx.role)) {
    throw new BizError(403, 'ROLE_NOT_PERMITTED', '仅管理角色可执行巡查复核');
  }
  return runInTransaction(dbPool, async (client) => {
    const out = await reviewRecordInTx(client, {
      tableName: 'public.r04_grid_inspection_records',
      id: patrolId,
      ctx,
      decision: body.decision,
      comment: body.comment,
      expectedVersion: body.expectedVersion,
      requireExpectedVersion: false,
      maxCommentLen: 500,
      bizType: 'patrol',
      notFoundCode: 'PATROL_NOT_FOUND',
    });
    return { ...out, bizType: 'patrol' };
  });
}

// ═══════════════════════ 三违闭环（绝不扣分、不写 three_violation Outbox） ═══════════════════════

function parseThreeViolationSubject(body = {}, headers = {}, { partial = false, base = null } = {}) {
  const has = (k1, k2) => body[k1] !== undefined || (k2 && body[k2] !== undefined);
  const pick = (k1, k2) => (body[k1] !== undefined ? body[k1] : body[k2]);

  const rawKey = body.clientRequestId ?? body.client_request_id ?? headers['idempotency-key'];
  let clientRequestId = base ? base.client_request_id : null;
  if (!partial) {
    clientRequestId = (rawKey === undefined || rawKey === null || rawKey === '')
      ? crypto.randomUUID()
      : optionalText(rawKey, 'clientRequestId', 64);
    if (!clientRequestId) throw new BizError(400, 'INVALID_CLIENT_REQUEST_ID', 'clientRequestId 不能为空');
  }

  const occurredRaw = pick('occurredAt', 'occurred_at');
  const hasOccurredAt = occurredRaw !== undefined;
  const occurredAt = occurredRaw !== undefined
    ? parseDateValue(occurredRaw, 'occurredAt')
    : (base ? toIsoFromDb(base.occurred_at) : new Date().toISOString());

  const driverId = has('driverId', 'driver_id')
    ? parsePositiveId(pick('driverId', 'driver_id'), 'driverId', { optional: true })
    : (base ? (base.driver_id != null ? Number(base.driver_id) : null) : null);

  const vehicleId = has('vehicleId', 'vehicle_id')
    ? parsePositiveId(pick('vehicleId', 'vehicle_id'), 'vehicle_id（本表为 bigint 车辆 ID，非车牌字符串）', { optional: true })
    : (base ? (base.vehicle_id != null ? Number(base.vehicle_id) : null) : null);

  const violatorEmployeeId = has('violatorEmployeeId', 'violator_employee_id')
    ? parsePositiveId(pick('violatorEmployeeId', 'violator_employee_id'), 'violator_employee_id', { optional: true })
    : (base ? (base.violator_employee_id != null ? Number(base.violator_employee_id) : null) : null);

  const description = body.description !== undefined
    ? optionalText(body.description, 'description', 500)
    : (base && body.description !== undefined ? optionalText(body.description, 'description', 500) : (base ? base.description : null));

  if (driverId === null && vehicleId === null && violatorEmployeeId === null) {
    throw new BizError(400, 'THREE_VIOLATION_SUBJECT_REQUIRED', 'driverId、vehicle_id、violator_employee_id 至少填写一项');
  }

  if (body.demeritPoints !== undefined || body.demerit_points !== undefined || body.score !== undefined || body.deductPoints !== undefined) {
    throw new BizError(400, 'ASSESSMENT_NOT_AUTOMATIC', '三违写接口不接收也不自动计算任何考核分数');
  }
  const attachments = normalizeAttachmentInput(body);
  if (attachments.ids.length > 0) {
    throw new BizError(400, 'ATTACHMENT_BIZ_TYPE_UNSUPPORTED', 'biz_attachments 契约未开放三违附件类型，三违写接口不接受附件绑定');
  }

  return { clientRequestId, occurredAt, hasOccurredAt, driverId, vehicleId, violatorEmployeeId, description };
}

function threeViolationFingerprint(v, ctxEmployeeId, townshipCode, compareOccurredAt = true) {
  return sha256Hex({
    createdByEmployeeId: ctxEmployeeId,
    townshipCode,
    occurredAt: compareOccurredAt ? v.occurredAt : null,
    driverId: v.driverId,
    vehicleId: v.vehicleId,
    violatorEmployeeId: v.violatorEmployeeId,
    description: v.description || null,
  });
}

function toThreeViolationResult(record, idempotent) {
  return {
    record,
    idempotent: Boolean(idempotent),
    vehicle_master_verified: false,
    vehicle_master_note: 'vehicle_id 按原值保存，未关联/未验证车辆主数据',
    assessment_deducted: false,
  };
}

async function createThreeViolation({ dbPool, user, actor, body = {}, headers = {}, area = 'mobile' }) {
  assertServiceAccess(area, 'POST', '/three-violations', user, actor);
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!ctx.employeeId) throw new BizError(403, 'EMPLOYEE_NOT_BOUND', '当前账号未绑定员工档案，无法记录填报人');

  const parsed = parseThreeViolationSubject(body, headers);
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);
  const townshipCode = await resolveWriteTownship(dbPool, ctx, scope, body.townshipCode ?? body.township_code);

  return runInTransaction(dbPool, async (client) => {
    await assertEmployeeActive(client, parsed.driverId, 'driverId');
    await assertEmployeeActive(client, parsed.violatorEmployeeId, 'violator_employee_id');

    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`r05:tv:${parsed.clientRequestId}`]);
    const dup = await client.query(
      'SELECT * FROM public.r04_three_violation_records WHERE client_request_id = $1',
      [parsed.clientRequestId]
    );
    const existing = dup.rows && dup.rows[0];
    if (existing) {
      const existCreator = existing.created_by_employee_id != null ? Number(existing.created_by_employee_id) : null;
      if (existCreator !== Number(ctx.employeeId)) {
        throw new BizError(409, 'IDEMPOTENCY_CONFLICT', '相同 client_request_id 已被其他填报人使用');
      }
      const existHash = threeViolationFingerprint({
        occurredAt: toIsoFromDb(existing.occurred_at),
        driverId: existing.driver_id != null ? Number(existing.driver_id) : null,
        vehicleId: existing.vehicle_id != null ? Number(existing.vehicle_id) : null,
        violatorEmployeeId: existing.violator_employee_id != null ? Number(existing.violator_employee_id) : null,
        description: existing.description || null,
      }, existCreator, String(existing.township_code), parsed.hasOccurredAt);
      const reqHash = threeViolationFingerprint(parsed, ctx.employeeId, townshipCode, parsed.hasOccurredAt);
      if (!safeFingerprintEqual(existHash, reqHash)) {
        throw new BizError(409, 'IDEMPOTENCY_CONFLICT', '相同幂等键对应的三违内容不一致');
      }
      return toThreeViolationResult(existing, true);
    }

    const ins = await client.query(
      `INSERT INTO public.r04_three_violation_records
         (client_request_id, township_code, occurred_at, driver_id, vehicle_id, violator_employee_id,
          review_status, created_by_user_id, created_by_employee_id, description)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)
       RETURNING *`,
      [
        parsed.clientRequestId, townshipCode, parsed.occurredAt, parsed.driverId,
        parsed.vehicleId, parsed.violatorEmployeeId, ctx.userId, ctx.employeeId, parsed.description,
      ]
    );
    return toThreeViolationResult(ins.rows[0], false);
  });
}

async function updateThreeViolation({ dbPool, user, actor, id, body = {}, area = 'mobile' }) {
  assertServiceAccess(area, 'PUT', '/three-violations/:id', user, actor);
  const tvId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);

  return runInTransaction(dbPool, async (client) => {
    const cur = await client.query('SELECT * FROM public.r04_three_violation_records WHERE id = $1 FOR UPDATE', [tvId]);
    const row = cur.rows && cur.rows[0];
    if (!row) throw new BizError(404, 'THREE_VIOLATION_NOT_FOUND', '三违记录不存在');
    if (row.review_status !== 'pending') {
      throw new BizError(409, 'THREE_VIOLATION_ALREADY_REVIEWED', '三违记录已审核，禁止修改');
    }

    const expectedVersion = body.expectedVersion ?? body.version;
    if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '') {
      if (!isPositiveInt(expectedVersion) || Number(expectedVersion) !== Number(row.version)) {
        throw new BizError(409, 'VERSION_CONFLICT', '三违记录版本已变化，请刷新后重试');
      }
    }

    const next = parseThreeViolationSubject(body, {}, { partial: true, base: row });
    await assertEmployeeActive(client, next.driverId, 'driverId');
    await assertEmployeeActive(client, next.violatorEmployeeId, 'violator_employee_id');
    const nextTown = (body.townshipCode !== undefined || body.township_code !== undefined)
      ? await resolveWriteTownship(dbPool, ctx, scope, body.townshipCode ?? body.township_code)
      : row.township_code;

    const upd = await client.query(
      `UPDATE public.r04_three_violation_records
          SET township_code = $2, occurred_at = $3, driver_id = $4, vehicle_id = $5,
              violator_employee_id = $6, description = $7, version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $8 AND review_status = 'pending'
        RETURNING *`,
      [tvId, nextTown, next.occurredAt, next.driverId, next.vehicleId, next.violatorEmployeeId, next.description, Number(row.version)]
    );
    if (!upd.rows || upd.rows.length === 0) {
      throw new BizError(409, 'VERSION_CONFLICT', '并发更新冲突，请重试');
    }
    return toThreeViolationResult(upd.rows[0], false);
  });
}

async function reviewThreeViolation({ dbPool, user, actor, id, body = {}, area = 'mobile' }) {
  assertServiceAccess(area, 'POST', '/three-violations/:id/review', user, actor);
  const tvId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });

  return runInTransaction(dbPool, async (client) => {
    const out = await reviewRecordInTx(client, {
      tableName: 'public.r04_three_violation_records',
      id: tvId,
      ctx,
      decision: body.decision,
      comment: body.comment,
      expectedVersion: body.expectedVersion,
      requireExpectedVersion: false,
      maxCommentLen: 500,
      bizType: 'three_violation',
      notFoundCode: 'THREE_VIOLATION_NOT_FOUND',
    });
    return {
      ...toThreeViolationResult(out.record, out.idempotent),
      bizType: 'three_violation',
    };
  });
}

// ═══════════════════════ 个人资料（仅 users 非身份安全字段） ═══════════════════════

const PROFILE_FORBIDDEN_KEYS = Object.freeze([
  'id', 'userId', 'user_id', 'username', 'role', 'roles', 'safety_role',
  'employee_id', 'employeeId', 'is_active', 'isActive',
  'real_name', 'realName', 'name', 'department',
  'password', 'password_hash', 'passwordHash', 'last_login_at', 'token', 'jwt',
]);

async function updateMyProfile({ dbPool, user, actor, body = {} }) {
  assertServiceAccess('mobile', 'PUT', '/me/profile', user, actor);
  const raw = isPlainObject(body) ? body : {};
  const forbidden = Object.keys(raw).filter((k) => PROFILE_FORBIDDEN_KEYS.includes(k));
  if (forbidden.length > 0) {
    throw new BizError(400, 'PROFILE_FIELD_FORBIDDEN', `禁止本人修改权限/身份字段: ${forbidden.join(', ')}`);
  }

  const ctx = await resolveActorContext(dbPool, { user, actor });
  const sets = [];
  const params = [ctx.userId];

  if (raw.phone !== undefined) {
    const v = raw.phone === null || String(raw.phone).trim() === '' ? null : String(raw.phone).trim();
    if (v !== null && (v.length > 20 || !/^[0-9+\-() ]{5,20}$/.test(v))) {
      throw new BizError(400, 'INVALID_PHONE', 'phone 格式或长度非法');
    }
    params.push(v);
    sets.push(`phone = $${params.length}`);
  }
  if (raw.email !== undefined) {
    const v = raw.email === null || String(raw.email).trim() === '' ? null : String(raw.email).trim();
    if (v !== null && (v.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) {
      throw new BizError(400, 'INVALID_EMAIL', 'email 格式或长度非法');
    }
    params.push(v);
    sets.push(`email = $${params.length}`);
  }
  if (raw.avatar !== undefined) {
    const v = raw.avatar === null || String(raw.avatar).trim() === '' ? null : String(raw.avatar).trim();
    if (v !== null && v.length > 500) {
      throw new BizError(400, 'INVALID_AVATAR', 'avatar 长度不能超过 500 字符');
    }
    params.push(v);
    sets.push(`avatar = $${params.length}`);
  }

  if (sets.length === 0) {
    throw new BizError(400, 'NO_FIELDS_TO_UPDATE', '仅允许更新 phone、email、avatar');
  }

  try {
    const r = await dbPool.query(
      `UPDATE public.users SET ${sets.join(', ')}, updated_at = now()
        WHERE id = $1 AND is_active = true
        RETURNING id, username, real_name, role, department, phone, email, avatar, employee_id`,
      params
    );
    if (!r.rows || !r.rows[0]) throw new BizError(404, 'USER_NOT_FOUND', '用户不存在或已停用');
    return { profile: r.rows[0] };
  } catch (e) {
    if (e && e.code === '23505') throw new BizError(409, 'PHONE_CONFLICT', '联系方式已被其他账号占用');
    throw normalizeError(e);
  }
}

// ═══════════════════════ 隐患闭环（flag + HAZARD_MASTER_TABLE 双门禁 + t2 状态机） ═══════════════════════

function assertNotAmbiguousHazardFields(body = {}) {
  const hasKey = (keys) => keys.some((k) => body[k] !== undefined && body[k] !== null && body[k] !== '');
  if (hasKey(['departmentId', 'department_id', 'responsibleDeptId', 'responsible_dept_id'])) {
    throw new BizError(400, 'HAZARD_FIELD_DOMAIN_CONFLICT', 'department_id / 责任部门列存在 hse_org_unit.id 与 department.id 跨域冲突，禁止直接写入（请用 responsibleEmployeeId）');
  }
  if (hasKey(['reviewerId', 'reviewer_id'])) {
    throw new BizError(400, 'HAZARD_FIELD_DOMAIN_CONFLICT', 'reviewer_id 存在 users.id 与 employee.id 域混用风险，禁止直接写入；复查人身份由服务端会话写入审计表');
  }
}

function quoteIdent(name) {
  if (typeof name !== 'string' || !HAZARD_TABLE_NAME_RE.test(name)) {
    throw new BizError(403, 'HAZARD_MASTER_NOT_APPROVED', '隐患主表标识符不合法');
  }
  return `"${name}"`;
}

async function getApprovedHazardTable(dbOrClient, env = process.env) {
  if (!dbOrClient || typeof dbOrClient.query !== 'function') {
    throw new BizError(503, 'HAZARD_MASTER_NOT_APPROVED', '数据库未就绪，无法核验隐患主表');
  }
  const raw = env && env.HAZARD_MASTER_TABLE != null ? String(env.HAZARD_MASTER_TABLE) : '';
  if (raw !== 'hazards' || !HAZARD_TABLE_NAME_RE.test(raw) || !HAZARD_ALLOWED_MASTER_TABLES.includes(raw)) {
    throw new BizError(
      403,
      'HAZARD_MASTER_NOT_APPROVED',
      `HAZARD_MASTER_TABLE 必须显式配置为唯一正式主表 public.hazards（当前为空或非法值，fail-closed）`
    );
  }
  const t = await dbOrClient.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1",
    [raw]
  );
  if (!t.rows || t.rows.length === 0) {
    throw new BizError(503, 'HAZARD_MASTER_NOT_APPROVED', `隐患主表 public.${raw} 在数据库中不存在`);
  }
  return raw;
}

async function getMasterColumnMap(queryable, masterTable) {
  quoteIdent(masterTable);
  const r = await queryable.query(
    `SELECT column_name, is_nullable, column_default, character_maximum_length
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position`,
    [masterTable]
  );
  const map = new Map();
  for (const row of r.rows || []) map.set(row.column_name, row);
  return map;
}

function hazardSourceLabelFor(masterTable) {
  if (masterTable !== 'hazards') {
    throw new BizError(403, 'HAZARD_MASTER_NOT_APPROVED', '统一隐患业务只允许唯一主表 public.hazards（fail-closed）');
  }
  return HAZARD_SOURCE_LABEL;
}

function mapSmToLegacyStatus(smStatus) {
  switch (smStatus) {
    case 'closed': return 'closed';
    case 'rechecking':
    case 'rectified': return 'pending_review';
    case 'rectifying': return 'processing';
    case 'submitted':
    case 'draft':
    case 'rejected':
    default: return 'discovered';
  }
}

function legacyToSmStatus(rawStatus) {
  const canonical = toCanonicalStatus(rawStatus);
  switch (canonical) {
    case 'discovered': return 'submitted';
    case 'processing': return 'rectifying';
    case 'pending_review': return 'rechecking';
    case 'closed': return 'closed';
    default: return null;
  }
}

function checkHazardPermission(role, permissionCode) {
  const perms = getPermissionsForRole(role);
  return hasAnyPermission(perms, [permissionCode]);
}

function hazardActionMeta(action) {
  switch (action) {
    case 'report': return { permission: 'hse:mobile:hazard:report', label: '隐患上报' };
    case 'assign': return { permission: 'hse:mobile:hazard:assign', label: '隐患指派' };
    case 'rectify': return { permission: 'hse:mobile:hazard:rectify', label: '隐患整改提交' };
    case 'review': return { permission: 'hse:mobile:hazard:review', label: '隐患复查' };
    default: throw new BizError(400, 'INVALID_HAZARD_ACTION', '非法隐患操作');
  }
}

function makeHazardPermissionChecker(ctx, action) {
  const meta = hazardActionMeta(action);
  return () => checkHazardPermission(ctx.role, meta.permission);
}

function applyHazardSmTransition(rec, target, ctx, action, comment) {
  return t2sm.applyTransition(rec, target, {
    actorUserId: ctx.userId,
    comment: comment || null,
    permissionChecker: makeHazardPermissionChecker(ctx, action),
  });
}

async function insertHazardAuditRow(client, hazardId, fromStatus, toStatus, ctx, comment, seq) {
  await client.query(
    `INSERT INTO public.r04_hazard_transition_audit
       (hazard_id, seq, from_status, to_status, actor_employee_id, comment, source)
     VALUES ($1, $2, $3, $4, $5, $6, 'manual')`,
    [hazardId, seq, fromStatus, toStatus, ctx.employeeId, comment || null]
  );
}

async function getNextHazardAuditSeq(client, hazardId) {
  const r = await client.query(
    'SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM public.r04_hazard_transition_audit WHERE hazard_id = $1',
    [hazardId]
  );
  return Number(r.rows[0].max_seq) + 1;
}

function assertHazardAuditActor(ctx) {
  if (!ctx.employeeId) {
    throw new BizError(400, 'ACTOR_EMPLOYEE_REQUIRED', 'r04_hazard_transition_audit.actor_employee_id 非空外键要求操作人绑定有效 employee.id');
  }
}

function assertDeadlineFieldsSupported(body, colMap) {
  const wantsDeadlineDate = body.deadlineDate !== undefined || body.deadline_date !== undefined || body.deadline !== undefined;
  const rawDeadlineDate = body.deadlineDate ?? body.deadline_date ?? body.deadline;
  let deadlineDate = null;
  if (wantsDeadlineDate && rawDeadlineDate !== null && rawDeadlineDate !== '') {
    if (!colMap.has('deadline_date')) {
      throw new BizError(400, 'HAZARD_COLUMN_NOT_SUPPORTED', '目标隐患主表无 deadline_date 列，拒绝静默丢弃期限（如使用天数请传 deadlineDays）');
    }
    deadlineDate = parseDateOnly(rawDeadlineDate, 'deadlineDate');
  }

  const wantsDeadlineDays = body.deadlineDays !== undefined || body.deadline_days !== undefined;
  let deadlineDays = null;
  if (wantsDeadlineDays && (body.deadlineDays ?? body.deadline_days) !== null && (body.deadlineDays ?? body.deadline_days) !== '') {
    if (!colMap.has('deadline_days')) {
      throw new BizError(400, 'HAZARD_COLUMN_NOT_SUPPORTED', '目标隐患主表无 deadline_days 列');
    }
    const n = Number(body.deadlineDays ?? body.deadline_days);
    if (!Number.isInteger(n) || n < 1 || n > 3650) {
      throw new BizError(400, 'INVALID_DEADLINE_DAYS', 'deadlineDays 必须是 1~3650 的整数');
    }
    deadlineDays = n;
  }
  return { deadlineDate, deadlineDays };
}

function setIfColumn(dataObj, colMap, colName, value) {
  if (colMap.has(colName) && value !== undefined) dataObj[colName] = value;
}

function runInsertFromData(masterTable, dataObj, colMap) {
  const providedCols = new Set(Object.keys(dataObj));
  for (const [colName, meta] of colMap.entries()) {
    if (meta.is_nullable === 'NO' && meta.column_default === null && !providedCols.has(colName)) {
      throw new BizError(400, 'HAZARD_MASTER_SCHEMA_UNSUPPORTED', `主表必填非空列 ${colName} 无服务端映射，拒绝写入残缺记录`);
    }
  }
  const cols = Object.keys(dataObj);
  if (cols.length === 0) throw new BizError(400, 'HAZARD_MASTER_SCHEMA_UNSUPPORTED', '无可写入主表列');
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  const values = cols.map((c) => dataObj[c]);
  return {
    sql: `INSERT INTO ${quoteIdent(masterTable)} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders}) RETURNING *`,
    params: values,
  };
}

async function reportHazard({ dbPool, user, actor, body = {}, headers = {} }) {
  assertServiceAccess('mobile', 'POST', '/hazard/report', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);

  const descMax = 500;
  const description = requiredText(body.description, 'description', descMax);
  const hazardType = optionalText(body.hazardType ?? body.hazard_type, 'hazardType', 100);
  const location = optionalText(body.location, 'location', 200);
  const riskLevel = optionalText(body.riskLevel ?? body.risk_level, 'riskLevel', 50);
  const hasHazardDate = Boolean(body.hazardDate || body.hazard_date);
  const hazardDate = hasHazardDate
    ? parseDateOnly(body.hazardDate ?? body.hazard_date, 'hazardDate')
    : null;
  const comment = optionalText(body.comment, 'comment', 500);
  const clientRequestIdRaw = body.clientRequestId ?? body.client_request_id ?? headers['idempotency-key'];
  const clientRequestId = clientRequestIdRaw ? optionalText(clientRequestIdRaw, 'clientRequestId', 64) : null;
  if (clientRequestIdRaw && !clientRequestId) throw new BizError(400, 'INVALID_CLIENT_REQUEST_ID', 'clientRequestId 非法');

  const colMapProbe = await getMasterColumnMap(dbPool, masterTable);
  const dl = assertDeadlineFieldsSupported(body, colMapProbe);
  const scope = await resolveAuthorizedScope(dbPool, ctx, undefined);
  const bodyTown = optionalText(body.townshipCode, 'townshipCode', 64);
  const serverTown = (scope.identityState === 'MAPPED' ? scope.townshipCode : null)
    || await resolveAuthoritativeTownCode(dbPool, ctx.employeeId);
  if (bodyTown && (!serverTown || bodyTown !== serverTown)) {
    throw new BizError(403, 'TOWNSHIP_SCOPE_FORBIDDEN', '客户端 townshipCode 与权威映射不一致，拒绝作为写入归属');
  }
  if (!serverTown) {
    throw new BizError(403, 'TOWNSHIP_SCOPE_UNMAPPED', '无经批准且唯一有效的权威乡镇映射，拒绝上报隐患乡镇归属');
  }
  const sourceLabel = hazardSourceLabelFor(masterTable);
  // R27 WP-B：隐患登记在同一事务内绑定上传的现场照片，附件失败整体回滚
  const hazardAttachments = normalizeAttachmentInput(body);

  const reqHash = sha256Hex({
    reporterUserId: ctx.userId,
    description, hazardType, location, riskLevel,
    hazardDate: hasHazardDate ? (hazardDate || todayDateOnly()) : null,
    deadlineDays: dl.deadlineDays, deadlineDate: dl.deadlineDate,
    // 仅在携带附件时纳入指纹：保持既有无附件幂等键指纹不变
    ...(hazardAttachments.ids.length > 0 ? { attachmentIds: hazardAttachments.ids } : {}),
  });

  return runInTransaction(dbPool, async (client) => {
    const colMap = await getMasterColumnMap(client, masterTable);
    if (!colMap.has('status')) {
      throw new BizError(400, 'HAZARD_MASTER_SCHEMA_UNSUPPORTED', '目标隐患主表缺少 status 列');
    }

    if (clientRequestId) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`r05:hz:${masterTable}:${clientRequestId}`]);
      const dup = await client.query(
        'SELECT * FROM public.r04_biz_hazard_workflow WHERE master_table = $1 AND client_request_id = $2',
        [masterTable, clientRequestId]
      );
      const wfDup = dup.rows && dup.rows[0];
      if (wfDup) {
        if (Number(wfDup.reporter_user_id) !== Number(ctx.userId) || !safeFingerprintEqual(wfDup.request_hash || '', reqHash)) {
          throw new BizError(409, 'IDEMPOTENCY_CONFLICT', '隐患上报幂等键对应其他用户或不同内容');
        }
        const cur = await client.query(`SELECT * FROM ${quoteIdent(masterTable)} WHERE id = $1`, [Number(wfDup.hazard_id)]);
        const bound = await client.query(
          "SELECT id FROM public.biz_attachments WHERE biz_type = 'hazard' AND biz_id = $1 AND status = 'bound' ORDER BY id",
          [Number(wfDup.hazard_id)]
        );
        return {
          record: cur.rows[0],
          id: Number(wfDup.hazard_id),
          smStatus: wfDup.sm_status,
          smVersion: Number(wfDup.version),
          idempotent: true,
          source: sourceLabel,
          masterTable,
          attachmentIds: (bound.rows || []).map((r) => String(r.id)),
        };
      }
    }

    const data = {};
    setIfColumn(data, colMap, 'description', description);
    setIfColumn(data, colMap, 'status', mapSmToLegacyStatus('submitted'));
    setIfColumn(data, colMap, 'is_deleted', false);
    setIfColumn(data, colMap, 'hazard_date', hazardDate || todayDateOnly());
    setIfColumn(data, colMap, 'hazard_type', hazardType);
    setIfColumn(data, colMap, 'location', location);
    setIfColumn(data, colMap, 'risk_level', riskLevel);
    if (ctx.employeeId) setIfColumn(data, colMap, 'checker_id', ctx.employeeId);
    if (serverTown) setIfColumn(data, colMap, 'township', serverTown);
    if (dl.deadlineDays !== null) setIfColumn(data, colMap, 'deadline_days', dl.deadlineDays);
    if (dl.deadlineDate !== null) setIfColumn(data, colMap, 'deadline_date', dl.deadlineDate);
    if (colMap.has('hazard_source')) {
      const maxLen = colMap.get('hazard_source').character_maximum_length || 64;
      data.hazard_source = sourceLabel.slice(0, maxLen);
    }

    const insertQ = runInsertFromData(masterTable, data, colMap);
    const ins = await client.query(insertQ.sql, insertQ.params);
    const row = ins.rows[0];
    const hazardId = Number(row.id);

    assertHazardAuditActor(ctx);
    const step = applyHazardSmTransition({ id: hazardId, status: 'draft', auditSeq: 0 }, 'submitted', ctx, 'report', comment || '隐患上报');
    const seq = await getNextHazardAuditSeq(client, hazardId);
    await insertHazardAuditRow(client, hazardId, step.auditEntry.from, step.auditEntry.to, ctx, comment || '隐患上报', seq);

    await client.query(
      `INSERT INTO public.r04_biz_hazard_workflow
         (master_table, hazard_id, sm_status, version, reporter_user_id, reporter_employee_id,
          client_request_id, request_hash, source_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [masterTable, hazardId, step.next.status, 1, ctx.userId, ctx.employeeId, clientRequestId, reqHash, sourceLabel]
    );

    let boundAttachmentIds = [];
    if (hazardAttachments.ids.length > 0) {
      const bindRes = await bindAttachments(client, {
        attachmentIds: hazardAttachments.ids,
        bizType: 'hazard',
        bizId: hazardId,
        slotAssignments: hazardAttachments.slotAssignments,
        userId: ctx.userId,
      });
      boundAttachmentIds = bindRes.attachmentIds || [];
    }

    return {
      record: row,
      id: hazardId,
      smStatus: step.next.status,
      smVersion: 1,
      idempotent: false,
      source: sourceLabel,
      masterTable,
      attachmentIds: boundAttachmentIds,
    };
  });
}

async function loadHazardLocked(client, masterTable, hazardId) {
  const colMap = await getMasterColumnMap(client, masterTable);
  const cur = await client.query(`SELECT * FROM ${quoteIdent(masterTable)} WHERE id = $1 FOR UPDATE`, [hazardId]);
  const row = cur.rows && cur.rows[0];
  if (!row || (colMap.has('is_deleted') && row.is_deleted === true)) {
    throw new BizError(404, 'HAZARD_NOT_FOUND', '隐患记录不存在或已删除');
  }
  const wfRes = await client.query(
    'SELECT * FROM public.r04_biz_hazard_workflow WHERE master_table = $1 AND hazard_id = $2 FOR UPDATE',
    [masterTable, hazardId]
  );
  const wf = (wfRes.rows && wfRes.rows[0]) || null;
  const smStatus = wf ? wf.sm_status : legacyToSmStatus(row.status);
  if (!smStatus || !t2sm.HAZARD_TRANSITIONS[smStatus]) {
    throw new BizError(409, 'UNKNOWN_HAZARD_STATUS', `无法识别的隐患当前状态: ${String(row.status)}`);
  }
  const version = wf ? Number(wf.version) : 1;
  return { row, wf, colMap, smStatus, version };
}

async function updateMasterDynamic(client, masterTable, colMap, dataObj, updatesNow, id, extraWhere = '') {
  const cols = Object.keys(dataObj).filter((k) => colMap.has(k));
  const sets = cols.map((c, i) => `"${c}" = $${i + 2}`);
  const params = [id, ...cols.map((c) => dataObj[c])];
  if (updatesNow && colMap.has('updated_at')) {
    sets.push('"updated_at" = now()');
  }
  if (sets.length === 0) return null;
  const sql = `UPDATE ${quoteIdent(masterTable)} SET ${sets.join(', ')} WHERE id = $1${extraWhere} RETURNING *`;
  const r = await client.query(sql, params);
  return (r.rows && r.rows[0]) || null;
}

async function upsertHazardWorkflowVersion(client, {
  masterTable, hazardId, wf, smStatus, nextVersion, ctx, extraSets = {},
}) {
  if (!wf) {
    const ins = await client.query(
      `INSERT INTO public.r04_biz_hazard_workflow
         (master_table, hazard_id, sm_status, version, reporter_user_id, reporter_employee_id,
          assignee_employee_id, reviewer_user_id, reviewer_employee_id, rectification, source_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        masterTable, hazardId, smStatus, nextVersion,
        ctx.userId, ctx.employeeId,
        extraSets.assignee_employee_id !== undefined ? extraSets.assignee_employee_id : null,
        extraSets.reviewer_user_id !== undefined ? extraSets.reviewer_user_id : null,
        extraSets.reviewer_employee_id !== undefined ? extraSets.reviewer_employee_id : null,
        extraSets.rectification !== undefined ? extraSets.rectification : null,
        hazardSourceLabelFor(masterTable),
      ]
    );
    return ins.rows[0];
  }
  const r = await client.query(
    `UPDATE public.r04_biz_hazard_workflow
        SET sm_status = $3, version = $4,
            assignee_employee_id = COALESCE($5::bigint, assignee_employee_id),
            reviewer_user_id = COALESCE($6::integer, reviewer_user_id),
            reviewer_employee_id = COALESCE($7::bigint, reviewer_employee_id),
            rectification = COALESCE($8::text, rectification),
            updated_at = now()
      WHERE master_table = $1 AND hazard_id = $2
      RETURNING *`,
    [
      masterTable, hazardId, smStatus, nextVersion,
      extraSets.assignee_employee_id !== undefined ? extraSets.assignee_employee_id : null,
      extraSets.reviewer_user_id !== undefined ? extraSets.reviewer_user_id : null,
      extraSets.reviewer_employee_id !== undefined ? extraSets.reviewer_employee_id : null,
      extraSets.rectification !== undefined ? extraSets.rectification : null,
    ]
  );
  return r.rows[0];
}

async function assignHazard({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('mobile', 'POST', '/hazard/:id/assign', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);

  const assigneeEmployeeId = parsePositiveId(
    body.assigneeEmployeeId ?? body.responsibleEmployeeId ?? body.responsible_employee_id,
    'assigneeEmployeeId'
  );
  const comment = optionalText(body.comment, 'comment', 500);
  const colMapProbe = await getMasterColumnMap(dbPool, masterTable);
  const dl = assertDeadlineFieldsSupported(body, colMapProbe);
  const sourceLabel = hazardSourceLabelFor(masterTable);

  return runInTransaction(dbPool, async (client) => {
    await assertEmployeeActive(client, assigneeEmployeeId, 'assigneeEmployeeId');
    const loaded = await loadHazardLocked(client, masterTable, hazardId);
    assertHazardAuditActor(ctx);

    const step = applyHazardSmTransition(
      { id: hazardId, status: loaded.smStatus, auditSeq: 0 }, 'rectifying', ctx, 'assign', comment || '指派整改'
    );
    const seq = await getNextHazardAuditSeq(client, hazardId);
    await insertHazardAuditRow(client, hazardId, step.auditEntry.from, step.auditEntry.to, ctx, comment || '指派整改', seq);

    const nextVersion = loaded.version + 1;
    const masterData = { status: mapSmToLegacyStatus(step.next.status), responsible_id: assigneeEmployeeId };
    if (dl.deadlineDays !== null) masterData.deadline_days = dl.deadlineDays;
    if (dl.deadlineDate !== null) masterData.deadline_date = dl.deadlineDate;
    const updatedMaster = await updateMasterDynamic(client, masterTable, loaded.colMap, masterData, true, hazardId);

    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable, hazardId, wf: loaded.wf, smStatus: step.next.status, nextVersion, ctx,
      extraSets: { assignee_employee_id: assigneeEmployeeId },
    });

    return {
      record: updatedMaster || loaded.row,
      id: hazardId,
      smStatus: step.next.status,
      smVersion: Number(wf.version),
      assigneeEmployeeId,
      idempotent: false,
      source: sourceLabel,
      masterTable,
    };
  });
}

async function rectifyHazard({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('mobile', 'POST', '/hazard/:id/rectify', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);

  const rectification = requiredText(body.rectification ?? body.rectifyNote ?? body.measure, 'rectification', 2000);
  const comment = optionalText(body.comment, 'comment', 500) || rectification.slice(0, 500);
  const rectifyAttachments = normalizeAttachmentInput(body);
  const rectifySlots = {};
  for (const aid of rectifyAttachments.ids) rectifySlots[aid] = 'rectify';
  const sourceLabel = hazardSourceLabelFor(masterTable);

  return runInTransaction(dbPool, async (client) => {
    const loaded = await loadHazardLocked(client, masterTable, hazardId);
    assertHazardAuditActor(ctx);

    const isPriv = PRIVILEGED_ROLES.includes(ctx.role);
    const assigneeFromWf = loaded.wf && loaded.wf.assignee_employee_id != null ? Number(loaded.wf.assignee_employee_id) : null;
    const assigneeFromMaster = loaded.row.responsible_id != null ? Number(loaded.row.responsible_id) : null;
    const assigneeId = assigneeFromWf !== null ? assigneeFromWf : assigneeFromMaster;
    if (!isPriv && (assigneeId === null || Number(ctx.employeeId) !== assigneeId)) {
      throw new BizError(403, 'HAZARD_RECTIFY_FORBIDDEN', '仅被指派的整改责任人或管理角色可提交整改');
    }

    // t2 状态机：rectifying → rectified → rechecking（整改完成提交后进入待复查）
    const step1 = applyHazardSmTransition(
      { id: hazardId, status: loaded.smStatus, auditSeq: 0 }, 'rectified', ctx, 'rectify', comment
    );
    const step2 = applyHazardSmTransition(step1.next, 'rechecking', ctx, 'rectify', comment);

    let seq = await getNextHazardAuditSeq(client, hazardId);
    await insertHazardAuditRow(client, hazardId, step1.auditEntry.from, step1.auditEntry.to, ctx, comment, seq++);
    await insertHazardAuditRow(client, hazardId, step2.auditEntry.from, step2.auditEntry.to, ctx, comment, seq);

    const masterData = {
      status: mapSmToLegacyStatus(step2.next.status),
      fixer_id: ctx.employeeId,
      rectification,
      rectify_date: todayDateOnly(),
    };
    const updatedMaster = await updateMasterDynamic(client, masterTable, loaded.colMap, masterData, true, hazardId);

    const nextVersion = loaded.version + 1;
    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable, hazardId, wf: loaded.wf, smStatus: step2.next.status, nextVersion, ctx,
      extraSets: { rectification },
    });

    let boundAttachmentIds = [];
    if (rectifyAttachments.ids.length > 0) {
      const bindRes = await bindAttachments(client, {
        attachmentIds: rectifyAttachments.ids,
        bizType: 'hazard',
        bizId: hazardId,
        slotAssignments: rectifySlots,
        userId: ctx.userId,
      });
      boundAttachmentIds = bindRes.attachmentIds || [];
    }

    return {
      record: updatedMaster || { ...loaded.row, status: mapSmToLegacyStatus(step2.next.status) },
      id: hazardId,
      smStatus: step2.next.status,
      smVersion: Number(wf.version),
      rectification,
      idempotent: false,
      source: sourceLabel,
      masterTable,
      attachmentIds: boundAttachmentIds,
    };
  });
}

async function reviewHazard({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('mobile', 'POST', '/hazard/:id/review', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);

  const decision = body.decision;
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new BizError(400, 'INVALID_DECISION', "decision 只能是 'approved' 或 'rejected'");
  }
  const comment = optionalText(body.comment, 'comment', 500);
  if (decision === 'rejected' && !comment) {
    throw new BizError(400, 'REVIEW_COMMENT_REQUIRED', '复查退回（rejected）必须填写 comment 原因');
  }
  const targetSmStatus = decision === 'approved' ? 'closed' : 'rectifying';
  const sourceLabel = hazardSourceLabelFor(masterTable);

  return runInTransaction(dbPool, async (client) => {
    const loaded = await loadHazardLocked(client, masterTable, hazardId);
    assertHazardAuditActor(ctx);

    if (body.expectedVersion !== undefined && body.expectedVersion !== null && body.expectedVersion !== '') {
      if (!isPositiveInt(body.expectedVersion) || Number(body.expectedVersion) !== loaded.version) {
        throw new BizError(409, 'VERSION_CONFLICT', '隐患记录版本已变化，请刷新后重试');
      }
    }

    // 终态 closed 或非法状态跳变均由 stateMachine 抛 409（TERMINAL_STATE_IMMUTABLE / ILLEGAL_TRANSITION）
    const step = applyHazardSmTransition(
      { id: hazardId, status: loaded.smStatus, auditSeq: 0 }, targetSmStatus, ctx, 'review', comment
    );

    const seq = await getNextHazardAuditSeq(client, hazardId);
    await insertHazardAuditRow(client, hazardId, step.auditEntry.from, step.auditEntry.to, ctx, comment, seq);

    const nextVersion = loaded.version + 1;
    const masterData = {
      status: mapSmToLegacyStatus(step.next.status),
      review_result: decision === 'approved' ? 'pass' : 'fail',
      review_date: todayDateOnly(),
    };
    const updatedMaster = await updateMasterDynamic(client, masterTable, loaded.colMap, masterData, true, hazardId);

    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable, hazardId, wf: loaded.wf, smStatus: step.next.status, nextVersion, ctx,
      extraSets: { reviewer_user_id: ctx.userId, reviewer_employee_id: ctx.employeeId },
    });

    return {
      record: updatedMaster || { ...loaded.row, status: mapSmToLegacyStatus(step.next.status) },
      id: hazardId,
      smStatus: step.next.status,
      smVersion: Number(wf.version),
      decision,
      idempotent: false,
      source: sourceLabel,
      masterTable,
    };
  });
}

// ═══════════════════════ R29：PC 隐患剩余操作统一 PG 服务（编辑/软删除/附件/版本/提醒） ═══════════════════════

const HAZARD_EDIT_ALLOWED_SM = Object.freeze(['submitted', 'rectifying']);
const HAZARD_DELETE_ALLOWED_SM = Object.freeze(['submitted']);
const HAZARD_EDIT_PROTECTED_KEYS = Object.freeze([
  'status', 'smStatus', 'is_deleted', 'isDeleted', 'reviewResult', 'review_result',
  'reviewDate', 'review_date', 'reviewerId', 'reviewer_id', 'reviewerEmployeeId',
  'rectification', 'rectifyDate', 'rectify_date', 'correctorId', 'corrector_id',
  'fixerId', 'fixer_id', 'assigneeEmployeeId', 'assignee_employee_id', 'responsibleId',
]);

function buildHazardEditData(body, colMap) {
  if (!isPlainObject(body)) throw new BizError(400, 'INVALID_BODY', '请求体必须为 JSON 对象');
  const hit = HAZARD_EDIT_PROTECTED_KEYS.filter((k) => body[k] !== undefined);
  if (hit.length > 0) {
    throw new BizError(400, 'HAZARD_PROTECTED_FIELD', `普通编辑不得修改受保护字段: ${hit.join(', ')}`);
  }
  const data = {};
  if (body.description !== undefined) data.description = requiredText(body.description, 'description', 500);
  if (body.measure !== undefined) data.measure = optionalText(body.measure, 'measure', 1000);
  if (body.hazardType !== undefined || body.hazard_type !== undefined) {
    data.hazard_type = optionalText(body.hazardType ?? body.hazard_type, 'hazardType', 100);
  }
  if (body.location !== undefined) data.location = optionalText(body.location, 'location', 200);
  if (body.riskLevel !== undefined || body.risk_level !== undefined) {
    data.risk_level = optionalText(body.riskLevel ?? body.risk_level, 'riskLevel', 50);
  }
  if (body.remark !== undefined) data.remark = optionalText(body.remark, 'remark', 1000);
  const hazardDateRaw = body.hazardDate ?? body.hazard_date ?? body.checkDate;
  if (hazardDateRaw !== undefined) {
    if (hazardDateRaw === null || hazardDateRaw === '') data.hazard_date = null;
    else data.hazard_date = parseDateOnly(hazardDateRaw, 'hazardDate');
  }
  const fixDateRaw = body.fixDate ?? body.fix_date;
  if (fixDateRaw !== undefined) {
    if (fixDateRaw === null || fixDateRaw === '') data.fix_date = null;
    else data.fix_date = parseDateOnly(fixDateRaw, 'fixDate');
  }
  const dl = assertDeadlineFieldsSupported(body, colMap);
  if (dl.deadlineDays !== null) data.deadline_days = dl.deadlineDays;
  if (dl.deadlineDate !== null) data.deadline_date = dl.deadlineDate;
  if (Object.keys(data).length === 0) throw new BizError(400, 'NO_EDITABLE_FIELDS', '没有可编辑的隐患字段');
  return { data, changedFields: Object.keys(data) };
}

async function appendHazardVersion(client, { hazardId, version, changeType, summary, changedBy }) {
  await client.query(
    `INSERT INTO public.hazard_versions (hazard_id, version, change_type, change_summary, changed_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [hazardId, String(version).slice(0, 32), changeType, summary || null, changedBy ? String(changedBy).slice(0, 64) : null]
  );
}

function actorLabel(ctx) {
  return ctx.username || (ctx.employeeId != null ? `employee:${ctx.employeeId}` : `user:${ctx.userId}`);
}

async function updateHazard({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('hse', 'PUT', '/hazard/:id', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);
  const sourceLabel = hazardSourceLabelFor(masterTable);

  return runInTransaction(dbPool, async (client) => {
    const loaded = await loadHazardLocked(client, masterTable, hazardId);
    assertHazardAuditActor(ctx);
    if (!HAZARD_EDIT_ALLOWED_SM.includes(loaded.smStatus)) {
      throw new BizError(409, 'HAZARD_EDIT_STATE_FORBIDDEN', `当前状态（${loaded.smStatus}）不允许普通编辑；仅 submitted / rectifying 可编辑`);
    }
    if (body.expectedVersion !== undefined && body.expectedVersion !== null && body.expectedVersion !== '') {
      if (!isPositiveInt(body.expectedVersion) || Number(body.expectedVersion) !== loaded.version) {
        throw new BizError(409, 'VERSION_CONFLICT', '隐患记录版本已变化，请刷新后重试');
      }
    }
    const { data, changedFields } = buildHazardEditData(body, loaded.colMap);
    const updatedMaster = await updateMasterDynamic(client, masterTable, loaded.colMap, data, true, hazardId);
    if (!updatedMaster) throw new BizError(409, 'HAZARD_UPDATE_REJECTED', '隐患主表未发生更新');
    const nextVersion = loaded.version + 1;
    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable, hazardId, wf: loaded.wf, smStatus: loaded.smStatus, nextVersion, ctx,
    });
    await appendHazardVersion(client, {
      hazardId,
      version: `v${nextVersion}`,
      changeType: 'update',
      summary: `普通编辑字段: ${changedFields.join(', ')}`,
      changedBy: actorLabel(ctx),
    });
    return {
      record: updatedMaster,
      id: hazardId,
      smStatus: loaded.smStatus,
      smVersion: Number(wf.version),
      changedFields,
      idempotent: false,
      source: sourceLabel,
      masterTable,
    };
  });
}

async function softDeleteHazard({ dbPool, user, actor, id, body = {} }) {
  assertServiceAccess('hse', 'POST', '/hazard/:id/delete', user, actor);
  const masterTable = await getApprovedHazardTable(dbPool);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertNotAmbiguousHazardFields(body);
  const reason = optionalText(body.reason ?? body.comment, 'reason', 500) || '管理端软删除';
  const sourceLabel = hazardSourceLabelFor(masterTable);
  if (!masterTable || !HAZARD_ALLOWED_MASTER_TABLES.includes(masterTable)) {
    throw new BizError(400, 'HAZARD_MASTER_NOT_APPROVED', '隐患主表未获批准');
  }

  return runInTransaction(dbPool, async (client) => {
    const loaded = await loadHazardLocked(client, masterTable, hazardId);
    assertHazardAuditActor(ctx);
    if (!HAZARD_DELETE_ALLOWED_SM.includes(loaded.smStatus)) {
      throw new BizError(409, 'HAZARD_DELETE_STATE_FORBIDDEN', `当前状态（${loaded.smStatus}）不允许删除；仅 submitted（已上报未指派）可软删除`);
    }
    if (body.expectedVersion !== undefined && body.expectedVersion !== null && body.expectedVersion !== '') {
      if (!isPositiveInt(body.expectedVersion) || Number(body.expectedVersion) !== loaded.version) {
        throw new BizError(409, 'VERSION_CONFLICT', '隐患记录版本已变化，请刷新后重试');
      }
    }
    const delData = { is_deleted: true };
    const deleted = await updateMasterDynamic(client, masterTable, loaded.colMap, delData, true, hazardId);
    if (!deleted) throw new BizError(409, 'HAZARD_DELETE_REJECTED', '隐患主表未发生软删除');
    const nextVersion = loaded.version + 1;
    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable, hazardId, wf: loaded.wf, smStatus: loaded.smStatus, nextVersion, ctx,
    });
    await appendHazardVersion(client, {
      hazardId,
      version: `v${nextVersion}`,
      changeType: 'delete',
      summary: `软删除: ${reason}（历史业务记录保留，未物理删除）`,
      changedBy: actorLabel(ctx),
    });
    return {
      id: hazardId,
      deleted: true,
      softDeleted: true,
      reason,
      smStatus: loaded.smStatus,
      smVersion: Number(wf.version),
      source: sourceLabel,
      masterTable,
    };
  });
}

async function assertHazardExistsForAttachment(db, hazardId, { allowDeleted = true } = {}) {
  const r = await db.query('SELECT id, is_deleted FROM public.hazards WHERE id = $1', [hazardId]);
  const row = r.rows && r.rows[0];
  if (!row) throw new BizError(404, 'HAZARD_NOT_FOUND', '隐患记录不存在');
  if (!allowDeleted && row.is_deleted === true) throw new BizError(404, 'HAZARD_NOT_FOUND', '隐患记录不存在或已删除');
  return row;
}

async function uploadHazardAttachment({ dbPool, storage, user, actor, id, file, body = {} }) {
  assertServiceAccess('hse', 'POST', '/hazard/:id/attachments', user, actor);
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertHazardAuditActor(ctx);
  if (!storage) throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '附件存储未就绪');
  if (!file || !file.buffer) throw new BizError(400, 'ATTACHMENT_REQUIRED', '请上传图片文件');
  await assertHazardExistsForAttachment(dbPool, hazardId, { allowDeleted: false });

  const slotInput = optionalText(body.slot, 'slot', 32) || 'scene';
  const uploaded = await storageUploadAttachment({
    db: dbPool,
    storage,
    actor: { userId: ctx.userId, employeeId: ctx.employeeId },
    file,
    slot: slotInput,
    env: process.env.ATTACHMENT_ENV,
  });
  const attachmentId = parsePositiveId(uploaded.attachmentId, 'attachmentId');
  try {
    return await runInTransaction(dbPool, async (client) => {
      const loaded = await loadHazardLocked(client, 'hazards', hazardId);
      const bindRes = await bindAttachments(client, {
        attachmentIds: [attachmentId],
        bizType: 'hazard',
        bizId: hazardId,
        slotAssignments: { [String(attachmentId)]: slotInput },
        userId: ctx.userId,
      });
      const rowRes = await client.query('SELECT * FROM public.biz_attachments WHERE id = $1', [attachmentId]);
      const row = rowRes.rows && rowRes.rows[0];
      const nextVersion = loaded.version + 1;
      const wf = await upsertHazardWorkflowVersion(client, {
        masterTable: 'hazards', hazardId, wf: loaded.wf, smStatus: loaded.smStatus, nextVersion, ctx,
      });
      await appendHazardVersion(client, {
        hazardId,
        version: `v${nextVersion}`,
        changeType: 'create',
        summary: `上传附件 ${row && row.original_name ? row.original_name : attachmentId}`,
        changedBy: actorLabel(ctx),
      });
      return {
        attachment: row,
        attachmentId,
        boundCount: bindRes.boundCount,
        id: hazardId,
        smVersion: Number(wf.version),
        source: hazardSourceLabelFor('hazards'),
        masterTable: 'hazards',
      };
    });
  } catch (err) {
    try {
      const orphanRes = await dbPool.query(
        "UPDATE public.biz_attachments SET status='orphan', updated_at=now() WHERE id=$1 AND status='staging' RETURNING bucket, object_key",
        [attachmentId]
      );
      const orphan = orphanRes.rows && orphanRes.rows[0];
      if (orphan && orphan.object_key) {
        await storage.delete({ bucket: orphan.bucket, key: orphan.object_key });
      }
    } catch (_e) { /* 补偿尽力而为，保留原始失败 */ }
    throw err;
  }
}

async function listHazardAttachments({ dbPool, user, actor, id }) {
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!PRIVILEGED_ROLES.includes(ctx.role)) {
    throw new BizError(403, 'ROLE_NOT_PERMITTED', '当前角色无权访问该接口');
  }
  const hazard = await assertHazardExistsForAttachment(dbPool, hazardId);
  const wfRes = await dbPool.query(
    'SELECT version FROM public.r04_biz_hazard_workflow WHERE master_table = $1 AND hazard_id = $2',
    ['hazards', hazardId]
  );
  const wfVersion = wfRes.rows && wfRes.rows[0] ? Number(wfRes.rows[0].version) : 1;
  const unifiedRes = await dbPool.query(
    `SELECT * FROM public.biz_attachments
      WHERE biz_type = 'hazard' AND biz_id = $1 AND status = 'bound'
      ORDER BY id DESC`,
    [hazardId]
  );
  const unified = (unifiedRes.rows || []).map((r) => ({
    id: Number(r.id),
    hazardId,
    filename: r.object_key,
    originalName: r.original_name || `attachment-${r.id}`,
    fileType: r.mime_type || 'application/octet-stream',
    fileSize: Number(r.size_bytes || 0),
    fileUrl: `/api/hse/v1/hazard/${hazardId}/attachments/${r.id}/content`,
    version: `v${wfVersion}`,
    uploadedBy: r.uploader_user_id != null ? String(r.uploader_user_id) : null,
    isLatest: true,
    isDeleted: false,
    canDelete: true,
    source: 'biz_attachments',
    createdAt: toIsoFromDb(r.created_at),
    updatedAt: toIsoFromDb(r.updated_at || r.created_at),
  }));
  let legacy = [];
  try {
    const legacyRes = await dbPool.query(
      'SELECT * FROM public.hazard_attachments WHERE hazard_id = $1 AND is_deleted = FALSE ORDER BY is_latest DESC, created_at DESC',
      [hazardId]
    );
    legacy = (legacyRes.rows || []).map((r) => ({
      id: -Number(r.id),
      hazardId,
      filename: r.filename,
      originalName: r.original_name || r.filename || `legacy-${r.id}`,
      fileType: r.file_type || 'document',
      fileSize: Number(r.file_size || 0),
      fileUrl: `/api/hse/v1/hazard/${hazardId}/attachments/${-Number(r.id)}/content`,
      version: r.version || '1.0',
      uploadedBy: r.uploaded_by || null,
      isLatest: Boolean(r.is_latest),
      isDeleted: false,
      canDelete: false,
      source: 'legacy_hazard_attachments_readonly',
      createdAt: toIsoFromDb(r.created_at),
      updatedAt: toIsoFromDb(r.updated_at || r.created_at),
    }));
  } catch (e) {
    if (!e || e.code !== '42P01') throw e;
  }
  return {
    items: [...unified, ...legacy],
    unifiedCount: unified.length,
    legacyCount: legacy.length,
    hazardDeleted: Boolean(hazard.is_deleted),
    source: 'biz_attachments+legacy_hazard_attachments_readonly',
  };
}

async function deleteHazardAttachment({ dbPool, user, actor, id, attachmentId, body = {} }) {
  assertServiceAccess('hse', 'POST', '/hazard/:id/attachments/:aid/delete', user, actor);
  const hazardId = parsePositiveId(id, 'id');
  const aid = parsePositiveId(attachmentId, 'attachmentId');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  assertHazardAuditActor(ctx);
  const reason = optionalText(body.reason ?? body.comment, 'reason', 500) || '管理端软删除附件';
  return runInTransaction(dbPool, async (client) => {
    const loaded = await loadHazardLocked(client, 'hazards', hazardId);
    const attRes = await client.query(
      'SELECT * FROM public.biz_attachments WHERE id = $1 FOR UPDATE',
      [aid]
    );
    const att = attRes.rows && attRes.rows[0];
    if (!att || att.biz_type !== 'hazard' || Number(att.biz_id) !== hazardId) {
      throw new BizError(404, 'ATTACHMENT_NOT_FOUND', '附件不存在或不属于该隐患');
    }
    if (att.status === 'deleted') throw new BizError(409, 'ATTACHMENT_ALREADY_DELETED', '附件已删除');
    if (att.status !== 'bound') throw new BizError(409, 'ATTACHMENT_INVALID_STATE', `附件当前状态(${att.status})不可删除`);
    await client.query(
      "UPDATE public.biz_attachments SET status='deleted', updated_at=now() WHERE id=$1",
      [aid]
    );
    const nextVersion = loaded.version + 1;
    const wf = await upsertHazardWorkflowVersion(client, {
      masterTable: 'hazards', hazardId, wf: loaded.wf, smStatus: loaded.smStatus, nextVersion, ctx,
    });
    await appendHazardVersion(client, {
      hazardId,
      version: `v${nextVersion}`,
      changeType: 'delete',
      summary: `软删除附件 ${att.original_name || aid}: ${reason}（对象保留，仅状态置 deleted）`,
      changedBy: actorLabel(ctx),
    });
    return {
      id: hazardId,
      attachmentId: aid,
      deleted: true,
      softDeleted: true,
      smVersion: Number(wf.version),
      source: hazardSourceLabelFor('hazards'),
      masterTable: 'hazards',
    };
  });
}

function resolveLegacyAttachmentFile(row) {
  const serverRoot = path.resolve(__dirname, '..');
  const uploadBase = path.resolve(serverRoot, process.env.UPLOAD_DIR || './uploads');
  const docsBase = path.resolve(uploadBase, 'documents');
  const candidates = [];
  if (row.filename) candidates.push(path.resolve(docsBase, path.basename(String(row.filename))));
  if (row.file_url) {
    try {
      const u = new URL(String(row.file_url), 'http://local');
      const bn = path.basename(u.pathname || '');
      if (bn) candidates.push(path.resolve(docsBase, bn));
    } catch (_e) { /* ignore */ }
  }
  for (const cand of candidates) {
    if (!cand.startsWith(docsBase + path.sep)) continue;
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

async function getHazardAttachmentContent({ dbPool, storage, user, actor, id, attachmentId }) {
  const hazardId = parsePositiveId(id, 'id');
  const ctx = await resolveActorContext(dbPool, { user, actor });
  if (!PRIVILEGED_ROLES.includes(ctx.role)) {
    throw new BizError(403, 'ROLE_NOT_PERMITTED', '当前角色无权访问该接口');
  }
  const rawAid = String(attachmentId == null ? '' : attachmentId).trim();
  if (/^-\d+$/.test(rawAid)) {
    const legacyId = parsePositiveId(rawAid.slice(1), 'attachmentId');
    await assertHazardExistsForAttachment(dbPool, hazardId);
    let row;
    try {
      const r = await dbPool.query(
        'SELECT * FROM public.hazard_attachments WHERE id = $1 AND hazard_id = $2 AND is_deleted = FALSE',
        [legacyId, hazardId]
      );
      row = r.rows && r.rows[0];
    } catch (e) {
      if (e && e.code === '42P01') throw new BizError(404, 'ATTACHMENT_NOT_FOUND', '旧附件表不存在或历史附件不可用');
      throw e;
    }
    if (!row) throw new BizError(404, 'ATTACHMENT_NOT_FOUND', '历史附件不存在');
    const filePath = resolveLegacyAttachmentFile(row);
    if (!filePath) throw new BizError(404, 'ATTACHMENT_FILE_MISSING', '历史附件文件缺失');
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream');
    const buffer = fs.readFileSync(filePath);
    return {
      attachmentId: String(-legacyId),
      legacyAttachmentId: legacyId,
      buffer,
      mimeType,
      sizeBytes: buffer.length,
      originalName: row.original_name || row.filename || `legacy-${legacyId}`,
      source: 'legacy_hazard_attachments_readonly',
    };
  }

  const aid = parsePositiveId(rawAid, 'attachmentId');
  const attRow = await dbPool.query(
    "SELECT id, biz_type, biz_id, status, original_name FROM public.biz_attachments WHERE id = $1",
    [aid]
  );
  const att = attRow.rows && attRow.rows[0];
  if (!att || att.biz_type !== 'hazard' || Number(att.biz_id) !== hazardId) {
    throw new BizError(404, 'ATTACHMENT_NOT_FOUND', '附件不存在或不属于该隐患');
  }
  const content = await getAttachmentContent({ dbPool, storage, user, actor, id: aid });
  return { ...content, source: 'biz_attachments' };
}

async function listHighRiskHazards({ dbPool }) {
  if (!dbPool || typeof dbPool.query !== 'function') throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据库连接池未就绪');
  const r = await dbPool.query(`
    SELECT h.id, h.description, h.location, h.status,
           COALESCE(h.risk_level, h.level) AS "riskLevel",
           h.hazard_date AS "checkDate",
           h.deadline_days AS "deadlineDays",
           e.name AS "responsibleName"
      FROM public.hazards h
      LEFT JOIN public.v_employee_current e ON e.employee_id = h.responsible_id
     WHERE h.is_deleted = FALSE
       AND h.status <> 'closed'
       AND COALESCE(h.risk_level, h.level) IN ('重大', '一级', 'high', 'critical')
     ORDER BY h.hazard_date DESC NULLS LAST, h.id DESC`);
  return { list: r.rows || [], total: (r.rows || []).length, source: 'hazards_pg_reminders_high_risk' };
}

async function listOverdueHazards({ dbPool }) {
  if (!dbPool || typeof dbPool.query !== 'function') throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据库连接池未就绪');
  const r = await dbPool.query(`
    SELECT h.id, h.description, h.location, h.status,
           COALESCE(h.risk_level, h.level) AS "riskLevel",
           h.hazard_date AS "checkDate",
           h.deadline_days AS "deadlineDays",
           e.name AS "responsibleName",
           ROUND(EXTRACT(DAY FROM AGE(CURRENT_DATE, COALESCE(h.deadline_date::timestamp, h.hazard_date + (h.deadline_days || ' days')::interval))))::int AS "overdueDays"
      FROM public.hazards h
      LEFT JOIN public.v_employee_current e ON e.employee_id = h.responsible_id
     WHERE h.is_deleted = FALSE
       AND h.status <> 'closed'
       AND COALESCE(h.deadline_date::timestamp, h.hazard_date + (h.deadline_days || ' days')::interval) < CURRENT_DATE
     ORDER BY "overdueDays" DESC NULLS LAST, h.id DESC`);
  return { list: r.rows || [], total: (r.rows || []).length, source: 'hazards_pg_reminders_overdue' };
}

async function getResponsibleOverdueAnalysis({ dbPool }) {
  if (!dbPool || typeof dbPool.query !== 'function') throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据库连接池未就绪');
  const r = await dbPool.query(`
    SELECT e.employee_id AS "responsibleId", e.name AS "responsibleName",
           e.org_name AS department, e.position_name AS position,
           COUNT(*)::int AS "totalHazards",
           SUM(CASE WHEN h.status = 'closed' THEN 1 ELSE 0 END)::int AS "closedHazards",
           SUM(CASE WHEN h.status <> 'closed' AND COALESCE(h.deadline_date::timestamp, h.hazard_date + (h.deadline_days || ' days')::interval) < CURRENT_DATE THEN 1 ELSE 0 END)::int AS "overdueHazards"
      FROM public.hazards h
      LEFT JOIN public.v_employee_current e ON e.employee_id = h.responsible_id
     WHERE h.is_deleted = FALSE AND h.responsible_id IS NOT NULL
     GROUP BY e.employee_id, e.name, e.org_name, e.position_name
     ORDER BY "overdueHazards" DESC, "totalHazards" DESC
     LIMIT 30`);
  return { list: r.rows || [], total: (r.rows || []).length, source: 'hazards_pg_analysis_responsible_overdue' };
}

// ═══════════════════════ 附件受权字节读取 与 PC 统计总览 ═══════════════════════

async function getAttachmentContent({ dbPool, storage, user, actor, id }) {
  assertServiceAccess('mobile', 'GET', '/attachments/:id/content', user, actor);
  const ctx = await resolveActorContext(dbPool, { user, actor });
  return storageGetContent({
    db: dbPool,
    storage,
    user: { id: ctx.userId, role: ctx.role, department: ctx.department },
    employeeId: ctx.employeeId,
    attachmentId: id,
  });
}

async function getStatsOverview({ dbPool, env = process.env }) {
  if (!dbPool || typeof dbPool.query !== 'function') {
    throw new BizError(503, 'STORAGE_NOT_PROVISIONED', '数据库连接池未就绪');
  }

  const safeProbe = async (fn, unavailableMeta = {}) => {
    try {
      return await fn();
    } catch (e) {
      if (e && (e.code === '42P01' || e.code === '42703')) {
        return { status: 'UNAVAILABLE', errorCode: e.code === '42P01' ? 'TABLE_NOT_FOUND' : 'COLUMN_NOT_FOUND', ...unavailableMeta };
      }
      return { status: 'UNAVAILABLE', errorCode: 'QUERY_FAILED', ...unavailableMeta };
    }
  };

  const [patrol, training, threeViolations, hazards, attachments, employeeActive] = await Promise.all([
    safeProbe(async () => {
      const r = await dbPool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE inspected_at >= CURRENT_DATE AND inspected_at < CURRENT_DATE + 1)::int AS today,
                count(*) FILTER (WHERE date_trunc('month', inspected_at) = date_trunc('month', CURRENT_DATE))::int AS month,
                count(*) FILTER (WHERE inspected_at >= now() - interval '30 days')::int AS last30
           FROM public.r04_grid_inspection_records`
      );
      const row = r.rows[0];
      return { status: 'OK', source: 'r04_grid_inspection_records', total: row.total, today: row.today, month: row.month, last30Days: row.last30 };
    }, { source: 'r04_grid_inspection_records' }),

    safeProbe(async () => {
      const r = await dbPool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE review_status = 'pending')::int AS pending,
                count(*) FILTER (WHERE review_status = 'approved')::int AS approved,
                count(*) FILTER (WHERE review_status = 'rejected')::int AS rejected
           FROM public.training_activity_records
          WHERE record_status = 'active'`
      );
      return { status: 'OK', source: 'training_activity_records', recordStatus: 'active', ...r.rows[0] };
    }, { source: 'training_activity_records' }),

    safeProbe(async () => {
      const r = await dbPool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE review_status = 'pending')::int AS pending,
                count(*) FILTER (WHERE review_status = 'approved')::int AS approved,
                count(*) FILTER (WHERE review_status = 'rejected')::int AS rejected
           FROM public.r04_three_violation_records`
      );
      return { status: 'OK', source: 'r04_three_violation_records', ...r.rows[0] };
    }, { source: 'r04_three_violation_records' }),

    safeProbe(async () => {
      const r = await dbPool.query(
        `SELECT status, count(*)::int AS n FROM public.hazards WHERE is_deleted = false GROUP BY status`
      );
      const byStatus = { discovered: 0, processing: 0, pending_review: 0, closed: 0, other: 0 };
      let total = 0;
      for (const item of r.rows) {
        const n = Number(item.n) || 0;
        total += n;
        const c = toCanonicalStatus(item.status);
        if (Object.prototype.hasOwnProperty.call(byStatus, c) && c !== 'other') byStatus[c] += n;
        else byStatus.other += n;
      }
      return {
        status: 'OK',
        source: HAZARD_SOURCE_LABEL,
        masterTable: 'hazards',
        pendingDecision: false,
        note: 'public.hazards 为唯一正式隐患业务主表（HSE-R30 WP-A 锁定）',
        masterWriteApproved: env.HSE_HAZARD_WRITE_ENABLED === 'true' && env.HAZARD_MASTER_TABLE === 'hazards',
        total,
        openCount: total - byStatus.closed,
        byStatus,
      };
    }, { source: HAZARD_SOURCE_LABEL, pendingDecision: false }),

    safeProbe(async () => {
      const r = await dbPool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status = 'bound')::int AS bound,
                count(*) FILTER (WHERE status = 'staging')::int AS staging
           FROM public.biz_attachments
          WHERE status <> 'deleted'`
      );
      return { status: 'OK', source: 'biz_attachments', ...r.rows[0] };
    }, { source: 'biz_attachments' }),

    safeProbe(async () => {
      const r = await dbPool.query('SELECT count(*)::int AS total FROM public.employee WHERE is_deleted = false');
      return { status: 'OK', source: 'employee', total: r.rows[0].total };
    }, { source: 'employee' }),
  ]);

  const metricErrors = {};
  for (const [k, m] of Object.entries({ patrol, training, threeViolations, hazards, attachments, employeeActive })) {
    if (!m || m.status !== 'OK') metricErrors[k] = (m && m.errorCode) || 'QUERY_FAILED';
  }

  return {
    generatedAt: new Date().toISOString(),
    patrol,
    training,
    threeViolations,
    hazards,
    attachments,
    // 平铺指标字段（遵循 Vben 直取 data 与缺表 null 诚实降级约定，同时保留上方分组结构兼容既有调用方）
    trainingTotal: training.status === 'OK' ? training.total : null,
    trainingPendingReview: training.status === 'OK' ? training.pending : null,
    trainingApproved: training.status === 'OK' ? training.approved : null,
    patrolTotal: patrol.status === 'OK' ? patrol.total : null,
    patrolLast30Days: patrol.status === 'OK' ? patrol.last30Days : null,
    openHazardCount: hazards.status === 'OK' ? hazards.openCount : null,
    threeViolationTotal: threeViolations.status === 'OK' ? threeViolations.total : null,
    threeViolationPendingReview: threeViolations.status === 'OK' ? threeViolations.pending : null,
    employeeActiveCount: employeeActive.status === 'OK' ? employeeActive.total : null,
    openHazardSource: HAZARD_SOURCE_LABEL,
    degraded: Object.keys(metricErrors).length > 0,
    metricErrors,
  };
}

module.exports = {
  BizError,
  normalizeError,
  resolveActorContext,
  assertServiceAccess,
  getApprovedHazardTable,
  HAZARD_ALLOWED_MASTER_TABLES,
  createPatrol,
  updatePatrol,
  getPatrolDetail,
  reviewPatrol,
  reviewTraining,
  createThreeViolation,
  updateThreeViolation,
  reviewThreeViolation,
  updateMyProfile,
  reportHazard,
  assignHazard,
  rectifyHazard,
  reviewHazard,
  updateHazard,
  softDeleteHazard,
  uploadHazardAttachment,
  listHazardAttachments,
  deleteHazardAttachment,
  getHazardAttachmentContent,
  listHighRiskHazards,
  listOverdueHazards,
  getResponsibleOverdueAnalysis,
  getAttachmentContent,
  getStatsOverview,
};
