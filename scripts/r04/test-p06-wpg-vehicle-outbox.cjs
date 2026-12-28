/**
 * HSE-R04-P06 WP-G：三违、车辆主数据与 Outbox 链路隔离核查 —— 真实 PostgreSQL + HTTP 测试
 * 目标库：test_hse_r04_p06_wpg（或 R04_TEST_DB 指定但必须以 test_hse_r04_p06_ 开头的隔离库）
 * 红线：
 *   - 仅连接 127.0.0.1:5432 隔离测试库（禁止 5876/生产库）；不修改任何表结构/约束/公共常量/业务代码。
 *   - 测试数据统一前缀 TEST_P06G_ / test_p06g_，结束后彻底清理并断言残留=0（绝不清空整表）。
 *   - 不创建任何冒充车辆主表的表；不产生任何考核扣分/算分结果；不触碰飞书/WPS。
 *   - Outbox 机制验证借用既有合法类型 'patrol' 作纯技术载体（事务内 ROLLBACK 或按 marker 精确清理），
 *     不将 three_violation 伪装成 patrol 上线。
 */
'use strict'
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { createRequire } = require('module')

const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpg'
const LOG_FILE = process.env.R04_WPG_LOG_FILE || path.join(require('os').tmpdir(), 'wpg-tests.log')
const REPO_ROOT = path.resolve(__dirname, '..', '..')

if (!EXPECTED_DB.startsWith('test_hse_r04_p06_')) {
  console.error(`FATAL: 拒绝连接非隔离库 DB_NAME=${EXPECTED_DB}（必须以 test_hse_r04_p06_ 开头）`)
  process.exit(1)
}

process.env.NODE_ENV = 'test'
process.env.DB_HOST = '127.0.0.1'
process.env.DB_PORT = '5432'
process.env.DB_USER = 'postgres'
process.env.DB_NAME = EXPECTED_DB
process.env.DB_DATABASE = EXPECTED_DB
// env 启动校验要求 DB_PASSWORD 非空；本机 PostgreSQL 为 trust 认证会忽略该值（不会触达生产库，G-01 硬断言库名）
process.env.DB_PASSWORD = 'TEST_ONLY_p06-wpg-test-empty-password'
process.env.JWT_SECRET = 'TEST_ONLY_p06-wpg-security-test-secret-e2e-only-not-production'
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_p06-wpg-security-test-refresh-secret-e2e-only-not-production'

const serverRequire = createRequire(path.join(REPO_ROOT, 'server', 'package.json'))
const express = serverRequire('express')
const supertest = serverRequire('supertest')
const bcryptjs = serverRequire('bcryptjs')
const { Pool } = serverRequire('pg')

const { authMiddleware } = require('../../server/middleware/auth')
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth')
const loginRouter = require('../../server/routes/auth')
const r04Read = require('../../server/routes/mobileV1R04Read')
const { pool: serverPool } = require('../../server/config/db')
const { AGGREGATE_TYPES, AGGREGATE_TABLE_MAP, ContractError } = require('../../server/constants/r03Contracts')
const tvRepo = require('../../server/r04-modules/t1-patrol/pgThreeViolations')
const t1api = require('../../server/r04-modules/t1-patrol/api')
const { withTx, classifyPgError } = require('../../server/r04-modules/repository/pgRepositoryBase')
const { enqueueOutbox, replayOutbox, getOutboxStats } = require('../../server/services/syncOutboxService')

const APPID = 'wx95fb0d2562b4e5a3'
const ADMIN_USERNAME = 'test_p06g_admin'
const ADMIN_OPENID = 'test_p06g_openid'
const ADMIN_PWD = 'Wp6GRealPass!2026'
const TX_CODE = 'TEST_P06G_TX'
const TV_CRID_MAIN = 'TEST_P06G_TV_001'

const results = []
const logLines = []
function log(msg) {
  const line = String(msg)
  logLines.push(line)
  console.log(line)
}
async function test(name, fn) {
  try {
    await fn()
    results.push(['PASS', name])
    log(`  PASS  ${name}`)
  } catch (e) {
    results.push(['FAIL', name + ' :: ' + e.message])
    log(`  FAIL  ${name}\n        ${e.stack || e.message}`)
  }
}
async function expectPgError(fn, code, label) {
  let caught = null
  try { await fn() } catch (e) { caught = e }
  assert(caught && caught.code === code, `${label}：预期 SQLSTATE ${code}，实际 ${caught ? (caught.code + ' ' + caught.message) : '未抛错'}`)
  return caught
}

const EXPECTED_18_TABLES = [
  'biz_attachments', 'employee', 'employee_induction_records', 'external_record_map', 'file_records',
  'hse_material_price', 'login_attempts', 'pg_sync_outbox', 'r04_grid_inspection_records',
  'r04_hazard_transition_audit', 'r04_induction_records', 'r04_three_violation_records', 'schema_migrations',
  'sys_operation_log', 'token_blacklist', 'training_activity_records', 'users', 'wechat_user_bindings',
].sort()

const EXPECTED_TV_SELECT_KEYS = [
  'id', 'client_request_id', 'township_code', 'occurred_at', 'driver_id', 'vehicle_id',
  'violator_employee_id', 'review_status', 'created_at',
  'driver_name', 'driver_employee_code', 'violator_name', 'violator_employee_code',
].sort()

async function main() {
  const startedAt = Date.now()
  log(`WP-G 隔离验证开始: ${new Date(startedAt).toISOString()} target_db=${EXPECTED_DB} host=127.0.0.1:5432`)
  const pool = new Pool({ host: '127.0.0.1', port: 5432, user: 'postgres', database: EXPECTED_DB, max: 8 })
  const app = express()
  app.use(express.json())
  app.use('/auth', loginRouter)
  app.use('/api/mobile/v1', authMiddleware, mobileAuthGuard, r04Read)

  const state = {
    empDrv: null,
    empVio: null,
    recMainId: null,
    adminUserId: null,
    adminToken: null,
    initialEmployeeCount: null,
    cleaned: false,
  }

  async function cleanupFixtures() {
    await pool.query("DELETE FROM sys_operation_log WHERE username LIKE 'test_p06g_%' OR (action = 'outbox_replay' AND detail::text LIKE '%TEST_P06G%')")
    await pool.query("DELETE FROM pg_sync_outbox WHERE payload->>'marker' = 'TEST_P06G'")
    await pool.query("DELETE FROM external_record_map WHERE feishu_app_token LIKE 'TEST_P06G%'")
    await pool.query("DELETE FROM token_blacklist WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'test_p06g_%')")
    await pool.query("DELETE FROM login_attempts WHERE username LIKE 'test_p06g_%'")
    await pool.query("DELETE FROM wechat_user_bindings WHERE openid LIKE 'test_p06g%' OR user_id IN (SELECT id FROM users WHERE username LIKE 'test_p06g_%')")
    await pool.query("DELETE FROM users WHERE username LIKE 'test_p06g_%'")
    await pool.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'TEST_P06G_%'")
    await pool.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_P06G_%'")
    state.cleaned = true
  }

  try {
    // G-01 最先验证双池连接身份，失败立即中止，绝不 seed。
    await test('G-01 隔离库双池身份核验（自建池 + 路由 serverPool）与 18 表边界', async () => {
      const r1 = await pool.query('SELECT current_database() AS db, inet_server_port() AS port')
      assert.strictEqual(r1.rows[0].db, EXPECTED_DB)
      assert(r1.rows[0].db.startsWith('test_hse_r04_p06_'))
      const r2 = await serverPool.query('SELECT current_database() AS db')
      assert.strictEqual(r2.rows[0].db, EXPECTED_DB, 'HTTP 路由所用 server/config/db pool 必须同样指向隔离库')
      assert(r2.rows[0].db.startsWith('test_hse_r04_p06_'))
      const t = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
      assert.deepStrictEqual(t.rows.map((x) => x.tablename), EXPECTED_18_TABLES, '隔离库 public 表集合应为 001 迁移的 18 张表')
      log('        双池 current_database()=' + EXPECTED_DB + '；public 表数=' + t.rows.length)
    })
    if (results[0][0] !== 'PASS') throw new Error('G-01 隔离库身份断言失败，立即终止后续写测试')

    state.initialEmployeeCount = Number((await pool.query('SELECT count(*)::int AS c FROM employee')).rows[0].c)
    await cleanupFixtures()
    state.cleaned = false

    state.empDrv = String((await pool.query(
      "INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06G_DRV','P06G测试驾驶员','TEST_P06G_DEPT') RETURNING id"
    )).rows[0].id)
    state.empVio = String((await pool.query(
      "INSERT INTO employee (employee_code, name, department) VALUES ('TEST_P06G_VIO','P06G测试违章人','TEST_P06G_DEPT') RETURNING id"
    )).rows[0].id)

    const createdMain = await tvRepo.createThreeViolationInTx(pool, {
      clientRequestId: TV_CRID_MAIN,
      townshipCode: TX_CODE,
      occurredAt: '2026-12-01T08:00:00+08:00',
      driverId: Number(state.empDrv),
      vehicleId: 888001,
      violatorEmployeeId: Number(state.empVio),
      reviewStatus: 'pending',
    })
    assert(createdMain.ok && !createdMain.idempotent)
    state.recMainId = String(createdMain.id)

    await test('G-02 车辆主表在隔离库不存在(42P01) + legacy 考核/三违表亦不在隔离库 + vehicle_id 无 FK', async () => {
      for (const t of ['vehicles', 'vehicle', 'driver_three_violation', 'violation_records', 'driver_monthly', 'hse_assessment_cycle', 'hse_assessment_deduction']) {
        await expectPgError(() => pool.query(`SELECT 1 FROM public.${t} LIMIT 1`), '42P01', `表 ${t} 不应存在于隔离库`)
      }
      const fks = await pool.query(
        `SELECT conname, pg_get_constraintdef(oid) AS def
           FROM pg_constraint
          WHERE conrelid = 'public.r04_three_violation_records'::regclass AND contype = 'f'
          ORDER BY conname`
      )
      assert.strictEqual(fks.rows.length, 2, '仅 driver_id 与 violator_employee_id 两条外键')
      assert(fks.rows.every((r) => r.def.includes('REFERENCES employee(id)')))
      assert(fks.rows.some((r) => r.def.startsWith('FOREIGN KEY (driver_id)')))
      assert(fks.rows.some((r) => r.def.startsWith('FOREIGN KEY (violator_employee_id)')))
      const vehicleFk = fks.rows.filter((r) => r.def.includes('vehicle_id'))
      assert.strictEqual(vehicleFk.length, 0, 'vehicle_id 不得有外键（038 草案明确待车辆主表核对）')
      log('        外键实测：' + fks.rows.map((r) => `${r.conname} => ${r.def}`).join(' | ') + '；vehicle_id 外键数=0')
    })

    await test('G-03 全仓 DDL/代码车辆候选静态核查（vehicles 全量唯一 vs 收敛部分唯一冲突、内嵌车牌文本）', async () => {
      const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')
      const unified = read('sql/unified_schema.sql')
      assert(/CREATE TABLE IF NOT EXISTS vehicles|CREATE TABLE vehicles/.test(unified), 'unified_schema.sql 应含 vehicles DDL')
      assert(/uk_vehicle_plate/.test(unified), 'unified_schema.sql 应含全量唯一索引 uk_vehicle_plate')
      assert(/vehicle_type/.test(unified) && /insurance_start/.test(unified), 'vehicles DDL 以车辆类型与保险字段为主')

      const conv = read('server/sql/vehicle_master_convergence.sql')
      assert(conv.includes('未执行'), 'vehicle_master_convergence.sql 必须声明未执行')
      assert(conv.includes('idx_vehicles_plate_active') && /WHERE\s+is_deleted\s*=\s*false/i.test(conv), '收敛脚本拟建部分唯一索引 idx_vehicles_plate_active（与全量 uk_vehicle_plate 口径冲突）')

      const ins = read('server/services/insuranceShared.js')
      assert(ins.includes('commercial_start') && ins.includes('policy_holder'), 'insuranceShared 扩展列为保险字段')

      const mig = read('server/scripts/_migrate_driver_modules_to_db.js')
      assert(mig.includes('driver_three_violation') && mig.includes('plate_no') && mig.includes('driver_assessment'), 'legacy 脚本含 driver_three_violation(plate_no) 与 driver_assessment(vehicle_no)')

      const initDrv = read('server/init-driver-tables.js')
      assert(initDrv.includes('vehicle_inspection_records') && initDrv.includes('vehicle_no'), 'vehicle_inspection_records 使用 vehicle_no 文本')

      const imp = read('server/services/importShared.js')
      assert(imp.includes("'driver_three_violation'") && imp.includes('plate_no'), 'importShared 三违导入写入 plate_no/name 文本')

      const vehCtrl = read('server/controllers/vehicles.js')
      assert(vehCtrl.length > 0 && read('server/routes/vehicles.js').includes('vehicles'), '遗留 /api/vehicles 控制器与路由存在（内存假数据不可信）')
      log('        静态证据全部命中：vehicles(uk_vehicle_plate 全量唯一) vs idx_vehicles_plate_active(未执行部分唯一) 冲突；业务表均为 plate/plate_no/vehicle_no 文本列')
    })

    await test('G-04 r04_three_violation_records 9 列精确集合与无车牌/无 sync_revision/无作废列核查', async () => {
      const cols = (await pool.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='r04_three_violation_records' ORDER BY ordinal_position"
      )).rows.map((r) => r.column_name)
      assert.deepStrictEqual(cols, [
        'id', 'client_request_id', 'township_code', 'occurred_at', 'driver_id',
        'vehicle_id', 'violator_employee_id', 'review_status', 'created_at',
      ])
      for (const forbidden of ['plate', 'plate_no', 'vehicle_no', 'sync_revision', 'biz_uuid', 'version', 'is_deleted', 'violation_type', 'demerit_points']) {
        assert(!cols.includes(forbidden), `不应存在列 ${forbidden}`)
      }
      const ck = (await pool.query(
        "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='public.r04_three_violation_records'::regclass AND contype='c' ORDER BY conname"
      )).rows
      const subject = ck.find((r) => r.conname === 'r04tv_subject_ck')
      assert(subject && subject.def.includes('driver_id') && subject.def.includes('vehicle_id') && subject.def.includes('violator_employee_id'))
      assert(ck.some((r) => r.def.includes('pending') && r.def.includes('approved') && r.def.includes('rejected')))
      log('        CHECK 实测：' + ck.map((r) => `${r.conname}`).join(', '))
    })

    await test('G-05 合法 employee FK JOIN 成功；仅 vehicle_id 非空即可满足主体 CHECK（可无司机/违章人）', async () => {
      const r = await pool.query(
        `SELECT v.id, v.vehicle_id, d.name AS driver_name, ve.name AS violator_name
           FROM r04_three_violation_records v
           LEFT JOIN employee d ON d.id = v.driver_id
           LEFT JOIN employee ve ON ve.id = v.violator_employee_id
          WHERE v.client_request_id = $1`,
        [TV_CRID_MAIN]
      )
      assert.strictEqual(r.rows.length, 1)
      assert.strictEqual(r.rows[0].driver_name, 'P06G测试驾驶员')
      assert.strictEqual(r.rows[0].violator_name, 'P06G测试违章人')
      assert.strictEqual(String(r.rows[0].vehicle_id), '888001')

      // 仅 vehicle_id 非空、driver_id 与 violator_employee_id 均空：事务内验证后 ROLLBACK
      const c = await pool.connect()
      try {
        await c.query('BEGIN')
        const ins = await c.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, vehicle_id)
           VALUES ('TEST_P06G_ONLY_VEHICLE', $1, now(), 888002) RETURNING id, driver_id, violator_employee_id`,
          [TX_CODE]
        )
        assert.strictEqual(ins.rows.length, 1)
        assert.strictEqual(ins.rows[0].driver_id, null)
        assert.strictEqual(ins.rows[0].violator_employee_id, null)
        await c.query('ROLLBACK')
      } catch (e) {
        await c.query('ROLLBACK')
        throw e
      } finally {
        c.release()
      }
      const left = await pool.query("SELECT count(*)::int AS c FROM r04_three_violation_records WHERE client_request_id='TEST_P06G_ONLY_VEHICLE'")
      assert.strictEqual(left.rows[0].c, 0)
      log('        已实证：仅填 vehicle_id（无司机、无违章人、无车辆主表可引）即可落库，考核链路无法据此定人')
    })

    await test('G-06 非法 driver_id / violator_employee_id 触发 23503；classifyPgError 映射 FK_VIOLATION/409', async () => {
      const e1 = await expectPgError(
        () => pool.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id)
           VALUES ('TEST_P06G_BAD_DRV', $1, now(), 999999999, $2)`,
          [TX_CODE, Number(state.empVio)]
        ),
        '23503',
        'driver_id 引用不存在员工'
      )
      const e2 = await expectPgError(
        () => pool.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id)
           VALUES ('TEST_P06G_BAD_VIO', $1, now(), $2, 999999999)`,
          [TX_CODE, Number(state.empDrv)]
        ),
        '23503',
        'violator_employee_id 引用不存在员工'
      )
      assert.strictEqual(e1.constraint, 'r04_three_violation_records_driver_id_fkey')
      assert.strictEqual(e2.constraint, 'r04_three_violation_records_violator_employee_id_fkey')
      assert.deepStrictEqual(classifyPgError(e1), { code: 'FK_VIOLATION', httpStatus: 409 })
      const left = await pool.query("SELECT count(*)::int AS c FROM r04_three_violation_records WHERE client_request_id IN ('TEST_P06G_BAD_DRV','TEST_P06G_BAD_VIO')")
      assert.strictEqual(left.rows[0].c, 0)
    })

    await test('G-07 主体三空/非法 review_status 触发 23514，且 classifyPgError 未分类 23514（落 DB_ERROR/500）', async () => {
      const e1 = await expectPgError(
        () => pool.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at)
           VALUES ('TEST_P06G_NO_SUBJ', $1, now())`,
          [TX_CODE]
        ),
        '23514',
        '主体三空'
      )
      assert.strictEqual(e1.constraint, 'r04tv_subject_ck')
      const e2 = await expectPgError(
        () => pool.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, review_status)
           VALUES ('TEST_P06G_BAD_ST', $1, now(), $2, 'bogus')`,
          [TX_CODE, Number(state.empDrv)]
        ),
        '23514',
        '非法 review_status'
      )
      const cls = classifyPgError(e1)
      assert.strictEqual(cls.code, 'DB_ERROR')
      assert.strictEqual(cls.httpStatus, 500)
      const cls2 = classifyPgError(e2)
      assert.strictEqual(cls2.code, 'DB_ERROR')
      assert.strictEqual(cls2.httpStatus, 500)
      log('        真实代码发现：23514 CHECK 违规在 pgRepositoryBase.classifyPgError 未单列 4xx，落入 ' + cls.code + '/' + cls.httpStatus)
    })

    await test('G-08 createThreeViolationInTx 提交幂等 + withTx 将 23505 分类为 DUPLICATE_KEY/409', async () => {
      const a = await tvRepo.createThreeViolationInTx(pool, {
        clientRequestId: 'TEST_P06G_IDEM_1', townshipCode: TX_CODE, occurredAt: '2026-12-02T09:00:00+08:00',
        driverId: Number(state.empDrv), violatorEmployeeId: Number(state.empVio), reviewStatus: 'pending',
      })
      assert(a.ok && a.idempotent === false)
      const b = await tvRepo.createThreeViolationInTx(pool, {
        clientRequestId: 'TEST_P06G_IDEM_1', townshipCode: TX_CODE, occurredAt: '2026-12-03T09:00:00+08:00',
        driverId: Number(state.empVio), violatorEmployeeId: Number(state.empVio), reviewStatus: 'approved',
      })
      assert(b.ok && b.idempotent === true && String(b.id) === String(a.id), '重复 clientRequestId 应幂等返回原 id，不覆盖原内容')
      const row = (await pool.query("SELECT driver_id, review_status FROM r04_three_violation_records WHERE client_request_id='TEST_P06G_IDEM_1'")).rows
      assert.strictEqual(row.length, 1)
      assert.strictEqual(String(row[0].driver_id), state.empDrv)
      assert.strictEqual(row[0].review_status, 'pending')

      let txErr = null
      try {
        await withTx(pool, (tx) => tx.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id)
           VALUES ('TEST_P06G_IDEM_1', $1, now(), $2)`,
          [TX_CODE, Number(state.empDrv)]
        ))
      } catch (e) { txErr = e }
      assert(txErr && txErr.code === 'DUPLICATE_KEY' && txErr.httpStatus === 409, 'withTx 应把 23505 转为 DUPLICATE_KEY/409，实际 ' + (txErr && txErr.code))
    })

    await test('G-09 pgThreeViolations 只读字段精确 13 键（无车牌文本）、vehicle_id 原值、404 与 countBySubject', async () => {
      const q = t1api.buildThreeViolationListQuery({ townshipCode: TX_CODE, page: 1, pageSize: 20 })
      const list = await tvRepo.listThreeViolations(pool, q)
      assert(list.total >= 2 && list.rows.length >= 2)
      const row = list.rows.find((r) => String(r.id) === String(state.recMainId))
      assert(row, '列表应含 fixture 主记录')
      assert.deepStrictEqual(Object.keys(row).sort(), EXPECTED_TV_SELECT_KEYS)
      assert(!('plate' in row) && !('plate_no' in row) && !('vehicle_plate' in row))
      assert.strictEqual(String(row.vehicle_id), '888001')
      assert.strictEqual(row.driver_name, 'P06G测试驾驶员')
      assert.strictEqual(row.driver_employee_code, 'TEST_P06G_DRV')
      assert.strictEqual(row.violator_name, 'P06G测试违章人')
      assert.strictEqual(row.violator_employee_code, 'TEST_P06G_VIO')

      const detail = await tvRepo.getThreeViolationById(pool, Number(state.recMainId))
      assert.deepStrictEqual(Object.keys(detail).sort(), EXPECTED_TV_SELECT_KEYS)
      assert.strictEqual(String(detail.id), String(state.recMainId))

      let nf = null
      try { await tvRepo.getThreeViolationById(pool, 999999999) } catch (e) { nf = e }
      assert(nf && nf.code === 'NOT_FOUND' && nf.httpStatus === 404, '不存在 id 应抛 NOT_FOUND/404')

      const bySubj = await tvRepo.countBySubject(pool, { whereSql: 'WHERE v.township_code = $1', params: [TX_CODE] })
      const pendingRow = bySubj.find((x) => x.review_status === 'pending')
      assert(pendingRow && pendingRow.n >= 2)
      log('        返回 13 键：' + EXPECTED_TV_SELECT_KEYS.join(', ') + '（无车牌文本，vehicle_id 原样返回）')
    })

    await test('G-10 HTTP 只读列表/详情（真实 JWT + mobileAuthGuard + RBAC admin）可用、未认证 401、不存在 404', async () => {
      const pwdHash = bcryptjs.hashSync(ADMIN_PWD, 10)
      const u = (await pool.query(
        "INSERT INTO users (username, password_hash, role, real_name, employee_id, is_active) VALUES ($1, $2, 'admin', 'P06G测试管理员', $3, true) RETURNING id",
        [ADMIN_USERNAME, pwdHash, Number(state.empVio)]
      )).rows[0].id
      state.adminUserId = String(u)
      await pool.query(
        `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, last_login_at)
         VALUES ($1, $2, $3, $4, 'active', 'admin_manual', now() - interval '1 hour', now())`,
        [APPID, ADMIN_OPENID, u, Number(state.empVio)]
      )
      const lr = await supertest(app).post('/auth/login').send({ username: ADMIN_USERNAME, password: ADMIN_PWD })
      assert.strictEqual(lr.status, 200, '登录失败：' + JSON.stringify(lr.body).slice(0, 200))
      const token = lr.body && lr.body.data && lr.body.data.token
      assert(token, '登录响应缺少 token')
      state.adminToken = token

      const unauth = await supertest(app).get('/api/mobile/v1/three-violations')
      assert.strictEqual(unauth.status, 401, '无 JWT 访问只读接口应 401')

      const listRes = await supertest(app)
        .get(`/api/mobile/v1/three-violations?townshipCode=${TX_CODE}&pageSize=50`)
        .set('Authorization', 'Bearer ' + token)
      assert.strictEqual(listRes.status, 200, JSON.stringify(listRes.body).slice(0, 200))
      assert(listRes.body.data && Array.isArray(listRes.body.data.rows))
      const hit = listRes.body.data.rows.find((r) => String(r.id) === String(state.recMainId))
      assert(hit && hit.driver_name === 'P06G测试驾驶员' && !('plate' in hit))

      const detRes = await supertest(app)
        .get(`/api/mobile/v1/three-violations/${state.recMainId}`)
        .set('Authorization', 'Bearer ' + token)
      assert.strictEqual(detRes.status, 200)
      assert.strictEqual(String(detRes.body.data.id), String(state.recMainId))
      assert.strictEqual(detRes.body.data.violator_employee_code, 'TEST_P06G_VIO')

      const nfRes = await supertest(app)
        .get('/api/mobile/v1/three-violations/999999999')
        .set('Authorization', 'Bearer ' + token)
      assert.strictEqual(nfRes.status, 404)
      assert.strictEqual(nfRes.body.errorCode, 'NOT_FOUND')
    })

    await test('G-11 R04 三违写路由未开放（POST/PUT/DELETE 全 404 且零落库/零变更），区别于 legacy 写接口', async () => {
      assert(state.adminToken, '前置 G-10 应已获得 admin token')
      const h = { Authorization: 'Bearer ' + state.adminToken }
      const p = await supertest(app).post('/api/mobile/v1/three-violations').set(h)
        .send({ clientRequestId: 'TEST_P06G_HTTP_POST', townshipCode: TX_CODE, occurredAt: '2026-12-04T10:00:00Z', driverId: Number(state.empDrv) })
      const u = await supertest(app).put(`/api/mobile/v1/three-violations/${state.recMainId}`).set(h).send({ reviewStatus: 'approved' })
      const d = await supertest(app).delete(`/api/mobile/v1/three-violations/${state.recMainId}`).set(h)
      assert.strictEqual(p.status, 404, 'POST 应 404，实际 ' + p.status)
      assert.strictEqual(u.status, 404, 'PUT 应 404，实际 ' + u.status)
      assert.strictEqual(d.status, 404, 'DELETE 应 404，实际 ' + d.status)

      const still = await pool.query('SELECT review_status FROM r04_three_violation_records WHERE id=$1', [state.recMainId])
      assert.strictEqual(still.rows[0].review_status, 'pending')
      const cnt = await pool.query("SELECT count(*)::int AS c FROM r04_three_violation_records WHERE client_request_id='TEST_P06G_HTTP_POST'")
      assert.strictEqual(cnt.rows[0].c, 0)

      const readSrc = fs.readFileSync(path.join(REPO_ROOT, 'server/routes/mobileV1R04Read.js'), 'utf8')
      assert(!/router\.(post|put|patch|delete)\s*\(\s*['"]\/three-violations/.test(readSrc), 'mobileV1R04Read 不得挂三违写路由')
      const legacySrc = fs.readFileSync(path.join(REPO_ROOT, 'server/routes/site-mgmt/main.js'), 'utf8')
      assert(legacySrc.includes('driver-three-violations'), 'legacy /api/site-mgmt/driver-three-violations 写路由属另一张 driver_three_violation 表')
      log('        区分实证：R04 /api/mobile/v1/three-violations 仅 GET；legacy /api/site-mgmt/driver-three-violations 写 driver_three_violation（未在隔离库）')
    })

    await test('G-12 Outbox 常量与 enqueueOutbox 服务层双重拒绝 three_violation（INVALID_OUTBOX_EVENT/400）', async () => {
      assert.deepStrictEqual(Object.values(AGGREGATE_TYPES).sort(), ['activity', 'hazard', 'induction_ledger', 'patrol'])
      assert.deepStrictEqual(Object.keys(AGGREGATE_TABLE_MAP).sort(), ['activity', 'hazard', 'induction_ledger', 'patrol'])
      assert(!Object.values(AGGREGATE_TYPES).includes('three_violation'))

      let e1 = null
      try {
        await enqueueOutbox(pool, {
          aggregateType: 'three_violation', aggregateId: Number(state.recMainId), syncRevision: 1,
          payload: { marker: 'TEST_P06G' },
        })
      } catch (e) { e1 = e }
      assert(e1 instanceof ContractError && e1.errorCode === 'INVALID_OUTBOX_EVENT' && e1.httpStatus === 400, 'three_violation 应抛 INVALID_OUTBOX_EVENT/400，实际 ' + (e1 && (e1.errorCode || e1.message)))

      let e2 = null
      try {
        await enqueueOutbox(pool, {
          aggregateType: 'patrol', aggregateId: Number(state.recMainId), syncRevision: 0,
          payload: { marker: 'TEST_P06G' },
        })
      } catch (e) { e2 = e }
      assert(e2 instanceof ContractError && e2.errorCode === 'INVALID_OUTBOX_EVENT', 'syncRevision=0 应在服务层拒绝')

      const c = await pool.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE payload->>'marker'='TEST_P06G'")
      assert.strictEqual(c.rows[0].c, 0, '被拒绝的入队不得产生任何 outbox 行')
      log('        enqueueOutbox 在 SQL 前 fail-closed：three_violation -> ' + e1.errorCode + ' httpStatus=' + e1.httpStatus)
    })

    await test('G-13 DB 层 CHECK 阻断证据：pg_sync_outbox 与 external_record_map 均拒绝三违，且禁 delete/rev0', async () => {
      const e1 = await expectPgError(
        () => pool.query(
          `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, payload)
           VALUES ('three_violation', $1, 1, '{"marker":"TEST_P06G"}'::jsonb)`,
          [Number(state.recMainId)]
        ),
        '23514',
        'pg_sync_outbox aggregate_type=three_violation'
      )
      assert.strictEqual(e1.constraint, 'pg_sync_outbox_aggregate_type_check')

      const e2 = await expectPgError(
        () => pool.query(
          `INSERT INTO public.external_record_map (biz_type, pg_table, pg_id, feishu_app_token, feishu_table_id)
           VALUES ('three_violation', 'r04_three_violation_records', $1, 'TEST_P06G_APP', 'TEST_P06G_TBL')`,
          [Number(state.recMainId)]
        ),
        '23514',
        'external_record_map biz_type=three_violation'
      )
      assert(['external_record_map_biz_type_check', 'external_record_map_pg_table_check'].includes(e2.constraint))

      const e3 = await expectPgError(
        () => pool.query(
          `INSERT INTO public.external_record_map (biz_type, pg_table, pg_id, feishu_app_token, feishu_table_id)
           VALUES ('patrol', 'r04_three_violation_records', $1, 'TEST_P06G_APP', 'TEST_P06G_TBL')`,
          [Number(state.recMainId)]
        ),
        '23514',
        'external_record_map pg_table=r04_three_violation_records'
      )
      assert.strictEqual(e3.constraint, 'external_record_map_pg_table_check')

      const e4 = await expectPgError(
        () => pool.query(
          `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, event_type, payload)
           VALUES ('patrol', $1, 1, 'delete', '{"marker":"TEST_P06G"}'::jsonb)`,
          [Number(state.recMainId)]
        ),
        '23514',
        'event_type=delete'
      )
      assert.strictEqual(e4.constraint, 'pg_sync_outbox_event_type_check')

      const e5 = await expectPgError(
        () => pool.query(
          `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, payload)
           VALUES ('patrol', $1, 0, '{"marker":"TEST_P06G"}'::jsonb)`,
          [Number(state.recMainId)]
        ),
        '23514',
        'sync_revision=0'
      )
      assert.strictEqual(e5.constraint, 'pg_sync_outbox_sync_revision_check')

      const c1 = await pool.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE payload->>'marker'='TEST_P06G'")
      const c2 = await pool.query("SELECT count(*)::int AS c FROM external_record_map WHERE feishu_app_token LIKE 'TEST_P06G%'")
      assert.strictEqual(c1.rows[0].c, 0)
      assert.strictEqual(c2.rows[0].c, 0)
      log('        DB CHECK 全拦截：outbox.aggregate_type / map.biz_type / map.pg_table / event_type(delete) / sync_revision(0) 均 23514，零落行')
    })

    await test('G-14 Outbox 活跃态部分唯一索引边界：活动态去重生效、done 后同版本可重插（事务内 ROLLBACK）', async () => {
      const idx = (await pool.query(
        `SELECT i.indisunique, (i.indpred IS NOT NULL) AS is_partial, pg_get_indexdef(i.indexrelid) AS def
           FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
          WHERE c.relname = 'ux_pg_sync_outbox_active_dedup'`
      )).rows[0]
      assert(idx && idx.indisunique && idx.is_partial, 'ux_pg_sync_outbox_active_dedup 必须为部分唯一索引')
      log('        索引定义：' + idx.def)

      const maxAgg = Number((await pool.query('SELECT COALESCE(MAX(aggregate_id), 0) AS m FROM public.pg_sync_outbox')).rows[0].m)
      const aggId = maxAgg + 100000
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const e1 = await enqueueOutbox(client, { aggregateType: 'patrol', aggregateId: aggId, syncRevision: 777, eventType: 'upsert', payload: { marker: 'TEST_P06G' } })
        assert(e1.enqueued && !e1.deduplicated && e1.id)
        const e2 = await enqueueOutbox(client, { aggregateType: 'patrol', aggregateId: aggId, syncRevision: 777, eventType: 'upsert', payload: { marker: 'TEST_P06G' } })
        assert(!e2.enqueued && e2.deduplicated && String(e2.id) === String(e1.id), '活动态同键重复入队应去重并返回原 id')

        await client.query('SAVEPOINT sp_dup')
        const dupErr = await expectPgError(
          () => client.query(
            `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, event_type, payload)
             VALUES ('patrol', $1, 777, 'upsert', '{"marker":"TEST_P06G"}'::jsonb)`,
            [aggId]
          ),
          '23505',
          '裸 SQL 重复插入活动态同键'
        )
        await client.query('ROLLBACK TO SAVEPOINT sp_dup')
        assert.strictEqual(dupErr.constraint, 'ux_pg_sync_outbox_active_dedup')

        await client.query("UPDATE public.pg_sync_outbox SET status = 'done', processed_at = now() WHERE id = $1", [e1.id])
        const e3 = await enqueueOutbox(client, { aggregateType: 'patrol', aggregateId: aggId, syncRevision: 777, eventType: 'upsert', payload: { marker: 'TEST_P06G' } })
        assert(e3.enqueued && !e3.deduplicated && String(e3.id) !== String(e1.id), '前一条 done 后同版本可再插入新 pending（证明唯一索引只防活动态并发，不防历史版本重投）')

        await client.query('ROLLBACK')
      } catch (e) {
        try { await client.query('ROLLBACK') } catch (_) {}
        throw e
      } finally {
        client.release()
      }
      const left = await pool.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE payload->>'marker'='TEST_P06G'")
      assert.strictEqual(left.rows[0].c, 0, 'G-14 事务回滚后零残留')
      log('        机制实证：活动态 (agg,agg_id,rev,event) 唯一去重有效；done 后旧 rev 仍可入队 → 消费端必须靠 external_record_map 版本+hash 幂等')
    })

    await test('G-15 业务写+Outbox 同事务回滚/提交原子性 + replayOutbox 死信状态机原子性与审计', async () => {
      // A. withTx 内业务 INSERT + enqueueOutbox 后抛错 → 两者整体 ROLLBACK
      let rbCaught = null
      try {
        await withTx(pool, async (tx) => {
          await tx.query(
            `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id)
             VALUES ('TEST_P06G_ATOMIC_RB', $1, now(), $2, $3)`,
            [TX_CODE, Number(state.empDrv), Number(state.empVio)]
          )
          await enqueueOutbox(tx, {
            aggregateType: 'patrol', aggregateId: Number(state.recMainId) + 5000001, syncRevision: 1,
            payload: { marker: 'TEST_P06G', biz: 'atomic-rb' },
          })
          throw new Error('TEST_P06G_SIMULATED_FAILURE')
        })
      } catch (e) { rbCaught = e }
      assert(rbCaught && rbCaught.message === 'TEST_P06G_SIMULATED_FAILURE', '应抛出我们模拟的业务异常触发回滚，实际 ' + (rbCaught && rbCaught.message))
      assert.strictEqual(Number((await pool.query("SELECT count(*)::int AS c FROM r04_three_violation_records WHERE client_request_id='TEST_P06G_ATOMIC_RB'")).rows[0].c), 0)
      assert.strictEqual(Number((await pool.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE payload->>'biz'='atomic-rb'")).rows[0].c), 0)

      // B. 正向同事务 COMMIT → 两表同时可见（交最终清理回收）
      await withTx(pool, async (tx) => {
        await tx.query(
          `INSERT INTO r04_three_violation_records (client_request_id, township_code, occurred_at, driver_id, violator_employee_id)
           VALUES ('TEST_P06G_ATOMIC_COMMIT', $1, now(), $2, $3)`,
          [TX_CODE, Number(state.empDrv), Number(state.empVio)]
        )
        await enqueueOutbox(tx, {
          aggregateType: 'patrol', aggregateId: Number(state.recMainId) + 5000002, syncRevision: 1,
          payload: { marker: 'TEST_P06G', biz: 'atomic-commit' },
        })
      })
      assert.strictEqual(Number((await pool.query("SELECT count(*)::int AS c FROM r04_three_violation_records WHERE client_request_id='TEST_P06G_ATOMIC_COMMIT'")).rows[0].c), 1)
      assert.strictEqual(Number((await pool.query("SELECT count(*)::int AS c FROM pg_sync_outbox WHERE payload->>'biz'='atomic-commit'")).rows[0].c), 1)

      // C. replayOutbox：混入非 dead 整事务拒绝回滚；全 dead 重放成功并写审计
      const d1 = (await pool.query(
        `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, status, attempts, last_error, payload)
         VALUES ('patrol', $1, 1, 'dead', 20, 'TEST_P06G simulated dead', '{"marker":"TEST_P06G"}'::jsonb) RETURNING id`,
        [Number(state.recMainId) + 6000001]
      )).rows[0].id
      const d2 = (await pool.query(
        `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, status, attempts, last_error, payload)
         VALUES ('patrol', $1, 1, 'dead', 20, 'TEST_P06G simulated dead', '{"marker":"TEST_P06G"}'::jsonb) RETURNING id`,
        [Number(state.recMainId) + 6000002]
      )).rows[0].id
      const p1 = (await pool.query(
        `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, status, attempts, payload)
         VALUES ('patrol', $1, 1, 'pending', 0, '{"marker":"TEST_P06G"}'::jsonb) RETURNING id`,
        [Number(state.recMainId) + 6000003]
      )).rows[0].id

      let replayErr = null
      try {
        await replayOutbox({ dbPool: pool, ids: [Number(d1), Number(p1)], actorUserId: Number(state.adminUserId) })
      } catch (e) { replayErr = e }
      assert(replayErr instanceof ContractError && replayErr.errorCode === 'OUTBOX_REPLAY_INVALID_STATE' && replayErr.httpStatus === 400)
      const afterReject = (await pool.query('SELECT id, status, attempts FROM public.pg_sync_outbox WHERE id = ANY($1::bigint[]) ORDER BY id', [[d1, p1]])).rows
      assert(afterReject.find((r) => String(r.id) === String(d1)).status === 'dead', '整事务回滚后 d1 必须仍为 dead，不得部分重置')
      assert.strictEqual(Number((await pool.query("SELECT count(*)::int AS c FROM sys_operation_log WHERE action='outbox_replay' AND username=$1", [ADMIN_USERNAME])).rows[0].c), 0)

      const okRep = await replayOutbox({ dbPool: pool, ids: [Number(d1), Number(d2)], actorUserId: Number(state.adminUserId) })
      assert.strictEqual(Number(okRep.replayed), 2)
      const afterOk = (await pool.query('SELECT id, status, attempts, last_error FROM public.pg_sync_outbox WHERE id = ANY($1::bigint[]) ORDER BY id', [[d1, d2]])).rows
      assert(afterOk.every((r) => r.status === 'pending' && Number(r.attempts) === 0 && r.last_error === null))
      const logs = (await pool.query("SELECT count(*)::int AS c FROM sys_operation_log WHERE action='outbox_replay' AND username=$1", [ADMIN_USERNAME])).rows[0].c
      assert.strictEqual(Number(logs), 1, '重放成功应写 1 条 sys_operation_log(outbox_replay)')

      const stats = await getOutboxStats({ dbPool: pool })
      assert(stats.outboxByStatus && typeof stats.oldestPendingAgeSeconds === 'number')
      log('        同事务：异常后业务行=0 & outbox=0，COMMIT 后两者各=1；replayOutbox：混入 pending 整批回滚，全 dead 重放 2 条并落审计')
    })

    await test('G-16 清理全部 fixture 并断言零残留（且未误删隔离库原有 employee 数据）', async () => {
      await cleanupFixtures()
      const checks = [
        ['r04_three_violation_records', "client_request_id LIKE 'TEST_P06G_%'"],
        ['employee', "employee_code LIKE 'TEST_P06G_%'"],
        ['users', "username LIKE 'test_p06g_%'"],
        ['wechat_user_bindings', "openid LIKE 'test_p06g%'"],
        ['pg_sync_outbox', "payload->>'marker' = 'TEST_P06G'"],
        ['external_record_map', "feishu_app_token LIKE 'TEST_P06G%'"],
        ['sys_operation_log', "username LIKE 'test_p06g_%' OR action = 'outbox_replay' AND description LIKE '%TEST_P06G%'"],
        ['login_attempts', "username LIKE 'test_p06g_%'"],
      ]
      for (const [table, where] of checks) {
        const c = Number((await pool.query(`SELECT count(*)::int AS c FROM public.${table} WHERE ${where}`)).rows[0].c)
        assert.strictEqual(c, 0, `${table} 残留应为 0，实际 ${c}`)
      }
      const empNow = Number((await pool.query('SELECT count(*)::int AS c FROM employee')).rows[0].c)
      assert.strictEqual(empNow, state.initialEmployeeCount, '隔离库原有 employee 行数不得因测试清理而减少')
      log(`        8 表残留计数全为 0；employee 总数=${empNow}（与测试前初始 ${state.initialEmployeeCount} 完全一致）`)
    })
  } finally {
    try { await cleanupFixtures() } catch (e) { log('FINAL_CLEANUP_WARN: ' + e.message) }
    try { await pool.end() } catch (_) {}
    try { await serverPool.end() } catch (_) {}
    const pass = results.filter((x) => x[0] === 'PASS').length
    log(`\nSUMMARY: ${pass}/${results.length} PASS (elapsed=${Date.now() - startedAt}ms, db=${EXPECTED_DB}, cleaned=true)`)
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
    fs.writeFileSync(LOG_FILE, logLines.join('\n') + '\n', 'utf8')
    if (pass !== results.length || results.length !== 16) process.exitCode = 1
  }
}

main().catch((e) => {
  console.error('FATAL', e)
  process.exitCode = 1
})
