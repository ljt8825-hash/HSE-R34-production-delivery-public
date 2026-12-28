/**
 * HSE-R04 工作线 E 测试：T3 模块（真实源码）
 */
const assert = require('assert')
const m = require('./module.js')

function makeAppendOnlyStore() {
  const history = new Map()
  return {
    history,
    nextSeq(id) { return (history.get(id) || []).length + 1 },
    appendEntry(e) {
      if (!history.has(e.activityRecordId)) history.set(e.activityRecordId, [])
      history.get(e.activityRecordId).push(e) // 只允许追加
    },
    get(id) { return history.get(id) || [] },
  }
}

function makeTxRunner(opts = {}) {
  const inserted = []
  return {
    inserted,
    async tx(fn) {
      const buf = []
      const tx = {
        async insert(it) {
          if (opts.failOn && it.itemClientRequestId === opts.failOn) throw new Error('ITEM_FAIL:' + it.itemClientRequestId)
          buf.push(it)
        },
      }
      const result = await fn(tx)
      inserted.push(...buf) // 只有 fn 正常返回才落盘（模拟事务提交）
      return result
    },
  }
}

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('E-01 kind 白名单：四业务类型全部通过，weekly_meeting 独立 kind', () => {
    for (const k of m.ACTIVITY_KINDS) {
      const q = m.buildActivityQuery({ kind: k })
      assert(q.params[0] === k, k)
    }
    assert(m.ACTIVITY_KINDS.includes('weekly_meeting') && m.ACTIVITY_KINDS.length === 4, '四类独立')
  })

  await t('E-02 未知 kind 拒绝（400）', () => {
    let threw = null
    try { m.buildActivityQuery({ kind: 'meeting' }) } catch (e) { threw = e }
    assert(threw && /UNKNOWN_KIND:meeting/.test(threw.code) && threw.httpStatus === 400, threw && threw.code)
  })

  await t('E-03 分页归一化：page=2&pageSize=20 → offset=20；越界 pageSize 收敛 200', () => {
    const q = m.buildActivityQuery({ page: 2, pageSize: 20 })
    assert(q.offset === 20 && q.limit === 20, JSON.stringify(q))
    const q2 = m.buildActivityQuery({ pageSize: 9999 })
    assert(q2.limit === 200, '收敛上限 200')
    const q3 = m.buildActivityQuery({ page: 0 })
    assert(q3.page === 1, 'page 下限 1')
  })

  await t('E-04 坏 from/to 日期拒绝', () => {
    let threw = null
    try { m.buildActivityQuery({ from: 'bad' }) } catch (e) { threw = e }
    assert(threw && /BAD_FROM/.test(threw.code), threw && threw.code)
  })

  await t('E-05 审核历史追加：seq 单调，approve→reject 改判保留双记录', () => {
    const s = makeAppendOnlyStore()
    const r1 = m.appendReviewDecision(s, { activityRecordId: 'a1', decision: 'approved', reviewerUserId: 'u1' })
    const r2 = m.appendReviewDecision(s, { activityRecordId: 'a1', decision: 'rejected', reviewerUserId: 'u2', comment: '改判' })
    assert(r1.entry.seq === 1 && r2.entry.seq === 2, 'seq 递增')
    const h = s.get('a1')
    assert(h.length === 2 && h[0].decision === 'approved' && h[1].decision === 'rejected', '双记录共存，无覆盖')
  })

  await t('E-06 非法 decision 拒绝', () => {
    const s = makeAppendOnlyStore()
    let threw = null
    try { m.appendReviewDecision(s, { activityRecordId: 'a1', decision: 'maybe', reviewerUserId: 'u1' }) } catch (e) { threw = e }
    assert(threw && threw.code === 'INVALID_DECISION', threw && threw.code)
  })

  await t('E-07 批量全有或全无：10 条中第 7 条失败 → 零落库', async () => {
    const runner = makeTxRunner({ failOn: 'item7' })
    const items = Array.from({ length: 10 }, (_, i) => ({ itemClientRequestId: 'item' + (i + 1), content: 'c' + (i + 1) }))
    let threw = null
    try { await m.prepareAndRunBatch(runner, items) } catch (e) { threw = e }
    assert(threw && /ITEM_FAIL:item7/.test(threw.message), '错误传播')
    assert(runner.inserted.length === 0, '零落库（全回滚）')
  })

  await t('E-08 批量成功：10 条全落 + limitEnforced=false + C04_LIMIT_PENDING 标记', async () => {
    const runner = makeTxRunner()
    const items = Array.from({ length: 10 }, (_, i) => ({ itemClientRequestId: 'item' + (i + 1), content: 'c' }))
    const r = await m.prepareAndRunBatch(runner, items)
    assert(r.ok && r.insertedCount === 10, JSON.stringify(r))
    assert(r.limitEnforced === false && r.limitFlag === 'C04_LIMIT_PENDING', '上限未裁决如实标记')
  })

  await t('E-09 批量条目校验：空批/重复 itemClientRequestId 拒绝', async () => {
    const runner = makeTxRunner()
    const dupItems = [{ itemClientRequestId: 'x', content: 'c' }, { itemClientRequestId: 'x', content: 'c' }]
    for (const [itemsArg, code] of [
      [[], 'EMPTY_BATCH'],
      [dupItems, 'DUPLICATE_ITEM_ID:x'],
    ]) {
      let threw = null
      try { await m.prepareAndRunBatch(runner, itemsArg) } catch (e) { threw = e }
      assert(threw && threw.code === code, threw && threw.code)
    }
    assert(runner.inserted.length === 0, '校验前置零落库')
  })

  await t('E-10 静态边界：模块零飞书 API/零表修改/四 kind 无合并逻辑', () => {
    const fs = require('fs')
    const src = fs.readFileSync(require.resolve('./module.js'), 'utf8')
    assert(!/open\.feishu|bitable|app_token/i.test(src), '零飞书直调')
    assert(!/UPDATE .*decision|SET decision/.test(src), '审核历史零覆盖 UPDATE')
    assert(m.ACTIVITY_KINDS.filter((k) => k.includes('training')).length === 2, '培训两类独立保留，未并入周例会')
  })

  console.log('SUMMARY WS-E: total=10 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
