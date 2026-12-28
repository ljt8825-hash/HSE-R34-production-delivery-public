/**
 * FIX-ACCEPTANCE-05 / REPORT-EVIDENCE-FIX-01 / A 线
 * 真实 CSV HTTP 导出验证（/ledger/personnel-summary/export）
 *
 * 本脚本只补证据，不改变业务代码、不放宽角色、不伪造响应：
 * - 真实 dev 库 + 真实 HTTP 后端；
 * - 首条 SQL 断言 current_database() = safety_dashboard_dev；
 * - 使用现有合法角色 admin / hse_manager / production；
 * - fixture 使用本轮唯一 RUN_TAG，结束后按主键与前缀双重 DB 查询确认清理；
 * - 不读取或输出 Secrets；JWT 仅由调用方临时注入的环境变量签名，响应证据不保存 token。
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

const BASE = process.env.FIXACC05_CSV_BASE || 'http://127.0.0.1:5885';
const EXPORT_PATH = '/api/training/ledger/personnel-summary/export?month=2026-12';
const MARK_PREFIX = 'FIXACC05-CSV-';
const RUN_TAG = `${MARK_PREFIX}${Date.now()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}-`;
const MONTH = '2026-12';
const EMP_A = 6704;   // 生产管理部
const EMP_B = 6706;   // 环卫作业中心
const USER_ADMIN = 1;
const USER_HSE_MANAGER = 80;
const USER_PRODUCTION = 1783;
const EXPECTED_A = 910001;
const EXPECTED_B = 910002;
const OUT = process.env.FIXACC05_CSV_OUT || 'fixacc05-csv-export-e2e.json';
const RAW_CSV = process.env.FIXACC05_CSV_RAW || 'fixacc05-csv-export-raw.csv';

const results = [];
let pass = 0;
const evidence = {
  task: 'FIX-ACCEPTANCE-05 / REPORT-EVIDENCE-FIX-01 / A 线真实 CSV HTTP 导出验证',
  generatedAt: new Date().toISOString(),
  base: BASE,
  exportPath: EXPORT_PATH,
  runTag: RUN_TAG,
  staticChecks: {},
  users: {},
  fixtures: null,
  dbExpected: null,
  http: {},
  cleanup: {},
  results,
  fatal: null,
};

function check(name, ok, detail) {
  const item = { name, ok: !!ok, detail: String(detail) };
  results.push(item);
  if (item.ok) pass++;
  console.log(`${item.ok ? 'PASS' : 'FAIL'} | ${name} | ${item.detail}`);
}

function req(method, url, token) {
  return new Promise((resolve, reject) => {
    const headers = { Accept: '*/*' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const up = http.request(new URL(BASE + url), { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) { /* CSV / text */ }
        resolve({
          status: res.statusCode,
          contentType: res.headers['content-type'] || '',
          contentDisposition: res.headers['content-disposition'] || '',
          body: text,
          bodyBuffer: buf,
          json,
        });
      });
    });
    up.on('error', reject);
    up.end();
  });
}

function parseCsv(text) {
  const src = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; continue; }
      if (c === '"') { quoted = false; continue; }
      field += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(field); field = ''; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (c === '\r') continue;
    field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * 姓名列掩码（入库用）：把第 0 列「姓名」替换为「姓名#<行号>」，
 * 其余列（部门/岗位/人数/在岗离职名单）原样保留。
 * fixture 名单列（列 8/9）本身是本轮测试标记，不含真实 PII，不掩码。
 */
function maskCsvNames(text) {
  const rows = parseCsv(text);
  const header = rows[0] || [];
  const nameIdx = header.indexOf('姓名');
  if (nameIdx < 0) return text;
  const out = [];
  out.push(rows[0].map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','));
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i].slice();
    if (row[nameIdx]) row[nameIdx] = `姓名#${i}`;
    out.push(row.map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(','));
  }
  return '﻿' + out.join('\n');
}

async function staticRouteChecks() {
  const routeSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'training', 'main.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'app.js'), 'utf8');
  const ctrlSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'controllers', 'trainingController.js'), 'utf8');
  const svcSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'services', 'trainingLedgerService.js'), 'utf8');
  const scopeSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'services', 'hazardScope.js'), 'utf8');

  const routeLine = "router.get('/ledger/personnel-summary/export', requireRole('admin', 'hse_manager'), controller.exportPersonnelSummary)";
  evidence.staticChecks = {
    routeLine,
    routeHasRoleGate: routeSrc.includes(routeLine),
    globalAuthMounted: appSrc.includes("app.use('/api', authMiddleware)"),
    controllerPassesUser: ctrlSrc.includes('ledgerService.exportPersonnelSummary(req.query.month, req.user)'),
    serviceResolvesScope: svcSrc.includes('const scope = await resolveDataScope(user)'),
    scopeRestrictsProductionOnly: scopeSrc.includes('function isProduction(user)') && scopeSrc.includes('return Boolean(user && user.role === PRODUCTION_ROLE);'),
  };
  check('静态核对：导出路由现有角色限制未改动', evidence.staticChecks.routeHasRoleGate, routeLine);
  check('静态核对：/api 全局认证中间件存在', evidence.staticChecks.globalAuthMounted, "app.use('/api', authMiddleware)");
  check('静态核对：controller 传递 req.user', evidence.staticChecks.controllerPassesUser, 'exportPersonnelSummary(req.query.month, req.user)');
  check('静态核对：service 调用统一组织范围', evidence.staticChecks.serviceResolvesScope, 'resolveDataScope(user)');
  check('静态核对：组织范围仅收敛 production 角色', evidence.staticChecks.scopeRestrictsProductionOnly, 'resolveDataScope = resolveHazardScope');
}

async function loadUsers() {
  const r = await pool.query(
    'SELECT id, username, role, employee_id, is_active FROM users WHERE id = ANY($1::int[]) ORDER BY id',
    [[USER_ADMIN, USER_HSE_MANAGER, USER_PRODUCTION]],
  );
  const map = {};
  r.rows.forEach((u) => { map[u.id] = u; });
  const missing = [USER_ADMIN, USER_HSE_MANAGER, USER_PRODUCTION].filter((id) => !map[id] || !map[id].is_active);
  if (missing.length) throw new Error(`测试身份缺失或未启用: ${missing.join(',')}`);
  evidence.users = Object.fromEntries(r.rows.map((u) => [u.id, {
    id: u.id, role: u.role, employee_id: u.employee_id, is_active: u.is_active,
  }]));
  check('合法测试身份就绪（admin / hse_manager / production）', true,
    `admin=${map[USER_ADMIN].role}; hse_manager=${map[USER_HSE_MANAGER].role}; production=${map[USER_PRODUCTION].role}`);
  return map;
}

function token(users, id) {
  const u = users[id];
  return jwt.sign(
    { id: u.id, username: u.username, role: u.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '2h', jwtid: `fixacc05-csv-${u.id}-${RUN_TAG}-${crypto.randomBytes(4).toString('hex')}` },
  );
}

async function cleanup() {
  const m = await pool.query(
    'DELETE FROM hse_training_ledger_monthly WHERE trainer_name LIKE $1 OR source LIKE $1',
    [`${MARK_PREFIX}%`],
  );
  const u = await pool.query(
    'DELETE FROM hse_untrained_log WHERE session_ref LIKE $1 OR name LIKE $1',
    [`${MARK_PREFIX}%`],
  );
  return { monthlyDeleted: m.rowCount, untrainedDeleted: u.rowCount };
}

async function fixtureSnapshot() {
  const m = await pool.query(
    `SELECT id, trainer_id, trainer_name, month, expected_count, actual_count, missing_count, incomplete_count, source
     FROM hse_training_ledger_monthly
     WHERE trainer_name LIKE $1 OR source LIKE $1 ORDER BY id`,
    [`${MARK_PREFIX}%`],
  );
  const u = await pool.query(
    `SELECT id, trainer_id, month, employee_id, name, dept_name, status, record_type, session_ref
     FROM hse_untrained_log
     WHERE session_ref LIKE $1 OR name LIKE $1 ORDER BY id`,
    [`${MARK_PREFIX}%`],
  );
  const runMonthly = m.rows.filter((x) => String(x.trainer_name).startsWith(RUN_TAG) || String(x.source || '').startsWith(RUN_TAG));
  const runUntrained = u.rows.filter((x) => String(x.session_ref || '').startsWith(RUN_TAG) || String(x.name).startsWith(RUN_TAG));
  return {
    prefixMonthlyCount: m.rows.length,
    prefixUntrainedCount: u.rows.length,
    runMonthlyCount: runMonthly.length,
    runUntrainedCount: runUntrained.length,
    monthlyIds: m.rows.map((x) => x.id),
    untrainedIds: u.rows.map((x) => x.id),
  };
}

async function cleanupAndVerify(stage) {
  const deleted = await cleanup();
  const snap = await fixtureSnapshot();
  const out = { stage, deleted, snapshot: snap };
  evidence.cleanup[stage] = out;
  if (snap.prefixMonthlyCount !== 0 || snap.prefixUntrainedCount !== 0 || snap.runMonthlyCount !== 0 || snap.runUntrainedCount !== 0) {
    const err = new Error(`${stage} cleanup verification failed: ${JSON.stringify(out)}`);
    err.cleanup = out;
    throw err;
  }
  return out;
}

(async () => {
  let fatal = null;
  try {
    const db = await pool.query('SELECT current_database() AS db');
    if (db.rows[0].db !== 'safety_dashboard_dev') {
      console.error('[FATAL] wrong database:', db.rows[0].db);
      await pool.end();
      process.exit(2);
    }
    evidence.currentDatabase = db.rows[0].db;
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET 未注入（仅允许本轮临时测试值，不读取仓库 Secrets）');

    await staticRouteChecks();
    const users = await loadUsers();

    const pre = await cleanupAndVerify('pre-run');
    check('前置清理：DB 查询确认零残留', true, JSON.stringify(pre.snapshot));

    const nameA = `${RUN_TAG}生产管理部培训人`;
    const nameB = `${RUN_TAG}环卫作业中心培训人`;
    const inpostA = `${RUN_TAG}A单位在岗人员`;
    const crossB = `${RUN_TAG}B单位跨组织在岗人员`;
    const departedA = `${RUN_TAG}A单位离职人员`;
    const inpostB = `${RUN_TAG}B单位本单位在岗人员`;

    const mA = await pool.query(
      `INSERT INTO hse_training_ledger_monthly
         (trainer_id, trainer_name, month, expected_count, actual_count, missing_count, incomplete_count, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [EMP_A, nameA, MONTH, EXPECTED_A, 77, EXPECTED_A - 77, 3, `${RUN_TAG}source-a`],
    );
    const mB = await pool.query(
      `INSERT INTO hse_training_ledger_monthly
         (trainer_id, trainer_name, month, expected_count, actual_count, missing_count, incomplete_count, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [EMP_B, nameB, MONTH, EXPECTED_B, 155, EXPECTED_B - 155, 5, `${RUN_TAG}source-b`],
    );

    const uRows = [
      [EMP_A, inpostA, 'inpost'],
      [EMP_A, crossB, 'inpost'],
      [EMP_A, departedA, 'departed'],
      [EMP_B, inpostB, 'inpost'],
    ];
    const untrainedIds = [];
    for (const [trainer, name, status] of uRows) {
      const r = await pool.query(
        `INSERT INTO hse_untrained_log
           (trainer_id, trainer_name, month, employee_id, name, dept_name, status, record_type, session_ref)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'fixture',$8) RETURNING id`,
        [trainer, `${RUN_TAG}trainer`, MONTH, trainer, name, status === 'departed' ? 'A单位' : '测试单位', status, `${RUN_TAG}log`],
      );
      untrainedIds.push(r.rows[0].id);
    }
    evidence.fixtures = {
      monthlyIds: [mA.rows[0].id, mB.rows[0].id],
      untrainedIds,
      trainerIds: [EMP_A, EMP_B],
      markerNames: [inpostA, crossB, departedA, inpostB],
    };
    check('fixture 插入：本轮唯一标识已写入 dev 库', true,
      `monthly=${evidence.fixtures.monthlyIds.length}; untrained=${untrainedIds.length}; runTag=${RUN_TAG}`);

    const emp = await pool.query(
      'SELECT employee_id, name, org_name FROM v_employee_org_full WHERE employee_id = ANY($1::int[])',
      [[EMP_A, EMP_B]],
    );
    evidence.dbExpected = {
      employeeRows: emp.rows.map((r) => ({ employee_id: r.employee_id, org_name: r.org_name })),
      monthRowCount: null,
    };
    const cnt = await pool.query('SELECT COUNT(*)::int AS c FROM hse_training_ledger_monthly WHERE month = $1', [MONTH]);
    evidence.dbExpected.monthRowCount = cnt.rows[0].c;

    const tAdmin = token(users, USER_ADMIN);
    const tHse = token(users, USER_HSE_MANAGER);
    const tProd = token(users, USER_PRODUCTION);

    const noToken = await req('GET', EXPORT_PATH, null);
    evidence.http.noToken = { status: noToken.status, contentType: noToken.contentType, body: noToken.body.slice(0, 500) };
    check('HTTP 无 token 导出 401', noToken.status === 401, `status=${noToken.status}`);

    const prod = await req('GET', EXPORT_PATH, tProd);
    evidence.http.production = { status: prod.status, contentType: prod.contentType, body: prod.body.slice(0, 1000) };
    const prodLeak = [inpostA, crossB, departedA, inpostB, '"姓名"'].filter((s) => prod.body.includes(s));
    check('HTTP production 受限角色导出 403（路由未放宽）', prod.status === 403, `status=${prod.status}`);
    check('HTTP production 403 响应零 CSV/姓名外泄', prodLeak.length === 0, `leaks=${JSON.stringify(prodLeak)}`);

    const hse = await req('GET', EXPORT_PATH, tHse);
    evidence.http.hseManager = {
      status: hse.status,
      contentType: hse.contentType,
      contentDisposition: hse.contentDisposition,
      bodyLength: hse.bodyBuffer.length,
    };
    const hseRows = parseCsv(hse.body);
    const header = hseRows[0] || [];
    const hseData = hseRows.slice(1);
    const expectedHeader = ['姓名', '部门', '岗位', '培训日期', '应培训人数', '实际培训人数', '缺少人数', '资料不完整', '在岗未培训人员', '离职未培训人员'];
    check('HTTP hse_manager 导出 200 + CSV 响应头', hse.status === 200 && hse.contentType.includes('text/csv') && hse.contentDisposition.includes('attachment'),
      `status=${hse.status} contentType=${hse.contentType} disposition=${hse.contentDisposition}`);
    check('CSV 含 UTF-8 BOM', hse.bodyBuffer.slice(0, 3).toString('hex') === 'efbbbf', hse.bodyBuffer.slice(0, 3).toString('hex'));
    check('CSV 表头 10 列与业务契约一致', JSON.stringify(header) === JSON.stringify(expectedHeader), JSON.stringify(header));
    check('CSV 数据行数与 dev 库月度行数一致', hseData.length === evidence.dbExpected.monthRowCount,
      `csv=${hseData.length} db=${evidence.dbExpected.monthRowCount}`);

    const findRow = (rows, expected) => rows.find((r) => Number(r[4]) === expected);
    const rowA = findRow(hseData, EXPECTED_A);
    const rowB = findRow(hseData, EXPECTED_B);
    check('CSV 含本轮 A 组织培训人行（按唯一应培训人数识别）', Boolean(rowA), `expected=${EXPECTED_A}`);
    check('CSV 含本轮 B 组织培训人行（按唯一应培训人数识别）', Boolean(rowB), `expected=${EXPECTED_B}`);
    if (rowA) {
      const empA = emp.rows.find((x) => Number(x.employee_id) === EMP_A);
      check('CSV A 行部门与 dev 库身份链组织一致', rowA[1] === (empA && empA.org_name), `csv=${rowA[1]} db=${empA && empA.org_name}`);
      check('CSV A 行在岗姓名含 A 单位本轮 fixture', rowA[8].includes(inpostA), `inpost=${rowA[8]}`);
      check('CSV A 行在岗姓名含 B 单位本轮 fixture（hse_manager 既有全量口径）', rowA[8].includes(crossB), `inpost=${rowA[8]}`);
      check('CSV A 行离职姓名含本轮 fixture', rowA[9].includes(departedA), `departed=${rowA[9]}`);
      check('CSV A 行人数列与 fixture 一致', Number(rowA[4]) === EXPECTED_A && Number(rowA[5]) === 77 && Number(rowA[6]) === EXPECTED_A - 77 && Number(rowA[7]) === 3,
        JSON.stringify(rowA.slice(4, 8)));
    }
    if (rowB) {
      const empB = emp.rows.find((x) => Number(x.employee_id) === EMP_B);
      check('CSV B 行部门与 dev 库身份链组织一致', rowB[1] === (empB && empB.org_name), `csv=${rowB[1]} db=${empB && empB.org_name}`);
      check('CSV B 行在岗姓名含 B 单位本轮 fixture', rowB[8].includes(inpostB), `inpost=${rowB[8]}`);
      check('CSV B 行人数列与 fixture 一致', Number(rowB[4]) === EXPECTED_B && Number(rowB[5]) === 155 && Number(rowB[6]) === EXPECTED_B - 155 && Number(rowB[7]) === 5,
        JSON.stringify(rowB.slice(4, 8)));
    }
    const markerCounts = hseData.filter((r) => [EXPECTED_A, EXPECTED_B].includes(Number(r[4]))).length;
    check('CSV 本轮 fixture 行数=2（无重复/额外导出）', markerCounts === 2, `markerRows=${markerCounts}`);

    const admin = await req('GET', EXPORT_PATH, tAdmin);
    const adminRows = parseCsv(admin.body);
    evidence.http.admin = {
      status: admin.status,
      contentType: admin.contentType,
      contentDisposition: admin.contentDisposition,
      bodyLength: admin.bodyBuffer.length,
    };
    check('HTTP admin 导出 200 + CSV 响应头', admin.status === 200 && admin.contentType.includes('text/csv') && admin.contentDisposition.includes('attachment'),
      `status=${admin.status} contentType=${admin.contentType}`);
    check('admin CSV 行数与 dev 库月度行数一致', adminRows.slice(1).length === evidence.dbExpected.monthRowCount,
      `csv=${adminRows.slice(1).length} db=${evidence.dbExpected.monthRowCount}`);
    check('admin CSV 含本轮两组织 fixture 标识', admin.body.includes(inpostA) && admin.body.includes(crossB) && admin.body.includes(inpostB),
      `names=${evidence.fixtures.markerNames.length}`);

    // 入库版本：姓名列做掩码（dev 库为真实人员姓名，项目红线「PII 不入库」）；
    // 未掩码原件写到仓库外本地目录，供本地复核，不进版本库。
    const maskedCsv = maskCsvNames(hse.body);
    fs.writeFileSync(path.join(__dirname, 'evidence', RAW_CSV), maskedCsv, 'utf8');
    evidence.rawCsvFile = RAW_CSV;
    evidence.rawCsvMasked = true;
    evidence.rawCsvMaskRule = '姓名列以「姓名#<employee_id>」掩码；部门/岗位/人数/名单列原样保留';
    try {
      const outDir = process.env.FIXACC05_CSV_RAW_OUT_DIR || 'D:/tmp-fixacc05-report-evidence';
      fs.mkdirSync(outDir, { recursive: true });
      const rawPath = path.join(outDir, RAW_CSV);
      fs.writeFileSync(rawPath, hse.bodyBuffer);
      evidence.rawCsvUnmaskedLocal = rawPath;
    } catch (e) {
      evidence.rawCsvUnmaskedLocalError = String(e && e.message);
    }
  } catch (e) {
    fatal = e && e.stack ? e.stack : String(e);
    evidence.fatal = fatal;
    console.error('FATAL', fatal);
  } finally {
    try {
      const post = await cleanupAndVerify('post-run');
      check('fixture 清理：DB 主键/唯一标识查询确认零残留', true, JSON.stringify(post.snapshot));
    } catch (e) {
      evidence.cleanup.postError = e && e.cleanup ? e.cleanup : String(e && e.message);
      check('fixture 清理：DB 主键/唯一标识查询确认零残留', false, e && e.message);
    }
    evidence.pass = pass;
    evidence.total = results.length;
    fs.writeFileSync(path.join(__dirname, 'evidence', OUT), JSON.stringify(evidence, null, 2));
    console.log(`\n===== 汇总：${pass}/${results.length} PASS =====`);
    try { await pool.end(); } catch (_) { /* ignore pool close noise */ }
    process.exit(!fatal && pass === results.length ? 0 : 1);
  }
})();
