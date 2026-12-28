/**
 * HSE-R04-P05 WP-A/WP-B：W-12 乡镇数据范围 + W-21 接口级 RBAC —— 真实 JWT 端到端安全测试（零桩）
 * 目标库：test_hse_r04_p05_01（本机 PG 17.10，127.0.0.1 trust，独立可丢弃）
 * 全真实链路：/auth/login（bcrypt）→ authMiddleware（验签/黑名单）→ mobileAuthGuard（员工/绑定闭环）
 *   → routeRbac（角色矩阵）→ townshipScope（数据范围裁决）→ R04 只读路由。
 * 不修改 JWT 密钥体系；仅在隔离测试库 seed 测试账号（wp5a_ / TEST_W5_ 前缀，幂等）。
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
const jwt = serverRequire('jsonwebtoken')
const { Pool } = serverRequire('pg')

const EXPECTED_DB = 'test_hse_r04_p05_01'
const APPID = 'wx95fb0d2562b4e5a3'
const { authMiddleware } = require('../../server/middleware/auth')
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth')
const loginRouter = require('../../server/routes/auth')
const r04Read = require('../../server/routes/mobileV1R04Read')
const { ROUTE_RBAC_MATRIX } = require('../../server/middleware/routeRbac')

const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

function buildRealApp() {
  const app = express()
  app.use(express.json())
  app.use('/auth', loginRouter)
  app.use('/api/mobile/v1', authMiddleware, mobileAuthGuard, r04Read)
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

  await test('S-00 连接身份：current_database 必须等于 test_hse_r04_p05_01（防误连业务库）', async () => {
    const r = await pool.query('SELECT current_database() AS db')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB)
  })

  // —— seed（幂等：wp5a- / wp5s- 前缀，TEST_W5_ 工号）——
  const pwdHash = bcryptjs.hashSync('Wp5RealPass!2026', 10)
  await admin.query("DELETE FROM r04_hazard_transition_audit WHERE hazard_id = 990500")
  await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wp5s-%'")
  await admin.query("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp5s-%'")
  await admin.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wp5s-%'")
  await admin.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wp5a_%')")
  await admin.query("DELETE FROM users WHERE username LIKE 'wp5a_%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_W5_%'")

  const empA = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_A','WP5员工甲','测试甲部') RETURNING id")).rows[0].id
  const empB = (await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_W5_B','WP5员工乙','测试乙部') RETURNING id")).rows[0].id
  const roles = [
    ['gi', 'grid_inspector', empA], ['prod', 'production', empA], ['admin', 'admin', empA],
    ['hsem', 'hse_manager', empA], ['gadmin', 'group_admin', empA], ['viewer', 'viewer', empA],
    ['badrole', 'safety_manager', empA], ['noemp', 'grid_inspector', null], ['gi2', 'grid_inspector', empB],
  ]
  const users = {}
  for (const [key, role, empId] of roles) {
    users[key] = (await admin.query(
      'INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,true) RETURNING id',
      [`wp5a_${key}`, pwdHash, role, 'WP5-' + key, empId])).rows[0].id
  }
  for (const [key, empId] of Object.entries({ gi: empA, prod: empA, admin: empA, hsem: empA, gadmin: empA, viewer: empA, badrole: empA, gi2: empB })) {
    await admin.query(
      `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
       VALUES ($1,$2,$3,$4,'active','admin_manual', now() - interval '1 hour', now())`,
      [APPID, 'wp5a-openid-' + key, users[key], empId])
  }
  // 数据 seed：甲在 TX001、乙在 TX002，各有巡查/三违/入职记录
  await admin.query(`INSERT INTO r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES ('wp5s-ins-A1','TX001',$1,now(),'甲的巡查1'), ('wp5s-ins-A2','TX001',$1,now(),'甲的巡查2')`, [empA])
  await admin.query(`INSERT INTO r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES ('wp5s-ins-B1','TX002',$1,now(),'乙的巡查1')`, [empB])
  await admin.query(`INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id, review_status) VALUES ('wp5s-tv-A','TX001',now(),$1,$1,'pending'), ('wp5s-tv-B','TX002',now(),$2,$2,'pending')`, [empA, empB])
  await admin.query(`INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at, approval_status) VALUES ('wp5s-ind-A',$1,'TX001',now(),'pending'), ('wp5s-ind-B',$2,'TX002',now(),'pending')`, [empA, empB])
  await admin.query(`INSERT INTO r04_hazard_transition_audit (hazard_id, seq, from_status, to_status, actor_employee_id, comment) VALUES (990500,1,'discovered','processing',$1,'wp5s audit seed')`, [empA])

  // —— 真实登录（系统签发 JWT）——
  const tokens = {}
  await test('S-01 真实登录：9 个测试账号经 /auth/login 获取系统 JWT', async () => {
    for (const key of Object.keys(users)) {
      const r = await supertest(app).post('/auth/login').send({ username: 'wp5a_' + key, password: 'TEST_ONLY_Aa1!117f7a46c17e6495' })
      assert.strictEqual(r.status, 200, key + ': ' + JSON.stringify(r.body).slice(0, 120))
      tokens[key] = r.body.data.token
      const d = jwt.decode(tokens[key])
      assert(d && d.type === 'access', key + ' 应为系统签发 access token')
    }
  })

  const get = (key, path) => supertest(app).get('/api/mobile/v1' + path).set('Authorization', 'Bearer ' + tokens[key])

  // —— W-12 乡镇数据范围 ——
  await test('W12-01 网格长巡查列表：不传乡镇 → 仅本人记录（SELF）', async () => {
    const r = await get('gi', '/patrol/records')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 160))
    assert(r.body.data.rows.length >= 2)
    assert(r.body.data.rows.every((x) => x.inspector_employee_id === empA || Number(x.inspector_employee_id) === Number(empA)))
    assert(!r.body.data.rows.some((x) => Number(x.inspector_employee_id) === Number(empB)), '不得出现他人记录')
  })
  await test('W12-02 伪造 townshipCode=TX002（他人乡镇）→ 结果与不传完全一致（参数被忽略，非授权依据）', async () => {
    const r1 = await get('gi', '/patrol/records'); const r2 = await get('gi', '/patrol/records?townshipCode=TX002')
    assert.strictEqual(r2.status, 200)
    assert.deepStrictEqual(r2.body.data.rows.map((x) => x.id).sort(), r1.body.data.rows.map((x) => x.id).sort())
    assert(r2.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empA)), '伪造乡镇参数不得带出他人数据')
  })
  await test('W12-03 admin 全量：不传乡镇 → 可见甲+乙全部记录', async () => {
    const r = await get('admin', '/patrol/records')
    assert.strictEqual(r.status, 200)
    const owners = new Set(r.body.data.rows.map((x) => Number(x.inspector_employee_id)))
    assert(owners.has(Number(empA)) && owners.has(Number(empB)))
  })
  await test('W12-04 admin 显式过滤 townshipCode=TX002 → 仅 TX002 记录（含乙，不含甲 TX001 数据）', async () => {
    const r = await get('admin', '/patrol/records?townshipCode=TX002')
    assert.strictEqual(r.status, 200)
    assert(r.body.data.rows.length >= 1)
    assert(r.body.data.rows.every((x) => x.township_code === 'TX002'), '必须全部为 TX002')
    assert(r.body.data.rows.some((x) => Number(x.inspector_employee_id) === Number(empB)), '应包含乙的记录')
    assert(!r.body.data.rows.some((x) => Number(x.inspector_employee_id) === Number(empA)), '不得混入甲（TX001）数据')
  })
  await test('W12-05 hse_manager 同为特权角色：乡镇过滤生效', async () => {
    const r = await get('hsem', '/patrol/records?townshipCode=TX001')
    assert.strictEqual(r.status, 200)
    assert(r.body.data.rows.every((x) => x.township_code === 'TX001'))
  })
  await test('W12-06 三违列表：grid_inspector 仅本人被记录的三违；伪造乡镇参数无效', async () => {
    const r1 = await get('gi', '/three-violations'); const r2 = await get('gi', '/three-violations?townshipCode=TX002')
    assert.strictEqual(r1.status, 200); assert.strictEqual(r2.status, 200)
    for (const r of [r1, r2]) {
      assert(r.body.data.rows.length >= 1)
      assert(r.body.data.rows.every((x) => Number(x.violator_employee_id) === Number(empA)), '仅本人三违')
    }
  })
  await test('W12-07 三违详情：本人记录 200，他人记录 403', async () => {
    const own = await get('gi', '/three-violations')
    const ownId = own.body.data.rows[0].id
    const other = await admin.query("SELECT id FROM r04_three_violation_records WHERE client_request_id='wp5s-tv-B'")
    const rOwn = await get('gi', '/three-violations/' + ownId)
    assert.strictEqual(rOwn.status, 200)
    const rOther = await get('gi', '/three-violations/' + other.rows[0].id)
    assert.strictEqual(rOther.status, 403)
    assert.strictEqual(rOther.body.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN')
    assertNoLeak(rOther.body)
  })
  await test('W12-08 入职台账：?employeeId=<他人> 被忽略，仅返回本人记录', async () => {
    const r = await get('gi', '/inductions?employeeId=' + empB)
    assert.strictEqual(r.status, 200)
    assert(r.body.data.rows.length >= 1)
    assert(r.body.data.rows.every((x) => Number(x.employee_id) === Number(empA)), '客户端 employeeId 不得作为查询依据')
  })

  // —— W-21 接口级 RBAC ——
  await test('W21-01 group_admin 持有 patrol:view（契约）→ 200 且强制 SELF；viewer 零权限 → 403', async () => {
    const r1 = await get('gadmin', '/patrol/records')
    assert.strictEqual(r1.status, 200)
    assert(r1.body.data.rows.every((x) => Number(x.inspector_employee_id) === Number(empA)), 'group_admin 非特权角色，强制 SELF')
    const r2 = await get('viewer', '/patrol/records')
    assert.strictEqual(r2.status, 403); assert.strictEqual(r2.body.errorCode, 'ROLE_NOT_PERMITTED'); assertNoLeak(r2.body)
  })
  await test('W21-02 group_admin 有 activity:view → 培训活动 200（矩阵精确放行）', async () => {
    const r = await get('gadmin', '/training/activities')
    assert.strictEqual(r.status, 200)
  })
  await test('W21-03 viewer 零权限 → 培训活动 403', async () => {
    const r = await get('viewer', '/training/activities')
    assert.strictEqual(r.status, 403); assertNoLeak(r.body)
  })
  await test('W21-04 grid_inspector → 隐患留痕 403（特权限定）', async () => {
    const r = await get('gi', '/hazard/transition-audit/990500')
    assert.strictEqual(r.status, 403); assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED')
  })
  await test('W21-05 admin → 隐患留痕 200（真实审计数据）', async () => {
    const r = await get('admin', '/hazard/transition-audit/990500')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body).slice(0, 160))
    assert(Array.isArray(r.body.data) ? r.body.data.length >= 1 : r.body.data.rows.length >= 1)
  })
  await test('W21-06 无效角色 safety_manager（矩阵外）→ 403 fail-closed', async () => {
    const r = await get('badrole', '/patrol/records')
    assert.strictEqual(r.status, 403); assertNoLeak(r.body)
  })
  await test('W21-07 Header 角色伪造（X-Role: admin）不提权：grid_inspector 仍 403', async () => {
    const r = await supertest(app).get('/api/mobile/v1/hazard/transition-audit/990500')
      .set('Authorization', 'Bearer ' + tokens.gi).set('X-Role', 'admin').set('Role', 'admin')
    assert.strictEqual(r.status, 403)
  })
  await test('W21-08 未绑定员工身份（employee_id NULL）→ 守卫层 fail-closed 401/403', async () => {
    const r = await get('noemp', '/patrol/records')
    assert([401, 403].includes(r.status)); assertNoLeak(r.body)
  })
  await test('W21-09 SELF 路由不过度阻断：grid_inspector summary/edu/status 200', async () => {
    const r1 = await get('gi', '/summary'); const r2 = await get('gi', '/edu/status')
    assert.strictEqual(r1.status, 200, JSON.stringify(r1.body).slice(0, 160))
    assert.strictEqual(r2.status, 200)
  })
  await test('W21-10 矩阵完整性：11 个已挂载路由全部登记，且无 safety_manager', async () => {
    const required = ['patrol/records', 'three-violations', 'three-violations/:id', 'training/activities',
      'hazard/transition-audit/:hazardId', 'hazard/list', 'hazard/:id', 'inductions', 'edu/status', 'summary', 'me']
    for (const k of required) {
      assert(ROUTE_RBAC_MATRIX[k], '矩阵缺少路由: ' + k)
      assert(Array.isArray(ROUTE_RBAC_MATRIX[k].roles) && ROUTE_RBAC_MATRIX[k].roles.length > 0, k + ' 角色集为空')
    }
    const all = JSON.stringify(ROUTE_RBAC_MATRIX)
    assert(!all.includes('safety_manager'), '矩阵不得出现无效角色 safety_manager')
  })
  await test('W21-11 未登录（无 Token）→ 守卫层 401（RBAC 之前即拒绝）', async () => {
    const r = await supertest(app).get('/api/mobile/v1/patrol/records')
    assert.strictEqual(r.status, 401); assertNoLeak(r.body)
  })

  // —— 清理（本轮 seed 全部移除，避免污染其他套件的乡镇计数断言；幂等可复跑）——
  await test('S-99 seed 清理守恒：业务 seed 行全部移除，不残留污染其他套件', async () => {
    await admin.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wp5s-%'")
    await admin.query("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp5s-%'")
    await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wp5s-%'")
    await admin.query("DELETE FROM r04_hazard_transition_audit WHERE hazard_id = 990500")
    const c1 = (await admin.query("SELECT count(*)::int AS c FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wp5s-%'")).rows[0].c
    assert.strictEqual(c1, 0)
  })

  await pool.end(); await admin.end()
  const pass = results.filter((x) => x[0] === 'PASS').length
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`)
  if (pass !== results.length) process.exit(1)
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
