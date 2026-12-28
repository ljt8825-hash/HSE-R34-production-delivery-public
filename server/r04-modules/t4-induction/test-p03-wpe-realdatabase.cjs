/**
 * HSE-R04-P03 WP-E：T4 入职/三级教育真实接口贯通测试（隔离测试库 test_hse_r04_p03_01）
 * 复用 P02 repository.js（真实 SQL 指向 035 表，WP-A 已验证其审批/版本冲突路径）。
 * 本轮补充：人员主数据映射、创建幂等、真实分页列表、C-05 门禁、回滚一致性。
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const repo = require('./repository')

const DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖（默认 P03 库不变）
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: DB, max: 5 })
  assert.strictEqual((await pool.query('SELECT current_database() AS db')).rows[0].db, DB, '连接到了错误数据库！')

  // 幂等清理
  await pool.query("DELETE FROM pg_sync_outbox WHERE aggregate_id IN (SELECT id FROM r04_induction_records WHERE client_request_id LIKE 'wpe-%')")
  await pool.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wpe-%'")
  await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_E_%'")
  await pool.query("DELETE FROM users WHERE username LIKE 'wpe_%'")
  const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_E_0001','WP-E验证员工','测试部') RETURNING id")
  const usr = await pool.query("INSERT INTO users (username, password_hash, role) VALUES ('wpe_user','x','admin') RETURNING id")
  const employeeId = emp.rows[0].id, userId = usr.rows[0].id

  await test('E-01 人员主数据映射：入职记录关联既有 employee 行（FK 真实生效）', async () => {
    const out = await repo.createInductionInTx(pool, {
      clientRequestId: 'wpe-map-1', employeeId, userId, townshipCode: 'TX001', hiredAt: new Date(),
    })
    assert.strictEqual(out.ok, true)
    const joined = await pool.query(
      `SELECT r.id, e.name, e.department FROM r04_induction_records r JOIN employee e ON e.id = r.employee_id WHERE r.client_request_id='wpe-map-1'`)
    assert.strictEqual(joined.rows.length, 1)
    assert.strictEqual(joined.rows[0].name, 'WP-E验证员工')
  })

  await test('E-02 创建幂等：相同 clientRequestId 二次提交 → idempotent=true 零重复', async () => {
    const out = await repo.createInductionInTx(pool, {
      clientRequestId: 'wpe-map-1', employeeId, userId, townshipCode: 'TX001', hiredAt: new Date(),
    })
    assert.strictEqual(out.idempotent, true)
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_induction_records WHERE client_request_id='wpe-map-1'")
    assert.strictEqual(n.rows[0].n, 1)
  })

  await test('E-03 真实分页列表：seed 3 条后 listInductions 分页/倒序/字段齐全', async () => {
    for (let i = 1; i <= 3; i++) {
      await pool.query(
        `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ($1,$2,'TX001',now())`,
        [`wpe-list-${i}`, employeeId])
    }
    const page1 = await repo.listInductions(pool, { employeeId, page: 1, pageSize: 2 })
    const page2 = await repo.listInductions(pool, { employeeId, page: 2, pageSize: 2 })
    const rows1 = page1.rows || page1
    assert.strictEqual(rows1.length, 2)
    const rows2 = page2.rows || page2
    assert(rows2.length >= 1, '第二页应有剩余数据')
    // 分页不重叠（repository 契约：ORDER BY created_at DESC，SELECT 不含 created_at 列——用 id 唯一性验证）
    const ids1 = new Set(rows1.map((r) => String(r.id)))
    for (const r of rows2) assert(!ids1.has(String(r.id)), '分页重叠')
    for (const r of [...rows1, ...rows2]) assert('approval_status' in r && 'education_version' in r, '字段缺失')
  })

  await test('E-04 三级教育留痕链：入职→审批通过→education_version 递增（真实审批闭环）', async () => {
    const made = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpe-edu-1',$1,'TX001',now()) RETURNING id`, [employeeId])
    const r1 = await repo.approveInductionInTx(pool, { inductionId: made.rows[0].id, approverId: userId, expectedVersion: 0 })
    assert.strictEqual(r1.ok, true)
    const r2 = await repo.approveInductionInTx(pool, { inductionId: made.rows[0].id, approverId: userId })
    assert.strictEqual(r2.idempotent, true, '重复审批必须幂等')
    const after = await pool.query('SELECT education_version FROM r04_induction_records WHERE id=$1', [made.rows[0].id])
    assert.strictEqual(after.rows[0].education_version, 1, '版本必须只 +1（幂等重放不得递增）')
  })

  await test('E-05 回滚一致性：onApprovedInTx 抛错 → 审批与教育留痕全部回滚', async () => {
    const made = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpe-rollback-1',$1,'TX001',now()) RETURNING id`, [employeeId])
    let caught = null
    try {
      await repo.approveInductionInTx(pool, {
        inductionId: made.rows[0].id, approverId: userId, expectedVersion: 0,
        onApprovedInTx: async () => { throw new Error('downstream-fail') },
      })
    } catch (e) { caught = e }
    assert(caught, '期望下游抛错传播')
    const after = await pool.query('SELECT approval_status, education_version FROM r04_induction_records WHERE id=$1', [made.rows[0].id])
    assert.strictEqual(after.rows[0].approval_status, 'pending', '审批未回滚')
    assert.strictEqual(after.rows[0].education_version, 0, '版本未回滚')
  })

  await test('E-06 缺表受控失败：listInductions 指向不存在表 → 503 STORAGE_NOT_PROVISIONED（直测 queryOne 路径）', async () => {
    const { queryOne } = require('../repository/pgRepositoryBase')
    let caught = null
    try { await queryOne(pool, 'SELECT * FROM r04_induction_records_missing LIMIT 1') } catch (e) { caught = e }
    assert(caught && caught.code === 'STORAGE_NOT_PROVISIONED' && caught.httpStatus === 503)
  })

  await test('E-07 C-05 门禁：035 表 C-05 BLOCKED 字段不得出现在 repository SQL（静态断言）', async () => {
    const src = require('fs').readFileSync(require.resolve('./repository.js'), 'utf8')
    assert(!/duplicate_policy|education_levels/i.test(src), 'C-05 未批准字段不得进 SQL')
    // 审批规则不得自行定义：审批状态取值由 DB CHECK 承担（pending/approved/rejected）
    const ddl = require('fs').readFileSync(require.resolve('../repository/sql-drafts/035_r04_induction_records_DRAFT.sql'), 'utf8')
    assert(/CHECK \(approval_status IN \('pending','approved','rejected'\)\)/.test(ddl), '审批状态枚举应由 DB CHECK 固定')
  })

  await test('E-08 与 employee_induction_records 职责分离：r04 表写入不触碰 001 快照表', async () => {
    const n = await pool.query("SELECT count(*)::int AS n FROM employee_induction_records WHERE employee_id=$1", [employeeId])
    const before = n.rows[0].n
    const made = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpe-isolation-1',$1,'TX001',now()) RETURNING id`, [employeeId])
    await repo.approveInductionInTx(pool, { inductionId: made.rows[0].id, approverId: userId, expectedVersion: 0 })
    const after = await pool.query("SELECT count(*)::int AS n FROM employee_induction_records WHERE employee_id=$1", [employeeId])
    assert.strictEqual(after.rows[0].n, before, 'r04 审批不得写 001 三级教育快照表（职责分离）')
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  await pool.end()
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
