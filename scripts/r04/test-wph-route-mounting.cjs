/**
 * HSE-R04-P03 WP-H：路由真实挂载集成测试（supertest + 隔离测试库 test_hse_r04_p03_01）
 * 覆盖：只读路由真实可达（200 + 真实数据）、无 token 401、写接口不挂载（404 不伪造）、缺表 fail-closed 503。
 * 认证：mobileAuthGuard 需真实 JWT+绑定链——本测试用 authMiddleware 前置替换为测试桩（注入 actor），
 *       仅隔离验证 R04 路由层自身契约；mobileAuthGuard 本身契约由 R03 既有测试覆盖。
 */
'use strict'
const assert = require('assert')
const path = require('path')
const { createRequire } = require('module')
// 从 server/ 解析依赖（worktree 根无 node_modules）
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'))
const express = serverRequire('express')
const supertest = serverRequire('supertest')

process.env.DB_HOST = '127.0.0.1'
process.env.DB_NAME = process.env.R04_TEST_DB || 'test_hse_r04_p03_01'

const { Pool } = serverRequire('pg')
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
  const admin = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB })
  assert.strictEqual((await admin.query('SELECT current_database() AS db')).rows[0].db, DB, '连接到了错误数据库！')

  // seed employee+user（绑定链走不到，因为 authMiddleware 被桩替换——直接注入 actor）
  await admin.query("DELETE FROM r04_hazard_transition_audit WHERE hazard_id=990100") // 先清审计 FK 引用
  await admin.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wph-%'")
  await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wph-%'")
  await admin.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_H_%'")
  const emp = await admin.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_H_0001','WP-H验证员工','测试部') RETURNING id")
  const employeeId = emp.rows[0].id
  await admin.query(
    `INSERT INTO training_activity_records (record_no, batch_no, activity_kind, state_code, submitter_employee_id, submitter_dept, town, month, client_request_id)
     VALUES ('WPHT001','WPHB01','weekly_meeting','uploaded',$1,'测试部','TX001','2026-12','wph-wm-1')`, [employeeId])

  const { pool } = require('../../server/config/db')
  const t1pg = require('../../server/r04-modules/t1-patrol/pgRepository')
  const t1api = require('../../server/r04-modules/t1-patrol/api')
  const t2pg = require('../../server/r04-modules/t2-hazard/pgRepository')
  const t3pg = require('../../server/r04-modules/t3-training/pgRepository')
  const t3api = require('../../server/r04-modules/t3-training/api')
  const t4repo = require('../../server/r04-modules/t4-induction/repository')
  const t5m = require('../../server/r04-modules/t5-home/pgMetrics')
  const t5dm = require('../../server/r04-modules/t5-home/dataMapping')
  const t5live = require('../../server/r04-modules/t5-home/liveAdapter')

  // 复刻 R04Read 路由（同源逻辑），authMiddleware 以桩替换：req.actor = 测试身份
  function buildApp({ withActor = true } = {}) {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      if (!withActor) return next() // 无身份 → R04Read 内部缺 actor 报错（fail-closed）
      // P05 演进：RBAC 矩阵（routeRbac）落地后，桩角色必须使用契约内有效角色（grid_inspector）；
      // 'inspector' 为无效角色会 403 ROLE_NOT_PERMITTED（证据：test-p05-wpa-wpb-security W21-06）
      req.actor = { userId: 1, employeeId, employeeCode: 'TEST_H_0001', employeeName: 'WP-H验证员工', role: 'grid_inspector', username: 'wph_user' }
      next()
    })
    const routes = express.Router()
    routes.use(require('../../server/routes/mobileV1R04Read'))
    app.use('/api/mobile/v1', routes)
    return app
  }

  await test('H-01 GET /patrol/records 真实挂载可达：200 + 分页结构（真实 036 表）', async () => {
    const r = await supertest(buildApp()).get('/api/mobile/v1/patrol/records?page=1&pageSize=5')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body))
    assert(r.body.ok && Array.isArray(r.body.data.rows) && typeof r.body.data.page === 'number')
  })

  await test('H-02 GET /training/activities 真实挂载：weekly_meeting 行真实返回且 kind 映射为 weekly_meeting', async () => {
    const r = await supertest(buildApp()).get('/api/mobile/v1/training/activities?kind=weekly_meeting')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body))
    const rows = r.body.data.rows
    assert(rows.length >= 1, 'weekly_meeting seed 应可查')
    assert(rows.every((x) => x.activity_kind === 'weekly_meeting'), '混入其他 kind')
  })

  await test('H-03 GET /hazard/transition-audit/:id P05 演进：非特权角色 403（矩阵 PRIVILEGED_ONLY；admin 200 正向由 test-p05-wpa-wpb-security W21-05 真实 JWT 覆盖）', async () => {
    const emp2 = await admin.query("INSERT INTO employee (employee_code, name) VALUES ('TEST_H_0002','审计人') RETURNING id")
    await t2pg.writeTransitionAuditInTx(admin, { hazardId: 990100, fromStatus: 'draft', toStatus: 'submitted', actorEmployeeId: emp2.rows[0].id })
    const r = await supertest(buildApp()).get('/api/mobile/v1/hazard/transition-audit/990100')
    assert.strictEqual(r.status, 403, JSON.stringify(r.body))
    assert.strictEqual(r.body.errorCode, 'ROLE_NOT_PERMITTED')
  })

  await test('H-04 GET /inductions 真实分页（WP-E repository）', async () => {
    await admin.query(`INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wph-ind-1',$1,'TX001',now())`, [employeeId])
    const r = await supertest(buildApp()).get('/api/mobile/v1/inductions?page=1&pageSize=10')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body))
    assert(r.body.data.rows && r.body.data.rows.length >= 1)
  })

  await test('H-05 GET /edu/status 真实快照状态（001 表）', async () => {
    const r = await supertest(buildApp()).get('/api/mobile/v1/edu/status')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body))
    assert(['NO_RECORD', 'completed', 'in_progress'].includes(r.body.data.status), '状态: ' + r.body.data.status)
  })

  await test('H-06 GET /summary 四态聚合：hazard 缺表 → null + unavailable（绝不显示 0）', async () => {
    const r = await supertest(buildApp()).get('/api/mobile/v1/summary')
    assert.strictEqual(r.status, 200, JSON.stringify(r.body))
    const dto = r.body.data
    assert.strictEqual(dto.todayStats.trainingCompleted, 1, 'weekly_meeting seed 计数')
    assert.strictEqual(dto.todayStats.hazardOpen, null, 'hazards 表缺失必须 null')
    assert.strictEqual(dto.moduleStatus.hazard, 'unavailable')
    assert.strictEqual(dto.todayStats.patrolCount, 0, '巡查真实 0')
    assert.strictEqual(dto.pendingTodos.hazardRectifyDue, null, '口径未定义如实 null')
  })

  await test('H-07 写接口不挂载：POST /patrol/records → 404（零伪造业务成功）', async () => {
    const r = await supertest(buildApp()).post('/api/mobile/v1/patrol/records').send({ x: 1 })
    assert.strictEqual(r.status, 404, '写接口不得挂载，实际 ' + r.status)
  })

  await test('H-08 缺 actor fail-closed（P05 演进：RBAC 层即拒绝 403，较原 500 更早 fail-closed）', async () => {
    const r = await supertest(buildApp({ withActor: false })).get('/api/mobile/v1/edu/status')
    assert([400, 403, 500].includes(r.status), '缺身份应 fail-closed，实际 ' + r.status)
    assert.strictEqual(r.body.ok, false)
  })

  await test('H-09 C-03/C-04 写门禁仍生效：模块层审核/批量门禁 403 未受挂载影响', async () => {
    const t3api = require('../../server/r04-modules/t3-training/api')
    let c1 = null; try { t3api.reviewActivityGate() } catch (e) { c1 = e }
    let c2 = null; try { t3api.batchSubmitGate() } catch (e) { c2 = e }
    assert(c1 && c1.httpStatus === 403 && c2 && c2.httpStatus === 403)
  })

  await test('H-10 数据清理守恒：H 线 seed 可重复运行（幂等清理）', async () => {
    await admin.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wph-%'")
    await admin.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wph-%'")
    const n = await admin.query("SELECT count(*)::int AS n FROM training_activity_records WHERE client_request_id LIKE 'wph-%'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await admin.end(); await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e.message); process.exit(2) })
