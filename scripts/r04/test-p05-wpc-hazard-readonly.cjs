/**
 * HSE-R04-P05 WP-C：隐患只读查询 —— 真实 PostgreSQL 测试
 * 目标库：test_hse_r04_p05_01（隔离可丢弃）。
 * 测试库谱系无 hazards 表：脚本自建 test-only fixture（列来自仓库 legacy SQL 证据），
 * 结束时 DROP——不进入迁移账本、不是正式 schema（正式 hazards 存在于业务库，SQL 相同）。
 * 认证：真实 JWT（admin / grid_inspector），RBAC + 数据范围走 P05 真实矩阵。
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

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

// test-only fixture：legacy hazards 列（hazardService/biService/employeeService SQL 证据）
const FIXTURE_DDL = `CREATE TABLE IF NOT EXISTS public.hazards (
  id serial PRIMARY KEY,
  description text,
  hazard_date date,
  hazard_type text,
  location text,
  risk_level text,
  responsible_id bigint,
  checker_id bigint,
  fixer_id bigint,
  deadline_days int,
  related_risk_id bigint,
  is_deleted boolean DEFAULT false,
  status text DEFAULT 'discovered',
  created_at timestamptz DEFAULT now()
)`

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const admin = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const app = express()
  app.use(express.json())
  app.use('/auth', loginRouter)
  app.use('/api/mobile/v1', authMiddleware, mobileAuthGuard, r04Read)

  await test('HC-00 连接身份：必须为 test_hse_r04_p05_01', async () => {
    const r = await pool.query('SELECT current_database() AS db')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB)
  })

  // —— seed（幂等）——
  await admin.query('DROP TABLE IF EXISTS public.hazards')
  await admin.query(FIXTURE_DDL)
  await admin.query(`INSERT INTO hazards (description, hazard_date, hazard_type, location, risk_level, status) VALUES
    ('配电箱门未锁（发现）','2026-12-01','用电安全','一号车间','major','discovered'),
    ('灭火器过期（处理中）','2026-12-05','消防','仓库A','ordinary','processing'),
    ('脚手架隐患（待复核）','2026-12-10','高处作业','二号楼','major','pending_review'),
    ('通道堆物（已闭环）','2026-11-20','文明施工','料场','ordinary','closed'),
    ('软删行不可见','2026-12-15','其他','后台','ordinary','discovered')`)
  await admin.query("UPDATE hazards SET is_deleted = true WHERE description = '软删行不可见'")

  // 真实登录两个角色
  const pwdHash = bcryptjs.hashSync('Wp5RealPass!2026', 10)
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username IN ('wp5c_admin','wp5c_gi'))")
  await admin.query("DELETE FROM users WHERE username IN ('wp5c_admin','wp5c_gi')")
  await admin.query("DELETE FROM employee WHERE employee_code = 'TEST_W5_C'")
  const empC = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_C','WP5C员工','测试部') RETURNING id")).rows[0].id
  const uAdmin = (await admin.query("INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ('wp5c_admin',$1,'admin','WP5C-A',$2,true) RETURNING id", [pwdHash, empC])).rows[0].id
  const uGi = (await admin.query("INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ('wp5c_gi',$1,'grid_inspector','WP5C-G',$2,true) RETURNING id", [pwdHash, empC])).rows[0].id
  for (const [key, uid] of [['admin', uAdmin], ['gi', uGi]]) {
    await admin.query(`INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
      VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`, [APPID, 'wp5c-openid-' + key, uid, empC])
  }
  let tAdmin, tGi
  await test('HC-01 真实登录 admin / grid_inspector', async () => {
    for (const [k, u] of [['admin', 'wp5c_admin'], ['gi', 'wp5c_gi']]) {
      const r = await supertest(app).post('/auth/login').send({ username: u, password: 'TEST_ONLY_Aa1!117f7a46c17e6495' })
      assert.strictEqual(r.status, 200)
      if (k === 'admin') tAdmin = r.body.data.token; else tGi = r.body.data.token
    }
  })
  const get = (tok, p) => supertest(app).get('/api/mobile/v1' + p).set('Authorization', 'Bearer ' + tok)

  await test('HC-02 隐患列表 200：软删行不可见，返回 hazards_unified_master 来源标注', async () => {
    const r = await get(tAdmin, '/hazard/list')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 200))
    assert.strictEqual(r.body.data.total, 4)
    assert.strictEqual(r.body.data.source, 'hazards_unified_master')
    assert(!r.body.data.rows.some((x) => x.description === '软删行不可见'))
  })
  await test('HC-03 状态过滤：status=closed 仅已闭环行（四态状态机词汇保持）', async () => {
    const r = await get(tAdmin, '/hazard/list?status=closed')
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.body.data.total, 1)
    assert.strictEqual(r.body.data.rows[0].status, 'closed')
  })
  await test('HC-04 状态白名单：非法 status → 400 INVALID_QUERY', async () => {
    const r = await get(tAdmin, '/hazard/list?status=已完成')
    assert.strictEqual(r.status, 400); assert.strictEqual(r.body.errorCode, 'INVALID_QUERY')
  })
  await test('HC-05 详情 200 + 不存在 404 + 非法ID 400', async () => {
    const any = (await admin.query('SELECT id FROM hazards WHERE status=\'discovered\' AND is_deleted=false LIMIT 1')).rows[0]
    const r1 = await get(tAdmin, '/hazard/' + any.id)
    assert.strictEqual(r1.status, 200); assert.strictEqual(r1.data && r1.data.status, undefined)
    assert.strictEqual(r1.body.data.status, 'discovered')
    const r2 = await get(tAdmin, '/hazard/99999999')
    assert.strictEqual(r2.status, 404); assert.strictEqual(r2.body.errorCode, 'HAZARD_NOT_FOUND')
    const r3 = await get(tAdmin, '/hazard/abc')
    assert.strictEqual(r3.status, 400)
  })
  await test('HC-06 RBAC：grid_inspector → hazard/list 403 ROLE_NOT_PERMITTED（特权限定）', async () => {
    const r = await get(tGi, '/hazard/list')
    assert.strictEqual(r.status, 403); assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED')
  })
  await test('HC-07 分页：pageSize=2&page=2 返回第二页且 total=4', async () => {
    const r = await get(tAdmin, '/hazard/list?pageSize=2&page=2')
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.body.data.page, 2); assert.strictEqual(r.body.data.total, 4)
    assert(r.body.data.rows.length >= 1 && r.body.data.rows.length <= 2)
  })
  await test('HC-08 fail-closed：表不存在 → 503 STORAGE_NOT_PROVISIONED（不返回伪造空列表）', async () => {
    await admin.query('ALTER TABLE public.hazards RENAME TO hazards_fixture_hidden')
    try {
      const r = await get(tAdmin, '/hazard/list')
      assert.strictEqual(r.status, 503, JSON.stringify(r.body).slice(0, 160))
      assert.strictEqual(r.body.errorCode, 'STORAGE_NOT_PROVISIONED')
    } finally { await admin.query('ALTER TABLE hazards_fixture_hidden RENAME TO hazards') }
  })
  await test('HC-09 只读证明：测试全程 hazards 行数不变（无写入路径）', async () => {
    const c1 = (await admin.query('SELECT count(*)::int AS c FROM hazards')).rows[0].c
    assert.strictEqual(c1, 5)
  })

  // 清理 fixture 与 seed（测试库谱系保持无 hazards 表——与业务库真实形态一致）
  await admin.query('DROP TABLE IF EXISTS public.hazards')
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5c_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5c_%'")
  await admin.query("DELETE FROM employee WHERE employee_code = 'TEST_W5_C'")
  await pool.end(); await admin.end()
  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`)
  if (pass !== results.length) process.exit(1)
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
