'use strict';
/**
 * WP-C FIX02 权限未决项 · HTTP + PostgreSQL 双验证探针（隔离环境）
 *
 * 被测：Express @ 127.0.0.1:15854（WP-C 隔离实例），PG @ 127.0.0.1:55434 / test_hse_fix02_wpc。
 *
 * 验证口径：
 *  1. 登录全部夹具账号（记录登录侧预期：disabled 账号登录 403）；
 *  2. T0 指纹（登录完成后）；
 *  3. 对闸门端点逐角色探测：监督角色放行(200)，其余角色 403 PERMISSION_PENDING_APPROVAL，无 token 401；
 *  4. 回归：FIX01 已闭环的隐患/三违/事故越权写路径仍 403；
 *  5. T1 指纹（探测完成后）；比对 T0/T1，证明被拒绝请求前后业务/鉴权表无写入。
 *
 * 输出：JSON 结果写到 WP_C_OUT 指定路径；不连接生产/5432/55432/55433/腾讯云。
 */

const path = require('path');
const fs = require('fs');

const SERVER_DIR = process.env.WP_C_SERVER_DIR;
if (!SERVER_DIR) { console.error('WP_C_SERVER_DIR 未设置'); process.exit(1); }
const { Pool } = require(path.join(SERVER_DIR, 'node_modules', 'pg'));

const BASE = process.env.HSE_BASE_URL || 'http://127.0.0.1:15854';
const PG = {
  host: process.env.WP_C_PG_HOST || '127.0.0.1',
  port: parseInt(process.env.WP_C_PG_PORT || '55434', 10),
  user: process.env.WP_C_PG_USER || 'postgres',
  database: process.env.WP_C_PG_DB || 'test_hse_fix02_wpc',
};
const FIXTURE_PASSWORD = process.env.WP_C_FIXTURE_PASSWORD || 'IsoTest#2026';
const OUT = process.env.WP_C_OUT || path.join(__dirname, 'probe-result.json');

const FIXTURE_USERS = [
  { label: 'admin', username: 'wpc02_admin', role: 'admin' },
  { label: 'hse_manager', username: 'wpc02_manager', role: 'hse_manager' },
  { label: 'grid_inspector', username: 'wpc02_inspector', role: 'grid_inspector' },
  { label: 'township_manager_orgA', username: 'wpc02_orgA_admin', role: 'township_manager' },
  { label: 'production_orgA', username: 'wpc02_orgA_emp', role: 'production' },
  { label: 'production_orgB', username: 'wpc02_orgB_emp', role: 'production' },
  { label: 'nobind', username: 'wpc02_nobind', role: 'production' },
  { label: 'noorg', username: 'wpc02_noorg', role: 'production' },
  { label: 'resigned', username: 'wpc02_resigned', role: 'production' },
  { label: 'disabled', username: 'wpc02_disabled', role: 'production' },
];

// 闸门端点（每个未决特征码取代表性端点；其余同闸门端点见路由绑定）
const GATED = [
  { feature: 'WPC02-EMP-SELECTOR', method: 'GET', path: '/api/hse/employee/employees/selector' },
  { feature: 'WPC02-EMP-PROFILE', method: 'GET', path: '/api/hse/employee/employees/profile/list' },
  { feature: 'WPC02-EMP-DEPT-EMPLOYEES', method: 'GET', path: '/api/hse/employee/departments/20/employees' },
  { feature: 'WPC02-EMP-CERTIFICATE', method: 'GET', path: '/api/hse/employee/certificates' },
  { feature: 'WPC02-EMP-SAFETY-PROFILE', method: 'GET', path: '/api/hse/employee/safety-profiles' },
  { feature: 'WPC02-POSITION-LIST', method: 'GET', path: '/api/hse/employee/positions' },
  { feature: 'WPC02-TRAINING-REQ', method: 'GET', path: '/api/hse/employee/position-training-requirements' },
];

// 回归：FIX01 已闭环越权写路径。
//  - production/乡镇经理 POST：非监督角色仍应 403（角色闸门）。
//  - grid_inspector POST 三违：MOBILE-05 允许进入提交入口，但服务端权威身份/检查来源 fail-closed；
//    预期为 403，或 200 + code=-1 校验/身份拦截（不产生 DB 写入，指纹无变化为最终判据）。
const REGRESSION = [
  { label: 'inspector_POST_violations_entry_blocked', method: 'POST', path: '/api/violations/', tokenUser: 'grid_inspector', expect: 'entry_block', body: { description: 'WP-C 回归越权探测', violation_type: '未戴安全帽', violation_level: '一般', violation_date: new Date().toISOString().slice(0, 10) } },
  { label: 'productionA_POST_violations_403', method: 'POST', path: '/api/violations/', tokenUser: 'production_orgA', expect: '403', body: { description: 'WP-C 回归越权探测', violation_type: '未戴安全帽', violation_level: '一般', violation_date: new Date().toISOString().slice(0, 10) } },
  { label: 'townA_POST_accidents_403', method: 'POST', path: '/api/accidents/', tokenUser: 'township_manager_orgA', expect: '403', body: { description: 'WP-C 回归越权探测', accident_date: new Date().toISOString().slice(0, 10), accident_type: '轻伤' } },
];

// 观察项（只读，不计入 PASS/FAIL 判定）：记录 G-1 等未决项在收口前的当前可见状态，作为决策表现状证据。
const OBSERVE = [
  { label: 'hazards_list', method: 'GET', path: '/api/hazards' },
  { label: 'violations_list', method: 'GET', path: '/api/violations/' },
  { label: 'accidents_list', method: 'GET', path: '/api/accidents/' },
];

// 指纹表（业务主表 + 鉴权/审计表；T0→T1 比对）
const FINGERPRINT_TABLES = [
  'users', 'employee', 'hse_org_unit', 'employee_assignment', 'employee_certificate',
  'hazards', 'violation_records', 'accidents', 'grid_inspection_records',
  'wechat_user_bindings', 'hse_assessment_deduction', 'token_blacklist',
  'sys_operation_log', 'pg_sync_outbox',
];

const SUPERVISION = new Set(['admin', 'system_admin', 'hse_manager']);

async function http(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch (_) { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, body: json };
}

async function snapshot(pool) {
  const snap = {};
  for (const t of FINGERPRINT_TABLES) {
    try {
      const c = await pool.query(`SELECT count(*)::bigint AS n FROM ${t}`);
      const h = await pool.query(`SELECT md5(string_agg(t::text, E'\n' ORDER BY id)) AS h FROM ${t} t`).catch(async () => {
        // 表无 id 列时退化为无排序全表文本聚合
        return pool.query(`SELECT md5(string_agg(t::text, E'\n')) AS h FROM ${t} t`);
      });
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
    const b = before[t] || {};
    const a = after[t] || {};
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      changes.push({ table: t, before: b, after: a });
    }
  }
  return changes;
}

(async () => {
  const pool = new Pool(PG);
  const result = {
    startedAt: new Date().toISOString(),
    base: BASE,
    pg: PG,
    login: {},
    gated: [],
    regression: [],
    observations: [],
    fingerprint: { t0: null, t1: null, changes: [], noChange: null },
    verdicts: { pass: true, failures: [] },
  };

  // 1) 登录
  const tokens = {};
  for (const u of FIXTURE_USERS) {
    const r = await http('POST', '/api/auth/login', null, { username: u.username, password: FIXTURE_PASSWORD });
    result.login[u.label] = { status: r.status, code: r.body && r.body.code, success: Boolean(r.body && r.body.success) };
    if (r.status === 200 && r.body && r.body.data && r.body.data.token) {
      tokens[u.label] = r.body.data.token;
    } else {
      result.login[u.label].tokenPresent = false;
    }
  }

  // 2) T0 指纹（登录完成后）
  result.fingerprint.t0 = await snapshot(pool);

  // 3) 闸门端点逐角色探测
  for (const ep of GATED) {
    for (const u of FIXTURE_USERS) {
      const token = tokens[u.label] || null;
      const r = await http(ep.method, ep.path, token, null);
      // disabled 账号登录即 403，探测时无 token → 与 NO_TOKEN 同口径期望 401
      const expectedStatus = u.label === 'disabled' ? 401
        : SUPERVISION.has(u.role) ? 200 : 403;
      const actualCode = r.body && r.body.code;
      let verdict;
      if (expectedStatus === 401) {
        verdict = r.status === 401 ? 'PASS' : 'FAIL';
      } else if (expectedStatus === 200) {
        verdict = r.status === 200 ? 'PASS' : 'FAIL';
      } else {
        // 非监督角色：403 即保守拒绝（可能来自未决闸门 PERMISSION_PENDING_APPROVAL，
        // 也可能来自上游身份/组织 fail-closed 中间件 code=403；两者均不放行、不写库）
        verdict = r.status === 403 ? 'PASS' : 'FAIL';
      }
      if (verdict === 'FAIL') result.verdicts.failures.push(`${ep.feature} ${u.label} status=${r.status} code=${actualCode}`);
      result.gated.push({
        feature: ep.feature, method: ep.method, path: ep.path, role: u.label,
        expectedStatus, actualStatus: r.status, actualCode, verdict,
        message: r.body && r.body.message,
      });
    }
    // 无 token
    const rNoToken = await http(ep.method, ep.path, null, null);
    const vNoToken = rNoToken.status === 401 ? 'PASS' : 'FAIL';
    if (vNoToken === 'FAIL') result.verdicts.failures.push(`${ep.feature} NO_TOKEN status=${rNoToken.status}`);
    result.gated.push({ feature: ep.feature, method: ep.method, path: ep.path, role: 'NO_TOKEN', expectedStatus: 401, actualStatus: rNoToken.status, actualCode: rNoToken.body && rNoToken.body.code, verdict: vNoToken });
  }

  // 4) 回归探测
  for (const rg of REGRESSION) {
    const token = tokens[rg.tokenUser] || null;
    const r = await http(rg.method, rg.path, token, rg.body);
    let verdict;
 if (rg.expect === '403') {
      verdict = r.status === 403 ? 'PASS' : 'FAIL';
    } else {
      // entry_block：403 直接拒绝；或 200 但 code=-1（校验/身份 fail-closed，无写入）
      verdict = (r.status === 403 || (r.status === 200 && r.body && r.body.code === -1)) ? 'PASS' : 'FAIL';
    }
    if (verdict === 'FAIL') result.verdicts.failures.push(`${rg.label} status=${r.status} code=${r.body && r.body.code}`);
    result.regression.push({ label: rg.label, actualStatus: r.status, actualCode: r.body && r.body.code, verdict, message: r.body && r.body.message });
  }

  // 4b) 观察项（只读，现状记录，不计入判定）
  const observeRoles = ['admin', 'hse_manager', 'township_manager_orgA', 'production_orgA', 'production_orgB'];
  for (const ep of OBSERVE) {
    for (const label of observeRoles) {
      const token = tokens[label] || null;
      const r = await http(ep.method, ep.path, token, null);
      let dataRows = null;
      if (r.body && r.body.data) {
        if (Array.isArray(r.body.data)) dataRows = r.body.data.length;
        else if (Array.isArray(r.body.data.list)) dataRows = r.body.data.list.length;
        else if (typeof r.body.data.total === 'number') dataRows = r.body.data.total;
      }
      result.observations.push({ label: ep.label, role: label, actualStatus: r.status, actualCode: r.body && r.body.code, success: Boolean(r.body && r.body.success), dataRows, message: r.body && r.body.message });
    }
  }

  // 5) T1 指纹 + 比对
  result.fingerprint.t1 = await snapshot(pool);
  result.fingerprint.changes = diffSnapshots(result.fingerprint.t0, result.fingerprint.t1);
  result.fingerprint.noChange = result.fingerprint.changes.length === 0;
  if (!result.fingerprint.noChange) result.verdicts.failures.push(`指纹 T0→T1 有变化: ${result.fingerprint.changes.map(c => c.table).join(', ')}`);

  result.verdicts.pass = result.verdicts.failures.length === 0;
  result.finishedAt = new Date().toISOString();

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('RESULT pass=', result.verdicts.pass, 'failures=', result.verdicts.failures.length);
  console.log('fingerprint noChange=', result.fingerprint.noChange);
  await pool.end();
  process.exit(result.verdicts.pass ? 0 : 2);
})().catch((e) => { console.error('PROBE_FATAL', e); process.exit(1); });
