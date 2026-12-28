/**
 * HSE-R04-P02 WP-A：R04 Repository 基座（fail-closed）
 *
 * 边界：
 * - 复用现有 server/config/db.js 的 pg Pool 契约与 activityService 的手写事务模式
 *   （BEGIN → 业务 SQL + enqueueOutbox → COMMIT / ROLLBACK），零新增依赖。
 * - 绝不连接生产库；本基座只在调用方注入 dbPool（或注入 tx client）后运行。
 * - fail-closed：连接失败、表不存在(42P01)、事务失败 → 受控错误码，绝不返回伪造空数据。
 * - C-03~C-07 未批准字段不进 SQL（见 sql-drafts/ 内 BLOCKED 标记）。
 */
'use strict'

// toRepositoryError 产生的数据库包装错误码（对外响应 message 必须脱敏的权威枚举集合）
const PG_WRAPPED_ERROR_CODES = Object.freeze([
  'STORAGE_NOT_PROVISIONED',
  'CONNECTION_FAILED',
  'DUPLICATE_KEY',
  'SERIALIZATION_FAILURE',
  'DEADLOCK_DETECTED',
  'FK_VIOLATION',
  'DB_ERROR',
])

class RepositoryError extends Error {
  // 第 4 个可选参数仅用于携带非枚举 cause（诊断链），保持函数 length 为 3，原 3 参调用完全不变
  constructor(code, message, httpStatus, options = {}) {
    super(message || code)
    this.name = 'RepositoryError'
    this.code = code
    this.httpStatus = httpStatus || 503
    if (options && options.cause !== undefined) {
      Object.defineProperty(this, 'cause', {
        value: options.cause, writable: true, configurable: true, enumerable: false,
      })
    }
  }
}

/** 判定 PG 错误类别（与 T0 isUndefinedTable 同口径） */
function classifyPgError(pgErr) {
  if (!pgErr) return { code: 'UNKNOWN', httpStatus: 500 }
  const code = pgErr.code
  const msg = String(pgErr.message || '')
  if (code === '42P01' || /relation .* does not exist/i.test(msg)) return { code: 'STORAGE_NOT_PROVISIONED', httpStatus: 503 }
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === '28P01' || code === '3D000') return { code: 'CONNECTION_FAILED', httpStatus: 503 }
  if (code === '23505') return { code: 'DUPLICATE_KEY', httpStatus: 409 }
  if (code === '40001') return { code: 'SERIALIZATION_FAILURE', httpStatus: 409 }
  if (code === '40P01') return { code: 'DEADLOCK_DETECTED', httpStatus: 409 }
  if (code === '23503') return { code: 'FK_VIOLATION', httpStatus: 409 }
  return { code: 'DB_ERROR', httpStatus: 500, detail: msg }
}

function toRepositoryError(pgErr) {
  const c = classifyPgError(pgErr)
  return new RepositoryError(c.code, c.detail || pgErr && pgErr.message, c.httpStatus, { cause: pgErr })
}

/**
 * 事务运行器：注入 pool（现有 server/config/db.js 的 pg Pool）或 client。
 * - pool 模式：pool.connect() → BEGIN → fn(client) → COMMIT；fn 抛错 → ROLLBACK 并重抛受控错误。
 * - client 模式：直接使用调用方事务 client（不 COMMIT/ROLLBACK，由外层负责）——透传契约。
 */
async function withTx(poolOrClient, fn, { useExternalClient = null } = {}) {
  let client = null
  let ownsConnection = false
  try {
    if (useExternalClient) {
      client = useExternalClient
    } else if (typeof poolOrClient.connect === 'function') {
      client = await poolOrClient.connect()
      ownsConnection = true
      await client.query('BEGIN')
    } else {
      client = poolOrClient
    }
    const result = await fn(client)
    if (ownsConnection) await client.query('COMMIT')
    return result
  } catch (e) {
    try { if (ownsConnection && client) await client.query('ROLLBACK') } catch (_rollbackErr) { /* 原错误优先 */ }
    throw e instanceof RepositoryError ? e : (e && e.code && e.code.length === 5 ? toRepositoryError(e) : e)
  } finally {
    if (ownsConnection && client && typeof client.release === 'function') client.release()
  }
}

/** 单条只读查询（无事务）；fail-closed 转受控错误 */
async function queryOne(pool, sql, params) {
  try {
    const r = await pool.query(sql, params || [])
    return r.rows
  } catch (e) {
    throw toRepositoryError(e)
  }
}

/**
 * R04 新迁移编号登记（对账实测：server/db/migrations 仅 001_r03_core_tables.sql；任务书所述"002~010"
 * 未在仓库中发现——不得虚构占用）。R04 草案编号从 035 起（与 T0 受控错误文案中"035-040"口径一致）。
 */
const R04_MIGRATION_DRAFTS = [
  { version: '035', name: 'r04_induction_records_DRAFT', file: '035_r04_induction_records_DRAFT.sql', gate: 'C-05', status: 'DRAFT_NOT_RUN' },
  { version: '036', name: 'r04_grid_inspection_records_DRAFT', file: '036_r04_grid_inspection_records_DRAFT.sql', gate: 'C-07', status: 'DRAFT_NOT_RUN' },
  { version: '037', name: 'r04_hazard_transition_audit_DRAFT', file: '037_r04_hazard_transition_audit_DRAFT.sql', gate: 'C-03', status: 'DRAFT_NOT_RUN' },
  { version: '038', name: 'r04_three_violation_records_DRAFT', file: '038_r04_three_violation_records_DRAFT.sql', gate: 'C-03', status: 'DRAFT_NOT_RUN' },
]

/** 迁移编号冲突检查：与既有账本版本比对（注入已应用版本列表） */
function checkVersionConflicts(existingVersions) {
  const existing = new Set(existingVersions || [])
  return R04_MIGRATION_DRAFTS
    .filter((d) => existing.has(d.version))
    .map((d) => ({ version: d.version, conflict: true }))
}

module.exports = {
  RepositoryError,
  PG_WRAPPED_ERROR_CODES,
  classifyPgError,
  toRepositoryError,
  withTx,
  queryOne,
  R04_MIGRATION_DRAFTS,
  checkVersionConflicts,
}
