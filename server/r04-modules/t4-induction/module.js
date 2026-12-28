/**
 * HSE-R04 工作线 F：T4 入职记录 + onApprovedInTx 事务框架（真实可运行模块）
 * 边界：C-05 未批准 → 不执行正式迁移与回写持久化；本模块为可测试的调用框架 +
 * 幂等/回滚/版本递增逻辑，持久化经注入式 store/tx；重复入职策略仅标记候选不裁决。
 */
'use strict'

class T4Error extends Error {
  constructor(code, httpStatus) {
    super(code)
    this.name = 'T4Error'
    this.code = code
    this.httpStatus = httpStatus || 422
  }
}

/** C-05 裁决门（全部 BLOCKED，直到项目所有者确认） */
const C05_GATES = {
  duplicateInductionPolicy: 'C05_RULE_PENDING',      // 重复入职是否覆盖/去重提醒
  educationLedgerSchemaFreeze: 'C05_RULE_PENDING',   // 台账表结构冻结
  approvedWritebackProduction: 'C05_RULE_PENDING',   // 正式审核回写执行
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T/

/** 创建入职记录：永不覆盖历史（当前安全默认：每次独立记录——标记为候选而非已批准规则） */
async function createInduction(store, input) {
  const errors = []
  if (!input || typeof input.clientRequestId !== 'string' || !input.clientRequestId) errors.push('clientRequestId required')
  if (!input || typeof input.userId !== 'string' || !input.userId) errors.push('userId required')
  if (!input || !ISO_RE.test(String(input.hiredAt || ''))) errors.push('hiredAt ISO8601 required')
  if (errors.length) throw new T4Error('INVALID_INPUT: ' + errors.join(';'), 400)
  const existing = await store.findByIdempotencyKey(input.clientRequestId)
  if (existing) return { ok: true, idempotent: true, record: existing }
  const record = {
    id: 'ind_' + input.clientRequestId,
    clientRequestId: input.clientRequestId,
    userId: input.userId,
    townshipCode: input.townshipCode || null,
    hiredAt: input.hiredAt,
    approvalStatus: 'pending',
    educationVersion: 0,
    policyFlag: 'INDEPENDENT_RECORD_CANDIDATE', // C-05 候选，未批准
    createdAt: new Date().toISOString(),
  }
  await store.insert(record)
  return { ok: true, idempotent: false, record }
}

/**
 * 入职审核框架：事务内「状态落库 + onApprovedInTx 回调 + version 递增」，整体可回滚。
 * - 已 approved 的重复回调 → 幂等成功（零 UPDATE、version 不变）。
 * - onApprovedInTx 抛错 → tx.rollback() 调用 + 返回 { ok:false, rolledBack:true }，状态不落地。
 * - tx 由调用方注入；本模块不 commit（commit 由 txRunner 语义承担）。
 */
async function reviewInduction({ store, txRunner, inductionId, approverId, onApprovedInTx }) {
  if (!inductionId || !approverId) throw new T4Error('INVALID_REVIEW_ARGS', 400)
  if (C05_GATES.approvedWritebackProduction !== 'C05_RULE_PENDING') {
    throw new T4Error('GATE_STATE_ERROR', 500) // 防御性：门禁被误改时快速失败
  }
  return txRunner.tx(async (tx) => {
    const record = await store.find(inductionId, tx)
    if (!record) throw new T4Error('NOT_FOUND', 404)
    const fromStatus = record.approvalStatus // 状态快照：markApproved 可能原地变更共享对象，先捕获再写
    if (fromStatus === 'approved') {
      return { ok: true, idempotent: true, version: record.educationVersion, versionUnchanged: true }
    }
    if (onApprovedInTx) {
      try {
        await onApprovedInTx(tx, { inductionId, approverId })
      } catch (e) {
        await tx.rollback(e)
        return { ok: false, rolledBack: true, error: String((e && e.message) || e) }
      }
    }
    const updated = await store.markApproved(inductionId, approverId, tx) // version+1 由 store 承担
    return { ok: true, idempotent: false, version: updated.educationVersion, audit: { from: fromStatus, to: 'approved', by: approverId } }
  })
}

/** 三级教育台账（候选结构）：levels 记录三级齐备性判断，不落正式表 */
function checkEducationCompleteness(ledgerRows) {
  const have = new Set((ledgerRows || []).map((r) => r.level))
  return { complete: ['company', 'department', 'team'].every((l) => have.has(l)), missing: ['company', 'department', 'team'].filter((l) => !have.has(l)) }
}

module.exports = { T4Error, C05_GATES, createInduction, reviewInduction, checkEducationCompleteness }
