/**
 * HSE-R04-P03 WP-D：T3 培训/周例会/三检 PostgreSQL Repository（真实 SQL，fail-closed）
 * 表：training_activity_records（001 正式迁移已建，本轮测试库真实存在）
 * 边界：
 * - weekly_meeting 保持独立 kind（DB 值 'weekly_meeting'），绝不混入日常培训。
 * - sancha（业务 kind）↔ driver_three_check（DB kind）双向映射。
 * - 审核历史表未定稿（NOT FREEZED，C-03 下 BLOCKED）——审核留痕 append-only 由注入式验证。
 * - 审核写操作仍走 api.reviewActivityGate / batchSubmitGate 403 门禁，本文件不提供绕过路径。
 */
'use strict'
const { queryOne, RepositoryError } = require('../repository/pgRepositoryBase')
const { DB_TO_KIND } = require('./api')

class T3RepoError extends RepositoryError {}

/** 活动列表（真实 SQL）：kind 过滤用 DB 值；模块层 whereSql 的 kind/occurred_at 模型列映射为真实列 train_date */
async function listActivities(pool, q) {
  const clauses = []
  const params = []
  if (q.kindDb) { params.push(q.kindDb); clauses.push('activity_kind = $' + params.length) }
  if (q.town) { params.push(q.town); clauses.push('town = $' + params.length) }
  if (q.month) { params.push(q.month); clauses.push('month = $' + params.length) }
  // 模块层模型列 → 真实列映射：occurred_at → train_date（参数位移重算）
  const modelParams = q.params || []
  for (const frag of (q.whereSql || '').split(/\s+AND\s+/i)) {
    const m = frag.match(/(kind|occurred_at)\s*(>=|<=|=)\s*\$(\d+)/i)
    if (!m) continue
    const val = modelParams[Number(m[3]) - 1]
    if (val === undefined) continue
    params.push(val)
    const col = m[1].toLowerCase() === 'kind' ? 'activity_kind' : 'train_date'
    clauses.push(`${col} ${m[2]} $${params.length}`)
  }
  const whereSql = clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''
  // P06 WP-B 培训最小权限字段裁剪：不返回提交人个人姓名 submitter_name、内部批次号 batch_no 与幂等键 client_request_id；
  // 保留活动元数据与组织归属列（town/submitter_dept）。注：表本身无身份证/手机号/成绩列。
  const sql = `SELECT id, record_no, activity_kind, state_code, town, month, train_date, week_start, week_end,
                      review_status, record_status, version, submitter_dept, created_at
               FROM public.training_activity_records ${whereSql}
               ORDER BY created_at DESC, id DESC LIMIT ${Math.min(100, Math.max(1, Number(q.limit) || 20))} OFFSET ${Math.max(0, Number(q.offset) || 0)}`
  const rows = await queryOne(pool, sql, params)
  return rows.map((r) => ({ ...r, kind: DB_TO_KIND[r.activity_kind] || r.activity_kind }))
}

/** 单条真实写入（repository 层；路由在 C-03/C-04 门禁下不开）：state 约束由 DB CHECK 承担 */
async function createActivityInTx(pool, input) {
  const { withTx } = require('../repository/pgRepositoryBase')
  const { enqueueOutbox } = require('../../services/syncOutboxService')
  const { AGGREGATE_TYPES } = require('../../constants/r03Contracts')
  return withTx(pool, async (client) => {
    const dup = await client.query('SELECT id FROM public.training_activity_records WHERE client_request_id=$1 LIMIT 1', [input.clientRequestId])
    if (dup.rows.length > 0) return { ok: true, idempotent: true, id: dup.rows[0].id }
    const ins = await client.query(
      `INSERT INTO public.training_activity_records
         (record_no, batch_no, activity_kind, state_code, submitter_employee_id, submitter_dept, town, month, client_request_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [input.recordNo, input.batchNo, input.kindDb, input.stateCode || 'uploaded', input.submitterEmployeeId, input.submitterDept, input.town, input.month, input.clientRequestId])
    await enqueueOutbox(client, { aggregateType: AGGREGATE_TYPES.ACTIVITY, aggregateId: ins.rows[0].id, syncRevision: 1 })
    return { ok: true, idempotent: false, id: ins.rows[0].id }
  }) // 23514(CHECK)/23505/23503/42P01 → 统一受控
}

module.exports = { T3RepoError, listActivities, createActivityInTx }
