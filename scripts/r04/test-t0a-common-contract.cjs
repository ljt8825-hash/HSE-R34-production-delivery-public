/**
 * HSE-R04-T0A 小程序公共契约与安全离线测试（WP-B / WP-E / WP-C）。
 *
 * - 直接读取并 transpile 本仓库 worktree 真实 TS 源码：
 *   utils/{config,session,request,api,idempotency}.ts、api/{mobileV1,client}.ts、pages/me/me.ts；
 * - 全部网络（wx.request / wx.uploadFile / wx.downloadFile）均为离线可控 mock，零真实网络请求；
 * - 覆盖 WP-B HTTP 200/201/204/400/401/403/409/422/500 与 success:false、网络/超时；
 *   WP-E #1~#8（客户端侧）与 WP-C 员工映射真实 DTO 回归。
 * - 运行：node scripts/r04/test-t0a-common-contract.cjs （退出码 0 全过，非 0 有失败）
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

function loadTypeScript() {
  const candidates = [
    process.env.R03_TYPESCRIPT_PATH,
    path.resolve(__dirname, '..', '..', 'server', 'node_modules', 'typescript'),
    'G:/hse-dashboard/安全看板vben/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript',
    'typescript',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(c);
    } catch (_e) {
      // next
    }
  }
  throw new Error('未找到本机 typescript 模块');
}

const ts = loadTypeScript();
const repoRoot = process.env.R03_WORKTREE_ROOT
  ? path.resolve(process.env.R03_WORKTREE_ROOT)
  : path.resolve(__dirname, '..', '..');
const mpInner = path.join(repoRoot, 'miniprogram', 'miniprogram');
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r04-t0a-contract-build-'));

const FILES = [
  'utils/config.ts',
  'utils/session.ts',
  'utils/request.ts',
  'utils/api.ts',
  'utils/idempotency.ts',
  'api/mobileV1.ts',
  'api/client.ts',
  'pages/me/me.ts',
];

for (const rel of FILES) {
  const srcPath = path.join(mpInner, rel);
  const out = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      strict: true,
    },
    fileName: srcPath,
  }).outputText;
  const dest = path.join(buildDir, rel.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out, 'utf8');
}

function loadModules() {
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(buildDir)) delete require.cache[k];
  }
  return {
    session: require(path.join(buildDir, 'utils', 'session.js')),
    requestMod: require(path.join(buildDir, 'utils', 'request.js')),
    api: require(path.join(buildDir, 'utils', 'api.js')),
    idem: require(path.join(buildDir, 'utils', 'idempotency.js')),
    mv1: require(path.join(buildDir, 'api', 'mobileV1.js')),
    client: require(path.join(buildDir, 'api', 'client.js')),
  };
}

function clone(v) {
  return v === undefined || v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v));
}

function makeWxEnv() {
  const storage = new Map();
  const state = {
    requests: [],
    uploads: [],
    reLaunches: [],
    toasts: [],
    modals: [],
    currentRoutes: [{ route: 'pages/home/home' }],
  };

  function makeRec(kind, opts) {
    const rec = {
      kind,
      url: opts.url,
      method: opts.method || 'GET',
      header: Object.assign({}, opts.header || {}),
      data: opts.data,
      formData: opts.formData,
      filePath: opts.filePath,
      settled: false,
      respond(statusCode, body) {
        if (rec.settled) throw new Error('重复回调: ' + rec.url);
        rec.settled = true;
        const data = kind === 'upload' && typeof body !== 'string' ? JSON.stringify(body) : body;
        opts.success({ statusCode, data });
      },
      fail(err) {
        if (rec.settled) throw new Error('重复失败回调: ' + rec.url);
        rec.settled = true;
        opts.fail(err || { errMsg: 'request:fail network down' });
      },
    };
    return rec;
  }

  global.wx = {
    getStorageSync: (k) => (storage.has(k) ? clone(storage.get(k)) : ''),
    setStorageSync: (k, v) => { storage.set(k, clone(v)); },
    removeStorageSync: (k) => { storage.delete(k); },
    reLaunch: (opts) => {
      state.reLaunches.push(opts.url);
      if (typeof opts.complete === 'function') opts.complete();
    },
    switchTab: () => {},
    showToast: (opts) => { state.toasts.push(opts); },
    showLoading: () => {},
    hideLoading: () => {},
    showModal: (opts) => { state.modals.push(opts); },
    request: (opts) => {
      const rec = makeRec('request', opts);
      state.requests.push(rec);
      return { abort() {} };
    },
    uploadFile: (opts) => {
      const rec = makeRec('upload', opts);
      state.uploads.push(rec);
      return { abort() {} };
    },
  };
  global.getCurrentPages = () => state.currentRoutes.map((r) => ({ route: r.route }));
  let pageDef = null;
  global.Page = (cfg) => { pageDef = cfg; };
  delete require.cache[require.resolve(path.join(buildDir, 'pages', 'me', 'me.js'))];
  require(path.join(buildDir, 'pages', 'me', 'me.js'));
  delete global.Page;

  return {
    state,
    storage,
    apiCalls: () => state.requests.filter((r) => !r.url.endsWith('/api/wechat-auth/refresh')),
    refreshCalls: () => state.requests.filter((r) => r.url.endsWith('/api/wechat-auth/refresh')),
    makeMePage() {
      const inst = Object.assign({}, pageDef, {
        data: clone(pageDef.data),
        setData(patch) { Object.assign(this.data, patch); },
      });
      return inst;
    },
  };
}

async function tick(n = 4) {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
}

async function waitFor(cond, label, maxTicks = 80) {
  for (let i = 0; i < maxTicks; i++) {
    if (cond()) return;
    await tick(1);
  }
  throw new Error('等待超时: ' + label);
}

function loginAs(mods, overrides = {}) {
  return mods.session.saveHseSession(Object.assign({
    accessToken: 'AT_1',
    refreshToken: 'RT_1',
    expiresInSeconds: 7200,
    user: { id: 1, username: 'u1', realName: '张三', role: 'grid_inspector' },
    employee: { employee_code: 'E001', name: '张三', department: '安环管理部', position: '巡查员', grid_level: '三级网格长', role: '经理' },
    permissions: ['hse:mobile:patrol:view'],
  }, overrides));
}

/** 后端 /api/mobile/v1/me（server/routes/mobileV1Profile.js:45-65）真实返回结构：无 position/grid_level，department 取自 users.department */
function realMeDto(overrides = {}) {
  return Object.assign({
    user: { id: 1, username: 'u1', realName: '张三', role: 'admin' },
    employee: {
      employeeId: 88,
      employeeCode: 'E088',
      employeeName: '张三',
      department: '安全环保部',
      name: '张三',
      employee_code: 'E088',
    },
    appid: 'wx95fb0d2562b4e5a3',
    binding: { bound: true, boundAt: '2026-12-20T08:00:00.000Z' },
    personas: ['EMPLOYEE'],
    permissions: ['hse:mobile:patrol:view'],
    menus: [{ key: 'patrol', title: '网格巡查', path: '/pages/check/check' }],
  }, overrides);
}

const EXPECTED_KEYS = ['body', 'data', 'message', 'ok', 'status'];
const scenarios = [
  {
    id: 'T0A-01',
    title: 'WP-B/WP-E5 HTTP 200/201/204 均按 2xx 成功处理（201 附件与活动提交不误判失败），固定 5 键',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      const p1 = m.api.apiPost('/api/mobile/v1/attachments-meta', { a: 1 });
      assert.strictEqual(env.apiCalls().length, 1);
      env.apiCalls()[0].respond(201, { success: true, code: 0, message: '创建成功', data: { id: '11' } });
      const r1 = await p1;
      assert.strictEqual(r1.ok, true);
      assert.strictEqual(r1.status, 201);
      assert.deepStrictEqual(r1.data, { id: '11' });
      assert.deepStrictEqual(Object.keys(r1).sort(), EXPECTED_KEYS);

      const p2 = m.client.mobileApiPost('/api/mobile/v1/activities', { activityKind: 'monthly_training' });
      env.apiCalls()[1].respond(201, { success: true, code: 0, message: '提交成功', data: { id: 77, outboxEnqueued: true } });
      const r2 = await p2;
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(r2.status, 201);
      assert.strictEqual(r2.data.outboxEnqueued, true);

      const p3 = m.client.mobileApiGet('/api/mobile/v1/no-content');
      env.apiCalls()[2].respond(204, '');
      const r3 = await p3;
      assert.strictEqual(r3.ok, true);
      assert.strictEqual(r3.status, 204);
      assert.strictEqual(r3.data, undefined);
      assert.deepStrictEqual(Object.keys(r3).sort(), EXPECTED_KEYS);
    },
  },
  {
    id: 'T0A-02',
    title: 'WP-B 201/200 下 body.success===false 仍判业务失败，data 提取规则明确，errorCode/原始 body 完整保留',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      const p1 = m.api.apiPost('/api/mobile/v1/activities', { x: 1 });
      env.apiCalls()[0].respond(201, { success: false, code: 409, errorCode: 'DUPLICATE_ACTIVITY', message: '重复提交', data: { existedId: 5 } });
      const r1 = await p1;
      assert.strictEqual(r1.ok, false);
      assert.strictEqual(r1.status, 201);
      assert.strictEqual(r1.message, '重复提交');
      assert.strictEqual(m.api.getApiErrorCode(r1), 'DUPLICATE_ACTIVITY');
      assert.deepStrictEqual(r1.data, { existedId: 5 });
      assert.strictEqual(r1.body.errorCode, 'DUPLICATE_ACTIVITY');

      // data: null / data: 0 原样保留，不回退成 body
      const pNull = m.client.mobileApiGet('/api/mobile/v1/null-data');
      env.apiCalls()[1].respond(200, { success: true, code: 0, data: null, message: 'ok' });
      const rNull = await pNull;
      assert.strictEqual(rNull.data, null);

      const pZero = m.client.mobileApiGet('/api/mobile/v1/zero-data');
      env.apiCalls()[2].respond(200, { success: true, code: 0, data: 0 });
      assert.strictEqual((await pZero).data, 0);

      // 旧平铺响应（无 data 字段）：data === undefined，原始字段保留在 body
      const pFlat = m.api.apiGet('/api/mobile/patrol/meta');
      env.apiCalls()[3].respond(200, { success: true, violation_types: ['未戴安全帽'], count: 1 });
      const rFlat = await pFlat;
      assert.strictEqual(rFlat.ok, true);
      assert.strictEqual(rFlat.data, undefined);
      assert.deepStrictEqual(rFlat.body.violation_types, ['未戴安全帽']);

      // message 缺失时不拿 code 数字充当文案
      const pNoMsg = m.api.apiGet('/api/mobile/v1/no-msg');
      env.apiCalls()[4].respond(500, { success: false, code: 500 });
      const rNoMsg = await pNoMsg;
      assert.strictEqual(rNoMsg.message, '请求失败（HTTP 500）');
      assert.strictEqual(m.api.getApiErrorCode(rNoMsg), 500);
    },
  },
  {
    id: 'T0A-03',
    title: 'WP-B HTTP 400 / 409 / 422 全部返回 ok:false 与原状态码，保留 errorCode/业务 message，不触发刷新或登出',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m);
      const cases = [
        [400, 'BAD_REQUEST', '请求参数不合法', 'BAD_REQUEST'],
        [409, 'EMPLOYEE_MISMATCH', '员工信息不一致', 'EMPLOYEE_MISMATCH'],
        [422, 'INVALID_TOWN', '乡镇字段校验失败', 'INVALID_TOWN'],
      ];
      for (let i = 0; i < cases.length; i++) {
        const [status, errCode, msg] = cases[i];
        const p = m.client.mobileApiPost('/api/mobile/v1/activities', { seq: i });
        env.apiCalls()[i].respond(status, { success: false, code: status, errorCode: errCode, message: msg });
        const r = await p;
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.status, status);
        assert.strictEqual(r.message, msg);
        assert.strictEqual(m.api.getApiErrorCode(r), errCode);
        assert.strictEqual(r.body.errorCode, errCode);
        assert.deepStrictEqual(Object.keys(r).sort(), EXPECTED_KEYS);
      }
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(m.session.getSession().sessionId, s.sessionId);
      assert.strictEqual(env.state.reLaunches.length, 0);
    },
  },
  {
    id: 'T0A-04',
    title: 'WP-B HTTP 403 权限拒绝返回 403 与 FORBIDDEN，不刷新、不清会话、不跳登录',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m, { permissions: [] });
      const p = m.client.mobileApiPost('/api/mobile/v1/activities', { activityKind: 'monthly_training' });
      env.apiCalls()[0].respond(403, { success: false, code: 403, errorCode: 'FORBIDDEN', message: '无权提交活动批次' });
      const r = await p;
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.message, '无权提交活动批次');
      assert.strictEqual(m.api.getApiErrorCode(r), 'FORBIDDEN');
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(m.session.getSession().sessionId, s.sessionId);
      assert.strictEqual(env.state.reLaunches.length, 0);
    },
  },
  {
    id: 'T0A-05',
    title: 'WP-B HTTP 401（v1）：单飞刷新一次后最多重试一次，重试仍 401 停止且返回 401（不无限重试）',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const p = m.client.mobileApiGet('/api/mobile/v1/me');
      assert.strictEqual(env.apiCalls().length, 1);
      env.apiCalls()[0].respond(401, { success: false, message: 'token expired' });
      await waitFor(() => env.refreshCalls().length === 1, '单飞刷新已发出');
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'AT_2', refreshToken: 'RT_2', expiresIn: 3600 } });
      await waitFor(() => env.apiCalls().length === 2, '已重试一次');
      assert.strictEqual(env.apiCalls()[1].header.Authorization, 'Bearer AT_2');
      env.apiCalls()[1].respond(401, { success: false, message: 'still unauthorized' });
      const r = await p;
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, 401);
      await tick(10);
      assert.strictEqual(env.refreshCalls().length, 1, '全程只能有 1 次刷新');
      assert.strictEqual(env.apiCalls().length, 2, '业务请求最多重试 1 次');
    },
  },
  {
    id: 'T0A-06',
    title: 'WP-E2 并发多个 401 共享同一个刷新 Promise，刷新后各自只重试一次成功',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const ps = [
        m.client.mobileApiGet('/api/mobile/v1/me'),
        m.client.mobileApiGet('/api/mobile/v1/menus'),
        m.client.mobileApiGet('/api/mobile/v1/activities/1'),
      ];
      assert.strictEqual(env.apiCalls().length, 3);
      env.apiCalls().forEach((c) => c.respond(401, { success: false, message: 'expired' }));
      await waitFor(() => env.refreshCalls().length === 1, '并发只发出 1 次刷新');
      await tick(10);
      assert.strictEqual(env.refreshCalls().length, 1);
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'AT_NEW', refreshToken: 'RT_NEW', expiresIn: 3600 } });
      await waitFor(() => env.apiCalls().length === 6, '三个请求各重试一次');
      for (const c of env.apiCalls().slice(3)) {
        assert.strictEqual(c.header.Authorization, 'Bearer AT_NEW');
      }
      env.apiCalls().slice(3).forEach((c) => c.respond(200, { success: true, code: 0, data: { ok: 1 } }));
      const rs = await Promise.all(ps);
      assert.ok(rs.every((r) => r.ok && r.status === 200));
      assert.strictEqual(env.refreshCalls().length, 1);
      assert.strictEqual(m.session.getSession().token, 'AT_NEW');
    },
  },
  {
    id: 'T0A-07',
    title: 'WP-B 网络失败与超时：status=0、errorCode 进 body、固定 5 键',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      const p1 = m.client.mobileApiGet('/api/mobile/v1/me');
      env.apiCalls()[0].fail({ errMsg: 'request:fail timeout', isTimeout: true });
      const r1 = await p1;
      assert.strictEqual(r1.ok, false);
      assert.strictEqual(r1.status, 0);
      assert.strictEqual(r1.message, '请求超时，请检查网络后重试');
      assert.strictEqual(m.api.getApiErrorCode(r1), 'MP_REQUEST_TIMEOUT');
      assert.deepStrictEqual(Object.keys(r1).sort(), EXPECTED_KEYS);

      const p2 = m.client.mobileApiGet('/api/mobile/v1/me');
      env.apiCalls()[1].fail({ errMsg: 'request:fail errcode:-10087' });
      const r2 = await p2;
      assert.strictEqual(r2.ok, false);
      assert.strictEqual(r2.status, 0);
      assert.strictEqual(m.api.getApiErrorCode(r2), 'MP_NETWORK_ERROR');
      assert.deepStrictEqual(Object.keys(r2).sort(), EXPECTED_KEYS);
    },
  },
  {
    id: 'T0A-08',
    title: 'WP-A/WP-E1 公共业务入口拒绝一切旧 Worker 非 v1 路径/绝对 URL/路径穿越：零 wx.request、零 Token 外发',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { token: undefined, accessToken: 'TEST_ONLY_EXPRESS_JWT_SECRET_TOKEN' });
      const forbiddenLegacy = [
        '/api/mobile/me',
        '/api/mobile/summary',
        '/api/mobile/inbox',
        '/api/mobile/patrol/meta',
        '/api/mobile/upload',
        '/api/mobile',
        '/api/mobile/v1evil', // 非精确 /api/mobile/v1 边界，仍属旧 /api/mobile/* 命名空间
      ];
      for (const p of forbiddenLegacy) {
        const r = await m.client.mobileApiGet(p);
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.status, 0);
        assert.strictEqual(m.api.getApiErrorCode(r), m.client.LEGACY_WORKER_FORBIDDEN);
        const rPost = await m.client.mobileApiPost(p, { a: 1 });
        assert.strictEqual(rPost.ok, false);
        assert.strictEqual(m.api.getApiErrorCode(rPost), m.client.LEGACY_WORKER_FORBIDDEN);
      }
      const otherBad = [
        'https://old-worker.example.com/api/mobile/v1/me',
        '//evil.example.com/api/mobile/v1/me',
        '/api/mobile/v1/../me',
        '/api/hse/hazards',
        '/api/wechat-auth/unbind',
        '',
      ];
      for (const p of otherBad) {
        const r = await m.client.mobileApiGet(p);
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.status, 0);
        assert.strictEqual(m.api.getApiErrorCode(r), m.client.NON_V1_PATH_FORBIDDEN);
      }
      assert.strictEqual(env.state.requests.length, 0, '任何拒绝路径都不得发出 wx.request');
      assert.strictEqual(env.state.uploads.length, 0);

      // 正对照：合法 /api/mobile/v1/* 才携带 Express JWT 发往 API_BASE
      const pOk = m.client.mobileApiGet('/api/mobile/v1/me?full=1');
      assert.strictEqual(env.state.requests.length, 1);
      assert.strictEqual(env.state.requests[0].url, 'https://njbkxxhpt.cn/api/mobile/v1/me?full=1');
      assert.strictEqual(env.state.requests[0].header.Authorization, 'Bearer TEST_ONLY_EXPRESS_JWT_SECRET_TOKEN');
      env.state.requests[0].respond(200, { success: true, code: 0, data: {} });
      await pOk;
    },
  },
  {
    id: 'T0A-09',
    title: 'WP-A/附件契约 公共上传只走 /api/mobile/v1/attachments，401 刷新后最多重试 1 次且不无限循环',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      // 上传 201 成功
      const pOk = m.client.uploadMobileAttachment('wxfile://tmp/a.jpg', 'scene');
      assert.strictEqual(env.state.uploads.length, 1);
      assert.strictEqual(env.state.uploads[0].url, 'https://njbkxxhpt.cn/api/mobile/v1/attachments');
      assert.strictEqual(env.state.uploads[0].filePath, 'wxfile://tmp/a.jpg');
      assert.deepStrictEqual(env.state.uploads[0].formData, { slot: 'scene' });
      assert.strictEqual(env.state.uploads[0].header.Authorization, 'Bearer AT_1');
      env.state.uploads[0].respond(201, { success: true, code: 0, data: { attachmentId: '501', status: 'staging' }, message: '上传成功' });
      const rOk = await pOk;
      assert.strictEqual(rOk.ok, true);
      assert.strictEqual(rOk.status, 201);
      assert.strictEqual(rOk.data.attachmentId, '501');

      // 上传一直 401：第一次 401 → 刷新 → 重试一次 401 → 结束
      const p401 = m.client.uploadMobileAttachment('wxfile://tmp/b.jpg');
      env.state.uploads[1].respond(401, { success: false, message: 'expired' });
      await waitFor(() => env.refreshCalls().length === 1, '上传 401 触发一次刷新');
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'AT_UP2', refreshToken: 'RT_UP2', expiresIn: 3600 } });
      await waitFor(() => env.state.uploads.length === 3, '上传重试一次');
      assert.strictEqual(env.state.uploads[2].header.Authorization, 'Bearer AT_UP2');
      env.state.uploads[2].respond(401, { success: false, message: 'still unauthorized' });
      const r401 = await p401;
      assert.strictEqual(r401.ok, false);
      assert.strictEqual(r401.status, 401);
      await tick(10);
      assert.strictEqual(env.state.uploads.length, 3, '上传最多重试一次');
      assert.strictEqual(env.refreshCalls().length, 1, '上传仅触发一次刷新');
    },
  },
  {
    id: 'T0A-10',
    title: 'WP-E3 旧 /me 响应与迟到登出响应均不能覆盖/清除新登录会话',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const sA = loginAs(m);
      const meA = realMeDto();

      // 1) 请求在飞期间退出并登录 B
      const sB = loginAs(m, {
        accessToken: 'AT_B',
        refreshToken: 'RT_B',
        user: { id: 2, username: 'u2', realName: '李四', role: 'viewer' },
        employee: { employee_code: 'E002', name: '李四', department: 'B部门', position: 'B岗位', grid_level: '一级网格长', role: '班组长' },
        permissions: ['hse:mobile:hazard:view'],
      });
      assert.strictEqual(m.mv1.applyMeToSession(meA, sA.sessionId), false, '带旧 sessionId 的迟到 /me 必须被拒绝');
      assert.strictEqual(m.mv1.applyMeToSession(meA), false, 'user.id 不一致（me.user.id=1 vs current=2）也必须被拒绝');
      assert.strictEqual(m.session.getSession().sessionId, sB.sessionId);
      assert.strictEqual(m.session.getSession().employee.name, '李四');
      assert.deepStrictEqual(m.session.getSession().permissions, ['hse:mobile:hazard:view']);

      // 2) 登出请求在飞期间用户已重新登录 B，旧登出 200 迟到不得清掉 B 会话
      const logoutP = m.mv1.logoutWechat();
      const logoutCalls = env.apiCalls().filter((r) => r.url.endsWith('/api/auth/logout'));
      assert.strictEqual(logoutCalls.length, 1);
      loginAs(m, { accessToken: 'AT_B2', refreshToken: 'RT_B2', user: { id: 3, username: 'u3', realName: '王五', role: 'viewer' } });
      logoutCalls[0].respond(200, { success: true, code: 0, data: null, message: '登出成功' });
      const rLogout = await logoutP;
      assert.strictEqual(rLogout.revoked, true);
      assert.strictEqual(rLogout.localCleared, false, '会话已切换时 localCleared 必须为 false');
      assert.strictEqual(m.session.getSession().user.id, 3);
      assert.strictEqual(m.session.getSession().token, 'AT_B2');
    },
  },
  {
    id: 'T0A-11',
    title: 'WP-A6/WP-E4 退出调用服务端 /api/auth/logout 吊销（带 refreshToken、不跳刷新、不解绑），失败不伪装登出',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      // 成功吊销：服务端确认后本地会话才清除，且全程不调用 unbind
      const pOk = m.mv1.logoutWechat();
      const calls = env.apiCalls();
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(calls[0].url, 'https://njbkxxhpt.cn/api/auth/logout');
      assert.strictEqual(calls[0].method, 'POST');
      assert.strictEqual(calls[0].header.Authorization, 'Bearer AT_1');
      assert.deepStrictEqual(calls[0].data, { refreshToken: 'RT_1' });
      calls[0].respond(200, { success: true, code: 0, message: '登出成功', data: null });
      const rOk = await pOk;
      assert.strictEqual(rOk.ok, true);
      assert.strictEqual(rOk.revoked, true);
      assert.strictEqual(rOk.localCleared, true);
      assert.strictEqual(m.session.getSession(), null);
      assert.ok(!env.state.requests.some((r) => r.url.indexOf('/unbind') >= 0), '退出绝不调用解绑接口');
      assert.strictEqual(env.refreshCalls().length, 0);

      // 服务端 500：吊销失败不伪装成功，保留本地会话；401 时 skipAuthRetry 不触发刷新
      loginAs(m, { accessToken: 'AT_3', refreshToken: 'RT_3' });
      const p500 = m.mv1.logoutWechat();
      env.apiCalls().slice(-1)[0].respond(500, { success: false, message: '登出失败：服务端会话撤销失败，请重试' });
      const r500 = await p500;
      assert.strictEqual(r500.revoked, false);
      assert.strictEqual(r500.ok, false);
      assert.ok(m.session.getSession(), '服务端吊销失败时本地会话不得被清除');

      const p401 = m.mv1.logoutWechat();
      env.apiCalls().slice(-1)[0].respond(401, { success: false, message: 'unauthorized' });
      const r401 = await p401;
      assert.strictEqual(r401.revoked, false);
      assert.strictEqual(env.refreshCalls().length, 0, '登出自身 401 不触发 Token 刷新');
      assert.ok(m.session.getSession());

      // 页面级集成：pages/me/me.ts onLogout 成功跳登录，失败留在原页并提示
      m.session.clearSession();
      loginAs(m, { accessToken: 'AT_PAGE', refreshToken: 'RT_PAGE' });
      env.state.currentRoutes = [{ route: 'pages/me/me' }];
      const page = env.makeMePage();
      page.onLogout();
      assert.strictEqual(env.state.modals.length, 1);
      assert.ok(env.state.modals[0].content.indexOf('不会解除微信绑定') >= 0);
      env.state.modals[0].success({ confirm: true });
      const reloginCountBefore = env.state.reLaunches.length;
      const pageLogoutCall = env.apiCalls()[env.apiCalls().length - 1];
      assert.ok(pageLogoutCall.url.endsWith('/api/auth/logout'));
      pageLogoutCall.respond(500, { success: false, message: '登出失败：服务端会话撤销失败，请重试' });
      await tick(10);
      assert.strictEqual(env.state.reLaunches.length, reloginCountBefore, '吊销失败不跳登录页');
      assert.ok(env.state.toasts.some((t) => t.title.indexOf('撤销失败') >= 0), '页面 toast 展示后端失败文案');

      page.onLogout();
      env.state.modals[env.state.modals.length - 1].success({ confirm: true });
      const pageLogoutCall2 = env.apiCalls()[env.apiCalls().length - 1];
      pageLogoutCall2.respond(200, { success: true, code: 0, data: null, message: '登出成功' });
      await tick(10);
      assert.strictEqual(env.state.reLaunches[env.state.reLaunches.length - 1], '/pages/login/login');
      assert.strictEqual(m.session.getSession(), null);
    },
  },
  {
    id: 'T0A-12',
    title: 'WP-E6 同一表单重试（网络/500 失败后再次提交）复用同一个幂等键 clientRequestId',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const scope = 'pages/hazard/form:draft-1720000000000';
      const k1 = m.idem.getFormIdempotencyKey(scope);
      const k2 = m.idem.getFormIdempotencyKey(scope);
      assert.strictEqual(k1, k2, '同一 formScope 多次获取必须返回同一个键');
      assert.match(k1, /^[A-Za-z0-9_-]{8,64}$/, '幂等键格式满足 8~64 位 [A-Za-z0-9_-]');

      const payload = { activityKind: 'monthly_training', title: '培训' };
      const pTry1 = m.client.mobileApiPost('/api/mobile/v1/activities', Object.assign({ clientRequestId: k1 }, payload));
      env.apiCalls()[0].respond(500, { success: false, code: 500, message: '服务暂不可用' });
      const rTry1 = await pTry1;
      assert.strictEqual(rTry1.ok, false);
      // 业务失败不自动换键
      assert.strictEqual(m.idem.getFormIdempotencyKey(scope), k1);

      const pTry2 = m.client.mobileApiPost('/api/mobile/v1/activities', Object.assign({ clientRequestId: m.idem.getFormIdempotencyKey(scope) }, payload));
      env.apiCalls()[1].respond(201, { success: true, code: 0, data: { id: 1, idempotentReplay: false }, message: '提交成功' });
      const rTry2 = await pTry2;
      assert.strictEqual(rTry2.ok, true);
      assert.strictEqual(env.apiCalls()[0].data.clientRequestId, env.apiCalls()[1].data.clientRequestId, '两次实际上网请求携带同一 clientRequestId');

      // 仅确认成功后清理，新表单实例换用新键；不同 scope / 不同会话键不同
      m.idem.clearFormIdempotencyKey(scope);
      const kAfter = m.idem.getFormIdempotencyKey(scope);
      assert.notStrictEqual(kAfter, k1, '成功清理后新表单生成新键');
      const kOtherScope = m.idem.getFormIdempotencyKey('pages/hazard/form:draft-other');
      assert.notStrictEqual(kOtherScope, kAfter);

      // 也支持通过 idempotencyKey 选项自动注入 clientRequestId
      const keyOpt = m.idem.getFormIdempotencyKey('pages/training/form:t1');
      const pOpt = m.client.mobileApiPost('/api/mobile/v1/activities', payload, { idempotencyKey: keyOpt });
      assert.strictEqual(env.apiCalls()[2].data.clientRequestId, keyOpt);
      env.apiCalls()[2].respond(201, { success: true, code: 0, data: {} });
      await pOpt;
    },
  },
  {
    id: 'T0A-13',
    title: 'WP-C/WP-E7 真实 /me DTO（无 position/grid_level）不清空中文岗位、部门、网格等级、中文业务角色',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const prev = {
        employee_code: 'E001',
        name: '张三',
        department: '安环管理部',
        position: '乡镇作业中心经理',
        grid_level: '二级网格长',
        role: '公司管理',
        phone: '13800001111',
        superior: '王总',
        env: 'test',
      };
      loginAs(m, { employee: prev });

      const meDto = realMeDto({
        user: { id: 1, username: 'u1', realName: '张三', role: 'admin' },
        employee: {
          employeeId: 88,
          employeeCode: 'E001',
          employeeName: '张三',
          department: '', // 后端 users.department 为空时不得清空本地部门
          name: '张三',
          employee_code: 'E001',
        },
      });
      const mapped = m.mv1.mapMeToEmployee(meDto, prev);
      assert.strictEqual(mapped.position, '乡镇作业中心经理');
      assert.strictEqual(mapped.grid_level, '二级网格长');
      assert.strictEqual(mapped.department, '安环管理部');
      assert.strictEqual(mapped.role, '公司管理', '中文业务角色不得被英文 user.role=admin 覆盖');
      assert.strictEqual(mapped.systemRole, 'admin', '英文系统角色码单独存 systemRole');
      assert.strictEqual(mapped.phone, '13800001111');
      assert.strictEqual(mapped.superior, '王总');
      assert.strictEqual(mapped.env, 'test');

      assert.strictEqual(m.mv1.applyMeToSession(meDto), true);
      const savedEmp = m.session.getSession().employee;
      assert.strictEqual(savedEmp.position, '乡镇作业中心经理');
      assert.strictEqual(savedEmp.grid_level, '二级网格长');
      assert.strictEqual(savedEmp.role, '公司管理');
      assert.strictEqual(savedEmp.systemRole, 'admin');
      assert.strictEqual(m.session.getSession().user.role, 'admin');

      // 后端若显式下发非空 position/grid_level/department 则正常更新，仍不覆盖中文角色
      const meDto2 = realMeDto({
        employee: Object.assign({}, meDto.employee, { department: '安环管理部', position: '安全总监', grid_level: '一级网格长' }),
      });
      assert.strictEqual(m.mv1.applyMeToSession(meDto2), true);
      const savedEmp2 = m.session.getSession().employee;
      assert.strictEqual(savedEmp2.position, '安全总监');
      assert.strictEqual(savedEmp2.grid_level, '一级网格长');
      assert.strictEqual(savedEmp2.department, '安环管理部');
      assert.strictEqual(savedEmp2.role, '公司管理');
    },
  },
  {
    id: 'T0A-14',
    title: 'WP-C/WP-E8 前端绝不按中文角色/岗位推断权限，权限只接受后端 permissions 数组',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { employee: { employee_code: 'E1', name: '张三', department: '公司', position: '总经理', grid_level: '总网格长', role: '公司管理' } });
      const meDto = realMeDto({
        user: { id: 1, username: 'u1', realName: '张三', role: 'grid_inspector' },
        permissions: [], // 后端权限为空
      });
      assert.strictEqual(m.mv1.applyMeToSession(meDto), true);
      assert.deepStrictEqual(m.session.getSession().permissions, []);
      assert.strictEqual(m.mv1.hasAnyPerm(m.session.getSession().permissions, ['hse:mobile:patrol:submit']), false);

      meDto.permissions = ['hse:mobile:hazard:view'];
      m.mv1.applyMeToSession(meDto);
      assert.deepStrictEqual(m.session.getSession().permissions, ['hse:mobile:hazard:view']);
    },
  },
  {
    id: 'T0A-15',
    title: 'WP-A unbindWechat（解绑微信）与 logoutWechat（退出登录）边界清晰分离',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const pUnbindBad = m.mv1.unbindWechat({ password: 'TEST_ONLY_Aa1!ab8202d22ef6c2f6' });
      const call = env.apiCalls()[0];
      assert.ok(call.url.endsWith('/api/wechat-auth/unbind'));
      call.respond(401, { success: false, errorCode: 'BAD_CREDENTIALS', message: '密码错误' });
      const rBad = await pUnbindBad;
      assert.strictEqual(rBad.success, false);
      assert.ok(m.session.getSession(), '解绑密码输错返回 401 时不得误清会话');
      assert.strictEqual(env.refreshCalls().length, 0, '解绑密码 401 不触发 Token 刷新');

      const pUnbindOk = m.mv1.unbindWechat({ password: 'TEST_ONLY_Aa1!f2d28e9b573ac704', refreshToken: 'RT_1' });
      env.apiCalls()[1].respond(200, { success: true, code: 0, data: { unbound: true }, message: '已解绑' });
      const rOk = await pUnbindOk;
      assert.strictEqual(rOk.success, true);
      assert.strictEqual(m.session.getSession(), null);
    },
  },
];

(async () => {
  const watchdog = setTimeout(() => {
    console.error('FATAL: T0A 离线测试超时（存在未结束 Promise）');
    process.exit(1);
  }, 30000);

  const results = [];
  console.log('HSE-R04-T0A 小程序公共契约与安全离线测试（零真实网络）');
  console.log('代码来源 worktree: ' + repoRoot);
  console.log('场景数: ' + scenarios.length);
  for (const sc of scenarios) {
    try {
      await sc.run();
      results.push({ id: sc.id, title: sc.title, pass: true });
      console.log('PASS ' + sc.id + ' ' + sc.title);
    } catch (e) {
      results.push({ id: sc.id, title: sc.title, pass: false, error: String((e && e.stack) || e) });
      console.log('FAIL ' + sc.id + ' ' + sc.title);
      console.log('  原因: ' + String((e && e.stack) || e));
    } finally {
      delete global.wx;
      delete global.getCurrentPages;
      delete global.Page;
      await tick(5);
    }
  }
  clearTimeout(watchdog);
  try {
    fs.rmSync(buildDir, { recursive: true, force: true });
  } catch (_e) { /* 忽略临时目录清理失败 */ }

  const failed = results.filter((r) => !r.pass);
  const summary = { total: results.length, passed: results.length - failed.length, failed: failed.length, results };
  fs.writeFileSync(path.join(os.tmpdir(), 'r04-t0a-offline-results.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('SUMMARY T0A-OFFLINE: total=' + summary.total + ' passed=' + summary.passed + ' failed=' + summary.failed);
  if (failed.length > 0) process.exitCode = 1;
})();
