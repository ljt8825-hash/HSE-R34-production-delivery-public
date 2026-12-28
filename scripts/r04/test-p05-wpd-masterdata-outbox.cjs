/**
 * HSE-R04-P05 WP-D：三违主数据关联与 Outbox 接入核查 —— 真实 PostgreSQL 测试
 * 目标库：test_hse_r04_p05_01（隔离可丢弃）。
 * 结论性核查（证据化，不虚构）：
 *   D-1 driver_id / violator_employee_id 外键 → employee(id)：FK 409 真实生效
 *   D-2 车辆主数据表不存在：vehicle_id 无外键、无 vehicle 主表（查询 42P01 fail-closed）
 *   D-3 Outbox AGGREGATE_TYPES 无 three_violation 类型（公共常量，未批准不得擅改）
 *   D-4 既有三违查询能力保持（P04 WP-B 列表/详情路由可达）
 * 不生成任何考核结果；不开放写入。
 */
'use strict'
const assert = require('assert')
const path = require('path')
const { createRequire } = require('module')
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'))

process.env.NODE_ENV = 'test'
process.env.DB_HOST = '127.0.0.1'
process.env.DB_PORT = '5432'
process.env.DB_USER = 'postgres'
process.env.DB_NAME = 'test_hse_r04_p05_01'
process.env.DB_PASSWORD = 'TEST_ONLY_p05-test-db-empty-password'
process.env.JWT_SECRET = 'TEST_ONLY_p05-security-test-secret-e2e-only-not-production'
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_p05-security-test-refresh-secret-e2e-only-not-production'

const express = serverRequire('express')
const supertest = serverRequire('supertest')
const bcryptjs = serverRequire('bcryptjs')
const { Pool } = serverRequire('pg')

const EXPECTED_DB = 'test_hse_r04_p05_01'
const APPID = 'wx95fb0d2562b4e5a3'
const { authMiddleware } = require('../../server/middleware/auth')
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth')
const loginRouter = require('../../server/routes/auth')
const r04Read = require('../../server/routes/mobileV1R04Read')
const { AGGREGATE_TYPES } = require('../../server/constants/r03Contracts')

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const admin = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const app = express()
  app.use(express.json())
  app.use('/auth', loginRouter)
  app.use('/api/mobile/v1', authMiddleware, mobileAuthGuard, r04Read)

  await test('WD-00 连接身份：必须为 test_hse_r04_p05_01', async () => {
    const r = await pool.query('SELECT current_database() AS db')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB)
  })

  // seed
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5d_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5d_%'")
  await admin.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wp5d-%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_W5_D%'")
  const drv = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_D_DRV','WP5D驾驶员','测试部') RETURNING id")).rows[0].id
  const vio = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_D_VIO','WP5D被记录人','测试部') RETURNING id")).rows[0].id
  await admin.query(`INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id, review_status) VALUES ('wp5d-tv-1','TX001',now(),$1,$2,'pending')`, [drv, vio])

  await test('WD-01 driver_id/violator FK→employee：合法引用可查（JOIN 真实姓名）', async () => {
    const r = await pool.query(`SELECT v.id, d.name AS driver_name, ve.name AS violator_name FROM r04_three_violation_records v
      LEFT JOIN employee d ON d.id=v.driver_id LEFT JOIN employee ve ON ve.id=v.violator_employee_id
      WHERE v.client_request_id='wp5d-tv-1'`)
    assert.strictEqual(r.rows[0].driver_name, 'WP5D驾驶员')
    assert.strictEqual(r.rows[0].violator_name, 'WP5D被记录人')
  })
  await test('WD-02 FK 409：violator_employee_id 引用不存在员工 → 23503 受控拒绝', async () => {
    let caught = null
    try {
      await admin.query(`INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id, review_status) VALUES ('wp5d-tv-bad','TX001',now(),$1,999999999,'pending')`, [drv])
    } catch (e) { caught = e }
    assert(caught && caught.code === '23503', '应为 FK 违规 23503，实际 ' + (caught && caught.code))
  })
  await test('WD-03 车辆主数据缺失证据：vehicle/driver/car 主表均不存在（42P01 fail-closed）', async () => {
    for (const t of ['vehicle', 'vehicles', 'driver', 'drivers', 'driver_vehicle']) {
      let e = null
      try { await pool.query(`SELECT 1 FROM public.${t} LIMIT 1`) } catch (err) { e = err }
      assert(e && e.code === '42P01', `表 ${t} 应不存在（42P01），实际 ${e && e.code}`)
    }
    // vehicle_id 无【外键】（仅存在"主体三选一非空" CHECK 约束——P04 038 草案设计）
    const fk = await admin.query("SELECT count(*)::int c FROM pg_constraint WHERE conrelid='r04_three_violation_records'::regclass AND contype='f' AND pg_get_constraintdef(oid) LIKE '%vehicle_id%'")
    assert.strictEqual(fk.rows[0].c, 0, 'vehicle_id 不应有外键（无主表可引）')
    const ck = await admin.query("SELECT count(*)::int c FROM pg_constraint WHERE conrelid='r04_three_violation_records'::regclass AND contype='c' AND conname='r04tv_subject_ck'")
    assert.strictEqual(ck.rows[0].c, 1, '主体 CHECK 约束应存在（driver/vehicle/violator 三选一非空）')
  })
  await test('WD-04 Outbox 聚合类型：无 three_violation 类型（公共常量未批准，不得擅改）', async () => {
    assert.deepStrictEqual(Object.values(AGGREGATE_TYPES).sort(), ['activity', 'hazard', 'induction_ledger', 'patrol'])
    assert(!Object.values(AGGREGATE_TYPES).includes('three_violation'))
  })
  await test('WD-05 既有三违查询保持：P04 只读路由可达（真实 JWT）', async () => {
    const bcryptjs2 = bcryptjs
    const pwdHash = bcryptjs2.hashSync('Wp5RealPass!2026', 10)
    await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username='wp5d_admin')")
    await admin.query("DELETE FROM users WHERE username='wp5d_admin'")
    const u = (await admin.query("INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ('wp5d_admin',$1,'admin','WP5D-A',$2,true) RETURNING id", [pwdHash, vio])).rows[0].id
    await admin.query(`INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
      VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`, [APPID, 'wp5d-openid', u, vio])
    const lr = await supertest(app).post('/auth/login').send({ username: 'wp5d_admin', password: 'TEST_ONLY_Aa1!117f7a46c17e6495' })
    assert.strictEqual(lr.status, 200)
    const r = await supertest(app).get('/api/mobile/v1/three-violations?pageSize=5').set('Authorization', 'Bearer ' + lr.body.data.token)
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 160))
    assert(r.body.data.total >= 1)
  })

  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5d_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5d_%'")
  await admin.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wp5d-%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_W5_D%'")
  await pool.end(); await admin.end()
  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`)
  if (pass !== results.length) process.exit(1)
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
