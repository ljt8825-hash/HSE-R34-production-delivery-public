/**
 * HSE-R04-P04 WP-B：三违查询 Repository 补齐（真实 SQL，fail-closed）
 * 表：r04_three_violation_records（038 草案，已在隔离测试库真实建表）
 *
 * 边界（不另建第二套机制）：
 * - 复用 pgRepositoryBase.withTx/queryOne/toRepositoryBase 错误分类（23505→409 / 23503→409 / 42P01→503）。
 * - 写路径保持 BLOCKED：审核/批量/处罚/扣分/责任归属一律不实现（C-03/C-06/C-07 未批准）。
 *   createThreeViolationInTx 仅供隔离测试与未来批准后接线，不挂任何路由。
 * - Outbox：AGGREGATE_TYPES 无 three_violation 类型，且新增聚合类型属公共常量变更——
 *   如实登记为缺口，不伪造复用 PATROL 等既有类型。写路径 BLOCKED 期间无损失。
 * - sancha↔driver_three_check 是 T3 培训活动 kind 映射（WP-B 核对更正：任务书表述"T1 中"，
 *   实际位于 t3-training/api.js KIND_TO_DB），与本表（三违台账）互不影响。
 * - vehicle_id 无外键（038 草案注明待车辆主表核对），查询仅原样返回，不伪造关联。
 */
'use strict'
const { withTx, queryOne, RepositoryError } = require('../repository/pgRepositoryBase')

class T1ThreeViolationRepoError extends RepositoryError {}

/**
 * 三违主体 JOIN：driver / violator 关联 employee 取真实姓名（严禁姓名兜底推断）。
 * vehicle 无主表 → 仅返回 vehicle_id 原值（如实）。
 */
const SELECT_COLS = `v.id, v.client_request_id, v.township_code, v.occurred_at, v.driver_id,
                     v.vehicle_id, v.violator_employee_id, v.review_status, v.created_at,
                     d.name AS driver_name, d.employee_code AS driver_employee_code,
                     ve.name AS violator_name, ve.employee_code AS violator_employee_code`
const FROM_JOIN = `FROM public.r04_three_violation_records v
                   LEFT JOIN public.employee d ON d.id = v.driver_id
                   LEFT JOIN public.employee ve ON ve.id = v.violator_employee_id`

/** 分页列表（关联查询；fail-closed 42P01→503，不返回伪造空列表） */
async function listThreeViolations(pool, q) {
  const sql = `SELECT ${SELECT_COLS} ${FROM_JOIN} ${q.whereSql}
               ORDER BY v.occurred_at DESC LIMIT ${q.limit} OFFSET ${q.offset}`
  const rows = await queryOne(pool, sql, q.params)
  const totalRows = await queryOne(pool,
    `SELECT count(*)::int AS total FROM public.r04_three_violation_records v ${q.whereSql}`,
    q.params)
  return { rows, total: totalRows[0].total, page: q.page, pageSize: q.pageSize }
}

/** 单条详情（含主体关联；不存在 → NOT_FOUND 404 受控） */
async function getThreeViolationById(pool, id) {
  const rows = await queryOne(pool, `SELECT ${SELECT_COLS} ${FROM_JOIN} WHERE v.id = $1`, [id])
  if (rows.length === 0) {
    throw new T1ThreeViolationRepoError('NOT_FOUND', '三违记录不存在', 404)
  }
  return rows[0]
}

/** 按主体（驾驶员/员工）聚合统计（只读；供后续页面指标，不做处罚计算——C-03 未批准） */
async function countBySubject(pool, q) {
  const rows = await queryOne(pool,
    `SELECT review_status, count(*)::int AS n FROM public.r04_three_violation_records v ${q.whereSql}
     GROUP BY review_status`, q.params)
  return rows
}

/**
 * 创建三违记录（写）——【不挂路由】写门禁：提交侧 C-06/C-07、审核侧 C-03 全部 BLOCKED。
 * 仅供隔离测试验证幂等/FK/事务语义；clientRequestId 幂等（23505→409 经 withTx）。
 */
async function createThreeViolationInTx(pool, input) {
  return withTx(pool, async (client) => {
    const dup = await client.query(
      'SELECT id FROM public.r04_three_violation_records WHERE client_request_id=$1 LIMIT 1',
      [input.clientRequestId])
    if (dup.rows.length > 0) return { ok: true, idempotent: true, id: dup.rows[0].id }
    const ins = await client.query(
      `INSERT INTO public.r04_three_violation_records
         (client_request_id, township_code, occurred_at, driver_id, vehicle_id, violator_employee_id, review_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [input.clientRequestId, input.townshipCode, input.occurredAt,
       input.driverId || null, input.vehicleId || null, input.violatorEmployeeId || null,
       input.reviewStatus || 'pending'])
    return { ok: true, idempotent: false, id: ins.rows[0].id }
  })
}

module.exports = { T1ThreeViolationRepoError, listThreeViolations, getThreeViolationById, countBySubject, createThreeViolationInTx }
