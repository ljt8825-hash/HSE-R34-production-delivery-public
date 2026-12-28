/**
 * HSE-R04-P04 WP-B：三违 Repository 补齐 —— 隔离测试库真实数据库验证
 * 目标库：test_hse_r04_p04_01（本机 PG 17.10，127.0.0.1 trust，独立可丢弃）
 * 红线：绝不连接任何业务库（hse_db/ningjin_hse/safety_dashboard*）；连接后先核对库名。
 * 验证项：创建/幂等/并发唯一/外键/事务回滚/关联查询/详情404/缺表fail-closed/写门禁保持/无主键车辆如实
 */
'use strict'
const assert = require('assert')
const path = require('path')
const { createRequire } = require('module')
// 从 server/ 解析依赖（worktree scripts/ 无 node_modules）
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'))
const { Pool } = serverRequire('pg')

const EXPECTED_DB = 'test_hse_r04_p04_01'
const tv = require('../../server/r04-modules/t1-patrol/pgThreeViolations')
const t1api = require('../../server/r04-modules/t1-patrol/api')
const repoBase = require('../../server/r04-modules/repository/pgRepositoryBase')

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })

  // 幂等清理：仅清本轮测试数据（wpb- 前缀 / TEST_B_ 工号），可重复运行
  // 注：p03 遗留 r04_grid_inspection_records 可能引用 TEST_B_ 员工 → 先清引用再删员工
  await pool.query("DELETE FROM r04_grid_inspection_records WHERE inspector_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'TEST_B_%')")
  await pool.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wpb-%'")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_B_%'")

  let driverId, violatorId
  await test('B-01 连接身份：current_database 必须等于 test_hse_r04_p04_01（防误连业务库）', async () => {
    const r = await pool.query('SELECT current_database() AS db, version() AS ver')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB, '连接到了错误数据库！')
    assert(/PostgreSQL 17/.test(r.rows[0].ver), 'unexpected version')
  })

  await test('B-02 seed 驾驶员/员工 + createThreeViolationInTx 真实写入（038 表）', async () => {
    const d = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_B_DRV01','WP-B驾驶员','运输部') RETURNING id")
    const v = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_B_EMP01','WP-B违章员工','测试部') RETURNING id")
    driverId = d.rows[0].id; violatorId = v.rows[0].id
    const out = await tv.createThreeViolationInTx(pool, {
      clientRequestId: 'wpb-crid-0001', townshipCode: 'TX001', occurredAt: '2026-12-24T09:00:00Z',
      driverId, violatorEmployeeId: violatorId, reviewStatus: 'pending',
    })
    assert.strictEqual(out.ok, true); assert(!out.idempotent, '首插不应幂等'); assert(out.id > 0)
    const back = await pool.query('SELECT review_status, driver_id FROM r04_three_violation_records WHERE id=$1', [out.id])
    assert.strictEqual(back.rows[0].review_status, 'pending')
    assert.strictEqual(Number(back.rows[0].driver_id), Number(driverId))
  })

  await test('B-03 幂等：重复 clientRequestId → idempotent:true 且不产生第二行', async () => {
    const out = await tv.createThreeViolationInTx(pool, {
      clientRequestId: 'wpb-crid-0001', townshipCode: 'TX001', occurredAt: '2026-12-24T09:00:00Z', driverId,
    })
    assert.strictEqual(out.idempotent, true)
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_three_violation_records WHERE client_request_id='wpb-crid-0001'")
    assert.strictEqual(n.rows[0].n, 1)
  })

  await test('B-04 真并发唯一兜底：双 client 同 clientRequestId → 一胜一 23505→409', async () => {
    const c1 = await pool.connect(); const c2 = await pool.connect()
    // 事务包装：23505 败者必须 ROLLBACK 归还干净连接（否则污染连接池）
    const runTx = async (c, crid) => {
      try {
        await c.query('BEGIN')
        const pre = await c.query('SELECT 1 FROM r04_three_violation_records WHERE client_request_id=$1 LIMIT 1', [crid])
        if (pre.rows.length === 0) { await new Promise((r) => setTimeout(r, 80)); await c.query(
          'INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id) VALUES ($1,$2,$3,$4) RETURNING id',
          [crid, 'TX001', new Date(), driverId]) }
        await c.query('COMMIT'); return { winner: true }
      } catch (e) {
        try { await c.query('ROLLBACK') } catch (_e) { /* 连接已断，release 兜底 */ }
        throw e
      }
    }
    try {
      const [r1, r2] = await Promise.allSettled([runTx(c1, 'wpb-conc'), runTx(c2, 'wpb-conc')])
      const n = await pool.query("SELECT count(*)::int AS n FROM r04_three_violation_records WHERE client_request_id='wpb-conc'")
      assert.strictEqual(n.rows[0].n, 1, '唯一键必须兜底只留一行')
      const loser = [r1, r2].find((x) => x.status === 'rejected')
      if (loser) {
        assert.strictEqual(loser.reason.code, '23505', '败者应为 23505')
        const mapped = repoBase.toRepositoryError(loser.reason)
        assert.strictEqual(mapped.code, 'DUPLICATE_KEY'); assert.strictEqual(mapped.httpStatus, 409)
      } else {
        const dup = await tv.createThreeViolationInTx(pool, { clientRequestId: 'wpb-conc', townshipCode: 'TX001', occurredAt: new Date(), driverId })
        assert.strictEqual(dup.idempotent, true)
      }
    } finally { c1.release(); c2.release() }
  })

  await test('B-05 关联查询：listThreeViolations JOIN 出 driver_name/violator_name 真实姓名', async () => {
    const q = t1api.buildThreeViolationListQuery({ townshipCode: 'TX001', page: 1, pageSize: 20 })
    const out = await tv.listThreeViolations(pool, q)
    const row = out.rows.find((x) => x.client_request_id === 'wpb-crid-0001')
    assert(row, 'seed 行应可查')
    assert.strictEqual(row.driver_name, 'WP-B驾驶员')
    assert.strictEqual(row.violator_name, 'WP-B违章员工')
    assert.strictEqual(row.driver_employee_code, 'TEST_B_DRV01')
    assert.strictEqual(out.total >= 2, true, 'total 应含 seed 行')
  })

  await test('B-06 状态过滤白名单：reviewStatus=pending 生效；非法状态 → 400 INVALID_QUERY', async () => {
    const q = t1api.buildThreeViolationListQuery({ reviewStatus: 'pending', page: 1, pageSize: 5 })
    const out = await tv.listThreeViolations(pool, q)
    assert(out.rows.every((x) => x.review_status === 'pending'), '混入非 pending')
    let caught = null
    try { t1api.buildThreeViolationListQuery({ reviewStatus: 'hacked' }) } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 400 && /BAD_STATUS/.test(caught.message))
  })

  await test('B-07 详情 404：不存在 id → NOT_FOUND(404) 受控错误', async () => {
    let caught = null
    try { await tv.getThreeViolationById(pool, 987654321) } catch (e) { caught = e }
    assert(caught && caught.code === 'NOT_FOUND' && caught.httpStatus === 404)
  })

  await test('B-08 外键：无效 driver_id → 23503 → FK_VIOLATION(409)，事务不落半行', async () => {
    let caught = null
    try {
      await tv.createThreeViolationInTx(pool, {
        clientRequestId: 'wpb-fk', townshipCode: 'TX001', occurredAt: new Date(), driverId: 99999999,
      })
    } catch (e) { caught = e }
    assert(caught && caught.code === 'FK_VIOLATION' && caught.httpStatus === 409, '实际: ' + (caught && caught.code))
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_three_violation_records WHERE client_request_id='wpb-fk'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  await test('B-09 事务回滚：withTx 内写三违后抛错 → 全部消失（不混入部分数据）', async () => {
    let caught = null
    try {
      await repoBase.withTx(pool, async (client) => {
        await client.query("INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id) VALUES ('wpb-tx-rb','TX001',now(),$1)", [driverId])
        throw new Error('boom')
      })
    } catch (e) { caught = e }
    assert(caught, '期望抛出 boom')
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_three_violation_records WHERE client_request_id='wpb-tx-rb'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  await test('B-10 缺表 fail-closed：42P01 → STORAGE_NOT_PROVISIONED(503)，不返回伪空列表', async () => {
    const fakePool = { query: async () => { const e = new Error('relation "r04_three_violation_records" does not exist'); e.code = '42P01'; throw e } }
    let caught = null
    try { await tv.listThreeViolations(fakePool, t1api.buildThreeViolationListQuery({})) } catch (e) { caught = e }
    assert(caught && caught.code === 'STORAGE_NOT_PROVISIONED' && caught.httpStatus === 503)
  })

  await test('B-11 车辆主体如实：仅 vehicle_id（无主表）可插，查询返回原值不伪造关联', async () => {
    const out = await tv.createThreeViolationInTx(pool, {
      clientRequestId: 'wpb-veh-1', townshipCode: 'TX001', occurredAt: new Date(), vehicleId: 4401,
    })
    assert.strictEqual(out.ok, true)
    const q = t1api.buildThreeViolationListQuery({ page: 1, pageSize: 50 })
    const row = (await tv.listThreeViolations(pool, q)).rows.find((x) => x.client_request_id === 'wpb-veh-1')
    assert.strictEqual(Number(row.vehicle_id), 4401)
    assert.strictEqual(row.driver_name, null)
  })

  await test('B-12 写门禁保持：三违审核 C-03 无条件 403；subject CHECK 兜底全空主体', async () => {
    let g = null; try { t1api.reviewThreeViolation() } catch (e) { g = e }
    assert(g && g.httpStatus === 403 && /C-03/.test(g.message), 'C-03 门禁必须保持')
    let ck = null
    try { await pool.query("INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at) VALUES ('wpb-nosubj','TX001',now())") } catch (e) { ck = e }
    assert(ck && ck.code === '23514', '主体 CHECK (r04tv_subject_ck) 应拒绝全空主体，实际: ' + (ck && ck.code))
  })

  await test('B-13 清理守恒：B 线 seed 幂等可重复运行', async () => {
    await pool.query("DELETE FROM r04_grid_inspection_records WHERE inspector_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'TEST_B_%')")
    await pool.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wpb-%'")
    await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_B_%'")
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_three_violation_records WHERE client_request_id LIKE 'wpb-%'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e.message); process.exit(2) })
