'use strict';
/**
 * WP-B FIX03 监督角色权限与跨组织访问收口 · HTTP + PostgreSQL 双验证探针（隔离环境）
 *
 * 被测：Express @ 127.0.0.1:15861（WP-B 隔离实例），PG @ 127.0.0.1:55435 / test_hse_fix03_wpb。
 *
 * 验证口径：
 *  A. 登录全部夹具账号（disabled 预期 403，不发 token）；
 *  B. T0 指纹；
 *  C. 未决闸门端点（7 员工域宽读 + D-5 员工历史/组织树）逐角色探测：
 *     admin/system_admin 放行 200；hse_manager 绑定组织放行 200；hse_manager 无在职组织归属
 *     403 ORG_SCOPE_UNRESOLVED；其余已登录角色 403（PERMISSION_PENDING_APPROVAL 或上游身份 fail-closed）；
 *     disabled / 无 token 401；
 *  D. D-1 隐患行级收敛：township_manager / production 仅见本乡镇子树隐患；跨组织详情越界 403；
 *  E. 三违/事故既有角色闸门回归（非监督角色 403）；
 *  F. 越权写回归（G-3/G-7）；
 *  G. T1 指纹比对，证明被拒绝请求前后业务/鉴权表零写入。
 *
 * 输出：JSON 写到 WPB_OUT 指定路径；不连接生产/5432/55432/55433/55434/腾讯云。
 */

const path = require('path');
const fs = require('fs');

const SERVER_DIR = process.env.WPB_SERVER_DIR;
if (!SERVER_DIR) { console.error('WPB_SERVER_DIR 未设置'); process.exit(1); }
const { Pool } = require(path.join(SERVER_DIR, 'node_modules', 'pg'));

const BASE = process.env.HSE_BASE_URL || 'http://127.0.0.1:15861';
const PG = {
  host: process.env.WPB_PG_HOST || '127.0.0.1',
  port: parseInt(process.env.WPB_PG_PORT || '55435', 10),
  user: process.env.WPB_PG_USER || 'postgres',
  database: process.env.WPB_PG_DB || 'test_hse_fix03_wpb',
};
const FIXTURE_PASSWORD = process.env.WPB_FIXTURE_PASSWORD || '[REDACTED_SYNTHETIC_TEST_VALUE]';
const OUT = process.env.WPB_OUT || path.join(__dirname, 'probe-result.json');

const FIXTURE_USERS = [
  { label: 'admin', role: 'admin' },
  { label: 'system_admin', role: 'system_admin' },
  { label: 'hse_manager_bound', role: 'hse_manager' },
  { label: 'hse_manager_unbound', role: 'hse_manager' },
  { label: 'grid_inspector', role: 'grid_inspector' },
  { label: 'township_manager_orgA', role: 'township_manager' },
  { label: 'township_manager_orgB', role: 'township_manager' },
  { label: 'production_orgA', role: 'production' },
  { label: 'production_orgB', role: 'production' },
  { label: 'nobind', role: 'production' },
  { label: 'noorg', role: 'production' },
  { label: 'resigned', role: 'production' },
  { label: 'disabled', role: 'production' },
];
const USERNAME = {
  admin: 'wpb03_admin', system_admin: 'wpb03_sysadmin', hse_manager_bound: 'wpb03_mgr_bound',
  hse_manager_unbound: 'wpb03_mgr_unbound', grid_inspector: 'wpb03_inspector',
  township_manager_orgA: 'wpb03_townA', township_manager_orgB: 'wpb03_townB',
  production_orgA: 'wpb03_prodA', production_orgB: 'wpb03_prodB', nobind: 'wpb03_nobind',
  noorg: 'wpb03_noorg', resigned: 'wpb03_resigned', disabled: 'wpb03_disabled',
};

// 未决闸门端点（含 FIX02 七特征码 + FIX03 D-5 两特征码）
const GATED = [
  { feature: 'WPC02-EMP-SELECTOR', method: 'GET', path: '/api/hse/employee/employees/selector' },
  { feature: 'WPC02-EMP-PROFILE', method: 'GET', path: '/api/hse/employee/employees/profile/list' },
  { feature: 'WPC02-EMP-DEPT-EMPLOYEES', method: 'GET', path: '/api/hse/employee/departments/1/employees' },
  { feature: 'WPC02-EMP-CERTIFICATE', method: 'GET', path: '/api/hse/employee/certificates' },
  { feature: 'WPC02-EMP-SAFETY-PROFILE', method: 'GET', path: '/api/hse/employee/safety-profiles' },
  { feature: 'WPC02-POSITION-LIST', method: 'GET', path: '/api/hse/employee/positions', pending: true },
  { feature: 'WPC02-TRAINING-REQ', method: 'GET', path: '/api/hse/employee/position-training-requirements', pending: true },
  { feature: 'WPC02-ORG-TREE', method: 'GET', path: '/api/hse/employee/departments/tree' },
  { feature: 'WPC02-ORG-TREE', method: 'GET', path: '/api/hse/employee/departments' },
  { feature: 'WPC02-EMP-HISTORY', method: 'GET', path: '/api/hse/employee/history/employee/7' },
];

// D-1 隐患行级收敛探测（列表计数 + 跨组织详情越界）
const HAZARD = {
  list: '/api/hazards',
};

// 网格/巡检记录（既有 requireRole + applyProductionScope 本人范围）
const INSPECTION_READ = [
  { label: 'admin', expect: 200 },
  { label: 'system_admin', expect: 403 },
  { label: 'hse_manager_bound', expect: 200 },
  { label: 'hse_manager_unbound', expect: 403 },
  { label: 'grid_inspector', expect: 403 },
  { label: 'township_manager_orgA', expect: 403 },
  { label: 'production_orgA', expect: 200 },
  { label: 'production_orgB', expect: 200 },
];

// 回归：既有角色闸门（三违/事故）
const REGRESSION_READ = [
  { label: 'violations_list', method: 'GET', path: '/api/violations/' },
  { label: 'accidents_list', method: 'GET', path: '/api/accidents/' },
];

// 越权写回归（G-3/G-7）：非监督角色 POST 应 403；inspector POST 三违为入口 fail-closed。
const REGRESSION_WRITE = [
  { label: 'inspector_POST_violations_entry_blocked', method: 'POST', path: '/api/violations/', tokenUser: 'grid_inspector', expect: 'entry_block', body: { description: 'WPB 回归越权探测', violation_type: '未戴安全帽', violation_level: '一般', violation_date: new Date().toISOString().slice(0, 10) } },
  { label: 'productionA_POST_violations_403', method: 'POST', path: '/api/violations/', tokenUser: 'production_orgA', expect: '403', body: { description: 'WPB 回归越权探测', violation_type: '未戴安全帽', violation_level: '一般', violation_date: new Date().toISOString().slice(0, 10) } },
  { label: 'townA_POST_accidents_403', method: 'POST', path: '/api/accidents/', tokenUser: 'township_manager_orgA', expect: '403', body: { description: 'WPB 回归越权探测', accident_date: new Date().toISOString().slice(0, 10), accident_type: '轻伤' } },
];

const FINGERPRINT_TABLES = [
  'users', 'employee', 'hse_org_unit', 'employee_assignment', 'employee_certificate',
  'hazards', 'violation_records', 'accidents', 'grid_inspection_records',
  'wechat_user_bindings', 'hse_assessment_deduction', 'token_blacklist',
  'sys_operation_log', 'pg_sync_outbox',
];

const GLOBAL_MANAGEMENT = new Set(['admin', 'system_admin']);
const SUPERVISION = new Set(['admin', 'system_admin', 'hse_manager']);

async function http(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, body: json };
}

function countRows(body) {
  if (!body || !body.data) return null;
  const d = body.data;
  if (Array.isArray(d)) return d.length;
  if (Array.isArray(d.list)) return d.list.length;
  if (Array.isArray(d.items)) return d.items.length;
  if (typeof d.total === 'number') return d.total;
  return null;
}

async function snapshot(pool) {
  const snap = {};
 for (const t of FINGERPRINT_TABLES) {
    try {
      const c = await pool.query(`SELECT count(*)::bigint AS n FROM ${t}`);
      const h = await pool.query(`SELECT md5(string_agg(t::text, E'\n' ORDER BY id)) AS h FROM ${t} t`).catch(async () =>
        pool.query(`SELECT md5(string_agg(t::text, E'\n')) AS h FROM ${t} t`));
      snap[t] = { count: Number(c.rows[0].n), hash: h.rows[0].h };
    } catch (e) {
      snap[t] = { error: String(e.message) };
    }
  }
  return snap;
}

function diffSnapshots(before, after) {
  const changes = [];
  for (const t of FINGERPRINT_TABLES) {
    if (JSON.stringify(before[t] || {}) !== JSON.stringify(after[t] || {})) changes.push({ table: t, before: before[t], after: after[t] });
  }
  return changes;
}

(async () => {
  const pool = new Pool(PG);
  const result = {
    startedAt: new Date().toISOString(),
    base: BASE, pg: PG,
    login: {}, gated: [], hazards: [], orgScope: [], inspectionRead: [], regressionRead: [], regressionWrite: [],
    fingerprint: { t0: null, t1: null, changes: [], noChange: null },
    verdicts: { pass: true, failures: [] },
  };
  const fail = (msg) => { result.verdicts.failures.push(msg); };

  // 1) 登录
  const tokens = {};
  for (const u of FIXTURE_USERS) {
    const r = await http('POST', '/api/auth/login', null, { username: USERNAME[u.label], password: FIXTURE_PASSWORD });
    result.login[u.label] = { status: r.status, code: r.body && r.body.code, success: Boolean(r.body && r.body.success) };
    if (r.status === 200 && r.body && r.body.data && r.body.data.token) tokens[u.label] = r.body.data.token;
    else result.login[u.label].tokenPresent = false;
  }

  // 取跨组织隐患 ID（供详情越界探测）
  const hazardRows = await pool.query("SELECT id, no, responsible_dept_id FROM hazards WHERE description LIKE 'WPB03 %' ORDER BY no");
  const hazardMap = {};
  for (const r of hazardRows.rows) hazardMap[r.no] = r;
  const hazardA = hazardRows.rows.find((x) => x.no === 201);
  const hazardB = hazardRows.rows.find((x) => x.no === 202);

  // 员工 fixture 组织归属映射（TOWNA / TOWNB 互不相交子树）
  const empRows = await pool.query("SELECT id, employee_code FROM employee WHERE employee_code LIKE 'WPB03-%'");
  const empByCode = {};
  for (const r of empRows.rows) empByCode[r.employee_code] = r.id;
  const inScopeEmp = empByCode['WPB03-EMP07'];   // 乡镇A（bound hse_manager 本组织）
  const outEmp = empByCode['WPB03-EMP09'];       // 乡镇B（跨组织）
  const townACodes = ['WPB03-EMP05', 'WPB03-EMP06', 'WPB03-EMP07'];
  const townBCodes = ['WPB03-EMP08', 'WPB03-EMP09'];

  // 2) T0 指纹
  result.fingerprint.t0 = await snapshot(pool);

  // 3) 闸门端点逐角色
  for (const ep of GATED) {
    for (const u of FIXTURE_USERS) {
      const token = tokens[u.label] || null;
      const r = await http(ep.method, ep.path, token, null);
      const actualCode = r.body && r.body.code;
      let expectedStatus;
      if (u.label === 'disabled') expectedStatus = 401;
      else if (GLOBAL_MANAGEMENT.has(u.role)) expectedStatus = 200;
      else if (u.label === 'hse_manager_bound') expectedStatus = ep.pending ? 403 : 200;
      else expectedStatus = 403;

      let verdict;
      if (expectedStatus === 401) verdict = r.status === 401 ? 'PASS' : 'FAIL';
      else if (expectedStatus === 200) verdict = r.status === 200 ? 'PASS' : 'FAIL';
      else verdict = r.status === 403 ? 'PASS' : 'FAIL';

      // 细化：hse_manager 无绑定在 org 特征码必须 ORG_SCOPE_UNRESOLVED；pending 岗位主数据
      // 闸门先短路为 PERMISSION_PENDING_APPROVAL（同为 fail-closed 403，可接受）。
      if (u.label === 'hse_manager_unbound' && r.status !== 403) verdict = 'FAIL';
      if (u.label === 'hse_manager_unbound' && !ep.pending && actualCode !== 'ORG_SCOPE_UNRESOLVED') verdict = 'FAIL';
      if (ep.pending && u.label === 'hse_manager_bound' && actualCode !== 'PERMISSION_PENDING_APPROVAL') verdict = 'FAIL';

      if (verdict === 'FAIL') fail(`${ep.feature} ${u.label} status=${r.status} code=${actualCode}`);
      result.gated.push({ feature: ep.feature, method: ep.method, path: ep.path, role: u.label, expectedStatus, actualStatus: r.status, actualCode, verdict, message: r.body && r.body.message });
    }
    const rNoToken = await http(ep.method, ep.path, null, null);
    const vNo = rNoToken.status === 401 ? 'PASS' : 'FAIL';
    if (vNo === 'FAIL') fail(`${ep.feature} NO_TOKEN status=${rNoToken.status}`);
    result.gated.push({ feature: ep.feature, method: ep.method, path: ep.path, role: 'NO_TOKEN', expectedStatus: 401, actualStatus: rNoToken.status, actualCode: rNoToken.body && rNoToken.body.code, verdict: vNo });
  }

  // 4) D-1 隐患行级收敛
  const totalHazard = Number((await pool.query('SELECT count(*)::bigint AS n FROM hazards WHERE is_deleted=false')).rows[0].n);
  const hazardRoles = ['admin', 'system_admin', 'hse_manager_bound', 'hse_manager_unbound', 'township_manager_orgA', 'township_manager_orgB', 'production_orgA', 'production_orgB'];
  for (const label of hazardRoles) {
    const token = tokens[label] || null;
    const r = await http('GET', HAZARD.list, token, null);
    const rows = countRows(r.body);
    result.hazards.push({ kind: 'list', role: label, totalHazard, actualStatus: r.status, actualCode: r.body && r.body.code, rows, message: r.body && r.body.message });
    // 预期：全局管理可见全量（totalHazard，含模板 dump 既有隐患）；组织受限角色只看本乡镇（1 条 WPB03 隐患）。
    // hse_manager 隐患列表行级收敛属 D-3 待批口径（本轮未实施，见报告缺口），bound/unbound 仅观测不断言。
    if (GLOBAL_MANAGEMENT.has(label)) {
      if (r.status !== 200 || rows !== totalHazard) fail(`hazards.list ${label} expected ${totalHazard} rows, got status=${r.status} rows=${rows}`);
    } else if (label === 'hse_manager_bound' || label === 'hse_manager_unbound') {
      // D-3 缺口：仅观测记录，不做全量/行级断言。
    } else {
      if (r.status !== 200 || rows !== 1) fail(`hazards.list ${label} expected 1 row, got status=${r.status} rows=${rows}`);
    }
  }
  // 跨组织详情越界
  if (hazardA && hazardB) {
    const detailCases = [
      { label: 'township_manager_orgA', other: hazardB.id, expect: 403 },
      { label: 'township_manager_orgB', other: hazardA.id, expect: 403 },
      { label: 'production_orgA', other: hazardB.id, expect: 403 },
      { label: 'production_orgB', other: hazardA.id, expect: 403 },
    ];
    for (const c of detailCases) {
      const token = tokens[c.label] || null;
      const r = await http('GET', `/api/hazards/${c.other}`, token, null);
      const verdict = r.status === c.expect ? 'PASS' : 'FAIL';
      if (verdict === 'FAIL') fail(`hazards.detail ${c.label} -> ${c.other} status=${r.status}`);
      result.hazards.push({ kind: 'detail', role: c.label, hazardId: c.other, expectedStatus: c.expect, actualStatus: r.status, actualCode: r.body && r.body.code, verdict, message: r.body && r.body.message });
    }
  }

  // 4b) 员工域组织行级收敛：bound hse_manager 只见本组织；跨组织详情不泄露
  const DETAIL_EP = [
    { name: 'selector', path: (id) => `/api/hse/employee/employees/selector/${id}` },
    { name: 'profile', path: (id) => `/api/hse/employee/employees/profile/${id}` },
    { name: 'certificates', path: (id) => `/api/hse/employee/certificates/employee/${id}` },
    { name: 'safety-profile', path: (id) => `/api/hse/employee/safety-profiles/employee/${id}` },
    { name: 'history', path: (id) => `/api/hse/employee/history/employee/${id}` },
  ];
  const boundTok = tokens['hse_manager_bound'] || null;
  if (inScopeEmp && outEmp) {
    for (const ep of DETAIL_EP) {
      // 本组织员工：应可读（200 code=0）
      const rIn = await http('GET', ep.path(inScopeEmp), boundTok, null);
      const inOk = rIn.status === 200 && rIn.body && rIn.body.code !== -1;
      if (!inOk) fail(`orgScope.detail IN ${ep.name} in-scope emp=${inScopeEmp} status=${rIn.status} code=${rIn.body && rIn.body.code}`);
      // 跨组织员工：不得泄露存在性/数据（code=-2 或返回空列表/空对象）
      const rOut = await http('GET', ep.path(outEmp), boundTok, null);
      const outCode = rOut.body && rOut.body.code;
      const outData = rOut.body && rOut.body.data;
      const outEmpty = outData == null || (Array.isArray(outData) && outData.length === 0)
        || (Array.isArray(outData.list) && outData.list.length === 0) || (outData.profile == null && outData.basic == null);
      const leakBlocked = rOut.status === 403 || rOut.status === 404 || outCode === -2 || outEmpty;
      if (!leakBlocked) fail(`orgScope.detail OUT ${ep.name} cross-org emp=${outEmp} status=${rOut.status} code=${outCode}`);
      result.orgScope.push({ kind: 'detail', ep: ep.name, inScopeEmp, outEmp,
        inStatus: rIn.status, inCode: rIn.body && rIn.body.code,
        outStatus: rOut.status, outCode, outEmpty, verdict: (inOk && leakBlocked) ? 'PASS' : 'FAIL' });
    }
  }
  // 列表子集：bound hse_manager 列表不得出现乡镇B 员工
  const LIST_EP = [
    { name: 'selector', path: '/api/hse/employee/employees/selector' },
    { name: 'profile', path: '/api/hse/employee/employees/profile/list' },
    { name: 'certificates', path: '/api/hse/employee/certificates' },
    { name: 'safety-profiles', path: '/api/hse/employee/safety-profiles' },
  ];
  for (const ep of LIST_EP) {
    const r = await http('GET', ep.path, boundTok, null);
    const rows = (r.body && r.body.data && (Array.isArray(r.body.data) ? r.body.data
      : Array.isArray(r.body.data.list) ? r.body.data.list : [])) || [];
    const codes = rows.map((x) => x.employeeCode || x.employee_code).filter(Boolean);
    const leaked = codes.filter((c) => townBCodes.includes(c));
    const verdict = r.status === 200 && leaked.length === 0 ? 'PASS' : 'FAIL';
    if (verdict === 'FAIL') fail(`orgScope.list ${ep.name} leaked=${leaked.join(',')} status=${r.status}`);
    result.orgScope.push({ kind: 'list', ep: ep.name, status: r.status, rows: rows.length, codes, leaked, verdict });
  }

  // 5) 三违/事故既有角色闸门回归（路由层 requireRole('admin','hse_manager')；system_admin 未列入
  //    requireRole 清单，既有行为为 403，属 PRE-EXISTING 口径，本 WP-B 不改动，仅如实记录）。
  const ROUTE_READER = new Set(['admin', 'hse_manager']);
  for (const ep of REGRESSION_READ) {
    for (const label of ['admin', 'system_admin', 'hse_manager_bound', 'hse_manager_unbound', 'township_manager_orgA', 'production_orgA']) {
      const token = tokens[label] || null;
      const r = await http(ep.method, ep.path, token, null);
      const expectAllowed = ROUTE_READER.has(FIXTURE_USERS.find((u) => u.label === label).role) && label !== 'hse_manager_unbound';
      const verdict = expectAllowed ? (r.status === 200 ? 'PASS' : 'FAIL') : (r.status === 403 ? 'PASS' : 'FAIL');
      if (label === 'hse_manager_unbound' && r.body && r.body.code !== 'ORG_SCOPE_UNRESOLVED') verdict = 'FAIL';
      if (verdict === 'FAIL') fail(`${ep.label} ${label} status=${r.status} code=${r.body && r.body.code}`);
      result.regressionRead.push({ label: ep.label, role: label, expectedStatus: expectAllowed ? 200 : 403, actualStatus: r.status, actualCode: r.body && r.body.code, verdict });
    }
  }

  // 6) 网格/巡检记录既有角色 + 本人范围回归
  for (const c of INSPECTION_READ) {
    const token = tokens[c.label] || null;
    const r = await http('GET', '/api/hse/employee/inspection-records', token, null);
    const rows = countRows(r.body);
    const verdict = r.status === c.expect ? 'PASS' : 'FAIL';
    if (verdict === 'FAIL') fail(`inspection-records ${c.label} expected ${c.expect} got ${r.status}`);
    result.inspectionRead.push({ role: c.label, expectedStatus: c.expect, actualStatus: r.status, actualCode: r.body && r.body.code, rows, verdict });
  }

  // 7) 越权写回归
  for (const rg of REGRESSION_WRITE) {
    const token = tokens[rg.tokenUser] || null;
    const r = await http(rg.method, rg.path, token, rg.body);
    let verdict;
    if (rg.expect === '403') verdict = r.status === 403 ? 'PASS' : 'FAIL';
    else verdict = (r.status === 403 || (r.status === 200 && r.body && r.body.code === -1)) ? 'PASS' : 'FAIL';
    if (verdict === 'FAIL') fail(`${rg.label} status=${r.status} code=${r.body && r.body.code}`);
    result.regressionWrite.push({ label: rg.label, actualStatus: r.status, actualCode: r.body && r.body.code, verdict, message: r.body && r.body.message });
  }

  // 7) T1 指纹
  result.fingerprint.t1 = await snapshot(pool);
  result.fingerprint.changes = diffSnapshots(result.fingerprint.t0, result.fingerprint.t1);
  result.fingerprint.noChange = result.fingerprint.changes.length === 0;
  if (!result.fingerprint.noChange) fail(`指纹 T0→T1 有变化: ${result.fingerprint.changes.map((c) => c.table).join(', ')}`);

  result.verdicts.pass = result.verdicts.failures.length === 0;
  result.finishedAt = new Date().toISOString();

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('RESULT pass=', result.verdicts.pass, 'failures=', result.verdicts.failures.length);
  console.log('fingerprint noChange=', result.fingerprint.noChange);
  await pool.end();
  process.exit(result.verdicts.pass ? 0 : 2);
})().catch((e) => { console.error('PROBE_FATAL', e); process.exit(1); });
