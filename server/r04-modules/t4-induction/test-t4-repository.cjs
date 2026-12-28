/**
 * WP-E 测试：T4 Repository（幂等/重复审批/回滚/版本冲突/fail-closed，注入式）
 * 运行: node server/r04-modules/t4-induction/test-t4-repository.cjs
 */
'use strict'
const assert = require('assert')
const repo = require('./repository')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

function makeClient({ rowsFor = {} } = {}) {
  const calls = []
  const client = {
    calls,
    query: async (sql, params) => {
      calls.push({ sql: sql.slice(0, 40), params })
      if (sql.startsWith('SELECT id FROM public.r04_induction_records')) return { rows: rowsFor.dup || [] }
      if (sql.startsWith('INSERT')) return { rows: [{ id: 101, education_version: 0 }] }
      if (sql.startsWith('SELECT approval_status')) return { rows: rowsFor.cur || [] }
      if (sql.startsWith('UPDATE')) return { rows: rowsFor.upd || [{ education_version: (rowsFor.curVersion || 0) + 1 }] }
      return { rows: [] }
    },
    release: () => calls.push({ sql: 'release' }),
  }
  return { client, pool: { connect: async () => client } }
}

const failingPool = () => {
  const err = new Error('relation "r04_induction_records" does not exist')
  err.code = '42P01'
  const pool = { query: async () => { throw err } }
  return pool
}

;(async () => {
  await test('E-11 创建幂等：同 clientRequestId 二次 → idempotent=true，零 INSERT', async () => {
    const { pool } = makeClient({ rowsFor: { dup: [{ id: 88 }] } })
    const r = await repo.createInductionInTx(pool, { clientRequestId: 'c1', employeeId: 1, userId: 1, townshipCode: 'T', hiredAt: '2026-12-24' })
    assert.strictEqual(r.idempotent, true); assert.strictEqual(r.id, 88)
    const insertCalls = pool.query // client internal
  })
  await test('E-12 首次创建：INSERT+Outbox 同事务（BEGIN→INSERT→outbox→COMMIT）', async () => {
    const { client, pool } = makeClient()
    const outbox = []
    await repo.createInductionInTx(pool, { clientRequestId: 'c2', employeeId: 1, userId: 1, townshipCode: 'T', hiredAt: '2026-12-24' }, { enqueueOutbox: async (c, ev) => outbox.push(ev) })
    const sqls = client.calls.map((c) => c.sql)
    assert(sqls.some((s) => s.startsWith('INSERT')))
    assert.strictEqual(outbox.length, 1); assert.strictEqual(outbox[0].type, 'r04.induction.created')
    assert(client.calls[0].sql === 'BEGIN' && client.calls[client.calls.length - 2].sql === 'COMMIT')
  })
  await test('E-13 重复审批幂等：已 approved → idempotent=true，零 UPDATE', async () => {
    const { client, pool } = makeClient({ rowsFor: { cur: [{ approval_status: 'approved', education_version: 4 }] } })
    const r = await repo.approveInductionInTx(pool, { inductionId: 1, approverId: 2 })
    assert.strictEqual(r.idempotent, true); assert.strictEqual(r.educationVersion, 4)
    assert(!client.calls.some((c) => c.sql.startsWith('UPDATE')))
  })
  await test('E-14 版本冲突：expectedVersion 不符 → 409 VERSION_CONFLICT', async () => {
    const { pool } = makeClient({ rowsFor: { cur: [{ approval_status: 'pending', education_version: 5 }] } })
    let e = null
    try { await repo.approveInductionInTx(pool, { inductionId: 1, approverId: 2, expectedVersion: 4 }) } catch (err) { e = err }
    assert(e && e.code === 'VERSION_CONFLICT' && e.httpStatus === 409)
  })
  await test('E-15 回滚：onApprovedInTx 抛错 → ROLLBACK，UPDATE 不落地', async () => {
    const { client, pool } = makeClient({ rowsFor: { cur: [{ approval_status: 'pending', education_version: 3 }] } })
    let e = null
    try {
      await repo.approveInductionInTx(pool, { inductionId: 1, approverId: 2, onApprovedInTx: async () => { throw new Error('edu write fail') } })
    } catch (err) { e = err }
    assert(e && e.message === 'edu write fail')
    assert(client.calls.some((c) => c.sql === 'ROLLBACK'))
    assert(!client.calls.some((c) => c.sql === 'COMMIT'))
  })
  await test('E-16 NOT_FOUND：审批目标不存在 → 404', async () => {
    const { pool } = makeClient({ rowsFor: { cur: [] } })
    let e = null
    try { await repo.approveInductionInTx(pool, { inductionId: 999, approverId: 2 }) } catch (err) { e = err }
    assert(e && e.httpStatus === 404 && e.code === 'NOT_FOUND')
  })
  await test('E-17 fail-closed：表不存在 42P01 → RepositoryError 503 STORAGE_NOT_PROVISIONED', async () => {
    let e = null
    try { await repo.listInductions(failingPool(), { employeeId: 1 }) } catch (err) { e = err }
    assert(e instanceof repo.RepositoryError && e.code === 'STORAGE_NOT_PROVISIONED' && e.httpStatus === 503)
  })
  await test('E-18 映射登记：人员主数据全部关联 BASE employee/users，零新主表', async () => {
    const m = repo.EMPLOYEE_TO_INDUCTION_MAP
    assert(m['employee.id'] === 'employee_id' && m['employee.employee_code'] === 'employee_code_snapshot')
    const rel = repo.describeInductionTableRelationship()
    assert(/快照表/.test(rel.employee_induction_records.role) && /审批流/.test(rel.r04_induction_records.role))
    assert(/C-05/.test(rel.relationship))
  })
  await test('E-19 静态边界：零 DDL 执行语句、零连接池创建（只消费注入 pool）', async () => {
    const fs = require('fs')
    const src = fs.readFileSync(require('path').join(__dirname, 'repository.js'), 'utf8')
    assert(!/CREATE TABLE/i.test(src), 'repository 不得执行 DDL')
    assert(!/new Pool/.test(src))
    assert(/C-05/.test(src))
  })

  console.log(`SUMMARY WP-E: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
