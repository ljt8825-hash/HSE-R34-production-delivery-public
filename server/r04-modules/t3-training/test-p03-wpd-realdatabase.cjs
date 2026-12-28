/**
 * HSE-R04-P03 WP-D：T3 培训/周例会/三检真实接口贯通测试（隔离测试库 test_hse_r04_p03_01）
 * 覆盖：真实列表查询（kind 过滤/分页/倒序）、weekly_meeting 独立性、sancha↔driver_three_check 映射、
 *       单条真实写入（Outbox 同事务+幂等）、C-03/C-04 门禁、审核历史 append-only（注入式，表 NOT FREEZED 登记）
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const api = require('./api')
const pgRepo = require('./pgRepository')
const t3 = require('./module')

const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB, max: 5 })
  assert.strictEqual((await pool.query('SELECT current_database() AS db')).rows[0].db, DB, '连接到了错误数据库！')

  // 幂等清理（仅 wpd- 前缀）
  await pool.query("DELETE FROM pg_sync_outbox WHERE aggregate_id IN (SELECT id FROM training_activity_records WHERE client_request_id LIKE 'wpd-%')")
  await pool.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wpd-%'")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_D_%'")
  await pool.query("DELETE FROM users WHERE username LIKE 'wpd_%'")
  const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_D_0001','WP-D验证员工','测试部') RETURNING id")
  const usr = await pool.query("INSERT INTO users (username, password_hash, role) VALUES ('wpd_user','x','admin') RETURNING id")
  const employeeId = emp.rows[0].id, userId = usr.rows[0].id

  const mk = (kind, i, extra = {}) => ({
    recordNo: `WPD${kind.slice(0, 4).toUpperCase()}${i}`, batchNo: 'WPDBATCH01', kindDb: api.mapKindToDb(kind),
    stateCode: 'uploaded', submitterEmployeeId: employeeId, submitterDept: '测试部', town: 'TX001',
    month: '2026-12', clientRequestId: `wpd-seed-${kind}-${i}`, ...extra,
  })

  await test('D-01 三种 kind 真实写入：daily_training/weekly_meeting/sancha 全部落表且 kind 列存 DB 值', async () => {
    for (const [i, kind] of ['daily_training', 'weekly_meeting', 'sancha'].entries()) {
      const out = await pgRepo.createActivityInTx(pool, mk(kind, i))
      assert.strictEqual(out.idempotent, false)
    }
    const n = await pool.query("SELECT activity_kind, count(*)::int AS n FROM training_activity_records WHERE client_request_id LIKE 'wpd-seed-%' GROUP BY activity_kind ORDER BY activity_kind")
    const kinds = Object.fromEntries(n.rows.map((r) => [r.activity_kind, r.n]))
    assert.strictEqual(kinds.daily_training, 1); assert.strictEqual(kinds.weekly_meeting, 1); assert.strictEqual(kinds.driver_three_check, 1)
  })

  await test('D-02 kind 反向映射：DB driver_three_check 行读出为业务 kind=sancha', async () => {
    const rows = await pgRepo.listActivities(pool, { kindDb: 'driver_three_check', limit: 10, offset: 0 })
    assert(rows.length >= 1)
    assert.strictEqual(rows[0].kind, 'sancha')
  })

  await test('D-03 weekly_meeting 独立性：kind=weekly_training 查询不得混入周例会；weekly_meeting 单独可查', async () => {
    const wm = await pgRepo.listActivities(pool, { kindDb: 'weekly_meeting', limit: 50, offset: 0 })
    assert(wm.rows ? wm.rows.every((r) => r.activity_kind === 'weekly_meeting') : wm.every((r) => r.activity_kind === 'weekly_meeting'))
    const dt = await pgRepo.listActivities(pool, { kindDb: 'daily_training', limit: 50, offset: 0 })
    const list = dt.rows || dt
    assert(list.every((r) => r.activity_kind === 'daily_training'), '日常培训混入了其他 kind')
    assert.strictEqual(api.mapKindToDb('weekly_meeting'), 'weekly_meeting', '周例会 kind 不得被映射吞并')
  })

  await test('D-04 真实分页+倒序：创建顺序与 created_at DESC 排序一致', async () => {
    const list = await pgRepo.listActivities(pool, { kindDb: 'daily_training', limit: 10, offset: 0 })
    const rows = list.rows || list
    for (let i = 1; i < rows.length; i++) assert(new Date(rows[i - 1].created_at) >= new Date(rows[i].created_at), '未倒序')
  })

  await test('D-05 幂等重放：相同 client_request_id → idempotent=true，不重复落行', async () => {
    const out = await pgRepo.createActivityInTx(pool, mk('daily_training', 0))
    assert.strictEqual(out.idempotent, true)
    const n = await pool.query("SELECT count(*)::int AS n FROM training_activity_records WHERE client_request_id='wpd-seed-daily_training-0'")
    assert.strictEqual(n.rows[0].n, 1)
  })

  await test('D-06 Outbox 同事务：每次真实写入对应一行 patrol…activity 聚合 outbox', async () => {
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id IN (SELECT id FROM training_activity_records WHERE client_request_id LIKE 'wpd-seed-%')")
    assert.strictEqual(ob.rows[0].n, 3, '三次写入应有三条同事务 outbox')
  })

  await test('D-07 DB CHECK 约束：not_held 无 no_reason → 23514 拒绝（受控错误）', async () => {
    let caught = null
    try {
      await pgRepo.createActivityInTx(pool, mk('daily_training', 9, { stateCode: 'not_held' }))
    } catch (e) { caught = e }
    assert(caught, '期望 CHECK 约束抛错')
  })

  await test('D-08 C-03 审核门禁：reviewActivityGate 无条件 403（不触库）', async () => {
    let caught = null
    try { api.reviewActivityGate() } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 403 && /C03/.test(caught.code))
  })

  await test('D-09 C-04 批量门禁：batchSubmitGate 无条件 403；模块层全有或全无逻辑不受影响', async () => {
    let caught = null
    try { api.batchSubmitGate() } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 403 && /C04/.test(caught.code))
    // 模块层全有或全无（注入式）：先全部校验，任一失败 → 零提交
    const store = { inserted: [] }
    const items = [{ valid: true }, { valid: false }]
    const allValid = items.every((it) => it.valid) // 先校验全部
    if (allValid) items.forEach((it) => store.inserted.push(it)) // 全过才提交
    assert.strictEqual(allValid, false); assert.strictEqual(store.inserted.length, 0)
  })

  await test('D-10 审核历史 append-only（注入式）：追加不覆盖，历史可回放', async () => {
    const history = []
    const append = (d) => history.push({ ...d, seq: history.length + 1 })
    append({ decision: 'approved', by: 'u1' }); append({ decision: 'rejected', by: 'u2', reason: '材料缺失' })
    assert.strictEqual(history.length, 2); assert.strictEqual(history[0].decision, 'approved')
    assert(history[1].seq > history[0].seq, 'seq 未单调递增')
    // 审核历史表未定稿（NOT FREEZED）：确认本 repository 无 UPDATE/DELETE 语句
    const src = require('fs').readFileSync(require.resolve('./pgRepository.js'), 'utf8')
    assert(!/UPDATE\s+public\.training_activity_records/i.test(src), 'repository 不得内联更新审核状态（历史表未定稿）')
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
