/**
 * HSE-R04-P03 WP-B：T1 巡查/三违真实接口贯通测试（隔离测试库 test_hse_r04_p03_01）
 * 覆盖：真实列表查询（分页/过滤/排序）、真实创建（幂等/事务/Outbox）、C-03/C-06/C-07 门禁、异常回滚
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const api = require('./api')
const pgRepo = require('./pgRepository')
const { enqueueOutbox } = require('../../services/syncOutboxService')
const { AGGREGATE_TYPES } = require('../../constants/r03Contracts')

const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB, max: 5 })
  const r = await pool.query('SELECT current_database() AS db')
  assert.strictEqual(r.rows[0].db, DB, '连接到了错误数据库！')

  // 幂等清理（仅 wpb- 前缀）
  await pool.query("DELETE FROM pg_sync_outbox WHERE aggregate_id IN (SELECT id FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wpb-%')")
  await pool.query("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wpb-%'")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_B_%'")
  const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_B_0001','WP-B验证员工','测试部') RETURNING id")
  const employeeId = emp.rows[0].id

  // 注入适配对象：api 契约是 repository.list(q)/repository.createInTx(input)，pgRepo 是函数式——包装对齐
  const repository = { list: (q) => pgRepo.listInspections(pool, q), createInTx: (input) => pgRepo.createInspectionInTx(pool, input) }

  await test('B-01 真实列表查询：seed 3 行后按乡镇过滤+分页+倒序', async () => {
    for (let i = 1; i <= 3; i++) {
      await pool.query(
        `INSERT INTO r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content)
         VALUES ($1,$2,$3,$4,$5)`, [`wpb-seed-${i}`, i <= 2 ? 'TX001' : 'TX002', employeeId, new Date(Date.now() - i * 60000), `巡查内容${i}`])
    }
    const q = api.buildInspectionListQuery({ townshipCode: 'TX001', page: 1, pageSize: 10 })
    const out = await pgRepo.listInspections(pool, q)
    assert.strictEqual(out.rows.length, 2)
    assert(new Date(out.rows[0].inspected_at) >= new Date(out.rows[1].inspected_at), '未按 inspected_at 倒序')
  })

  await test('B-02 分页第二页：pageSize=1 page=2 返回第二新记录', async () => {
    const q = api.buildInspectionListQuery({ townshipCode: 'TX001', page: 2, pageSize: 1 })
    const out = await pgRepo.listInspections(pool, q)
    assert.strictEqual(out.rows.length, 1); assert.strictEqual(out.page, 2)
  })

  await test('B-03 非法查询参数 → 400 INVALID_QUERY（不触库）', async () => {
    let caught = null
    try { api.buildInspectionListQuery({ from: 'not-a-date' }) } catch (e) { caught = e }
    assert(caught && caught.code === 'INVALID_QUERY' && caught.httpStatus === 400)
  })

  await test('B-04 真实创建：返回 id、Outbox 同事务落行', async () => {
    const out = await api.createInspectionGate(repository, {
      clientRequestId: 'wpb-create-1', townshipCode: 'TX001', inspectorEmployeeId: employeeId,
      inspectedAt: new Date(), content: 'WP-B 真实创建',
    }, { permissionChecker: () => true, knownSlots: null })
    assert.strictEqual(out.idempotent, false)
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_type='patrol' AND aggregate_id=$1", [out.id])
    assert.strictEqual(ob.rows[0].n, 1, 'Outbox 未同事务落行')
  })

  await test('B-05 幂等重放：相同 clientRequestId 返回 idempotent=true 且不重复写', async () => {
    const out = await api.createInspectionGate(repository, {
      clientRequestId: 'wpb-create-1', townshipCode: 'TX001', inspectorEmployeeId: employeeId,
      inspectedAt: new Date(), content: 'WP-B 真实创建',
    }, { permissionChecker: () => true })
    assert.strictEqual(out.idempotent, true)
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_grid_inspection_records WHERE client_request_id='wpb-create-1'")
    assert.strictEqual(n.rows[0].n, 1)
  })

  await test('B-06 C-06 门禁：带附件且无槽位白名单 → 403 C06_RULE_PENDING（未触库）', async () => {
    let caught = null
    try {
      await api.createInspectionGate(repository, {
        clientRequestId: 'wpb-c06', townshipCode: 'TX001', inspectorEmployeeId: employeeId,
        inspectedAt: new Date(), content: 'x', attachmentSlots: ['photo1'],
      }, { permissionChecker: () => true })
    } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 403 && /C-06|C06/.test(caught.code || caught.message))
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_grid_inspection_records WHERE client_request_id='wpb-c06'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  await test('B-07 三违审核 C-03 门禁：无条件 403（不得默认放行）', async () => {
    let caught = null
    try { api.reviewThreeViolation() } catch (e) { caught = e }
    assert(caught && caught.httpStatus === 403 && /C-03|C03/.test(caught.code || caught.message))
  })

  await test('B-08 异常回滚：repository 写入抛错 → 业务行与 Outbox 均不存在', async () => {
    let caught = null
    try {
      // 外键违规触发回滚（inspector 不存在）
      await pgRepo.createInspectionInTx(pool, {
        clientRequestId: 'wpb-rollback', townshipCode: 'TX001', inspectorEmployeeId: 99999999,
        inspectedAt: new Date(), content: 'x',
      })
    } catch (e) { caught = e }
    assert(caught, '期望 FK 抛错')
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_grid_inspection_records WHERE client_request_id='wpb-rollback'")
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_type='patrol' AND aggregate_id IN (SELECT id FROM r04_grid_inspection_records WHERE client_request_id='wpb-rollback')")
    assert.strictEqual(n.rows[0].n, 0); assert.strictEqual(ob.rows[0].n, 0)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
