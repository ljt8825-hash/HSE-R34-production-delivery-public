/**
 * HSE-R05 WP-D 三端上线流程验证（小程序 / H5 / PC）
 *
 * 执行深度（如实声明）：
 * - 数据库：仅 127.0.0.1:5432 隔离 test_ 库（默认 test_hse_r05_wpd，可用 R05_WPD_DB 覆盖为自建隔离库）。
 *   端口基址默认 5941（可用 R05_WPD_PORT_BASE / R05_WPD_SLOW_PORT / R05_WPD_CLOSED_PORT 覆盖），绝不使用 5876。
 *   启动前 setupIsolatedEnv 设置全部 DB_ 与 JWT_ 环境变量。
 * - 后端：在 127.0.0.1:5941 启动真实 Express + 真实 authMiddleware + 真实 mobileAuthGuard + 真实 apiPermissionGuard
 *   + 真实 mobileV1Profile / mobileV1Activities / mobileV1Attachments(MockAttachmentStorage 对象存储 + 真实 biz_attachments PG 行)
 *   / mobileV1R04Read / hseV1AdminRead / auth / wechat-auth 路由与 activityService / attachmentService。
 *   未合入 WP-B 的写端点（POST /mobile/v1/patrol/records、PUT /mobile/v1/me/profile、PC review/stats/patrol detail）在
 *   「开关 ON」场景使用显式标注的 WP_B_*_HARNESS_REAL_PG 适配（真实写隔离 PG 库，绝不连生产库）；「开关 OFF」场景：
 *     - MP 写门禁 403 走真实 apiPermissionGuard（REAL_RBAC_WRITE_BLOCKED_403，errorCode=WRITE_ENDPOINT_BLOCKED）；
 *     - PC review 403 走 routeRbac 同构 403 包络，标注 MOCK_FLAG_OFF_403_CONTRACT。
 * - H5：真实 import ESM pages/functions/hse-api/[[route]].js 的 onRequest，既直接调用（含上游不可达 502 / 超时 504 测试），
 *   也通过 127.0.0.1:5942 真实 HTTP 桥执行 onRequest，供真实 fetch 版 frontend/hse-session.js 调用；
 *   frontend/app.js 在 Node vm 沙箱中执行真实源码。非 pg 模式与 pg 模式均覆盖。
 * - 小程序：ts.transpileModule 执行真实 TS 模块与真实 Page({...})（check/confirm/form/me），
 *   wx.request / wx.uploadFile 打桩桥接到 127.0.0.1:5941 真实 Node HTTP（multipart 带真实 PNG 字节）。
 * - PC：vue-tsc 前后基线对比；真实 hseV1.ts 函数（编译执行）通过真实 HTTP 调 5941；
 *   使用 @vue/compiler-sfc 编译真实 training/index.vue、grid/index.vue 的 <script setup> 并在 Node 执行 setup 绑定，
 *   通过真实 HTTP 调用 5941（标注 COMPILED_VUE_SCRIPT_REAL_HTTP）。无真实浏览器渲染 / 无微信开发者工具 / 无真机（DEVICE_VERIFIED=0）。
 */
'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');

// ---- 1. 必须在 require 任何 server/ 模块之前设置隔离测试环境 ----
const DB_NAME = process.env.R05_WPD_DB || 'test_hse_r05_wpd';
if (!/^test_[A-Za-z0-9_]+$/.test(DB_NAME)) {
  throw new Error('Refusing non-test database name: ' + DB_NAME);
}
const PORT_BASE = Number(process.env.R05_WPD_PORT_BASE || 5941);
const SLOW_PORT = Number(process.env.R05_WPD_SLOW_PORT || PORT_BASE + 3);
const CLOSED_PORT = Number(process.env.R05_WPD_CLOSED_PORT || PORT_BASE + 8);
for (const p of [PORT_BASE, PORT_BASE + 1, SLOW_PORT, CLOSED_PORT]) {
  if (!Number.isInteger(p) || p < 1024 || p > 65535 || p === 5876) {
    throw new Error('Refusing invalid or production test port: ' + p);
  }
}
const envHelper = require('./r05-test-env.cjs');
envHelper.setupIsolatedEnv(DB_NAME);
process.env.NODE_ENV = 'test';

const ROOT = path.resolve(__dirname, '..', '..');
const MP_DIR = path.join(ROOT, 'miniprogram', 'miniprogram');
const H5_DIR = path.join(ROOT, 'grid-mobile-cloudflare');
const WEB_NAIVE = path.join(ROOT, '安全看板vben', 'apps', 'web-naive');
const LOG_DIR = process.env.R05_WPD_LOG_DIR || path.join(require('os').tmpdir(), 'hse-r05-wpd-logs');
fs.mkdirSync(LOG_DIR, { recursive: true });
const ASSET_DIR = path.join(LOG_DIR, 'wpd-assets');
fs.mkdirSync(ASSET_DIR, { recursive: true });

const serverRequire = createRequire(path.join(ROOT, 'server', 'package.json'));
const express = serverRequire('express');
const { Pool } = serverRequire('pg');
const jwt = serverRequire('jsonwebtoken');
const bcrypt = serverRequire('bcryptjs');

const TEST_PASSWORD = 'TEST_ONLY_Aa1!8fac34aa8b22a0ea';
const TEST_SECRET = process.env.JWT_SECRET;
const BACKEND_PORT = PORT_BASE;
const PROXY_PORT = PORT_BASE + 1;
const BACKEND_BASE = `http://127.0.0.1:${BACKEND_PORT}`;
const PROXY_BASE = `http://127.0.0.1:${PROXY_PORT}`;

// 1x1 有效 PNG（magic header 89 50 4e 47 0d 0a 1a 0a + 有效 chunk CRC）
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_FILE_1 = path.join(ASSET_DIR, 'wpd-photo-1.png');
const PNG_FILE_2 = path.join(ASSET_DIR, 'wpd-photo-2.png');
fs.writeFileSync(PNG_FILE_1, PNG_BYTES);
fs.writeFileSync(PNG_FILE_2, PNG_BYTES);

const LABELS = {
  REAL_PG: 'REAL_HTTP_TO_ISOLATED_PG',
  RBAC_403: 'REAL_RBAC_WRITE_BLOCKED_403',
  RBAC_FORBID: 'REAL_RBAC_ROLE_FORBIDDEN',
  WPB_PATROL: 'REAL_PG_WITH_WP_B_FLAG_HARNESS',
  PC_HARNESS: 'REAL_PG_WITH_PC_FLAG_HARNESS',
  FLAG_OFF_403_MOCK: 'MOCK_FLAG_OFF_403_CONTRACT',
  MOCK_404: 'MOCK_NOT_DEPLOYED_404_CONTRACT',
  STATIC: 'STATIC_AND_TYPE_CHECK',
  COMPILED_VUE: 'COMPILED_VUE_SCRIPT_REAL_HTTP',
  TIMEOUT: 'UPSTREAM_NETWORK_TIMEOUT_NO_FALLBACK',
  VM_H5: 'H5_APP_VM_WITH_REAL_HTTP',
  BOUNDARY: 'BOUNDARY_ISOLATION_CHECK',
};

const results = [];
async function test(name, label, fn) {
  if (process.env.TEST_FILTER && !new RegExp(process.env.TEST_FILTER).test(name)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push({ status: 'PASS', name, label, ms: Date.now() - t0 });
    console.log(`  PASS  [${label}] ${name} (${Date.now() - t0}ms)`);
  } catch (e) {
    results.push({ status: 'FAIL', name, label, ms: Date.now() - t0, error: (e && e.stack) || String(e) });
    console.log(`  FAIL  [${label}] ${name}\n        ${(e && e.stack ? e.stack : String(e)).split('\n').join('\n        ')}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function norm(p) {
  const r = path.resolve(p);
  return r.charAt(0).toUpperCase() + r.slice(1);
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

// ---------------- 小程序 TS 模块运行时加载器 ----------------
const ts = require(path.join(ROOT, 'server', 'node_modules', 'typescript'));
const transpiledCache = new Map();
function getTranspiled(absPath) {
  const key = norm(absPath);
  if (transpiledCache.has(key)) return transpiledCache.get(key);
  const src = fs.readFileSync(absPath, 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
    fileName: absPath,
  }).outputText;
  transpiledCache.set(key, out);
  return out;
}

function resolveMpCandidate(base) {
  for (const c of [base, base + '.ts', base + '.js', path.join(base, 'index.ts'), path.join(base, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return norm(c);
  }
  throw new Error('MP 模块解析失败: ' + base);
}

function setByPath(target, key, value) {
  const parts = String(key).replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] === undefined || cur[p] === null || typeof cur[p] !== 'object') {
      cur[p] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    }
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

/**
 * wx.request / wx.uploadFile 桥接到真实 127.0.0.1:5941 HTTP 服务
 */
function nodeHttpBridge(opts, kind, tracker) {
  const rawUrl = String(opts.url || '');
  const u = new URL(rawUrl);
  let targetPath = u.pathname + u.search;
  const method = String(opts.method || 'POST').toUpperCase();
  let bodyBuf = null;
  const headers = {};

  Object.keys(opts.header || opts.headers || {}).forEach((k) => {
    headers[k] = String((opts.header || opts.headers)[k]);
  });

  if (kind === 'upload') {
    const boundary = '----WpdR05Boundary' + crypto.randomBytes(8).toString('hex');
    const filePath = String(opts.filePath || '');
    const fileBytes = fs.existsSync(filePath) ? fs.readFileSync(filePath) : PNG_BYTES;
    const baseName = path.basename(filePath || 'photo.png').replace(/\.[^.]+$/, '') + '.png';
    const parts = [];
    const fd = opts.formData || {};
    Object.keys(fd).forEach((k) => {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(fd[k])}\r\n`, 'utf8'));
    });
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${opts.name || 'file'}"; filename="${baseName}"\r\nContent-Type: image/png\r\n\r\n`, 'utf8'));
    parts.push(fileBytes);
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
    bodyBuf = Buffer.concat(parts);
    for (const hk of Object.keys(headers)) {
      if (hk.toLowerCase() === 'content-type') delete headers[hk];
    }
    headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
    headers['Content-Length'] = bodyBuf.length;
  } else if (method === 'GET') {
    const data = opts.data && typeof opts.data === 'object' ? opts.data : null;
    if (data && Object.keys(data).length) {
      const u2 = new URL(targetPath, 'http://127.0.0.1');
      Object.keys(data).forEach((k) => {
        if (data[k] !== undefined && data[k] !== null) u2.searchParams.set(k, String(data[k]));
      });
      targetPath = u2.pathname + u2.search;
    }
  } else if (opts.data !== undefined && opts.data !== null) {
    bodyBuf = Buffer.isBuffer(opts.data) ? opts.data : Buffer.from(typeof opts.data === 'string' ? opts.data : JSON.stringify(opts.data), 'utf8');
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    headers['Content-Length'] = bodyBuf.length;
  }

  tracker.push({ kind, method, rawUrl, path: u.pathname, query: u.search, headers: { ...headers }, body: bodyBuf && kind !== 'upload' ? (() => { try { return JSON.parse(bodyBuf.toString('utf8')); } catch (_) { return bodyBuf.toString('utf8'); } })() : (kind === 'upload' ? `<multipart ${bodyBuf ? bodyBuf.length : 0}B>` : null) });

  const timeoutMs = Number(opts.timeout) > 0 ? Number(opts.timeout) : 20000;
  const req = http.request({
    host: '127.0.0.1',
    port: BACKEND_PORT,
    path: targetPath,
    method: kind === 'upload' ? 'POST' : method,
    headers,
    timeout: timeoutMs,
  }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (kind === 'upload') {
        opts.success && opts.success({ statusCode: res.statusCode, data: text, header: res.headers });
      } else {
        let parsed = text;
        try { parsed = text ? JSON.parse(text) : {}; } catch (_) { /* keep string */ }
        opts.success && opts.success({ statusCode: res.statusCode, data: parsed, header: res.headers });
      }
      opts.complete && opts.complete();
    });
  });
  req.on('timeout', () => {
    req.destroy(new Error('request:fail timeout'));
  });
  req.on('error', (err) => {
    opts.fail && opts.fail({ errMsg: String((err && err.message) || 'request:fail') });
    opts.complete && opts.complete();
  });
  if (bodyBuf) req.write(bodyBuf);
  req.end();
}

function createMpRuntime(opts = {}) {
  const storage = new Map();
  if (opts.session) storage.set('hse_mp_session', opts.session);

  const rt = {
    storage,
    traffic: [],       // 所有 wx.request / wx.uploadFile 请求记录
    toasts: [],
    navigations: [],
    modalCalls: [],
    modules: new Map(),
    pageDefs: new Map(),
  };

  rt.wx = {
    getStorageSync(key) { return storage.has(key) ? storage.get(key) : ''; },
    setStorageSync(key, value) { storage.set(key, value); },
    removeStorageSync(key) { storage.delete(key); },
    showToast(o) { rt.toasts.push(o || {}); },
    showModal(o) { rt.modalCalls.push(o || {}); if (o && typeof o.success === 'function') o.success({ confirm: false, cancel: true }); },
    showLoading() {},
    hideLoading() {},
    stopPullDownRefresh() {},
    setNavigationBarTitle() {},
    navigateTo(o) { rt.navigations.push({ type: 'navigateTo', url: o && o.url }); if (o && o.complete) o.complete(); },
    redirectTo(o) { rt.navigations.push({ type: 'redirectTo', url: o && o.url }); if (o && o.complete) o.complete(); },
    switchTab(o) { rt.navigations.push({ type: 'switchTab', url: o && o.url }); if (o && o.complete) o.complete(); },
    reLaunch(o) { rt.navigations.push({ type: 'reLaunch', url: o && o.url }); if (o && o.complete) o.complete(); },
    navigateBack(o) { rt.navigations.push({ type: 'navigateBack', url: o && o.url }); if (o && o.complete) o.complete(); },
    getCurrentPages() { return []; },
    makePhoneCall() {},
    request(o) { nodeHttpBridge(o, 'request', rt.traffic); },
    uploadFile(o) { nodeHttpBridge(o, 'upload', rt.traffic); },
  };

  const wxProxy = rt.wx;
  function load(absPath) {
    const key = norm(absPath);
    if (rt.modules.has(key)) return rt.modules.get(key).exports;
    const mod = { exports: {} };
    rt.modules.set(key, mod);
    const code = getTranspiled(key);
    const localRequire = (spec) => {
      if (spec.startsWith('.')) return load(resolveMpCandidate(path.resolve(path.dirname(key), spec)));
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', 'wx', 'Page', 'App', 'getApp', 'getCurrentPages', code);
    const pageCapture = (def) => { rt.pageDefs.set(key, def); return def; };
    fn(localRequire, mod, mod.exports, key, path.dirname(key), wxProxy, pageCapture, () => {}, () => ({}), () => []);
    return mod.exports;
  }

  rt.load = (relMp) => load(path.resolve(MP_DIR, relMp));
  rt.newPage = (relMp) => {
    const full = norm(path.resolve(MP_DIR, relMp));
    if (!rt.pageDefs.has(full)) load(full);
    const def = rt.pageDefs.get(full);
    const page = {};
    Object.keys(def).forEach((k) => { if (k !== 'data') page[k] = def[k]; });
    page.data = JSON.parse(JSON.stringify(def.data || {}));
    page.setData = function (patch, cb) {
      Object.entries(patch || {}).forEach(([k, v]) => setByPath(page.data, k, v));
      if (typeof cb === 'function') cb();
    };
    return page;
  };
  return rt;
}

function buildMpSession({ user, tokens, sessionId, employeeOverrides = {} }) {
  return {
    token: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    sessionId: sessionId || 'sess_' + crypto.randomUUID().slice(0, 8),
    expiresAt: Date.now() + 3600e3,
    mustChangePassword: false,
    user: { id: user.id, username: user.username, realName: user.real_name, role: user.role },
    employee: {
      employee_code: user.employee_code,
      name: user.real_name,
      department: user.department,
      role: user.mpRoleLabel || '经理',
      position: user.mpRoleLabel || '经理',
      grid_level: '',
      employeeId: user.employee_id,
      phone: '',
      ...(employeeOverrides || {}),
    },
  };
}

// ---------------- 启动隔离后端 5941 与代理桥 5942 ----------------
const serverPool = require(path.join(ROOT, 'server', 'config', 'db.js')).pool;
const { authMiddleware, requireRole, generateAccessToken, generateRefreshToken } = require(path.join(ROOT, 'server', 'middleware', 'auth.js'));
const { mobileAuthGuard } = require(path.join(ROOT, 'server', 'middleware', 'mobileAuth.js'));
const { apiPermissionGuard } = require(path.join(ROOT, 'server', 'middleware', 'routeRbac.js'));
const { createMobileV1ProfileRouter } = require(path.join(ROOT, 'server', 'routes', 'mobileV1Profile.js'));
const { createMobileV1ActivitiesRouter } = require(path.join(ROOT, 'server', 'routes', 'mobileV1Activities.js'));
const { createMobileAttachmentsRouter } = require(path.join(ROOT, 'server', 'routes', 'mobileV1Attachments.js'));
const { MockAttachmentStorage } = require(path.join(ROOT, 'server', 'services', 'attachmentStorage.js'));
const r04ReadRouter = require(path.join(ROOT, 'server', 'routes', 'mobileV1R04Read.js'));
const hseV1AdminRead = require(path.join(ROOT, 'server', 'routes', 'hseV1AdminRead.js'));
const authRoutes = require(path.join(ROOT, 'server', 'routes', 'auth.js'));
const { createH5AuthRouter } = require(path.join(ROOT, 'server', 'routes', 'h5Auth.js'));
const wechatAuthRouter = require(path.join(ROOT, 'server', 'routes', 'wechatAuth.js'));
const t1pg = require(path.join(ROOT, 'server', 'r04-modules', 't1-patrol', 'pgRepository.js'));
const { WECHAT_APPID } = require(path.join(ROOT, 'server', 'constants', 'r03Contracts.js'));
const { issueTokenPair } = require(path.join(ROOT, 'server', 'services', 'wechatBindingService.js'));

const state = {
  enforceRbacGuard: false,
  patrolHarnessOn: false,       // false 且 enforceRbacGuard=false 时也按 WP_B 巡逻开关关闭处理（403 WRITE_ENDPOINT_BLOCKED）
  dropOncePatrolKeys: new Set(),
  dropNextActivitiesBeforeWrite: 0,
  profileMode: 'ok',            // 'ok' | 'not_deployed' （403 由真实 apiPermissionGuard 产生）
  pcReviewEnabled: false,
  statsNotDeployed: false,
  patrolDetailMode: 'ok',       // 'ok' | 'not_deployed' | 'forbidden' | 'unavailable'
};

const backendRequests = [];
let appServer = null;
let proxyServer = null;
const openServers = [];
const openSockets = new Set();

function trackServer(s) {
  openServers.push(s);
  s.on('connection', (sock) => {
    openSockets.add(sock);
    sock.on('close', () => openSockets.delete(sock));
  });
  return s;
}

async function startServers(fixtures) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use((req, res, next) => {
    const origJson = res.json.bind(res);
    res.on('finish', () => {
      backendRequests.push({
        method: req.method,
        path: req.originalUrl.split('?')[0],
        originalUrl: req.originalUrl,
        status: res.statusCode,
        body: req.body,
        contentType: req.headers['content-type'] || '',
        auth: req.headers.authorization || '',
        userId: req.user && req.user.id,
        actorEmployeeId: req.actor && req.actor.employeeId,
      });
    });
    res.__lastJson = null;
    const wrap = (obj) => { res.__lastJson = obj; return origJson(obj); };
    res.json = wrap;
    next();
  });

  // Worker / 飞书回退探测哨兵：若任何代码试图把请求打到旧写通道，这里会显式记录并返回 410/200 供断言识别
  app.all('/api/mobile/patrol/submit', (req, res) => res.status(410).json({ success: false, message: 'LEGACY_PATROL_SUBMIT_CALLED' }));
  app.all('/api/mobile/training/submit', (req, res) => res.status(410).json({ success: false, message: 'LEGACY_TRAINING_SUBMIT_CALLED' }));
  app.get('/api/mobile/inbox', (req, res) => res.status(404).json({ success: false, message: 'legacy inbox not deployed' }));
  app.get('/hse-api/worker-echo', (req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ ok: true, marker: 'WORKER_ORIGIN_HIT', url: req.originalUrl, auth: req.headers.authorization || '' });
  });

  // 全局 /api JWT 鉴权（isPublicRoute 放行 /auth/login /h5/auth/login|refresh|logout 等）
  app.use('/api', authMiddleware);
  app.use('/api/h5/auth', createH5AuthRouter({ dbPool: serverPool }));
  app.use('/api/auth', authRoutes);
  app.use('/api/wechat-auth', wechatAuthRouter);

  // /api/mobile/v1：真实 mobileAuthGuard + 真实 apiPermissionGuard（按开关控制是否经 apiPermissionGuard）
  const v1 = express.Router();
  v1.use(mobileAuthGuard);
  v1.use((req, res, next) => {
    if (state.enforceRbacGuard) return apiPermissionGuard(req, res, next);
    return next();
  });
  v1.use('/', createMobileV1ProfileRouter({ db: serverPool }));
  v1.use('/attachments', createMobileAttachmentsRouter({
    db: serverPool,
    storage: new MockAttachmentStorage(),
    env: 'test',
  }));
  // 活动提交前网络中断注入（仅模拟请求未到达业务处理器就断网，标注 NETWORK_DROP_BEFORE_WRITE）
  v1.use('/activities', (req, res, next) => {
    if (state.dropNextActivitiesBeforeWrite > 0) {
      state.dropNextActivitiesBeforeWrite--;
      req.socket.destroy();
      return;
    }
    return next();
  });
  v1.use('/activities', createMobileV1ActivitiesRouter({ dbPool: serverPool }));

  // WP-B 未合入：巡查写 POST /patrol/records（WP_B_PATROL_HARNESS_REAL_PG / 关闭时同构 WRITE_ENDPOINT_BLOCKED）
  v1.post('/patrol/records', async (req, res) => {
    if (!state.patrolHarnessOn) {
      return res.status(403).json({
        ok: false, success: false, code: 403,
        errorCode: 'WRITE_ENDPOINT_BLOCKED',
        message: '该写接口业务规则未获批准，禁止访问',
      });
    }
    const body = req.body || {};
    const clientRequestId = String(body.clientRequestId || '').trim();
    const townshipCode = String(body.townshipCode || '').trim();
    const content = body.content === undefined || body.content === null ? '' : String(body.content);
    if (!clientRequestId || clientRequestId.length > 64 || !townshipCode || townshipCode.length > 64 || !content.trim()) {
      return res.status(400).json({ ok: false, success: false, code: 400, errorCode: 'VALIDATION_FAILED', message: 'clientRequestId/townshipCode/content 必填且长度合法' });
    }
    const inspectorEmployeeId = Number(req.actor.employeeId); // 永远取服务端身份链 employeeId
    try {
      const dup = await serverPool.query(
        'SELECT id, content, township_code, inspector_employee_id FROM public.r04_grid_inspection_records WHERE client_request_id=$1',
        [clientRequestId],
      );
      if (dup.rows.length) {
        const row = dup.rows[0];
        const same = String(row.content) === content
          && String(row.township_code) === townshipCode
          && Number(row.inspector_employee_id) === inspectorEmployeeId;
        if (!same) {
          return res.status(409).json({ ok: false, success: false, code: 409, errorCode: 'IDEMPOTENCY_CONFLICT', message: '相同 clientRequestId 对应不同内容' });
        }
        if (state.dropOncePatrolKeys.has(clientRequestId)) {
          state.dropOncePatrolKeys.delete(clientRequestId);
          req.socket.destroy();
          return;
        }
        return res.status(200).json({ ok: true, success: true, code: 0, deduplicated: true, data: { id: Number(row.id), deduplicated: true, idempotent: true } });
      }

      let created;
      try {
        created = await t1pg.createInspectionInTx(serverPool, {
          clientRequestId,
          townshipCode,
          inspectorEmployeeId,
          inspectedAt: body.inspectedAt ? new Date(body.inspectedAt).toISOString() : new Date().toISOString(),
          content,
        });
      } catch (e) {
        if (e && e.code === '23505') {
          const again = await serverPool.query('SELECT id, content, township_code, inspector_employee_id FROM public.r04_grid_inspection_records WHERE client_request_id=$1', [clientRequestId]);
          if (again.rows.length) {
            const row = again.rows[0];
            const same = String(row.content) === content && String(row.township_code) === townshipCode && Number(row.inspector_employee_id) === inspectorEmployeeId;
            return res.status(same ? 200 : 409).json(same
              ? { ok: true, success: true, code: 0, deduplicated: true, data: { id: Number(row.id), deduplicated: true, idempotent: true } }
              : { ok: false, success: false, code: 409, errorCode: 'IDEMPOTENCY_CONFLICT', message: '相同 clientRequestId 对应不同内容' });
          }
        }
        throw e;
      }

      // 附带 v1 暂存附件绑定到巡查记录（仅绑定本 actor 上传的 staging 附件）
      if (Array.isArray(body.attachmentIds) && body.attachmentIds.length) {
        const ids = body.attachmentIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
        if (ids.length) {
          await serverPool.query(
            `UPDATE public.biz_attachments
                SET biz_type='patrol', biz_id=$1, status='bound', bound_at=NOW(), updated_at=NOW()
              WHERE id = ANY($2::bigint[]) AND uploader_employee_id=$3 AND status='staging'`,
            [created.id, ids, inspectorEmployeeId],
          );
        }
      }

      if (state.dropOncePatrolKeys.has(clientRequestId)) {
        state.dropOncePatrolKeys.delete(clientRequestId);
        req.socket.destroy(); // 提交完成后掐断 TCP，客户端收到网络错误而非业务响应
        return;
      }
      return res.status(200).json({
        ok: true, success: true, code: 0,
        data: { id: Number(created.id), deduplicated: !!created.idempotent, idempotent: !!created.idempotent },
      });
    } catch (e) {
      return res.status(500).json({ ok: false, success: false, code: 500, errorCode: 'PATROL_HARNESS_ERROR', message: e.message });
    }
  });

  // WP-B 未合入：PUT /me/profile（WP_B_PROFILE_HARNESS_REAL_PG；403 场景直接由上方真实 apiPermissionGuard 拦截）
  v1.put('/me/profile', async (req, res) => {
    const body = req.body || {};
    const allowedKeys = ['phone'];
    const extraKeys = Object.keys(body).filter((k) => !allowedKeys.includes(k));
    if (extraKeys.length) {
      return res.status(400).json({ ok: false, success: false, code: 400, errorCode: 'PROFILE_FORBIDDEN_FIELD', message: '禁止修改非联系方式字段: ' + extraKeys.join(',') });
    }
    if (state.profileMode === 'not_deployed') {
      return res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'ROUTE_NOT_FOUND', message: '该接口暂未挂载' });
    }
    const phone = String(body.phone || '').trim();
    if (!/^1\d{10}$/.test(phone)) {
      return res.status(400).json({ ok: false, success: false, code: 400, errorCode: 'INVALID_PHONE', message: '手机号格式不合法' });
    }
    await serverPool.query('UPDATE users SET phone=$1, updated_at=NOW() WHERE id=$2', [phone, Number(req.user.id)]);
    return res.status(200).json({ code: 0, success: true, message: 'ok', data: { phone } });
  });

  v1.use('/', r04ReadRouter);
  app.use('/api/mobile/v1', v1);

  // PC /api/hse/v1：真实 requireRole('admin','hse_manager') + 真实 hseV1AdminRead；未合入 PC 端点使用显式标注 Harness
  const pcHarness = express.Router();
  pcHarness.use(requireRole('admin', 'hse_manager'));

  pcHarness.get('/stats/overview', async (req, res) => {
    if (state.statsNotDeployed) {
      return res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'NOT_FOUND', message: '统计接口未部署' });
    }
    const t = await serverPool.query(`SELECT review_status, count(*)::int c FROM public.training_activity_records GROUP BY review_status`);
    const p = await serverPool.query('SELECT count(*)::int c FROM public.r04_grid_inspection_records');
    const h = await serverPool.query('SELECT count(*)::int c FROM public.hazards');
    const m = { pending: 0, approved: 0, rejected: 0 };
    let total = 0;
    t.rows.forEach((r) => { total += Number(r.c); if (m[r.review_status] !== undefined) m[r.review_status] += Number(r.c); });
    return res.json({
      ok: true, code: 0, success: true,
      data: {
        trainingTotal: total,
        trainingPendingReview: m.pending,
        trainingApproved: m.approved,
        trainingRejected: m.rejected,
        patrolTotal: Number(p.rows[0].c),
        hazardTotal: Number(h.rows[0].c),
        legacyHazards: Number(h.rows[0].c),
        hazardSource: 'hazards_unified_master',
      },
      label: 'WP_B_STATS_HARNESS_REAL_PG',
    });
  });

  pcHarness.post('/training/activities/:id/review', async (req, res) => {
    if (!state.pcReviewEnabled) {
      return res.status(403).json({
        ok: false, success: false, code: 403,
        errorCode: 'WRITE_ENDPOINT_BLOCKED',
        message: '培训审核写操作尚未开放（业务规则 C-03 未批准）',
        label: 'MOCK_FLAG_OFF_403_CONTRACT',
      });
    }
    const id = Number(req.params.id);
    const body = req.body || {};
    const decision = body.decision;
    if (!Number.isInteger(id) || id <= 0 || !['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ ok: false, success: false, code: 400, errorCode: 'VALIDATION_FAILED', message: 'id / decision 不合法' });
    }
    const client = await serverPool.connect();
    try {
      await client.query('BEGIN');
      const sel = await client.query('SELECT review_status, version, reviewer_employee_id FROM public.training_activity_records WHERE id=$1 FOR UPDATE', [id]);
      if (!sel.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'NOT_FOUND', message: '记录不存在' });
      }
      const row = sel.rows[0];
      if (body.expectedVersion !== undefined && body.expectedVersion !== null && Number(body.expectedVersion) !== Number(row.version)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ ok: false, success: false, code: 409, errorCode: 'VERSION_CONFLICT', message: `版本已变化（期望 ${body.expectedVersion}，实际 ${row.version}）` });
      }
      if (row.review_status !== 'pending') {
        await client.query('ROLLBACK');
        return res.status(409).json({ ok: false, success: false, code: 409, errorCode: 'STATE_CONFLICT', message: `该记录已被审核（当前状态 ${row.review_status}）` });
      }
      const u = await client.query('SELECT employee_id FROM public.users WHERE id=$1', [Number(req.user.id)]);
      const reviewerEmployeeId = u.rows[0] && u.rows[0].employee_id ? Number(u.rows[0].employee_id) : null; // 服务端身份链，绝不取 body.employeeId
      const reviewerName = req.user.realName || req.user.username || '';
      const comment = String(body.comment || '').slice(0, 200);
      const up = await client.query(
        `UPDATE public.training_activity_records
            SET review_status=$2, reviewer_employee_id=$3, reviewer_name=$4,
                review_note=$5, reject_reason=$6, reviewed_at=NOW(), version=version+1, updated_at=NOW()
          WHERE id=$1
          RETURNING id, review_status, version`,
        [id, decision, reviewerEmployeeId, reviewerName, decision === 'approved' ? comment : '', decision === 'rejected' ? comment : ''],
      );
      await client.query('COMMIT');
      const r = up.rows[0];
      return res.status(200).json({
        ok: true, code: 0, success: true,
        data: { id: Number(r.id), reviewStatus: r.review_status, review_status: r.review_status, version: Number(r.version), reviewerEmployeeId },
      });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      return res.status(500).json({ ok: false, success: false, code: 500, errorCode: 'REVIEW_HARNESS_ERROR', message: e.message });
    } finally {
      client.release();
    }
  });

  pcHarness.get('/patrol/records/:id', async (req, res) => {
    if (state.patrolDetailMode === 'not_deployed') {
      return res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'NOT_FOUND', message: '巡查详情接口未部署' });
    }
    if (state.patrolDetailMode === 'forbidden') {
      return res.status(403).json({ ok: false, success: false, code: 403, errorCode: 'ROLE_NOT_PERMITTED', message: '无权限查看详情' });
    }
    if (state.patrolDetailMode === 'unavailable') {
      return res.status(503).json({ ok: false, success: false, code: 503, errorCode: 'STORAGE_NOT_PROVISIONED', message: '数据表未就绪' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, success: false, code: 400, errorCode: 'INVALID_ID', message: '非法 id' });
    }
    const r = await serverPool.query(
      'SELECT id, client_request_id, township_code, inspector_employee_id, inspected_at, content, created_at FROM public.r04_grid_inspection_records WHERE id=$1',
      [id],
    );
    if (!r.rows.length) {
      return res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'NOT_FOUND', message: '记录不存在' });
    }
    return res.json({ ok: true, code: 0, success: true, data: r.rows[0] });
  });

  app.use('/api/hse/v1', pcHarness);
  app.use('/api/hse/v1', hseV1AdminRead);

  // 404 JSON（Express 默认 HTML 不便客户端解析）
  app.use((req, res) => res.status(404).json({ ok: false, success: false, code: 404, errorCode: 'NOT_FOUND', message: '接口不存在: ' + req.path }));

  appServer = trackServer(http.createServer(app));
  await new Promise((resolve, reject) => {
    appServer.once('error', reject);
    appServer.listen(BACKEND_PORT, '127.0.0.1', resolve);
  });

  // 验证真实 DB 目标
  const dbName = await serverPool.query('SELECT current_database() AS db');
  assert.strictEqual(dbName.rows[0].db, DB_NAME, '后端池必须连接 ' + DB_NAME);

  // 代理桥 5942：把真实 HTTP 请求转成 Web Request 交给真实 ESM onRequest，再把 Web Response 写回 Node res
  const proxyMod = await import(pathToFileURL(path.join(H5_DIR, 'pages', 'functions', 'hse-api', '[[route]].js')).href);
  proxyServer = trackServer(http.createServer(async (req, res) => {
    try {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const method = String(req.method || 'GET').toUpperCase();
        const bodyBuf = chunks.length ? Buffer.concat(chunks) : undefined;
        const headers = {};
        Object.keys(req.headers).forEach((k) => {
          const v = req.headers[k];
          if (v !== undefined && k.toLowerCase() !== 'host' && k.toLowerCase() !== 'content-length') headers[k] = Array.isArray(v) ? v.join(',') : String(v);
        });
        const request = new Request(PROXY_BASE + req.url, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : bodyBuf,
        });
        const webRes = await proxyMod.onRequest({
          request,
          env: { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: BACKEND_BASE },
          params: {},
          waitUntil() {},
          next() {},
        });
        const ab = Buffer.from(await webRes.arrayBuffer());
        webRes.headers.forEach((v, k) => {
          if (k.toLowerCase() === 'content-length') return;
          try { res.setHeader(k, v); } catch (_) { /* ignore */ }
        });
        res.writeHead(webRes.status);
        res.end(ab);
      });
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, errorCode: 'PROXY_BRIDGE_ERROR', message: e.message }));
    }
  }));
  await new Promise((resolve, reject) => {
    proxyServer.once('error', reject);
    proxyServer.listen(PROXY_PORT, '127.0.0.1', resolve);
  });

  return proxyMod;
}

// ================= 测试夹具（仅当前 DB_NAME 隔离库，结束后清理） =================
const FIXTURES = [];
const FIXTURE_BY_KEY = {};

async function createFixtures() {
  const specs = [
    { key: 'town', username: 'wpd_r05_town', role: 'township_manager', dept: '测试甲镇', name: 'R05乡镇主管', code: 'WP_R05_TOWN1', mpRole: '经理', phone: '13800010001' },
    { key: 'gi', username: 'wpd_r05_gi', role: 'grid_inspector', dept: '测试甲镇', name: 'R05网格员', code: 'WP_R05_GI01', mpRole: '巡查员', phone: '13800010002' },
    { key: 'hsem', username: 'wpd_r05_hsem', role: 'hse_manager', dept: '安环管理部', name: 'R05安环经理', code: 'WP_R05_HSEM1', mpRole: '管理员', phone: '13800010003' },
    { key: 'viewer', username: 'wpd_r05_viewer', role: 'viewer', dept: '测试乙镇', name: 'R05只读员', code: 'WP_R05_VIEW1', mpRole: '巡查员', phone: '13800010004' },
  ];
  const passwordHash = bcrypt.hashSync(TEST_PASSWORD, 10);
  for (const s of specs) {
    const empRes = await serverPool.query(
      'INSERT INTO employee (employee_code, name, department, is_deleted) VALUES ($1,$2,$3,false) RETURNING id',
      [s.code, s.name, s.dept],
    );
    const empId = Number(empRes.rows[0].id);
    const uRes = await serverPool.query(
      'INSERT INTO users (username, password_hash, role, real_name, department, employee_id, is_active, phone) VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING id, username, role, real_name, department, employee_id, phone',
      [s.username, passwordHash, s.role, s.name, s.dept, empId, s.phone],
    );
    const u = uRes.rows[0];
    u.id = Number(u.id);
    u.employee_id = Number(u.employee_id);
    const openid = 'oWpdR05_' + s.key + '_' + crypto.randomBytes(4).toString('hex');
    await serverPool.query(
      `INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'active','admin_manual', NOW() - INTERVAL '2 hours', NOW(), NOW())`,
      [WECHAT_APPID, openid, u.id, empId],
    );
    const fx = { ...s, user: u, empId, userId: u.id };
    fx.mpRoleLabel = s.mpRole;
    fx.tokens = issueTokenPair(u);
    FIXTURES.push(fx);
    FIXTURE_BY_KEY[s.key] = fx;
  }
}

let testStartTime = new Date();

async function cleanupFixtures() {
  const userIds = FIXTURES.map((f) => f.userId);
  const empIds = FIXTURES.map((f) => f.empId);
  const usernames = FIXTURES.map((f) => f.username);
  if (!userIds.length) return;
  const safe = async (label, sql, params) => {
    try { await serverPool.query(sql, params); } catch (e) { console.warn(`[cleanup warn] ${label}: ${e.message}`); }
  };
  await safe('sys_operation_log', 'DELETE FROM sys_operation_log WHERE user_id = ANY($1::int[])', [userIds]);
  await safe('login_attempts', 'DELETE FROM login_attempts WHERE username = ANY($1::text[])', [usernames]);
  await safe('token_blacklist', 'DELETE FROM token_blacklist WHERE user_id = ANY($1::int[])', [userIds]);
  await safe('biz_attachments', 'DELETE FROM biz_attachments WHERE uploader_user_id = ANY($1::int[]) OR uploader_employee_id = ANY($2::bigint[])', [userIds, empIds]);
  await safe('training_activity_records', 'DELETE FROM training_activity_records WHERE submitter_user_id = ANY($1::int[]) OR client_request_id LIKE $2', [userIds, 'wpd-r05-%']);
  await safe('patrol records', 'DELETE FROM r04_grid_inspection_records WHERE inspector_employee_id = ANY($1::bigint[]) OR client_request_id LIKE $2', [empIds, 'wpd-r05-%']);
  await safe('pg_sync_outbox', 'DELETE FROM pg_sync_outbox WHERE created_at >= $1', [testStartTime]);
  await safe('bindings', 'DELETE FROM wechat_user_bindings WHERE user_id = ANY($1::int[])', [userIds]);
  await safe('users', 'DELETE FROM users WHERE id = ANY($1::int[])', [userIds]);
  await safe('employee', 'DELETE FROM employee WHERE id = ANY($1::bigint[])', [empIds]);
}

function bReqs(method, pathPrefix) {
  return backendRequests.filter((r) => r.method === method && r.path.startsWith(pathPrefix));
}

function countPatrolPosts() {
  return bReqs('POST', '/api/mobile/v1/patrol/records').length;
}

function countLegacyWrites() {
  return backendRequests.filter((r) => r.method === 'POST' && (r.path === '/api/mobile/patrol/submit' || r.path === '/api/mobile/training/submit' || r.path === '/api/mobile/upload')).length;
}

async function runTests(proxyMod) {
  // ==================== 边界与数据库隔离 ====================
  await test(`BOUNDARY-01 后端连接池与隔离库校验（${DB_NAME}、非 5876）`, LABELS.BOUNDARY, async () => {
    assert.strictEqual(serverPool.options.database, DB_NAME);
    assert.strictEqual(String(serverPool.options.port), '5432');
    assert.strictEqual(BACKEND_PORT === PORT_BASE && BACKEND_PORT !== 5876, true);
    assert.strictEqual(PROXY_PORT === PORT_BASE + 1 && PROXY_PORT !== 5876, true);
    const r = await serverPool.query('SELECT current_database() db, current_user usr');
    assert.strictEqual(r.rows[0].db, DB_NAME);
    assert.notStrictEqual(String(process.env.PORT || ''), '5876', '绝不绑定 5876 生产端口');
  });

  // ==================== 小程序测试 ====================
  await test('MP-01 T0A 真实 401 → /api/wechat-auth/refresh 单飞刷新 → 重试 200（3 并发仅 1 次刷新）', LABELS.REAL_PG, async () => {
    const fx = FIXTURE_BY_KEY.town;
    const expired = jwt.sign(
      { id: fx.userId, username: fx.username, role: fx.role, realName: fx.user.real_name, type: 'access', jti: crypto.randomUUID() },
      TEST_SECRET,
      { expiresIn: -30 },
    );
    const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: { accessToken: expired, refreshToken: fx.tokens.refreshToken }, sessionId: 'sess-exp-1' }) });
    const beforeRefreshCount = rt.traffic.filter((t) => t.path === '/api/wechat-auth/refresh').length;
    const beforeApiMe = rt.traffic.filter((t) => t.path === '/api/mobile/v1/me').length;
    const { mobileApiGet: get1 } = rt.load('api/client.ts');
    const [r1, r2, r3] = await Promise.all([
      get1('/api/mobile/v1/me'),
      get1('/api/mobile/v1/me'),
      get1('/api/mobile/v1/me'),
    ]);
    for (const r of [r1, r2, r3]) {
      assert.strictEqual(r.ok, true, JSON.stringify(r.body));
      assert.strictEqual(r.status, 200);
    }
    const refreshCalls = rt.traffic.filter((t) => t.path === '/api/wechat-auth/refresh').length - beforeRefreshCount;
    assert.strictEqual(refreshCalls, 1, '并发 401 必须单飞刷新');
    const meCalls = rt.traffic.filter((t) => t.path === '/api/mobile/v1/me').length - beforeApiMe;
    assert.ok(meCalls >= 4, '首次 3 次 401 + 刷新后重试 200 应有真实请求记录，实际 ' + meCalls);
    const latest = rt.wx.getStorageSync('hse_mp_session');
    assert.ok(latest.token && latest.token !== expired, '刷新后本地 token 应轮换');
    // 旧 refresh token 已被服务端加入黑名单（wechatAuth/refresh 真实逻辑）
    const oldPayload = jwt.decode(fx.tokens.refreshToken);
    const bl = await serverPool.query('SELECT 1 FROM token_blacklist WHERE token_jti=$1', [oldPayload.jti]);
    assert.strictEqual(bl.rows.length, 1, '旧 refresh jti 应已写入真实 token_blacklist');
  });

  await test('MP-02 巡查写 403 WRITE_ENDPOINT_BLOCKED（真实 apiPermissionGuard）保留草稿与幂等键、不刷新 Token、不登出、不走旧写', LABELS.RBAC_403, async () => {
    state.enforceRbacGuard = true;
    state.patrolHarnessOn = false;
    const fx = FIXTURE_BY_KEY.town;
    try {
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const page = rt.newPage('pages/check/check.ts');
      page.setData({
        photos: [{ path: PNG_FILE_1, token: 'legacy-feishu-token' }],
        grid: '测试甲镇',
        townshipCode: '测试甲镇',
        description: 'MP-02 真实403测试',
        problemIndex: 0,
      });
      const cridBefore = rt.traffic.length;
      await page.submitPatrol();
      assert.strictEqual(page.data.submitting, false);
      assert.ok(page.data.submitError.includes('尚未开放'), '错误提示应说明写操作尚未开放：' + page.data.submitError);

      const draftMod = rt.load('utils/checkDraft.ts');
      const d1 = draftMod.loadCheckDraft();
      assert.ok(d1 && d1.clientRequestId, '403 后草稿 clientRequestId 必须保留');
      assert.strictEqual(d1.photos.length, 1);
      const sessionAfter = rt.wx.getStorageSync('hse_mp_session');
      assert.ok(sessionAfter && sessionAfter.token === fx.tokens.accessToken, '403 不得清会话或换 token');
      assert.strictEqual(rt.traffic.filter((t) => t.path === '/api/wechat-auth/refresh').length, 0, '403 绝不触发刷新');
      assert.strictEqual(rt.navigations.filter((n) => /login/.test(String(n.url))).length, 0, '403 不得跳登录');
      assert.strictEqual(rt.traffic.filter((t) => t.path === '/api/mobile/patrol/submit').length, 0, '禁止回退旧巡查写接口');

      const uploadCountAfterFirst = rt.traffic.filter((t) => t.kind === 'upload').length;
      assert.strictEqual(uploadCountAfterFirst, 1, '第一次应先上传 1 张 v1 暂存附件');

      // 再次点击提交：幂等键不变，且已上传附件不重复上传
      await page.submitPatrol();
      const d2 = draftMod.loadCheckDraft();
      assert.strictEqual(d2.clientRequestId, d1.clientRequestId, '重试必须沿用同一 clientRequestId');
      assert.strictEqual(rt.traffic.filter((t) => t.kind === 'upload').length, uploadCountAfterFirst, '已上传照片不应重复上传');
      const cridPosts = bReqs('POST', '/api/mobile/v1/patrol/records').filter((r) => r.body && r.body.clientRequestId === d1.clientRequestId);
      assert.strictEqual(cridPosts.length, 2);
      assert.ok(cridPosts.every((r) => r.status === 403));
      const dbCnt = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [d1.clientRequestId]);
      assert.strictEqual(dbCnt.rows[0].c, 0, '403 时数据库不得产生巡查记录');
      assert.strictEqual(countLegacyWrites(), 0);
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('MP-03 巡查先提交落库后断网（服务端提交后掐断 TCP）→ 客户端保留草稿与键 → 重试幂等去重为 1 行', LABELS.WPB_PATROL, async () => {
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      const fx = FIXTURE_BY_KEY.town;
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const page = rt.newPage('pages/check/check.ts');
      const draftMod = rt.load('utils/checkDraft.ts');
      const crid = 'wpd-r05-mp-drop-' + Date.now();
      draftMod.saveCheckDraft({ clientRequestId: crid, townshipCode: '测试甲镇' });
      page.setData({
        photos: [{ path: PNG_FILE_1, token: 'legacy-token-x' }],
        grid: '测试甲镇',
        townshipCode: '测试甲镇',
        description: 'MP-03 落库后断网重试',
      });
      state.dropOncePatrolKeys.add(crid);

      await page.submitPatrol();
      assert.strictEqual(page.data.submitting, false);
      assert.ok(page.data.submitError.length > 0, '第一次断网应提示失败且保留草稿：' + page.data.submitError);
      assert.strictEqual(page.data.submitConflict, false);
      const dAfterFail = draftMod.loadCheckDraft();
      assert.strictEqual(dAfterFail.clientRequestId, crid, '断网后草稿幂等键必须不变');
      assert.ok(rt.navigations.every((n) => !String(n.url).includes('/pages/done/')), '未收到成功响应不得跳成功页');

      const dbMid = await serverPool.query('SELECT id, content FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(dbMid.rows[0].c || dbMid.rows.length, 1, '第一次服务端其实已落库 1 行');

      await page.submitPatrol();
      const navDone = rt.navigations.find((n) => n.type === 'navigateTo' && String(n.url).includes('/pages/done/'));
      assert.ok(navDone, '重试成功（2xx）后应跳转成功页。submitError=' + page.data.submitError + ' navigations=' + JSON.stringify(rt.navigations) + ' trafficPaths=' + JSON.stringify(rt.traffic.map((t) => t.method + ':' + t.path)) + ' lastBackend=' + JSON.stringify(backendRequests.slice(-6).map((r) => ({ m: r.method, p: r.path, s: r.status, b: r.body }))));
      assert.ok(decodeURIComponent(navDone.url).includes('去重'), '重试响应 deduplicated 应体现为去重成功');
      assert.strictEqual(rt.storage.get('hse_mp_check_draft'), undefined, '确认 2xx 后才清空草稿');
      const dbFinal = await serverPool.query('SELECT id FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(dbFinal.rows.length, 1, '幂等重试后真实 PG 仅 1 行');
      const patrolId = dbFinal.rows[0].id;
      const ob = await serverPool.query('SELECT count(*)::int c FROM pg_sync_outbox WHERE aggregate_type=$1 AND aggregate_id=$2', ['patrol', Number(patrolId)]);
      assert.strictEqual(ob.rows[0].c, 1, 'Outbox 同业务仅 1 条事件（幂等无重复）');
      const attRows = await serverPool.query("SELECT id, status, biz_type, biz_id FROM biz_attachments WHERE uploader_employee_id=$1 AND biz_type='patrol'", [fx.empId]);
      assert.ok(attRows.rows.some((r) => String(r.biz_id) === String(patrolId) && r.status === 'bound'), '巡查照片附件应绑定到真实巡查记录 ID');
    } finally {
      state.patrolHarnessOn = false;
      state.dropOncePatrolKeys.clear();
    }
  });

  await test('MP-04 巡查连点防重（并发双击 submitPatrol 在飞合并，服务端仅收 1 次 POST）', LABELS.WPB_PATROL, async () => {
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      const fx = FIXTURE_BY_KEY.town;
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const page = rt.newPage('pages/check/check.ts');
      page.setData({ townshipCode: '测试甲镇', grid: '测试甲镇', description: 'MP-04 防连点', photos: [] });
      const crid = rt.load('utils/idempotency.ts') && 'wpd-r05-tap-' + Date.now();
      rt.load('utils/checkDraft.ts').saveCheckDraft({ clientRequestId: crid, townshipCode: '测试甲镇' });
      await Promise.all([page.submitPatrol(), page.submitPatrol()]);
      const posts = bReqs('POST', '/api/mobile/v1/patrol/records').filter((r) => r.body && r.body.clientRequestId === crid);
      assert.strictEqual(posts.length, 1, '双击在飞期间只能发出 1 个巡查 POST');
      const db = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(db.rows[0].c, 1);
      assert.strictEqual(rt.storage.get('hse_mp_check_draft'), undefined);
    } finally {
      state.patrolHarnessOn = false;
    }
  });

  await test('MP-05 巡查同键不同内容 409 IDEMPOTENCY_CONFLICT：不覆盖原记录、不自动换键，仅用户显式 restart 后换键', LABELS.WPB_PATROL, async () => {
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      const fx = FIXTURE_BY_KEY.town;
      const crid = 'wpd-r05-conflict-' + Date.now();
      // 先通过正式接口创建内容 A
      const rtA = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const bizA = rtA.load('api/r05BusinessWrite.ts');
      const first = await bizA.submitPatrolV1({ clientRequestId: crid, inspectedAt: new Date().toISOString(), townshipCode: '测试甲镇', content: '内容A：原巡查记录' });
      assert.strictEqual(first.ok, true, JSON.stringify(first));

      // 页面携带相同 crid 提交不同内容 B
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      rt.load('utils/checkDraft.ts').saveCheckDraft({ clientRequestId: crid, townshipCode: '测试甲镇' });
      const page = rt.newPage('pages/check/check.ts');
      page.setData({ townshipCode: '测试甲镇', description: '内容B：冲突内容', photos: [] });
      await page.submitPatrol();
      assert.strictEqual(page.data.submitConflict, true, '409 幂等冲突应置 submitConflict=true 供展示重新发起入口');
      assert.strictEqual(rt.load('utils/checkDraft.ts').loadCheckDraft().clientRequestId, crid, '409 不得自动更换幂等键');
      const rowAfter409 = await serverPool.query('SELECT content FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(rowAfter409.rows.length, 1);
      assert.strictEqual(rowAfter409.rows[0].content, '内容A：原巡查记录', '冲突请求不得覆盖已有业务内容');

      // 用户显式点击「重新发起新记录」才轮换 clientRequestId
      page.restartPatrolDraft();
      const rotated = rt.load('utils/checkDraft.ts').loadCheckDraft().clientRequestId;
      assert.ok(rotated && rotated !== crid, '显式重开后应生成新幂等键');
      await page.submitPatrol();
      const allRows = await serverPool.query('SELECT id, content FROM r04_grid_inspection_records WHERE client_request_id IN ($1, $2) ORDER BY id', [crid, rotated]);
      assert.strictEqual(allRows.rows.length, 2, '重开新记录后应存在原记录 + 新记录共 2 行，不覆盖原数据');
    } finally {
      state.patrolHarnessOn = false;
    }
  });

  // FIX02 WP-A：培训提交 town 来自权威映射；仅在培训写入用例窗口注入临时映射表，避免影响巡查等其它用例
  const WPD_ACT_MAP_TABLE = 'test_wpd_mp06_org_mapping';
  async function withActivityTownMapping(fn) {
    await serverPool.query(`DROP TABLE IF EXISTS public.${WPD_ACT_MAP_TABLE}`);
    await serverPool.query(`CREATE TABLE public.${WPD_ACT_MAP_TABLE} (
      employee_id bigint NOT NULL, township_code varchar(64) NOT NULL,
      project_code varchar(64), grid_code varchar(64), org_unit_id bigint,
      valid_from date NOT NULL, valid_to date,
      employment_status varchar(32) DEFAULT 'active',
      review_status varchar(32) DEFAULT 'approved',
      record_status varchar(32) DEFAULT 'active'
    )`);
    await serverPool.query(`INSERT INTO public.${WPD_ACT_MAP_TABLE} (employee_id, township_code, valid_from) VALUES ($1, '测试甲镇', '2020-01-01')`, [FIXTURE_BY_KEY.town.empId]);
    const prevOrgMapTable = process.env.R04_ORG_MAPPING_TABLE;
    process.env.R04_ORG_MAPPING_TABLE = WPD_ACT_MAP_TABLE;
    try {
      return await fn();
    } finally {
      if (prevOrgMapTable === undefined) delete process.env.R04_ORG_MAPPING_TABLE;
      else process.env.R04_ORG_MAPPING_TABLE = prevOrgMapTable;
      await serverPool.query(`DROP TABLE IF EXISTS public.${WPD_ACT_MAP_TABLE}`);
    }
  }

  await test('MP-06 培训表单页真实提交 POST /api/mobile/v1/activities（201 + PG 行 + 附件绑定 sign/scene + Outbox）', LABELS.REAL_PG, async () => {
    state.enforceRbacGuard = false;
    const fx = FIXTURE_BY_KEY.town;
    const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
    const page = rt.newPage('pages/training/form/form.ts');
    page.onLoad({ month: '2026-11' });
    assert.strictEqual(page.data.forbidden, false, '经理+乡镇部门应允许进入培训表单');
    const item0 = page.data.items.find((it) => it.category === '管理员培训') || page.data.items[0];
    const item = {
      ...item0,
      state: '已上传',
      trainDate: '2026-11-05',
      signPhotos: [{ path: PNG_FILE_1, token: 'legacy-feishu-sign-tok' }],
      scenePhotos: [{ path: PNG_FILE_2, token: 'legacy-feishu-scene-tok' }],
    };
    page.setData({ items: [item], extra: { ...page.data.extra, people: '驾驶员', count: '15', place: '会议室', content: '安全驾驶' } });
    const bBefore = backendRequests.length;
    await withActivityTownMapping(async () => { await page.submit(); });
    assert.strictEqual(page.data.submitting, false);
    assert.strictEqual(page.data.submitError, '', '不应有提交错误：' + page.data.submitError);
    const nav = rt.navigations.find((n) => String(n.url).includes('/pages/done/'));
    assert.ok(nav && decodeURIComponent(nav.url).includes('培训已提交'), '成功应跳成功页：' + JSON.stringify(rt.navigations));

    const newBackendCalls = backendRequests.slice(bBefore);
    const actPost = newBackendCalls.find((r) => r.method === 'POST' && r.path === '/api/mobile/v1/activities');
    assert.ok(actPost && actPost.status === 201, '后端真实 activities 返回 201');
    const body = actPost.body || {};
    for (const forbidden of ['submitterUserId', 'submitterEmployeeId', 'submitter_user_id', 'submitter_employee_id', 'submitterDept', 'submitter_dept', 'town']) {
      assert.ok(!(forbidden in body), '请求体不得包含服务端身份/归属字段 ' + forbidden);
    }
    assert.ok(!('attachments' in body && JSON.stringify(body.attachments).includes('legacy-feishu')), 'v1 附件绝不传旧飞书 file_token，应传真实 v1 attachmentId');
    const dbRow = await serverPool.query('SELECT * FROM training_activity_records WHERE client_request_id=$1', [body.clientRequestId]);
    assert.strictEqual(dbRow.rows.length, 1);
    const r = dbRow.rows[0];
    assert.strictEqual(Number(r.submitter_employee_id), fx.empId, 'submitter_employee_id 必须来自服务端身份链');
    assert.strictEqual(Number(r.submitter_user_id), fx.userId);
    assert.strictEqual(r.town, '测试甲镇');
    assert.strictEqual(r.submitter_dept, '测试甲镇');
    assert.strictEqual(r.activity_kind, 'daily_training');
    assert.strictEqual(r.state_code, 'uploaded');
    assert.strictEqual(r.review_status, 'pending');
    const bound = await serverPool.query("SELECT id, slot, status, biz_id FROM biz_attachments WHERE biz_type='training_activity' AND biz_id=$1", [String(r.id)]);
    const boundIds = new Set(bound.rows.map((b) => String(b.id)));
    const sentAttIds = Object.values(body.attachments || {}).flat().map(String);
    assert.ok(sentAttIds.length >= 2 && sentAttIds.every((id) => boundIds.has(id)), '请求携带的 v1 附件 ID 必须全部真实绑定到该活动记录');
    assert.ok(bound.rows.some((b) => b.slot === 'sign') && bound.rows.some((b) => b.slot === 'scene'), '签到表/现场照片 slot 应分别绑定');
    assert.ok(bound.rows.every((b) => b.status === 'bound'), '附件状态必须为 bound');
    const ob = await serverPool.query("SELECT count(*)::int c FROM pg_sync_outbox WHERE aggregate_type='activity' AND aggregate_id=$1", [Number(r.id)]);
    assert.strictEqual(ob.rows[0].c, 1, '活动提交必须同事务写入 Outbox 事件');
    assert.strictEqual(rt.traffic.filter((t) => t.path === '/api/mobile/training/submit').length, 0, '绝不调用旧培训提交接口');
  });

  await test('MP-07 submitTrainingActivityV1 真实幂等重放（idempotentReplay=true、DB 仅 1 行）与同键不同指纹 409 CLIENT_REQUEST_ID_CONFLICT', LABELS.REAL_PG, async () => {
    state.enforceRbacGuard = false;
    const fx = FIXTURE_BY_KEY.town;
    const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
    const biz = rt.load('api/r05BusinessWrite.ts');
    const crid = 'wpd-r05-act-idem-' + Date.now();
    const up = await biz.uploadAttachmentIdsV1([PNG_FILE_1], 'scene');
    assert.strictEqual(up.ok, true);

    const input = {
      clientRequestId: crid,
      activityKind: 'monthly_training',
      month: '2026-11',
      stateCode: 'uploaded',
      trainDate: '2026-11-10',
      trainingCategory: '月度安全培训',
      remark: 'MP-07 月度培训幂等验证',
      attachments: { scene: up.attachmentIds },
    };
    await withActivityTownMapping(async () => {
      const r1 = await biz.submitTrainingActivityV1(input);
      assert.strictEqual(r1.ok, true, JSON.stringify(r1));
      assert.strictEqual(r1.idempotentReplay, false);
      const r2 = await biz.submitTrainingActivityV1(input);
      assert.strictEqual(r2.ok, true, JSON.stringify(r2));
      assert.strictEqual(r2.idempotentReplay, true, '相同幂等键与相同内容第二次提交应返回 idempotentReplay=true');
      assert.strictEqual(r2.id, r1.id);

      const r3 = await biz.submitTrainingActivityV1({ ...input, remark: 'MP-07 改成完全不同的备注内容' });
      assert.strictEqual(r3.ok, false);
      assert.strictEqual(r3.status, 409);
      assert.strictEqual(r3.errorCode, 'CLIENT_REQUEST_ID_CONFLICT');
      assert.strictEqual(r3.classified.isIdempotencyConflict, true);
    });

    const db = await serverPool.query('SELECT id FROM training_activity_records WHERE client_request_id=$1', [crid]);
    assert.strictEqual(db.rows.length, 1, '幂等重放与冲突请求后数据库仍只有 1 行');
  });

  await test('MP-08 培训页网络中断（未落库即断流）：表单不丢、幂等键不变、不伪造成功；重试成功仅 1 行且不重复上传照片', 'NETWORK_DROP_BEFORE_WRITE_WITH_REAL_PG', async () => {
    // 注：标签说明 —— 业务路由本身是真实 PG，仅在最外层注入一次 TCP 断流（NETWORK_DROP_BEFORE_WRITE）
    state.enforceRbacGuard = false;
    try {
      const fx = FIXTURE_BY_KEY.town;
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const page = rt.newPage('pages/training/form/form.ts');
      page.onLoad({ month: '2026-11' });
      const item = {
        ...page.data.items[0],
        state: '已上传',
        trainDate: '2026-11-12',
        signPhotos: [{ path: PNG_FILE_1, token: 'legacy-sign' }],
        scenePhotos: [{ path: PNG_FILE_2, token: 'legacy-scene' }],
      };
      page.setData({ items: [item] });

      state.dropNextActivitiesBeforeWrite = 1;
      await page.submit();
      assert.strictEqual(page.data.submitting, false);
      assert.ok(page.data.submitError.length > 0, '网络断流必须显示错误、绝不伪造成功');
      assert.strictEqual(page.data.items.length, 1, '失败后表单 items 必须保留');
      assert.strictEqual(page.data.items[0].state, '已上传');
      assert.strictEqual(page.data.items[0].trainDate, '2026-11-12');
      assert.strictEqual(rt.navigations.filter((n) => String(n.url).includes('/pages/done/')).length, 0);
      const storageKeys = Array.from(rt.storage.keys()).filter((k) => String(k).startsWith('hse_mp_training_crid_'));
      assert.strictEqual(storageKeys.length, 1, '表单幂等键应持久化在 storage 中');
      const baseCrid = rt.storage.get(storageKeys[0]);
      assert.ok(baseCrid);
      const midDb = await serverPool.query('SELECT count(*)::int c FROM training_activity_records WHERE client_request_id=$1', [String(baseCrid).slice(0, 60) + '-0']);
      assert.strictEqual(midDb.rows[0].c, 0, '未到达业务处理器的断流不得产生记录');

      const uploadsBeforeRetry = rt.traffic.filter((t) => t.kind === 'upload').length;
      await withActivityTownMapping(async () => { await page.submit(); });
      assert.strictEqual(page.data.submitError, '', '重试应成功：' + page.data.submitError);
      assert.strictEqual(rt.traffic.filter((t) => t.kind === 'upload').length, uploadsBeforeRetry, '重试沿用已上传 attachmentId 缓存，不重复上传');
      const finalDb = await serverPool.query('SELECT count(*)::int c FROM training_activity_records WHERE client_request_id=$1', [String(baseCrid).slice(0, 60) + '-0']);
      assert.strictEqual(finalDb.rows[0].c, 1, '重试成功后真实 PG 恰好 1 行');
      assert.ok(Array.from(rt.storage.keys()).every((k) => !String(k).startsWith('hse_mp_training_crid_')), '全部成功后清除持久化幂等键');
    } finally {
      state.dropNextActivitiesBeforeWrite = 0;
    }
  });

  await test('MP-09 培训真实 403 FORBIDDEN（grid_inspector 无 submit-town 权限）：非功能关闭提示、不刷新 Token、表单保留', LABELS.RBAC_FORBID, async () => {
    state.enforceRbacGuard = false; // 直达 mobileV1Activities 内部权限检查（真实 FORBIDDEN 403）
    try {
      const fx = FIXTURE_BY_KEY.gi;
      const rt = createMpRuntime({ session: buildMpSession({ user: { ...fx.user, mpRoleLabel: '巡查员' }, tokens: fx.tokens, employeeOverrides: { role: '巡查员', department: '测试甲镇' } }) });
      const page = rt.newPage('pages/training/form/form.ts');
      page.onLoad({ month: '2026-11' });
      // grid_inspector 在 MP 表单页 isSubmitter=false 会置 forbidden；直接调用 submitTrainingActivityV1 验证后端真实 403 与分类
      const biz = rt.load('api/r05BusinessWrite.ts');
      const res = await biz.submitTrainingActivityV1({
        clientRequestId: 'wpd-r05-gi-forbidden-' + Date.now(),
        activityKind: 'daily_training',
        month: '2026-11',
        stateCode: 'not_held',
        noReason: '本月未开展',
        remark: '权限测试',
      });
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.status, 403);
      assert.strictEqual(res.errorCode, 'FORBIDDEN');
      assert.strictEqual(res.classified.kind, 'forbidden', '业务权限 403 不应误判为功能未开放 feature_disabled');
      assert.strictEqual(res.classified.isFeatureDisabled, false);
      assert.ok(!res.message.includes('尚未开放'));
      assert.ok(rt.wx.getStorageSync('hse_mp_session'), '403 不得清除登录态');
      assert.strictEqual(rt.traffic.filter((t) => t.path === '/api/wechat-auth/refresh').length, 0);

      // 同时验证开关 OFF 且经过真实 apiPermissionGuard 时，角色无权限也返回 403 ROLE_NOT_PERMITTED
      state.enforceRbacGuard = true;
      const res2 = await biz.submitTrainingActivityV1({
        clientRequestId: 'wpd-r05-gi-rbac-' + Date.now(),
        activityKind: 'daily_training',
        month: '2026-11',
        stateCode: 'not_held',
        noReason: '本月未开展',
      });
      assert.strictEqual(res2.ok, false);
      assert.strictEqual(res2.status, 403);
      assert.strictEqual(res2.classified.isFeatureDisabled, false, 'ROUTE_NOT_IN_PERMISSION_MATRIX 或 ROLE_NOT_PERMITTED 不应误判为写开关未开放');
      assert.strictEqual(rt.traffic.filter((t) => t.path === '/api/wechat-auth/refresh').length, 0);
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('MP-10 个人中心联系方式修改：无 token 真实 401 / 身份字段注入 400 零写入 / 404 未部署 / 真实 RBAC 放行本人 phone 200 且会话与脱敏同步', LABELS.WPB_PATROL, async () => {
    const fx = FIXTURE_BY_KEY.town;
    const origPhone = fx.user.phone;
    const readRow = async () => (await serverPool.query('SELECT phone, role FROM users WHERE id=$1', [fx.userId])).rows[0];
    const row0 = await readRow();

    // 1) 真实鉴权负向：不携带 token 的 PUT /me/profile 被真实 authMiddleware 拒绝 401，PG 零写入
    state.enforceRbacGuard = true;
    try {
      const unauth = await fetch(BACKEND_BASE + '/api/mobile/v1/me/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '13911112222' }),
      });
      assert.strictEqual(unauth.status, 401, '无 token 必须被真实鉴权拒绝 401，实得 ' + unauth.status);
      assert.deepStrictEqual(await readRow(), row0, '401 拒绝不得修改任何用户字段');

      // 2) 真实 apiPermissionGuard（enforceRbacGuard=true）放行已批准自服务端点后，身份字段注入必须 400 且 PG 零写入
      //    授权链核验：/me/profile PUT featureFlag=null、roles=SELF_SERVICE_ROLES，200 非越权；身份字段黑名单拒绝提权。
      for (const payload of [
        { phone: '13911112222', role: 'admin' },
        { phone: '13911112222', employeeId: Number(fx.userId) + 999 },
      ]) {
        const inj = await fetch(BACKEND_BASE + '/api/mobile/v1/me/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + fx.tokens.accessToken },
          body: JSON.stringify(payload),
        });
        assert.strictEqual(inj.status, 400, '身份字段注入必须 400: ' + inj.status);
        const injBody = await inj.json();
        assert.strictEqual(injBody.errorCode, 'PROFILE_FORBIDDEN_FIELD');
        assert.deepStrictEqual(await readRow(), row0, '400 拒绝后 phone/role 均不得变化');
      }

      // 3) 404 接口未部署（harness profileMode 开关场景，不经 RBAC 变化断言）
      state.enforceRbacGuard = false;
      state.profileMode = 'not_deployed';
      try {
        const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
        const page = rt.newPage('pages/me/me.ts');
        page.openProfileEdit();
        page.onContactPhoneInput({ detail: { value: '13911113333' } });
        await page.saveContactProfile();
        assert.strictEqual(page.data.profileLastStatus, 404);
        assert.ok(page.data.profileMessage.includes('404') && page.data.profileMessage.includes('暂未上线'));
        assert.ok(rt.wx.getStorageSync('hse_mp_session'));
        assert.deepStrictEqual(await readRow(), row0);
      } finally {
        state.profileMode = 'ok';
      }

      // 4) 合法本人联系方式修改：保持真实 apiPermissionGuard 开启（enforceRbacGuard=true）→ 200 真实更新本人 users.phone 且 role 不变
      state.enforceRbacGuard = true;
      const rt3 = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const page3 = rt3.newPage('pages/me/me.ts');
      const bBefore = backendRequests.length;
      page3.openProfileEdit();
      page3.onContactPhoneInput({ detail: { value: '13922223333' } });
      await page3.saveContactProfile();
      assert.strictEqual(page3.data.profileLastStatus, 200, page3.data.profileMessage);
      const putReq = backendRequests.slice(bBefore).find((r) => r.method === 'PUT' && r.path === '/api/mobile/v1/me/profile');
      assert.ok(putReq, '后端收到真实 PUT /api/mobile/v1/me/profile');
      assert.deepStrictEqual(Object.keys(putReq.body), ['phone'], 'PUT body 只准包含联系方式 phone，不得携带 employeeId/role/department');
      const dbRow3 = await readRow();
      assert.strictEqual(dbRow3.phone, '13922223333');
      assert.strictEqual(dbRow3.role, row0.role, 'role 不得因资料修改而改变');
      const sess3 = rt3.wx.getStorageSync('hse_mp_session');
      assert.strictEqual(sess3.employee.phone, '13922223333', '确认 2xx 后本地会话联系方式同步更新');
      assert.strictEqual(page3.data.contactPhoneText, '139****3333', '页面脱敏显示真实手机号而非 employee_code');
    } finally {
      state.enforceRbacGuard = false;
      state.profileMode = 'ok';
      await serverPool.query('UPDATE users SET phone=$1 WHERE id=$2', [row0.phone, fx.userId]);
    }
  });

  await test('MP-11 小程序静态红线与 WXML 事件绑定一致性（无 wx.request 于页面、无旧写 URL、无失效 bind*）', LABELS.STATIC, async () => {
    const readNoComments = (rel) => fs.readFileSync(path.join(MP_DIR, rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/wx\s*\.\s*request/.test(readNoComments('pages/me/me.ts')));
    assert.ok(!/wx\s*\.\s*request/.test(readNoComments('pages/check/check.ts')));
    for (const f of ['pages/check/check.ts', 'pages/confirm/confirm.ts', 'pages/training/form/form.ts', 'api/r05BusinessWrite.ts']) {
      const s = readNoComments(f);
      assert.ok(!s.includes('/api/mobile/patrol/submit'), f + ' 不得含旧巡查提交路径');
      assert.ok(!s.includes('/api/mobile/training/submit'), f + ' 不得含旧培训提交路径');
    }
    assert.ok(/url:\s*['"]\/pages\/vio\/vio\?mode=pick['"]/.test(readNoComments('pages/check/check.ts')), 'check 页三违入口保持不变');

    for (const [tsRel, wxmlRel] of [
      ['pages/check/check.ts', 'pages/check/check.wxml'],
      ['pages/confirm/confirm.ts', 'pages/confirm/confirm.wxml'],
      ['pages/training/form/form.ts', 'pages/training/form/form.wxml'],
      ['pages/me/me.ts', 'pages/me/me.wxml'],
    ]) {
      const rt = createMpRuntime({});
      const page = rt.newPage(tsRel);
      const wxml = fs.readFileSync(path.join(MP_DIR, wxmlRel), 'utf8');
      const re = /(?:bind|catch|bind:)(?:[a-zA-Z]+)(?::)?\s*=\s*"([a-zA-Z_$][\w$]*)"/g;
      let m;
      while ((m = re.exec(wxml))) {
        assert.strictEqual(typeof page[m[1]], 'function', `${wxmlRel} 绑定的 ${m[1]} 在 ${tsRel} Page({...}) 中必须是函数`);
      }
    }
    // request.ts / client.ts 相对 HEAD 完全未改
    assert.strictEqual(git(['diff', 'HEAD', '--', 'miniprogram/miniprogram/utils/request.ts', 'miniprogram/miniprogram/api/client.ts']).stdout, '');
  });

  await test('MP-12 pages/confirm/confirm.ts 三违确认页真实 v1 写：later=true 保存待整改成功跳转 & 403 保留草稿不跳页', LABELS.WPB_PATROL, async () => {
    const fx = FIXTURE_BY_KEY.town;
    // 1) 成功路径（later=true）：真实落 PG + 跳转 done?...&later=1 + 本地草稿清除
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      const rt = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const draftMod = rt.load('utils/checkDraft.ts');
      const crid = 'wpd-r05-confirm-ok-' + Date.now();
      const person = { name: '张测试', team: '运输班', sex: '男', age: '32', job: '司机' };
      draftMod.saveCheckDraft({
        violation: '未系安全带',
        person,
        photos: [{ path: PNG_FILE_1, token: 'legacy-tok-c' }],
        grid: '测试甲镇',
        townshipCode: '测试甲镇',
        clientRequestId: crid,
      });
      const page = rt.newPage('pages/confirm/confirm.ts');
      if (typeof page.onLoad === 'function') page.onLoad();
      if (typeof page.onShow === 'function') page.onShow();
      await page.submit(true);
      const redirect = rt.navigations.find((n) => n.type === 'redirectTo' && String(n.url).includes('/pages/done/'));
      assert.ok(redirect && decodeURIComponent(redirect.url).includes('later=1'), 'later=true 成功后应跳成功页并带 later=1：' + JSON.stringify(rt.navigations));
      assert.strictEqual(rt.storage.get('hse_mp_check_draft'), undefined);
      const db = await serverPool.query('SELECT inspector_employee_id, content, township_code FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(db.rows.length, 1);
      assert.strictEqual(Number(db.rows[0].inspector_employee_id), fx.empId);
      assert.ok(String(db.rows[0].content).includes('三违：未系安全带'), 'v1 content 包含三违事实描述');

      // 2) 失败路径（写开关 OFF）：草稿保留、不跳成功页、不伪造记录编号
      state.patrolHarnessOn = false;
      const rt2 = createMpRuntime({ session: buildMpSession({ user: fx.user, tokens: fx.tokens }) });
      const crid2 = 'wpd-r05-confirm-fail-' + Date.now();
      rt2.load('utils/checkDraft.ts').saveCheckDraft({ violation: '逆行', person, grid: '测试甲镇', townshipCode: '测试甲镇', clientRequestId: crid2 });
      const page2 = rt2.newPage('pages/confirm/confirm.ts');
      if (typeof page2.onLoad === 'function') page2.onLoad();
      if (typeof page2.onShow === 'function') page2.onShow();
      await page2.submit(false);
      assert.ok(page2.data.submitError.length > 0, '写未开放时应提示失败并保留草稿');
      assert.strictEqual(rt2.load('utils/checkDraft.ts').loadCheckDraft().clientRequestId, crid2);
      assert.strictEqual(rt2.navigations.filter((n) => String(n.url).includes('/pages/done/')).length, 0);
      assert.strictEqual(rt2.navigations.filter((n) => String(n.url).includes('/pages/rectify/')).length, 0, '未确认 2xx 不得跳整改页');
      assert.strictEqual(rt2.traffic.filter((t) => t.path === '/api/mobile/patrol/submit').length, 0);
    } finally {
      state.patrolHarnessOn = false;
    }
  });

  // ==================== H5 Pages Function /hse-api 与 HseSession 测试 ====================
  const directEnv = { HSE_API_BASE_URL: BACKEND_BASE, HSE_PROXY_ENABLED: 'true' };
  const callPagesOnRequest = async ({ method = 'GET', pathAndQuery, headers = {}, body, env = directEnv }) => {
    const req = new Request('http://pages.local' + pathAndQuery, { method, headers, body });
    return proxyMod.onRequest({
      request: req,
      env,
      params: { route: pathAndQuery.replace(/^\/hse-api\/?/, '').split('?')[0].split('/').filter(Boolean) },
      waitUntil() {},
      next() {},
    });
  };

  await test('H5-P01 /hse-api 直连代理白名单/方法限制/缺 Bearer 本地拦截（404/405/401 不发往后端）与 GET 真实透传', LABELS.REAL_PG, async () => {
    const fx = FIXTURE_BY_KEY.hsem;
    state.enforceRbacGuard = false;

    const bBefore = backendRequests.length;
    const okRes = await callPagesOnRequest({
      pathAndQuery: '/hse-api/patrol/records?page=1&pageSize=5',
      headers: { Authorization: 'Bearer ' + fx.tokens.accessToken },
    });
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.headers.get('x-data-source'), 'hse-api');
    assert.strictEqual(okRes.headers.get('cache-control'), 'no-store');
    const body = await okRes.json();
    assert.strictEqual(body.ok, true, JSON.stringify(body));
    const newCalls = backendRequests.slice(bBefore);
    assert.strictEqual(newCalls.length, 1);
    assert.strictEqual(newCalls[0].path, '/api/mobile/v1/patrol/records');
    assert.strictEqual(newCalls[0].originalUrl, '/api/mobile/v1/patrol/records?page=1&pageSize=5');

    // 非白名单 404，绝不发往后端
    const nBefore = backendRequests.length;
    const r404 = await callPagesOnRequest({
      pathAndQuery: '/hse-api/hazards/123/delete',
      headers: { Authorization: 'Bearer ' + fx.tokens.accessToken },
    });
    assert.strictEqual(r404.status, 404);
    assert.strictEqual(backendRequests.length - nBefore, 0, '非白名单路径不得请求后端');

    // 白名单路径但方法不允许 405，绝不发往后端
    const r405 = await callPagesOnRequest({
      method: 'DELETE',
      pathAndQuery: '/hse-api/patrol/records',
      headers: { Authorization: 'Bearer ' + fx.tokens.accessToken },
    });
    assert.strictEqual(r405.status, 405);
    assert.strictEqual(backendRequests.length - nBefore, 0, '405 不得请求后端');

    // 业务路径缺 Bearer 本地 401
    const r401 = await callPagesOnRequest({ pathAndQuery: '/hse-api/me' });
    assert.strictEqual(r401.status, 401);
    assert.strictEqual(backendRequests.length - nBefore, 0, '本地 401 不得请求后端');
  });

  await test('H5-P02 经代理 POST 巡查写：开关关闭时返回真实后端 403 WRITE_ENDPOINT_BLOCKED（原样透传、不改写 200）', LABELS.RBAC_403, async () => {
    const fx = FIXTURE_BY_KEY.town;
    state.enforceRbacGuard = true;
    state.patrolHarnessOn = false;
    try {
      const r = await callPagesOnRequest({
        method: 'POST',
        pathAndQuery: '/hse-api/patrol/records',
        headers: { Authorization: 'Bearer ' + fx.tokens.accessToken, 'Content-Type': 'application/json', 'Idempotency-Key': 'wpd-r05-h5-px-403' },
        body: JSON.stringify({ clientRequestId: 'wpd-r05-h5-px-403', townshipCode: '测试甲镇', content: 'H5 代理 403 验证', inspectedAt: new Date().toISOString() }),
      });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.headers.get('x-data-source'), 'hse-api');
      const j = await r.json();
      assert.strictEqual(j.errorCode, 'WRITE_ENDPOINT_BLOCKED');
      assert.strictEqual(j.reason, 'WRITE_FEATURE_DISABLED', '功能开关未开启 fail-closed reason 原样透传');
      assert.strictEqual(j.featureFlag, 'HSE_WRITE_PATROL_ENABLED');
      assert.strictEqual(j.message, '该业务写接口功能开关未开启（HSE_WRITE_PATROL_ENABLED，fail-closed）', '真实 featureDisabledPayload 消息原样透传');
      const sent = bReqs('POST', '/api/mobile/v1/patrol/records').filter((x) => x.body && x.body.clientRequestId === 'wpd-r05-h5-px-403');
      assert.strictEqual(sent.length, 1, '后端只收到一次透传 POST');
      assert.strictEqual(sent[0].status, 403, '后端真实拒绝状态 403');
      const dbRows = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', ['wpd-r05-h5-px-403']);
      assert.strictEqual(dbRows.rows[0].c, 0, '403 拒绝后真实 PG 巡查表零写入');
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('H5-P03 multipart 附件经代理原样透传（boundary 不损坏）→ 真实 multer + 魔数校验 + 真实 biz_attachments PG 行', LABELS.REAL_PG, async () => {
    const fx = FIXTURE_BY_KEY.town;
    state.enforceRbacGuard = true; // attachments 走真实 apiPermissionGuard 权限矩阵（township_manager 有上传权限）
    try {
      const fd = new FormData();
      fd.append('slot', 'scene');
      fd.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'h5-proxy-photo.png');
      const r = await callPagesOnRequest({
        method: 'POST',
        pathAndQuery: '/hse-api/attachments',
        headers: { Authorization: 'Bearer ' + fx.tokens.accessToken },
        body: fd,
      });
      const j = await r.json();
      assert.strictEqual(r.status, 201, JSON.stringify(j));
      assert.strictEqual(j.success, true);
      const data = j.data || {};
      const aid = String(data.attachmentId || data.id || '');
      assert.ok(aid, '响应含真实 attachmentId');
      const db = await serverPool.query('SELECT id, uploader_employee_id, mime_type, slot, status FROM biz_attachments WHERE id=$1', [Number(aid)]);
      assert.strictEqual(db.rows.length, 1);
      assert.strictEqual(Number(db.rows[0].uploader_employee_id), fx.empId, '上传者由服务端 token 身份决定');
      assert.strictEqual(db.rows[0].mime_type, 'image/png');
      assert.strictEqual(db.rows[0].slot, 'scene');
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('H5-P04 /hse-api/auth/login|refresh|logout 直连后端真实 /api/h5/auth/*（clientChannel=h5 + bcrypt + refreshToken + 黑名单）', LABELS.REAL_PG, async () => {
    const loginR = await callPagesOnRequest({
      method: 'POST',
      pathAndQuery: '/hse-api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: FIXTURE_BY_KEY.town.username, password: TEST_PASSWORD }),
    });
    assert.strictEqual(loginR.status, 200);
    const lj = await loginR.json();
    assert.strictEqual(lj.code, 0);
    assert.strictEqual(lj.success, true);
    assert.ok(lj.data && lj.data.accessToken && lj.data.refreshToken, '登录响应含 accessToken 与 refreshToken');
    assert.strictEqual(lj.data.clientChannel, 'h5', 'H5 login 响应 clientChannel 必须为 h5');
    const at1 = lj.data.accessToken;
    const rt1 = lj.data.refreshToken;
    const at1Payload = jwt.decode(at1);
    assert.strictEqual(at1Payload.type, 'access');
    assert.strictEqual(at1Payload.clientChannel, 'h5');

    // login 所得 H5 token 直接调 /hse-api/me 应为 200（clientChannel=h5 不被微信绑定门禁拦截）
    const meR = await callPagesOnRequest({
      pathAndQuery: '/hse-api/me',
      headers: { Authorization: 'Bearer ' + at1 },
    });
    assert.strictEqual(meR.status, 200, 'H5 login token 调 /hse-api/me 必须 200（不被微信绑定门禁拦截）: ' + (await meR.text()));

    // 错误密码 → 真实 401
    const badR = await callPagesOnRequest({
      method: 'POST',
      pathAndQuery: '/hse-api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: FIXTURE_BY_KEY.town.username, password: 'TEST_ONLY_Aa1!d764062ece8ecbae' }),
    });
    assert.strictEqual(badR.status, 401, '错误密码返回真实后端 401');

    // refresh → H5 后端返回 { code:0, success:true, data:{ accessToken, refreshToken, clientChannel:'h5', ... } }
    const refR = await callPagesOnRequest({
      method: 'POST',
      pathAndQuery: '/hse-api/auth/refresh',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    assert.strictEqual(refR.status, 200);
    const rj = await refR.json();
    assert.strictEqual(rj.code, 0);
    assert.ok(rj.data && typeof rj.data.accessToken === 'string' && rj.data.accessToken.length > 0, 'H5 refresh 返回 data.accessToken 字符串');
    const refPayload = jwt.decode(rj.data.accessToken);
    assert.strictEqual(refPayload.type, 'access');
    assert.strictEqual(refPayload.clientChannel, 'h5');

    // logout 携带 Bearer + refreshToken → 后端将 access/refresh jti 拉黑，随后 /hse-api/me 带该 accessToken 返回 401
    const loR = await callPagesOnRequest({
      method: 'POST',
      pathAndQuery: '/hse-api/auth/logout',
      headers: { Authorization: 'Bearer ' + at1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    assert.strictEqual(loR.status, 200);
    const afterLo = await callPagesOnRequest({
      pathAndQuery: '/hse-api/me',
      headers: { Authorization: 'Bearer ' + at1 },
    });
    assert.strictEqual(afterLo.status, 401, '登出后原 accessToken 已被真实 token_blacklist 拦截返回 401');
    const bl = await serverPool.query('SELECT 1 FROM token_blacklist WHERE token_jti=$1', [at1Payload.jti]);
    assert.strictEqual(bl.rows.length, 1, 'logout 后 access jti 应已写入真实 token_blacklist');
  });

  await test('H5-P06 其余白名单只读映射（/me、/training/activities、/summary、/attachments/:id/url）全部真实透传后端 200', LABELS.REAL_PG, async () => {
    const fx = FIXTURE_BY_KEY.hsem;
    state.enforceRbacGuard = false;
    // 上传一个真实附件用于 /attachments/:id/url
    const fd = new FormData();
    fd.append('slot', 'scene');
    fd.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'url-check.png');
    const upRes = await callPagesOnRequest({
      method: 'POST',
      pathAndQuery: '/hse-api/attachments',
      headers: { Authorization: 'Bearer ' + fx.tokens.accessToken },
      body: fd,
    });
    assert.strictEqual(upRes.status, 201);
    const upJson = await upRes.json();
    const aid = String(upJson.data.attachmentId || upJson.data.id);

    for (const p of ['/me', '/training/activities?page=1&pageSize=5', '/summary', '/attachments/' + aid + '/url']) {
      const r = await callPagesOnRequest({ pathAndQuery: '/hse-api' + p, headers: { Authorization: 'Bearer ' + fx.tokens.accessToken } });
      const txt = await r.text();
      assert.strictEqual(r.status, 200, p + ' 应返回 200，实际 ' + r.status + ' ' + txt.slice(0, 200));
      assert.strictEqual(r.headers.get('x-data-source'), 'hse-api');
      const j = JSON.parse(txt);
      assert.ok(j && (j.success !== false), p + ' 响应体成功');
    }
  });

  await test('H5-P05 未显式开启直连（含仅配 HSE_API_BASE_URL）时保持原 proxyToWorker 行为（兼容 P06 WE-15）', 'PROXY_TO_WORKER_COMPAT_UNCHANGED', async () => {
    for (const env of [
      { WORKER_ORIGIN: BACKEND_BASE },
      { WORKER_ORIGIN: BACKEND_BASE, HSE_API_BASE_URL: BACKEND_BASE },
      { WORKER_ORIGIN: BACKEND_BASE, HSE_API_BASE_URL: BACKEND_BASE, HSE_PROXY_ENABLED: 'false' },
      { WORKER_ORIGIN: BACKEND_BASE, HSE_API_BASE_URL: BACKEND_BASE, HSE_PROXY_ENABLED: 'true', HSE_PROXY_VIA_WORKER: 'true' },
    ]) {
      const r = await proxyMod.onRequest({
        request: new Request('http://pages.local/hse-api/worker-echo?foo=bar', { headers: { Authorization: 'Bearer legacy-worker-tok' } }),
        env,
        waitUntil() {},
      });
      assert.strictEqual(r.status, 200);
      const j = await r.json();
      assert.strictEqual(j.marker, 'WORKER_ORIGIN_HIT', '应委托给 _workerProxy 指向 WORKER_ORIGIN 而非直连后端: ' + JSON.stringify(env));
      assert.strictEqual(j.url, '/hse-api/worker-echo?foo=bar');
      assert.strictEqual(j.auth, 'Bearer legacy-worker-tok');
      assert.strictEqual(r.headers.get('cache-control'), 'no-store', 'proxyToWorker 原有 no-store 保持不变');
    }
  });

  // Node localStorage 风格存储器（用于 HseSession 隔离测试）
  function makeMemStorage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(String(k), String(v)),
      removeItem: (k) => m.delete(k),
      dump: () => Object.fromEntries(m.entries()),
    };
  }

  const getHseSessionApi = () => {
    const p = path.join(H5_DIR, 'frontend', 'hse-session.js');
    let r = null;
    try { r = require(p); } catch (_) { /* ESM 模式由 globalThis 挂载 */ }
    if (r && typeof r.createHseSession === 'function') return r;
    if (globalThis.HseSession && typeof globalThis.HseSession.createHseSession === 'function') return globalThis.HseSession;
    throw new Error('无法加载 HseSession 模块');
  };

  await test('H5-S01 HseSession 经 5942 代理桥 + 真实 onRequest 登录与 401 单飞刷新（3 并发仅 1 次后端 refresh）', LABELS.REAL_PG, async () => {
    const HseSession = getHseSessionApi();
    const storage = makeMemStorage({ h5_session_token: 'legacy-session-do-not-touch' });
    let expiredCb = 0;
    const sess = HseSession.createHseSession({
      storage,
      baseUrl: PROXY_BASE + '/hse-api',
      timeoutMs: 15000,
      onAuthExpired: () => { expiredCb++; },
    });
    const user = await sess.login(FIXTURE_BY_KEY.hsem.username, TEST_PASSWORD);
    assert.ok(user && (user.username === FIXTURE_BY_KEY.hsem.username || user.role), JSON.stringify(user));
    assert.ok(sess.getAccessToken());
    assert.ok(sess.getRefreshToken());
    assert.strictEqual(storage.getItem('h5_session_token'), 'legacy-session-do-not-touch', '旧 token 不被覆盖');

    // 将本地 accessToken 替换为过期 JWT（refreshToken 保持真实有效）
    const fx = FIXTURE_BY_KEY.hsem;
    const expiredAt = jwt.sign({ id: fx.userId, username: fx.username, role: fx.role, realName: fx.user.real_name, type: 'access', jti: crypto.randomUUID() }, TEST_SECRET, { expiresIn: -20 });
    sess.saveTokens(expiredAt, sess.getRefreshToken());

    const beforeRefreshCalls = bReqs('POST', '/api/h5/auth/refresh').length;
    const [a, b, c] = await Promise.all([sess.getMe(), sess.getMe(), sess.getMe()]);
    for (const r of [a, b, c]) {
      assert.ok(r && (r.data || r.employee), '刷新后 getMe 返回真实数据');
    }
    const refreshCalls = bReqs('POST', '/api/h5/auth/refresh').length - beforeRefreshCalls;
    assert.strictEqual(refreshCalls, 1, '3 并发 401 只发起 1 次真实后端 refresh');
    assert.notStrictEqual(sess.getAccessToken(), expiredAt, 'accessToken 已更新');
    assert.strictEqual(expiredCb, 0);
    assert.strictEqual(storage.getItem('h5_session_token'), 'legacy-session-do-not-touch');
  });

  await test('H5-S02 refreshToken 失效时：HseSession 并发 401 清理后端令牌、onAuthExpired 仅触发一次、不动旧 token', LABELS.REAL_PG, async () => {
    const HseSession = getHseSessionApi();
    const storage = makeMemStorage({
      hse_backend_access_token: 'expired-access-token-for-test',
      hse_backend_refresh_token: 'invalid-refresh-token-for-test',
      h5_session_token: 'legacy-token-keep',
    });
    let expiredCb = 0;
    const sess = HseSession.createHseSession({
      storage,
      baseUrl: PROXY_BASE + '/hse-api',
      timeoutMs: 15000,
      onAuthExpired: () => { expiredCb++; },
    });
    const beforeRefreshCalls = bReqs('POST', '/api/h5/auth/refresh').length;
    const beforeLegacyLogin = bReqs('POST', '/api/mobile/auth/login').length;
    const errs = await Promise.all([1, 2, 3, 4, 5].map(() => sess.apiFetch('/me').then(() => null, (e) => e)));
    for (const e of errs) {
      assert.ok(e, '每个请求都应 reject');
      assert.strictEqual(e.status, 401);
      assert.strictEqual(e.kind, 'unauthorized');
    }
    assert.strictEqual(expiredCb, 1, '并发失败只触发一次 onAuthExpired');
    assert.strictEqual(sess.getAccessToken(), null);
    assert.strictEqual(sess.getRefreshToken(), null);
    assert.strictEqual(storage.getItem('h5_session_token'), 'legacy-token-keep', '绝不清除/触碰旧 h5_session_token');
    assert.strictEqual(bReqs('POST', '/api/h5/auth/refresh').length - beforeRefreshCalls, 1, '单飞刷新在失败路径同样生效');
    assert.strictEqual(bReqs('POST', '/api/mobile/auth/login').length - beforeLegacyLogin, 0, '绝不尝试旧 Worker 静默登录');
  });

  await test('H5-S03 HseSession.submitPatrol 遇 403 WRITE_ENDPOINT_BLOCKED：不重试、不刷新、不清会话', LABELS.RBAC_403, async () => {
    const HseSession = getHseSessionApi();
    state.enforceRbacGuard = true;
    state.patrolHarnessOn = false;
    try {
      const storage = makeMemStorage();
      let expiredCb = 0;
      const sess = HseSession.createHseSession({ storage, baseUrl: PROXY_BASE + '/hse-api', onAuthExpired: () => { expiredCb++; } });
      await sess.login(FIXTURE_BY_KEY.town.username, TEST_PASSWORD);
      const accessBefore = sess.getAccessToken();
      const beforeRefresh = bReqs('POST', '/api/h5/auth/refresh').length;
      const crid = 'wpd-r05-h5sess-403-' + Date.now();
      const bBefore = backendRequests.length;
      const err = await sess.submitPatrol({ clientRequestId: crid, townshipCode: '测试甲镇', content: 'H5 403 禁止重试测试' }).then(() => null, (e) => e);
      assert.ok(err && err.status === 403);
      assert.strictEqual(err.errorCode, 'WRITE_ENDPOINT_BLOCKED');
      assert.strictEqual(err.kind, 'forbidden');
      const newReqs = backendRequests.slice(bBefore);
      assert.strictEqual(newReqs.filter((r) => r.path === '/api/mobile/v1/patrol/records').length, 1, '403 绝不自动重试写请求');
      assert.strictEqual(bReqs('POST', '/api/h5/auth/refresh').length - beforeRefresh, 0, '403 绝不触发 Token 刷新');
      assert.strictEqual(sess.getAccessToken(), accessBefore, '403 不清会话 Token');
      assert.strictEqual(expiredCb, 0);
      const db = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(db.rows[0].c, 0);
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('H5-S04 代理直连网络不可达返回 502、上游超时返回 504，且绝不回退飞书（全程监控 fetch 目标 URL）', LABELS.TIMEOUT, async () => {
    const realFetch = globalThis.fetch;
    const fetchedUrls = [];
    globalThis.fetch = (input, init) => {
      const u = typeof input === 'string' ? input : input.url;
      fetchedUrls.push(String(u));
      return realFetch(input, init);
    };
    let slowServer = null;
    const slowSockets = new Set();
    try {
      // 获取一个确定关闭的本地端口（默认在 PORT_BASE..PORT_BASE+8 范围内先开后关）
      const closedSrv = http.createServer();
      await new Promise((r, rej) => { closedSrv.once('error', rej); closedSrv.listen(CLOSED_PORT, '127.0.0.1', r); });
      const closedPort = closedSrv.address().port;
      await new Promise((r) => closedSrv.close(r));

      const r502 = await callPagesOnRequest({
        method: 'POST',
        pathAndQuery: '/hse-api/patrol/records',
        headers: { Authorization: 'Bearer ' + FIXTURE_BY_KEY.town.tokens.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientRequestId: 'wpd-r05-unreach-1', townshipCode: '测试甲镇', content: '网络不可达测试' }),
        env: { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: `http://127.0.0.1:${closedPort}`, HSE_PROXY_TIMEOUT_MS: '1500' },
      });
      assert.strictEqual(r502.status, 502, '连接拒绝应返回受控 502');
      const j502 = await r502.json();
      assert.strictEqual(j502.errorCode, 'UPSTREAM_UNREACHABLE');
      assert.strictEqual(j502.success, false);

      // 慢响应服务（超过 600ms 超时）触发 504
      slowServer = http.createServer((req, res) => {
        req.on('data', () => {});
        req.on('end', () => {
          setTimeout(() => {
            try { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); } catch (_) { /* ignore */ }
          }, 2500);
        });
      });
      trackServer(slowServer);
      await new Promise((r, rej) => { slowServer.once('error', rej); slowServer.listen(SLOW_PORT, '127.0.0.1', r); });
      const r504 = await callPagesOnRequest({
        method: 'POST',
        pathAndQuery: '/hse-api/patrol/records',
        headers: { Authorization: 'Bearer ' + FIXTURE_BY_KEY.town.tokens.accessToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientRequestId: 'wpd-r05-timeout-1', townshipCode: '测试甲镇', content: '超时测试' }),
        env: { HSE_PROXY_ENABLED: 'true', HSE_API_BASE_URL: `http://127.0.0.1:${SLOW_PORT}`, HSE_PROXY_TIMEOUT_MS: '600' },
      });
      assert.strictEqual(r504.status, 504, '上游挂起超时必须返回 504 而非 200 或飞书回退');
      const j504 = await r504.json();
      assert.strictEqual(j504.errorCode, 'UPSTREAM_TIMEOUT');

      // 非白名单与缺 Bearer 短路时不发起任何 fetch
      assert.ok(fetchedUrls.length >= 2 && fetchedUrls.length <= 6, '仅对合法白名单请求发起上游 fetch：' + fetchedUrls.length);
      for (const u of fetchedUrls) {
        assert.ok(u.startsWith('http://127.0.0.1:'), '只允许打到本地隔离上游，绝不打飞书/公网：' + u);
      }
      assert.ok(!fetchedUrls.some((u) => /feishu|larksuite|workers\.dev|dingtalk/i.test(u)));
      const db = await serverPool.query("SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id IN ('wpd-r05-unreach-1','wpd-r05-timeout-1')");
      assert.strictEqual(db.rows[0].c, 0);
    } finally {
      globalThis.fetch = realFetch;
      if (slowServer) await new Promise((r) => slowServer.close(r));
      for (const s of slowSockets) s.destroy();
    }
  });

  await test('H5-S05 HseSession.submitPatrol 网络失败可区分（status=0/isNetworkError）、不换写通道；同键重试与并发去重落 PG 仅 1 行', LABELS.WPB_PATROL, async () => {
    const HseSession = getHseSessionApi();
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      const storage = makeMemStorage();
      const badSess = HseSession.createHseSession({ storage, baseUrl: `http://127.0.0.1:${CLOSED_PORT}/hse-api`, timeoutMs: 2000 });
      // 确保 CLOSED_PORT 关闭（上一测试已关闭；若未监听连接必拒绝）
      const crid = 'wpd-r05-h5-retry-' + Date.now();
      const netErr = await badSess.submitPatrol({ clientRequestId: crid, townshipCode: '测试甲镇', content: 'H5 首次网络失败后重试' }).then(() => null, (e) => e);
      assert.ok(netErr, '关闭端口必须 reject');
      assert.strictEqual(netErr.status, 0);
      assert.strictEqual(netErr.isNetworkError, true);
      assert.ok(netErr.kind === 'network' || netErr.kind === 'timeout');
      const midDb = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(midDb.rows[0].c, 0, '首次网络失败不得伪造写入');

      // 同一 clientRequestId 重试到正常代理 + 并发双调用在飞去重
      const goodSess = HseSession.createHseSession({ storage, baseUrl: PROXY_BASE + '/hse-api', timeoutMs: 15000 });
      goodSess.saveTokens(FIXTURE_BY_KEY.town.tokens.accessToken, FIXTURE_BY_KEY.town.tokens.refreshToken);
      const bBefore = backendRequests.length;
      const [rA, rB] = await Promise.all([
        goodSess.submitPatrol({ clientRequestId: crid, townshipCode: '测试甲镇', content: 'H5 首次网络失败后重试' }),
        goodSess.submitPatrol({ clientRequestId: crid, townshipCode: '测试甲镇', content: 'H5 首次网络失败后重试' }),
      ]);
      assert.ok(rA && rB && (rA.ok === true || rA.success === true), JSON.stringify(rA));
      assert.strictEqual(backendRequests.slice(bBefore).filter((r) => r.path === '/api/mobile/v1/patrol/records' && r.method === 'POST').length, 1, '客户端同键并发 submitPatrol 在飞去重只发 1 个 POST');
      const endDb = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(endDb.rows[0].c, 1, 'PG 仅 1 行');
      // 再重放一次（非并发）：服务端 harness 返回 200 deduplicated
      const rC = await goodSess.submitPatrol({ clientRequestId: crid, townshipCode: '测试甲镇', content: 'H5 首次网络失败后重试' });
      assert.ok(rC && (rC.deduplicated === true || (rC.data && rC.data.deduplicated === true)));
      const endDb2 = await serverPool.query('SELECT count(*)::int c FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(endDb2.rows[0].c, 1);
    } finally {
      state.patrolHarnessOn = false;
    }
  });

  // H5 app.js vm 沙箱执行器（真实源码 + 自定义 fetch 桥接相对 URL 到本地后端/代理或旧 Worker 模拟器）
  function loadH5AppInVm({ pgMode = false, legacyToken = 'legacy-h5-token' } = {}) {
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
      FormData,
      Blob,
      File: globalThis.File,
      AbortController,
      setTimeout,
      clearTimeout,
      URL,
      URLSearchParams,
      Headers,
      Response,
      TextEncoder,
      TextDecoder,
      Date,
      Math,
      JSON,
      Promise,
      Map,
      Set,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      Error,
      TypeError,
      parseInt,
      parseFloat,
      isNaN,
      encodeURIComponent,
      decodeURIComponent,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    const netLog = { legacyReads: [], legacyWrites: [], pgCalls: [], nonLocalUrls: [], forcePgNetworkFailPaths: new Set() };
    sandbox.fetch = async (input, init = {}) => {
      const raw = typeof input === 'string' ? input : input.url;
      const method = String(init.method || (input && input.method) || 'GET').toUpperCase();
      netLog.pgCalls.push({ method, url: raw });
      if (netLog.forcePgNetworkFailPaths.size && Array.from(netLog.forcePgNetworkFailPaths).some((p) => raw.includes(p))) {
        throw new TypeError('simulated network unreachable');
      }
      // /hse-api/* → 真实 Pages 代理桥（5942）；其余 /api/* → 模拟旧 Worker 应答器（绝不直连后端 /api/mobile 旧路径）
      if (raw.startsWith('/hse-api') || /^https?:\/\/127\.0\.0\.1:/.test(raw)) {
        const target = raw.startsWith('/') ? PROXY_BASE + raw : raw;
        return globalThis.fetch(target, { ...init, headers: init.headers || {} });
      }
      if (raw.startsWith('/api/')) {
        if (method !== 'GET') {
          netLog.legacyWrites.push({ method, url: raw, body: init.body });
          return new Response(JSON.stringify({ success: false, message: 'legacy write blocked by test sentinel' }), { status: 410, headers: { 'Content-Type': 'application/json' } });
        }
        netLog.legacyReads.push({ method, url: raw });
        return new Response(JSON.stringify({ success: true, records: [{ record_id: 'LEGACY-FEISHU-ROW-1' }], data: { records: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      netLog.nonLocalUrls.push(raw);
      throw new Error('禁止访问外部网络: ' + raw);
    };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'config.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'hse-session.js'), 'utf8'), sandbox);
    vm.runInContext(fs.readFileSync(path.join(H5_DIR, 'frontend', 'app.js'), 'utf8'), sandbox);
    return { sandbox, localStorage, netLog };
  }

  await test('H5-A01 默认非 pg 模式：app.js 原有 getToken / mobileApi 行为保持 100% 不变', 'LEGACY_MODE_UNCHANGED', async () => {
    const { sandbox, netLog } = loadH5AppInVm({ pgMode: false, legacyToken: 'legacy-h5-token-abc' });
    assert.strictEqual(sandbox.isHsePgMode(), false);
    assert.strictEqual(sandbox.getToken(), 'legacy-h5-token-abc');
    const r = await sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(netLog.legacyReads.length, 1, '非 pg 模式读请求仍走原 legacyMobileApi');
    assert.strictEqual(netLog.pgCalls.length, 1);
  });

  await test('H5-A02 pg 模式：login.html 同源函数 hsePgLogin + mobileUpload(v1 附件) + mobileApi 巡查写 → 真实 PG 闭环，旧 token 不动', LABELS.WPB_PATROL, async () => {
    const { sandbox, localStorage, netLog } = loadH5AppInVm({ pgMode: true, legacyToken: 'legacy-h5-token-keep' });
    state.enforceRbacGuard = false;
    state.patrolHarnessOn = true;
    try {
      assert.strictEqual(sandbox.isHsePgMode(), true);
      const lg = await sandbox.hsePgLogin(FIXTURE_BY_KEY.town.username, TEST_PASSWORD);
      assert.strictEqual(lg.ok, true, JSON.stringify(lg));
      assert.strictEqual(localStorage.getItem('h5_session_token'), 'legacy-h5-token-keep', 'PG 登录不覆盖旧 token');
      assert.strictEqual(sandbox.getToken(), lg.accessToken);

      const up = await sandbox.mobileUpload(new Blob([PNG_BYTES], { type: 'image/png' }), 'wpd-r05-h5app-upload-1');
      assert.strictEqual(up.status, 200, JSON.stringify(up));
      assert.strictEqual(up.body.success, true);
      assert.ok(up.body.file_token.startsWith('v1:'), 'PG 模式返回 v1:<attachmentId> 形式引用');
      const v1AttId = up.body.file_token.slice(3);

      // check.app.js submitRecordToBackend 原样调用路径 /api/mobile/patrol/submit 与 body 字段
      const crid = 'wpd-r05-h5app-patrol-' + Date.now();
      const r = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        inspection_time: '2026-12-25 10:00',
        grid: '测试甲镇',
        problem_type: '其他',
        description: '巡查结果：其他；H5 app.js 闭环验证',
        is_violation: '否',
        client_request_id: crid,
        photo_tokens: [up.body.file_token],
      });
      const lastPatrolPosts = bReqs('POST', '/api/mobile/v1/patrol/records').slice(-3).map((x) => ({ status: x.status, body: x.body, ct: x.contentType }));
      assert.strictEqual(r.status, 200, JSON.stringify(r) + ' lastPatrolPosts=' + JSON.stringify(lastPatrolPosts));
      assert.strictEqual(r.body.success, true);
      assert.strictEqual(r.body._source, 'pg');
      assert.ok(Array.isArray(r.body.recordIds) && r.body.recordIds[0], '返回 recordIds 供 submitRecordToBackend 兼容消费');

      const dbPatrol = await serverPool.query('SELECT id, content FROM r04_grid_inspection_records WHERE client_request_id=$1', [crid]);
      assert.strictEqual(dbPatrol.rows.length, 1);
      const boundAtt = await serverPool.query("SELECT status, biz_type, biz_id FROM biz_attachments WHERE id=$1", [Number(v1AttId)]);
      assert.strictEqual(boundAtt.rows[0].status, 'bound', 'PG 模式上传的附件随巡查提交真实绑定');
      assert.strictEqual(boundAtt.rows[0].biz_type, 'patrol');
      assert.strictEqual(String(boundAtt.rows[0].biz_id), String(dbPatrol.rows[0].id));
      assert.strictEqual(netLog.legacyWrites.length, 0, 'PG 模式绝不向旧 Worker 发起任何写请求');
      assert.strictEqual(localStorage.getItem('h5_session_token'), 'legacy-h5-token-keep');

      // 巡查列表读取走 /hse-api/patrol/records
      const listR = await sandbox.mobileApi('/api/mobile/patrol/records?page=1&pageSize=10', null, 'GET');
      assert.strictEqual(listR.status, 200);
      assert.strictEqual(listR.body._source, 'pg');
      assert.ok(Array.isArray(listR.body.records) && listR.body.records.some((x) => x.record_id === String(dbPatrol.rows[0].id)), 'PG 巡查列表包含刚写入的真实记录');
    } finally {
      state.patrolHarnessOn = false;
    }
  });

  await test('H5-A03 pg 模式 403 WRITE_ENDPOINT_BLOCKED：不清登录态、不跳登录页、绝不回退写旧 Worker', LABELS.RBAC_403, async () => {
    const { sandbox, localStorage, netLog } = loadH5AppInVm({ pgMode: true, legacyToken: 'legacy-keep-2' });
    state.enforceRbacGuard = true;
    state.patrolHarnessOn = false;
    try {
      await sandbox.hsePgLogin(FIXTURE_BY_KEY.town.username, TEST_PASSWORD);
      const at = localStorage.getItem('hse_backend_access_token');
      const r = await sandbox.mobileApi('/api/mobile/patrol/submit', {
        inspection_time: '2026-12-25 10:05',
        grid: '测试甲镇',
        description: 'H5 pg 模式 403 验证',
        client_request_id: 'wpd-r05-h5app-403-' + Date.now(),
        photo_tokens: [],
      });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.body.success, false);
      assert.strictEqual(r.body.errorCode, 'WRITE_ENDPOINT_BLOCKED');
      assert.strictEqual(localStorage.getItem('hse_backend_access_token'), at, '403 后后端 token 保留');
      assert.strictEqual(localStorage.getItem('h5_session_token'), 'legacy-keep-2');
      assert.strictEqual(sandbox.location.replaceCalls.length, 0, '403 不触发登录跳转');
      assert.strictEqual(netLog.legacyWrites.length, 0, '403 后绝不回退旧写');
      assert.ok(r.body.message.includes('业务规则') || r.body.message.includes('尚未开放') || r.body.message.length > 0);
    } finally {
      state.enforceRbacGuard = false;
    }
  });

  await test('H5-A04 pg 模式读回退铁律：401/403 绝不回退飞书读；仅网络失败回退只读查询并标注 _source=feishu_fallback；未映射写一律阻断', 'READ_ONLY_FEISHU_FALLBACK_POLICY', async () => {
    // 1) viewer 角色访问巡查列表 → 真实 requireRouteAccess 403 ROLE_NOT_PERMITTED（即使非 apiPermissionGuard 拦截）→ 绝不回退
    const { sandbox, netLog } = loadH5AppInVm({ pgMode: true, legacyToken: 'legacy-fb-check' });
    const lgViewer = await sandbox.hsePgLogin(FIXTURE_BY_KEY.viewer.username, TEST_PASSWORD);
    assert.strictEqual(lgViewer.ok, true);
    state.enforceRbacGuard = false; // 走 mobileV1R04Read 内部真实 requireRouteAccess 403
    const r403 = await sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
    assert.strictEqual(r403.status, 403, JSON.stringify(r403));
    assert.strictEqual(r403.body._source, 'pg');
    assert.strictEqual(netLog.legacyReads.length, 0, '403 绝不回退飞书读');

    // 2) 网络不可达模拟 → 允许只读查询回退并标注 feishu_fallback
    netLog.forcePgNetworkFailPaths.add('/hse-api/patrol/records');
    const rFallback = await sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
    assert.strictEqual(rFallback.status, 200);
    assert.strictEqual(rFallback.body._source, 'feishu_fallback');
    assert.ok(netLog.legacyReads.length >= 1, '网络不可达时只读查询允许回退旧读');
    netLog.forcePgNetworkFailPaths.clear();

    // 3) 未映射写路径 → 直接 501 阻断，绝不写入旧 Worker
    const wRes = await sandbox.mobileApi('/api/mobile/rectify/submit', { foo: 'bar' });
    assert.strictEqual(wRes.status, 501);
    assert.strictEqual(wRes.body.code, 'PG_UNMAPPED_WRITE_BLOCKED');
    assert.strictEqual(netLog.legacyWrites.length, 0);
  });

  await test('H5-HTML 静态接线：login.html / index.html / check.html 引入 hse-session.js 顺序与 PG 登录分支正确', LABELS.STATIC, async () => {
    const loginHtml = fs.readFileSync(path.join(H5_DIR, 'frontend', 'login.html'), 'utf8');
    assert.ok(loginHtml.indexOf('./hse-session.js') > 0 && loginHtml.indexOf('./hse-session.js') < loginHtml.indexOf('./app.js'), 'login.html 在 app.js 前加载 hse-session.js');
    assert.ok(loginHtml.includes('window.hsePgLogin(phone, password)'));
    assert.ok(loginHtml.includes('window.hsePgMode()'));
    const checkHtml = fs.readFileSync(path.join(H5_DIR, 'frontend', 'check.html'), 'utf8');
    assert.ok(checkHtml.indexOf('./hse-session.js') > 0 && checkHtml.indexOf('./hse-session.js') < checkHtml.indexOf('./app.js'));
    const indexHtml = fs.readFileSync(path.join(H5_DIR, 'frontend', 'index.html'), 'utf8');
    assert.ok(indexHtml.includes("localStorage.getItem('hse_data_mode') === 'pg'") && indexHtml.includes('hse_backend_access_token'));
    const appSrc = fs.readFileSync(path.join(H5_DIR, 'frontend', 'app.js'), 'utf8');
    assert.ok(!appSrc.includes('wx.request'));
  });

  // ==================== PC API 模块与页面测试 ====================
  // 模拟 Vben requestClient：baseURL 前缀 /api，defaultResponseInterceptor({ codeField:'code', dataField:'data', successCode:0 }) 解包
  function createHttpRequestClient(tokenGetter, logList) {
    async function send(method, url, body, config) {
      let full = BACKEND_BASE + (String(url).startsWith('/api/') ? String(url) : '/api' + url);
      if (config && config.params) {
        const usp = new URL(full);
        Object.keys(config.params).forEach((k) => {
          const v = config.params[k];
          if (v !== undefined && v !== null && v !== '') usp.searchParams.set(k, String(v));
        });
        full = usp.toString();
      }
      const headers = { Accept: 'application/json' };
      const tk = tokenGetter();
      if (tk) headers.Authorization = 'Bearer ' + tk;
      let payload;
      if (body !== undefined && body !== null && method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const callInfo = { method, url, full, body: payload ? JSON.parse(payload) : undefined, status: 0 };
      if (logList) logList.push(callInfo);
      let res;
      try {
        res = await globalThis.fetch(full, { method, headers, body: payload });
      } catch (e) {
        const err = new Error(e.message || 'Network Error');
        err.request = {};
        throw err;
      }
      let parsed = null;
      const txt = await res.text();
      try { parsed = txt ? JSON.parse(txt) : {}; } catch (_) { parsed = { message: txt }; }
      callInfo.status = res.status;
      if (res.status >= 200 && res.status < 300) {
        if (parsed && typeof parsed === 'object' && 'code' in parsed && parsed.code !== 0 && parsed.code !== undefined) {
          const err = new Error(parsed.message || '业务失败');
          err.response = { status: res.status, data: parsed };
          err.data = parsed;
          err.code = parsed.code;
          throw err;
        }
        // 与 Vben defaultResponseInterceptor(codeField='code', dataField='data', successCode=0) 对齐：
        if (parsed && typeof parsed === 'object' && parsed.code === 0) return parsed.data;
        return parsed;
      }
      const err = new Error((parsed && parsed.message) || ('Request failed with status code ' + res.status));
      err.response = { status: res.status, data: parsed };
      err.data = parsed;
      err.status = res.status;
      throw err;
    }
    return {
      get: (url, config) => send('GET', url, undefined, config),
      post: (url, body, config) => send('POST', url, body, config),
    };
  }

  // 通用 TS CJS 加载器（支持别名映射到自定义模块）
  function loadTsWithMap(absPath, mapObj, cache = new Map()) {
    const key = norm(absPath);
    if (cache.has(key)) return cache.get(key).exports;
    const mod = { exports: {} };
    cache.set(key, mod);
    const code = getTranspiled(key);
    const reqFn = (spec) => {
      if (Object.prototype.hasOwnProperty.call(mapObj, spec)) return mapObj[spec];
      if (spec.startsWith('.')) {
        const base = path.resolve(path.dirname(key), spec);
        for (const c of [base, base + '.ts', base + '.js', path.join(base, 'index.ts')]) {
          if (fs.existsSync(c) && fs.statSync(c).isFile()) return loadTsWithMap(c, mapObj, cache);
        }
      }
      return require(spec);
    };
    new Function('require', 'module', 'exports', code)(reqFn, mod, mod.exports);
    return mod.exports;
  }

  const pcTokenBox = { token: FIXTURE_BY_KEY.hsem.tokens.accessToken };
  const httpLog = [];
  const pcHttpRequestClient = createHttpRequestClient(() => pcTokenBox.token, httpLog);
  const hseV1Real = loadTsWithMap(
    path.join(WEB_NAIVE, 'src', 'api', 'hse', 'hseV1.ts'),
    { '#/api/request': { requestClient: pcHttpRequestClient } },
  );

  await test('PC-01 真实 hseV1AdminRead 6 个 GET 路由：PG 数据 + legacy_hazards 口径 + 不伪造 total + admin/hse_manager 角色限制', LABELS.REAL_PG, async () => {
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    const training = await hseV1Real.getHseV1TrainingActivities({ page: 1, pageSize: 10 });
    assert.ok(training && Array.isArray(training.rows) && training.rows.length >= 1, '培训列表返回真实行');
    assert.ok('version' in training.rows[0], 't3 listActivities 返回 version 字段供 expectedVersion 使用');

    const hzList = await hseV1Real.getHseV1HazardList({ page: 1, pageSize: 5 });
    assert.strictEqual(hzList.source, 'hazards_unified_master', '隐患列表标识唯一正式主表 hazards_unified_master');
    assert.ok(Array.isArray(hzList.rows) && hzList.rows.length > 0);
    const hzDetail = await hseV1Real.getHseV1HazardDetail(hzList.rows[0].id);
    assert.ok(hzDetail && (hzDetail.id || (hzDetail.row && hzDetail.row.id)), '隐患详情真实返回');

    const patrol = await hseV1Real.getHseV1PatrolRecords({ page: 1, pageSize: 5 });
    assert.strictEqual(patrol.total, null, '巡查列表不伪造 total');
    assert.ok(Array.isArray(patrol.rows));

    const tv = await hseV1Real.getHseV1ThreeViolationList({ page: 1, pageSize: 5 });
    assert.ok(tv && Array.isArray(tv.rows));
    if (tv.rows.length > 0) {
      const tvDetail = await hseV1Real.getHseV1ThreeViolationDetail(tv.rows[0].id);
      assert.ok(tvDetail && (tvDetail.row || tvDetail.id), '三违详情真实返回');
    } else {
      const bErr = await hseV1Real.getHseV1ThreeViolationDetail(99999999).then(() => null, (e) => e);
      assert.ok(bErr, '三违不存在时后端受控报错');
    }

    // township_manager 调 PC 管理端点 → 真实 requireRole('admin','hse_manager') 403
    pcTokenBox.token = FIXTURE_BY_KEY.town.tokens.accessToken;
    const err403 = await hseV1Real.getHseV1TrainingActivities({ page: 1, pageSize: 5 }).then(() => null, (e) => e);
    assert.ok(err403 && err403.response && err403.response.status === 403, '非 admin/hse_manager 访问 PC 管理端返回真实 403');
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
  });

  await test('PC-02 hseV1.ts 新增 3 个 API 函数请求契约（路径、方法、字段名 decision/expectedVersion/comment）', 'API_MODULE_CONTRACT', async () => {
    const spyCalls = [];
    const spyClient = {
      get: async (url, opt) => { spyCalls.push({ method: 'get', url, opt }); return { marker: 'GET_RESULT' }; },
      post: async (url, body) => { spyCalls.push({ method: 'post', url, body }); return { marker: 'POST_RESULT' }; },
    };
    const mod = loadTsWithMap(path.join(WEB_NAIVE, 'src', 'api', 'hse', 'hseV1.ts'), { '#/api/request': { requestClient: spyClient } });
    const r1 = await mod.reviewTrainingActivityV1(88, { decision: 'approved', expectedVersion: 3, comment: '审核意见A' });
    assert.strictEqual(r1.marker, 'POST_RESULT');
    assert.deepStrictEqual(spyCalls[0], {
      method: 'post',
      url: '/hse/v1/training/activities/88/review',
      body: { decision: 'approved', expectedVersion: 3, comment: '审核意见A' },
    });
    await mod.reviewTrainingActivityV1('99', { decision: 'rejected', expectedVersion: 1, comment: '材料不全' });
    assert.deepStrictEqual(spyCalls[1].body, { decision: 'rejected', expectedVersion: 1, comment: '材料不全' });
    assert.strictEqual(spyCalls[1].url, '/hse/v1/training/activities/99/review');

    await mod.getHseOverviewStatsV1();
    assert.deepStrictEqual(spyCalls[2], { method: 'get', url: '/hse/v1/stats/overview', opt: undefined });
    await mod.getPatrolRecordDetailV1(777);
    assert.deepStrictEqual(spyCalls[3], { method: 'get', url: '/hse/v1/patrol/records/777', opt: undefined });

    // 页面 Vue script 静态字段与 request.ts 响应包络对齐核对
    const reqTs = fs.readFileSync(path.join(WEB_NAIVE, 'src', 'api', 'request.ts'), 'utf8');
    assert.ok(reqTs.includes("codeField: 'code'") && reqTs.includes("dataField: 'data'") && reqTs.includes('successCode: 0'));
    assert.ok(!git(['diff', '--name-only', 'HEAD', '--', '安全看板vben/apps/web-naive/src/views/hazards/index.vue']).stdout, 'views/hazards/index.vue 未被修改');
  });

  // 造两条专属待审核培训记录（真实 training_activity_records 行）
  async function seedPendingTraining(crid) {
    const fx = FIXTURE_BY_KEY.town;
    const r = await serverPool.query(
      `INSERT INTO training_activity_records
        (biz_uuid, record_no, batch_no, activity_kind, state_code, submitter_user_id, submitter_employee_id, submitter_dept, town, month,
         review_status, record_status, version, sync_revision, client_request_id, remark)
       VALUES (gen_random_uuid(), $1, $2, 'daily_training', 'uploaded', $3, $4, $5, $6, '2026-11', 'pending', 'active', 1, 1, $7, $8)
       RETURNING id, version, review_status`,
      ['TR-SEED-' + crypto.randomBytes(4).toString('hex'), 'BATCH-SEED', fx.userId, fx.empId, fx.user.department, '测试甲镇', crid, '种子待审核记录'],
    );
    return r.rows[0];
  }

  await test('PC-03a PC 审核写开关 OFF → 403 WRITE_ENDPOINT_BLOCKED，数据库状态不变（MOCK_FLAG_OFF_403_CONTRACT）', LABELS.FLAG_OFF_403_MOCK, async () => {
    const seed = await seedPendingTraining('wpd-r05-pc-off-' + Date.now());
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    state.pcReviewEnabled = false;
    const err = await hseV1Real.reviewTrainingActivityV1(seed.id, { decision: 'approved', expectedVersion: 1, comment: '应被拒绝' }).then(() => null, (e) => e);
    assert.ok(err && err.response && err.response.status === 403);
    assert.strictEqual(err.response.data.errorCode, 'WRITE_ENDPOINT_BLOCKED');
    const db = await serverPool.query('SELECT review_status, version FROM training_activity_records WHERE id=$1', [seed.id]);
    assert.strictEqual(db.rows[0].review_status, 'pending');
    assert.strictEqual(Number(db.rows[0].version), 1);
  });

  await test('PC-03b PC 审核通过真实改库（version+1、审核人取服务端 employee_id）+ 过期版本 409 + 并发重复审核 1 成功 1 冲突', LABELS.PC_HARNESS, async () => {
    state.pcReviewEnabled = true;
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    try {
      const s1 = await seedPendingTraining('wpd-r05-pc-appr-' + Date.now());
      // 故意在 body 塞入伪造字段（经 requestClient.post 第三参不会传，直接 fetch 塞入验证服务端 harness 忽略）
      const rawOk = await globalThis.fetch(BACKEND_BASE + `/api/hse/v1/training/activities/${s1.id}/review`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + pcTokenBox.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approved', expectedVersion: 1, comment: '同意', employeeId: 999999 }),
      });
      assert.strictEqual(rawOk.status, 200);
      const rawJson = await rawOk.json();
      assert.strictEqual(rawJson.code, 0);
      assert.strictEqual(rawJson.data.reviewStatus, 'approved');
      const after1 = await serverPool.query('SELECT review_status, version, reviewer_employee_id FROM training_activity_records WHERE id=$1', [s1.id]);
      assert.strictEqual(after1.rows[0].review_status, 'approved');
      assert.strictEqual(Number(after1.rows[0].version), 2);
      assert.strictEqual(Number(after1.rows[0].reviewer_employee_id), FIXTURE_BY_KEY.hsem.empId, '审核人必须取服务端用户 employee_id，不取客户端传入值');

      // 同一记录再次审核（旧 expectedVersion=1）→ 409
      const e409 = await hseV1Real.reviewTrainingActivityV1(s1.id, { decision: 'rejected', expectedVersion: 1, comment: '重复审核' }).then(() => null, (e) => e);
      assert.ok(e409 && e409.response && e409.response.status === 409, JSON.stringify(e409));
      assert.ok(/CONFLICT/.test(String(e409.response.data.errorCode)));

      // 并发双审同一新记录 → 恰好 1 个 200、1 个 409，version 只 +1 一次
      const s2 = await seedPendingTraining('wpd-r05-pc-race-' + Date.now());
      const results2 = await Promise.all([
        hseV1Real.reviewTrainingActivityV1(s2.id, { decision: 'approved', expectedVersion: 1, comment: '并发A' }).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })),
        hseV1Real.reviewTrainingActivityV1(s2.id, { decision: 'rejected', expectedVersion: 1, comment: '并发B' }).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })),
      ]);
      assert.strictEqual(results2.filter((x) => x.ok).length, 1, '并发审核只能 1 个成功');
      assert.strictEqual(results2.filter((x) => !x.ok && x.e.response && x.e.response.status === 409).length, 1);
      const after2 = await serverPool.query('SELECT version FROM training_activity_records WHERE id=$1', [s2.id]);
      assert.strictEqual(Number(after2.rows[0].version), 2);
    } finally {
      state.pcReviewEnabled = false;
    }
  });

  // 编译并执行真实 Vue <script setup> 模块（@vue/compiler-sfc + ts.transpileModule）
  const compilerSfcDir = path.join(ROOT, '安全看板vben', 'node_modules', '.pnpm');
  const sfcPkgDirName = fs.readdirSync(compilerSfcDir).find((d) => d.startsWith('@vue+compiler-sfc@'));
  const compilerSfc = require(path.join(compilerSfcDir, sfcPkgDirName, 'node_modules', '@vue', 'compiler-sfc'));
  const vueRuntime = createRequire(path.join(WEB_NAIVE, 'package.json'))('vue');

  function makeUniversalMock() {
    let proxy;
    const target = function () { return proxy; };
    proxy = new Proxy(target, {
      get(t, k) {
        if (typeof k === 'symbol') return undefined;
        if (k === 'then' || k === 'value') return undefined;
        if (k.startsWith('__v_')) return false;
        if (k === '__esModule') return true;
        if (k in t) return t[k];
        return proxy;
      },
      apply() { return proxy; },
      construct() { return proxy; },
    });
    return proxy;
  }

  async function runSfcSetup(sfcRelPath, { roles = ['hse_manager'] } = {}) {
    const file = path.join(WEB_NAIVE, 'src', 'views', sfcRelPath);
    const src = fs.readFileSync(file, 'utf8');
    const { descriptor, errors } = compilerSfc.parse(src, { filename: file });
    assert.strictEqual(errors.length, 0, 'SFC parse errors');
    const compiled = compilerSfc.compileScript(descriptor, { id: 'wpdr05', inlineTemplate: false });
    const js = ts.transpileModule(compiled.content, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;

    const messageMock = {
      calls: [],
      success(m) { this.calls.push({ type: 'success', message: String(m) }); },
      warning(m) { this.calls.push({ type: 'warning', message: String(m) }); },
      error(m) { this.calls.push({ type: 'error', message: String(m) }); },
      info(m) { this.calls.push({ type: 'info', message: String(m) }); },
      destroy() {},
    };
    const roleBox = { roles: [...roles] };
    const uMock = makeUniversalMock();
    const apiHseV1Module = loadTsWithMap(path.join(WEB_NAIVE, 'src', 'api', 'hse', 'hseV1.ts'), { '#/api/request': { requestClient: pcHttpRequestClient } });

    const customRequire = (spec) => {
      if (spec === 'vue') return vueRuntime;
      if (spec === '@vben/access') return { useAccess: () => ({ hasAccessByRoles: (req) => { const arr = Array.isArray(req) ? req : [req]; return arr.some((r) => roleBox.roles.includes(r)); } }) };
      if (spec === '#/adapter/naive') return { message: messageMock, dialog: uMock, notification: uMock };
      if (spec === '#/api/hse/hseV1') return apiHseV1Module;
      if (spec === 'vue-router') return { useRoute: () => ({ query: {}, params: {} }), useRouter: () => ({ push() {}, replace() {} }) };
      if (spec === 'naive-ui') return new Proxy({}, { get: () => ({ name: 'MockComp' }) });
      if (spec.includes('useGenericImport') || spec.includes('useLedgerCrud')) return new Proxy({}, { get: (_, k) => (typeof k === 'symbol' ? undefined : () => uMock) });
      return new Proxy({ default: uMock }, {
        get(t, k) { if (typeof k === 'symbol') return undefined; if (k === '__esModule') return true; if (k === 'default') return uMock; return uMock; },
      });
    };
    const m = { exports: {} };
    new Function('require', 'module', 'exports', js)(customRequire, m, m.exports);
    const origWarn = console.warn;
    console.warn = () => {};
    let bindings;
    try {
      bindings = await m.exports.default.setup({}, { expose() {}, attrs: {}, slots: {}, emit() {} });
    } finally {
      console.warn = origWarn;
    }
    return { bindings, messageMock, roleBox };
  }

  await test('PC-V01 training/index.vue 真实 <script setup>：审核按钮仅对 admin/hse_manager 可见（safety_manager/township_manager 不可见）', LABELS.COMPILED_VUE, async () => {
    const rHse = await runSfcSetup('ledger/training/index.vue', { roles: ['hse_manager'] });
    assert.strictEqual(rHse.bindings.canReviewV1.value, true);
    const rAdmin = await runSfcSetup('ledger/training/index.vue', { roles: ['admin'] });
    assert.strictEqual(rAdmin.bindings.canReviewV1.value, true);
    const rSafety = await runSfcSetup('ledger/training/index.vue', { roles: ['safety_manager'] });
    assert.strictEqual(rSafety.bindings.canReviewV1.value, false, '角色口径绝不用 safety_manager');
    const rTown = await runSfcSetup('ledger/training/index.vue', { roles: ['township_manager'] });
    assert.strictEqual(rTown.bindings.canReviewV1.value, false);
  });

  await test('PC-V02 培训页统计条真实数值 vs 404 未部署时不显示伪造 0（显示 — 与错误说明）', LABELS.COMPILED_VUE, async () => {
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    state.statsNotDeployed = false;
    const ctx = await runSfcSetup('ledger/training/index.vue', { roles: ['hse_manager'] });
    await ctx.bindings.loadHseV1OverviewStats();
    assert.strictEqual(ctx.bindings.v1StatsError.value, '', ctx.bindings.v1StatsError.value);
    const totalVal = ctx.bindings.v1StatValue('trainingTotal');
    assert.strictEqual(typeof totalVal, 'number', '统计加载成功后展示真实数值');
    const dbTotal = await serverPool.query('SELECT count(*)::int c FROM training_activity_records');
    assert.strictEqual(totalVal, dbTotal.rows[0].c, '培训总数与真实 PG count 完全一致');
    const patrolTotalVal = ctx.bindings.v1StatValue('patrolTotal');
    assert.strictEqual(typeof patrolTotalVal, 'number');

    state.statsNotDeployed = true;
    try {
      await ctx.bindings.loadHseV1OverviewStats();
      assert.ok(ctx.bindings.v1StatsError.value.includes('404'), ctx.bindings.v1StatsError.value);
      assert.strictEqual(ctx.bindings.v1StatValue('trainingTotal'), '—', '统计失败时必须显示 — 而非 0');
      assert.strictEqual(ctx.bindings.v1StatValue('patrolTotal'), '—');
    } finally {
      state.statsNotDeployed = false;
    }
  });

  await test('PC-V03 培训页审核操作闭环：真实调 reviewTrainingActivityV1 → PG 改库 + 刷新列表/统计；双击防重仅 1 个 POST', LABELS.COMPILED_VUE, async () => {
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    state.pcReviewEnabled = true;
    state.statsNotDeployed = false;
    try {
      const seed = await seedPendingTraining('wpd-r05-pcv3-' + Date.now());
      const ctx = await runSfcSetup('ledger/training/index.vue', { roles: ['hse_manager'] });
      ctx.bindings.openV1Review({ id: seed.id, version: 1, record_no: 'R', review_status: 'pending' }, 'approved');
      assert.strictEqual(ctx.bindings.reviewModalOpen.value, true);
      ctx.bindings.reviewComment.value = '页面闭环审核通过';

      const bBefore = backendRequests.length;
      await Promise.all([ctx.bindings.submitV1Review(), ctx.bindings.submitV1Review()]);
      const posts = backendRequests.slice(bBefore).filter((r) => r.method === 'POST' && r.path === `/api/hse/v1/training/activities/${seed.id}/review`);
      assert.strictEqual(posts.length, 1, 'reviewSubmitting 防重入保证双击仅发 1 个审核 POST');
      assert.strictEqual(posts[0].status, 200);
      assert.deepStrictEqual(posts[0].body, { decision: 'approved', expectedVersion: 1, comment: '页面闭环审核通过' }, '页面发送字段严格为 decision/expectedVersion/comment');

      const db = await serverPool.query('SELECT review_status, version FROM training_activity_records WHERE id=$1', [seed.id]);
      assert.strictEqual(db.rows[0].review_status, 'approved');
      assert.strictEqual(Number(db.rows[0].version), 2);
      assert.ok(ctx.messageMock.calls.some((c) => c.type === 'success' && c.message.includes('审核已通过')));
      assert.strictEqual(ctx.bindings.reviewModalOpen.value, false);
      assert.strictEqual(ctx.bindings.reviewSubmitting.value, false);
      assert.strictEqual(ctx.bindings.v1Loaded.value, true, '审核成功后自动刷新 v1 列表');
      assert.ok(Array.isArray(ctx.bindings.hseV1Rows.value));
    } finally {
      state.pcReviewEnabled = false;
    }
  });

  await test('PC-V04 培训页审核失败提示：403 WRITE_ENDPOINT_BLOCKED 与 409 STATE_CONFLICT 页面如实 warning 且刷新/不改库', LABELS.COMPILED_VUE, async () => {
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    const seed = await seedPendingTraining('wpd-r05-pcv4-' + Date.now());

    // 1) 403 开关关闭
    state.pcReviewEnabled = false;
    const ctx403 = await runSfcSetup('ledger/training/index.vue', { roles: ['hse_manager'] });
    ctx403.bindings.openV1Review({ id: seed.id, version: 1 }, 'approved');
    await ctx403.bindings.submitV1Review();
    const w403 = ctx403.messageMock.calls.filter((c) => c.type === 'warning');
    assert.ok(w403.some((w) => w.message.includes('尚未开放')), JSON.stringify(ctx403.messageMock.calls));
    assert.strictEqual(ctx403.bindings.reviewSubmitting.value, false);
    assert.strictEqual(ctx403.bindings.reviewModalOpen.value, true, '失败后不假装成功关闭表单');
    let db = await serverPool.query('SELECT review_status FROM training_activity_records WHERE id=$1', [seed.id]);
    assert.strictEqual(db.rows[0].review_status, 'pending');

    // 2) 409 并发冲突（先把该记录改成已审核状态或 version=5，再以 expectedVersion=1 提交）
    state.pcReviewEnabled = true;
    try {
      await serverPool.query("UPDATE training_activity_records SET review_status='approved', version=5 WHERE id=$1", [seed.id]);
      const ctx409 = await runSfcSetup('ledger/training/index.vue', { roles: ['hse_manager'] });
      ctx409.bindings.openV1Review({ id: seed.id, version: 1 }, 'rejected');
      ctx409.bindings.reviewComment.value = '过期版本驳回';
      const bBefore = backendRequests.length;
      await ctx409.bindings.submitV1Review();
      const w409 = ctx409.messageMock.calls.filter((c) => c.type === 'warning');
      assert.ok(w409.some((w) => w.message.includes('已刷新列表')), JSON.stringify(ctx409.messageMock.calls));
      assert.ok(backendRequests.slice(bBefore).some((r) => r.method === 'GET' && r.path === '/api/hse/v1/training/activities'), '409 后真实重新加载列表');
      assert.strictEqual(ctx409.bindings.reviewModalOpen.value, false);
      assert.strictEqual(ctx409.bindings.reviewSubmitting.value, false);
      db = await serverPool.query('SELECT review_status FROM training_activity_records WHERE id=$1', [seed.id]);
      assert.strictEqual(db.rows[0].review_status, 'approved');
    } finally {
      state.pcReviewEnabled = false;
    }
  });

  await test('PC-V05 grid/index.vue 真实 <script setup> 巡查详情：200 调真实详情接口；404/403/503 如实提示且不伪装成详情数据', LABELS.COMPILED_VUE, async () => {
    pcTokenBox.token = FIXTURE_BY_KEY.hsem.tokens.accessToken;
    const pr = await serverPool.query('SELECT id, content FROM r04_grid_inspection_records ORDER BY id DESC LIMIT 1');
    assert.ok(pr.rows.length > 0);
    const row = pr.rows[0];

    // 200 详情真实返回
    state.patrolDetailMode = 'ok';
    const ctxOk = await runSfcSetup('ledger/grid/index.vue', { roles: ['hse_manager'] });
    await ctxOk.bindings.openV1PatrolView({ id: row.id, content: '旧列表字段' });
    assert.strictEqual(ctxOk.bindings.v1PatrolDetailFromApi.value, true, '详情接口 200 后标记来自详情接口');
    assert.strictEqual(ctxOk.bindings.v1PatrolDetailError.value, '');
    assert.strictEqual(String(ctxOk.bindings.v1PatrolViewRow.value.content), String(row.content));
    assert.strictEqual(ctxOk.bindings.v1PatrolDetailLoading.value, false);

    // 404 / 403 / 503
    for (const [mode, code, expectText] of [
      ['not_deployed', 404, '404'],
      ['forbidden', 403, '403'],
      ['unavailable', 503, '503'],
    ]) {
      state.patrolDetailMode = mode;
      const ctx = await runSfcSetup('ledger/grid/index.vue', { roles: ['hse_manager'] });
      await ctx.bindings.openV1PatrolView({ id: row.id, content: '列表原有内容' });
      assert.strictEqual(ctx.bindings.v1PatrolDetailFromApi.value, false);
      assert.ok(ctx.bindings.v1PatrolDetailError.value.includes(expectText), `${code} 提示应含状态码：${ctx.bindings.v1PatrolDetailError.value}`);
      assert.ok(ctx.bindings.v1PatrolDetailError.value.includes('非详情接口结果'), '展示列表回退字段时必须明确标注非详情接口结果');
      assert.strictEqual(ctx.bindings.v1PatrolDetailLoading.value, false);
    }
    state.patrolDetailMode = 'ok';
  });

  // ==================== 基线回归：MP tsc、P06 MP、P05 MP、PC vue-tsc、D 盘哈希 ====================
  await test('REG-MP-TSC 小程序 tsc 不新增任何类型错误（对比 P06 TSC_BASELINE_33，T-01 指定文件 0 错）', LABELS.STATIC, async () => {
    const tscBin = path.join(ROOT, 'server', 'node_modules', 'typescript', 'bin', 'tsc');
    const r = spawnSync(process.execPath, [tscBin, '-p', path.join(ROOT, 'miniprogram', 'tsconfig.json'), '--noEmit'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 180000,
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    fs.writeFileSync(path.join(LOG_DIR, 'wpd-mp-tsc-after.log'), out, 'utf8');
    const errs = out.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l));
    const normErr = (l) => l.slice(l.indexOf('error TS')).trim();
    const list = errs.map(normErr);

    const p06Src = fs.readFileSync(path.join(ROOT, 'scripts', 'r04', 'test-p06-wpd-miniprogram.cjs'), 'utf8');
    const m = p06Src.match(/const TSC_BASELINE_33 = \[([\s\S]*?)\n\]/);
    assert.ok(m, '读取 P06 TSC_BASELINE_33');
    const baseline = JSON.parse('[' + m[1] + ']');

    // 多重集差集：仅允许减少，不允许新增
    const bPool = new Map();
    baseline.forEach((b) => bPool.set(b, (bPool.get(b) || 0) + 1));
    const added = [];
    list.forEach((c) => {
      const left = bPool.get(c) || 0;
      if (left > 0) bPool.set(c, left - 1);
      else added.push(c);
    });
    assert.deepStrictEqual(added, [], '不得引入新的 MP tsc 错误：' + added.join(' | '));
    assert.ok(list.length <= baseline.length, `MP tsc 错误数 ${list.length} 不得超过基线 ${baseline.length}`);

    const touchedMp = ['pages/me/me.ts', 'pages/check/check.ts', 'pages/confirm/confirm.ts', 'pages/training/form/form.ts', 'api/r05BusinessWrite.ts', 'utils/checkDraft.ts'];
    for (const rel of touchedMp) {
      const fileErrs = errs.filter((l) => l.includes(rel));
      assert.strictEqual(fileErrs.length, 0, `${rel} 不得存在 tsc 错误: ${fileErrs.join(' | ')}`);
    }
    global.__wpdMpTscSummary = { count: list.length, baselineMultisetCount: baseline.length, addedCount: added.length };
  });

  await test('REG-P06-MP P06 小程序剩余只读基线脚本全量回归（88 项）', LABELS.STATIC, async () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'r04', 'test-p06-wpd-miniprogram.cjs')], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 180000,
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    fs.writeFileSync(path.join(LOG_DIR, 'wpd-p06-mp-regression.log'), out, 'utf8');
    assert.strictEqual(r.status, 0, 'P06 MP 脚本非零退出，末尾输出：\n' + out.slice(-2000));
    assert.ok(/88\/88|88 \/ 88/.test(out) || /pass\s*[:=]\s*88/i.test(out), '解析 88/88 通过标识：' + out.slice(-600));
  });

  await test('REG-P05-MP P05 小程序 4 页只读 p04PageSwitch 基线脚本全量回归', LABELS.STATIC, async () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'r04', 'test-p05-miniprogram-verification.cjs')], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 120000,
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    fs.writeFileSync(path.join(LOG_DIR, 'wpd-p05-mp-regression.log'), out, 'utf8');
    assert.strictEqual(r.status, 0, 'P05 MP 脚本非零退出，末尾输出：\n' + out.slice(-2000));
  });

  await test('REG-PC-TSC PC vue-tsc 错误数不超过基线 228 且 hseV1.ts / 改动行 0 新增错误', LABELS.STATIC, async () => {
    const r = spawnSync(process.execPath, ['../../node_modules/vue-tsc/bin/vue-tsc.js', '--noEmit', '--skipLibCheck'], {
      cwd: WEB_NAIVE,
      encoding: 'utf8',
      timeout: 300000,
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    fs.writeFileSync(path.join(LOG_DIR, 'wpd-tsc-after.log'), out, 'utf8');
    const errs = out.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l));
    const beforeTxt = fs.readFileSync(path.join(LOG_DIR, 'wpd-tsc-before.log'), 'utf8');
    const beforeErrs = beforeTxt.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l));
    assert.ok(errs.length <= 228, `PC vue-tsc 错误数 ${errs.length} 必须 <= 基线 ${beforeErrs.length}`);

    // 忽略 (line,col) 比较 (file, TS code, message) 多重集，兼容新增代码导致的行号偏移
    const diagKey = (l) => {
      const file = l.split('(')[0].replace(/\\/g, '/');
      const idx = l.indexOf('error TS');
      return file + '|' + l.slice(idx).trim();
    };
    const bPool = new Map();
    beforeErrs.forEach((b) => { const k = diagKey(b); bPool.set(k, (bPool.get(k) || 0) + 1); });
    const added = [];
    errs.forEach((c) => {
      const k = diagKey(c);
      const n = bPool.get(k) || 0;
      if (n > 0) bPool.set(k, n - 1);
      else added.push(c);
    });
    assert.deepStrictEqual(added, [], 'PC vue-tsc 出现新增诊断：' + added.join('\n'));
    const hseV1Errs = errs.filter((l) => l.includes('hseV1.ts') || l.includes('training/index.vue'));
    assert.strictEqual(hseV1Errs.length, 0, 'hseV1.ts 与 training/index.vue 0 tsc 错误：' + hseV1Errs.join('\n'));
    global.__wpdPcTscSummary = { count: errs.length, beforeCount: beforeErrs.length, addedCount: added.length };
  });

  await test('BOUNDARY-D-DRIVE D 盘小程序目录文件数与 SHA-256 与基线完全一致（零写入 D 盘）', LABELS.BOUNDARY, async () => {
    const beforeMeta = JSON.parse(fs.readFileSync(path.join(LOG_DIR, 'wpd-ddrive-before.json'), 'utf8'));
    const computeDHash = () => {
      const root = 'D:/WeChatProjects/miniprogram-1';
      const files = [];
      const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, ent.name);
          if (ent.isDirectory()) walk(p);
          else if (ent.isFile()) files.push(p);
        }
      };
      walk(root);
      files.sort((a, b) => {
        const ra = a.slice(root.length + 1).replace(/\\/g, '/');
        const rb = b.slice(root.length + 1).replace(/\\/g, '/');
        return ra < rb ? -1 : ra > rb ? 1 : 0;
      });
      const h = crypto.createHash('sha256');
      for (const f of files) {
        const rel = f.slice(root.length + 1).replace(/\\/g, '/');
        h.update(rel);
        h.update(fs.readFileSync(f));
      }
      return { count: files.length, sha256: h.digest('hex') };
    };
    const after = computeDHash();
    console.log('  D: before=' + JSON.stringify({ count: beforeMeta.count, sha256: beforeMeta.sha256 }) + ' after=' + JSON.stringify(after));
    assert.strictEqual(after.count, beforeMeta.count, 'D 盘文件数不变');
    assert.strictEqual(after.sha256, beforeMeta.sha256, 'D 盘 SHA-256 完全不变');
    global.__wpdDDrive = { before: { count: beforeMeta.count, sha256: beforeMeta.sha256 }, after };
  });
}

async function main() {
  console.log(`=== HSE-R05 WP-D 三端上线流程测试开始（隔离库 ${DB_NAME}，端口 ${BACKEND_PORT}/${PROXY_PORT}/${SLOW_PORT}/${CLOSED_PORT}） ===`);
  let fatalError = null;
  try {
    testStartTime = new Date(Date.now() - 5000);
    const proxyMod = await startServers();
    await createFixtures();
    await runTests(proxyMod);
  } catch (e) {
    fatalError = (e && e.stack) || String(e);
    console.error('FATAL 主流程异常:', fatalError);
  } finally {
    for (const s of openServers) {
      try { s.closeAllConnections && s.closeAllConnections(); } catch (_) { /* ignore */ }
    }
    for (const sock of Array.from(openSockets)) {
      try { sock.destroy(); } catch (_) { /* ignore */ }
    }
    for (const s of openServers) {
      try { await new Promise((r) => s.close(() => r())); } catch (_) { /* ignore */ }
    }
    try { await cleanupFixtures(); } catch (e) { console.warn('cleanup 失败:', e.message); }
    try { await serverPool.end(); } catch (_) { /* ignore */ }
  }

  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const byLabel = {};
  results.forEach((r) => {
    byLabel[r.label] = byLabel[r.label] || { total: 0, pass: 0, fail: 0 };
    byLabel[r.label].total++;
    if (r.status === 'PASS') byLabel[r.label].pass++;
    else byLabel[r.label].fail++;
  });
  const summary = {
    pass,
    fail,
    total: results.length,
    byLabel,
    mpTsc: global.__wpdMpTscSummary || null,
    pcTsc: global.__wpdPcTscSummary || null,
    dDrive: global.__wpdDDrive || null,
    deviceVerified: 0,
    fatalError,
    tests: results,
  };
  fs.writeFileSync(path.join(LOG_DIR, 'wpd-tests.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(`\n=== WP-D 结果: PASS ${pass} / FAIL ${fail} / TOTAL ${results.length} ===`);
  console.log('按标签统计:', JSON.stringify(byLabel));
  process.exit(fail > 0 || fatalError ? 1 : 0);
}

main().catch((e) => {
  console.error('main fatal', e);
  process.exit(2);
});

