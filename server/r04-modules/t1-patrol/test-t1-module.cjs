/**
 * HSE-R04 工作线 C 测试：T1 模块内部逻辑（真实模块源码 + 注入式存储/Outbox）
 */
const assert = require('assert')
const m = require('./module.js') // 直接 require worktree 真实源码

function makeStore(opts = {}) {
  const rows = new Map(); const links = []
  return {
    rows, links, insertCalls: 0,
    async findByIdempotencyKey(k) { return rows.get('cr:' + k) || null },
    async insert(r) { if (opts.insertThrows) throw opts.insertThrows; rows.set('cr:' + r.clientRequestId, r); this.insertCalls++ },
    async insertLink(l) { links.push(l) },
  }
}
function makeOutbox() { return { events: [], async append(e) { this.events.push(e) } } }

const VALID = { clientRequestId: 'cr1', townshipCode: 'T1', inspectorUserId: 'u1', inspectedAt: '2026-12-24T00:00:00Z', content: '巡查内容' }
const TV_VALID = { clientRequestId: 'tv1', townshipCode: 'T1', driverId: 'd1', violationType: 'v', occurredAt: '2026-12-24T00:00:00Z', evidenceSlots: [] }

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('C-01 巡查校验通过并落存+Outbox 事件', async () => {
    const s = makeStore(), o = makeOutbox()
    const r = await m.createInspection(s, o, VALID)
    assert(r.ok === true && r.idempotent === false, JSON.stringify(r))
    assert(o.events.length === 1 && o.events[0].type === 'patrol.record.created', '事件')
  })

  await t('C-02 幂等：同 clientRequestId 重放返回首次结果，不重复入 Outbox', async () => {
    const s = makeStore(), o = makeOutbox()
    await m.createInspection(s, o, VALID)
    const r2 = await m.createInspection(s, o, VALID)
    assert(r2.idempotent === true && o.events.length === 1, '重放零新事件')
  })

  await t('C-03 校验拒绝：缺 clientRequestId / 坏时间 / content 超长 → INVALID_INPUT 400', async () => {
    const s = makeStore(), o = makeOutbox()
    for (const bad of [{ ...VALID, clientRequestId: undefined }, { ...VALID, inspectedAt: 'nope' }, { ...VALID, content: 'x'.repeat(2001) }]) {
      let threw = null
      try { await m.createInspection(s, o, bad) } catch (e) { threw = e }
      assert(threw && threw.code.startsWith('INVALID_INPUT') && threw.httpStatus === 400, threw && threw.code)
    }
    assert(o.events.length === 0 && s.insertCalls === 0, '零副作用')
  })

  await t('C-04 未知附件槽位拒绝（槽位白名单由业务配置注入，C-06）', async () => {
    const s = makeStore(), o = makeOutbox()
    let threw = null
    try { await m.createInspection(s, o, { ...VALID, attachmentSlots: [{ slot: 'mystery', attachmentId: 'a1' }] }, { knownSlots: ['site_photo'] }) } catch (e) { threw = e }
    assert(threw && /UNKNOWN_SLOT:mystery/.test(threw.code), threw && threw.code)
  })

  await t('C-05 已知槽位通过（白名单注入式，不写死）', async () => {
    const s = makeStore(), o = makeOutbox()
    const r = await m.createInspection(s, o, { ...VALID, attachmentSlots: [{ slot: 'site_photo', attachmentId: 'a1' }] }, { knownSlots: ['site_photo'] })
    assert(r.ok, '通过')
  })

  await t('C-06 存储失败 → 不入 Outbox（同事务边界），无孤儿事件', async () => {
    const s = makeStore({ insertThrows: new Error('DB_DOWN') }), o = makeOutbox()
    let threw = null
    try { await m.createInspection(s, o, VALID) } catch (e) { threw = e }
    assert(threw && threw.message === 'DB_DOWN', '错误传播')
    assert(o.events.length === 0, '零孤儿事件')
  })

  await t('C-07 三违创建：pending 状态 + Outbox 事件 + 幂等重放', async () => {
    const s = makeStore(), o = makeOutbox()
    const r = await m.createThreeViolation(s, o, TV_VALID)
    assert(r.ok && r.record.reviewStatus === 'pending', 'pending')
    const r2 = await m.createThreeViolation(s, o, TV_VALID)
    assert(r2.idempotent && o.events.length === 1, '幂等')
  })

  await t('C-08 三违缺主体拒绝（driver/vehicle/internal 三选一必填）', async () => {
    const s = makeStore(), o = makeOutbox()
    let threw = null
    try { await m.createThreeViolation(s, o, { ...TV_VALID, driverId: undefined }) } catch (e) { threw = e }
    assert(threw && /subject required/.test(threw.code), threw && threw.code)
  })

  await t('C-09 巡查-隐患关联对象构造 + 事件 + 边承载标记 C07_RULE_PENDING', async () => {
    const s = makeStore(), o = makeOutbox()
    const r = await m.linkHazard(s, o, { inspectionId: 'i1', hazardId: 'h1', userId: 'u1' })
    assert(r.ok && r.edgeRepresentation === 'C07_RULE_PENDING', JSON.stringify(r))
    assert(s.links.length === 1 && s.links[0].inspectionId === 'i1', 'link 落存')
    assert(o.events[0].type === 'hazard.linked.to.inspection', '事件')
  })

  await t('C-10 静态门禁：模块源码零 CREATE/ALTER TABLE、零迁移产物、门禁标志 BLOCKED', () => {
    const fs = require('fs')
    const src = fs.readFileSync(require.resolve('./module.js'), 'utf8')
    assert(!/CREATE TABLE|ALTER TABLE/.test(src), '零 DDL')
    assert(m.T1_GATES.C07_TABLE_FREEZE === 'BLOCKED' && m.T1_GATES.C03_REVIEW_PERM === 'BLOCKED', '门禁如实')
    assert(!m.createThreeViolation.toString().includes('reviewed'), '不实现 C-03 审核逻辑')
  })

  console.log('SUMMARY WS-C: total=10 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
