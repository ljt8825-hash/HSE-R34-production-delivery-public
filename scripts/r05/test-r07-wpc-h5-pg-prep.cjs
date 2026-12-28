#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-C：H5（含小程序同源传参）PG 写适配最小修复专项测试。
 *
 * 覆盖：
 *  A. Node vm 沙箱真实执行 grid-mobile-cloudflare/frontend/{config,hse-session,app}.js：
 *     - 缺 townshipCode 时不发送该字段；'未指定乡镇' 占位符不发送；显式值原样透传；
 *     - PG 写 503/403 不回退旧飞书写通道；PG 读 503 只读回退带 _source='feishu_fallback' 标记。
 *  B. 真实 Express server/app.js + 真实 PostgreSQL 隔离库（TEMPLATE 克隆自 test_hse_r05_int）：
 *     - 通过 app.js 的 PG 分支经 /hse-api 桥接真实后端提交巡查（无 townshipCode、传占位符）；
 *     - 断言线上收到的请求体确实缺少 townshipCode，且服务端按权威映射落入正确 township_code；
 *     - 伪造 townshipCode 被服务端 403 拒绝且零落库；写失败零回退飞书。
 *  C. 小程序同源修复静态断言（check.ts/confirm.ts/r05BusinessWrite.ts 不再按部门文字或占位符伪造乡镇码）。
 *
 * 安全边界：仅操作自有数据库 test_r07_wpc_e2e（结束即 DROP），模板库 test_hse_r05_int 仅只读 TEMPLATE 克隆；
 * 绝不连接 5876，绝不触碰 safety_dashboard 或主工作区。
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const vm = require('vm');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const H5_DIR = path.join(ROOT, 'grid-mobile-cloudflare');
const PG = require(path.join(ROOT, 'server/node_modules/pg'));
const bcrypt = require(path.join(ROOT, 'server/node_modules/bcryptjs'));
const safety = require(path.join(ROOT, 'scripts/deploy/lib/db-safety.cjs'));

const PG_ADMIN = { host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only' };
const DB_NAME = 'test_r07_wpc_e2e';
const TEMPLATE_DB = 'test_hse_r05_int';
const OWNED_DBS = new Set([DB_NAME]);
const PWD = 'R07Wpc#Pass2026';
const JWT_SECRET = 'TEST_ONLY_Aa1!b2112c9ffb790178b8ea865df77aeea66707a97b8';
const JWT_REFRESH_SECRET = 'TEST_ONLY_Aa1!71bdd25724e280327ebed12efde0356be2f6a';
const TOWN_CODE = 'R07_TWN_A';
const MAP_TABLE = 'public.r07_wpc_org_map';

const EVIDENCE_DIR = process.env.R07_WPC_EVIDENCE_DIR || 'D:\\hse-r07-deliverables\\evidence';
if (/^g:/i.test(path.resolve(EVIDENCE_DIR))) throw new Error('安全门禁：证据目录不得写入 G 盘');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
const RESULT_JSON = path.join(EVIDENCE_DIR, 'wpc-h5-pg-prep-test-result.json');
const LOG_DIR = path.join(EVIDENCE_DIR, 'wpc-test-artifacts');
fs.mkdirSync(LOG_DIR, { recursive: true });

const results = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();
let preExistingDbs = new Set();
let serverChild = null;
let serverLog = '';
let templateUsed = false;
let cleanupErrors = [];

function check(id, name, ok, detail) {
  results.push({ id, name, pass: Boolean(ok), detail: detail === undefined ? null : detail });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${id} ${name}${ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`);
}
function assert(cond, msg) { if (!cond) throw new Error('ASSERT FAILED: ' + msg); }
function assertEq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`ASSERT EQ FAILED: ${msg || ''} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}
function redact(s) { return safety.redactSecrets(String(s || ''), [PG_ADMIN.password]); }

async function withClient(db, fn) {
  const c = new PG.Client({ ...PG_ADMIN, database: db, application_name: 'r07-wpc-test' });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
function adminSql(sql) {
  assert(!/^\s*DROP\s+DATABASE\s+(?!IF\s+EXISTS\s+"?test_r07_wpc_e2e"?)/i.test(sql), '维护 SQL 仅允许操作自有库');
  const r = spawnSync('psql', ['-X', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    env: { ...process.env, PGPASSWORD: PG_ADMIN.password }, encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error('psql failed: ' + redact(r.stderr));
}
async function listDbNames() {
  return withClient('postgres', async (c) => (await c.query('SELECT datname FROM pg_database ORDER BY datname')).rows.map((r) => r.datname));
}
async function dropOwnDb() {
  const m = new PG.Client({ ...PG_ADMIN, database: 'postgres', application_name: 'r07-wpc-maint' });
  await m.connect();
  try { await m.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`); } finally { await m.end(); }
}
function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function loadH5AppInVm({ pgMode = true, fetchImpl, legacyToken = 'legacy-token-keep' } = {}) {
  const lsData = new Map();
  if (legacyToken !== null) lsData.set('h5_session_token', legacyToken);
  if (pgMode) lsData.set('hse_data_mode', 'pg');
  const localStorage = {
    getItem: (k) => (lsData.has(k) ? lsData.get(k) : null),
    setItem: (k, v) => lsData.set(String(k), String(v)),
    removeItem: (k) => lsData.delete(k),
  };
  const sessionStorage = {
    _m: new Map(),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(String(k), String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    localStorage,
    sessionStorage,
    location: { href: 'http://pages.local/', pathname: '/check.html', replaceCalls: [], replace(u) { this.replaceCalls.push(u); } },
    FormData, Blob, File: globalThis.File, AbortController, setTimeout, clearTimeout,
    URL, URLSearchParams, Headers, Response, TextEncoder, TextDecoder,
    Date, Math, JSON, Promise, Map, Set, Array, Object, String, Number, Boolean, RegExp, Error, TypeError,
    parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.fetch = fetchImpl;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'config.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'hse-session.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'app.js'), 'utf8'), sandbox);
  return { sandbox, localStorage };
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}

function makeMockFetch({ failPgWriteStatus = 0, failPgReadStatus = 0 } = {}) {
  const log = { pg: [], legacyReads: [], legacyWrites: [], other: [] };
  const fetchImpl = async (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input.url;
    const method = String(init.method || 'GET').toUpperCase();
    let bodyObj = null;
    try { bodyObj = init.body ? JSON.parse(String(init.body)) : null; } catch (_) {}
    if (raw.startsWith('/hse-api')) {
      log.pg.push({ method, url: raw, body: bodyObj });
      if (raw.endsWith('/auth/login')) {
        return jsonResponse({ code: 0, success: true, data: { token: 'TEST_ONLY_mock-access-token', accessToken: 'TEST_ONLY_mock-access-token', refreshToken: 'TEST_ONLY_mock-refresh-token', clientChannel: 'h5' } });
      }
      if (raw.includes('/patrol/records') && method === 'POST') {
        if (failPgWriteStatus) return jsonResponse({ success: false, errorCode: 'UPSTREAM_DOWN', message: 'TEST_ONLY_mock pg write fail' }, failPgWriteStatus);
        return jsonResponse({ code: 0, success: true, data: { id: 9001, idempotent: false } });
      }
      if (raw.includes('/patrol/records') && method === 'GET') {
        if (failPgReadStatus) return jsonResponse({ success: false, errorCode: 'UPSTREAM_DOWN', message: 'TEST_ONLY_mock pg read fail' }, failPgReadStatus);
        return jsonResponse({ code: 0, success: true, data: { rows: [{ id: 1, content: 'PG 行', township_code: 'T', inspector_employee_id: 5, inspected_at: '2026-12-26T00:00:00.000Z', created_at: '2026-12-26T00:00:00.000Z' }], page: 1, pageSize: 20 } });
      }
      return jsonResponse({ code: 0, success: true, data: {} });
    }
    if (raw.startsWith('/api/')) {
      if (method !== 'GET') { log.legacyWrites.push({ method, url: raw }); return jsonResponse({ success: false, message: 'legacy write blocked' }, 410); }
      log.legacyReads.push({ method, url: raw });
      return jsonResponse({ success: true, records: [{ record_id: 'LEGACY-ROW-1', grid: '旧网格', note: '飞书旧数据' }], data: { records: [] } });
    }
    log.other.push({ method, url: raw });
    throw new Error('禁止访问外部网络: ' + raw);
  };
  return { fetchImpl, log };
}

async function main() {
  preExistingDbs = new Set(await listDbNames());
  templateUsed = preExistingDbs.has(TEMPLATE_DB);
  assert(templateUsed, `预存模板库 ${TEMPLATE_DB} 不存在，无法执行真实 PG 演练`);
  await dropOwnDb();

  try {
    // ============ A. VM 沙箱：app.js PG 分支传参 & 回退边界 ============
    check('A-00', 'H5 app.js 不再存在 || \'未指定乡镇\' 兜底写法，且保留空值省略逻辑', (() => {
      const src = fs.readFileSync(path.join(H5_DIR, 'frontend', 'app.js'), 'utf8');
      return !/\|\|\s*['"]未指定乡镇['"]/.test(src) && src.includes('if (townshipCode) payload.townshipCode = townshipCode');
    })());

    {
      const { fetchImpl, log } = makeMockFetch();
      const { sandbox } = loadH5AppInVm({ pgMode: true, fetchImpl });
      const login = await sandbox.hsePgLogin('TEST_ONLY_mock_user', 'TEST_ONLY_mock_pass');
      assert(login && login.ok === true, 'TEST_ONLY_mock 登录失败: ' + JSON.stringify(login));
      const res = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        content: 'R07 VM 无乡镇字段', clientRequestId: 'r07-vm-no-town-1', inspectedAt: '2026-12-26T01:02:03.000Z',
      });
      const posts = log.pg.filter((x) => x.url.includes('/patrol/records') && x.method === 'POST');
      const body = posts[0] && posts[0].body;
      check('A-01', 'PG 分支缺 townshipCode 时提交 /hse-api/patrol/records，请求体不含 townshipCode 且无“未指定乡镇”',
        res.status === 200 && res.body && res.body._source === 'pg' && posts.length === 1 && body && !('townshipCode' in body) && !JSON.stringify(body).includes('未指定乡镇'),
        { resStatus: res.status, body, posts });
      check('A-02', 'PG 巡查提交只走 /hse-api，不请求旧飞书写接口', log.legacyWrites.length === 0 && log.other.length === 0, { legacyWrites: log.legacyWrites, other: log.other });
    }
    {
      const { fetchImpl, log } = makeMockFetch();
      const { sandbox } = loadH5AppInVm({ pgMode: true, fetchImpl });
      await sandbox.hsePgLogin('TEST_ONLY_mock_user', 'TEST_ONLY_mock_pass');
      const r1 = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '占位符', clientRequestId: 'r07-vm-placeholder-1', townshipCode: '未指定乡镇' });
      const r2 = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '空白', clientRequestId: 'r07-vm-blank-1', townshipCode: '   ' });
      const r3 = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: 'grid 占位', clientRequestId: 'r07-vm-gridph-1', grid: '未指定乡镇' });
      const r4 = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '显式值', clientRequestId: 'r07-vm-explicit-1', townshipCode: '  TX_EXPLICIT  ' });
      const posts = log.pg.filter((x) => x.url.includes('/patrol/records') && x.method === 'POST');
      check('A-03', '占位符/空白/grid 占位符均不发送 townshipCode 字段，显式值 trim 后原样透传',
        r1.status === 200 && r2.status === 200 && r3.status === 200 && r4.status === 200 &&
        posts.length === 4 &&
        !('townshipCode' in posts[0].body) && !('townshipCode' in posts[1].body) && !('townshipCode' in posts[2].body) &&
        posts[3].body.townshipCode === 'TX_EXPLICIT',
        posts.map((x) => x.body));
    }
    {
      const { fetchImpl, log } = makeMockFetch({ failPgWriteStatus: 503, failPgReadStatus: 503 });
      const { sandbox } = loadH5AppInVm({ pgMode: true, fetchImpl });
      await sandbox.hsePgLogin('TEST_ONLY_mock_user', 'TEST_ONLY_mock_pass');
      const wr = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '写失败', clientRequestId: 'r07-vm-write-503', townshipCode: 'TWN_X' });
      check('A-04', 'PG 写 503 失败：返回失败 status=503 且绝不回退飞书写通道（legacyWrites 为空）',
        wr && wr.status === 503 && wr.body && wr.body.success === false && log.legacyWrites.length === 0 && log.legacyReads.length === 0,
        { wr, legacyWrites: log.legacyWrites, legacyReads: log.legacyReads });
      const rd = await sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
      check('A-05', 'PG 读 503：只读回退旧飞书并显式标记 _source=feishu_fallback（不静默切换）',
        rd && rd.status === 200 && rd.body && rd.body._source === 'feishu_fallback' && log.legacyReads.some((x) => x.url.startsWith('/api/mobile/patrol/records')),
        { rd, legacyReads: log.legacyReads });
    }

    // ============ B. 真实 Express + PG：权威映射生效与零伪造 ============
    adminSql(`CREATE DATABASE "${DB_NAME}" TEMPLATE "${TEMPLATE_DB}"`);
    const hash = bcrypt.hashSync(PWD, 10);
    const fixture = await withClient(DB_NAME, async (c) => {
      const emp = (await c.query(
        `INSERT INTO public.employee (name, employee_code, is_deleted, created_at, updated_at)
         VALUES ('R07-WPC测试员工', 'R07_WPC_EMP_A', false, now(), now()) RETURNING id`
      )).rows[0].id;
      const uid = (await c.query(
        `INSERT INTO public.users (username, password_hash, role, is_active, employee_id, phone, created_at, updated_at)
         VALUES ('r07_wpc_user', $1, 'grid_inspector', true, $2, '13800007001', now(), now()) RETURNING id`,
        [hash, emp]
      )).rows[0].id;
      await c.query(`CREATE TABLE ${MAP_TABLE} (
        employee_id bigint NOT NULL, township_code varchar(64) NOT NULL, project_code varchar(64), grid_code varchar(64), org_unit_id bigint,
        valid_from date NOT NULL, valid_to date NULL, employment_status varchar(20) NOT NULL DEFAULT 'active',
        review_status varchar(20) NOT NULL DEFAULT 'approved', record_status varchar(20) NOT NULL DEFAULT 'active'
      )`);
      await c.query(`INSERT INTO ${MAP_TABLE} (employee_id, township_code, valid_from) VALUES ($1, $2, DATE '2020-01-01')`, [emp, TOWN_CODE]);
      return { empId: Number(emp), userId: Number(uid) };
    });

    const port = await getFreePort();
    assert(port !== 5876, '临时端口不得为 5876');
    const serverEnv = { ...process.env };
    for (const k of [
      'CONFIRM_PROD_DB_NAME', 'HSE_WRITE_PATROL_ENABLED', 'HSE_WRITE_TRAINING_REVIEW_ENABLED',
      'HSE_WRITE_THREE_VIOLATION_ENABLED', 'HSE_HAZARD_WRITE_ENABLED', 'HAZARD_MASTER_TABLE',
      'R04_ORG_MAPPING_TABLE', 'R04_TOWNSHIP_CROSSWALK_TABLE', 'FEISHU_SYNC_ENABLED',
    ]) delete serverEnv[k];
    Object.assign(serverEnv, {
      NODE_ENV: 'development', PORT: String(port),
      DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_USER: 'postgres', DB_PASSWORD: 'test-only',
      DB_NAME, DB_DATABASE: DB_NAME,
      PGPASSWORD: 'test-only', PGHOST: '127.0.0.1', PGPORT: '5432', PGUSER: 'postgres', PGDATABASE: DB_NAME,
      JWT_SECRET, JWT_REFRESH_SECRET,
      DB_DISABLE_MEMORY_FALLBACK: 'true', SERVE_DIST: '0', CORS_ORIGINS: 'http://localhost:5173',
      HSE_WRITE_PATROL_ENABLED: 'true', R04_ORG_MAPPING_TABLE: MAP_TABLE,
    });
    const logPath = path.join(LOG_DIR, 'wpc-express-app.log');
    const outStream = fs.createWriteStream(logPath);
    serverChild = spawn(process.execPath, ['app.js'], { cwd: path.join(ROOT, 'server'), env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    serverChild.stdout.pipe(outStream);
    serverChild.stderr.pipe(outStream);
    const deadline = Date.now() + 45000;
    let healthy = false;
    while (Date.now() < deadline) {
      if (serverChild.exitCode !== null) throw new Error('真实 Express 提前退出 code=' + serverChild.exitCode + ' log=' + redact(fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').slice(-1500) : ''));
      try {
        const r = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(2000) });
        if (r.status === 200) { healthy = true; break; }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 400));
    }
    assert(healthy, '真实 Express healthz 超时');
    check('B-00', `真实 Express 隔离后端启动成功（127.0.0.1:${port}，非 5876）`, true, { port, database: DB_NAME });

    const realLog = { forwarded: [], legacyReads: [], legacyWrites: [], other: [] };
    let forceFail = null; // { pathPart, status }
    const realFetch = async (input, init = {}) => {
      const raw = typeof input === 'string' ? input : input.url;
      const method = String(init.method || 'GET').toUpperCase();
      if (raw.startsWith('/hse-api')) {
        const rest = raw.slice('/hse-api'.length);
        const mapped = rest.startsWith('/auth/') ? '/api/h5' + rest : '/api/mobile/v1' + rest;
        if (forceFail && raw.includes(forceFail.pathPart)) {
          return jsonResponse({ success: false, errorCode: 'SIMULATED_FAIL', message: 'simulated' }, forceFail.status);
        }
        let bodyText = null;
        if (init.body !== undefined && init.body !== null) bodyText = typeof init.body === 'string' ? init.body : String(init.body);
        realLog.forwarded.push({ method, hseApiUrl: raw, expressPath: mapped, rawBody: bodyText });
        const headers = {};
        if (init.headers) {
          if (typeof init.headers.forEach === 'function') init.headers.forEach((v, k) => { headers[k] = v; });
          else Object.assign(headers, init.headers);
        }
        const upstream = await fetch(`http://127.0.0.1:${port}${mapped}`, { method, headers, body: bodyText === null ? undefined : bodyText });
        return upstream;
      }
      if (raw.startsWith('/api/')) {
        if (method !== 'GET') { realLog.legacyWrites.push({ method, url: raw }); return jsonResponse({ success: false, message: 'legacy write blocked' }, 410); }
        realLog.legacyReads.push({ method, url: raw });
        return jsonResponse({ success: true, records: [{ record_id: 'LEGACY-ROW-REAL', grid: '旧网格' }], data: { records: [] } });
      }
      realLog.other.push({ method, url: raw });
      throw new Error('禁止访问外部网络: ' + raw);
    };

    try {
      const { sandbox } = loadH5AppInVm({ pgMode: true, fetchImpl: realFetch });
      const login = await sandbox.hsePgLogin('r07_wpc_user', PWD);
      check('B-01', 'app.js hsePgLogin 经 /hse-api/auth/login 桥接真实 /api/h5/auth/login 成功', login && login.ok === true && Boolean(login.accessToken), login);

      // 无 townshipCode：服务端权威映射生效
      const c1 = 'r07-wpc-real-notown-1';
      const before1 = realLog.forwarded.length;
      const r1 = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        content: 'R07-WPC 真实后端：缺 townshipCode 巡查', clientRequestId: c1, inspectedAt: '2026-12-26T02:00:00.000Z',
      });
      const fwd1 = realLog.forwarded.slice(before1).filter((x) => x.method === 'POST' && x.expressPath === '/api/mobile/v1/patrol/records');
      const sent1 = fwd1[0] ? JSON.parse(fwd1[0].rawBody) : null;
      const row1 = await withClient(DB_NAME, async (c) => (await c.query(
        'SELECT id, township_code, inspector_employee_id, content, review_status FROM public.r04_grid_inspection_records WHERE client_request_id=$1', [c1]
      )).rows[0]);
      check('B-02', '缺 townshipCode 经 app.js 提交：线上请求体不含 townshipCode；服务端按权威映射写入 TOWN_CODE 且员工/内容一致',
        r1 && r1.status === 200 && r1.body && r1.body._source === 'pg' && sent1 && !('townshipCode' in sent1) &&
        row1 && row1.township_code === TOWN_CODE && Number(row1.inspector_employee_id) === fixture.empId && row1.content === 'R07-WPC 真实后端：缺 townshipCode 巡查' && row1.review_status === 'pending',
        { r1Status: r1 && r1.status, sent: sent1, row: row1 });

      // 客户端传占位符：请求体仍不得出现占位符
      const c2 = 'r07-wpc-real-placeholder-1';
      const before2 = realLog.forwarded.length;
      const r2 = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        content: 'R07-WPC 真实后端：占位符巡查', clientRequestId: c2, townshipCode: '未指定乡镇',
      });
      const fwd2 = realLog.forwarded.slice(before2).filter((x) => x.method === 'POST' && x.expressPath === '/api/mobile/v1/patrol/records');
      const sent2 = fwd2[0] ? JSON.parse(fwd2[0].rawBody) : null;
      const row2 = await withClient(DB_NAME, async (c) => (await c.query(
        'SELECT township_code, inspector_employee_id FROM public.r04_grid_inspection_records WHERE client_request_id=$1', [c2]
      )).rows[0]);
      check('B-03', '传“未指定乡镇”占位符：请求体被清洗为该字段缺失；服务端按权威映射写入 TOWN_CODE，无“未指定乡镇”落库',
        r2 && r2.status === 200 && sent2 && !('townshipCode' in sent2) && !JSON.stringify(sent2).includes('未指定乡镇') &&
        row2 && row2.township_code === TOWN_CODE && Number(row2.inspector_employee_id) === fixture.empId,
        { r2Status: r2 && r2.status, sent: sent2, row: row2 });

      // 伪造 townshipCode：服务端 403 fail-closed 且零落库
      const c3 = 'r07-wpc-real-forged-1';
      const before3 = realLog.forwarded.length;
      const r3 = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        content: 'R07-WPC 伪造乡镇应被拒', clientRequestId: c3, townshipCode: 'HACK_TOWN',
      });
      const fwd3 = realLog.forwarded.slice(before3).filter((x) => x.method === 'POST' && x.expressPath === '/api/mobile/v1/patrol/records');
      const sent3 = fwd3[0] ? JSON.parse(fwd3[0].rawBody) : null;
      const row3Count = await withClient(DB_NAME, async (c) => (await c.query(
        'SELECT count(*)::int n FROM public.r04_grid_inspection_records WHERE client_request_id=$1', [c3]
      )).rows[0].n);
      check('B-04', '伪造 townshipCode 被真实服务端 403 TOWNSHIP_SCOPE_FORBIDDEN 拒绝、零落库、无飞书写回退',
        r3 && r3.status === 403 && r3.body && r3.body.errorCode === 'TOWNSHIP_SCOPE_FORBIDDEN' && sent3.townshipCode === 'HACK_TOWN' &&
        row3Count === 0 && realLog.legacyWrites.length === 0,
        { r3, sent: sent3, row3Count, legacyWrites: realLog.legacyWrites });

      // 写失败（模拟 503）绝不回退飞书写；读失败（模拟 503）只读回退并带标记
      const beforeLegacy = { reads: realLog.legacyReads.length, writes: realLog.legacyWrites.length };
      forceFail = { pathPart: '/patrol/records', status: 503 };
      const w503 = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '503 写失败', clientRequestId: 'r07-wpc-real-503-w' });
      const wCount = await withClient(DB_NAME, async (c) => (await c.query(
        'SELECT count(*)::int n FROM public.r04_grid_inspection_records WHERE client_request_id=$1', ['r07-wpc-real-503-w']
      )).rows[0].n);
      check('B-05', '真实桥接写 503：不落库、不换写通道、legacyWrites 零增长（写绝不回退飞书）',
        w503 && w503.status === 503 && w503.body && w503.body.success === false && wCount === 0 &&
        realLog.legacyWrites.length === beforeLegacy.writes,
        { w503, wCount, legacyWrites: realLog.legacyWrites });

      const readFallback = await sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
      check('B-06', '真实桥接读 503：仅只读回退旧飞书且显式标记 _source=feishu_fallback',
        readFallback && readFallback.status === 200 && readFallback.body && readFallback.body._source === 'feishu_fallback' &&
        realLog.legacyReads.length > beforeLegacy.reads && realLog.legacyWrites.length === beforeLegacy.writes,
        { readFallback, legacyReads: realLog.legacyReads });

      // 恢复后允许重试同一幂等键成功（证明写失败不换键、不伪造成功）
      forceFail = null;
      const retry = await sandbox.mobileApi('/api/mobile/patrol/submit', { content: '503 写失败后重试', clientRequestId: 'r07-wpc-real-503-w' });
      const retryCount = await withClient(DB_NAME, async (c) => (await c.query(
        'SELECT count(*)::int n FROM public.r04_grid_inspection_records WHERE client_request_id=$1', ['r07-wpc-real-503-w']
      )).rows[0].n);
      check('B-07', '写失败后同键重试成功仅落 1 行（幂等键保持，之前失败未伪造落库）',
        retry && retry.status === 200 && retry.body && retry.body.success === true && retryCount === 1,
        { retryStatus: retry && retry.status, retryCount });
    } finally {
      // 停止自有 Express 子进程
      if (serverChild) {
        const c = serverChild;
        serverChild = null;
        c.kill('SIGTERM');
        await new Promise((resolve) => {
          const t = setTimeout(() => { try { spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F']); } catch (_) {} resolve(); }, 6000);
          c.once('exit', () => { clearTimeout(t); resolve(); });
        });
        await new Promise((r) => setTimeout(r, 400));
      }
      outStream.end();
    }
    // 确认自有端口已释放（非 5876）
    const portStillListening = await new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(true); });
      s.once('error', () => resolve(false));
      s.setTimeout(1200, () => { s.destroy(); resolve(false); });
    });
    check('B-08', `自有临时端口 ${port} 停止后已无监听`, portStillListening === false, { portStillListening });

    // ============ C. 小程序同源修复静态断言 ============
    const mpCheck = fs.readFileSync(path.join(ROOT, 'miniprogram/miniprogram/pages/check/check.ts'), 'utf8');
    const mpConfirm = fs.readFileSync(path.join(ROOT, 'miniprogram/miniprogram/pages/confirm/confirm.ts'), 'utf8');
    const mpWrite = fs.readFileSync(path.join(ROOT, 'miniprogram/miniprogram/api/r05BusinessWrite.ts'), 'utf8');
    check('C-01', '小程序 check.ts 不再按部门文字/网格推断或回退“未指定乡镇”',
      !/\|\|\s*'未指定乡镇'/.test(mpCheck) && !/employee\.department|department/.test(mpCheck) && !/return '未指定乡镇'/.test(mpCheck), null);
    check('C-02', '小程序 confirm.ts 不再按部门文字/网格推断或回退“未指定乡镇”',
      !/draft\.grid \|\| dept \|\| '未指定乡镇'/.test(mpConfirm) && !/resolveTownshipCode|dept/.test(mpConfirm), null);
    check('C-03', '小程序 r05BusinessWrite.ts 的 townshipCode 可选且空值/占位符不上送',
      /townshipCode\?: string/.test(mpWrite) && /if \(townshipCode && townshipCode !== '未指定乡镇'\) body\.townshipCode = townshipCode;?/.test(mpWrite), null);
  } catch (err) {
    check('FATAL', 'WP-C 测试执行异常', false, { error: redact(err && err.stack ? err.stack : err) });
  } finally {
    // 清理自有库
    try { if (serverChild) { try { serverChild.kill('SIGTERM'); } catch (_) {} } await dropOwnDb(); }
    catch (e) { cleanupErrors.push('DROP ' + DB_NAME + ': ' + e.message); }
    const finalDbs = new Set(await listDbNames());
    if (finalDbs.has(DB_NAME)) cleanupErrors.push(`自有库 ${DB_NAME} 未删净`);
    const lost = [...preExistingDbs].filter((d) => !OWNED_DBS.has(d) && !finalDbs.has(d));
    if (lost.length) cleanupErrors.push('预存数据库丢失（严重违规）: ' + lost.join(','));

    // 端口核验：不得遗留自有子进程（无法枚举时以连接失败为准）
    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;
    const exitCode = failed > 0 || cleanupErrors.length > 0 ? 1 : 0;
    const summary = {
      ok: exitCode === 0,
      suite: 'test-r07-wpc-h5-pg-prep',
      branch: 'fix/r07-wpc-h5-pg-prep',
      passed, total: results.length, failed, exitCode,
      startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - startedMs,
      database: { owned: DB_NAME, templateUsedReadOnly: TEMPLATE_DB, templateAvailable: templateUsed },
      ownedDatabaseDropped: !finalDbs.has(DB_NAME),
      preExistingDatabasesPreserved: lost.length === 0,
      preExistingDatabaseCount: [...preExistingDbs].filter((d) => !OWNED_DBS.has(d)).length,
      cleanupErrors,
      results,
    };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`\nSummary: ${passed}/${results.length} passed, exitCode=${exitCode}, resultJson=${RESULT_JSON}`);
    if (cleanupErrors.length) console.log('Cleanup errors:', JSON.stringify(cleanupErrors));
    process.exitCode = exitCode;
  }
}

main().catch((e) => { console.error('FATAL:', e && e.stack ? e.stack : e); process.exit(2); });
