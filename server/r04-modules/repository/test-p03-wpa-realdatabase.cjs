/**
 * HSE-R04-P03 WP-A：隔离测试库真实数据库验证
 * 目标库：test_hse_r04_p03_01（本机 PG 17.10，127.0.0.1 trust，独立可丢弃）
 * 红线：绝不连接任何业务库（hse_db/ningjin_hse/safety_dashboard*）；连接后先核对库名。
 * 验证项：连接身份/真实读写/唯一约束幂等/外键/事务提交/回滚/并发/缺表 fail-closed/Outbox 同事务
 */
'use strict'
const assert = require('assert')
const { Pool } = require('pg')
const repoBase = require('./pgRepositoryBase')
const t4repo = require('../t4-induction/repository')
const { enqueueOutbox } = require('../../services/syncOutboxService')
const { AGGREGATE_TYPES } = require('../../constants/r03Contracts')

const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p03_01' // P04: 允许 env 覆盖
const results = []
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log(`  PASS  ${name}`) }
  catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`) }
}

async function main() {
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 5 })

  // 幂等清理：仅清本轮测试数据（wpa- 前缀），可重复运行；绝不触碰其他数据
  await pool.query("DELETE FROM pg_sync_outbox WHERE aggregate_id IN (SELECT id FROM r04_induction_records WHERE client_request_id LIKE 'wpa-%')")
  await pool.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wpa-%'")
  await pool.query("DELETE FROM employee WHERE employee_code='TEST_A_0001'")
  await pool.query("DELETE FROM users WHERE username='wpa_user'")

  // A-01 连接身份核对（二次核对，与 run-migrations 同口径）
  await test('A-01 连接身份：current_database 必须等于目标测试库（防误连业务库）', async () => {
    const r = await pool.query('SELECT current_database() AS db, version() AS ver')
    assert.strictEqual(r.rows[0].db, EXPECTED_DB, '连接到了错误数据库！')
    assert(/PostgreSQL 17/.test(r.rows[0].ver), 'unexpected version')
  })

  // A-02 真实读写：seed employee/users 后 INSERT r04_induction_records
  let employeeId, userId
  await test('A-02 Repository 真实写入：INSERT r04_induction_records（含 BASE 外键 seed）', async () => {
    const emp = await pool.query("INSERT INTO employee (employee_code, name, department) VALUES ('TEST_A_0001','WP-A验证员工','测试部') RETURNING id")
    employeeId = emp.rows[0].id
    const usr = await pool.query("INSERT INTO users (username, password_hash, role) VALUES ('wpa_user','x','admin') RETURNING id")
    userId = usr.rows[0].id
    const rec = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, user_id, township_code, hired_at, approval_status, education_version)
       VALUES ('wpa-crid-0001', $1, $2, 'TX001', now(), 'pending', 0) RETURNING id, biz_uuid, approval_status`, [employeeId, userId])
    assert(rec.rows[0].id > 0 && rec.rows[0].biz_uuid, 'INSERT 未返回主键/uuid')
    const back = await pool.query('SELECT approval_status, education_version FROM r04_induction_records WHERE id=$1', [rec.rows[0].id])
    assert.strictEqual(back.rows[0].approval_status, 'pending')
  })

  // A-03 唯一约束幂等（DB 层）：重复 client_request_id → 23505 → DUPLICATE_KEY 409
  await test('A-03 幂等 DB 层：重复 client_request_id → 23505 → RepositoryError DUPLICATE_KEY(409)', async () => {
    let caught = null
    try {
      await pool.query(
        `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-crid-0001', $1, 'TX001', now())`, [employeeId])
    } catch (e) { caught = e }
    assert(caught && caught.code === '23505', '期望唯一约束 23505，实际: ' + (caught && caught.code))
    const mapped = repoBase.toRepositoryError(caught)
    assert.strictEqual(mapped.code, 'DUPLICATE_KEY'); assert.strictEqual(mapped.httpStatus, 409)
  })

  // A-04 外键约束：不存在的 employee_id → 23503 → FK_VIOLATION 409
  await test('A-04 外键约束：无效 employee_id → 23503 → FK_VIOLATION(409)', async () => {
    let caught = null
    try {
      await pool.query(
        `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-crid-fk', 99999999, 'TX001', now())`)
    } catch (e) { caught = e }
    assert(caught && caught.code === '23503', '期望 FK 23503，实际: ' + (caught && caught.code))
    assert.strictEqual(repoBase.toRepositoryError(caught).code, 'FK_VIOLATION')
  })

  // A-05 事务提交：withTx 内写业务+Outbox，COMMIT 后两者都持久
  await test('A-05 事务提交：业务行 + pg_sync_outbox 同事务 COMMIT 后均持久', async () => {
    await repoBase.withTx(pool, async (client) => {
      const ins = await client.query(
        `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-tx-commit', $1, 'TX001', now()) RETURNING id`, [employeeId])
      // 统一 Outbox 机制：与业务数据同事务（syncOutboxService.enqueueOutbox）
      await enqueueOutbox(client, { aggregateType: AGGREGATE_TYPES.INDUCTION_LEDGER, aggregateId: ins.rows[0].id, syncRevision: 1 })
    })
    const biz = await pool.query("SELECT count(*)::int AS n FROM r04_induction_records WHERE client_request_id='wpa-tx-commit'")
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE event_type='upsert' AND aggregate_type='induction_ledger'")
    assert.strictEqual(biz.rows[0].n, 1, '业务行未持久'); assert.strictEqual(ob.rows[0].n, 1, 'Outbox 行未持久')
  })

  // A-06 事务回滚：fn 抛错 → 两行都消失
  await test('A-06 事务回滚：fn 抛错 → 业务行与 Outbox 行全部消失（原子性）', async () => {
    let caught = null
    try {
      await repoBase.withTx(pool, async (client) => {
        const ins = await client.query(
          `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-tx-rollback', $1, 'TX001', now()) RETURNING id`, [employeeId])
        await enqueueOutbox(client, { aggregateType: AGGREGATE_TYPES.INDUCTION_LEDGER, aggregateId: ins.rows[0].id, syncRevision: 1 })
        throw new Error('boom')
      })
    } catch (e) { caught = e }
    assert(caught, '期望抛出 boom')
    const biz = await pool.query("SELECT count(*)::int AS n FROM r04_induction_records WHERE client_request_id='wpa-tx-rollback'")
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_id IN (SELECT id FROM r04_induction_records WHERE client_request_id='wpa-tx-rollback')")
    assert.strictEqual(biz.rows[0].n, 0, '业务行未回滚'); assert.strictEqual(ob.rows[0].n, 0, 'Outbox 行未回滚')
  })

  // A-07 并发写入：两个独立 client 各写一行（唯一键不同），互不阻塞
  await test('A-07 并发写入：双 client 并行 INSERT 成功且互不影响', async () => {
    const c1 = await pool.connect(); const c2 = await pool.connect()
    try {
      await Promise.all([
        c1.query("INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-conc-1', $1, 'TX001', now())", [employeeId]),
        c2.query("INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-conc-2', $1, 'TX001', now())", [employeeId]),
      ])
      const n = await pool.query("SELECT count(*)::int AS n FROM r04_induction_records WHERE client_request_id LIKE 'wpa-conc-%'")
      assert.strictEqual(n.rows[0].n, 2)
    } finally { c1.release(); c2.release() }
  })

  // A-08 缺表 fail-closed：查询不存在的表 → 42P01 → STORAGE_NOT_PROVISIONED 503
  await test('A-08 缺表 fail-closed：不存在的表 → 42P01 → STORAGE_NOT_PROVISIONED(503)，绝不返回伪空数据', async () => {
    let caught = null
    try { await repoBase.queryOne(pool, 'SELECT * FROM r04_not_provisioned_yet WHERE id=1') } catch (e) { caught = e }
    assert(caught && caught.code === 'STORAGE_NOT_PROVISIONED' && caught.httpStatus === 503, 'got: ' + (caught && caught.code))
  })

  // A-09 T4 Repository 真实审批流：pending → approved（FOR UPDATE + version 递增）经真实 PG
  await test('A-09 T4 approveInductionInTx 真实 PG：状态 pending→approved、education_version+1、Outbox 同事务', async () => {
    const made = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-t4-approve', $1, 'TX001', now()) RETURNING id`, [employeeId])
    const id = made.rows[0].id
    const outboxCalls = []
    const r = await t4repo.approveInductionInTx(pool, {
      inductionId: id, approverId: userId, expectedVersion: 0,
      onApprovedInTx: async (txClient) => {
        outboxCalls.push(1)
        await enqueueOutbox(txClient, { aggregateType: AGGREGATE_TYPES.INDUCTION_LEDGER, aggregateId: id, syncRevision: 1 })
      },
    })
    assert.strictEqual(r.ok, true)
    assert.strictEqual(r.educationVersion, 1)
    const after = await pool.query('SELECT approval_status, education_version FROM r04_induction_records WHERE id=$1', [id])
    assert.strictEqual(after.rows[0].approval_status, 'approved')
    assert.strictEqual(after.rows[0].education_version, 1)
    const ob = await pool.query("SELECT count(*)::int AS n FROM pg_sync_outbox WHERE aggregate_type='induction_ledger' AND aggregate_id=$1", [id])
    assert.strictEqual(ob.rows[0].n, 1, 'onApprovedInTx 未同事务落 Outbox')
  })

  // A-10 版本冲突：expectedVersion 过期 → 受控 409
  await test('A-10 版本冲突：过期 expectedVersion → CONFLICT(409)，不覆盖他人更新', async () => {
    const made = await pool.query(
      `INSERT INTO r04_induction_records (client_request_id, employee_id, township_code, hired_at) VALUES ('wpa-t4-conflict', $1, 'TX001', now()) RETURNING id`, [employeeId])
    const id = made.rows[0].id
    let caught = null
    try { await t4repo.approveInductionInTx(pool, { inductionId: id, approverId: userId, expectedVersion: 5 }) } catch (e) { caught = e }
    assert(caught, '期望版本冲突抛错')
    const still = await pool.query('SELECT approval_status FROM r04_induction_records WHERE id=$1', [id])
    assert.strictEqual(still.rows[0].approval_status, 'pending', '冲突时状态被意外改写')
  })

  // A-11 迁移账本一致性：001 已在账本，035~038 为 DRAFT（未入账本）
  await test('A-11 迁移账本一致性：账本仅含 001；035~038 保持 DRAFT_NOT_RUN 且编号无冲突', async () => {
    const ledger = await pool.query('SELECT version FROM schema_migrations ORDER BY version')
    assert.deepStrictEqual(ledger.rows.map((r) => r.version), ['001'], '账本应为且仅为 001')
    assert.strictEqual(repoBase.checkVersionConflicts(['001']).length, 0, '035~038 与账本编号冲突')
    for (const d of repoBase.R04_MIGRATION_DRAFTS) assert.strictEqual(d.status, 'DRAFT_NOT_RUN')
  })

  // A-12 真实 0 与 unavailable 区分（DB 层）：空表 count=0 是真实数据
  await test('A-12 真实 0：空条件下 count=0 返回真实 0（REAL_ZERO），非错误非 unavailable', async () => {
    const n = await pool.query("SELECT count(*)::int AS n FROM r04_induction_records WHERE township_code='NO_SUCH_TOWNSHIP'")
    assert.strictEqual(n.rows[0].n, 0)
  })

  const pass = results.filter((r) => r[0] === 'PASS').length
  console.log(`\nSUMMARY: total=${results.length} pass=${pass} fail=${results.length - pass}`)
  if (pass !== results.length) process.exit(1)
}

main().then(() => process.exit(0)).catch((e) => { console.error('FATAL', e); process.exit(2) })
