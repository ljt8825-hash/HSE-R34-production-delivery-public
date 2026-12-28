/**
 * HSE-R04 工作线 A：inductionLedgerService 最小实现（T0 收尾项 1）
 *
 * 边界声明：
 * - 不伪装成功：持久化目标表由迁移 035–040 承载（C-05 未批准，未创建）。当底层表不存在
 *   （PG 42P01 undefined_table）时返回受控错误 STORAGE_NOT_PROVISIONED，绝不返回假成功。
 * - 需要项目所有者裁决的规则（C-05）返回受控码 C05_RULE_PENDING，不擅自决定。
 * - 事务客户端由调用方传入（tx 参数），本服务绝不自建连接/事务。
 */
'use strict'

const SERVICE = 'inductionLedgerService'

class ControlledError extends Error {
  constructor(code, message, httpStatus) {
    super(message || code)
    this.name = 'ControlledError'
    this.code = code
    this.httpStatus = httpStatus || 422
  }
}

/** 输入校验（与 T4 contracts.ts 契约对齐） */
function validateInductionInput(input) {
  const errors = []
  if (!input) errors.push('input required')
  if (!input || !input.clientRequestId || typeof input.clientRequestId !== 'string') errors.push('clientRequestId required (string)')
  if (!input || !input.userId || typeof input.userId !== 'string') errors.push('userId required (string)')
  if (!input || !input.townshipCode || typeof input.townshipCode !== 'string') errors.push('townshipCode required (string)')
  if (!input || !input.hiredAt || !/^\d{4}-\d{2}-\d{2}T/.test(String(input.hiredAt))) errors.push('hiredAt required (ISO8601)')
  return { ok: errors.length === 0, errors }
}

function validateEducationCtx(ctx) {
  const errors = []
  if (!ctx || !ctx.inductionId || typeof ctx.inductionId !== 'string') errors.push('inductionId required (string)')
  if (!ctx || !ctx.approverId || typeof ctx.approverId !== 'string') errors.push('approverId required (string)')
  return { ok: errors.length === 0, errors }
}

/** 判定 PG 错误是否为「表未建」（受控降级条件） */
function isUndefinedTable(pgErr) {
  return !!pgErr && (pgErr.code === '42P01' || /relation .* does not exist/i.test(String(pgErr.message || '')))
}

/**
 * 记录入职。同一事务内幂等查重（clientRequestId）；表未建 → 受控错误；
 * 重复入职是否覆盖/去重提醒属 C-05 待裁决 → 返回 C05_RULE_PENDING 标记（不重复写第二条之前先查重返回首次结果）。
 */
async function recordInduction(tx, input) {
  const v = validateInductionInput(input)
  if (!v.ok) throw new ControlledError('INVALID_INPUT', v.errors.join('; '), 400)
  const dup = await tx.query(
    'SELECT id, created_at FROM induction_records WHERE client_request_id = $1 LIMIT 1',
    [input.clientRequestId],
  ).catch((e) => {
    if (isUndefinedTable(e)) throw new ControlledError('STORAGE_NOT_PROVISIONED', 'induction_records 未建表（迁移 035-040 待 C-05 批准）', 503)
    throw e
  })
  if (dup.rows && dup.rows.length > 0) {
    return { ok: true, idempotent: true, recordId: dup.rows[0].id, duplicatePolicy: 'C05_RULE_PENDING' }
  }
  // C-05 未批准：重复入职（同人多次）是否允许独立记录、是否去重提醒未裁决 → 不写入，返回受控码
  return { ok: false, code: 'C05_RULE_PENDING', implemented: false, message: '重复入职处理策略待项目所有者确认（C-05）' }
}

/**
 * 审核通过时同事务幂等更新人员当前教育状态。
 * - 幂等：同 inductionId 已 approved → { ok:true, idempotent:true }，不重复 version+1。
 * - onApprovedInTx 调用方负责事务回滚；本函数仅通过传入 tx 操作，不 commit/rollback。
 */
async function updateEducationStatusOnApproved(tx, ctx) {
  const v = validateEducationCtx(ctx)
  if (!v.ok) throw new ControlledError('INVALID_INPUT', v.errors.join('; '), 400)
  let cur
  try {
    cur = await tx.query(
      'SELECT approval_status, education_version FROM induction_records WHERE id = $1 LIMIT 1',
      [ctx.inductionId],
    )
  } catch (e) {
    if (isUndefinedTable(e)) throw new ControlledError('STORAGE_NOT_PROVISIONED', 'induction_records 未建表（迁移 035-040 待 C-05 批准）', 503)
    throw e
  }
  if (!cur.rows || cur.rows.length === 0) throw new ControlledError('NOT_FOUND', 'induction record not found: ' + ctx.inductionId, 404)
  const row = cur.rows[0]
  if (row.approval_status === 'approved') return { ok: true, idempotent: true, version: row.education_version }
  const upd = await tx.query(
    'UPDATE induction_records SET approval_status = $1, education_version = education_version + 1, approved_by = $2, approved_at = now() WHERE id = $3 RETURNING education_version',
    ['approved', ctx.approverId, ctx.inductionId],
  )
  return { ok: true, idempotent: false, version: upd.rows[0].education_version }
}

/** 三级教育完整性校验（候选规则：三级齐备才允许 approved 终态——标记为候选，未冻结） */
const EDUCATION_LEVELS_CANDIDATE = ['company', 'department', 'team']
function isEducationComplete(levels) {
  const set = new Set(levels || [])
  return EDUCATION_LEVELS_CANDIDATE.every((l) => set.has(l))
}

module.exports = {
  SERVICE,
  ControlledError,
  validateInductionInput,
  validateEducationCtx,
  recordInduction,
  updateEducationStatusOnApproved,
  isEducationComplete,
  EDUCATION_LEVELS_CANDIDATE,
  isUndefinedTable,
}
