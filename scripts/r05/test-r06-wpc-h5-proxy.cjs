#!/usr/bin/env node
/**
 * HSE-R06 WP-C：H5 /hse-api 代理一致性专项测试
 *
 * 覆盖：
 *  A. Pages Function onRequest（真实 ESM import）：
 *     - 直连默认关闭：仅配 HSE_API_BASE_URL 或 HSE_PROXY_ENABLED 非 'true' → proxyToWorker（本地 WORKER_ORIGIN HTTP 服务验证标记）
 *     - 非法/带凭据 URL、HSE_PROXY_VIA_WORKER=true → 不直连
 *     - 直连映射：/auth/* → /api/h5/auth/*，POST /training/activities → /api/mobile/v1/activities，PUT /patrol/records/:id(digits)
 *     - 非白名单 404、已知路径错误方法 405、非公开路径缺 Bearer 401，且绝不发出上游请求
 *  B. Worker hseProxy.js handleHseProxy：
 *     - 新增 GET /me、GET /summary、GET /attachments/:id/content 映射、Bearer 本地 401、非 GET 405、非法 ID 404
 *     - 网络失败且无 fallbackHandler 时不伪造 200（503 FALLBACK_HANDLER_NOT_CONFIGURED），关闭回退时 502 postgres-error
 *  C. 真实端到端（未绑微信 H5 用户）：
 *     - 自建 test_r06_wpc_e2e 隔离库（默认从 test_hse_r05_int 克隆，绝不写预存库，结束 DROP 并核验）
 *     - 真实 server/app.js（NODE_ENV=test 导出 app，由本脚本 http.createServer 监听 5887 或随机空闲端口）
 *     - 本地 Node HTTP 桥调用真实 Pages onRequest（HSE_PROXY_ENABLED=true）→ HseSession 完整链路
 *
 * 运行环境要求：NODE_ENV=test JWT_SECRET / JWT_REFRESH_SECRET 可先由外部传入（本脚本 E2E 阶段也会显式设置隔离环境变量）。
 */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..', '..');
const H5_DIR = path.join(ROOT, 'grid-mobile-cloudflare');
const SERVER_DIR = path.join(ROOT, 'server');
const EVIDENCE_DIR = process.env.R06_WPC_EVIDENCE_DIR || 'D:\\hse-r06-deliverables\\evidence';
const EVIDENCE_JSON = process.env.R06_WPC_EVIDENCE_JSON || path.join(EVIDENCE_DIR, 'wpc-proxy-test-result.json');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

// 纯第三方库（不触发 server/config/db 加载）
const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
const { Client } = serverRequire('pg');
const bcrypt = serverRequire('bcryptjs');
const jwt = serverRequire('jsonwebtoken');

const PG_HOST = '127.0.0.1';
const PG_PORT = 5432;
const PG_USER = 'postgres';
const PG_PASSWORD = process.env.R06_WPC_PG_PASSWORD || 'test-only';

const E2E_DB = process.env.R06_WPC_E2E_DB || 'test_r06_wpc_e2e';
const TEMPLATE_DB = process.env.R06_WPC_TEMPLATE_DB || 'test_hse_r05_int';
if (!/^test_r06_wpc_[A-Za-z0-9_]+$/.test(E2E_DB)) {
  throw new Error('安全拒绝：E2E 临时库名必须匹配 test_r06_wpc_*，收到: ' + E2E_DB);
}
if (!/^test_hse_[A-Za-z0-9_]+$/.test(TEMPLATE_DB) || TEMPLATE_DB.startsWith('test_r06_wpc_')) {
  throw new Error('安全拒绝：模板库必须是非本轮自建的只读 test_hse_* 库，收到: ' + TEMPLATE_DB);
}
const PREFERRED_BACKEND_PORT = Number(process.env.R06_WPC_E2E_PORT || 5887);
if (!Number.isInteger(PREFERRED_BACKEND_PORT) || PREFERRED_BACKEND_PORT < 5880 || PREFERRED_BACKEND_PORT > 5899 || PREFERRED_BACKEND_PORT === 5876) {
  throw new Error('安全拒绝：后端首选端口必须在 5880-5899 且非 5876，收到: ' + PREFERRED_BACKEND_PORT);
}

const results = [];
const openServers = [];
const openSockets = new Set();
const cleanupNotes = [];
const droppedDatabases = [];
const e2eEvidence = {
  database: E2E_DB,
  templateDatabase: TEMPLATE_DB,
  cloneMethod: null,
  wechatBindingCount: null,
  backendBase: null,
  bridgeBase: null,
  portsUsed: [],
  httpTrace: [],
  revokedJtiVerified: false,
};

let fatalError = null;
let cleanupError = null;

async function test(name, fn) {
  const t0 = Date.now();
  try {
    const details = await fn();
    results.push({ name, status: 'PASS', ms: Date.now() - t0, ...(details !== undefined ? { details } : {}) });
    console.log(`  PASS  ${name} (${Date.now() - t0}ms)`);
    return true;
  } catch (e) {
    const msg = (e && e.stack) || String(e);
    results.push({ name, status: 'FAIL', ms: Date.now() - t0, error: msg });
    console.log(`  FAIL  ${name}\n        ${msg.split('\n').join('\n        ')}`);
    return false;
  }
}

function trackServer(server) {
  openServers.push(server);
  server.on('connection', (sock) => {
    openSockets.add(sock);
    sock.on('close', () => openSockets.delete(sock));
  });
  return server;
}

function listenServer(server, preferredPort = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(preferredPort, '127.0.0.1', () => {
      const port = server.address().port;
      if (port === 5876) {
        reject(new Error('Refusing production port 5876'));
        return;
      }
      e2eEvidence.portsUsed.push(port);
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

async function closeAllServers() {
  for (const s of openServers) {
    try { s.closeAllConnections && s.closeAllConnections(); } catch (_) { /* ignore */ }
  }
  for (const sock of Array.from(openSockets)) {
    try { sock.destroy(); } catch (_) { /* ignore */ }
  }
  await Promise.all(openServers.map((s) => new Promise((resolve) => {
    try { s.close(() => resolve()); } catch (_) { resolve(); }
  })));
}

function makeMemStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(String(k), String(v)),
    removeItem: (k) => m.delete(k),
  };
}

// 本地 Node HTTP → Pages Function Web Request/Response 桥
function createPagesBridge(pagesMod, getEnv, hits) {
  return trackServer(http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      try {
        const method = String(req.method || 'GET').toUpperCase();
        const bodyBuf = chunks.length ? Buffer.concat(chunks) : undefined;
        const headers = {};
        for (const k of Object.keys(req.headers)) {
          const v = req.headers[k];
          if (v === undefined) continue;
          const lk = k.toLowerCase();
          if (lk === 'host' || lk === 'content-length' || lk === 'connection') continue;
          headers[k] = Array.isArray(v) ? v.join(', ') : String(v);
        }
        const u = new URL(req.url, 'http://127.0.0.1');
        if (hits) hits.push({ method, path: u.pathname, search: u.search });
        const webReq = new Request('http://pages.local' + req.url, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : bodyBuf,
        });
        const webRes = await pagesMod.onRequest({
          request: webReq,
          env: getEnv(),
          params: {},
          waitUntil() {},
          next() {},
        });
        const ab = Buffer.from(await webRes.arrayBuffer());
        webRes.headers.forEach((v, k) => {
          const lk = k.toLowerCase();
          if (lk === 'content-length' || lk === 'transfer-encoding' || lk === 'connection') return;
          try { res.setHeader(k, v); } catch (_) { /* ignore */ }
        });
        res.writeHead(webRes.status);
        res.end(ab);
      } catch (e) {
        try {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, errorCode: 'BRIDGE_ERROR', message: e && e.message }));
        } catch (_) { /* ignore */ }
      }
    });
  }));
}

async function dropOwnTempDatabase(adminClient, dbName) {
  if (!/^test_r06_wpc_[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error('拒绝 DROP 非本轮 test_r06_wpc_* 数据库: ' + dbName);
  }
  await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  const check = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  const verifiedGone = check.rows.length === 0;
  droppedDatabases.push({ database: dbName, verifiedGone });
  if (!verifiedGone) throw new Error('临时库 DROP 后仍存在: ' + dbName);
}

async function createE2eDatabase(adminClient) {
  await dropOwnTempDatabaseIfExists(adminClient, E2E_DB);
  const conns = await adminClient.query(
    'SELECT count(*)::int AS c FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [TEMPLATE_DB],
  );
  let cloned = false;
  let cloneError = null;
  if (conns.rows[0].c === 0) {
    try {
      await adminClient.query(`CREATE DATABASE "${E2E_DB}" TEMPLATE "${TEMPLATE_DB}"`);
      cloned = true;
      e2eEvidence.cloneMethod = 'CREATE_DATABASE_TEMPLATE';
    } catch (e) {
      cloneError = e.message;
    }
  }
  if (!cloned) {
    await adminClient.query(`CREATE DATABASE "${E2E_DB}"`);
    const dumpFile = path.join(os.tmpdir(), `r06-wpc-schema-${process.pid}.sql`);
    const pgEnv = { ...process.env, PGPASSWORD: PG_PASSWORD };
    try {
      execFileSync('pg_dump', [
        '--schema-only', '--no-owner', '--no-privileges',
        '-h', PG_HOST, '-p', String(PG_PORT), '-U', PG_USER, '-d', TEMPLATE_DB, '-f', dumpFile,
      ], { env: pgEnv, stdio: ['ignore', 'pipe', 'pipe'] });
      execFileSync('psql', [
        '-X', '-v', 'ON_ERROR_STOP=1', '-q',
        '-h', PG_HOST, '-p', String(PG_PORT), '-U', PG_USER, '-d', E2E_DB, '-f', dumpFile,
      ], { env: pgEnv, stdio: ['ignore', 'pipe', 'pipe'] });
      e2eEvidence.cloneMethod = 'PG_DUMP_SCHEMA_ONLY';
    } finally {
      try { fs.unlinkSync(dumpFile); } catch (_) { /* ignore */ }
    }
    if (cloneError) cleanupNotes.push(`模板直连克隆回退 pg_dump 原因: ${cloneError}`);
  }
}

async function dropOwnTempDatabaseIfExists(adminClient, dbName) {
  if (!/^test_r06_wpc_[A-Za-z0-9_]+$/.test(dbName)) {
    throw new Error('拒绝操作非 test_r06_wpc_* 数据库: ' + dbName);
  }
  const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (exists.rows.length) {
    await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  }
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log('=== HSE-R06 WP-C /hse-api 代理一致性专项测试开始 ===');

  // ---------- Part A: Pages Function ----------
  const pagesMod = await import(pathToFileURL(path.join(H5_DIR, 'pages', 'functions', 'hse-api', '[[route]].js')).href);
  const pagesBridgeHits = [];
  const captureHits = [];
  let pagesBridgeBase = null;

  try {
    // Mock Worker（proxyToWorker 目标）
    const workerMock = trackServer(http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Data-Source': 'worker-mock' });
        res.end(JSON.stringify({ marker: 'WORKER_ORIGIN_HIT', method: req.method, path: req.url }));
      });
    }));
    const workerBase = await listenServer(workerMock, 0);

    // 上游直连捕获服务器
    const captureServer = trackServer(http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const bodyBuf = Buffer.concat(chunks);
        captureHits.push({
          method: req.method,
          url: req.url,
          auth: req.headers.authorization || '',
          contentType: req.headers['content-type'] || '',
          idempotencyKey: req.headers['idempotency-key'] || '',
          body: bodyBuf.toString('utf8'),
        });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, marker: 'DIRECT_BACKEND_HIT' }));
      });
    }));
    const captureBase = await listenServer(captureServer, 0);

    const directEnv = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: captureBase };
    pagesBridgeBase = await listenServer(createPagesBridge(pagesMod, () => directEnv, pagesBridgeHits), 0);

    const callPages = (pathAndQuery, { method = 'GET', headers = {}, body, env } = {}) => {
      const h = { ...headers };
      if (body !== undefined && !Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) {
        h['Content-Type'] = 'application/json';
      }
      return pagesMod.onRequest({
        request: new Request('http://pages.local' + pathAndQuery, {
          method,
          headers: h,
          body: body !== undefined && method !== 'GET' && method !== 'HEAD'
            ? (typeof body === 'string' ? body : JSON.stringify(body))
            : undefined,
        }),
        env: env || directEnv,
        params: {},
        waitUntil() {},
        next() {},
      });
    };

    await test('A01 Pages 直连默认关闭：仅配 HSE_API_BASE_URL 或 HSE_PROXY_ENABLED 非 true 时全部走 proxyToWorker', async () => {
      const nonDirectEnvs = [
        { name: 'only BASE_URL', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase } },
        { name: 'ENABLED=false', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: 'false' } },
        { name: 'ENABLED=1', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: '1' } },
        { name: 'ENABLED empty', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: '' } },
        { name: 'ENABLED spaces', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: '   ' } },
        { name: 'VIA_WORKER=true', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: 'true', HSE_PROXY_VIA_WORKER: 'true' } },
        { name: 'VIA_WORKER padded TRUE', env: { HSE_API_BASE_URL: captureBase, WORKER_ORIGIN: workerBase, HSE_PROXY_ENABLED: 'true', HSE_PROXY_VIA_WORKER: ' TRUE ' } },
      ];
      const outcomes = [];
      for (const c of nonDirectEnvs) {
        const before = captureHits.length;
        const r = await callPages('/hse-api/auth/login', {
          method: 'POST',
          body: { username: 'u', password: 'p' },
          env: c.env,
        });
        const j = await r.json();
        assert.strictEqual(r.status, 200, c.name + ' 应由 mock Worker 返回 200，实际 ' + r.status + ' ' + JSON.stringify(j));
        assert.strictEqual(j.marker, 'WORKER_ORIGIN_HIT', c.name + ' 应打 WORKER_ORIGIN_HIT');
        assert.strictEqual(captureHits.length - before, 0, c.name + ' 不得直连上游后端');
        outcomes.push({ case: c.name, hit: j.marker, directUpstreamHits: captureHits.length - before });
      }
      return { nonDirectCases: outcomes };
    });

    await test('A02 Pages 非法/非 http(s)/带凭据 URL 时即使 ENABLED=true 也不直连', async () => {
      const badBases = [
        'ftp://127.0.0.1:2121',
        'not-a-url',
        '',
        'http://',
        'http://user:CHANGE_ME@127.0.0.1:59999',
        'https://user@127.0.0.1:59999',
      ];
      const outcomes = [];
      for (const bad of badBases) {
        const before = captureHits.length;
        const r = await callPages('/hse-api/me', {
          headers: { Authorization: 'Bearer tok' },
          env: { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: bad, WORKER_ORIGIN: workerBase },
        });
        const j = await r.json();
        assert.strictEqual(j.marker, 'WORKER_ORIGIN_HIT', '非法 URL ' + JSON.stringify(bad) + ' 应回退原 proxyToWorker 分支');
        assert.strictEqual(captureHits.length - before, 0, '非法 URL 不得直连上游');
        outcomes.push({ base: bad, marker: j.marker });
      }
      return outcomes;
    });

    await test('A03 Pages 显式 ENABLED=true（含大小写/空白归一化）才直连，trim 尾斜杠基址正确', async () => {
      const cases = [
        { env: { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: captureBase } },
        { env: { HSE_PROXY_ENABLED: '  TrUe  ', HSE_API_BASE_URL: captureBase + '/' } },
      ];
      for (const c of cases) {
        const before = captureHits.length;
        const r = await callPages('/hse-api/me', { headers: { Authorization: 'Bearer tok-direct' }, env: c.env });
        const j = await r.json();
        assert.strictEqual(r.status, 200);
        assert.strictEqual(j.marker, 'DIRECT_BACKEND_HIT');
        assert.strictEqual(captureHits.length - before, 1);
        assert.strictEqual(captureHits[captureHits.length - 1].url, '/api/mobile/v1/me');
        assert.strictEqual(r.headers.get('x-data-source'), 'hse-api');
      }
      return { cases: cases.length };
    });

    await test('A04 Pages 直连白名单上游 URL 精确映射（H5 auth + 业务 + 新增 PUT/training POST）', async () => {
      const cases = [
        { method: 'POST', sub: '/auth/login', body: { username: 'u', password: 'p' }, noAuth: true, expectUrl: '/api/h5/auth/login' },
        { method: 'POST', sub: '/auth/refresh', body: { refreshToken: 'rt' }, noAuth: true, expectUrl: '/api/h5/auth/refresh' },
        { method: 'POST', sub: '/auth/logout', body: {}, noAuth: true, expectUrl: '/api/h5/auth/logout' },
        { method: 'POST', sub: '/training/activities', body: { clientRequestId: 'c1' }, expectUrl: '/api/mobile/v1/activities' },
        { method: 'GET', sub: '/training/activities?page=2&pageSize=5', expectUrl: '/api/mobile/v1/training/activities?page=2&pageSize=5' },
        { method: 'POST', sub: '/activities', body: { clientRequestId: 'c2' }, expectUrl: '/api/mobile/v1/activities' },
        { method: 'PUT', sub: '/patrol/records/12', body: { content: 'updated' }, expectUrl: '/api/mobile/v1/patrol/records/12' },
        { method: 'POST', sub: '/patrol/records', body: { content: 'created' }, expectUrl: '/api/mobile/v1/patrol/records' },
        { method: 'GET', sub: '/patrol/records?page=1', expectUrl: '/api/mobile/v1/patrol/records?page=1' },
        { method: 'GET', sub: '/me', expectUrl: '/api/mobile/v1/me' },
        { method: 'GET', sub: '/summary', expectUrl: '/api/mobile/v1/summary' },
        { method: 'POST', sub: '/attachments', body: { x: 1 }, expectUrl: '/api/mobile/v1/attachments' },
        { method: 'GET', sub: '/attachments/42/url', expectUrl: '/api/mobile/v1/attachments/42/url' },
        { method: 'GET', sub: '/attachments/42/content', expectUrl: '/api/mobile/v1/attachments/42/content' },
      ];
      const mappings = [];
      for (const c of cases) {
        const before = captureHits.length;
        const headers = c.noAuth ? {} : { Authorization: 'Bearer bearer-token-xyz', 'Idempotency-Key': 'idem-' + mappings.length };
        const r = await callPages('/hse-api' + c.sub, { method: c.method, headers, body: c.body });
        assert.strictEqual(r.status, 200, c.sub + ' 应透传 200');
        assert.strictEqual(captureHits.length - before, 1, c.sub + ' 应恰好打上游 1 次');
        const last = captureHits[captureHits.length - 1];
        assert.strictEqual(last.method, c.method);
        assert.strictEqual(last.url, c.expectUrl, `${c.method} ${c.sub} → 期望 ${c.expectUrl}，实际 ${last.url}`);
        if (!c.noAuth) assert.strictEqual(last.auth, 'Bearer bearer-token-xyz');
        mappings.push({ method: c.method, sub: c.sub, upstream: last.url });
      }
      return { mappings };
    });

    await test('A05 Pages 非白名单 404 / 已知路径错误方法 405 / 非公开缺 Bearer 401 且零上游请求', async () => {
      const negatives = [
        { method: 'POST', sub: '/hazards', expectStatus: 404 },
        { method: 'GET', sub: '/admin/users', expectStatus: 404 },
        { method: 'DELETE', sub: '/patrol/records', expectStatus: 405 },
        { method: 'POST', sub: '/me', expectStatus: 405 },
        { method: 'PUT', sub: '/training/activities', expectStatus: 405 },
        { method: 'PUT', sub: '/patrol/records/abc', expectStatus: 404 },
        { method: 'PUT', sub: '/patrol/records/12/extra', expectStatus: 404 },
        { method: 'GET', sub: '/patrol/records/12', expectStatus: 405 },
        { method: 'PUT', sub: '/patrol/records/12', expectStatus: 401, noAuth: true },
      ];
      const before = captureHits.length;
      const outcomes = [];
      for (const c of negatives) {
        const headers = c.noAuth ? {} : { Authorization: 'Bearer bearer-token-xyz' };
        const r = await callPages('/hse-api' + c.sub, { method: c.method, headers, body: c.method === 'GET' ? undefined : {} });
        assert.strictEqual(r.status, c.expectStatus, `${c.method} ${c.sub} 期望 ${c.expectStatus}，实际 ${r.status}`);
        outcomes.push({ method: c.method, sub: c.sub, status: r.status });
      }
      assert.strictEqual(captureHits.length - before, 0, '404/405/401 本地短路绝不发上游请求');
      return outcomes;
    });

    // ---------- Part B: Worker hseProxy ----------
    const workerProxy = await import(pathToFileURL(path.join(H5_DIR, 'worker', 'hseProxy.js')).href);

    await test('B01 Worker WORKER_PROXY_ALLOWED_ROUTES 同步包含新增 3 条白名单', async () => {
      const list = workerProxy.WORKER_PROXY_ALLOWED_ROUTES;
      const required = [
        'GET /hse-api/me -> /api/mobile/v1/me',
        'GET /hse-api/summary -> /api/mobile/v1/summary',
        'GET /hse-api/attachments/:id/content -> /api/mobile/v1/attachments/:id/content',
      ];
      for (const item of required) assert.ok(list.includes(item), '缺少导出清单项: ' + item);
      return { count: list.length, added: required };
    });

    await test('B02 Worker 新增 /me /summary /attachments/:id/content 正确映射上游（queryParams 按声明过滤）', async () => {
      const calls = [];
      const fetchImpl = async (url, init) => {
        calls.push({ url, method: init.method, auth: init.headers.get('Authorization') });
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      const env = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: 'http://upstream.local' };
      const cases = [
        { path: '/hse-api/me?foo=bar&page=9', expect: 'http://upstream.local/api/mobile/v1/me' },
        { path: '/hse-api/summary?from=2026-01-01', expect: 'http://upstream.local/api/mobile/v1/summary' },
        { path: '/hse-api/attachments/Att_1-2/content?download=1', expect: 'http://upstream.local/api/mobile/v1/attachments/Att_1-2/content' },
      ];
      for (const c of cases) {
        const r = await workerProxy.handleHseProxy(
          new Request('https://worker.example' + c.path, { headers: { Authorization: 'Bearer good-token' } }),
          env, {}, { fetchImpl },
        );
        assert.strictEqual(r.status, 200);
      }
      assert.strictEqual(calls.length, 3);
      cases.forEach((c, i) => {
        assert.strictEqual(calls[i].url, c.expect, `${c.path} → 期望 ${c.expect}，实际 ${calls[i].url}`);
        assert.strictEqual(calls[i].auth, 'Bearer good-token');
      });
      return { calls: calls.map((c) => ({ method: c.method, url: c.url })) };
    });

    await test('B03 Worker 新增路由缺 Bearer 本地 401、PUT/POST 非授权方法 405、非法附件 ID 404，零上游调用', async () => {
      const calls = [];
      const fetchImpl = async (url, init) => {
        calls.push({ url, method: init.method });
        return new Response('{}', { status: 200 });
      };
      const env = { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: 'http://upstream.local' };
      const outcomes = [];
      const run = async (method, path, withAuth, expectStatus, expectCode) => {
        const headers = withAuth ? { Authorization: 'Bearer good-token' } : {};
        const r = await workerProxy.handleHseProxy(
          new Request('https://worker.example' + path, { method, headers }),
          env, {}, { fetchImpl },
        );
        const j = await r.json();
        assert.strictEqual(r.status, expectStatus, `${method} ${path} 期望 ${expectStatus}，实际 ${r.status} ${JSON.stringify(j)}`);
        if (expectCode) assert.strictEqual(j.errorCode, expectCode);
        outcomes.push({ method, path: path.slice(0, 60), status: r.status, errorCode: j.errorCode });
      };

      for (const p of ['/hse-api/me', '/hse-api/summary', '/hse-api/attachments/abc/content']) {
        await run('GET', p, false, 401, 'BEARER_TOKEN_REQUIRED');
      }
      await run('PUT', '/hse-api/me', true, 405, 'METHOD_NOT_ALLOWED');
      await run('PUT', '/hse-api/summary', true, 405, 'METHOD_NOT_ALLOWED');
      await run('POST', '/hse-api/attachments/abc/content', true, 405, 'METHOD_NOT_ALLOWED');
      await run('PUT', '/hse-api/attachments/abc/content', true, 405, 'METHOD_NOT_ALLOWED');
      await run('GET', '/hse-api/attachments/bad%20id/content', true, 404, 'ROUTE_NOT_WHITELISTED');
      await run('GET', '/hse-api/attachments/' + 'a'.repeat(65) + '/content', true, 404, 'ROUTE_NOT_WHITELISTED');
      assert.strictEqual(calls.length, 0, '本地 401/405/404 绝不触达上游');
      return outcomes;
    });

    await test('B04 Worker 新增 GET 网络失败不伪造 200（无 handler 返回 503 FALLBACK_HANDLER_NOT_CONFIGURED，关闭回退返回 502 postgres-error）', async () => {
      const failingFetch = async () => { throw new Error('simulated network unreachable'); };
      const r1 = await workerProxy.handleHseProxy(
        new Request('https://worker.example/hse-api/me', { headers: { Authorization: 'Bearer good-token' } }),
        { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: 'http://upstream.local' },
        {}, { fetchImpl: failingFetch },
      );
      const j1 = await r1.json();
      assert.strictEqual(r1.status, 503);
      assert.strictEqual(r1.headers.get('x-data-source'), 'feishu-fallback');
      assert.strictEqual(j1.errorCode, 'FALLBACK_HANDLER_NOT_CONFIGURED');
      assert.strictEqual(j1.ok, false);

      const r2 = await workerProxy.handleHseProxy(
        new Request('https://worker.example/hse-api/summary', { headers: { Authorization: 'Bearer good-token' } }),
        { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: 'http://upstream.local', HSE_PROXY_FALLBACK_TO_FEISHU: 'false' },
        {}, { fetchImpl: failingFetch },
      );
      const j2 = await r2.json();
      assert.strictEqual(r2.status, 502);
      assert.strictEqual(r2.headers.get('x-data-source'), 'postgres-error');
      assert.strictEqual(j2.ok, false);
      return {
        defaultNoHandler: { status: r1.status, dataSource: r1.headers.get('x-data-source'), errorCode: j1.errorCode },
        fallbackDisabled: { status: r2.status, dataSource: r2.headers.get('x-data-source'), errorCode: j2.errorCode },
      };
    });

    // ---------- Part C: 真实 E2E（未绑微信 H5 用户） ----------
    const adminClient = new Client({
      host: PG_HOST, port: PG_PORT, user: PG_USER, password: PG_PASSWORD, database: 'postgres',
      connectionTimeoutMillis: 10000, statement_timeout: 60000,
    });
    let adminConnected = false;
    let pool = null;
    let createdDb = null;
    let backendServer = null;

    try {
      await adminClient.connect();
      adminConnected = true;
      createdDb = E2E_DB;
      await createE2eDatabase(adminClient);

      // 在 require 任何 server 模块前显式固定全部隔离环境变量（dotenv 不覆盖已存在变量）
      for (const k of ['DATABASE_URL', 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSWORD', 'R04_ORG_MAPPING_TABLE']) {
        delete process.env[k];
      }
      Object.assign(process.env, {
        NODE_ENV: 'test',
        DB_HOST: PG_HOST,
        DB_PORT: String(PG_PORT),
        DB_USER: PG_USER,
        DB_PASSWORD: PG_PASSWORD,
        DB_NAME: E2E_DB,
        DB_DATABASE: E2E_DB,
        JWT_SECRET: 'TEST_ONLY_Aa1!5d3d49cc544db9778fef8d81c6a5d38c36259',
        JWT_REFRESH_SECRET: 'TEST_ONLY_Aa1!245e23e1408b9e188440e66ddfacdcea89d0df359',
        JWT_ACCESS_EXPIRES_IN: '2h',
        HSE_ENFORCE_HTTPS: 'false',
        SERVE_DIST: '0',
        RATE_LIMIT_MAX_REQUESTS: '1000000',
        RATE_LIMIT_BI_MAX: '1000000',
        RATE_LIMIT_IOT_MAX: '1000000',
        ATTACHMENT_STORAGE_DRIVER: 'mock',
        FEISHU_SYNC_ENABLED: 'false',
        WPS_GRID_SYNC: 'false',
        WX_MINIPROGRAM_SECRET: '',
        WX_MINIPROGRAM_APPID: '',
        UPLOAD_DIR: path.join(EVIDENCE_DIR, 'wpc-e2e-uploads'),
      });

      const serverPool = require(path.join(SERVER_DIR, 'config', 'db.js')).pool;
      pool = serverPool;
      assert.strictEqual(serverPool.options.database, E2E_DB, 'server pool 必须指向自建临时库');
      assert.strictEqual(serverPool.options.host, PG_HOST);
      assert.strictEqual(Number(serverPool.options.port), PG_PORT);
      const dbCheck = await serverPool.query('SELECT current_database() AS db');
      assert.strictEqual(dbCheck.rows[0].db, E2E_DB, 'current_database() 必须为 ' + E2E_DB);

      const suffix = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      const username = ('r06wpc_h5_' + suffix).slice(0, 48);
      const password = 'TEST_ONLY_Aa1!23fa94ab62298c1d';
      const realName = 'R06WPCH5未绑微信测试员';
      const role = 'hse_manager';
      const employeeCode = ('R06WPC_' + suffix).slice(0, 48);
      const passwordHash = bcrypt.hashSync(password, 10);

      const empRes = await serverPool.query(
        'INSERT INTO employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id',
        [employeeCode, realName, '安环测试部'],
      );
      const employeeId = Number(empRes.rows[0].id);
      const userRes = await serverPool.query(
        'INSERT INTO users (username, password_hash, role, real_name, department, employee_id, is_active) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id',
        [username, passwordHash, role, realName, '安环测试部', employeeId],
      );
      const userId = Number(userRes.rows[0].id);
      const bindCount = await serverPool.query('SELECT count(*)::int AS c FROM wechat_user_bindings WHERE user_id = $1', [userId]);
      e2eEvidence.wechatBindingCount = bindCount.rows[0].c;
      assert.strictEqual(e2eEvidence.wechatBindingCount, 0, '测试用户必须没有任何微信绑定记录');
      e2eEvidence.fixture = { userId, employeeId, username, role };

      // 启动真实 server/app.js（NODE_ENV=test 不自动 listen，由 http.createServer 监听测试端口）
      const app = require(path.join(SERVER_DIR, 'app.js'));
      backendServer = trackServer(http.createServer(app));
      let backendBase = null;
      try {
        backendBase = await listenServer(backendServer, PREFERRED_BACKEND_PORT);
      } catch (e) {
        if (e && e.code === 'EADDRINUSE') {
          backendBase = await listenServer(backendServer, 0);
        } else {
          throw e;
        }
      }
      e2eEvidence.backendBase = backendBase;

      // 启动 Pages Function 本地 HTTP 桥（直连真实后端）
      const bridgeHits = [];
      const bridgeServer = createPagesBridge(
        pagesMod,
        () => ({ HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: backendBase }),
        bridgeHits,
      );
      const bridgeBase = await listenServer(bridgeServer, 0);
      e2eEvidence.bridgeBase = bridgeBase;

      // grid-mobile-cloudflare/package.json type=module：require 可能返回 ESM namespace，UMD 会挂载 globalThis.HseSession
      const sessionPath = path.join(H5_DIR, 'frontend', 'hse-session.js');
      let HseSession = null;
      try { HseSession = require(sessionPath); } catch (_) { /* ignore */ }
      if (!HseSession || typeof HseSession.createHseSession !== 'function') HseSession = globalThis.HseSession;
      assert.ok(HseSession && typeof HseSession.createHseSession === 'function', 'hse-session.js 导出/挂载 createHseSession');
      const httpTrace = e2eEvidence.httpTrace;
      const tracedFetch = async (input, init) => {
        const method = (init && init.method) || (input && input.method) || 'GET';
        const res = await fetch(input, init);
        httpTrace.push({ method: String(method).toUpperCase(), url: String(input), status: res.status });
        return res;
      };
      let expiredCb = 0;
      const storage = makeMemStorage({ h5_session_token: 'legacy-token-must-remain-untouched' });
      const sess = HseSession.createHseSession({
        storage,
        baseUrl: bridgeBase + '/hse-api',
        timeoutMs: 15000,
        fetchImpl: tracedFetch,
        onAuthExpired: () => { expiredCb++; },
      });
      e2eEvidence.sessionFlow = {};

      await test('E2E-01 未绑微信用户 HseSession.login → 走 /hse-api/auth/login → /api/h5/auth/login 成功且 clientChannel=h5', async () => {
        const user = await sess.login(username, password);
        assert.ok(user && typeof user === 'object', 'login 返回用户对象');
        assert.strictEqual(user.username, username, 'login 返回 user.username 匹配');
        const access = sess.getAccessToken();
        const refresh = sess.getRefreshToken();
        assert.ok(access && refresh, 'accessToken 与 refreshToken 均已写入');
        const payload = jwt.decode(access);
        assert.strictEqual(payload.clientChannel, 'h5');
        assert.strictEqual(payload.type, 'access');
        assert.strictEqual(payload.id, userId);
        assert.strictEqual(storage.getItem('h5_session_token'), 'legacy-token-must-remain-untouched');
        e2eEvidence.sessionFlow.login = { ok: true, user, clientChannel: payload.clientChannel, accessJti: payload.jti };
        return e2eEvidence.sessionFlow.login;
      });

      await test('E2E-02 未绑微信用户 getMe / getSummary / getPatrolList 全部 HTTP 200（mobileAuthGuard 不再因无微信绑定 401）', async () => {
        const t0 = httpTrace.length;
        const me = await sess.getMe();
        const summary = await sess.getSummary();
        const patrol = await sess.getPatrolList({ page: 1, pageSize: 5 });
        const trace = httpTrace.slice(t0).filter((t) => !/\/hse-api\/auth\//.test(t.url));
        assert.strictEqual(trace.length, 3, '无 401 刷新重试，3 个读请求各 1 次 HTTP');
        for (const t of trace) assert.strictEqual(t.status, 200, `读接口应返回 HTTP 200: ${JSON.stringify(trace)}`);
        assert.ok(me && me.data, 'getMe 返回 data');
        assert.strictEqual(me.data.user.username, username);
        assert.strictEqual(Number(me.data.employee.employeeId), employeeId);
        assert.ok(me.data.binding && me.data.binding.bound === false, 'getMe 明确显示微信未绑定 bound=false');
        assert.ok(summary && summary.ok === true && summary.data, 'getSummary 返回真实聚合 ok=true');
        assert.ok(patrol && patrol.ok === true && patrol.data && Array.isArray(patrol.data.rows), 'getPatrolList 返回 rows 数组');
        e2eEvidence.sessionFlow.reads = {
          meHttpStatus: trace[0].status,
          summaryHttpStatus: trace[1].status,
          patrolHttpStatus: trace[2].status,
          meBinding: me.data.binding,
          summaryOk: summary.ok,
          patrolRowCount: patrol.data.rows.length,
        };
        return e2eEvidence.sessionFlow.reads;
      });

      await test('E2E-03 错误密码登录被拒绝（HTTP 401）且不覆盖已登录有效会话', async () => {
        const accessBefore = sess.getAccessToken();
        const err = await sess.login(username, 'WrongPassword!999').then(() => null, (e) => e);
        assert.ok(err, '错误密码必须 reject');
        assert.strictEqual(err.status, 401, '错误密码返回 401，实际 ' + err.status);
        assert.strictEqual(sess.getAccessToken(), accessBefore, '失败登录不覆盖原 accessToken');
        const me = await sess.getMe();
        assert.ok(me && me.data && me.data.user.username === username);
        e2eEvidence.sessionFlow.wrongPassword = { status: err.status, sessionPreserved: true };
        return e2eEvidence.sessionFlow.wrongPassword;
      });

      await test('E2E-04 过期 accessToken 触发 HseSession 401 单飞 refresh（/hse-api/auth/refresh → /api/h5/auth/refresh）→ getMe 200', async () => {
        const refreshTokenBefore = sess.getRefreshToken();
        const expiredAccess = jwt.sign(
          { id: userId, username, role, realName, clientChannel: 'h5', type: 'access' },
          process.env.JWT_SECRET,
          { expiresIn: -30, jwtid: crypto.randomUUID() },
        );
        sess.saveTokens(expiredAccess, refreshTokenBefore);
        const t0 = httpTrace.length;
        const b0 = bridgeHits.filter((h) => h.method === 'POST' && h.path === '/hse-api/auth/refresh').length;
        const [m1, m2, m3] = await Promise.all([sess.getMe(), sess.getMe(), sess.getMe()]);
        const trace = httpTrace.slice(t0);
        const refreshTrace = trace.filter((t) => t.url.endsWith('/hse-api/auth/refresh'));
        const meTrace = trace.filter((t) => t.url.endsWith('/hse-api/me'));
        assert.strictEqual(refreshTrace.length, 1, '3 并发 401 只发起 1 次 refresh');
        assert.strictEqual(refreshTrace[0].status, 200, 'refresh HTTP 200');
        assert.strictEqual(meTrace.length, 6, '3 次初始 401 + 3 次重试');
        assert.strictEqual(meTrace.filter((t) => t.status === 401).length, 3);
        assert.strictEqual(meTrace.filter((t) => t.status === 200).length, 3);
        for (const m of [m1, m2, m3]) assert.ok(m && m.data && m.data.user.username === username);
        assert.notStrictEqual(sess.getAccessToken(), expiredAccess, 'accessToken 已轮换');
        const newPayload = jwt.decode(sess.getAccessToken());
        assert.strictEqual(newPayload.clientChannel, 'h5');
        assert.strictEqual(newPayload.type, 'access');
        assert.strictEqual(expiredCb, 0, 'refresh 成功不触发 onAuthExpired');
        const bridgeRefreshCount = bridgeHits.filter((h) => h.method === 'POST' && h.path === '/hse-api/auth/refresh').length;
        assert.strictEqual(bridgeRefreshCount - b0, 1, 'Pages 桥收到恰好 1 次 refresh');
        e2eEvidence.sessionFlow.refresh = {
          concurrentRequests: 3,
          refreshHttpCalls: refreshTrace.length,
          initial401Count: 3,
          retry200Count: 3,
          newAccessClientChannel: newPayload.clientChannel,
          newAccessJti: newPayload.jti,
          sessionValid: true,
        };
        return e2eEvidence.sessionFlow.refresh;
      });

      await test('E2E-05 HseSession.logout 撤销服务端令牌（黑名单落库），旧 accessToken / refreshToken 均 401，本地凭证清空', async () => {
        const lastAccess = sess.getAccessToken();
        const lastRefresh = sess.getRefreshToken();
        const accessJti = jwt.decode(lastAccess).jti;
        const refreshJti = jwt.decode(lastRefresh).jti;
        const lo = await sess.logout();
        assert.strictEqual(lo.ok, true, 'logout ok=true: ' + JSON.stringify(lo));
        assert.strictEqual(lo.status, 200);
        assert.strictEqual(sess.getAccessToken(), null);
        assert.strictEqual(sess.getRefreshToken(), null);
        assert.strictEqual(sess.isAuthenticated(), false);

        const meAfter = await fetch(bridgeBase + '/hse-api/me', { headers: { Authorization: 'Bearer ' + lastAccess } });
        assert.strictEqual(meAfter.status, 401, 'logout 后旧 accessToken 请求 /me 必须 401，实际 ' + meAfter.status);
        const refreshAfter = await fetch(bridgeBase + '/hse-api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: lastRefresh }),
        });
        assert.strictEqual(refreshAfter.status, 401, 'logout 后旧 refreshToken 刷新必须 401，实际 ' + refreshAfter.status);

        const bl = await serverPool.query('SELECT token_jti FROM token_blacklist WHERE token_jti = ANY($1::text[])', [[accessJti, refreshJti]]);
        assert.strictEqual(bl.rows.length, 2, 'access 与 refresh 两个 jti 均应写入 token_blacklist');
        e2eEvidence.revokedJtiVerified = true;
        e2eEvidence.sessionFlow.logout = {
          status: lo.status,
          localTokensCleared: true,
          oldAccessMeStatus: meAfter.status,
          oldRefreshStatus: refreshAfter.status,
          blacklistedJtiCount: bl.rows.length,
        };
        return e2eEvidence.sessionFlow.logout;
      });
    } catch (e) {
      fatalError = (e && e.stack) || String(e);
      console.error('FATAL E2E 阶段异常:', fatalError);
    } finally {
      try {
        await closeAllServers();
      } catch (e) {
        cleanupError = 'close servers failed: ' + (e && e.message);
      }
      if (pool) {
        try { await new Promise((r) => setTimeout(r, 800)); } catch (_) { /* ignore */ }
        try { await pool.end(); } catch (e) { cleanupNotes.push('pool.end: ' + e.message); }
      }
      if (adminConnected) {
        if (createdDb) {
          try {
            await dropOwnTempDatabase(adminClient, createdDb);
          } catch (e) {
            cleanupError = (cleanupError ? cleanupError + '; ' : '') + 'drop temp db failed: ' + (e && e.message);
          }
        }
        try { await adminClient.end(); } catch (e) { cleanupNotes.push('adminClient.end: ' + e.message); }
      }
    }
  } catch (e) {
    fatalError = fatalError || ((e && e.stack) || String(e));
    console.error('FATAL 测试主流程异常:', fatalError);
    try { await closeAllServers(); } catch (_) { /* ignore */ }
  }

  // 清理本脚本遗留的临时库兜底（若外层中断前仍残留同名前缀库，仅检查并记录，不做泛化删除）
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const summary = {
    suite: 'r06-wpc-h5-proxy',
    startedAt,
    finishedAt: new Date().toISOString(),
    pass,
    fail,
    total: results.length,
    fatalError,
    cleanupError,
    cleanupNotes,
    droppedDatabases,
    e2e: e2eEvidence,
    tests: results,
  };
  // 外层若有 baselineStartedAt 字段需求时以单文件落盘；原子写避免半截 JSON
  const tmpJson = EVIDENCE_JSON + '.tmp';
  fs.writeFileSync(tmpJson, JSON.stringify(summary, null, 2), 'utf8');
  fs.renameSync(tmpJson, EVIDENCE_JSON);
  console.log(`\n=== R06 WP-C 专项测试结果: PASS ${pass} / FAIL ${fail} / TOTAL ${results.length} ===`);
  console.log('证据文件:', EVIDENCE_JSON);
  process.exit(fail > 0 || fatalError || cleanupError ? 1 : 0);
}

main().catch((e) => {
  console.error('main fatal', e);
  try {
    fs.writeFileSync(EVIDENCE_JSON, JSON.stringify({ fatalError: (e && e.stack) || String(e), pass: 0, fail: -1, results }, null, 2));
  } catch (_) { /* ignore */ }
  process.exit(2);
});
