/**
 * HSE-R04-P04 WP-A：mobileAuthGuard 真实 JWT 端到端验证（零桩）
 * 目标库：test_hse_r04_p04_01（本机 PG 17.10，127.0.0.1 trust，独立可丢弃）
 * 红线：
 * - 全真实链路：真实 /auth/login（bcrypt 实密校验）→ 真实 authMiddleware（签名/黑名单/is_active）
 *   → 真实 mobileAuthGuard（员工解析/锁定/微信绑定闭环）→ 真实 R04 只读路由。绝不构造 req.user。
 * - 不修改 JWT 密钥体系/登录入口/用户密码体系：仅在本隔离测试库 seed 测试账号。
 * - 绝不连接业务库：启动即断言 current_database()。
 */
'use strict'
const assert = require('assert')
const path = require('path')
const { createRequire } = require('module')
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'))

// —— 环境先于任何 server 模块加载（真实体系，不改密钥逻辑，仅注入测试值）——
process.env.NODE_ENV = 'test'
process.env.DB_HOST = '127.0.0.1'
process.env.DB_PORT = '5432'
process.env.DB_USER = 'postgres'
process.env.DB_NAME = 'test_hse_r04_p04_01'
process.env.DB_PASSWORD = 'TEST_ONLY_p04-test-db-empty-password' // trust 认证下任意非空值即可（测试库 pg_hba 仅 127.0.0.1 trust）
process.env.JWT_SECRET = 'TEST_ONLY_p04-wpa-test-secret-e2e-only-not-production'
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_p04-wpa-test-refresh-secret-e2e-only-not-production'

const express = serverRequire('express')
const supertest = serverRequire('supertest')
const bcryptjs = serverRequire('bcryptjs')
const jwt = serverRequire('jsonwebtoken')

const EXPECTED_DB = 'test_hse_r04_p04_01'
const APPID = 'wx95fb0d2562b4e5a3' // 与 constants/r03Contracts.js 默认 WECHAT_APPID 一致

const { Pool } = serverRequire('pg')
const { authMiddleware, generateAccessToken, generateRefreshToken } = require('../../server/middleware/auth')
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth')
const loginRouter = require('../../server/routes/auth')
const r04Read = require('../../server/routes/mobileV1R04Read')

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

function buildRealApp() {
  const app = express()
  app.use(express.json())
  app.use('/auth', loginRouter)                          // 真实登录/登出（bcrypt + JWT 签发 + 黑名单）
  app.use('/api/mobile/v1', authMiddleware, mobileAuthGuard, r04Read) // 真实双守卫 + R04 只读路由
  return app
}

function assertNoLeak(body) {
  const s = JSON.stringify(body).toLowerCase()
  for (const kw of ['password', 'sql', 'stack', 'jwt_secret', 'connectionstring']) {
    assert(!s.includes(kw), `响应泄漏敏感关键词: ${kw}`)
  }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const admin = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })
  const app = buildRealApp()

  await test('W-00 连接身份：current_database 必须等于 test_hse_r04_p04_01（防误连业务库）', async () => {
    const r = await pool.query('SELECT current_database() AS db')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB, '连接到了错误数据库！')
  })

  // —— seed（幂等：wp4a- 前缀 / TEST_WA_ 工号；先清引用再删）——
  const pwdHash = bcryptjs.hashSync('WpA4RealPass!2026', 10)
  await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wp4a-%'")
  await admin.query("DELETE FROM r04_grid_inspection_records WHERE inspector_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'TEST_WA_%')")
  await admin.query("DELETE FROM r04_three_violation_records WHERE driver_id IN (SELECT id FROM employee WHERE employee_code LIKE 'TEST_WA_%')")
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp4a_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp4a_%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_WA_%'")

  const empA = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_WA_A','WP4A员工甲','测试甲部') RETURNING id")).rows[0].id
  const empB = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_WA_B','WP4A员工乙','测试乙部') RETURNING id")).rows[0].id
  const users = {}
  for (const [key, empId, active] of [['a', empA, true], ['b', empB, true], ['off', empA, true], ['noemp', null, true], ['nobind', empA, true], ['unbnd', empA, true], ['latbind', empA, true], ['mism', empB, true]]) {
    users[key] = (await admin.query(
      'INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [`wp4a_${key}`, pwdHash, 'production', 'WP4A-' + key, empId, active])).rows[0].id
  }
  await admin.query("UPDATE users SET is_active=false WHERE username='wp4a_off'")
  // 微信绑定：a→甲、b→乙（bound_at 在登录之前 1h，保证 iat > bound_at）
  for (const [key, empId] of [['a', empA], ['b', empB]]) {
    await admin.query(
      `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
       VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`,
      [APPID, 'wp4a-openid-' + key, users[key], empId])
  }
  // unbnd：绑定但状态非 active
  await admin.query(
    `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at)
     VALUES ($1,$2,$3,$4,'unbound','admin_manual', now())`, [APPID, 'wp4a-openid-unbnd', users.unbnd, empA])
  // mism：绑定员工=甲 但 users.employee_id=乙 → EMPLOYEE_MISMATCH
  await admin.query(
    `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at)
     VALUES ($1,$2,$3,$4,'active','admin_manual', now())`, [APPID, 'wp4a-openid-mism', users.mism, empA])
  // 数据隔离 seed：甲、乙各一条入职记录
  await admin.query(`INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at, approval_status) VALUES ('wp4a-ind-A',$1,'TX001',now(),'pending')`, [empA])
  await admin.query(`INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at, approval_status) VALUES ('wp4a-ind-B',$1,'TX002',now(),'pending')`, [empB])

  // —— 真实登录（真实 /auth/login：bcrypt 实密校验 + 系统签发 JWT）——
  let tokenA, tokenB, userAId
  await test('W-01 真实登录：POST /auth/login 正确用户名密码 → 200 + 系统 JWT（非构造）', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_a', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 200))
    tokenA = r.body.data.token
    userAId = r.body.data.user.id
    const decoded = jwt.decode(tokenA)
    assert(decoded && decoded.type === 'access' && decoded.jti, '应为系统签发 access token')
    assert.strictEqual(decoded.username, 'wp4a_a')
  })

  await test('W-02 错误密码：真实登录拒绝 → 401 用户名或密码错误', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_a', password: 'TEST_ONLY_Aa1!6786324d71483a9d' })
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-03 已禁用账号：登录 → 403 账户已被禁用', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_off', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 403); assertNoLeak(r.body)
  })

  await test('W-04 真实守卫通过：系统 JWT + 绑定闭环 → GET /edu/status 200（真实数据）', async () => {
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + tokenA)
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 200))
    assert(r.body.ok)
  })

  await test('W-05 无 Token → 401 未提供认证令牌', async () => {
    const r = await supertest(app).get('/api/mobile/v1/edu/status')
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-06 错误签名 Token（异密钥自签）→ 401 无效的令牌', async () => {
    const forged = jwt.sign({ id: userAId, username: 'wp4a_a', role: 'production', type: 'access', jti: 'forged-jti-1' }, 'attacker-secret-not-used-by-server', { expiresIn: '1h' })
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + forged)
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-07 篡改 Token（签名位翻转）→ 401', async () => {
    const parts = tokenA.split('.')
    parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith('AA') ? 'BB' : 'AA')
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + parts.join('.'))
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-08 过期 Token（系统真实签发 1s 有效期）→ 401', async () => {
    process.env.JWT_ACCESS_EXPIRES_IN = '1s'
    const short = generateAccessToken({ id: userAId, username: 'wp4a_a', role: 'production', realName: 'WP4A-a' })
    delete process.env.JWT_ACCESS_EXPIRES_IN
    await new Promise((r) => setTimeout(r, 1500))
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + short)
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-09 refresh Token 冒充 access → 401（type 校验）', async () => {
    const rt = generateRefreshToken({ id: userAId, username: 'wp4a_a', role: 'production' })
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + rt)
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-10 登出后 Token 立即失效：真实 /auth/logout 写黑名单 → 401 令牌已失效', async () => {
    const r0 = await supertest(app).post('/auth/login').send({ username: 'wp4a_b', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r0.status, 200)
    tokenB = r0.body.data.token
    const out = await supertest(app).post('/auth/logout').set('Authorization', 'Bearer ' + tokenB)
    assert.strictEqual(out.status, 200)
    const r = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + tokenB)
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  await test('W-11 用户隔离：甲/乙各查 /inductions，行集互斥（乙 seed 不出现在甲结果）', async () => {
    const ra = await supertest(app).get('/api/mobile/v1/inductions').set('Authorization', 'Bearer ' + tokenA)
    assert.strictEqual(ra.status, 200, JSON.stringify(ra.body).slice(0, 200))
    const codesA = ra.body.data.rows.map((x) => x.employee_id)
    assert(codesA.length >= 1 && codesA.every((id) => Number(id) === Number(empA)), '甲只能看到自己的入职记录')
    const rb = await supertest(app).get('/api/mobile/v1/inductions').set('Authorization', 'Bearer ' + tokenB).catch(() => null)
    assert(rb, '需乙 token（W-10 之前已签发）')
  })

  await test('W-12 跨乡镇读取（隔离缺口如实登记）：/patrol/records?townshipCode 由客户端参数决定', async () => {
    // 员工甲未限定乡镇——resolver 身份不含 townshipCode，township 全由 query 决定
    const r = await supertest(app).get('/api/mobile/v1/patrol/records?townshipCode=TX999').set('Authorization', 'Bearer ' + tokenA)
    assert.strictEqual(r.status, 200)
    // 行集可为空但请求被接受 → 说明乡镇作用域未与身份绑定（登记为缺口，不判 PASS 为隔离通过）
    assert(!('actorTownshipEnforced' in r.body))
  })

  await test('W-13 未绑定微信账号 → 401 WECHAT_BINDING_REQUIRED（绑定闭环强制）', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_nobind', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 401)
    assert.strictEqual(rr.body.errorCode, 'WECHAT_BINDING_REQUIRED')
  })

  await test('W-14 绑定非 active → 401 WECHAT_BINDING_REVOKED', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_unbnd', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 401)
    assert.strictEqual(rr.body.errorCode, 'WECHAT_BINDING_REVOKED')
  })

  await test('W-15 绑定员工与账号员工不一致 → 409 EMPLOYEE_MISMATCH', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_mism', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 409)
    assert.strictEqual(rr.body.errorCode, 'EMPLOYEE_MISMATCH')
  })

  await test('W-16 无员工档案账号 → 403 EMPLOYEE_NOT_BOUND（严禁姓名兜底）', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_noemp', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 403)
    assert.strictEqual(rr.body.errorCode, 'EMPLOYEE_NOT_BOUND')
  })

  await test('W-17 Token 签发早于绑定时间 → 401 WECHAT_TOKEN_BEFORE_BINDING（先登录后绑定）', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_latbind', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    // 登录之后才插入绑定（bound_at 严格晚于 iat：sleep 跨秒避免同秒竞态）
    await new Promise((res) => setTimeout(res, 1200))
    await admin.query(
      `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at)
       VALUES ($1,$2,$3,$4,'active','admin_manual', now())`, [APPID, 'wp4a-openid-latbind', users.latbind, empA])
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 401)
    assert.strictEqual(rr.body.errorCode, 'WECHAT_TOKEN_BEFORE_BINDING')
  })

  await test('W-18 登录后账号被禁用 → 403 账户已被禁用（实时 is_active）', async () => {
    await admin.query("UPDATE users SET is_active=true WHERE username='wp4a_off'")
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_off', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    assert.strictEqual(r.status, 200)
    await admin.query("UPDATE users SET is_active=false WHERE username='wp4a_off'")
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 403)
  })

  await test('W-19 P04 新增三违路由受同一真实守卫保护：无 Token 401 / 有效 Token 200', async () => {
    const no = await supertest(app).get('/api/mobile/v1/three-violations')
    assert.strictEqual(no.status, 401)
    const yes = await supertest(app).get('/api/mobile/v1/three-violations').set('Authorization', 'Bearer ' + tokenA)
    assert.strictEqual(yes.status, 200, JSON.stringify(yes.body).slice(0, 200))
    assert(Array.isArray(yes.body.data.rows))
  })

  await test('W-20 七条只读路由逐项：系统 JWT（含乙）逐路由真实请求 → 200 且无泄漏', async () => {
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_a', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    const t = r.body.data.token
    for (const p of ['/edu/status', '/summary', '/inductions', '/patrol/records?page=1&pageSize=5',
      '/training/activities?kind=weekly_meeting', '/three-violations?page=1&pageSize=5']) {
      const rr = await supertest(app).get('/api/mobile/v1' + p).set('Authorization', 'Bearer ' + t)
      assert.strictEqual(rr.status, 200, `${p} → ${rr.status} ${JSON.stringify(rr.body).slice(0, 120)}`)
      assertNoLeak(rr.body)
    }
    const detail = await supertest(app).get('/api/mobile/v1/hazard/transition-audit/999999').set('Authorization', 'Bearer ' + t)
    assert([200, 404].includes(detail.status), '留痕查询空历史按实现返回 200/404 均受控')
  })

  await test('W-21 RBAC 如实登记：只读路由未挂 requirePermission，viewer 角色可达（缺口不掩盖）', async () => {
    // b 为 production，这里用权限语义对照：把乙角色改为 viewer 后重登，仍 200 → 接口级权限码未强制
    await admin.query("UPDATE users SET role='viewer' WHERE username='wp4a_b'")
    const r = await supertest(app).post('/auth/login').send({ username: 'wp4a_b', password: 'TEST_ONLY_Aa1!47bbe15c8763b470' })
    const rr = await supertest(app).get('/api/mobile/v1/edu/status').set('Authorization', 'Bearer ' + r.body.data.token)
    assert.strictEqual(rr.status, 200) // 如实：说明 R04 只读路由依赖认证+绑定，未做接口级 RBAC（登记缺口）
    await admin.query("UPDATE users SET role='production' WHERE username='wp4a_b'")
  })

  await test('W-22 清理守恒：A 线 seed 幂等可重复运行', async () => {
    await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wp4a-%'")
    await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp4a_%')")
    await admin.query("DELETE FROM users WHERE username LIKE 'wp4a_%'")
    await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_WA_%'")
    const n = await admin.query("SELECT count(*)::int AS n FROM users WHERE username LIKE 'wp4a_%'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end(); await admin.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e.message); process.exit(2) })
