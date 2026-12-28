/**
 * HSE-R04 T5 — mock DTO 聚合实现（本轮可执行，无外部依赖）
 */
const { buildHomeAggregate } = require('./home-impl.js')

const MOCK_ADAPTER = {
  async getPatrolCounts() { return { total: 12, hazardsFound: 3 } },
  async getHazardCounts() { return { open: 4, closed: 9, overdue: 1 } },
  async getTrainingCounts() { return { planned: 6, completed: 5 } },
}

const USER = { userId: 'u_001', displayName: '张三', townshipName: '示例镇' }
const TODOS = { hazardRectifyDue: 2, trainingDue: 1 }

function assert(cond, msg) { if (!cond) throw new Error('ASSERT_FAIL: ' + msg) }

async function run() {
  let passed = 0, failed = 0
  const t = async (name, fn) => {
    try { await fn(); console.log('PASS ' + name); passed++ }
    catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
  }

  await t('T5-M01 聚合 DTO 固定键齐全（userBrief/todayStats/pendingTodos/fetchedAt/source）', async () => {
    const dto = await buildHomeAggregate(MOCK_ADAPTER, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.userBrief.userId === 'u_001', 'userId')
    assert(dto.todayStats.patrolCount === 12, 'patrolCount 透传 adapter')
    assert(dto.todayStats.hazardOpen === 4, 'hazardOpen')
    assert(dto.todayStats.trainingCompleted === 5, 'trainingCompleted')
    assert(dto.pendingTodos.hazardRectifyDue === 2, 'todos')
    assert(dto.source === 'live' || dto.source === 'mock', 'source 枚举')
    assert(typeof dto.fetchedAt === 'string', 'fetchedAt')
  })

  await t('T5-M02 adapter 数值变更时聚合随之更新（无缓存串数据）', async () => {
    const adapter2 = { ...MOCK_ADAPTER, async getPatrolCounts() { return { total: 99, hazardsFound: 0 } } }
    const dto = await buildHomeAggregate(adapter2, USER, TODOS, '2026-12-24T00:00:00Z')
    assert(dto.todayStats.patrolCount === 99, 'patrolCount=99')
  })

  await t('T5-M03 adapter 抛错时聚合整体失败（不输出半截 DTO）', async () => {
    const bad = { ...MOCK_ADAPTER, async getHazardCounts() { throw new Error('DB_DOWN') } }
    let threw = false
    try { await buildHomeAggregate(bad, USER, TODOS, '2026-12-24T00:00:00Z') } catch (e) { threw = true }
    assert(threw, '必须抛错')
  })

  await t('T5-M04 适配层接口签名与 T1 未冻结签名解耦（仅依赖本模块 StatisticsAdapter）', async () => {
    // 编译级验证：本测试文件不 import 任何 T1 模块符号
    const fs = require('fs')
    const src = fs.readFileSync(__dirname + '/home-impl.js', 'utf8')
    assert(!/r04-modules\/t1-patrol/.test(src), '不得引用 T1 内部路径')
    assert(!/r04-modules\/t2-hazard/.test(src), '不得引用 T2 内部路径')
  })

  console.log('SUMMARY T5-MOCK: total=4 passed=' + passed + ' failed=' + failed)
  process.exit(failed === 0 ? 0 : 1)
}
run()
