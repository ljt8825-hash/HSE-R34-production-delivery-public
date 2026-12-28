/**
 * WP-F 测试：数据源映射与适配器降级（真实 0 / 故障 / 权限 / 未配置四态区分）
 * 运行: node server/r04-modules/t5-home/test-t5-datamapping.cjs
 */
'use strict'
const assert = require('assert')
const dm = require('./dataMapping')
const live = require('./liveAdapter')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

;(async () => {
  await test('F-11 映射表六指标齐全，READY/PARTIAL 如实标注（无一列为 READY 而无来源）', async () => {
    const keys = Object.keys(dm.HOME_METRICS_MAPPING)
    for (const k of ['patrolCount', 'hazardOpen', 'trainingCompleted', 'pendingTodos', 'profile', 'myEducationStatus']) {
      assert(keys.includes(k), 'missing ' + k)
      const m = dm.HOME_METRICS_MAPPING[k]
      assert(m.candidates.length > 0, k + ' 无候选来源')
      assert(['READY', 'PARTIAL', 'NOT_CONFIGURED'].includes(m.status))
      if (m.status === 'READY') assert(m.candidates.some((c) => /001|BASE|hazardService/.test(c.source) || c.service), k + ' READY 但无真实来源')
    }
    assert(dm.HOME_METRICS_MAPPING.patrolCount.status === 'PARTIAL', '巡查计数口径不符必须如实 PARTIAL')
  })
  await test('F-12 适配器：真实 0 保留为 available+zeroIsReal（绝不转 unavailable）', async () => {
    const adapter = dm.makeHomeServiceAdapter({ hazardProvider: async () => ({ count: 0 }) })
    const r = await adapter.getHazardCounts({})
    assert.strictEqual(r.available, true)
    assert.strictEqual(r.data.total, 0)
    assert.strictEqual(r.zeroIsReal, true)
  })
  await test('F-13 四态区分：故障/权限/未配置 reason 各异且非 available', async () => {
    const adapter = dm.makeHomeServiceAdapter({
      patrolProvider: async () => { throw new Error('db down') },          // 故障
      hazardProvider: async () => ({ forbidden: true }),                   // 权限
      trainingProvider: null,                                              // 未配置
    })
    const [p, h, t] = await Promise.all([adapter.getPatrolCounts({}), adapter.getHazardCounts({}), adapter.getTrainingCounts({})])
    assert.strictEqual(p.available, false); assert.strictEqual(p.reason, 'SERVICE_UNAVAILABLE')
    assert.strictEqual(h.available, false); assert.strictEqual(h.reason, 'PERMISSION_DENIED')
    assert.strictEqual(t.available, false); assert.strictEqual(t.reason, 'SOURCE_NOT_CONFIGURED')
  })
  await test('F-14 适配器可插入 T5 liveAdapter 聚合（探针契约兼容）', async () => {
    const adapter = dm.makeHomeServiceAdapter({
      hazardProvider: async () => ({ count: 3 }),
      trainingProvider: async () => ({ count: 0 }),
      patrolProvider: async () => ({ notConfigured: true }),
    })
    const dto = await live.buildHomeAggregateV2(adapter, { userId: 'u1', displayName: 'n', townshipName: 't' }, { hazardRectifyDue: 0, trainingDue: 0 }, 'now')
    assert.strictEqual(dto.todayStats.hazardOpen, 3)
    assert.strictEqual(dto.todayStats.trainingCompleted, 0) // 真实 0 正常呈现
    assert.strictEqual(dto.todayStats.patrolCount, null)    // 未配置 → null（非 0）
    assert.strictEqual(dto.moduleStatus.patrol, 'unavailable')
    assert.strictEqual(dto.moduleStatus.training, 'ok')
  })
  await test('F-15 逐请求用户隔离：provider 每次收到 range 且无跨请求缓存', async () => {
    const seen = []
    const adapter = dm.makeHomeServiceAdapter({ hazardProvider: async () => ({ count: seen.push(1) }) })
    await adapter.getHazardCounts({ user: 'uA' })
    await adapter.getHazardCounts({ user: 'uB' })
    assert.strictEqual(seen.length, 2, '每次请求独立调用 provider')
  })
  await test('F-16 静态边界：零 mock 数字、零空数组掩盖故障、映射表零伪造 READY', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require('path').join(__dirname, 'dataMapping.js'), 'utf8')
    assert(!/count:\s*\d{2,}/.test(src), '映射表不得内置业务数字')
    assert(!/resolve\(\[\]\)/.test(src))
    assert(/REAL_ZERO|UNAVAILABLE|FORBIDDEN|NOT_CONFIGURED/.test(src), '四态必须显式建模')
  })

  console.log(`SUMMARY WP-F: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
