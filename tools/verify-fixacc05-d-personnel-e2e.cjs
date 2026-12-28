/**
 * FIX-ACCEPTANCE-05 / D 线 · 人员明细与未培训名单关联数据「真实 dev 库 + 真实 HTTP 服务」验证
 *
 * 证据类型：真实 HTTP 集成测试（非 mock）。断言真实 HTTP 响应、返回数据实际内容、
 *   COUNT、数据库最终状态、越权零泄露、业务请求前后表结构零变化（DDL=0）。
 *
 * 覆盖本轮三个修复端点：
 *   GET /api/training/ledger/personnel-summary/:employeeId/records  （记录自身 dept_id 范围）
 *   GET /api/training/ledger/personnel-summary/:employeeId/untrained （名单内被培训人员 org 范围）
 *   GET /api/training/ledger/personnel-summary                       （untrained CTE 名单范围，C-FIND-02）
 *
 * 守卫（项目红线）：
 *  - require config/db 前硬设 DB_NAME=safety_dashboard_dev；首条 SQL 断言 current_database()，不符 exit(2)；
 *  - 调度器 / WPS 同步关闭；只连 dev 库，生产零接触；
 *  - fixture 全部带 FIXACC05-D- 前缀，结束后软删；不新建用户、不执行 DDL、不读写 Secrets。
 *
 * 前置：后端服务 5877（dev 配置）已启动。
 */
'use strict';
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.NODE_ENV = 'development';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';

const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { createRequire } = require('module');
const serverRequire = createRequire(path.resolve(__dirname, '..', 'server', 'package.json'));
const jwt = serverRequire('jsonwebtoken');
const { pool } = require('../server/config/db');
serverRequire('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

const BASE = process.env.FIXACC05_E2E_BASE || 'http://127.0.0.1:5877';
const API = '/api/training';
const MARK = 'FIXACC05-D-';
// 本轮唯一标识：fixture 写入与清理查询均带 RUN_TAG，避免误判其他批次数据。
const RUN_TAG = `${MARK}${Date.now()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}-`;
const ORG_A = 4;      // 生产管理部（子树=[4]）
const ORG_B = 7;      // 环卫作业中心（子树=7..19）
const EMP_A = 6704;   // org 4 在职员工 / UA 的 employee_id
const EMP_B = 6706;   // org 7 在职员工 / UB 的 employee_id
const USER_A = 1783;  // production / emp 6704
const USER_B = 1785;  // production / emp 6706
const USER_NO_ORG = 1789; // production / emp 11699（无有效在职组织）
const USER_ADMIN = 1;
const MONTH = '2026-12';

const results = [];
let pass = 0;
let schemaBefore = null;
const cleanupEvidence = {};

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: String(detail) });
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

// 从真实 users 行构造 token（鉴权中间件按 id 查库校验 username/role，必须一致）
const USER_INFO = {};
async function loadUsers() {
  const r = await pool.query('SELECT id, username, role FROM users WHERE id = ANY($1::int[])',
    [[USER_A, USER_B, USER_NO_ORG, USER_ADMIN]]);
  r.rows.forEach((u) => { USER_INFO[u.id] = u; });
}
function token(userId) {
  const u = USER_INFO[userId];
  return jwt.sign(
    { id: u.id, username: u.username, role: u.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '2h', jwtid: `fixacc05-d-${u.id}-${Date.now()}` },
  );
}

function req(method, url, t, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (t) headers.Authorization = `Bearer ${t}`;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const up = http.request(new URL(BASE + url), { method, headers }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(buf); } catch (_) { /* CSV/text */ }
        resolve({ status: res.statusCode, body: buf, json });
      });
    });
    up.on('error', reject);
    if (payload) up.write(payload);
    up.end();
  });
}

async function schemaSnapshot() {
  const c = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM information_schema.columns WHERE table_schema=ANY(current_schemas(false))) AS columns,
            (SELECT COUNT(*)::int FROM pg_indexes WHERE schemaname=ANY(current_schemas(false))) AS indexes`,
  );
  return c.rows[0];
}

async function cleanup() {
  // 负控开关（仅用于证明清理断言可检出残留）：跳过实际清理动作，
  // 由 cleanupAndVerify 的 DB 查询判定失败。生产/正常运行时恒不启用。
  if (process.env.FIXACC05_E2E_NEGATIVE_CONTROL === '1') {
    return { skipped: true, reason: 'FIXACC05_E2E_NEGATIVE_CONTROL=1' };
  }
  const rec = await pool.query(
    `UPDATE training_records SET is_deleted=true WHERE remark LIKE $1`,
    [`${MARK}%`],
  );
  const log = await pool.query(
    `DELETE FROM hse_untrained_log WHERE session_ref LIKE $1`,
    [`${MARK}%`],
  );
  return { trainingRecordsSoftDeleted: rec.rowCount, untrainedLogsDeleted: log.rowCount };
}

async function cleanupSnapshot() {
  const rec = await pool.query(
    `SELECT id, remark, is_deleted
       FROM training_records
      WHERE remark LIKE $1
      ORDER BY id`,
    [`${MARK}%`],
  );
  const log = await pool.query(
    `SELECT id, session_ref
       FROM hse_untrained_log
      WHERE session_ref LIKE $1
      ORDER BY id`,
    [`${MARK}%`],
  );
  const runRec = rec.rows.filter((r) => String(r.remark).startsWith(RUN_TAG));
  const runLog = log.rows.filter((r) => String(r.session_ref).startsWith(RUN_TAG));
  return {
    mark: MARK,
    runTag: RUN_TAG,
    trainingRecordsPhysicalRows: rec.rows.length,
    trainingRecordsActiveRows: rec.rows.filter((r) => r.is_deleted !== true).length,
    runTrainingRecordIds: runRec.filter((r) => r.is_deleted !== true).map((r) => r.id),
    untrainedLogRows: log.rows.length,
    runUntrainedLogIds: runLog.map((r) => r.id),
  };
}

async function cleanupAndVerify(stage) {
  const deleted = await cleanup();
  const snapshot = await cleanupSnapshot();
  const out = { stage, deleted, snapshot };
  cleanupEvidence[stage] = out;
  if (snapshot.trainingRecordsActiveRows !== 0 || snapshot.untrainedLogRows !== 0
      || snapshot.runTrainingRecordIds.length !== 0 || snapshot.runUntrainedLogIds.length !== 0) {
    const err = new Error(`${stage} cleanup verification failed: ${JSON.stringify(out)}`);
    err.cleanup = out;
    throw err;
  }
  return out;
}

function writeEvidence(fatal, schemaAfter) {
  const out = process.env.FIXACC05_E2E_OUT || 'fixacc05-d-personnel-e2e-result.json';
  fs.writeFileSync(path.join(__dirname, 'evidence', out), JSON.stringify({
    task: 'FIX-ACCEPTANCE-05 / D 线真实 dev 库 + HTTP 验证',
    generatedAt: new Date().toISOString(),
    pass, total: results.length, results, schemaBefore, schemaAfter: schemaAfter || null,
    cleanupEvidence,
    fatal: fatal || null,
  }, null, 2));
}

(async () => {
  const db = await pool.query('SELECT current_database() AS db');
  if (db.rows[0].db !== 'safety_dashboard_dev') {
    console.error('[FATAL] wrong database:', db.rows[0].db);
    process.exit(2);
  }
  if (!process.env.JWT_SECRET) { console.error('[FATAL] JWT_SECRET 未配置'); process.exit(1); }
  const preCleanup = await cleanupAndVerify('pre-run');
  check('前置清理：DB 查询确认零残留', true, JSON.stringify(preCleanup.snapshot));
  await loadUsers();
  schemaBefore = await schemaSnapshot();

  // ---- fixtures ----
  // training_records：A1(trainer=EMP_A) 有 A 记录(dept_id=4) + B 记录(dept_id=7)；
  //                  B1(trainer=EMP_B) 有 B 记录(dept_id=7)。
  const recs = [
    { trainer: EMP_A, dept: ORG_A, name: 'A1-A组织记录' },
    { trainer: EMP_A, dept: ORG_B, name: 'A1-B组织记录(跨组织)' },
    { trainer: EMP_B, dept: ORG_B, name: 'B1-B组织记录' },
  ];
  const recIds = [];
  for (const r of recs) {
    const ins = await pool.query(
      `INSERT INTO training_records
         (name, trainer_id, trainer_name, employee_id, dept_id, dept_name, training_type, training_date, is_deleted, remark)
       VALUES ($1,$2,$3,$4,$5,$6,'HSE',$7,false,$8) RETURNING id`,
      [r.name, r.trainer, `trainer-${r.trainer}`, EMP_A, r.dept, `dept-${r.dept}`, `${MONTH}-15`, `${RUN_TAG}rec`],
    );
    recIds.push(ins.rows[0].id);
  }
  // hse_untrained_log：A1 名下 A 单位人员 + B 单位人员（跨组织混入）；B1 名下 B 单位人员。
  const untrainedRows = [
    [EMP_A, `trainer-${EMP_A}`, MONTH, EMP_A, 'A1-本单位未培训', `dept-${ORG_A}`],
    [EMP_A, `trainer-${EMP_A}`, MONTH, EMP_B, 'B1-跨组织未培训', `dept-${ORG_B}`],
    [EMP_B, `trainer-${EMP_B}`, MONTH, EMP_B, 'B1-本单位未培训', `dept-${ORG_B}`],
  ];
  const untrainedIds = [];
  for (const r of untrainedRows) {
    const ins = await pool.query(
      `INSERT INTO hse_untrained_log
         (trainer_id, trainer_name, month, employee_id, name, dept_name, status, record_type, session_ref)
       VALUES ($1,$2,$3,$4,$5,$6,'inpost','fixture',$7) RETURNING id`,
      [...r, `${RUN_TAG}log`],
    );
    untrainedIds.push(ins.rows[0].id);
  }
  check('fixture 就绪', true, `training_records=${recIds.length} 条；hse_untrained_log=${untrainedIds.length} 条；runTag=${RUN_TAG}`);

  const tA = token(USER_A), tB = token(USER_B), tNoOrg = token(USER_NO_ORG), tAdmin = token(USER_ADMIN);

  // ===== 1) getPersonnelRecords =====
  const recPath = (emp) => `${API}/ledger/personnel-summary/${emp}/records?month=${MONTH}&page=1&pageSize=20`;
  const rUA = await req('GET', recPath(EMP_A), tA);
  const listA = (rUA.json && rUA.json.data && rUA.json.data.list) || [];
  const totalA = rUA.json && rUA.json.data && rUA.json.data.total;
  check('1 UA 查 A1 明细：200', rUA.status === 200 && rUA.json && rUA.json.code === 0, `status=${rUA.status} code=${rUA.json && rUA.json.code}`);
  check('2 UA 明细含本单位 A 记录', listA.some((x) => String(x.name).includes('A组织记录')), `list=${listA.map((x) => x.name).join('|')}`);
  check('3 UA 明细不含 A1 名下 B 单位记录（零泄露）', !listA.some((x) => String(x.name).includes('B组织记录')), `list=${listA.map((x) => x.name).join('|')}`);
  check('4 COUNT 不统计跨组织记录', totalA === 1, `total=${totalA}（应为 1）`);

  const rUB = await req('GET', recPath(EMP_B), tB);
  const listB = (rUB.json && rUB.json.data && rUB.json.data.list) || [];
  check('5 UB 查 B1 明细：200 且本单位可见', rUB.status === 200 && listB.some((x) => String(x.name).includes('B1-B组织记录')), `status=${rUB.status} list=${listB.length}`);

  const rGuess = await req('GET', recPath(EMP_B), tA);
  check('6 UA 猜 B1 员工 ID：403', rGuess.status === 403, `status=${rGuess.status}`);

  const rGuess2 = await req('GET', recPath(EMP_A), tB);
  check('7 UB 猜 A1 员工 ID：403', rGuess2.status === 403, `status=${rGuess2.status}`);

  const rNoOrg = await req('GET', recPath(EMP_A), tNoOrg);
  check('8 无组织用户拒绝（fail-closed）', rNoOrg.status === 403 || rNoOrg.status === 503, `status=${rNoOrg.status}`);

  const rNoLogin = await req('GET', recPath(EMP_A), null);
  check('9 无登录态拒绝', rNoLogin.status === 401 || rNoLogin.status === 403, `status=${rNoLogin.status}`);

  // 分页/换月不能绕过
  const rPage = await req('GET', `${API}/ledger/personnel-summary/${EMP_A}/records?month=${MONTH}&page=2&pageSize=1`, tA);
  const listPage = (rPage.json && rPage.json.data && rPage.json.data.list) || [];
  check('10 分页切换不绕过范围', !listPage.some((x) => String(x.name).includes('B组织记录')), `page2 list=${listPage.length}`);

  // ===== 2) getUntrained =====
  const untPath = (emp) => `${API}/ledger/personnel-summary/${emp}/untrained?month=${MONTH}`;
  const uUA = await req('GET', untPath(EMP_A), tA);
  const uListA = (uUA.json && uUA.json.data && uUA.json.data.list) || [];
  check('11 UA 未培训名单含本单位人员', uUA.status === 200 && uListA.some((x) => String(x.employeeId) === String(EMP_A)), `status=${uUA.status} list=${JSON.stringify(uListA.map((x) => x.employeeId))}`);
  check('12 UA 未培训名单不含 B 单位人员（零泄露）', !uListA.some((x) => String(x.employeeId) === String(EMP_B)), `list=${JSON.stringify(uListA.map((x) => x.employeeId))}`);
  check('13 未培训名单 total 与列表同源', uUA.json && uUA.json.data && uUA.json.data.total === uListA.length, `total=${uUA.json && uUA.json.data && uUA.json.data.total} list=${uListA.length}`);

  // ===== 3) personnel-summary CTE（C-FIND-02）=====
  const psUA = await req('GET', `${API}/ledger/personnel-summary?month=${MONTH}`, tA);
  const psBody = JSON.stringify(psUA.json || {});
  check('14 UA 月度汇总：200', psUA.status === 200 && psUA.json && psUA.json.code === 0, `status=${psUA.status}`);
  check('15 月度汇总不泄露 B 单位未培训人员姓名', !psBody.includes('B1-跨组织未培训'), `含B姓名=${psBody.includes('B1-跨组织未培训')}`);
  const svcSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'services', 'trainingLedgerService.js'), 'utf8');
  const csvSqlContract = svcSrc.includes("const untrainedScoped = scopeClauseFor(scope, 'org_unit_id', 2, 'ea.')")
    && svcSrc.includes('WHERE ea.employee_id = u.employee_id');
  check('16 汇总 CSV 导出 service SQL 同源（静态核对，非 HTTP）', csvSqlContract,
    'exportPersonnelSummary 共用 loadPersonnelSummary 的 untrained CTE；真实 CSV HTTP 见 A 线专项，不在此处宣称');

  // admin 全量（非受限，保持既有口径）
  const rAdmin = await req('GET', recPath(EMP_A), tAdmin);
  const listAdmin = (rAdmin.json && rAdmin.json.data && rAdmin.json.data.list) || [];
  check('17 admin 全量可见（非受限口径不变）', listAdmin.some((x) => String(x.name).includes('B组织记录')), `list=${listAdmin.length}`);

  // ===== 数据库最终状态 + 结构快照 =====
  const after = await schemaSnapshot();
  check('18 业务请求前后表结构零变化（DDL=0）',
    after.columns === schemaBefore.columns && after.indexes === schemaBefore.indexes,
    `before=${JSON.stringify(schemaBefore)} after=${JSON.stringify(after)}`);
  const finalA = await pool.query(`SELECT COUNT(*)::int AS c FROM training_records WHERE remark LIKE $1 AND is_deleted=false`, [`${MARK}%`]);
  check('19 越权查询零写入（fixture 数未变）', finalA.rows[0].c === recIds.length, `fixture=${finalA.rows[0].c}（应为 ${recIds.length}）`);

  const postCleanup = await cleanupAndVerify('post-run');
  check('20 fixture 清理：DB 主键/唯一标识查询确认零残留', true, JSON.stringify(postCleanup.snapshot));

  writeEvidence(null, after);
  console.log(`\n===== 汇总：${pass}/${results.length} PASS =====`);
  await pool.end();
  process.exit(pass === results.length ? 0 : 1);
})().catch(async (e) => {
  console.error('ERR', e && e.message);
  let cleanupErr = null;
  try { await cleanupAndVerify('error-path'); } catch (ce) { cleanupErr = ce && ce.cleanup ? ce.cleanup : String(ce && ce.message); }
  check('异常路径 fixture 清理已执行并核验', !cleanupErr, cleanupErr ? JSON.stringify(cleanupErr) : 'cleanup verified');
  writeEvidence(e && e.stack ? e.stack : String(e && e.message), null);
  try { await pool.end(); } catch (_) { /* ignore pool close noise */ }
  process.exit(1);
});
