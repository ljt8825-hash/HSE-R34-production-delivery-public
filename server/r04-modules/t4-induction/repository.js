/**
 * HSE-R04-P02 WP-E：T4 入职/三级教育 Repository（真实 PG 契约，fail-closed）
 *
 * 边界：
 * - SQL 面向 035 草案表 public.r04_induction_records（表未建 → 42P01 → 503 STORAGE_NOT_PROVISIONED），
 *   与既有 employee_induction_records（001，三级教育完成快照）职责分离——映射关系见映射表函数。
 * - 复用 WP-A pgRepositoryBase.withTx（BEGIN/COMMIT/ROLLBACK + 受控错误）与 enqueueOutbox 契约位。
 * - C-05 未批准：重复入职策略不落地（policyFlag 保持 CANDIDATE），审核权限不落地。
 * - 人员主数据 = BASE public.employee(id)/public.users(id)（authenticatedEmployeeResolver 同源，不建新主表）。
 */
'use strict'

const { withTx, queryOne, RepositoryError } = require('../repository/pgRepositoryBase')

class T4RepoError extends Error {
  constructor(code, httpStatus, message) { super(message || code); this.code = code; this.httpStatus = httpStatus }
}

/** 人员主数据 → 入职记录字段映射（BASE employee 表列为映射源，零新主数据表） */
const EMPLOYEE_TO_INDUCTION_MAP = {
  'employee.id': 'employee_id',
  'employee.employee_code': 'employee_code_snapshot',
  'employee.name': 'employee_name_snapshot',
  'employee.dept': 'dept_snapshot',
  'employee.town': 'township_code',
  'employee.job': 'job_snapshot',
}

/** 既有三级教育快照表（001 employee_induction_records）与 R04 入职审批表的职责映射 */
function describeInductionTableRelationship() {
  return {
    employee_induction_records: { role: 'BASE-001 快照表：三级教育完成状态（一人一行，completed 快照）', writable: '经既有 onboarding 审核流' },
    r04_induction_records: { role: 'R04-035 草案表：入职审批流（pending→approved，education_version 递增）', writable: 'C-05 批准后启用' },
    relationship: '审批流 approved 后可生成/更新快照行——该回写属 C-05 未批准行为，本轮不实现',
  }
}

/** 幂等查重 + 创建（写，035 表）；fail-closed：表不存在 → 503 受控 */
async function createInductionInTx(pool, input, { enqueueOutbox = null } = {}) {
  return withTx(pool, async (client) => {
    const dup = await client.query(
      'SELECT id FROM public.r04_induction_records WHERE client_request_id = $1 LIMIT 1',
      [input.clientRequestId],
    )
    if (dup.rows.length > 0) return { ok: true, idempotent: true, id: dup.rows[0].id }
    const ins = await client.query(
      `INSERT INTO public.r04_induction_records (client_request_id, employee_id, user_id, township_code, hired_at)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, education_version`,
      [input.clientRequestId, input.employeeId, input.userId, input.townshipCode, input.hiredAt],
    )
    if (enqueueOutbox) await enqueueOutbox(client, { type: 'r04.induction.created', payload: { id: ins.rows[0].id } })
    return { ok: true, idempotent: false, id: ins.rows[0].id, educationVersion: ins.rows[0].education_version }
  }) // PG 错误经 withTx 自动转受控 RepositoryError（42P01→503 等）
}

/** 审核通过（写）：版本冲突检测 + education_version 单调递增；onApprovedInTx 抛错 → 整体回滚 */
async function approveInductionInTx(pool, { inductionId, approverId, expectedVersion, onApprovedInTx }) {
  return withTx(pool, async (client) => {
    const cur = await client.query(
      'SELECT approval_status, education_version FROM public.r04_induction_records WHERE id = $1 FOR UPDATE LIMIT 1',
      [inductionId],
    )
    if (cur.rows.length === 0) throw new T4RepoError('NOT_FOUND', 404, 'induction not found: ' + inductionId)
    const row = cur.rows[0]
    if (expectedVersion !== undefined && row.education_version !== expectedVersion) {
      throw new T4RepoError('VERSION_CONFLICT', 409)
    }
    if (row.approval_status === 'approved') return { ok: true, idempotent: true, educationVersion: row.education_version }
    const upd = await client.query(
      `UPDATE public.r04_induction_records SET approval_status='approved', education_version=education_version+1,
       approved_by=$1, approved_at=now() WHERE id=$2 RETURNING education_version`,
      [approverId, inductionId],
    )
    if (onApprovedInTx) await onApprovedInTx(client) // 抛错 → withTx ROLLBACK，version 不落
    return { ok: true, idempotent: false, educationVersion: upd.rows[0].education_version }
  })
}

/** 只读：三级教育记录查询（035 表 fail-closed；employee_id 关联 BASE 主数据） */
async function listInductions(pool, { employeeId, page = 1, pageSize = 20 } = {}) {
  const limit = Math.min(100, Math.max(1, Number(pageSize) || 20))
  const offset = (Math.max(1, Number(page) || 1) - 1) * limit
  return queryOne(pool,
    'SELECT id, employee_id, approval_status, education_version, hired_at FROM public.r04_induction_records WHERE employee_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3',
    [employeeId, limit, offset],
  )
}

module.exports = {
  T4RepoError, RepositoryError,
  EMPLOYEE_TO_INDUCTION_MAP, describeInductionTableRelationship,
  createInductionInTx, approveInductionInTx, listInductions,
}
