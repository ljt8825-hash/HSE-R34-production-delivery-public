/**
 * RECHECK-C 安全总览隐患口径统一 — 真实 PG + Express API 端到端验证（独立可重复脚本）
 *
 * 环境：隔离 PG 127.0.0.1:55437 / 库 test_recheck_c_01（模板克隆自正式迁移链初始化的 test_recheck_a_01）。
 * 流程：
 *   1. 仅按 RUN_ID 播种权威 public.hazards（覆盖 discovered/processing/pending_review/closed/逾期/已归属/未归属）；
 *   2. 向旧表 hazard_record / rectification_task / review_record 写入干扰哨兵行；
 *   3. 真实 Express app（supertest）+ 真实 auth 登录拿 token，GET /api/hse/safety-overview/summary；
 *   4. 断言隐患统计只等于权威 hazards 期望值；不包含旧表哨兵计数；无 hazardRecord/rectification 当前统计域；
 *   5. 鉴权：无 token 401；viewer 角色 403；admin 200。
 *   6. 测试后按 RUN_ID 精确清理并确认残留 0。
 *
 * 用法：node api-e2e.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const WORKTREE = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const SERVER = path.join(WORKTREE, 'server');
const LOG_DIR = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/logs';
fs.mkdirSync(LOG_DIR, { recursive: true });

// ---- 必须在 require config/db / app 之前设置 ----
process.env.NODE_ENV = 'test';
process.env.ALLOW_INTEGRATION_TESTS = 'true';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55437';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_recheck_c_01';
process.env.DB_PASSWORD = 'local-trust-nonempty-placeholder';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'recheck-c-synthetic-jwt-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'recheck-c-synthetic-refresh-secret';

const RUN_ID = `RECHECKC-${Date.now()}`;
const PWD = 'RecheckC@2026';

const bcrypt = require(path.join(SERVER, 'node_modules/bcryptjs'));
const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;

const results = [];
function step(name, pass, detail) {
  results.push({ name, pass, detail: String(detail).slice(0, 500) });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${String(detail).slice(0, 220)}`);
}
function mapEqual(a, b) {
  const ak = Object.keys(a || {}), bk = Object.keys(b || {});
  if (ak.length !== bk.length) return false;
  return ak.every((k) => Number(a[k]) === Number(b[k]));
}

// ---- 播种数据设计（权威 hazards）----
// 今日基准：2027-01-02。deadline_days 与 hazard_date 参与逾期判定（hazard_date + deadline_days 天 < CURRENT_DATE）。
const SEED_HAZARDS = [
  // A discovered / 一般 / 已归属 / 未逾期 / 2027 本期
  { status: 'discovered', risk_level: '一般', hazard_date: '2027-01-01', deadline_days: 30, responsible_dept_id: 5, review_result: null },
  // B processing / 较大 / 已归属 / 未逾期 / 2027 本期
  { status: 'processing', risk_level: '较大', hazard_date: '2027-01-01', deadline_days: 30, responsible_dept_id: 4, review_result: null },
  // C pending_review / 一般 / 未归属 / review_result=pass
  { status: 'pending_review', risk_level: '一般', hazard_date: '2026-12-20', deadline_days: 30, responsible_dept_id: null, review_result: 'pass' },
  // D closed / 重大 / 已归属 / review_result=pass
  { status: 'closed', risk_level: '重大', hazard_date: '2026-12-01', deadline_days: 15, responsible_dept_id: 7, review_result: 'pass' },
  // E 逾期未闭环 / processing / 一般 / 未归属（hazard_date 2026-11-01 + 10 天 = 2026-11-11 早于今日）
  { status: 'processing', risk_level: '一般', hazard_date: '2026-11-01', deadline_days: 10, responsible_dept_id: null, review_result: null },
  // F discovered / 一般 / 已归属 / review_result=fail
  { status: 'discovered', risk_level: '一般', hazard_date: '2026-12-30', deadline_days: 30, responsible_dept_id: 8, review_result: 'fail' },
];

// 期望值（由播种数据直接推导，禁止手抄旧链口径）
const EXPECT = {
  total: 6,
  open: 5, // 除 D closed 外
  closed: 1,
  overdue: 1, // E
  orgAttributed: 4, // A,B,D,F
  orgUnattributed: 2, // C,E
  byStatus: { discovered: 2, processing: 2, pendingReview: 1, closed: 1 },
  byReviewResult: { pass: 2, fail: 1 },
  byLevel: { 一般: 4, 较大: 1, 重大: 1 },
  period2027: 2, // A,B
};

async function seed() {
  // 清掉本 RUN_ID 残留（防御性）
  await cleanup({ quiet: true });

  const hash = await bcrypt.hash(PWD, 10);
  await pool.query(
    `INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted)
     VALUES ($1,$2,$3,'admin','安环管理部',true,false), ($4,$5,$6,'grid_inspector','安环管理部',true,false)`,
    [`${RUN_ID}_admin`, hash, `${RUN_ID} 管理员`, `${RUN_ID}_grid`, hash, `${RUN_ID} 网格巡查`],
  );

  for (let i = 0; i < SEED_HAZARDS.length; i += 1) {
    const h = SEED_HAZARDS[i];
    await pool.query(
      `INSERT INTO public.hazards
        (description, status, risk_level, hazard_date, deadline_days, responsible_dept_id,
         review_result, submitter_name, submitter_dept, is_deleted)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false)`,
      [
        `${RUN_ID} 隐患#${i + 1}`,
        h.status, h.risk_level, h.hazard_date, h.deadline_days, h.responsible_dept_id,
        h.review_result, `${RUN_ID}`, `${RUN_ID}`,
      ],
    );
  }

  // 旧表干扰哨兵行（必须不被首页/汇总计入当前隐患统计）
  const hrCodes = [`${RUN_ID}-hr1`, `${RUN_ID}-hr2`, `${RUN_ID}-hr3`, `${RUN_ID}-hr4`, `${RUN_ID}-hr5`];
  const hrStatuses = ['open', 'processing', 'open', 'discovered', 'open'];
  for (let i = 0; i < hrCodes.length; i += 1) {
    await pool.query(
      `INSERT INTO public.hazard_record
         (task_id, employee_id, hazard_level, hazard_category, description, responsible_id,
          deadline_date, status, review_status, is_closed, is_deleted, created_at, updated_at, hazard_code)
       VALUES (1,1,'一般','设施设备',$1,1,DATE '2026-12-31',$2,'pending',false,false,now(),now(),$3)`,
      [`${RUN_ID} 哨兵隐患#${i + 1}`, hrStatuses[i], hrCodes[i]],
    );
  }
  await pool.query(
    `INSERT INTO public.rectification_task
       (task_code, hazard_id, task_title, responsible_id, deadline_date, actual_completion_date, status, is_deleted)
     VALUES ($1,$2,$3,1,DATE '2026-11-01',NULL,'pending',false),
            ($4,$2,$5,1,DATE '2026-11-02',NULL,'pending',false),
            ($6,$2,$7,1,DATE '2026-11-03',NULL,'processing',false),
            ($8,$2,$9,1,DATE '2026-11-04',NULL,'pending',false)`,
    [`${RUN_ID}-rt1`, 1, `${RUN_ID} 整改1`, `${RUN_ID}-rt2`, `${RUN_ID} 整改2`, `${RUN_ID}-rt3`, `${RUN_ID} 整改3`, `${RUN_ID}-rt4`, `${RUN_ID} 整改4`],
  );
  const rrResults = ['pass', 'fail', 'pass', 'pass', 'fail', 'pass', 'pass'];
  for (let i = 0; i < rrResults.length; i += 1) {
    await pool.query(
      `INSERT INTO public.review_record
         (review_code, hazard_id, reviewer_id, review_date, review_result, created_by, is_deleted, created_at, updated_at)
       VALUES ($1,1,1,DATE '2026-12-31',$2,1,false,now(),now())`,
      [`${RUN_ID}-rr${i + 1}`, rrResults[i]],
    );
  }
}

async function cleanup({ quiet = false } = {}) {
  const del = async (label, sql) => {
    const r = await pool.query(sql, [`${RUN_ID}%`]);
    if (!quiet) console.log(`  cleanup ${label}: ${r.rowCount} 行`);
  };
  await del('hazards', `DELETE FROM public.hazards WHERE submitter_name LIKE $1 OR description LIKE $1`);
  await del('hazard_record', `DELETE FROM public.hazard_record WHERE hazard_code LIKE $1`);
  await del('rectification_task', `DELETE FROM public.rectification_task WHERE task_code LIKE $1`);
  const rr = await pool.query(`DELETE FROM public.review_record WHERE review_code LIKE $1`, [`${RUN_ID}%`]);
  if (!quiet) console.log(`  cleanup review_record: ${rr.rowCount} 行`);
  await del('users', `DELETE FROM public.users WHERE username LIKE $1`);
}

async function residual() {
  const [h, hr, rt, rr, u] = await Promise.all([
    pool.query(`SELECT count(*) n FROM public.hazards WHERE description LIKE $1`, [`${RUN_ID}%`]),
    pool.query(`SELECT count(*) n FROM public.hazard_record WHERE hazard_code LIKE $1`, [`${RUN_ID}%`]),
    pool.query(`SELECT count(*) n FROM public.rectification_task WHERE task_code LIKE $1`, [`${RUN_ID}%`]),
    pool.query(`SELECT count(*) n FROM public.review_record WHERE review_code LIKE $1`, [`${RUN_ID}%`]),
    pool.query(`SELECT count(*) n FROM public.users WHERE username LIKE $1`, [`${RUN_ID}%`]),
  ]);
  return {
    hazards: Number(h.rows[0].n), hazardRecord: Number(hr.rows[0].n),
    rectification: Number(rt.rows[0].n), reviewRecord: Number(rr.rows[0].n),
    users: Number(u.rows[0].n),
  };
}

async function main() {
  await db.testConnection();
  const dbName = (await pool.query('SELECT current_database() AS db')).rows[0].db;
  step('隔离库断言 current_database()', dbName === 'test_recheck_c_01', `db=${dbName}`);

  await seed();

  const request = require(path.join(SERVER, 'node_modules/supertest'));
  const app = require(path.join(SERVER, 'app'));

  const login = async (username) => {
    const res = await request(app).post('/api/auth/login').send({ username, password: PWD });
    return res;
  };

  // 无 token → 401
  const noauth = await request(app).get('/api/hse/safety-overview/summary');
  step('未鉴权请求 401', noauth.status === 401 || noauth.body?.success === false, `status=${noauth.status}`);

  // grid_inspector 无 hse:overview:view → 403
  const gridRes = await login(`${RUN_ID}_grid`);
  step('grid_inspector 登录成功', Boolean(gridRes.body?.data?.token), `status=${gridRes.status}`);
  const gridToken = gridRes.body?.data?.token;
  if (gridToken) {
    const forb = await request(app).get('/api/hse/safety-overview/summary').set('Authorization', `Bearer ${gridToken}`);
    step('grid_inspector 无权限 403', forb.status === 403, `status=${forb.status} body=${JSON.stringify(forb.body).slice(0, 120)}`);
  } else {
    step('grid_inspector 无权限 403', false, 'grid_inspector 未取到 token');
  }

  // admin 登录
  const adminRes = await login(`${RUN_ID}_admin`);
  const token = adminRes.body?.data?.token;
  step('admin 登录成功', Boolean(token), `status=${adminRes.status}`);
  if (!token) throw new Error('admin 未取到 token: ' + JSON.stringify(adminRes.body).slice(0, 300));

  const res = await request(app).get('/api/hse/safety-overview/summary').set('Authorization', `Bearer ${token}`);
  step('summary HTTP 200 / code 0', res.status === 200 && res.body?.code === 0, `status=${res.status} code=${res.body?.code}`);
  const data = res.body?.data;
  if (!data) throw new Error('summary 无数据: ' + JSON.stringify(res.body).slice(0, 300));

  const hz = data.domains?.hazard;
  step('隐患域 status=ok', hz?.status === 'ok', `status=${hz?.status} source=${hz?.source}`);
  step('source 明确 public.hazards 唯一权威台账', /hazards/.test(hz?.source || ''), `source=${hz?.source}`);

  const c = hz?.cumulative || {};
  step('隐患总量=权威 hazards 6', c.total === EXPECT.total, `total=${c.total} expected=${EXPECT.total}`);
  step('待闭环=5', c.open === EXPECT.open, `open=${c.open}`);
  step('已闭环=1', c.closed === EXPECT.closed, `closed=${c.closed}`);
  step('逾期未闭环=1', c.overdue === EXPECT.overdue, `overdue=${c.overdue}`);
  step('已归属=4', c.orgAttributed === EXPECT.orgAttributed, `orgAttributed=${c.orgAttributed}`);
  step('未归属=2', c.orgUnattributed === EXPECT.orgUnattributed, `orgUnattributed=${c.orgUnattributed}`);

  step('byStatus 四态派生正确', mapEqual(hz?.byStatus, EXPECT.byStatus), `byStatus=${JSON.stringify(hz?.byStatus)}`);
  step('byReviewResult 派生正确', mapEqual(hz?.byReviewResult, EXPECT.byReviewResult), `byReviewResult=${JSON.stringify(hz?.byReviewResult)}`);
  step('byLevel 分级分布正确', mapEqual(hz?.byLevel, EXPECT.byLevel), `byLevel=${JSON.stringify(hz?.byLevel)}`);
  step('本期(2027)新增=2', (hz?.period?.count ?? -1) === EXPECT.period2027, `period=${hz?.period?.count}`);

  // 历史链统计域必须不存在
  step('无 hazardRecord 当前统计域', data.domains?.hazardRecord === undefined, `keys=${Object.keys(data.domains).join(',')}`);
  step('无 rectification 当前统计域', data.domains?.rectification === undefined, `keys=${Object.keys(data.domains).join(',')}`);

  // 响应体中不得出现旧表哨兵特征值（旧表哨兵：5 条 hazard_record / 4 条整改逾期 / 7 条复查）
  const bodyText = JSON.stringify(res.body);
  step('响应不含 hazardRecord 域键', !/hazardRecord/.test(bodyText), 'body 扫描 hazardRecord');
  step('响应不含 rectification 域键', !/"rectification"\s*:/.test(bodyText), 'body 扫描 rectification 域');

  // 库存实测基准（独立 SQL 复核，防服务口径与库内不符）
  const dbTotal = Number((await pool.query(`SELECT count(*) n FROM public.hazards WHERE COALESCE(is_deleted,false)=false`)).rows[0].n);
  step('库内实测 hazards 总数一致', dbTotal === EXPECT.total, `dbTotal=${dbTotal}`);

  await cleanup();
  const resAfter = await residual();
  step('测试后残留=0', resAfter.hazards === 0 && resAfter.hazardRecord === 0 && resAfter.rectification === 0 && resAfter.reviewRecord === 0 && resAfter.users === 0, JSON.stringify(resAfter));

  const pass = results.filter((r) => r.pass).length;
  console.log(`\nAPI E2E SUMMARY: ${pass}/${results.length} PASS`);

  fs.writeFileSync(path.join(LOG_DIR, 'api-e2e-result.json'), JSON.stringify({
    runId: RUN_ID, db: dbName, expect: EXPECT, summary: `${pass}/${results.length}`, results, residual: resAfter,
  }, null, 2));

  await pool.end();
  process.exit(pass === results.length && resAfter.hazards === 0 && resAfter.users === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('FATAL', e);
  try { await cleanup(); } catch (_) {}
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
