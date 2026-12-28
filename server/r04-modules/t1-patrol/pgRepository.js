/**
 * HSE-R04-P03 WP-B：T1 巡查/三违 PostgreSQL Repository（真实 SQL，fail-closed）
 * 表：r04_grid_inspection_records（036 草案，已在本轮隔离测试库真实建表）
 * 边界：复用 pgRepositoryBase.withTx/queryOne 与统一 enqueueOutbox；C-06/C-07 结构 NOT FREEZED 不进 SQL。
 */
'use strict'
const { withTx, queryOne, RepositoryError } = require('../repository/pgRepositoryBase')
const { enqueueOutbox } = require('../../services/syncOutboxService')
const { AGGREGATE_TYPES } = require('../../constants/r03Contracts')

class T1RepoError extends RepositoryError {}

/** 分页列表（真实 SQL；fail-closed 42P01→503） */
async function listInspections(pool, q) {
  const sql = `SELECT id, client_request_id, township_code, inspector_employee_id, inspected_at, content, created_at
               FROM public.r04_grid_inspection_records ${q.whereSql}
               ORDER BY inspected_at DESC LIMIT ${q.limit} OFFSET ${q.offset}`
  const rows = await queryOne(pool, sql, q.params)
  return { rows, page: q.page, pageSize: q.pageSize }
}

/** 创建巡查（写）：clientRequestId 幂等 + Outbox 同事务 */
async function createInspectionInTx(pool, input) {
  return withTx(pool, async (client) => {
    const dup = await client.query('SELECT id FROM public.r04_grid_inspection_records WHERE client_request_id=$1 LIMIT 1', [input.clientRequestId])
    if (dup.rows.length > 0) return { ok: true, idempotent: true, id: dup.rows[0].id }
    const ins = await client.query(
      `INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [input.clientRequestId, input.townshipCode, input.inspectorEmployeeId, input.inspectedAt, input.content])
    await enqueueOutbox(client, { aggregateType: AGGREGATE_TYPES.PATROL, aggregateId: ins.rows[0].id, syncRevision: 1 })
    return { ok: true, idempotent: false, id: ins.rows[0].id }
  }) // 23505→409 / 23503→409 / 42P01→503 经 withTx 统一转受控错误
}

module.exports = { T1RepoError, listInspections, createInspectionInTx }
