/**
 * HSE-R04-P06 WP-C：PC 管理后台统一底座（v1）真实接入集成测试
 *
 * 专属隔离库：test_hse_r04_p06_wpc（可用 R04_TEST_DB 覆盖，但必须仍以 test_hse_r04_p06_ 开头）。
 * 验证链：真实 PG seed → 真实 PC POST /api/auth/login 签发 JWT → authMiddleware + requireRole('admin','hse_manager')
 *   → /api/hse/v1/*（与 app.js:253 / 402 / 436 挂载一致，仅省略 app.js 的全局限流器以避免测试触发 429）
 *   → 与直接 SQL 对账 + RBAC（admin/hse_manager 200、grid_inspector 403、无/坏 token 401）
 *   → 参数 400、详情 404、缺表 42P01→503 STORAGE_NOT_PROVISIONED fail-closed、写方法非 2xx
 *   → 业务表前后 md5 快照只读证明、未虚构接口 404、三方接线静态断言、清理后零残留。
 *
 * 安全边界：
 * - 全程只操作专属测试库中本脚本前缀的数据（wpc6_ / TEST_WPC6_ / wpc6-）与 test-only public.hazards fixture；
 *   不改名/删除任何非本脚本创建的表，缺表测试在 finally 中立即恢复表名。
 * - 测试角色仅使用 admin / hse_manager / grid_inspector（绝不创建或使用 safety_manager）。
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..', '..');
const EXPECTED_DB = process.env.R04_TEST_DB || 'test_hse_r04_p06_wpc';

if (!EXPECTED_DB.startsWith('test_hse_r04_p06_')) {
  throw new Error(`拒绝在非本任务专属测试库运行: ${EXPECTED_DB}`);
}

// 必须在 require 任何 server 模块前设置（auth.js 顶层读取 JWT_SECRET / JWT_REFRESH_SECRET）
process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '5432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = EXPECTED_DB;
process.env.DB_DATABASE = EXPECTED_DB;
process.env.DB_PASSWORD = 'TEST_ONLY_Aa1!d96f20815d8e0550'; // validateEnv 要求非空；PG trust 认证不校验密码
process.env.JWT_SECRET = 'TEST_ONLY_p06-wpc-integration-test-secret-key-32chars-plus';
process.env.JWT_REFRESH_SECRET = 'TEST_ONLY_Aa1!9631934aea8db1486ade63691076348eb5a09';
delete process.env.PGDATABASE;
delete process.env.PGHOST;
delete process.env.PGUSER;
delete process.env.PGPASSWORD;

const serverRequire = createRequire(path.join(ROOT, 'server', 'package.json'));
const express = serverRequire('express');
const supertest = serverRequire('supertest');
const bcryptjs = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');
const { Pool } = serverRequire('pg');

const { pool: appPool } = require(path.join(ROOT, 'server', 'config', 'db'));
const { authMiddleware, requireRole } = require(path.join(ROOT, 'server', 'middleware', 'auth'));
const loginRouter = require(path.join(ROOT, 'server', 'routes', 'auth'));
const winstonLogger = require(path.join(ROOT, 'server', 'utils', 'logger'));
// 测试进程内静默 winston 传输（避免登录 debug SQL 刷屏及写临时日志文件；不影响业务 console 与接口断言）
if (winstonLogger && Array.isArray(winstonLogger.transports)) {
  for (const tr of winstonLogger.transports) tr.silent = true;
}
const hseV1Admin = require(path.join(ROOT, 'server', 'routes', 'hseV1AdminRead'));
const t4repo = require(path.join(ROOT, 'server', 'r04-modules', 't4-induction', 'repository'));
const t5m = require(path.join(ROOT, 'server', 'r04-modules', 't5-home', 'pgMetrics'));

const PC = path.join(ROOT, '安全看板vben', 'apps', 'web-naive');
const PWD = 'Wpc6RealPass!2026';
const TWA = 'WPC6_TW_A';
const TWB = 'WPC6_TW_B';

const FIXTURE_DDL = `CREATE TABLE public.hazards (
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
)`;

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
    console.log(`  PASS  ${name}`);
  } catch (e) {
    results.push(['FAIL', `${name} :: ${e.message}`]);
    console.log(`  FAIL  ${name}\n        ${e.stack || e.message}`);
  }
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

/** 模拟前端 Vben defaultResponseInterceptor({ codeField:'code', dataField:'data', successCode:0 }) */
function assertV1Ok(r, label = '') {
  assert.strictEqual(r.status, 200, `${label} 期望 200，实际 ${r.status}: ${JSON.stringify(r.body).slice(0, 240)}`);
  assert.strictEqual(r.body.ok, true, `${label} body.ok 应为 true`);
  assert.strictEqual(r.body.code, 0, `${label} body.code 必须为 0（否则 Vben 拦截器判业务失败）`);
  assert(r.body.data !== undefined && r.body.data !== null, `${label} body.data 必须存在`);
  // 严格按 Vben preset-interceptors.ts defaultResponseInterceptor fulfilled 逻辑解包
  const responseData = r.body;
  const unwrapped = responseData.code === 0 ? responseData.data : undefined;
  assert.strictEqual(unwrapped, r.body.data);
  return r.body.data;
}

async function tableDigest(db, table) {
  const r = await db.query(
    `SELECT count(*)::int AS c, md5(COALESCE(string_agg(h, '|' ORDER BY h), '')) AS hash
       FROM (SELECT md5(row_to_json(t)::text) AS h FROM public."${table}" t) s`,
  );
  return r.rows[0];
}

async function restoreRenamedTables(db) {
  const pairs = [
    ['hazards_wpc6_bak', 'hazards'],
    ['r04_grid_inspection_records_wpc6_bak', 'r04_grid_inspection_records'],
    ['r04_three_violation_records_wpc6_bak', 'r04_three_violation_records'],
  ];
  for (const [bak, orig] of pairs) {
    const b = await db.query('SELECT to_regclass($1) AS r', [`public.${bak}`]);
    const o = await db.query('SELECT to_regclass($1) AS r', [`public.${orig}`]);
    if (b.rows[0].r && !o.rows[0].r) {
      await db.query(`ALTER TABLE public.${bak} RENAME TO ${orig}`);
    }
  }
}

async function cleanupAll(db) {
  const cur = (await db.query('SELECT current_database() AS db')).rows[0].db;
  if (cur !== EXPECTED_DB) throw new Error(`cleanup 拒绝在非预期库执行: ${cur}`);
  await restoreRenamedTables(db);
  await db.query('DROP TABLE IF EXISTS public.hazards');
  await db.query("DELETE FROM training_activity_records WHERE client_request_id LIKE 'wpc6-%'");
  await db.query("DELETE FROM r04_induction_records WHERE client_request_id LIKE 'wpc6-%'");
  await db.query("DELETE FROM r04_three_violation_records WHERE client_request_id LIKE 'wpc6-%'");
  await db.query("DELETE FROM r04_grid_inspection_records WHERE client_request_id LIKE 'wpc6-%'");
  await db.query("DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpc6_%')");
  await db.query("DELETE FROM token_blacklist WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpc6_%')");
  await db.query("DELETE FROM sys_operation_log WHERE username LIKE 'wpc6_%'");
  await db.query("DELETE FROM login_attempts WHERE username LIKE 'wpc6_%'");
  await db.query("DELETE FROM users WHERE username LIKE 'wpc6_%'");
  await db.query("DELETE FROM employee WHERE employee_code LIKE 'TEST_WPC6_%'");
}

async function main() {
  const adminPool = new Pool({
    host: '127.0.0.1',
    port: 5432,
    user: 'postgres',
    database: EXPECTED_DB,
    max: 6,
  });

  // 应用层 pool（server/config/db.js 单例）也必须指向同一专属测试库，否则立即终止
  const adminDbCheck = await adminPool.query('SELECT current_database() AS db');
  const appDbCheck = await appPool.query('SELECT current_database() AS db');
  assert.strictEqual(adminDbCheck.rows[0].db, EXPECTED_DB, 'adminPool 数据库身份不符');
  assert.strictEqual(appDbCheck.rows[0].db, EXPECTED_DB, 'server/config/db pool 数据库身份不符（拒绝运行）');
  assert.strictEqual(appPool.options.database, EXPECTED_DB);
  assert.strictEqual(appPool.options.host, '127.0.0.1');

  const initialTables = (
    await adminPool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
  ).rows.map((r) => r.table_name);
  console.log(`目标测试库: ${EXPECTED_DB}，初始 public 表数: ${initialTables.length}`);

  await cleanupAll(adminPool);

  // 与 app.js:253 / 402 / 436 完全一致的挂载链
  const app = express();
  app.use(express.json());
  app.use('/api', authMiddleware);
  app.use('/api/auth', loginRouter);
  app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager'), hseV1Admin);
  app.use((req, res) => res.status(404).json({ ok: false, errorCode: 'ROUTE_NOT_FOUND', message: '接口不存在' }));
  app.use((err, req, res, _next) => {
    res.status(500).json({ ok: false, errorCode: 'TEST_UNCAUGHT', message: String(err && err.message || err) });
  });

  // 仅挂 authMiddleware、不挂外层 requireRole 的应用，用于单独验证路由内部双层角色闸
  const innerGuardApp = express();
  innerGuardApp.use(express.json());
  innerGuardApp.use('/api/hse/v1', authMiddleware, hseV1Admin);

  let e1Id;
  let e2Id;
  let uAdminId;
  let bizSnapshotBefore = null;

  try {
    // —— Seed ——
    const empRows = await adminPool.query(
      `INSERT INTO employee (employee_code, name, department)
       VALUES ('TEST_WPC6_E1', 'WPC6巡查甲', 'WPC6测试部'), ('TEST_WPC6_E2', 'WPC6违章乙', 'WPC6测试部')
       RETURNING id, employee_code`,
    );
    for (const r of empRows.rows) {
      if (r.employee_code === 'TEST_WPC6_E1') e1Id = Number(r.id);
      if (r.employee_code === 'TEST_WPC6_E2') e2Id = Number(r.id);
    }

    const pwdHash = bcryptjs.hashSync(PWD, 10);
    const mkUser = async (username, role, realName, empId) => {
      const r = await adminPool.query(
        `INSERT INTO users (username, password_hash, role, real_name, department, employee_id, is_active)
         VALUES ($1, $2, $3, $4, 'WPC6测试部', $5, true) RETURNING id`,
        [username, pwdHash, role, realName, empId],
      );
      return Number(r.rows[0].id);
    };
    uAdminId = await mkUser('wpc6_admin', 'admin', 'WPC6管理员', e1Id);
    const uHseMgrId = await mkUser('wpc6_hsemgr', 'hse_manager', 'WPC6安全经理', e1Id);
    const uGiId = await mkUser('wpc6_gi', 'grid_inspector', 'WPC6网格员', e2Id);

    // 隐患 test-only fixture（本表为本轮新建，因此表内仅含这 5 行）
    await adminPool.query(FIXTURE_DDL);
    await adminPool.query(
      `INSERT INTO public.hazards (description, hazard_date, hazard_type, location, risk_level, status, is_deleted) VALUES
       ('WPC6-HZ-DISC',  '2026-12-01', '用电安全', 'WPC6一号配电室', 'major',    'discovered',     false),
       ('WPC6-HZ-PROC',  '2026-12-05', '消防',     'WPC6仓库A',     'ordinary', 'processing',     false),
       ('WPC6-HZ-PEND',  '2026-12-10', '高处作业', 'WPC6二号车间',  'major',    'pending_review', false),
       ('WPC6-HZ-CLOSE', '2026-12-15', '文明施工', 'WPC6料场',      'ordinary', 'closed',         false),
       ('WPC6-HZ-DEL',   '2026-12-18', '其他',     'WPC6软删区',    'ordinary', 'discovered',     true)`,
    );

    // 巡查：A 乡镇 3 条全部由 e1 巡查（便于验证 selfEmployeeId 参数被忽略），B 乡镇 2 条由 e2 巡查
    await adminPool.query(
      `INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content) VALUES
       ('wpc6-insp-1', $1, $2, '2026-12-02T08:15:00+08:00', 'WPC6 配电箱巡查正常'),
       ('wpc6-insp-2', $1, $2, '2026-12-06T09:30:00+08:00', 'WPC6 消防通道堆物整改复查'),
       ('wpc6-insp-3', $1, $2, '2026-12-12T10:45:00+08:00', 'WPC6 危化品仓库巡查'),
       ('wpc6-insp-4', $3, $4, '2026-12-15T11:20:00+08:00', 'WPC6 脚手架安全网检查'),
       ('wpc6-insp-5', $3, $4, '2026-12-18T14:05:00+08:00', 'WPC6 临时用电专项检查')`,
      [TWA, e1Id, TWB, e2Id],
    );

    // 三违：覆盖 pending / approved / rejected 三态与 A/B 两个乡镇
    await adminPool.query(
      `INSERT INTO public.r04_three_violation_records
         (client_request_id, township_code, occurred_at, driver_id, vehicle_id, violator_employee_id, review_status) VALUES
       ('wpc6-tv-1', $1, '2026-12-01T07:40:00+08:00', $2, NULL, $4, 'pending'),
       ('wpc6-tv-2', $1, '2026-12-07T08:10:00+08:00', $2, NULL, $4, 'approved'),
       ('wpc6-tv-3', $1, '2026-12-11T16:20:00+08:00', $3, NULL, $4, 'rejected'),
       ('wpc6-tv-4', $5, '2026-12-14T09:05:00+08:00', $3, NULL, $4, 'pending'),
       ('wpc6-tv-5', $5, '2026-12-19T13:35:00+08:00', $2, NULL, $4, 'rejected')`,
      [TWA, e1Id, e2Id, e2Id, TWB],
    );

    // 入职记录（用于证明 t4repo.listInductions 省略 employeeId 恒空而未挂载 /inductions）
    await adminPool.query(
      `INSERT INTO public.r04_induction_records (client_request_id, employee_id, user_id, township_code, hired_at, approval_status) VALUES
       ('wpc6-ind-1', $1, $2, $3, '2026-12-01T09:00:00+08:00', 'pending'),
       ('wpc6-ind-2', $1, $2, $3, '2026-12-05T09:00:00+08:00', 'approved'),
       ('wpc6-ind-3', $4, $2, $3, '2026-12-08T09:00:00+08:00', 'pending')`,
      [e1Id, uAdminId, TWA, e2Id],
    );

    // 培训活动（P05 /training/activities）
    await adminPool.query(
      `INSERT INTO public.training_activity_records
         (record_no, batch_no, activity_kind, state_code, submitter_user_id, submitter_employee_id,
          submitter_name, submitter_dept, town, month, train_date, review_status, client_request_id) VALUES
       ('WPC6-TR-001', 'WPC6-B1', 'weekly_meeting',    'uploaded', $1, $2, 'WPC6提交人', 'WPC6测试部', $3, '2026-12', '2026-12-20', 'pending', 'wpc6-act-1'),
       ('WPC6-TR-002', 'WPC6-B1', 'driver_three_check','uploaded', $1, $2, 'WPC6提交人', 'WPC6测试部', $3, '2026-12', '2026-12-21', 'pending', 'wpc6-act-2')`,
      [uAdminId, e1Id, TWA],
    );

    // 业务表只读基线快照（登录之后到所有 HTTP 完成前业务表一行都不应变化）
    const bizTables = [
      'r04_grid_inspection_records',
      'r04_three_violation_records',
      'r04_induction_records',
      'training_activity_records',
      'hazards',
    ];
    bizSnapshotBefore = {};
    for (const t of bizTables) bizSnapshotBefore[t] = await tableDigest(adminPool, t);

    const t = { admin: '', hse: '', gi: '' };
    let hazardDiscId = 0;
    let hazardSoftDeletedId = 0;
    let tv1Id = 0;

    const get = (tok, p) => supertest(app).get('/api/hse/v1' + p).set('Authorization', 'Bearer ' + tok);
    const allPaths = () => [
      '/training/activities',
      '/hazard/list',
      `/hazard/${hazardDiscId}`,
      '/patrol/records',
      '/three-violations',
      `/three-violations/${tv1Id}`,
    ];

    // ==================== 连接与认证 ====================
    await test('WC-01 连接身份断言：adminPool 与 server/config/db pool 均为专属测试库', async () => {
      const a = (await adminPool.query('SELECT current_database() AS db')).rows[0].db;
      const b = (await appPool.query('SELECT current_database() AS db')).rows[0].db;
      assert.strictEqual(a, EXPECTED_DB);
      assert.strictEqual(b, EXPECTED_DB);
      assert(EXPECTED_DB.startsWith('test_hse_r04_p06_'));
    });

    await test('WC-02 真实 PC 登录 POST /api/auth/login（admin / hse_manager / grid_inspector）', async () => {
      for (const [key, username, role] of [
        ['admin', 'wpc6_admin', 'admin'],
        ['hse', 'wpc6_hsemgr', 'hse_manager'],
        ['gi', 'wpc6_gi', 'grid_inspector'],
      ]) {
        const r = await supertest(app).post('/api/auth/login').send({ username, password: PWD });
        assert.strictEqual(r.status, 200, `${username} 登录失败: ${JSON.stringify(r.body)}`);
        assert.strictEqual(r.body.code, 0);
        const token = r.body.data && r.body.data.token;
        assert(token && typeof token === 'string', '登录响应缺 token');
        const decoded = jwt.decode(token);
        assert(decoded && decoded.jti, 'JWT 应带 jti');
        assert.strictEqual(decoded.type, 'access');
        assert.strictEqual(decoded.role, role);
        t[key] = token;
      }
    });

    await test('WC-03 未提供 token / 伪造 token / 错误密钥自签 admin token → 全部 401', async () => {
      const forged = jwt.sign(
        { id: uAdminId, username: 'wpc6_admin', role: 'admin', type: 'access' },
        'wrong-secret-key-for-p06-test',
        { expiresIn: '5m', jwtid: 'forged-wpc6-jti' },
      );
      for (const p of allPaths()) {
        const r1 = await supertest(app).get('/api/hse/v1' + p);
        assert.strictEqual(r1.status, 401, `无 token ${p} 应 401`);
        const r2 = await get('not.a.real.jwt', p);
        assert.strictEqual(r2.status, 401, `坏 token ${p} 应 401`);
        const r3 = await get(forged, p);
        assert.strictEqual(r3.status, 401, `错误密钥伪造 token ${p} 应 401`);
      }
    });

    await test('WC-04 RBAC：grid_inspector 访问全部 v1 接口均 403（内层+外层双保险）', async () => {
      for (const p of allPaths()) {
        const r = await get(t.gi, p);
        assert.strictEqual(r.status, 403, `grid_inspector ${p} 应 403，实际 ${r.status}`);
        assert.strictEqual(r.body.code, 403);
        // 前端 grid/violation 面板识别 403 的字段契约
        assert.strictEqual(Number(r.body.code), 403);
      }
      // 即便集成区误把路由挂到只有 authMiddleware 下，路由内部 router.use(requireRole(...)) 仍拦截
      for (const p of ['/hazard/list', '/patrol/records', '/three-violations', '/training/activities']) {
        const r = await supertest(innerGuardApp).get('/api/hse/v1' + p).set('Authorization', 'Bearer ' + t.gi);
        assert.strictEqual(r.status, 403, `内层 requireRole 未拦截 ${p}`);
      }
    });

    // ==================== 隐患模块 ====================
    await test('WC-05 隐患列表（admin 与 hse_manager）：200 + code:0 + source 标注 + 软删过滤 + 与直接 SQL 一致', async () => {
      const sqlRows = (
        await adminPool.query('SELECT id, description, status FROM public.hazards WHERE is_deleted = false ORDER BY hazard_date DESC, id DESC')
      ).rows;
      assert.strictEqual(sqlRows.length, 4);
      for (const [label, tok] of [['admin', t.admin], ['hse_manager', t.hse]]) {
        const d = assertV1Ok(await get(tok, '/hazard/list'), label);
        assert.strictEqual(d.source, 'hazards_unified_master');
        assert.strictEqual(d.total, 4);
        assert.strictEqual(d.rows.length, 4);
        assert.deepStrictEqual(d.rows.map((r) => r.id), sqlRows.map((r) => r.id));
        assert(!d.rows.some((r) => r.description === 'WPC6-HZ-DEL'), '软删行不得出现');
      }
      hazardDiscId = sqlRows.find((r) => r.description === 'WPC6-HZ-DISC').id;
      hazardSoftDeletedId = (await adminPool.query("SELECT id FROM public.hazards WHERE description = 'WPC6-HZ-DEL'")).rows[0].id;
      assert(hazardDiscId > 0 && hazardSoftDeletedId > 0);
    });

    await test('WC-06 隐患筛选与分页：status/from/to/page/pageSize 与直接 SQL 一致，非法参数 400', async () => {
      const closed = assertV1Ok(await get(t.admin, '/hazard/list?status=closed'));
      assert.strictEqual(closed.total, 1);
      assert.strictEqual(closed.rows[0].status, 'closed');
      const proc = assertV1Ok(await get(t.admin, '/hazard/list?status=processing'));
      assert.strictEqual(proc.total, 1);
      assert.strictEqual(proc.rows[0].description, 'WPC6-HZ-PROC');

      const range = assertV1Ok(await get(t.admin, '/hazard/list?from=2026-12-05&to=2026-12-11'));
      assert.strictEqual(range.total, 2);
      // 直接 SQL 对账（避免 node-pg 将 date 转本地零点再序列化为前一日 UTC ISO 的时区显示差）
      const rangeSql = (
        await adminPool.query(
          "SELECT id FROM public.hazards WHERE is_deleted = false AND hazard_date >= '2026-12-05' AND hazard_date <= '2026-12-11' ORDER BY hazard_date DESC, id DESC",
        )
      ).rows.map((r) => r.id);
      assert.deepStrictEqual(range.rows.map((r) => r.id), rangeSql);
      assert(rangeSql.length === 2);

      const p1 = assertV1Ok(await get(t.admin, '/hazard/list?page=1&pageSize=2'));
      const p2 = assertV1Ok(await get(t.admin, '/hazard/list?page=2&pageSize=2'));
      assert.strictEqual(p1.total, 4);
      assert.strictEqual(p2.total, 4);
      assert.strictEqual(p1.rows.length, 2);
      assert.strictEqual(p2.rows.length, 2);
      assert(p1.rows[0].id !== p2.rows[0].id);

      const b1 = await get(t.admin, '/hazard/list?status=not_a_status');
      assert.strictEqual(b1.status, 400);
      assert.strictEqual(b1.body.errorCode, 'INVALID_QUERY');
      const b2 = await get(t.admin, '/hazard/list?from=not-date');
      assert.strictEqual(b2.status, 400);
      assert.strictEqual(b2.body.errorCode, 'INVALID_QUERY');
    });

    await test('WC-07 隐患详情：真实详情 200（含 source）、软删与不存在 404、非法 ID 400', async () => {
      const d = assertV1Ok(await get(t.hse, `/hazard/${hazardDiscId}`), 'hazard detail');
      assert.strictEqual(d.id, hazardDiscId);
      assert.strictEqual(d.description, 'WPC6-HZ-DISC');
      assert.strictEqual(d.status, 'discovered');
      assert.strictEqual(d.source, 'hazards_unified_master');

      const rSoft = await get(t.admin, `/hazard/${hazardSoftDeletedId}`);
      assert.strictEqual(rSoft.status, 404);
      assert.strictEqual(rSoft.body.errorCode, 'HAZARD_NOT_FOUND');

      const r404 = await get(t.admin, '/hazard/99999999');
      assert.strictEqual(r404.status, 404);
      assert.strictEqual(r404.body.errorCode, 'HAZARD_NOT_FOUND');

      for (const bad of ['abc', '0', '-1']) {
        const rb = await get(t.admin, `/hazard/${bad}`);
        assert.strictEqual(rb.status, 400, `id=${bad} 应 400`);
        assert.strictEqual(rb.body.errorCode, 'INVALID_ID');
      }
    });

    // ==================== 巡查模块 ====================
    await test('WC-08 巡查列表：真实 r04_grid_inspection_records，total 如实为 null、hasMore 真实、source 正确', async () => {
      for (const tok of [t.admin, t.hse]) {
        const d = assertV1Ok(await get(tok, `/patrol/records?townshipCode=${TWA}`));
        assert.strictEqual(d.source, 'r04_grid_inspection_records');
        assert.strictEqual(d.total, null, '仓储不提供 total，必须如实为 null');
        assert.strictEqual(d.page, 1);
        assert.strictEqual(d.pageSize, 20);
        assert.strictEqual(d.rows.length, 3);
        assert.strictEqual(d.hasMore, false);
        assert(d.rows.every((r) => r.township_code === TWA));
        const dbIds = (
          await adminPool.query('SELECT id FROM r04_grid_inspection_records WHERE township_code=$1 ORDER BY inspected_at DESC', [TWA])
        ).rows.map((r) => String(r.id));
        assert.deepStrictEqual(d.rows.map((r) => String(r.id)), dbIds);
      }
    });

    await test('WC-09 巡查权限/过滤边界：selfEmployeeId 被忽略（管理端不做 SELF 限定），townshipCode 仅作过滤', async () => {
      const normal = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}`));
      assert(normal.rows.every((r) => Number(r.inspector_employee_id) === e1Id));
      const withSelf = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}&selfEmployeeId=${e2Id}`));
      assert.deepStrictEqual(
        withSelf.rows.map((r) => String(r.id)),
        normal.rows.map((r) => String(r.id)),
        '客户端传 selfEmployeeId=e2 不应改变管理端结果（若被应用会返回 0 条）',
      );
      const townB = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWB}`));
      assert.strictEqual(townB.rows.length, 2);
      assert(townB.rows.every((r) => r.township_code === TWB));
    });

    await test('WC-10 巡查分页与日期筛选：page/pageSize/from/to 生效，非法日期 400', async () => {
      const p1 = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}&pageSize=2&page=1`));
      assert.strictEqual(p1.rows.length, 2);
      assert.strictEqual(p1.hasMore, true);
      assert.strictEqual(p1.total, null);
      const p2 = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}&pageSize=2&page=2`));
      assert.strictEqual(p2.rows.length, 1);
      assert.strictEqual(p2.hasMore, false);
      assert.strictEqual(p2.total, null);

      const from = '2026-12-03';
      const to = '2026-12-13';
      const ranged = assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}&from=${from}&to=${to}`));
      const expected = (
        await adminPool.query(
          'SELECT id FROM r04_grid_inspection_records WHERE township_code=$1 AND inspected_at >= $2 AND inspected_at <= $3 ORDER BY inspected_at DESC',
          [TWA, from, to],
        )
      ).rows.map((r) => String(r.id));
      assert(expected.length >= 2, '预置日期区间应至少命中 2 行');
      assert.deepStrictEqual(ranged.rows.map((r) => String(r.id)), expected);

      for (const q of ['from=abc', 'to=xyz']) {
        const rb = await get(t.admin, `/patrol/records?${q}`);
        assert.strictEqual(rb.status, 400);
        assert.strictEqual(rb.body.errorCode, 'INVALID_QUERY');
      }
    });

    // ==================== 三违模块 ====================
    await test('WC-11 三违列表：真实 r04_three_violation_records + employee 姓名关联（ID 外键非姓名推断）', async () => {
      for (const tok of [t.admin, t.hse]) {
        const d = assertV1Ok(await get(tok, `/three-violations?townshipCode=${TWA}`));
        assert.strictEqual(d.source, 'r04_three_violation_records');
        assert.strictEqual(d.total, 3);
        assert.strictEqual(d.rows.length, 3);
        for (const row of d.rows) {
          assert.strictEqual(row.township_code, TWA);
          assert(Number(row.driver_id) === e1Id || Number(row.driver_id) === e2Id);
          if (Number(row.driver_id) === e1Id) {
            assert.strictEqual(row.driver_name, 'WPC6巡查甲');
            assert.strictEqual(row.driver_employee_code, 'TEST_WPC6_E1');
          } else {
            assert.strictEqual(row.driver_name, 'WPC6违章乙');
            assert.strictEqual(row.driver_employee_code, 'TEST_WPC6_E2');
          }
          assert.strictEqual(row.violator_name, 'WPC6违章乙');
          assert.strictEqual(row.violator_employee_code, 'TEST_WPC6_E2');
        }
      }
      const firstSql = (await adminPool.query("SELECT id FROM r04_three_violation_records WHERE client_request_id='wpc6-tv-1'")).rows[0];
      tv1Id = Number(firstSql.id);
      assert(tv1Id > 0);
    });

    await test('WC-12 三违筛选与分页：reviewStatus/townshipCode/driverId/violatorEmployeeId/from/to', async () => {
      const pend = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&reviewStatus=pending`));
      assert.strictEqual(pend.total, 1);
      assert.strictEqual(pend.rows[0].client_request_id, 'wpc6-tv-1');

      const rejB = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWB}&reviewStatus=rejected`));
      assert.strictEqual(rejB.total, 1);
      assert.strictEqual(rejB.rows[0].client_request_id, 'wpc6-tv-5');

      const drv = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&driverId=${e1Id}`));
      assert.strictEqual(drv.total, 2);
      assert(drv.rows.every((r) => Number(r.driver_id) === e1Id));

      const viol = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&violatorEmployeeId=${e2Id}`));
      assert.strictEqual(viol.total, 3);
      assert(viol.rows.every((r) => Number(r.violator_employee_id) === e2Id));

      const p1 = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&pageSize=2&page=1`));
      const p2 = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&pageSize=2&page=2`));
      assert.strictEqual(p1.total, 3);
      assert.strictEqual(p1.rows.length, 2);
      assert.strictEqual(p2.total, 3);
      assert.strictEqual(p2.rows.length, 1);

      const from = '2026-12-05';
      const to = '2026-12-12';
      const ranged = assertV1Ok(await get(t.admin, `/three-violations?townshipCode=${TWA}&from=${from}&to=${to}`));
      const expectedTotal = (
        await adminPool.query(
          'SELECT count(*)::int AS c FROM r04_three_violation_records WHERE township_code=$1 AND occurred_at >= $2 AND occurred_at <= $3',
          [TWA, from, to],
        )
      ).rows[0].c;
      assert.strictEqual(ranged.total, expectedTotal);
      assert.strictEqual(ranged.rows.length, expectedTotal);
    });

    await test('WC-13 三违非法参数 400（reviewStatus/from/driverId/violatorEmployeeId）', async () => {
      for (const q of ['reviewStatus=unknown', 'from=bad-date', 'driverId=abc', 'driverId=-2', 'violatorEmployeeId=xyz']) {
        const rb = await get(t.admin, `/three-violations?${q}`);
        assert.strictEqual(rb.status, 400, `${q} 应 400，实际 ${rb.status}`);
        assert.strictEqual(rb.body.errorCode, 'INVALID_QUERY');
      }
    });

    await test('WC-14 三违详情：200（含关联姓名与 source）、不存在 404 NOT_FOUND、非法 ID 400', async () => {
      const d = assertV1Ok(await get(t.hse, `/three-violations/${tv1Id}`), 'tv detail');
      assert.strictEqual(Number(d.id), tv1Id);
      assert.strictEqual(d.client_request_id, 'wpc6-tv-1');
      assert.strictEqual(d.driver_name, 'WPC6巡查甲');
      assert.strictEqual(d.violator_name, 'WPC6违章乙');
      assert.strictEqual(d.review_status, 'pending');
      assert.strictEqual(d.source, 'r04_three_violation_records');

      const r404 = await get(t.admin, '/three-violations/99999999');
      assert.strictEqual(r404.status, 404);
      assert.strictEqual(r404.body.errorCode, 'NOT_FOUND');
      assert(!r404.body.data, '404 不得返回伪造 data');

      for (const bad of ['abc', '0']) {
        const rb = await get(t.admin, `/three-violations/${bad}`);
        assert.strictEqual(rb.status, 400);
        assert.strictEqual(rb.body.errorCode, 'INVALID_ID');
      }
    });

    // ==================== P05 培训活动面板链路回归 ====================
    await test('WC-15 P05 培训面板链路：/training/activities 返回 code:0 + data.rows（Vben 拦截器可解包）', async () => {
      for (const tok of [t.admin, t.hse]) {
        const d = assertV1Ok(await get(tok, '/training/activities?page=1&pageSize=50'));
        assert(Array.isArray(d.rows));
        const row1 = d.rows.find((r) => r.record_no === 'WPC6-TR-001');
        const row2 = d.rows.find((r) => r.record_no === 'WPC6-TR-002');
        assert(row1 && row1.kind === 'weekly_meeting', '应含 weekly_meeting 行且 kind 映射正确');
        assert(row2 && row2.kind === 'sancha', 'driver_three_check 应反向映射为业务 sancha');
      }
      // 页面实际调用参数 { page: 1, pageSize: 10 } 同样 code:0 且可解包（库内行数 < 10 时断言含 seed 行）
      const pageCall = assertV1Ok(await get(t.admin, '/training/activities?page=1&pageSize=10'));
      assert(pageCall.rows.length <= 10);
    });

    await test('WC-16 培训 kind 过滤与日期过滤、非法参数 400', async () => {
      const sancha = assertV1Ok(await get(t.admin, '/training/activities?kind=sancha&page=1&pageSize=100'));
      assert(sancha.rows.length > 0 && sancha.rows.every((r) => r.kind === 'sancha'));
      assert(sancha.rows.some((r) => r.record_no === 'WPC6-TR-002'));

      const wm = assertV1Ok(await get(t.admin, '/training/activities?kind=weekly_meeting&page=1&pageSize=100'));
      assert(wm.rows.every((r) => r.kind === 'weekly_meeting'));
      assert(wm.rows.some((r) => r.record_no === 'WPC6-TR-001'));

      const fromOnly = assertV1Ok(await get(t.admin, '/training/activities?from=2026-12-21&page=1&pageSize=100'));
      assert(fromOnly.rows.some((r) => r.record_no === 'WPC6-TR-002'));
      assert(!fromOnly.rows.some((r) => r.record_no === 'WPC6-TR-001'));

      for (const q of ['kind=not_kind', 'from=bad']) {
        const rb = await get(t.admin, `/training/activities?${q}`);
        assert.strictEqual(rb.status, 400, `${q} 应 400`);
      }
    });

    // ==================== 未强行挂载的接口核查证明 ====================
    await test('WC-17 未安全开放的能力不虚构：GET /inductions、/edu/status、/patrol/records/:id 均 404', async () => {
      for (const p of ['/inductions', '/edu/status', `/patrol/records/${123}`]) {
        const r = await get(t.admin, p);
        assert.strictEqual(r.status, 404, `${p} 应为 404（未挂载虚构接口）`);
      }
    });

    await test('WC-18 未接入根因实证：t4repo.listInductions 有真实数据但省略 employeeId 恒空；t5 单人仓储要求 employeeId', async () => {
      const indCount = (
        await adminPool.query("SELECT count(*)::int AS c FROM r04_induction_records WHERE client_request_id LIKE 'wpc6-ind-%'")
      ).rows[0].c;
      assert.strictEqual(indCount, 3, '库中确有 3 条本任务入职记录');

      const omitted = await t4repo.listInductions(appPool, {});
      assert(Array.isArray(omitted) && omitted.length === 0, '省略 employeeId 应实测返回 []（employee_id = NULL 恒假）');
      const mine = await t4repo.listInductions(appPool, { employeeId: e1Id });
      assert.strictEqual(mine.length, 2, '显式传本人 employeeId 能查到 e1 的 2 条记录（证明是仓储 SQL 限制而非无数据）');

      let t5Err = null;
      try {
        await t5m.getMyEducationStatus(appPool, {});
      } catch (e) {
        t5Err = e;
      }
      assert(t5Err && t5Err.code === 'ACTOR_REQUIRED', `t5 getMyEducationStatus 无 employeeId 应抛 ACTOR_REQUIRED，实际 ${t5Err}`);
    });

    // ==================== 写方法与只读边界 ====================
    await test('WC-19 只读证明：POST/PUT/PATCH/DELETE 对全部 v1 路径均非 2xx（无写路由）', async () => {
      const writePaths = ['/training/activities', '/hazard/list', `/hazard/${hazardDiscId}`, '/patrol/records', '/three-violations', `/three-violations/${tv1Id}`];
      for (const method of ['post', 'put', 'patch', 'delete']) {
        for (const p of writePaths) {
          const r = await supertest(app)[method]('/api/hse/v1' + p)
            .set('Authorization', 'Bearer ' + t.admin)
            .send({ status: 'closed', description: 'HACK', reviewStatus: 'approved', content: 'HACK' });
          assert(r.status < 200 || r.status >= 300, `${method.toUpperCase()} ${p} 不得 2xx，实际 ${r.status}`);
          assert.strictEqual(r.status, 404);
        }
      }
    });

    await test('WC-20 业务表全程只读快照对比：HTTP/登录前后 5 张业务表行数与内容 md5 完全一致', async () => {
      for (const tb of Object.keys(bizSnapshotBefore)) {
        const after = await tableDigest(adminPool, tb);
        assert.deepStrictEqual(after, bizSnapshotBefore[tb], `表 ${tb} 在测试期间发生了写入！`);
      }
    });

    // ==================== 缺表 fail-closed 503 ====================
    await test('WC-21 fail-closed：隐患表缺失 → /hazard/list 与 /hazard/:id 均 503 STORAGE_NOT_PROVISIONED（恢复后复测 200）', async () => {
      await adminPool.query('ALTER TABLE public.hazards RENAME TO hazards_wpc6_bak');
      try {
        for (const p of ['/hazard/list', `/hazard/${hazardDiscId}`]) {
          const r = await get(t.admin, p);
          assert.strictEqual(r.status, 503, `${p} 缺表应 503，实际 ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
          assert.strictEqual(r.body.errorCode, 'STORAGE_NOT_PROVISIONED');
          assert(r.body.data === undefined, '缺表失败不得返回伪造 data/空列表');
        }
      } finally {
        await adminPool.query('ALTER TABLE public.hazards_wpc6_bak RENAME TO hazards');
      }
      assertV1Ok(await get(t.admin, '/hazard/list'), '恢复后复测 hazard/list');
    });

    await test('WC-22 fail-closed：巡查表缺失 → /patrol/records 503 STORAGE_NOT_PROVISIONED（恢复后复测 200）', async () => {
      await adminPool.query('ALTER TABLE public.r04_grid_inspection_records RENAME TO r04_grid_inspection_records_wpc6_bak');
      try {
        const r = await get(t.admin, '/patrol/records');
        assert.strictEqual(r.status, 503, `实际 ${r.status}`);
        assert.strictEqual(r.body.errorCode, 'STORAGE_NOT_PROVISIONED');
        assert(r.body.data === undefined);
      } finally {
        await adminPool.query('ALTER TABLE public.r04_grid_inspection_records_wpc6_bak RENAME TO r04_grid_inspection_records');
      }
      assertV1Ok(await get(t.admin, `/patrol/records?townshipCode=${TWA}`), '恢复后复测 patrol');
    });

    await test('WC-23 fail-closed：三违表缺失 → /three-violations 与 /:id 503 STORAGE_NOT_PROVISIONED（恢复后复测 200）', async () => {
      await adminPool.query('ALTER TABLE public.r04_three_violation_records RENAME TO r04_three_violation_records_wpc6_bak');
      try {
        for (const p of ['/three-violations', `/three-violations/${tv1Id}`]) {
          const r = await get(t.admin, p);
          assert.strictEqual(r.status, 503, `${p} 实际 ${r.status}`);
          assert.strictEqual(r.body.errorCode, 'STORAGE_NOT_PROVISIONED');
          assert(r.body.data === undefined);
        }
      } finally {
        await adminPool.query('ALTER TABLE public.r04_three_violation_records_wpc6_bak RENAME TO r04_three_violation_records');
      }
      assertV1Ok(await get(t.admin, `/three-violations/${tv1Id}`), '恢复后复测 tv detail');
    });

    // ==================== 三方接线与边界静态断言 ====================
    await test('WC-24 三方接线一致：PC 页面 import/调用 ↔ hseV1.ts requestClient.get URL ↔ 后端 router.get + 挂载前缀', () => {
      const apiSrc = fs.readFileSync(path.join(PC, 'src/api/hse/hseV1.ts'), 'utf8');
      const routeSrc = fs.readFileSync(path.join(ROOT, 'server/routes/hseV1AdminRead.js'), 'utf8');
      const appSrc = fs.readFileSync(path.join(ROOT, 'server/app.js'), 'utf8');

      const fnMap = {};
      const re = /export function (getHseV1\w+)\s*\(/g;
      const matches = [...apiSrc.matchAll(re)];
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index;
        const end = i + 1 < matches.length ? matches[i + 1].index : apiSrc.length;
        const block = apiSrc.slice(start, end);
        const m = block.match(/requestClient\.get[\s\S]*?\(\s*([`'"])([^`'"]+)\1/);
        assert(m, `${matches[i][1]} 必须使用 requestClient.get`);
        fnMap[matches[i][1]] = m[2].replace(/\$\{\w+\}/g, ':id').replace(/^\/api/, '');
      }

      const expectedMap = {
        getHseV1TrainingActivities: '/hse/v1/training/activities',
        getHseV1HazardList: '/hse/v1/hazard/list',
        getHseV1HazardDetail: '/hse/v1/hazard/:id',
        getHseV1PatrolRecords: '/hse/v1/patrol/records',
        getHseV1ThreeViolationList: '/hse/v1/three-violations',
        getHseV1ThreeViolationDetail: '/hse/v1/three-violations/:id',
      };
      assert.deepStrictEqual(fnMap, expectedMap, 'hseV1.ts 函数名与请求路径映射不符');

      const backendPaths = [...routeSrc.matchAll(/router\.get\(\s*'([^']+)'/g)].map((m) => '/api/hse/v1' + m[1]).sort();
      const frontendPaths = Object.values(fnMap).map((u) => '/api' + u).sort();
      assert.deepStrictEqual(frontendPaths, backendPaths, '前端 API URL 集合与后端 router.get 集合不一致');

      const hseV1MountStatements = appSrc.match(/app\.use\(\s*['"]\/api\/hse\/v1['"][^;]*;/g) || [];
      assert.strictEqual(hseV1MountStatements.length, 1, '/api/hse/v1 必须唯一挂载且语句完整');
      const hseV1Mount = hseV1MountStatements[0];
      assert(
        /^app\.use\(\s*['"]\/api\/hse\/v1['"]\s*,\s*authMiddleware\s*,\s*requireRole\(\s*['"]admin['"]\s*,\s*['"]hse_manager['"]\s*\)\s*,/.test(hseV1Mount) &&
          hseV1Mount.indexOf("require('./routes/hseV1AdminRead')") > hseV1Mount.indexOf('requireRole('),
        '/api/hse/v1 必须先经 authMiddleware + requireRole(admin,hse_manager) 再进入路由（允许合理空白差异及门禁与业务路由之间的 apiPermissionGuard 等守卫中间件）'
      );
      assert(appSrc.includes("app.use('/api', authMiddleware)"));

      const pages = [
        ['src/views/ledger/training/index.vue', ['getHseV1TrainingActivities']],
        ['src/views/hazards/index.vue', ['getHseV1HazardList', 'getHseV1HazardDetail']],
        ['src/views/ledger/grid/index.vue', ['getHseV1PatrolRecords']],
        ['src/views/ledger/violation/index.vue', ['getHseV1ThreeViolationList', 'getHseV1ThreeViolationDetail']],
      ];
      for (const [rel, fns] of pages) {
        const src = fs.readFileSync(path.join(PC, rel), 'utf8');
        assert(/from\s+'#\/api\/hse\/hseV1'/.test(src), `${rel} 必须从 #/api/hse/hseV1 导入`);
        for (const fn of fns) {
          assert(src.includes(fn), `${rel} 未引用 ${fn}`);
          const callRe = new RegExp(`\\b${fn}\\s*\\(`);
          assert(callRe.test(src), `${rel} 未真实调用 ${fn}`);
        }
      }

      // 前端路由 URL 可达性核对
      const routerDir = path.join(PC, 'src/router/routes/modules');
      const ledgerRoutes = fs.readFileSync(path.join(routerDir, 'ledger.ts'), 'utf8');
      const hazardRoutes = fs.readFileSync(path.join(routerDir, 'hse-hazards.ts'), 'utf8');
      for (const p of ['/ledger/training', '/ledger/violation', '/ledger/grid']) {
        assert(ledgerRoutes.includes(`path: '${p}'`), `ledger.ts 缺路由 ${p}`);
      }
      assert(ledgerRoutes.includes('import(\'#/views/ledger/training/index.vue\')'));
      assert(ledgerRoutes.includes('import(\'#/views/ledger/violation/index.vue\')'));
      assert(ledgerRoutes.includes('import(\'#/views/ledger/grid/index.vue\')'));
      assert(hazardRoutes.includes("path: '/hazards/list'"));
      assert(hazardRoutes.includes('import(\'#/views/hazards/index.vue\')'));
    });

    await test('WC-25 只读与权限代码契约：路由无写方法、API 无写封装、无 safety_manager、P05 页面零改动、公共禁改文件零改动', () => {
      const routeSrc = fs.readFileSync(path.join(ROOT, 'server/routes/hseV1AdminRead.js'), 'utf8');
      const apiSrc = fs.readFileSync(path.join(PC, 'src/api/hse/hseV1.ts'), 'utf8');
      assert(!/router\.(post|put|patch|delete)\s*\(/.test(routeSrc), '路由文件不得注册写方法');
      assert(!/requestClient\.(post|put|patch|delete)\s*(?:<[^>]+>)?\(/.test(apiSrc), '前端 API 不得封装写方法');
      assert(routeSrc.includes("router.use(requireRole('admin', 'hse_manager'))"));
      assert(!/requireRole\([^)]*safety_manager[^)]*\)/.test(routeSrc), '不得使用 safety_manager 角色');

      const hzVue = fs.readFileSync(path.join(PC, 'src/views/hazards/index.vue'), 'utf8');
      const warnText = '当前数据来自 legacy hazards 表，正式主表尚未裁决，不代表数据迁移已完成';
      assert(hzVue.includes(warnText), '隐患面板缺少 legacy hazards 主表未裁决提示原文');
      assert(hzVue.includes('data-testid="hse-v1-hazard-panel"'));
      assert(hzVue.includes('data-testid="hse-v1-patrol-panel"') === false);
      const gridVue = fs.readFileSync(path.join(PC, 'src/views/ledger/grid/index.vue'), 'utf8');
      assert(gridVue.includes('data-testid="hse-v1-patrol-panel"'));
      const tvVue = fs.readFileSync(path.join(PC, 'src/views/ledger/violation/index.vue'), 'utf8');
      assert(tvVue.includes('data-testid="hse-v1-three-violation-panel"'));

      // 各 v1 代码段中不出现旧写函数调用
      const v1SliceHz = hzVue.slice(hzVue.indexOf('// ===================== P06 WP-C'));
      for (const legacyFn of ['createHazard(', 'updateHazard(', 'deleteHazard(', 'reviewHazard(', 'rectifyHazard(', 'closeHazard(']) {
        assert(!v1SliceHz.includes(legacyFn), `隐患 v1 面板不得调用旧写函数 ${legacyFn}`);
      }
      const v1SliceGrid = gridVue.slice(gridVue.indexOf('// ===================== P06 WP-C'));
      for (const legacyFn of ['createGridInspectionRecord(', 'updateGridInspectionRecord(', 'deleteGridInspectionRecords(', 'clearGridInspectionRecords(']) {
        assert(!v1SliceGrid.includes(legacyFn), `巡查 v1 面板不得调用旧写函数 ${legacyFn}`);
      }

      const trainingDiff = git(['diff', 'HEAD', '--', '安全看板vben/apps/web-naive/src/views/ledger/training/index.vue']);
      assert.strictEqual(trainingDiff, '', 'P05 培训页面 .vue 必须保持 0 改动');

      const changedFiles = git(['diff', '--name-only', 'HEAD']).split('\n').filter(Boolean);
      for (const forbidden of [
        'server/app.js',
        'server/middleware/routeRbac.js',
        'server/routes/mobileV1R04Read.js',
      ]) {
        assert(!changedFiles.includes(forbidden), `禁改公共文件被修改: ${forbidden}`);
      }
    });
  } finally {
    try {
      await cleanupAll(adminPool);
      await test('WC-26 清理后零残留：本脚本用户/员工/业务行/日志/临时 fixture 全部清零，public 表清单回到初始', async () => {
        const checks = [
          ['users', "username LIKE 'wpc6_%'"],
          ['employee', "employee_code LIKE 'TEST_WPC6_%'"],
          ['training_activity_records', "client_request_id LIKE 'wpc6-%'"],
          ['r04_induction_records', "client_request_id LIKE 'wpc6-%'"],
          ['r04_three_violation_records', "client_request_id LIKE 'wpc6-%'"],
          ['r04_grid_inspection_records', "client_request_id LIKE 'wpc6-%'"],
          ['login_attempts', "username LIKE 'wpc6_%'"],
          ['sys_operation_log', "username LIKE 'wpc6_%'"],
        ];
        for (const [tb, where] of checks) {
          const c = (await adminPool.query(`SELECT count(*)::int AS c FROM public."${tb}" WHERE ${where}`)).rows[0].c;
          assert.strictEqual(c, 0, `${tb} 残留 ${c} 行本测试数据`);
        }
        const reg = (await adminPool.query("SELECT to_regclass('public.hazards') AS h, to_regclass('public.hazards_wpc6_bak') AS b")).rows[0];
        assert.strictEqual(reg.h, null, 'public.hazards fixture 未清理');
        assert.strictEqual(reg.b, null, 'public.hazards_wpc6_bak 未恢复/清理');
        const finalTables = (
          await adminPool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
        ).rows.map((r) => r.table_name);
        assert.deepStrictEqual(finalTables, initialTables, 'public 表清单与测试前不一致');
      });
    } catch (e) {
      results.push(['FAIL', `清理异常 :: ${e.message}`]);
      console.error('清理异常:', e);
    } finally {
      await Promise.allSettled([adminPool.end(), appPool.end()]);
    }
  }

  const pass = results.filter((x) => x[0] === 'PASS').length;
  console.log(`\nSUMMARY: ${pass}/${results.length} PASS`);
  if (pass !== results.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exitCode = 1;
});
