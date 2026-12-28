/**
 * HSE-R04-P02 WP-C：T2 隐患治理与 AI 建议接口准备（api.js）
 *
 * 边界：
 * - 状态机 applyTransition 仍为唯一权威（不复制转移逻辑）；本层只做参数校验/版本冲突/门禁/查询构建。
 * - AI 建议与正式状态隔离：确认建议仅写建议表状态，不触发正式流转。
 * - 正式流转写操作：permissionChecker 未注入（C-03 未批准）→ 缺省由 stateMachine DEFAULT_CHECKER 抛 403。
 * - Repository 注入（WP-A 契约）；查询 fail-closed。
 */
'use strict'

const sm = require('./stateMachine')
const { RepositoryError } = require('../repository/pgRepositoryBase')

class T2ApiError extends Error {
  constructor(code, httpStatus) { super(code); this.code = code; this.httpStatus = httpStatus }
}

/** 查询构建：状态白名单来自 HAZARD_TRANSITIONS 键（唯一权威） */
function buildHazardListQuery(query = {}) {
  const errors = []
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20))
  const VALID = Object.keys(sm.HAZARD_TRANSITIONS)
  if (query.status !== undefined && !VALID.includes(query.status)) errors.push('UNKNOWN_STATUS:' + query.status)
  if (query.hazardId !== undefined && typeof query.hazardId !== 'string') errors.push('BAD_ID')
  if (errors.length) throw new T2ApiError('INVALID_QUERY: ' + errors.join(';'), 400)
  return { status: query.status || null, hazardId: query.hazardId || null, limit: pageSize, offset: (page - 1) * pageSize, page, pageSize }
}

/**
 * 流转入口（写）：版本冲突检测 → 终态保护/非法边由状态机判定 → 权限门禁由 stateMachine 缺省 checker 承担。
 * expectedVersion 由调用方读出的当前版本传入；record.version 与之不符 → 409 VERSION_CONFLICT（并发保护）。
 */
function transitionHazard(record, target, opts = {}) {
  if (!record || typeof record.version !== 'number') throw new T2ApiError('RECORD_VERSION_MISSING', 409)
  if (opts.expectedVersion !== undefined && record.version !== opts.expectedVersion) {
    throw new T2ApiError('VERSION_CONFLICT', 409)
  }
  // applyTransition 内部：终态保护(409) → 非法边(409) → actor 缺失(400) → 缺省 checker → 403 PERMISSION_RULE_PENDING_C03
  return sm.applyTransition(record, target, opts)
}

/** AI 建议确认（写建议表状态）：与正式状态隔离——绝不调用 applyTransition */
function confirmAiSuggestion(repository, suggestionId, { actorUserId }) {
  if (!actorUserId) throw new T2ApiError('ACTOR_REQUIRED', 400)
  // repository.markSuggestionConfirmed 只更新 r04_ai_suggestions.status，零写隐患主表/审计表
  return repository.markSuggestionConfirmed(suggestionId, { actorUserId })
}

module.exports = { T2ApiError, buildHazardListQuery, transitionHazard, confirmAiSuggestion, HAZARD_TRANSITIONS: sm.HAZARD_TRANSITIONS }
