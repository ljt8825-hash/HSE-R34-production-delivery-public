/**
 * HSE-R04-P05 WP-E：PC 管理后台真实接入验证
 * 目标库：test_hse_r04_p05_01（隔离可丢弃）。
 * 验证链：真实 /auth/login（PC 同一 JWT 体系）→ authMiddleware + requireRole('admin','hse_manager')
 *   → /api/hse/v1/*（与 PC 培训台账页 v1 面板同一路径/参数）→ 真实 PG。
 * 附加：PC 代码接线静态断言（页面 import / API 路径 / 挂载点三方一致）。
 */
'use strict'
const assert = require('assert')
const fs = require('fs')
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
const { authMiddleware, requireRole } = require('../../server/middleware/auth')
const loginRouter = require('../../server/routes/auth')
const hseV1Admin = require('../../server/routes/hseV1AdminRead')

const PC = path.resolve(__dirname, '..', '..', '安全看板vben', 'apps', 'web-naive')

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
  app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager'), hseV1Admin) // 与 app.js 挂载同构

  await test('WE-00 连接身份：必须为 test_hse_r04_p05_01', async () => {
    const r = await pool.query('SELECT current_database() AS db')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB)
  })

  // seed：培训活动 + 管理端账号
  await admin.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wp5e-%'")
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5e_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5e_%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_W5_E%'")
  const empE = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_E','WP5E员工','测试部') RETURNING id")).rows[0].id
  const pwdHash = bcryptjs.hashSync('Wp5RealPass!2026', 10)
  const uAdmin = (await admin.query("INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ('wp5e_admin',$1,'admin','WP5E-A',$2,true) RETURNING id", [pwdHash, empE])).rows[0].id
  const uGi = (await admin.query("INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ('wp5e_gi',$1,'grid_inspector','WP5E-G',$2,true) RETURNING id", [pwdHash, empE])).rows[0].id
  for (const [key, uid] of [['admin', uAdmin], ['gi', uGi]]) {
    await admin.query(`INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
      VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`, [APPID, 'wp5e-openid-' + key, uid, empE])
  }
  await admin.query(`INSERT INTO training_activity_records (client_request_id, record_no, batch_no, activity_kind, state_code, town, month, train_date, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept, submitter_role_label, subject_employee_id, subject_code_snapshot, subject_name_snapshot, review_status)
    VALUES ('wp5e-act-1','WP5E-001','WP5E-B1','weekly_meeting','uploaded','TX001','2026-12','2026-12-20',(SELECT id FROM users WHERE username='wp5e_admin'),(SELECT id FROM employee WHERE employee_code='TEST_W5_E'),'WP5E提交人','测试部','submitter',(SELECT id FROM employee WHERE employee_code='TEST_W5_E'),'TEST_W5_E','WP5E周例会','pending'),
           ('wp5e-act-2','WP5E-002','WP5E-B1','driver_three_check','uploaded','TX001','2026-12','2026-12-21',(SELECT id FROM users WHERE username='wp5e_admin'),(SELECT id FROM employee WHERE employee_code='TEST_W5_E'),'WP5E提交人','测试部','submitter',(SELECT id FROM employee WHERE employee_code='TEST_W5_E'),'TEST_W5_E','WP5E三检','pending')`)

  let tAdmin, tGi
  await test('WE-01 真实登录（PC 同源 JWT 体系）admin / grid_inspector', async () => {
    for (const [k, u] of [['admin', 'wp5e_admin'], ['gi', 'wp5e_gi']]) {
      const r = await supertest(app).post('/auth/login').send({ username: u, password: 'TEST_ONLY_Aa1!117f7a46c17e6495' })
      assert.strictEqual(r.status, 200)
      if (k === 'admin') tAdmin = r.body.data.token; else tGi = r.body.data.token
    }
  })
  const get = (tok, p) => supertest(app).get('/api/hse/v1' + p).set('Authorization', 'Bearer ' + tok)

  await test('WE-02 PC 培训台账 v1 面板同路径真实调用：/api/hse/v1/training/activities 200 + 真实数据', async () => {
    const r = await get(tAdmin, '/training/activities?page=1&pageSize=10')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 200))
    assert(Array.isArray(r.body.data.rows))
    const row = r.body.data.rows.find((x) => x.record_no === 'WP5E-001')
    assert(row, '应含本轮 seed 的周例会行')
    assert.strictEqual(row.kind, 'weekly_meeting', 'kind 反向映射真实')
  })
  await test('WE-03 kind 过滤 + 分页参数真实生效', async () => {
    const r = await get(tAdmin, '/training/activities?kind=sancha&page=1&pageSize=5')
    assert.strictEqual(r.status, 200)
    assert(r.body.data.rows.every((x) => x.kind === 'sancha'), 'DB driver_three_check 应反向映射为业务 sancha')
    assert(r.body.data.rows.some((x) => x.record_no === 'WP5E-002'))
  })
  await test('WE-04 RBAC：grid_inspector → /api/hse/v1 403（PC 页面对非管理员不可用）', async () => {
    const r = await get(tGi, '/training/activities')
    assert.strictEqual(r.status, 403, JSON.stringify(r.body).slice(0, 160)) // requireRole 既有响应契约 {success:false,code:403}
  })
  await test('WE-05 未登录 → 401（全局 authMiddleware）', async () => {
    const r = await supertest(app).get('/api/hse/v1/training/activities')
    assert.strictEqual(r.status, 401)
  })
  await test('WE-06 隐患台账 fail-closed：测试库无 hazards 表 → 503 STORAGE_NOT_PROVISIONED', async () => {
    const r = await get(tAdmin, '/hazard/list')
    assert.strictEqual(r.status, 503, JSON.stringify(r.body).slice(0, 160))
    assert.strictEqual(r.body.errorCode, 'STORAGE_NOT_PROVISIONED')
  })

  // —— PC 代码接线静态断言（页面 → API 封装 → 服务端挂载 三方一致）——
  await test('WE-07 PC 接线三方一致：页面 import ↔ API 路径 ↔ 服务端路由', async () => {
    const pageSrc = fs.readFileSync(path.join(PC, 'src/views/ledger/training/index.vue'), 'utf8')
    const apiSrc = fs.readFileSync(path.join(PC, 'src/api/hse/hseV1.ts'), 'utf8')
    const appSrc = fs.readFileSync(path.resolve(__dirname, '..', '..', 'server', 'app.js'), 'utf8')
    assert(pageSrc.includes("from '#/api/hse/hseV1'"), '页面未引入 hseV1 API')
    assert(pageSrc.includes('loadHseV1Activities'), '页面未挂载 v1 加载函数')
    assert(apiSrc.includes("'/hse/v1/training/activities'"), 'API 封装路径不对')
    assert(appSrc.includes("app.use('/api/hse/v1'"), '服务端未挂载 /api/hse/v1')
    assert(appSrc.includes("requireRole('admin', 'hse_manager')"), '挂载缺 requireRole')
    assert(!/safety_manager/.test(appSrc), 'app.js 不得出现无效角色 safety_manager')
  })
  await test('WE-08 只读证明：seed 行数全程不变（v1 管理端无写路径）', async () => {
    const c = (await admin.query("SELECT count(*)::int c FROM training_activity_records WHERE client_request_id LIKE 'wp5e-%'")).rows[0].c
    assert.strictEqual(c, 2)
  })

  await admin.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wp5e-%'")
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5e_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5e_%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_W5_E%'")
  await pool.end(); await admin.end()
  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`)
  if (pass !== results.length) process.exit(1)
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
