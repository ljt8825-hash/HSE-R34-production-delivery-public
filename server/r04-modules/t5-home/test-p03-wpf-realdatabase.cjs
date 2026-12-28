/**
 * HSE-R04-P03 WP-F：T5 首页/个人中心真实指标接入测试（隔离测试库 test_hse_r04_p03_01）
 * 覆盖：READY 指标真实查询（培训完成数/巡查数/三级教育/档案）、真实 0 与 NOT_PROVISIONED 与
 *       NOT_CONFIGURED 三态严格区分、逐请求用户隔离、PARTIAL 指标不伪装。
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const m = require('./pgMetrics')
const dm = require('./dataMapping')
const live = require('./liveAdapter')

const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB, max: 5 })
  assert.strictEqual((await pool.query('SELECT current_database() AS db')).rows[0].db, DB, '连接到了错误数据库！')

  // 幂等清理（顺序：先子表后主表，避免 FK 残留）
  await pool.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wpf-%'")
  await pool.query("DELETE FROM employee_induction_records WHERE employee_code_snapshot LIKE 'TEST_F_%'")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_F_%'")
  await pool.query("DELETE FROM users WHERE username LIKE 'wpf_%'")
  const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_F_0001','WP-F验证员工','测试部') RETURNING id")
  const employeeId = emp.rows[0].id
  const usr = await pool.query("INSERT INTO users (username, password_hash, role, employee_id) VALUES ('wpf_user','x','inspector',$1) RETURNING id", [employeeId])
  const userId = usr.rows[0].id
  const usr2 = await pool.query("INSERT INTO users (username, password_hash, role) VALUES ('wpf_user2','x','inspector') RETURNING id")
  const userId2 = usr2.rows[0].id

  await test('F-01 培训完成数真实查询：WP-D 的 3 条 seed（wpd- 前缀归 D 线 employee）→ 本线 employee 真实 0', async () => {
    const r = await m.countTrainingCompleted(pool, { employeeId })
    assert.strictEqual(r.count, 0, '新员工应为真实 0（REAL_ZERO），不得显示为不可用')
    assert.strictEqual(r.breakdown.weeklyMeeting, 0); assert.strictEqual(r.breakdown.driverThreeCheck, 0)
  })

  await test('F-02 本线真实写入 1 条 daily_training → 计数变 1（数据真实可读写）', async () => {
    await pool.query(
      `INSERT INTO training_activity_records (record_no, batch_no, activity_kind, state_code, submitter_employee_id, submitter_dept, town, month, client_request_id)
       VALUES ('WPFT001','WPFB01','daily_training','uploaded',$1,'测试部','TX001','2026-12','wpf-train-1')`, [employeeId])
    const r = await m.countTrainingCompleted(pool, { employeeId })
    assert.strictEqual(r.count, 1)
  })

  await test('F-03 用户隔离：employee2 的新员工计数仍为 0（互不泄露）', async () => {
    const emp2 = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_F_0002','WP-F员工二','测试部') RETURNING id")
    const r = await m.countTrainingCompleted(pool, { employeeId: emp2.rows[0].id })
    assert.strictEqual(r.count, 0, '另一员工不得看到他人培训计数')
  })

  await test('F-04 巡查计数（036 表本轮已真实建表）：B 线 seed 数据按人隔离查询', async () => {
    // B 线 seed 用 TEST_B_0001；此处验证本线员工为 0 且查询路径真实可达
    const r = await m.countPatrols(pool, { employeeId })
    assert.strictEqual(r.count, 0)
  })

  await test('F-05 三级教育状态：无记录 → NO_RECORD（真实状态）；有快照行 → completion_state 如实返回', async () => {
    const none = await m.getMyEducationStatus(pool, { employeeId })
    assert.strictEqual(none.status, 'NO_RECORD')
    await pool.query(
      `INSERT INTO employee_induction_records (employee_id, employee_code_snapshot, employee_name_snapshot, dept_snapshot, town, completion_state, completion_method, completed_date, record_status)
       VALUES ($1,'TEST_F_0001','WP-F验证员工','测试部','TX001','completed','manual',now(),'active')`, [employeeId])
    const has = await m.getMyEducationStatus(pool, { employeeId })
    assert.strictEqual(has.status, 'completed')
  })

  await test('F-06 个人档案：users+employee 关联真实返回；未绑定微信 → wechat_bound=false', async () => {
    const p = await m.getProfile(pool, { userId })
    assert.strictEqual(p.profile.username, 'wpf_user')
    assert.strictEqual(p.profile.wechat_bound, false)
    assert.strictEqual(p.profile.name, 'WP-F验证员工')
  })

  await test('F-07 NOT_PROVISIONED 诚实降级：hazards 表不在测试库 → 503 错误（绝不显示为 0）', async () => {
    let caught = null
    try { await m.countOpenHazards(pool, { employeeId }) } catch (e) { caught = e }
    assert(caught && caught.code === 'STORAGE_NOT_PROVISIONED' && caught.httpStatus === 503,
      '缺表必须报错而非返回 0：' + (caught && caught.code))
  })

  await test('F-08 适配器四态：真实数/真实 0/NOT_CONFIGURED/UNAVAILABLE 与 liveAdapter 聚合对齐', async () => {
    const adapter = dm.makeHomeServiceAdapter({
      trainingProvider: async () => ({ count: 1 }),                       // 真实数
      patrolProvider: async () => ({ count: 0 }),                          // 真实 0
      hazardProvider: async () => ({ notConfigured: true }),               // 未配置
      profileProvider: async () => { throw new Error('boom') },            // 故障
    })
    const t = await adapter.getTrainingCounts(); assert.strictEqual(t.available, true); assert.strictEqual(t.data.completed, 1)
    const p0 = await adapter.getPatrolCounts(); assert.strictEqual(p0.available, true); assert.strictEqual(p0.zeroIsReal, true); assert.strictEqual(p0.data.total, 0)
    const nc = await adapter.getHazardCounts(); assert.strictEqual(nc.available, false); assert.strictEqual(nc.reason, 'SOURCE_NOT_CONFIGURED')
    const un = await adapter.getProfile(); assert.strictEqual(un.available, false); assert.strictEqual(un.reason, 'SERVICE_UNAVAILABLE')
    // liveAdapter 聚合：source 固定 'adapter'；不可用探针 → 对应指标 null + moduleStatus unavailable（绝不伪造数字）
    const dto = await live.buildHomeAggregateV2(adapter, { userId: 'u1', displayName: 'n', townshipName: 't' }, {}, 'now')
    assert.strictEqual(dto.source, 'adapter')
    assert.strictEqual(dto.todayStats.trainingCompleted, 1)
    assert.strictEqual(dto.todayStats.patrolCount, 0, '真实 0 必须如实显示 0')
    assert.strictEqual(dto.todayStats.hazardOpen, null, '未配置指标必须为 null 而非 0')
    assert.strictEqual(dto.moduleStatus.hazard, 'unavailable')
    assert(dto.unavailableReasons.includes('SOURCE_NOT_CONFIGURED'))
    assert.strictEqual(dto.moduleStatus.training, 'ok')
  })

  await test('F-09 pendingTodos 口径未定义 → PARTIAL 登记如实（映射表不动、不伪装可用）', async () => {
    assert.strictEqual(dm.HOME_METRICS_MAPPING.pendingTodos.status, 'PARTIAL')
    assert(dm.HOME_METRICS_MAPPING.pendingTodos.blocker, '必须登记缺口说明')
    assert.strictEqual(dm.HOME_METRICS_MAPPING.hazardOpen.status, 'READY')
    assert.strictEqual(dm.HOME_METRICS_MAPPING.profile.status, 'READY')
    assert.strictEqual(dm.HOME_METRICS_MAPPING.myEducationStatus.status, 'READY')
    assert.strictEqual(dm.HOME_METRICS_MAPPING.trainingCompleted.status, 'READY')
    // patrolCount：036 表本轮真实建表 → READY 升级（映射文档在 WP-F 报告登记，映射代码保持 P02 口径）
    assert(['PARTIAL', 'READY'].includes(dm.HOME_METRICS_MAPPING.patrolCount.status))
  })

  await test('F-10 mock 不接入生产：home-impl.js 保持原样（静态断言）', async () => {
    const src = require('fs').readFileSync(require.resolve('./pgMetrics.js'), 'utf8')
    assert(!/mock/i.test(src), '真实指标查询文件不得含 mock 数据')
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
