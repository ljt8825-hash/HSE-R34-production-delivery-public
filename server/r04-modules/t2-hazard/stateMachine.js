/**
 * HSE-R04 工作线 D：T2 隐患状态机运行时 + AI 建议隔离（真实可运行模块）
 * 边界：C-03 权限矩阵未批准 → permissionChecker 缺省抛 PERMISSION_RULE_PENDING_C03；
 * AI 永不直接写正式结论；零迁移 SQL；不冻结 hazards 表结构。
 */
'use strict'

const HAZARD_TRANSITIONS = {
  draft:      ['submitted'],
  submitted:  ['rectifying', 'rejected'],
  rectifying: ['rectified'],
  rectified:  ['rechecking', 'rectifying'],
  rechecking: ['closed', 'rectifying'],
  rejected:   ['draft'],
  closed:     [],
}
const TERMINAL_STATES = ['closed']

class StateMachineError extends Error {
  constructor(code, httpStatus) {
    super(code)
    this.name = 'StateMachineError'
    this.code = code
    this.httpStatus = httpStatus || 409
  }
}

/** AI 建议对象（与草案 HazardAiSuggestion 对齐；仅证据与建议，永不触正式状态） */
function createSuggestion({ imageAttachmentId, suggestedRiskLevel, suggestedCategory, confidence, modelVersion }) {
  if (!imageAttachmentId || typeof confidence !== 'number' || confidence < 0 || confidence > 1) {
    throw new StateMachineError('INVALID_SUGGESTION_ARGS', 400)
  }
  return {
    id: 'aisug_' + Math.random().toString(36).slice(2, 10),
    imageAttachmentId, suggestedRiskLevel, suggestedCategory, confidence, modelVersion,
    confirmedBy: null, confirmedAt: null, outcome: 'pending',
  }
}

/** 人工确认：只改 suggestion 自身状态并返回「建议的流转」指令，绝不执行正式流转 */
function confirmSuggestion(suggestion, { actorUserId } = {}) {
  if (!suggestion || suggestion.outcome !== 'pending') throw new StateMachineError('SUGGESTION_NOT_PENDING', 409)
  if (!actorUserId) throw new StateMachineError('ACTOR_REQUIRED', 400)
  suggestion.confirmedBy = actorUserId
  suggestion.confirmedAt = new Date().toISOString()
  suggestion.outcome = 'confirmed'
  return {
    suggestionId: suggestion.id,
    instruction: 'manual_transition_required', // 人工必须走 applyTransition 正式通道
    proposedTarget: 'submitted',
  }
}

/**
 * 正式状态流转（唯一权威入口）。
 * - permissionChecker 必须显式注入且返回 true；缺省 checker 视为 C-03 未批准 → PERMISSION_RULE_PENDING_C03。
 * - 合法流转才产生 auditEntry（留痕返回给调用方持久化，本模块不直写存储）。
 */
const DEFAULT_CHECKER = () => { throw new StateMachineError('PERMISSION_RULE_PENDING_C03', 403) }

function applyTransition(record, target, opts = {}) {
  const { actorUserId, comment, permissionChecker } = opts
  if (!record || !HAZARD_TRANSITIONS[record.status]) throw new StateMachineError('UNKNOWN_STATUS', 400)
  if (TERMINAL_STATES.includes(record.status)) throw new StateMachineError('TERMINAL_STATE_IMMUTABLE', 409)
  if (!HAZARD_TRANSITIONS[record.status].includes(target)) {
    throw new StateMachineError('ILLEGAL_TRANSITION:' + record.status + '->' + target, 409)
  }
  if (!actorUserId) throw new StateMachineError('ACTOR_REQUIRED', 400)
  const checker = permissionChecker || DEFAULT_CHECKER
  if (!checker({ from: record.status, to: target, actorUserId })) {
    throw new StateMachineError('PERMISSION_DENIED', 403)
  }
  const auditEntry = {
    seq: (record.auditSeq || 0) + 1,
    hazardId: record.id,
    from: record.status,
    to: target,
    actorUserId,
    comment: comment || null,
    at: new Date().toISOString(),
    source: 'manual',
  }
  const next = { ...record, status: target, auditSeq: auditEntry.seq }
  return { ok: true, next, auditEntry }
}

module.exports = { HAZARD_TRANSITIONS, TERMINAL_STATES, StateMachineError, createSuggestion, confirmSuggestion, applyTransition, DEFAULT_CHECKER }
