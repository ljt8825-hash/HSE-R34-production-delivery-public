/**
 * HSE-R04 工作线 E：T3 查询构建 / 审核历史追加 / 批量事务预备（真实可运行模块）
 * 边界：C-04 上限与保留期未裁决（不写死）；C-06 附件必传不冻结；四业务类型独立保留；
 * 周例会 weekly_meeting 永不并入普通培训；零飞书表修改。
 */
'use strict'

const ACTIVITY_KINDS = ['daily_training', 'monthly_training', 'weekly_meeting', 'sancha']

class T3Error extends Error {
  constructor(code, httpStatus) {
    super(code)
    this.name = 'T3Error'
    this.code = code
    this.httpStatus = httpStatus || 422
  }
}

/** GET 查询构建：kind 白名单 + 分页归一化（产出 where/params/limit/offset，供 repository 层使用） */
function buildActivityQuery(query = {}) {
  const errors = []
  if (query.kind !== undefined && !ACTIVITY_KINDS.includes(query.kind)) errors.push('UNKNOWN_KIND:' + query.kind)
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/
  if (query.from !== undefined && !ISO_DATE_RE.test(String(query.from))) errors.push('BAD_FROM')
  if (query.to !== undefined && !ISO_DATE_RE.test(String(query.to))) errors.push('BAD_TO')
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 20))
  if (errors.length) throw new T3Error('INVALID_QUERY: ' + errors.join(';'), 400)
  const where = []
  const params = []
  if (query.kind) { where.push('kind = $' + (params.length + 1)); params.push(query.kind) }
  if (query.from) { where.push('occurred_at >= $' + (params.length + 1)); params.push(query.from) }
  if (query.to) { where.push('occurred_at <= $' + (params.length + 1)); params.push(query.to) }
  return {
    whereSql: where.length ? 'WHERE ' + where.join(' AND ') : '',
    params,
    limit: pageSize,
    offset: (page - 1) * pageSize,
    page, pageSize,
  }
}

/** 审核历史追加（append-only）：seq 单调递增，绝不 UPDATE/覆盖既有判定 */
function appendReviewDecision(store, { activityRecordId, decision, reviewerUserId, comment }) {
  if (!['approved', 'rejected'].includes(decision)) throw new T3Error('INVALID_DECISION', 400)
  if (!activityRecordId) throw new T3Error('ACTIVITY_ID_REQUIRED', 400)
  const seq = store.nextSeq(activityRecordId)
  const entry = {
    seq,
    activityRecordId,
    decision,
    reviewerUserId,
    comment: comment || null,
    at: new Date().toISOString(),
  }
  store.appendEntry(entry) // append-only store：实现只允许 push，无 update/delete
  return { ok: true, entry, latest: true }
}

/** 批量提交预备（C-04 候选）：items 校验 + 全有或全无 txRunner 注入式执行；上限未裁决 → limitEnforced:false */
async function prepareAndRunBatch(txRunner, items, config = {}) {
  if (!Array.isArray(items) || items.length === 0) throw new T3Error('EMPTY_BATCH', 400)
  const seen = new Set()
  for (const it of items) {
    if (!it || typeof it.itemClientRequestId !== 'string' || !it.itemClientRequestId) throw new T3Error('ITEM_ID_REQUIRED', 400)
    if (seen.has(it.itemClientRequestId)) throw new T3Error('DUPLICATE_ITEM_ID:' + it.itemClientRequestId, 409)
    seen.add(it.itemClientRequestId)
    if (!it.content) throw new T3Error('ITEM_CONTENT_REQUIRED', 400)
  }
  const limitEnforced = typeof config.maxBatch === 'number'
  const limitFlag = limitEnforced ? null : 'C04_LIMIT_PENDING'
  const inserted = await txRunner.tx(async (tx) => {
    const done = []
    for (const it of items) {
      await tx.insert(it)   // 任一条抛错 → txRunner 回滚全部
      done.push(it)
    }
    return done
  })
  return { ok: true, insertedCount: inserted.length, limitEnforced, limitFlag }
}

module.exports = { ACTIVITY_KINDS, T3Error, buildActivityQuery, appendReviewDecision, prepareAndRunBatch }
