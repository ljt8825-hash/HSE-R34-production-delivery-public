/**
 * HSE-R04 工作线 G 测试：真实适配器接口 + 降级边界（真实源码 liveAdapter.js）
 * 既有 4 项 mock 测试（test-t5-mock.cjs）保持原样另跑。
 */
const assert = require('assert')
const la = require('./liveAdapter.js')

const USER = { userId: 'u_001', displayName: '张三', townshipName: '示例镇' }
const USER2 = { userId: 'u_002', displayName: '李四', townshipName: '另一镇' }
const TODOS = { hazardRectifyDue: 2, trainingDue: 1 }

function okAdapter() {
  return la.makeLiveAdapter({
    patrol: async () => ({ available: true, data: { total: 12, hazardsFound: 3 } }),
    hazard: async () => ({ available: true, data: { open: 4, closed: 9, overdue: 1 } }),
    training: async () => ({ available: true, data: { planned: 6, completed: 5 } }),
  })
}

let passed = 0, failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++ }
}

;(async () => {
  await t('G-01 全可用：三模块真实数据 + moduleStatus 全 ok + source=adapter', async () => {
    const dto = await la.buildHomeAggregateV2(okAdapter(), USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.patrolCount === 12 && dto.todayStats.hazardOpen === 4 && dto.todayStats.trainingCompleted === 5, JSON.stringify(dto.todayStats))
    assert(Object.values(dto.moduleStatus).every((s) => s === 'ok'), '全 ok')
    assert(dto.source === 'adapter', 'source')
    assert(dto.unavailableReasons.length === 0, '零降级原因')
  })

  await t('G-02 单模块不可用：该字段 null + unavailable 标记 + 其余模块数据真实返回（部分降级）', async () => {
    const adapter = la.makeLiveAdapter({
      hazard: async () => { throw new Error('DB_DOWN') },
      patrol: async () => ({ available: true, data: { total: 7 } }),
      training: async () => ({ available: true, data: { completed: 3 } }),
    })
    const dto = await la.buildHomeAggregateV2(adapter, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.hazardOpen === null, '不可用字段 null')
    assert(dto.todayStats.patrolCount === 7 && dto.todayStats.trainingCompleted === 3, '其余真实')
    assert(dto.moduleStatus.hazard === 'unavailable' && dto.moduleStatus.patrol === 'ok', '状态标记')
    assert(dto.unavailableReasons.includes('DB_DOWN'), '原因留痕')
  })

  await t('G-03 全部不可用：三字段全 null，绝不伪造数字', async () => {
    const adapter = la.makeLiveAdapter({})
    const dto = await la.buildHomeAggregateV2(adapter, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.patrolCount === null && dto.todayStats.hazardOpen === null && dto.todayStats.trainingCompleted === null, JSON.stringify(dto.todayStats))
    assert(Object.values(dto.moduleStatus).every((s) => s === 'unavailable'), '全 unavailable')
    assert(dto.unavailableReasons.includes('SERVICE_NOT_REGISTERED'), '原因=未注册')
  })

  await t('G-04 探针返回 unavailable 联合形态：如实降级', async () => {
    const adapter = la.makeLiveAdapter({
      patrol: async () => ({ available: false, reason: 'T1_NOT_DEPLOYED' }),
      hazard: async () => ({ available: true, data: { open: 1 } }),
      training: async () => ({ available: true, data: { completed: 0 } }),
    })
    const dto = await la.buildHomeAggregateV2(adapter, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.patrolCount === null && dto.unavailableReasons.includes('T1_NOT_DEPLOYED'), JSON.stringify(dto))
    assert(dto.todayStats.hazardOpen === 1, '可用模块正常')
  })

  await t('G-05 用户权限隔离：不同 userBrief 产生独立 DTO，探针按 user 收到各自 id（无跨用户缓存）', async () => {
    const seen = []
    const adapter = la.makeLiveAdapter({
      patrol: async (range) => { seen.push(range.user); return { available: true, data: { total: seen.length } } },
      hazard: async () => ({ available: true, data: { open: 0 } }),
      training: async () => ({ available: true, data: { completed: 0 } }),
    })
    const d1 = await la.buildHomeAggregateV2(adapter, USER, TODOS, '2026-12-24T00:00:00Z')
    const d2 = await la.buildHomeAggregateV2(adapter, USER2, TODOS, '2026-12-24T00:00:00Z')
    assert(d1.userBrief.userId === 'u_001' && d2.userBrief.userId === 'u_002', '身份独立')
    assert(seen[0] === 'u_001' && seen[1] === 'u_002', '探针逐请求收到正确 user')
  })

  await t('G-06 空数据：可用模块返回 0 是合法真实值（非 unavailable）', async () => {
    const adapter = la.makeLiveAdapter({
      patrol: async () => ({ available: true, data: { total: 0 } }),
      hazard: async () => ({ available: true, data: { open: 0 } }),
      training: async () => ({ available: true, data: { completed: 0 } }),
    })
    const dto = await la.buildHomeAggregateV2(adapter, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.patrolCount === 0 && dto.moduleStatus.patrol === 'ok', '0 与不可用严格区分')
  })

  await t('G-07 adapter 缺失/非法 → INVALID_ADAPTER 快速失败', async () => {
    for (const bad of [null, {}]) {
      let threw = null
      try { await la.buildHomeAggregateV2(bad, USER, TODOS, '2026-12-24T00:00:00Z') } catch (e) { threw = e }
      assert(threw && threw.message === 'INVALID_ADAPTER', threw && threw.message)
    }
  })

  await t('G-08 pendingTodos/fetchedAt 透传不丢失', async () => {
    const dto = await la.buildHomeAggregateV2(okAdapter(), USER, { hazardRectifyDue: 9, trainingDue: 8 }, '2026-12-24T14:00:00Z')
    assert(dto.pendingTodos.hazardRectifyDue === 9 && dto.pendingTodos.trainingDue === 8 && dto.fetchedAt === '2026-12-24T14:00:00Z', JSON.stringify(dto.pendingTodos))
  })

  console.log('SUMMARY WS-G: total=8 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
})()
