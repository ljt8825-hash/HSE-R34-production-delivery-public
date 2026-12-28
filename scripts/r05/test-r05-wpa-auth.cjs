/**
 * HSE-R05 WP-A：生产认证授权核心路径 —— 真实 PG + 真实 TCP HTTP + 真实 JWT 测试（零认证桩）
 *
 * 覆盖：
 *   1. 真实 authMiddleware + h5Auth + mobileV1（含 mobileAuthGuard + routeRbac）+ hseV1AdminRead + authRouter，
 *      连接隔离库 test_hse_r05_wpa（启动即断言 current_database 与 pool options）。
 *   2. H5 登录（bcrypt + login_attempts 锁定 + 唯一账号/手机号 + 员工身份闭环）、clientChannel='h5'
 *      跳过微信绑定但不放宽 MP 门禁、refresh/logout/禁用/软删/角色变更闭环。
 *   3. productionSecurity 配置校验、CORS origin 判定、HTTPS 强制与安全头（含真实 Express HTTP 中间件验证）。
 *   4. Worker /hse-api/* 代理：真实 TCP 客户端 → 本地 Worker HTTP 服务器（真实 worker/index.js fetch handler）
 *      → 本地模拟后端 HTTP 服务器（记录 method/path/headers/原始 body 字节）；
 *      另含 Worker → 真实 Express 后端 → 真实 PG 端到端链路。
 *      Feishu 回退验证使用本地函数桩，如实标注 MOCK_FEISHU_FALLBACK（不访问任何真实飞书/外网）。
 *
 * 红线：不连接非 test_ 库；端口仅用 5921-5929（被占则报错）；不读 server/.env；测完关闭全部 server/pool。
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');

const DB_NAME = 'test_hse_r05_wpa';
const serverRequire = createRequire(path.resolve(__dirname, '..', '..', 'server', 'package.json'));
require('./r05-test-env.cjs').setupIsolatedEnv(DB_NAME, {
  JWT_ACCESS_EXPIRES_IN: '12h',
  ATTACHMENT_STORAGE_DRIVER: 'mock',
  FEISHU_SYNC_ENABLED: 'false',
  WPS_GRID_SYNC: 'false',
  WX_MINIPROGRAM_SECRET: '',
  RATE_LIMIT_MAX_REQUESTS: '1000000',
});
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_DB;
delete process.env.PGHOST;
delete process.env.PGPORT;
delete process.env.PGUSER;
delete process.env.PGPASSWORD;
delete process.env.WX_MINIPROGRAM_APPID;
process.env.DB_DATABASE = DB_NAME;

const express = serverRequire('express');
const cors = serverRequire('cors');
const bcrypt = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');
const { Pool } = serverRequire('pg');

const { pool: serverPool } = require('../../server/config/db');
assert.strictEqual(serverPool.options.host, '127.0.0.1');
assert.strictEqual(serverPool.options.database, DB_NAME, 'server pool 必须连接 test_hse_r05_wpa');

const {
  authMiddleware, requireRole, generateAccessToken, generateRefreshToken,
  JWT_SECRET, JWT_REFRESH_SECRET,
} = require('../../server/middleware/auth');
const { mobileAuthGuard } = require('../../server/middleware/mobileAuth');
const { createH5AuthRouter } = require('../../server/routes/h5Auth');
const authRouter = require('../../server/routes/auth');
const mobileV1Router = require('../../server/routes/mobileV1');
const hseV1AdminRead = require('../../server/routes/hseV1AdminRead');
const { WECHAT_APPID } = require('../../server/constants/r03Contracts');
const {
  validateProductionSecurityConfig,
  assertProductionSecurityConfig,
  createCorsOriginValidator,
  httpsEnforcementMiddleware,
  securityHeadersMiddleware,
} = require('../../server/services/productionSecurity');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WORKER_DIR = path.join(REPO_ROOT, 'grid-mobile-cloudflare', 'worker');
const WORKER_ENTRY_URL = pathToFileURL(path.join(WORKER_DIR, 'index.js')).href;
const HSE_PROXY_MODULE_URL = pathToFileURL(path.join(WORKER_DIR, 'hseProxy.js')).href;

const PASSWORD = 'TEST_ONLY_R05aRealPass!2026';
const MOCK_FEISHU_LABEL = 'MOCK_FEISHU_FALLBACK=仅本地回退函数桩，不访问真实飞书';
const RESULTS = [];
let passCount = 0;
let failCount = 0;

async function test(id, name, fn) {
  try {
    await fn();
    RESULTS.push({ id, name, status: 'PASS' });
    passCount++;
    console.log(`  PASS  ${id}  ${name}`);
  } catch (e) {
    RESULTS.push({ id, name, status: 'FAIL', error: (e && e.message) || String(e) });
    failCount++;
    console.log(`  FAIL  ${id}  ${name}\n        ${(e && e.stack) || e}`);
  }
}

function assertNoSensitiveLeak(body) {
  const s = JSON.stringify(body == null ? {} : body).toLowerCase();
  for (const kw of ['password_hash', 'jwt_secret', 'postgres://', 'connectionstring', 'at hash']) {
    assert(!s.includes(kw), '响应疑似泄漏敏感信息: ' + kw);
  }
  assert(!s.includes(JWT_SECRET.toLowerCase()));
  assert(!s.includes(JWT_REFRESH_SECRET.toLowerCase()));
}

const USED_PORTS = new Set();
async function listenPreferred(server, preferredList) {
  for (const port of preferredList) {
    if (USED_PORTS.has(port)) continue;
    try {
      await new Promise((resolve, reject) => {
        const onErr = (e) => { server.removeListener('listening', onOk); reject(e); };
        const onOk = () => { server.removeListener('error', onErr); resolve(); };
        server.once('error', onErr);
        server.once('listening', onOk);
        server.listen(port, '127.0.0.1');
      });
      USED_PORTS.add(port);
      return port;
    } catch (e) {
      if (e && (e.code === 'EADDRINUSE' || e.code === 'EACCES')) continue;
      throw e;
    }
  }
  throw new Error('5921-5929 无可用临时端口');
}

async function closeServer(server) {
  if (!server || !server.listening) return;
  try { server.closeAllConnections && server.closeAllConnections(); } catch (_e) {}
  await new Promise((resolve) => server.close(() => resolve()));
}

async function httpRaw(base, p, opts = {}) {
  const headers = { Accept: 'application/json', ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
  let body;
  if (opts.rawBody !== undefined) {
    body = opts.rawBody;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 10000);
  try {
    const res = await fetch(base + p, {
      method: opts.method || (body !== undefined ? 'POST' : 'GET'),
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_e) { json = null; }
    const hdrs = {};
    res.headers.forEach((v, k) => { hdrs[k.toLowerCase()] = v; });
    return { status: res.status, headers: hdrs, text, json, buf };
  } finally {
    clearTimeout(timer);
  }
}

function httpRawPath(port, literalPath, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: literalPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) {}
        resolve({ status: res.statusCode, json, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const usersInfo = {};
const empIds = {};

async function cleanupFixtures(db) {
  await db.query('DELETE FROM public.token_blacklist WHERE user_id IN (SELECT id FROM public.users WHERE username LIKE $1)', ['R05A_%']);
  await db.query('DELETE FROM public.wechat_user_bindings WHERE user_id IN (SELECT id FROM public.users WHERE username LIKE $1) OR employee_id IN (SELECT id FROM public.employee WHERE employee_code LIKE $1)', ['R05A_%']);
  await db.query('DELETE FROM public.login_attempts WHERE username LIKE $1', ['R05A_%']);
  await db.query('DELETE FROM public.sys_operation_log WHERE user_id IN (SELECT id FROM public.users WHERE username LIKE $1)', ['R05A_%']);
  await db.query('DELETE FROM public.users WHERE username LIKE $1', ['R05A_%']);
  await db.query('DELETE FROM public.employee WHERE employee_code LIKE $1', ['R05A_%']);
}

async function seedFixtures(db) {
  await cleanupFixtures(db);
  const hash = await bcrypt.hash(PASSWORD, 10);

  async function addEmp(key, code, name, isDeleted = false) {
    const r = await db.query(
      'INSERT INTO public.employee (employee_code, name, department, is_deleted) VALUES ($1, $2, $3, $4) RETURNING id',
      [code, name, 'R05A_测试部门', isDeleted]
    );
    empIds[key] = Number(r.rows[0].id);
  }

  await addEmp('h5', 'R05A_EMP_H5', 'R05A_H5员工');
  await addEmp('h5mgr', 'R05A_EMP_H5MGR', 'R05A_H5经理');
  await addEmp('h5admin', 'R05A_EMP_H5ADMIN', 'R05A_H5管理员');
  await addEmp('mp', 'R05A_EMP_MP', 'R05A_MP员工');
  await addEmp('mpnobind', 'R05A_EMP_MPNB', 'R05A_MP无绑定');
  await addEmp('viewer', 'R05A_EMP_VIEWER', 'R05A_查看者');
  await addEmp('lock', 'R05A_EMP_LOCK', 'R05A_锁定测试');
  await addEmp('softdel', 'R05A_EMP_DEL', 'R05A_软删员工', true);
  await addEmp('noemp', 'R05A_EMP_UNUSED', 'R05A_备用员工');
  await addEmp('namecheck', 'R05A_EMP_NAME', 'R05A姓名绝不匹配');
  await addEmp('logout', 'R05A_EMP_LOGOUT', 'R05A_登出测试');
  await addEmp('disable', 'R05A_EMP_DISABLE', 'R05A_禁用测试');
  await addEmp('rolechg', 'R05A_EMP_ROLECHG', 'R05A_角色变更');
  await addEmp('other', 'R05A_EMP_OTHER', 'R05A_另一员工');

  async function addUser(key, username, opts) {
    const r = await db.query(
      `INSERT INTO public.users (username, password_hash, real_name, role, department, phone, is_active, employee_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, username, role`,
      [
        username,
        hash,
        opts.realName || username + '_real',
        opts.role || 'grid_inspector',
        'R05A_测试部门',
        opts.phone || null,
        opts.isActive !== false,
        opts.employeeId != null ? opts.employeeId : null,
      ]
    );
    usersInfo[key] = r.rows[0];
  }

  await addUser('h5', 'R05A_h5user', { employeeId: empIds.h5, phone: '13900050101', role: 'grid_inspector' });
  await addUser('h5mgr', 'R05A_h5mgr', { employeeId: empIds.h5mgr, phone: '13900050102', role: 'hse_manager' });
  await addUser('h5admin', 'R05A_h5admin', { employeeId: empIds.h5admin, phone: '13900050103', role: 'admin' });
  await addUser('mp', 'R05A_mpuser', { employeeId: empIds.mp, phone: '13900050104', role: 'grid_inspector' });
  await addUser('mpnobind', 'R05A_mpnobind', { employeeId: empIds.mpnobind, phone: '13900050105', role: 'grid_inspector' });
  await addUser('viewer', 'R05A_viewer', { employeeId: empIds.viewer, phone: '13900050106', role: 'viewer' });
  await addUser('lock', 'R05A_lockuser', { employeeId: empIds.lock, phone: '13900050107', role: 'grid_inspector' });
  await addUser('softdel', 'R05A_softdeluser', { employeeId: empIds.softdel, phone: '13900050108', role: 'grid_inspector' });
  await addUser('noemp', 'R05A_noempuser', { employeeId: null, phone: '13900050109', role: 'grid_inspector' });
  await addUser('inactive', 'R05A_inactiveuser', { employeeId: empIds.noemp, phone: '13900050110', role: 'grid_inspector', isActive: false });
  await addUser('namecheck', 'R05A_nameuser', { employeeId: empIds.namecheck, phone: '13900050111', role: 'grid_inspector', realName: 'R05A姓名绝不匹配' });
  await addUser('logout', 'R05A_logoutuser', { employeeId: empIds.logout, phone: '13900050112', role: 'grid_inspector' });
  await addUser('disable', 'R05A_disableuser', { employeeId: empIds.disable, phone: '13900050113', role: 'grid_inspector' });
  await addUser('rolechg', 'R05A_rolechguser', { employeeId: empIds.rolechg, phone: '13900050114', role: 'admin' });
  await addUser('dup1', 'R05A_dupphone1', { employeeId: empIds.other, phone: '13900059999', role: 'grid_inspector' });
  await addUser('dup2', 'R05A_dupphone2', { employeeId: empIds.other, phone: '13900059999', role: 'grid_inspector' });

  await db.query(
    `INSERT INTO public.wechat_user_bindings
       (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'active', 'password', NOW() - INTERVAL '1 hour', NOW(), NOW())`,
    [WECHAT_APPID, 'R05A_openid_mp_1', usersInfo.mp.id, empIds.mp]
  );
}

async function loginH5(base, username, password = PASSWORD) {
  const res = await httpRaw(base, '/api/h5/auth/login', { method: 'POST', body: { username, password } });
  assert.strictEqual(res.status, 200, 'loginH5 failed: ' + res.status + ' ' + res.text);
  return res.json.data;
}

async function main() {
  const externalPool = new Pool({
    host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only', database: DB_NAME, max: 5,
  });
  const db = externalPool;
  const dbNameCheck = await db.query('SELECT current_database() AS db');
  assert.strictEqual(dbNameCheck.rows[0].db, DB_NAME);
  assert(dbNameCheck.rows[0].db.startsWith('test_'));

  // 外网安全网：拦截一切指向真实飞书/微信/WxPusher 的 fetch
  const realFetch = globalThis.fetch.bind(globalThis);
  const externalNetworkAttempts = [];
  globalThis.fetch = function (input, init) {
    const u = typeof input === 'string' ? input : (input && input.url) || '';
    if (/open\.feishu\.cn|api\.weixin\.qq\.com|wxpusher\.zjiecode\.com/i.test(String(u))) {
      externalNetworkAttempts.push(String(u));
      return Promise.reject(new Error('BLOCKED_EXTERNAL_NETWORK_IN_LOCAL_TEST'));
    }
    return realFetch(input, init);
  };

  const openedServers = [];
  let backendBase = '';
  let mockBase = '';
  let workerBase = '';
  let mockBackendServer = null;
  let workerServer = null;
  let workerModule = null;
  let hseProxyModule = null;

  try {
    await seedFixtures(db);

    // 模拟 DB 写黑名单失败的 dbPool 包装（仅故障注入 token_blacklist INSERT，其余透传真实 pool，认证链路零桩）
    const failingBlacklistDb = {
      query(sql, params) {
        if (/INSERT\s+INTO\s+token_blacklist/i.test(String(sql))) {
          return Promise.reject(new Error('SIMULATED_PG_WRITE_FAILURE'));
        }
        return serverPool.query(sql, params);
      },
    };

    // 1) 真实 Express 后端（零 auth 桩，与 app.js 挂载语义一致）
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api', authMiddleware);
    app.use('/api/h5/auth', createH5AuthRouter({ dbPool: serverPool }));
    app.use('/api/h5-faildb/auth', createH5AuthRouter({ dbPool: failingBlacklistDb }));
    app.use('/api/auth', authRouter);
    app.use('/api/mobile/v1', mobileV1Router);
    app.use('/api/hse/v1', authMiddleware, requireRole('admin', 'hse_manager'), hseV1AdminRead);

    const backendServer = http.createServer(app);
    openedServers.push(backendServer);
    const backendPort = await listenPreferred(backendServer, [5921, 5922, 5923, 5924, 5925, 5926, 5927, 5928, 5929]);
    backendBase = 'http://127.0.0.1:' + backendPort;

    // 2) 本地模拟后端（Worker mock 上游）：记录全部请求细节，按队列返回受控响应
    const mockHits = [];
    const mockQueue = [];
    mockBackendServer = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const buf = Buffer.concat(chunks);
        const hit = { method: req.method, url: req.url, headers: req.headers, body: buf, index: mockHits.length };
        mockHits.push(hit);
        const spec = mockQueue.length > 0 ? mockQueue.shift() : null;
        if (spec && spec.delayMs) {
          await new Promise((r) => setTimeout(r, spec.delayMs));
        }
        const status = (spec && spec.status) || 200;
        const payload = spec && spec.json !== undefined
          ? spec.json
          : { ok: true, method: req.method, upstreamUrl: req.url, bodySha256: crypto.createHash('sha256').update(buf).digest('hex') };
        const headers = { 'Content-Type': 'application/json; charset=utf-8', ...((spec && spec.headers) || {}) };
        res.writeHead(status, headers);
        res.end(JSON.stringify(payload));
      });
    });
    openedServers.push(mockBackendServer);
    const mockPort = await listenPreferred(mockBackendServer, [5922, 5923, 5924, 5925, 5926, 5927, 5928, 5929, 5921]);
    mockBase = 'http://127.0.0.1:' + mockPort;

    workerModule = await import(WORKER_ENTRY_URL);
    hseProxyModule = await import(HSE_PROXY_MODULE_URL);

    let currentWorkerEnv = {};
    workerServer = http.createServer(async (req, res) => {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const buf = Buffer.concat(chunks);
        const port = workerServer.address().port;
        const init = { method: req.method, headers: req.headers };
        if (req.method !== 'GET' && req.method !== 'HEAD' && buf.length > 0) init.body = buf;
        const webReq = new Request('http://127.0.0.1:' + port + req.url, init);
        const webRes = await workerModule.default.fetch(webReq, currentWorkerEnv, { waitUntil() {}, passThroughOnException() {} });
        const resHeaders = {};
        webRes.headers.forEach((v, k) => { resHeaders[k] = v; });
        res.writeHead(webRes.status, resHeaders);
        res.end(Buffer.from(await webRes.arrayBuffer()));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    openedServers.push(workerServer);
    const workerPort = await listenPreferred(workerServer, [5923, 5924, 5925, 5926, 5927, 5928, 5929, 5921, 5922]);
    workerBase = 'http://127.0.0.1:' + workerPort;

    console.log(`SERVERS_READY backend=${backendBase} mock=${mockBase} worker=${workerBase}`);

    // =====================================================================
    // A. H5 登录与身份闭环
    // =====================================================================
    await test('A01', 'H5 正确密码登录返回后端 JWT（type/jti/clientChannel=\'h5\'/过期时间一致）', async () => {
      const r = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_h5user', password: PASSWORD } });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.code, 0);
      assert.strictEqual(r.json.success, true);
      const d = r.json.data;
      assert(d.accessToken && d.token === d.accessToken && d.refreshToken);
      const at = jwt.verify(d.accessToken, JWT_SECRET);
      const rt = jwt.verify(d.refreshToken, JWT_REFRESH_SECRET);
      assert.strictEqual(at.type, 'access');
      assert.strictEqual(at.clientChannel, 'h5');
      assert.strictEqual(at.id, usersInfo.h5.id);
      assert(at.jti);
      assert.strictEqual(at.exp - at.iat, 12 * 3600);
      assert.strictEqual(rt.type, 'refresh');
      assert.strictEqual(rt.clientChannel, 'h5');
      assert(rt.jti);
      assert.strictEqual(rt.exp - rt.iat, 7 * 24 * 3600);
      assert.strictEqual(d.employee.employeeId, empIds.h5);
      assertNoSensitiveLeak(r.json);
    });

    await test('A02', '无微信绑定的 H5 用户凭后端 token 直接访问 /api/mobile/v1/me 与 /summary 200', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      const me = await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken });
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.json.data.user.username, 'R05A_h5user');
      assert.strictEqual(me.json.data.employee.employeeId, empIds.h5);
      assert.strictEqual(me.json.data.binding.bound, false);
      const sum = await httpRaw(backendBase, '/api/mobile/v1/summary', { token: d.accessToken });
      assert.strictEqual(sum.status, 200, sum.text);
      assert.strictEqual(sum.json.ok, true);
      const patrol = await httpRaw(backendBase, '/api/mobile/v1/patrol/records', { token: d.accessToken });
      assert.strictEqual(patrol.status, 200, patrol.text);
    });

    await test('A03', '兼容唯一手机号登录；非唯一手机号拒绝 409', async () => {
      const byPhone = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: '13900050101', password: PASSWORD } });
      assert.strictEqual(byPhone.status, 200);
      assert.strictEqual(byPhone.json.data.user.username, 'R05A_h5user');
      const dup = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: '13900059999', password: PASSWORD } });
      assert.strictEqual(dup.status, 409);
      await db.query('DELETE FROM login_attempts WHERE username IN ($1)', ['13900059999']);
    });

    await test('A04', '绝不按姓名匹配账号或推断 employee_id（输入真实姓名登录 401）', async () => {
      const r = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A姓名绝不匹配', password: PASSWORD } });
      assert.strictEqual(r.status, 401);
      const ok = await loginH5(backendBase, 'R05A_nameuser');
      const me = await httpRaw(backendBase, '/api/mobile/v1/me', { token: ok.accessToken });
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.json.data.employee.employeeId, empIds.namecheck);
      await db.query('DELETE FROM login_attempts WHERE username = $1', ['R05A姓名绝不匹配']);
    });

    await test('A05', '错密码 401 且写入 login_attempts 失败记录', async () => {
      await db.query('DELETE FROM login_attempts WHERE username = $1', ['R05A_h5user']);
      const r = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_h5user', password: 'TEST_ONLY_Aa1!83c477ab25b22335' } });
      assert.strictEqual(r.status, 401);
      assertNoSensitiveLeak(r.json);
      const cnt = await db.query('SELECT count(*)::int AS c FROM login_attempts WHERE username = $1 AND success = false', ['R05A_h5user']);
      assert(cnt.rows[0].c >= 1, '应记录失败次数');
      await db.query('DELETE FROM login_attempts WHERE username = $1', ['R05A_h5user']);
    });

    await test('A06', '连续错密码达上限锁定 423，清理失败记录后恢复登录', async () => {
      await db.query('DELETE FROM login_attempts WHERE username = $1', ['R05A_lockuser']);
      const preToken = (await loginH5(backendBase, 'R05A_lockuser')).accessToken;
      for (let i = 0; i < 5; i++) {
        const r = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_lockuser', password: 'TEST_ONLY_Aa1!d7b65b69cc44acac' + i } });
        assert.strictEqual(r.status, 401, `第 ${i + 1} 次应 401`);
      }
      const lockedLogin = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_lockuser', password: PASSWORD } });
      assert.strictEqual(lockedLogin.status, 423, '第 6 次应 423 锁定');
      assert.strictEqual(lockedLogin.json.errorCode, 'ACCOUNT_LOCKED');
      // 已签发 token 在 mobileAuthGuard 也触发锁定检查（证明 H5 未跳过锁定）
      const lockedMe = await httpRaw(backendBase, '/api/mobile/v1/me', { token: preToken });
      assert.strictEqual(lockedMe.status, 423);
      await db.query('DELETE FROM login_attempts WHERE username = $1', ['R05A_lockuser']);
      const recovered = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_lockuser', password: PASSWORD } });
      assert.strictEqual(recovered.status, 200, '清理失败后应恢复登录');
    });

    await test('A07', '停用账号登录 403、无 employee_id 403、软删员工 409（身份链 fail-closed）', async () => {
      const dis = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_inactiveuser', password: PASSWORD } });
      assert.strictEqual(dis.status, 403);
      const noEmp = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_noempuser', password: PASSWORD } });
      assert.strictEqual(noEmp.status, 403);
      assert.strictEqual(noEmp.json.errorCode, 'EMPLOYEE_NOT_BOUND');
      const del = await httpRaw(backendBase, '/api/h5/auth/login', { method: 'POST', body: { username: 'R05A_softdeluser', password: PASSWORD } });
      assert.strictEqual(del.status, 409);
      assert.strictEqual(del.json.errorCode, 'EMPLOYEE_DELETED');
    });

    await test('A08', '伪造 clientChannel（错误密钥/refresh 密钥/refresh 当 access）一律 401', async () => {
      const claims = { id: usersInfo.h5.id, username: 'R05A_h5user', role: 'admin', realName: 'x', clientChannel: 'h5' };
      const wrongKey = jwt.sign({ ...claims, type: 'access' }, 'attacker-wrong-secret-0123456789abcdef0123456789', { expiresIn: '1h', jwtid: crypto.randomUUID() });
      const withRefreshSecret = jwt.sign({ ...claims, type: 'access' }, JWT_REFRESH_SECRET, { expiresIn: '1h', jwtid: crypto.randomUUID() });
      const refreshAsAccess = (await loginH5(backendBase, 'R05A_h5user')).refreshToken;
      for (const t of [wrongKey, withRefreshSecret, refreshAsAccess]) {
        const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: t });
        assert.strictEqual(r.status, 401);
      }
      // 伪造高权限 role 但用错密钥也无法通过 authMiddleware 实时查库覆盖
      const forgedRoleToken = jwt.sign({ ...claims, role: 'system_admin', type: 'access' }, 'another-bad-secret', { expiresIn: '1h', jwtid: crypto.randomUUID() });
      const r2 = await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: forgedRoleToken });
      assert.strictEqual(r2.status, 401);
    });

    await test('A09', 'PUBLIC_ROUTES 精确放行：GET /h5/auth/me、GET login、GET refresh、login 子路径均 401 非公开', async () => {
      for (const [method, p] of [
        ['GET', '/api/h5/auth/me'],
        ['GET', '/api/h5/auth/login'],
        ['GET', '/api/h5/auth/refresh'],
        ['POST', '/api/h5/auth/login/extra'],
      ]) {
        const r = await httpRaw(backendBase, p, { method });
        assert.strictEqual(r.status, 401, `${method} ${p} 应 401 而非公开`);
      }
    });

    // =====================================================================
    // B. mobileAuthGuard H5 门禁边界与非 H5 原样兼容
    // =====================================================================
    await test('B01', '非 h5（无 clientChannel）无微信绑定 token 仍 401 WECHAT_BINDING_REQUIRED', async () => {
      const t = generateAccessToken({ id: usersInfo.mpnobind.id, username: 'R05A_mpnobind', role: 'grid_inspector', realName: 'x' });
      const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: t });
      assert.strictEqual(r.status, 401);
      assert.strictEqual(r.json.errorCode, 'WECHAT_BINDING_REQUIRED');
    });

    await test('B02', 'clientChannel="miniprogram" 无微信绑定仍 401 WECHAT_BINDING_REQUIRED', async () => {
      const t = generateAccessToken({ id: usersInfo.mpnobind.id, username: 'R05A_mpnobind', role: 'grid_inspector', realName: 'x', clientChannel: 'miniprogram' });
      const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: t });
      assert.strictEqual(r.status, 401);
      assert.strictEqual(r.json.errorCode, 'WECHAT_BINDING_REQUIRED');
    });

    await test('B03', '有 active 微信绑定 MP 用户非 h5 token 200，解绑后 401 REVOKED，恢复后 200', async () => {
      const t = generateAccessToken({ id: usersInfo.mp.id, username: 'R05A_mpuser', role: 'grid_inspector', realName: 'x', clientChannel: 'miniprogram' });
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: t })).status, 200);
      try {
        await db.query(`UPDATE public.wechat_user_bindings SET bind_status = 'unbound', updated_at = NOW() WHERE user_id = $1`, [usersInfo.mp.id]);
        const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: t });
        assert.strictEqual(r.status, 401);
        assert.strictEqual(r.json.errorCode, 'WECHAT_BINDING_REVOKED');
      } finally {
        await db.query(`UPDATE public.wechat_user_bindings SET bind_status = 'active', updated_at = NOW() WHERE user_id = $1`, [usersInfo.mp.id]);
      }
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: t })).status, 200);
    });

    await test('B04', 'MP token iat 早于 bound_at 拒绝 401 WECHAT_TOKEN_BEFORE_BINDING', async () => {
      const t = generateAccessToken({ id: usersInfo.mp.id, username: 'R05A_mpuser', role: 'grid_inspector', realName: 'x' });
      try {
        await db.query(`UPDATE public.wechat_user_bindings SET bound_at = NOW() + INTERVAL '1 hour' WHERE user_id = $1`, [usersInfo.mp.id]);
        const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: t });
        assert.strictEqual(r.status, 401);
        assert.strictEqual(r.json.errorCode, 'WECHAT_TOKEN_BEFORE_BINDING');
      } finally {
        await db.query(`UPDATE public.wechat_user_bindings SET bound_at = NOW() - INTERVAL '1 hour' WHERE user_id = $1`, [usersInfo.mp.id]);
      }
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: t })).status, 200);
    });

    await test('B05', 'H5 渠道遇微信绑定 employee_id 与权威 employee_id 不一致仍拒绝 409', async () => {
      const h5Login = await loginH5(backendBase, 'R05A_mpuser'); // 有绑定的用户也可 H5 登录
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: h5Login.accessToken })).status, 200);
      try {
        await db.query('UPDATE public.wechat_user_bindings SET employee_id = $1 WHERE user_id = $2', [empIds.h5, usersInfo.mp.id]);
        const r = await httpRaw(backendBase, '/api/mobile/v1/me', { token: h5Login.accessToken });
        assert.strictEqual(r.status, 409);
        assert.strictEqual(r.json.errorCode, 'EMPLOYEE_MISMATCH');
      } finally {
        await db.query('UPDATE public.wechat_user_bindings SET employee_id = $1 WHERE user_id = $2', [empIds.mp, usersInfo.mp.id]);
      }
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: h5Login.accessToken })).status, 200);
    });

    await test('B06', 'H5 token 下员工被软删 / employee_id 解绑后 mobile/v1 与 refresh 均拒绝（不放宽身份链）', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      try {
        await db.query('UPDATE public.employee SET is_deleted = true WHERE id = $1', [empIds.h5]);
        const me = await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken });
        assert.strictEqual(me.status, 409);
        assert.strictEqual(me.json.errorCode, 'EMPLOYEE_DELETED');
        const ref = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: d.refreshToken } });
        assert(ref.status >= 400, '员工软删后 refresh 必须拒绝');
      } finally {
        await db.query('UPDATE public.employee SET is_deleted = false WHERE id = $1', [empIds.h5]);
      }
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken })).status, 200);
    });

    // =====================================================================
    // C. H5 token 访问 PC /api/hse/v1（保持原 PC 角色规则）
    // =====================================================================
    await test('C01', 'H5 viewer 访问 /api/hse/v1 403（按 PC 角色规则拒绝）', async () => {
      const d = await loginH5(backendBase, 'R05A_viewer');
      const r1 = await httpRaw(backendBase, '/api/hse/v1/training/activities', { token: d.accessToken });
      assert.strictEqual(r1.status, 403);
      const r2 = await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken });
      assert.strictEqual(r2.status, 403);
      // viewer 访问 mobile/v1 patrol 也按矩阵 403
      const r3 = await httpRaw(backendBase, '/api/mobile/v1/patrol/records', { token: d.accessToken });
      assert.strictEqual(r3.status, 403);
    });

    await test('C02', 'H5 grid_inspector 访问 /api/hse/v1 403', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      assert.strictEqual((await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken })).status, 403);
    });

    await test('C03', 'H5 hse_manager（无微信绑定）访问 /api/hse/v1 200（真实 PG）', async () => {
      const d = await loginH5(backendBase, 'R05A_h5mgr');
      const r1 = await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken });
      assert.strictEqual(r1.status, 200, r1.text);
      assert.strictEqual(r1.json.code, 0);
      const r2 = await httpRaw(backendBase, '/api/hse/v1/training/activities', { token: d.accessToken });
      assert.strictEqual(r2.status, 200);
    });

    await test('C04', 'H5 admin 访问 /api/hse/v1/hazard/list 200', async () => {
      const d = await loginH5(backendBase, 'R05A_h5admin');
      const r = await httpRaw(backendBase, '/api/hse/v1/hazard/list', { token: d.accessToken });
      assert.strictEqual(r.status, 200, r.text);
    });

    // =====================================================================
    // D. refresh / logout / 禁用 / 角色变更闭环
    // =====================================================================
    await test('D01', '/api/h5/auth/refresh 换发新 access（保留 clientChannel="h5"）且可访问 mobile/v1', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      const r = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: d.refreshToken } });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(r.json.code, 0);
      assert.strictEqual(r.json.success, true);
      const newAt = r.json.data.accessToken;
      assert(newAt && r.json.data.token === newAt);
      const decoded = jwt.verify(newAt, JWT_SECRET);
      assert.strictEqual(decoded.clientChannel, 'h5');
      assert.strictEqual(decoded.type, 'access');
      assert.notStrictEqual(decoded.jti, jwt.decode(d.accessToken).jti);
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: newAt })).status, 200);
    });

    await test('D02', 'refresh 拒绝 access token、垃圾串、非 H5 渠道 refresh token（防渠道升级绕过微信绑定）', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      for (const bad of [d.accessToken, 'garbage.jwt.token', '']) {
        const r = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: bad } });
        assert.strictEqual(r.status, 401, '坏 token 应 401');
      }
      // 非 H5（MP）refresh token 不可在 H5 入口换出免绑定 H5 access token
      const mpRefresh = generateRefreshToken({ id: usersInfo.mpnobind.id, username: 'R05A_mpnobind', role: 'grid_inspector', realName: 'x' });
      const rMp = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: mpRefresh } });
      assert.strictEqual(rMp.status, 401);
      const mpChannelRefresh = generateRefreshToken({ id: usersInfo.mpnobind.id, username: 'R05A_mpnobind', role: 'grid_inspector', realName: 'x', clientChannel: 'miniprogram' });
      const rMp2 = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: mpChannelRefresh } });
      assert.strictEqual(rMp2.status, 401);
    });

    await test('D03', '现有 PC /api/auth/refresh 也保留 clientChannel（最小补齐生效）', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      const r = await httpRaw(backendBase, '/api/auth/refresh', { method: 'POST', body: { refreshToken: d.refreshToken } });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(r.json.code, 0);
      assert.strictEqual(typeof r.json.data, 'string');
      const decoded = jwt.verify(r.json.data, JWT_SECRET);
      assert.strictEqual(decoded.clientChannel, 'h5');
    });

    await test('D04', 'logout 将 access jti 与本人 refresh jti 写入黑名单：旧 access 401、旧 refresh 401、其它会话不受影响', async () => {
      const s1 = await loginH5(backendBase, 'R05A_logoutuser');
      const s2 = await loginH5(backendBase, 'R05A_logoutuser');
      const out = await httpRaw(backendBase, '/api/h5/auth/logout', {
        token: s1.accessToken,
        method: 'POST',
        body: { refreshToken: s1.refreshToken },
      });
      assert.strictEqual(out.status, 200);
      assert.strictEqual(out.json.success, true);
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: s1.accessToken })).status, 401);
      const ref = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: s1.refreshToken } });
      assert.strictEqual(ref.status, 401);
      const bl = await db.query(
        'SELECT token_jti FROM public.token_blacklist WHERE token_jti IN ($1, $2)',
        [jwt.decode(s1.accessToken).jti, jwt.decode(s1.refreshToken).jti]
      );
      assert.strictEqual(bl.rows.length, 2, 'access 与 refresh 的 jti 均应入库 token_blacklist');
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: s2.accessToken })).status, 200, '未注销的另一会话仍有效');
    });

    await test('D05', 'logout 幂等与同用户校验：无 token/伪造 token 200；有效 Access 搭配他人 refreshToken 拒绝 403 且双方令牌均不吊销', async () => {
      assert.strictEqual((await httpRaw(backendBase, '/api/h5/auth/logout', { method: 'POST' })).status, 200);
      assert.strictEqual((await httpRaw(backendBase, '/api/h5/auth/logout', { token: 'bad.jwt.token', method: 'POST' })).status, 200);
      const a = await loginH5(backendBase, 'R05A_logoutuser');
      const b = await loginH5(backendBase, 'R05A_h5user');
      const out = await httpRaw(backendBase, '/api/h5/auth/logout', { token: a.accessToken, method: 'POST', body: { refreshToken: b.refreshToken } });
      assert.strictEqual(out.status, 403, 'Access 有效但令牌用户不一致必须 403: ' + out.status);
      assert.strictEqual(out.json.success, false);
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: a.accessToken })).status, 200, '本端 access 不应被误吊销');
      assert.strictEqual((await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: b.refreshToken } })).status, 200, '他人 refresh 不应被误吊销');
    });

    await test('D06', 'logout 持久化 DB 失败时不伪造成功（返回 500，token 未拉黑）', async () => {
      const d = await loginH5(backendBase, 'R05A_logoutuser');
      const r = await httpRaw(backendBase, '/api/h5-faildb/auth/logout', {
        token: d.accessToken,
        method: 'POST',
        body: { refreshToken: d.refreshToken },
      });
      assert.strictEqual(r.status, 500, 'DB 写黑名单失败必须返回非 2xx');
      assert.strictEqual(r.json.success, false);
      // 真实后端校验该 token 未写入黑名单，证明没有伪造撤销成功
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken })).status, 200);
    });

    await test('D07', 'DB 改 is_active=false 后旧 access 立即失效（401/403），refresh 亦拒绝（403）', async () => {
      const d = await loginH5(backendBase, 'R05A_disableuser');
      assert.strictEqual((await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken })).status, 200);
      try {
        await db.query('UPDATE public.users SET is_active = false WHERE id = $1', [usersInfo.disable.id]);
        const me = await httpRaw(backendBase, '/api/mobile/v1/me', { token: d.accessToken });
        assert(me.status === 401 || me.status === 403, '禁用后 access 应立即拒绝，实得 ' + me.status);
        assert.strictEqual(me.json.success, false);
        const ref = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: d.refreshToken } });
        assert(ref.status === 401 || ref.status === 403, '禁用后 refresh 应拒绝，实得 ' + ref.status);
      } finally {
        await db.query('UPDATE public.users SET is_active = true WHERE id = $1', [usersInfo.disable.id]);
      }
    });

    await test('D08', 'DB 角色降级后旧 access 立即按新角色鉴权（admin→viewer 下一请求 403），refresh 新 token 亦为 viewer', async () => {
      const d = await loginH5(backendBase, 'R05A_rolechguser');
      assert.strictEqual((await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken })).status, 200);
      try {
        await db.query(`UPDATE public.users SET role = 'viewer' WHERE id = $1`, [usersInfo.rolechg.id]);
        assert.strictEqual((await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken })).status, 403);
        const ref = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', body: { refreshToken: d.refreshToken } });
        assert.strictEqual(ref.status, 200);
        assert.strictEqual(jwt.decode(ref.json.data.accessToken).role, 'viewer');
        assert.strictEqual((await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: ref.json.data.accessToken })).status, 403);
      } finally {
        await db.query(`UPDATE public.users SET role = 'admin' WHERE id = $1`, [usersInfo.rolechg.id]);
      }
      assert.strictEqual((await httpRaw(backendBase, '/api/hse/v1/patrol/records', { token: d.accessToken })).status, 200);
    });

    // =====================================================================
    // E. productionSecurity 配置、CORS、HTTPS、安全头
    // =====================================================================
    const GOOD_PROD = {
      NODE_ENV: 'production',
      JWT_SECRET: 'TEST_ONLY_Aa1!524d4bd29a71c42353c8d19fd02c0bf205e3b07252ae863e53',
      JWT_REFRESH_SECRET: 'TEST_ONLY_Aa1!c1b23cc9a703b879890464a552859678ef6da90563df319ec246',
      DB_NAME: 'safety_dashboard',
      CORS_ORIGINS: 'https://h5.example.com,https://pc.example.com',
      CORS_ALLOW_ALL: 'false',
    };

    await test('E01', '合法生产 env 通过 validate/assert', async () => {
      const r = validateProductionSecurityConfig(GOOD_PROD);
      assert.strictEqual(r.ok, true, JSON.stringify(r.errors));
      assert.deepStrictEqual(r.errors, []);
      const a = assertProductionSecurityConfig(GOOD_PROD);
      assert.strictEqual(a.ok, true);
    });

    await test('E02', '短密钥 / 常见默认占位密钥在 production 拒绝并阻断启动', async () => {
      for (const bad of ['short', 'secret', 'your-secret', 'please_change_this_to_a_strong_random_secret', 'CHANGE_ME_generate_with_crypto_randomBytes_64', 'a'.repeat(64)]) {
        const env = { ...GOOD_PROD, JWT_SECRET: bad };
        const r = validateProductionSecurityConfig(env);
        assert.strictEqual(r.ok, false, '应拒绝 JWT_SECRET=' + bad);
        assert(r.errors.length > 0);
        assert.throws(() => assertProductionSecurityConfig(env), /生产安全配置校验失败/);
      }
    });

    await test('E03', 'JWT_SECRET 与 JWT_REFRESH_SECRET 相同拒绝', async () => {
      const env = { ...GOOD_PROD, JWT_REFRESH_SECRET: GOOD_PROD.JWT_SECRET };
      assert.strictEqual(validateProductionSecurityConfig(env).ok, false);
      assert.throws(() => assertProductionSecurityConfig(env));
    });

    await test('E04', '生产 CORS_ALLOW_ALL=true 拒绝并阻断启动', async () => {
      const env = { ...GOOD_PROD, CORS_ALLOW_ALL: 'true' };
      assert.strictEqual(validateProductionSecurityConfig(env).ok, false);
      assert.throws(() => assertProductionSecurityConfig(env));
    });

    await test('E05', '生产 CORS_ORIGINS 非 https / 缺失 / 通配拒绝，ALLOW_HTTP_ORIGIN_IN_PROD 例外带告警放行', async () => {
      for (const badOrigins of [undefined, '', 'http://h5.example.com', '*', 'https://h5.example.com/path']) {
        const env = { ...GOOD_PROD, CORS_ORIGINS: badOrigins };
        assert.strictEqual(validateProductionSecurityConfig(env).ok, false, '应拒绝 CORS_ORIGINS=' + badOrigins);
        assert.throws(() => assertProductionSecurityConfig(env));
      }
      const ex = validateProductionSecurityConfig({ ...GOOD_PROD, CORS_ORIGINS: 'http://internal.example.com', ALLOW_HTTP_ORIGIN_IN_PROD: 'true' });
      assert.strictEqual(ex.ok, true);
      assert(ex.warnings.some((w) => w.includes('ALLOW_HTTP_ORIGIN_IN_PROD')));
    });

    await test('E06', '生产 DB_NAME 为空 / test_ 库 / 误导占位名拒绝；非生产环境不阻断', async () => {
      for (const badDb of ['', 'test_hse_r05_wpa', 'your_db_name', 'postgres', 'safety_dashboard_dev']) {
        assert.strictEqual(validateProductionSecurityConfig({ ...GOOD_PROD, DB_NAME: badDb }).ok, false, 'DB_NAME=' + badDb);
      }
      const dev = validateProductionSecurityConfig({ NODE_ENV: 'development', CORS_ALLOW_ALL: 'true', JWT_SECRET: 'short' });
      assert.strictEqual(dev.ok, true);
    });

    await test('E07', 'createCorsOriginValidator：白名单放行、非白名单拒绝、生产 CORS_ALLOW_ALL 无效、非生产可开', async () => {
      const vProd = createCorsOriginValidator({ ...GOOD_PROD, CORS_ALLOW_ALL: 'true' });
      assert.strictEqual(vProd('https://h5.example.com'), true);
      assert.strictEqual(vProd('https://evil.example.com'), false);
      assert.strictEqual(vProd(null), true);
      await new Promise((resolve) => {
        vProd('https://h5.example.com', (err, allow) => {
          try { assert.ifError(err); assert.strictEqual(allow, true); resolve(); } catch (e) { throw e; }
        });
      });
      await new Promise((resolve) => {
        vProd('https://evil.example.com', (err, allow) => {
          assert.ifError(err);
          assert.strictEqual(allow, false);
          resolve();
        });
      });
      const vDev = createCorsOriginValidator({ NODE_ENV: 'development', CORS_ALLOW_ALL: 'true' });
      assert.strictEqual(vDev('http://anything.local:5173'), true);
    });

    await test('E08', 'httpsEnforcementMiddleware + securityHeadersMiddleware + CORS 真实 Express HTTP 验证（426 JSON/健康放行/HSTS）', async () => {
      const secApp = express();
      const secEnv = { ...GOOD_PROD, HSE_ENFORCE_HTTPS: 'true' };
      secApp.use(securityHeadersMiddleware);
      secApp.use(httpsEnforcementMiddleware(secEnv));
      secApp.use(cors({ origin: createCorsOriginValidator(secEnv) }));
      secApp.get('/api/ping', (req, res) => res.json({ ok: true }));
      secApp.get('/api/health', (req, res) => res.json({ ok: true }));
      const secServer = http.createServer(secApp);
      openedServers.push(secServer);
      const secPort = await listenPreferred(secServer, [5924, 5925, 5926, 5927, 5928, 5929, 5921, 5922, 5923]);
      const secBase = 'http://127.0.0.1:' + secPort;

      const rHttp = await httpRaw(secBase, '/api/ping');
      assert.strictEqual(rHttp.status, 426);
      assert.strictEqual(rHttp.json.errorCode, 'HTTPS_REQUIRED');
      assert(rHttp.headers['cache-control'].includes('no-store'));
      assert.strictEqual(rHttp.headers['x-content-type-options'], 'nosniff');
      assert(!rHttp.headers['strict-transport-security'], 'HTTP 下不得发 HSTS');

      const rHealth = await httpRaw(secBase, '/api/health');
      assert.strictEqual(rHealth.status, 200, '健康检查应豁免 HTTPS 强制');

      const rXfp = await httpRaw(secBase, '/api/ping', { headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://h5.example.com' } });
      assert.strictEqual(rXfp.status, 200);
      assert(rXfp.headers['strict-transport-security'] && rXfp.headers['strict-transport-security'].includes('max-age='));
      assert.strictEqual(rXfp.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(rXfp.headers['x-frame-options'], 'DENY');
      assert.strictEqual(rXfp.headers['access-control-allow-origin'], 'https://h5.example.com');

      const rEvil = await httpRaw(secBase, '/api/ping', { headers: { 'X-Forwarded-Proto': 'https', Origin: 'https://evil.example.com' } });
      assert(!rEvil.headers['access-control-allow-origin'], '非白名单 Origin 不得返回 ACAO');

      // 开关关闭时直接放行
      const offApp = express();
      offApp.use(httpsEnforcementMiddleware({ HSE_ENFORCE_HTTPS: 'false' }));
      offApp.get('/api/ping', (req, res) => res.json({ ok: true }));
      const offServer = http.createServer(offApp);
      openedServers.push(offServer);
      const offPort = await listenPreferred(offServer, [5925, 5926, 5927, 5928, 5929, 5921, 5922, 5923, 5924]);
      const rOff = await httpRaw('http://127.0.0.1:' + offPort, '/api/ping');
      assert.strictEqual(rOff.status, 200);
      await closeServer(secServer);
      await closeServer(offServer);
    });

    // =====================================================================
    // F. Worker 代理（真实 TCP Worker HTTP → mock 上游 / 真实 Express + PG）
    // =====================================================================
    await test('F01', 'HSE_PROXY_ENABLED 必须 ==="true" 才启用（默认关闭）', async () => {
      const en = hseProxyModule.isHseProxyEnabled;
      assert.strictEqual(en({ HSE_API_BASE_URL: mockBase }), false);
      assert.strictEqual(en({ HSE_API_BASE_URL: mockBase, HSE_PROXY_ENABLED: 'false' }), false);
      assert.strictEqual(en({ HSE_API_BASE_URL: mockBase, HSE_PROXY_ENABLED: '1' }), false);
      assert.strictEqual(en({ HSE_API_BASE_URL: 'bad-url', HSE_PROXY_ENABLED: 'true' }), false);
      assert.strictEqual(en({ HSE_API_BASE_URL: mockBase, HSE_PROXY_ENABLED: 'true' }), true);

      currentWorkerEnv = { HSE_API_BASE_URL: mockBase }; // 未显式开 true
      const before = mockHits.length;
      const r = await httpRaw(workerBase, '/hse-api/auth/login', { method: 'POST', body: { username: 'x', password: 'y' } });
      assert.strictEqual(r.status, 404, '代理未启用时 /hse-api/* 不接管，落原路由 404');
      assert.strictEqual(mockHits.length, before);
    });

    await test('F02', '匿名 POST /hse-api/auth/login 透传 200：精确上游路径、剥离伪造内部头/Cookie、带安全响应头', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase, CF_ALLOWED_ORIGINS: 'https://h5.example.com' };
      mockQueue.length = 0;
      mockHits.length = 0;
      mockQueue.push({ status: 200, json: { code: 0, success: true, data: { accessToken: 'TEST_ONLY_Aa1!8d83f5e9b172615b' } }, headers: { 'X-HSE-Backend-Release': 'rel-001' } });

      const r = await httpRaw(workerBase, '/hse-api/auth/login', {
        method: 'POST',
        body: { username: 'u1', password: 'p1' },
        headers: {
          Origin: 'https://h5.example.com',
          'x-user-id': '999',
          'x-employee-id': '888',
          'x-forwarded-for': '1.2.3.4',
          Cookie: 'session=evil',
          'Idempotency-Key': 'idem-login-1',
        },
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.data.accessToken, 'backend-jwt-1');
      assert.strictEqual(r.headers['x-data-source'], 'hse-api');
      assert(r.headers['cache-control'].toLowerCase().includes('no-store'));
      assert.strictEqual(r.headers['x-hse-backend-release'], 'rel-001');
      assert.strictEqual(r.headers['access-control-allow-origin'], 'https://h5.example.com');
      assert(r.headers['access-control-expose-headers'].toLowerCase().includes('x-hse-backend-release'));

      assert.strictEqual(mockHits.length, 1);
      const h = mockHits[0];
      assert.strictEqual(h.method, 'POST');
      assert.strictEqual(h.url, '/api/h5/auth/login');
      assert.strictEqual(h.headers.authorization, undefined);
      assert.strictEqual(h.headers['x-user-id'], undefined);
      assert.strictEqual(h.headers['x-employee-id'], undefined);
      assert.strictEqual(h.headers['x-forwarded-for'], undefined);
      assert.strictEqual(h.headers.cookie, undefined);
      assert.strictEqual(h.headers['idempotency-key'], 'idem-login-1');
      assert(h.headers['content-type'].startsWith('application/json'));
      assert.deepStrictEqual(JSON.parse(h.body.toString('utf8')), { username: 'u1', password: 'p1' });
    });

    await test('F03', 'POST /hse-api/auth/refresh 匿名透传、POST /hse-api/auth/logout 携带前端 Authorization 透传', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase };
      mockHits.length = 0;
      const rr = await httpRaw(workerBase, '/hse-api/auth/refresh', { method: 'POST', body: { refreshToken: 'rt-123' } });
      assert.strictEqual(rr.status, 200);
      const lr = await httpRaw(workerBase, '/hse-api/auth/logout', { token: 'acc-xyz', method: 'POST', body: { refreshToken: 'rt-123' } });
      assert.strictEqual(lr.status, 200);
      assert.strictEqual(mockHits.length, 2);
      assert.strictEqual(mockHits[0].url, '/api/h5/auth/refresh');
      assert.strictEqual(mockHits[0].method, 'POST');
      assert.strictEqual(mockHits[1].url, '/api/h5/auth/logout');
      assert.strictEqual(mockHits[1].headers.authorization, 'Bearer acc-xyz');
    });

    await test('F04', '业务白名单透传：POST/PUT patrol、POST activities、GET patrol/培训 query 白名单、附件 URL', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase };
      mockHits.length = 0;
      const calls = [
        { method: 'POST', p: '/hse-api/patrol/records', body: { clientRequestId: 'c1' }, expectUrl: '/api/mobile/v1/patrol/records' },
        { method: 'PUT', p: '/hse-api/patrol/records/123', body: { note: 'n' }, expectUrl: '/api/mobile/v1/patrol/records/123' },
        { method: 'POST', p: '/hse-api/activities', body: { items: [1] }, expectUrl: '/api/mobile/v1/activities' },
        { method: 'POST', p: '/hse-api/training/activities', body: { items: [2] }, expectUrl: '/api/mobile/v1/activities' },
        { method: 'GET', p: '/hse-api/patrol/records?page=2&pageSize=5&townshipCode=TX001&evilParam=1', expectUrl: '/api/mobile/v1/patrol/records?page=2&pageSize=5&townshipCode=TX001' },
        { method: 'GET', p: '/hse-api/training/activities?kind=monthly&page=1', expectUrl: '/api/mobile/v1/training/activities?kind=monthly&page=1' },
        { method: 'GET', p: '/hse-api/attachments/123e4567-e89b-12d3-a456-426614174000/url', expectUrl: '/api/mobile/v1/attachments/123e4567-e89b-12d3-a456-426614174000/url' },
      ];
      for (const c of calls) {
        const r = await httpRaw(workerBase, c.p, { method: c.method, token: 'backend-at', body: c.body });
        assert.strictEqual(r.status, 200, `${c.p} -> ${r.status} ${r.text}`);
      }
      assert.strictEqual(mockHits.length, calls.length);
      calls.forEach((c, i) => {
        assert.strictEqual(mockHits[i].method, c.method);
        const got = new URL('http://local' + mockHits[i].url);
        const exp = new URL('http://local' + c.expectUrl);
        assert.strictEqual(got.pathname, exp.pathname, `idx ${i} pathname mismatch`);
        assert.deepStrictEqual(
          Array.from(got.searchParams.entries()).sort(),
          Array.from(exp.searchParams.entries()).sort(),
          `idx ${i} query mismatch: ${mockHits[i].url}`
        );
        assert.strictEqual(mockHits[i].headers.authorization, 'Bearer backend-at');
      });
    });

    await test('F05', '业务路由缺 Bearer 头本地 401（不打上游、不回退）', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase };
      mockHits.length = 0;
      const r = await httpRaw(workerBase, '/hse-api/patrol/records');
      assert.strictEqual(r.status, 401);
      assert.strictEqual(r.json.errorCode, 'BEARER_TOKEN_REQUIRED');
      assert.strictEqual(mockHits.length, 0);
    });

    await test('F06', 'POST /hse-api/attachments multipart/form-data 二进制字节级透传（Content-Type 保留、不伪造内部头）', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase };
      mockHits.length = 0;
      const boundary = '----R05WpaBoundary7d4a6e2f9c';
      const bin = Buffer.alloc(4096);
      for (let i = 0; i < bin.length; i++) bin[i] = (i * 37 + 11) % 256;
      bin[0] = 0x89; bin[1] = 0x50; bin[2] = 0x4e; bin[3] = 0x47;
      const bodyBuf = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="slot"\r\n\r\nfront\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="r05a.png"\r\nContent-Type: image/png\r\n\r\n`),
        bin,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      mockQueue.push({ status: 201, json: { code: 0, data: { attachmentId: 'att-1' } } });
      const r = await httpRaw(workerBase, '/hse-api/attachments', {
        method: 'POST',
        token: 'backend-at',
        rawBody: bodyBuf,
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'x-employee-id': '12345',
          'x-user-id': '67890',
        },
      });
      assert.strictEqual(r.status, 201);
      assert.strictEqual(mockHits.length, 1);
      const h = mockHits[0];
      assert.strictEqual(h.url, '/api/mobile/v1/attachments');
      assert.strictEqual(h.headers['content-type'], `multipart/form-data; boundary=${boundary}`);
      assert(h.body.equals(bodyBuf), 'multipart 原始字节必须逐字节一致');
      assert.strictEqual(Number(h.headers['content-length']), bodyBuf.length);
      assert.strictEqual(h.headers['x-employee-id'], undefined);
      assert.strictEqual(h.headers['x-user-id'], undefined);
    });

    await test('F07', '铁律：400/401/403/404/409/500 与写请求 401/403 绝不回退飞书', async () => {
      let fbCalls = 0;
      const fbSpy = async () => {
        fbCalls++;
        return new Response(JSON.stringify({ ok: true, feishuRecords: [1, 2, 3] }), { status: 200 });
      };
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: mockBase,
        HSE_PROXY_FALLBACK_HANDLERS: { 'patrol/records': fbSpy },
      };
      mockHits.length = 0;
      for (const st of [400, 401, 403, 404, 409, 500]) {
        mockQueue.push({ status: st, json: { code: st, message: 'upstream reject ' + st } });
        const r = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at' });
        assert.strictEqual(r.status, st);
        assert.strictEqual(r.headers['x-data-source'], 'hse-api');
        assert(!r.json.source || r.json.source !== 'feishu_fallback');
      }
      for (const st of [401, 403]) {
        mockQueue.push({ status: st, json: { code: st } });
        const r = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'POST', token: 'backend-at', body: { a: 1 } });
        assert.strictEqual(r.status, st);
        assert.strictEqual(r.headers['x-data-source'], 'hse-api');
      }
      assert.strictEqual(fbCalls, 0, '4xx/500 绝不调用飞书回退');
      assert.strictEqual(mockHits.length, 8);
    });

    await test('F08', '非白名单路径与方法一律本地拒绝（404/405），零上游、零回退', async () => {
      let fbCalls = 0;
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: mockBase,
        HSE_PROXY_FALLBACK_HANDLERS: { 'patrol/records': async () => { fbCalls++; return { ok: true }; } },
      };
      mockHits.length = 0;
      const badRequests = [
        { method: 'DELETE', p: '/hse-api/users/1' },
        { method: 'GET', p: '/hse-api/auth/login' },
        { method: 'POST', p: '/hse-api/auth/login/extra' },
        { method: 'POST', p: '/hse-api/auth/logout/all' },
        { method: 'PUT', p: '/hse-api/patrol/records/abc' },
        { method: 'PUT', p: '/hse-api/patrol/records/12abc' },
        { method: 'PUT', p: '/hse-api/patrol/records/12%2f34' },
        { method: 'GET', p: '/hse-api/attachments/abc/def/url' },
        { method: 'GET', p: '/hse-api/patrol%2frecords' },
        { method: 'GET', p: '/hse-api/auth/%2e%2e/users' },
        { method: 'GET', p: '/hse-api/hazard/list' },
        { method: 'POST', p: '/hse-api/hazard/report' },
        { method: 'DELETE', p: '/hse-api/patrol/records' },
      ];
      for (const item of badRequests) {
        const r = await httpRaw(workerBase, item.p, { method: item.method, token: 't', body: item.method === 'POST' ? {} : undefined });
        assert([404, 405, 403].includes(r.status), `${item.method} ${item.p} 应拒绝，实得 ${r.status}`);
      }
      // 原样字面路径穿越（不经客户端 URL 归一化，走原始 TCP 请求行）
      const workerPortNum = Number(workerBase.split(':')[2]);
      const tr = await httpRawPath(workerPortNum, '/hse-api/../admin');
      assert([403, 404].includes(tr.status), 'GET /hse-api/../admin 应 404，实得 ' + tr.status);
      const tr2 = await httpRawPath(workerPortNum, '/hse-api/auth/login/../me', 'GET');
      assert([403, 404].includes(tr2.status));

      assert.strictEqual(mockHits.length, 0, '非白名单请求不得触达后端');
      assert.strictEqual(fbCalls, 0, '非白名单请求不得触达飞书');
    });

    await test('F09', '安全铁律：写请求遇到 502/503/504、连接不可达、超时绝不回退飞书，标 X-Data-Source: postgres-error', async () => {
      let fbCalls = 0;
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: mockBase,
        HSE_PROXY_TIMEOUT_MS: '300',
        HSE_PROXY_FALLBACK_HANDLERS: { 'patrol/records': async () => { fbCalls++; return { ok: true }; } },
      };
      for (const st of [502, 503, 504]) {
        mockQueue.push({ status: st, json: { badGateway: st } });
        const r = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'POST', token: 'at', body: { x: 1 } });
        assert.strictEqual(r.status, st);
        assert.strictEqual(r.headers['x-data-source'], 'postgres-error');
        assert.strictEqual(r.json.source, 'postgres-error');
      }
      // PUT 与 multipart POST 上游 503 同样不回退
      mockQueue.push({ status: 503, json: {} });
      assert.strictEqual((await httpRaw(workerBase, '/hse-api/patrol/records/9', { method: 'PUT', token: 'at', body: {} })).headers['x-data-source'], 'postgres-error');
      mockQueue.push({ status: 503, json: {} });
      assert.strictEqual((await httpRaw(workerBase, '/hse-api/attachments', { method: 'POST', token: 'at', rawBody: Buffer.from('bin'), headers: { 'Content-Type': 'application/octet-stream' } })).headers['x-data-source'], 'postgres-error');

      // 超时 → 504 postgres-error
      mockQueue.push({ status: 200, delayMs: 1200, json: { slow: true } });
      const rTimeout = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'POST', token: 'at', body: { slow: 1 } });
      assert.strictEqual(rTimeout.status, 504);
      assert.strictEqual(rTimeout.headers['x-data-source'], 'postgres-error');
      assert.strictEqual(rTimeout.json.errorCode, 'UPSTREAM_TIMEOUT');

      // 连接不可达 → 502 postgres-error（找一个关闭的临时端口）
      const tmpSrv = http.createServer();
      const closedPort = await listenPreferred(tmpSrv, [5928, 5929, 5927]);
      await closeServer(tmpSrv);
      USED_PORTS.delete(closedPort);
      const prevEnv = currentWorkerEnv;
      currentWorkerEnv = { ...prevEnv, HSE_API_BASE_URL: 'http://127.0.0.1:' + closedPort };
      const rDown = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'POST', token: 'at', body: {} });
      assert.strictEqual(rDown.status, 502);
      assert.strictEqual(rDown.headers['x-data-source'], 'postgres-error');
      currentWorkerEnv = prevEnv;

      assert.strictEqual(fbCalls, 0, '写失败任何情况下都不得回退飞书');
    });

    await test('F10', '仅 GET 只读在网络异常/超时/502/503/504 走飞书回退（MOCK_FEISHU_FALLBACK），标 feishu-fallback；回退关闭则 postgres-error', async () => {
      console.log('  INFO  ' + MOCK_FEISHU_LABEL);
      let fbCalls = 0;
      const mockFeishuStub = async (req, env, ctx, info) => {
        fbCalls++;
        return new Response(JSON.stringify({ ok: true, mockLabel: 'MOCK_FEISHU_FALLBACK', rows: [{ id: 'mock-feishu-1' }] }), { status: 200 });
      };
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: mockBase,
        HSE_PROXY_TIMEOUT_MS: '300',
        HSE_PROXY_FALLBACK_HANDLERS: { 'patrol/records': mockFeishuStub },
      };

      mockQueue.push({ status: 503, json: {} });
      const r503 = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at' });
      assert.strictEqual(r503.status, 200);
      assert.strictEqual(r503.headers['x-data-source'], 'feishu-fallback');
      assert.strictEqual(r503.json.source, 'feishu_fallback');
      assert.strictEqual(r503.headers['x-fallback-reason'], 'UPSTREAM_HTTP_503');

      mockQueue.push({ status: 200, delayMs: 1200, json: {} });
      const rTo = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at' });
      assert.strictEqual(rTo.headers['x-data-source'], 'feishu-fallback');
      assert.strictEqual(rTo.headers['x-fallback-reason'], 'UPSTREAM_TIMEOUT');
      assert.strictEqual(fbCalls, 2);

      // 回退开关关闭时 GET 上游不可用也不回退
      currentWorkerEnv = { ...currentWorkerEnv, HSE_PROXY_FALLBACK_TO_FEISHU: 'false' };
      mockQueue.push({ status: 503, json: {} });
      const rClosed = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at' });
      assert.strictEqual(rClosed.status, 503);
      assert.strictEqual(rClosed.headers['x-data-source'], 'postgres-error');
      assert.strictEqual(fbCalls, 2);

      // 默认 worker/index.js 真实回退接线（不注入 stub）：
      // 1) 未配 WORKER_SESSION_SECRET → handler fail-closed 503 SESSION_NOT_CONFIGURED，不伪造数据；
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase };
      mockQueue.push({ status: 503, json: {} });
      const rDefaultNoSecret = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at-only' });
      assert.strictEqual(rDefaultNoSecret.headers['x-data-source'], 'feishu-fallback');
      assert.strictEqual(rDefaultNoSecret.status, 503);
      assert.strictEqual(rDefaultNoSecret.json.code, 'SESSION_NOT_CONFIGURED');
      // 2) 配了 WORKER_SESSION_SECRET，但只给后端 JWT（非 Worker session）→ handlePatrolRecords 401 UNAUTHORIZED，绝不外网
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase, WORKER_SESSION_SECRET: 'local-test-only-worker-session-secret-32bytes' };
      mockQueue.push({ status: 503, json: {} });
      const rDefaultFb = await httpRaw(workerBase, '/hse-api/patrol/records', { token: 'backend-at-only' });
      assert.strictEqual(rDefaultFb.headers['x-data-source'], 'feishu-fallback');
      assert.strictEqual(rDefaultFb.status, 401, '默认飞书回退 handler 仍强制 Worker Session 鉴权');
      mockQueue.push({ status: 502, json: {} });
      const rTrainFb = await httpRaw(workerBase, '/hse-api/training/activities', { token: 'backend-at-only' });
      assert.strictEqual(rTrainFb.headers['x-data-source'], 'feishu-fallback');
      assert.strictEqual(rTrainFb.json.errorCode, 'FEISHU_FALLBACK_NOT_AVAILABLE');
      assert.strictEqual(externalNetworkAttempts.length, 0, '严禁任何真实外网请求');
    });

    await test('F11', '端到端（REAL_HTTP_TO_ISOLATED_PG）：经 Worker /hse-api/auth/login 登录 → Worker /hse-api/patrol/records 200；Worker 自签 JWT 401 不回退', async () => {
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: backendBase, // 指向真实 Express（含真实 authMiddleware/mobileAuthGuard/PG）
        HSE_PROXY_TIMEOUT_MS: '8000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'false',
      };
      const loginRes = await httpRaw(workerBase, '/hse-api/auth/login', {
        method: 'POST',
        body: { username: 'R05A_h5user', password: PASSWORD },
      });
      assert.strictEqual(loginRes.status, 200, loginRes.text);
      const at = loginRes.json.data.accessToken;
      const rt = loginRes.json.data.refreshToken;
      assert(at && rt);

      const patrol = await httpRaw(workerBase, '/hse-api/patrol/records?page=1&pageSize=5', { token: at });
      assert.strictEqual(patrol.status, 200, patrol.text);
      assert.strictEqual(patrol.headers['x-data-source'], 'hse-api');
      assert(patrol.json.ok === true || patrol.json.code === 0);

      // Worker 自签 JWT（iss='hse-worker-mobile'，Worker 密钥）→ 后端 401，绝不回退飞书
      const workerSelfJwt = jwt.sign({ sub: '13900050101', role: '网格长', name: '测试' }, 'worker-session-secret-not-backend', {
        issuer: 'hse-worker-mobile', expiresIn: '1h',
      });
      const selfRes = await httpRaw(workerBase, '/hse-api/patrol/records', { token: workerSelfJwt });
      assert.strictEqual(selfRes.status, 401, 'Worker 自签 JWT 在后端必须 401');
      assert.strictEqual(selfRes.headers['x-data-source'], 'hse-api');

      // refresh 闭环经 Worker → 真实后端
      const ref = await httpRaw(workerBase, '/hse-api/auth/refresh', { method: 'POST', body: { refreshToken: rt } });
      assert.strictEqual(ref.status, 200, ref.text);
      const newAt = ref.json.data.accessToken;
      assert.strictEqual((await httpRaw(workerBase, '/hse-api/patrol/records', { token: newAt })).status, 200);

      // viewer H5 访问 patrol 被后端 RBAC 403（不回退飞书）
      const viewerLogin = await httpRaw(workerBase, '/hse-api/auth/login', { method: 'POST', body: { username: 'R05A_viewer', password: PASSWORD } });
      const viewerPatrol = await httpRaw(workerBase, '/hse-api/patrol/records', { token: viewerLogin.json.data.accessToken });
      assert.strictEqual(viewerPatrol.status, 403);
      assert.strictEqual(viewerPatrol.headers['x-data-source'], 'hse-api');

      // logout 经 Worker → 后端黑名单 → 再查 401
      const out = await httpRaw(workerBase, '/hse-api/auth/logout', { token: newAt, method: 'POST', body: { refreshToken: rt } });
      assert.strictEqual(out.status, 200);
      assert.strictEqual((await httpRaw(workerBase, '/hse-api/patrol/records', { token: newAt })).status, 401);
      assert.strictEqual(externalNetworkAttempts.length, 0);
    });

    // 附加：C-03/C-06 未批准写接口经 Worker 透传后由后端 fail-closed 403 拦截（证明代理不写库也不放宽）
    await test('F12', '端到端：POST /hse-api/patrol/records 经 Worker 到后端被 C-03 写门禁 403 阻断（绝不伪造写成功）', async () => {
      currentWorkerEnv = {
        HSE_PROXY_ENABLED: 'true',
        HSE_API_BASE_URL: backendBase,
        HSE_PROXY_TIMEOUT_MS: '8000',
        HSE_PROXY_FALLBACK_TO_FEISHU: 'false',
      };
      const d = await loginH5(backendBase, 'R05A_h5user');
      const r = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'POST', token: d.accessToken, body: { test: true } });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.headers['x-data-source'], 'hse-api');
      assert.strictEqual(r.json.errorCode, 'WRITE_ENDPOINT_BLOCKED');
    });

    await test('D09', 'refresh 支持 Authorization Bearer 携带 refreshToken（与现有 /auth/refresh 多来源一致）', async () => {
      const d = await loginH5(backendBase, 'R05A_h5user');
      const r = await httpRaw(backendBase, '/api/h5/auth/refresh', { method: 'POST', token: d.refreshToken, body: {} });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(jwt.decode(r.json.data.accessToken).clientChannel, 'h5');
    });

    await test('E09', 'securityHeadersMiddleware 不覆盖 helmet/前置中间件已设置的安全头', async () => {
      const preApp = express();
      preApp.use((req, res, next) => {
        res.setHeader('Strict-Transport-Security', 'max-age=60');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        next();
      });
      preApp.use(securityHeadersMiddleware);
      preApp.get('/x', (req, res) => res.json({ ok: true }));
      const preSrv = http.createServer(preApp);
      openedServers.push(preSrv);
      const p = await listenPreferred(preSrv, [5926, 5927, 5928, 5929, 5925]);
      const r = await httpRaw('http://127.0.0.1:' + p, '/x', { headers: { 'X-Forwarded-Proto': 'https' } });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.headers['strict-transport-security'], 'max-age=60');
      assert.strictEqual(r.headers['x-frame-options'], 'SAMEORIGIN');
      assert.strictEqual(r.headers['x-content-type-options'], 'nosniff');
      await closeServer(preSrv);
    });

    await test('F13', 'Worker OPTIONS 预检返回允许的方法与请求头白名单（Idempotency-Key 等）', async () => {
      currentWorkerEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: mockBase, CF_ALLOWED_ORIGINS: 'https://h5.example.com' };
      const r = await httpRaw(workerBase, '/hse-api/patrol/records', { method: 'OPTIONS', headers: { Origin: 'https://h5.example.com' } });
      assert.strictEqual(r.status, 204);
      assert(r.headers['access-control-allow-methods'].includes('POST'));
      assert(r.headers['access-control-allow-methods'].includes('PUT'));
      assert(r.headers['access-control-allow-headers'].toLowerCase().includes('idempotency-key'));
      assert(r.headers['access-control-allow-headers'].toLowerCase().includes('authorization'));
      assert.strictEqual(r.headers['access-control-allow-origin'], 'https://h5.example.com');
      assert(r.headers['cache-control'].toLowerCase().includes('no-store'));
    });

    assert.strictEqual(externalNetworkAttempts.length, 0, '全程禁止真实外网调用');
    console.log('EXTERNAL_NETWORK_ATTEMPTS=' + externalNetworkAttempts.length);

    // 清理 fixtures 并核验零残留（保留隔离库干净）
    await cleanupFixtures(db);
    const leftUsers = await db.query('SELECT count(*)::int AS c FROM public.users WHERE username LIKE $1', ['R05A_%']);
    const leftEmp = await db.query('SELECT count(*)::int AS c FROM public.employee WHERE employee_code LIKE $1', ['R05A_%']);
    assert.strictEqual(leftUsers.rows[0].c + leftEmp.rows[0].c, 0, 'fixture 清理后应零残留');
    console.log('FIXTURE_CLEANUP_VERIFIED=0');
  } finally {
    for (const s of openedServers.slice().reverse()) {
      await closeServer(s);
    }
    try { await cleanupFixtures(externalPool); } catch (e) { console.error('final cleanup warn:', e.message); }
    await externalPool.end();
    await serverPool.end();
    globalThis.fetch = realFetch;
  }

  const total = passCount + failCount;
  const summaryLine = `SUMMARY: total=${total} pass=${passCount} fail=${failCount}`;
  fs.writeSync(1, summaryLine + '\n');
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((err) => {
  try {
    fs.writeSync(2, 'FATAL_TEST_ERROR: ' + ((err && err.stack) || err) + '\n');
  } finally {
    process.exit(2);
  }
});
