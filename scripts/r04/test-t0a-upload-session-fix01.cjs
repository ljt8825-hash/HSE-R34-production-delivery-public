/**
 * HSE-R04-T0A-FIX01 uploadMobileAttachment 401 会话竞态与附件回归测试（全离线 mock，零真实网络）。
 *
 * 直接 transpile 并执行目标 worktree 真实 TS 源码（utils/{config,session,request,api}.ts 与 api/client.ts）。
 * 通过环境变量 R03_WORKTREE_ROOT 指定被测代码根目录，便于对修复前基线（db431a18）做对照测试证明测试敏感性。
 *
 * 覆盖 FIX01 任务书 8 条修复要求、并发单飞、账号切换、刷新成功/失败在飞切换、重试期间二次轮换，以及非 401/网络/空会话附件回归。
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
    try { return require(c); } catch (_e) { /* next */ }
  }
  throw new Error('未找到 typescript 模块');
}

const ts = loadTypeScript();
const repoRoot = process.env.R03_WORKTREE_ROOT
  ? path.resolve(process.env.R03_WORKTREE_ROOT)
  : path.resolve(__dirname, '..', '..');
const mpInner = path.join(repoRoot, 'miniprogram', 'miniprogram');
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r04-t0a-fix01-upload-'));

const FILES = [
  'utils/config.ts',
  'utils/session.ts',
  'utils/request.ts',
  'utils/api.ts',
  'api/client.ts',
];

for (const rel of FILES) {
  const srcPath = path.join(mpInner, rel);
  const out = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, strict: true },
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
    client: require(path.join(buildDir, 'api', 'client.js')),
  };
}

function clone(v) {
  return v === undefined || v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v));
}

function makeWxEnv(currentRoutes = [{ route: 'pages/home/home' }]) {
  const storage = new Map();
  const state = { uploads: [], requests: [], reLaunches: [], toasts: [], currentRoutes };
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
    request: (opts) => { const r = makeRec('request', opts); state.requests.push(r); return { abort() {} }; },
    uploadFile: (opts) => { const r = makeRec('upload', opts); state.uploads.push(r); return { abort() {} }; },
  };
  global.getCurrentPages = () => state.currentRoutes.map((r) => ({ route: r.route }));
  return {
    state,
    uploadCalls: () => state.uploads,
    apiCalls: () => state.requests.filter((r) => !r.url.endsWith('/api/wechat-auth/refresh')),
    refreshCalls: () => state.requests.filter((r) => r.url.endsWith('/api/wechat-auth/refresh')),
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

function loginAs(m, overrides = {}) {
  return m.session.saveHseSession(Object.assign({
    accessToken: 'TEST_ONLY_AT_1',
    refreshToken: 'TEST_ONLY_RT_1',
    expiresInSeconds: 7200,
    user: { id: 1, username: 'u1', realName: '张三', role: 'grid_inspector' },
    employee: { employee_code: 'E1', name: '张三', department: '安环管理部', position: '巡查员', grid_level: '三级网格长' },
    permissions: ['hse:mobile:patrol:submit'],
  }, overrides));
}

const scenarios = [
  {
    id: 'F-01',
    title: '附件上传正常 201 返回 ok=true，201+success:false 仍业务失败且透传 errorCode，全程不触发刷新',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const p1 = m.client.uploadMobileAttachment('wxfile://a.jpg', 'scene');
      assert.strictEqual(env.state.uploads[0].url, 'https://njbkxxhpt.cn/api/mobile/v1/attachments');
      assert.deepStrictEqual(env.state.uploads[0].formData, { slot: 'scene' });
      env.state.uploads[0].respond(201, { success: true, code: 0, data: { attachmentId: '9001' } });
      const r1 = await p1;
      assert.strictEqual(r1.ok, true);
      assert.strictEqual(r1.status, 201);
      assert.strictEqual(r1.data.attachmentId, '9001');

      const p2 = m.client.uploadMobileAttachment('wxfile://b.jpg');
      env.state.uploads[1].respond(201, { success: false, code: 409, errorCode: 'ATTACHMENT_INVALID_STATE', message: '状态异常' });
      const r2 = await p2;
      assert.strictEqual(r2.ok, false);
      assert.strictEqual(r2.status, 201);
      assert.strictEqual(m.api.getApiErrorCode(r2), 'ATTACHMENT_INVALID_STATE');
      assert.strictEqual(env.refreshCalls().length, 0);
    },
  },
  {
    id: 'F-02',
    title: '规则4：同会话 Token 已被并发真实刷新轮换时，上传旧 Token 401 后直接复用当前 Token 重试，不重复刷新',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const upP = m.client.uploadMobileAttachment('wxfile://race.jpg');
      assert.strictEqual(env.uploadCalls().length, 1);
      assert.strictEqual(env.uploadCalls()[0].header.Authorization, 'Bearer AT_1');

      // 并发普通业务请求真实触发一次单飞刷新，轮换 token 到 AT_2
      const reqP = m.requestMod.request('/api/mobile/v1/me');
      assert.strictEqual(env.apiCalls().length, 1);
      env.apiCalls()[0].respond(401, { success: false, message: 'expired' });
      await waitFor(() => env.refreshCalls().length === 1, '并发业务请求已发出刷新');
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'TEST_ONLY_AT_2', refreshToken: 'TEST_ONLY_RT_2', expiresIn: 3600 } });
      await waitFor(() => env.apiCalls().length === 2, '普通请求已用 AT_2 重试');
      assert.strictEqual(env.apiCalls()[1].header.Authorization, 'Bearer AT_2');
      env.apiCalls()[1].respond(200, { success: true, code: 0, data: { ok: 1 } });
      await reqP;

      // 此刻上传才返回 401（针对旧 token AT_1）
      env.uploadCalls()[0].respond(401, { success: false, message: 'expired' });
      await waitFor(() => env.uploadCalls().length === 2, '上传用新 Token 重试');
      assert.strictEqual(env.uploadCalls()[1].header.Authorization, 'Bearer AT_2');
      env.uploadCalls()[1].respond(201, { success: true, code: 0, data: { attachmentId: '9002' } });
      const r = await upP;
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.status, 201);
      assert.strictEqual(env.refreshCalls().length, 1, '同会话 Token 已轮换，绝不能再发起第二次刷新');
    },
  },
  {
    id: 'F-03',
    title: '规则4：上传在飞期间同会话 Token 外部更新为 AT_EXT，收到 401 后零刷新直接带当前 Token 重试',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const upP = m.client.uploadMobileAttachment('wxfile://ext.jpg');
      m.session.patchSession({ token: 'TEST_ONLY_AT_EXT', refreshToken: 'TEST_ONLY_RT_EXT' });
      env.uploadCalls()[0].respond(401, { success: false, message: 'expired' });
      await waitFor(() => env.uploadCalls().length === 2, '上传已用当前新 Token 重试');
      assert.strictEqual(env.uploadCalls()[1].header.Authorization, 'Bearer AT_EXT');
      assert.strictEqual(env.refreshCalls().length, 0, 'Token 已变化不得发起刷新');
      env.uploadCalls()[1].respond(201, { success: true, code: 0, data: { attachmentId: '9003' } });
      const r = await upP;
      assert.strictEqual(r.ok, true);
    },
  },
  {
    id: 'F-04',
    title: '规则2/3：上传在飞期间用户退出登录（session 清空），迟到 401 不刷新、不重试、不重复 reLaunch',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);
      const upP = m.client.uploadMobileAttachment('wxfile://logout.jpg');
      m.session.clearSession();
      env.uploadCalls()[0].respond(401, { success: false, message: 'expired' });
      const r = await upP;
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, 401);
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(env.uploadCalls().length, 1, '退出后不得重试上传');
      assert.strictEqual(env.state.reLaunches.length, 0, '已退出且无会话，不得额外触发跳登录');
      assert.strictEqual(m.session.getSession(), null);
    },
  },
  {
    id: 'F-05',
    title: '规则2/3：旧账号 A 上传在飞期间换账号登录 B，迟到 401 绝不拿 B 的 refreshToken 刷新或误清 B',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const sA = loginAs(m, { accessToken: 'TEST_ONLY_AT_A', refreshToken: 'TEST_ONLY_RT_A', user: { id: 1, username: 'ua', realName: '甲', role: 'grid_inspector' } });
      const upP = m.client.uploadMobileAttachment('wxfile://a-old.jpg');
      assert.strictEqual(env.uploadCalls()[0].header.Authorization, 'Bearer AT_A');
      // 切换账号 B（新 sessionId、新 refreshToken）
      const sB = loginAs(m, { accessToken: 'TEST_ONLY_AT_B', refreshToken: 'TEST_ONLY_RT_B', user: { id: 2, username: 'ub', realName: '乙', role: 'viewer' } });
      assert.notStrictEqual(sA.sessionId, sB.sessionId);

      env.uploadCalls()[0].respond(401, { success: false, message: 'old token rejected' });
      await tick(10);
      assert.strictEqual(env.refreshCalls().length, 0, '旧会话 401 绝不允许触发当前新账号 B 的 refreshToken 刷新');
      const r = await upP;
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, 401);
      assert.strictEqual(env.uploadCalls().length, 1, '旧会话 401 不得拿 B 的身份重试上传');
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, sB.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_B');
      assert.strictEqual(now.refreshToken, 'TEST_ONLY_RT_B');
      assert.strictEqual(env.state.reLaunches.length, 0, '不得把 B 踢回登录页');
    },
  },
  {
    id: 'F-06',
    title: '规则5/7：同一会话 Token 未变且单飞刷新失败，仅清理该原失效会话并防抖跳一次登录，不重试上传',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m);
      const upP = m.client.uploadMobileAttachment('wxfile://expired.jpg');
      env.uploadCalls()[0].respond(401, { success: false, message: 'expired' });
      await waitFor(() => env.refreshCalls().length === 1, '同会话 Token 未变已发出单飞刷新');
      assert.deepStrictEqual(env.refreshCalls()[0].data, { refreshToken: 'TEST_ONLY_RT_1' }, '刷新必须使用原会话 refreshToken');
      // 刷新返回 401 失败
      env.refreshCalls()[0].respond(401, { success: false, message: 'refresh token invalid' });
      const r = await upP;
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.status, 401);
      assert.strictEqual(m.session.getSession(), null, '原会话确实失效且未切换时才清理');
      assert.deepStrictEqual(env.state.reLaunches, ['/pages/login/login']);
      assert.strictEqual(env.uploadCalls().length, 1, '刷新失败不得重试上传');
      assert.strictEqual(s.sessionId.length > 0, true);
    },
  },
  {
    id: 'F-07',
    title: '规则6/7：刷新在飞期间切换到新账号 B，旧刷新返回 401 失败也不得清理 B 或跳登录',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { accessToken: 'TEST_ONLY_AT_A', refreshToken: 'TEST_ONLY_RT_A' });
      const upP = m.client.uploadMobileAttachment('wxfile://f7.jpg');
      env.uploadCalls()[0].respond(401, { success: false });
      await waitFor(() => env.refreshCalls().length === 1, '已发出 A 的刷新');
      const sB = loginAs(m, { accessToken: 'TEST_ONLY_AT_B', refreshToken: 'TEST_ONLY_RT_B', user: { id: 2, username: 'ub', realName: '乙', role: 'viewer' } });

      env.refreshCalls()[0].respond(401, { success: false, message: 'A refresh rejected' });
      const r = await upP;
      assert.strictEqual(r.status, 401);
      assert.strictEqual(env.uploadCalls().length, 1);
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, sB.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_B');
      assert.strictEqual(now.refreshToken, 'TEST_ONLY_RT_B');
      assert.strictEqual(env.state.reLaunches.length, 0, '刷新失败迟到不得清理/跳转当前新会话 B');
    },
  },
  {
    id: 'F-08',
    title: '规则6：刷新在飞期间切换到 B，旧刷新迟到 200 新 Token 被丢弃，绝不覆盖 B 会话或用其重试',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { accessToken: 'TEST_ONLY_AT_A', refreshToken: 'TEST_ONLY_RT_A' });
      const upP = m.client.uploadMobileAttachment('wxfile://f8.jpg');
      env.uploadCalls()[0].respond(401, { success: false });
      await waitFor(() => env.refreshCalls().length === 1, '已发出 A 的刷新');
      const sB = loginAs(m, { accessToken: 'TEST_ONLY_AT_B', refreshToken: 'TEST_ONLY_RT_B', user: { id: 2, username: 'ub', realName: '乙', role: 'viewer' } });

      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'TEST_ONLY_AT_A_NEW', refreshToken: 'TEST_ONLY_RT_A_NEW', expiresIn: 3600 } });
      const r = await upP;
      assert.strictEqual(r.status, 401);
      assert.strictEqual(env.uploadCalls().length, 1, '会话已切换不得重试上传');
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, sB.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_B', 'B 的 accessToken 绝不被 A 的迟到刷新覆盖');
      assert.strictEqual(now.refreshToken, 'TEST_ONLY_RT_B');
      assert.strictEqual(env.state.reLaunches.length, 0);
    },
  },
  {
    id: 'F-09',
    title: '规则3/7：刷新成功重试上传在飞期间用户换登录 B，重试迟到 401 不得误清 B',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { accessToken: 'TEST_ONLY_AT_A', refreshToken: 'TEST_ONLY_RT_A' });
      const upP = m.client.uploadMobileAttachment('wxfile://f9.jpg');
      env.uploadCalls()[0].respond(401, { success: false });
      await waitFor(() => env.refreshCalls().length === 1, '已发出刷新');
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'TEST_ONLY_AT_2', refreshToken: 'TEST_ONLY_RT_2', expiresIn: 3600 } });
      await waitFor(() => env.uploadCalls().length === 2, '已用 AT_2 重试上传');
      assert.strictEqual(env.uploadCalls()[1].header.Authorization, 'Bearer AT_2');

      const sB = loginAs(m, { accessToken: 'TEST_ONLY_AT_B', refreshToken: 'TEST_ONLY_RT_B', user: { id: 3, username: 'uc', realName: '丙', role: 'viewer' } });
      env.uploadCalls()[1].respond(401, { success: false, message: 'retry rejected' });
      const r = await upP;
      assert.strictEqual(r.status, 401);
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, sB.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_B');
      assert.strictEqual(env.state.reLaunches.length, 0, '重试 401 迟到不得清理新登录会话 B');
    },
  },
  {
    id: 'F-10',
    title: '规则3/7：重试在飞期间同会话 Token 再次轮换为 AT_3，重试返回 401 不清当前已轮换会话',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m);
      const upP = m.client.uploadMobileAttachment('wxfile://f10.jpg');
      env.uploadCalls()[0].respond(401, { success: false });
      await waitFor(() => env.refreshCalls().length === 1, '已发出刷新');
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'TEST_ONLY_AT_2', refreshToken: 'TEST_ONLY_RT_2', expiresIn: 3600 } });
      await waitFor(() => env.uploadCalls().length === 2, '已用 AT_2 重试');
      // 重试尚未返回时，另一并发刷新把同一会话 Token 推进为 AT_3
      m.session.patchSession({ token: 'TEST_ONLY_AT_3', refreshToken: 'TEST_ONLY_RT_3' });
      env.uploadCalls()[1].respond(401, { success: false });
      const r = await upP;
      assert.strictEqual(r.status, 401);
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, s.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_3', 'Token 已再次变化，说明会话可能已恢复，不能误清');
      assert.strictEqual(env.state.reLaunches.length, 0);
    },
  },
  {
    id: 'F-11',
    title: '并发：两个附件上传同时 401 共享单次单飞刷新，随后各自用新 Token 重试成功且 sessionId 不变',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m);
      const p1 = m.client.uploadMobileAttachment('wxfile://p1.jpg', 'scene');
      const p2 = m.client.uploadMobileAttachment('wxfile://p2.jpg', 'rectify');
      assert.strictEqual(env.uploadCalls().length, 2);
      env.uploadCalls()[0].respond(401, { success: false });
      env.uploadCalls()[1].respond(401, { success: false });
      await waitFor(() => env.refreshCalls().length === 1, '两个并发上传共享一次刷新');
      await tick(10);
      assert.strictEqual(env.refreshCalls().length, 1);
      env.refreshCalls()[0].respond(200, { success: true, code: 0, data: { accessToken: 'TEST_ONLY_AT_C', refreshToken: 'TEST_ONLY_RT_C', expiresIn: 3600 } });
      await waitFor(() => env.uploadCalls().length === 4, '两个上传各重试一次');
      assert.strictEqual(env.uploadCalls()[2].header.Authorization, 'Bearer AT_C');
      assert.strictEqual(env.uploadCalls()[3].header.Authorization, 'Bearer AT_C');
      env.uploadCalls()[2].respond(201, { success: true, code: 0, data: { attachmentId: '101' } });
      env.uploadCalls()[3].respond(201, { success: true, code: 0, data: { attachmentId: '102' } });
      const [r1, r2] = await Promise.all([p1, p2]);
      assert.strictEqual(r1.ok, true);
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(r1.data.attachmentId, '101');
      assert.strictEqual(r2.data.attachmentId, '102');
      assert.strictEqual(env.refreshCalls().length, 1);
      assert.strictEqual(m.session.getSession().sessionId, s.sessionId);
      assert.strictEqual(m.session.getSession().token, 'TEST_ONLY_AT_C');
    },
  },
  {
    id: 'F-12',
    title: '并发混合：旧会话 A 上传迟到 401 与切换后 B 的新上传并行，A 不触发刷新也不影响 B 上传成功',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m, { accessToken: 'TEST_ONLY_AT_A', refreshToken: 'TEST_ONLY_RT_A' });
      const oldP = m.client.uploadMobileAttachment('wxfile://old-a.jpg');
      // 切换账号 B
      const sB = loginAs(m, { accessToken: 'TEST_ONLY_AT_B', refreshToken: 'TEST_ONLY_RT_B', user: { id: 2, username: 'ub', realName: '乙', role: 'viewer' } });
      const newP = m.client.uploadMobileAttachment('wxfile://new-b.jpg');
      assert.strictEqual(env.uploadCalls().length, 2);
      // B 的新上传先成功，A 的旧上传后返回 401
      env.uploadCalls()[1].respond(201, { success: true, code: 0, data: { attachmentId: 'B1' } });
      const newR = await newP;
      assert.strictEqual(newR.ok, true);
      env.uploadCalls()[0].respond(401, { success: false });
      const oldR = await oldP;
      assert.strictEqual(oldR.ok, false);
      assert.strictEqual(oldR.status, 401);
      assert.strictEqual(env.refreshCalls().length, 0);
      const now = m.session.getSession();
      assert.strictEqual(now.sessionId, sB.sessionId);
      assert.strictEqual(now.token, 'TEST_ONLY_AT_B');
    },
  },
  {
    id: 'F-13',
    title: '附件回归：HTTP 400 / 403 / 409 / 413 / 422 / 500 原样透传状态码、errorCode 和 message，不刷新不清会话',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      const s = loginAs(m);
      const rows = [
        [400, 'ATTACHMENT_INVALID_TYPE'],
        [403, 'ATTACHMENT_FORBIDDEN'],
        [409, 'EMPLOYEE_MISMATCH'],
        [413, 'ATTACHMENT_TOO_LARGE'],
        [422, 'INVALID_TOWN'],
        [500, 'INTERNAL_SERVER_ERROR'],
      ];
      for (let i = 0; i < rows.length; i++) {
        const [status, code] = rows[i];
        const p = m.client.uploadMobileAttachment('wxfile://err.jpg');
        env.uploadCalls()[i].respond(status, { success: false, code: status, errorCode: code, message: '错误-' + status });
        const r = await p;
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.status, status);
        assert.strictEqual(m.api.getApiErrorCode(r), code);
        assert.strictEqual(r.message, '错误-' + status);
      }
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(m.session.getSession().sessionId, s.sessionId);
      assert.strictEqual(env.state.reLaunches.length, 0);
    },
  },
  {
    id: 'F-14',
    title: '附件边界：超时/断网返回 status:0 对应错误码；无会话上传遇后端 401 不刷新、不跳登录直接返回 401',
    async run() {
      const env = makeWxEnv();
      const m = loadModules();
      loginAs(m);

      const pTimeout = m.client.uploadMobileAttachment('wxfile://t.jpg');
      env.uploadCalls()[0].fail({ errMsg: 'uploadFile:fail timeout', isTimeout: true });
      const rT = await pTimeout;
      assert.strictEqual(rT.ok, false);
      assert.strictEqual(rT.status, 0);
      assert.strictEqual(m.api.getApiErrorCode(rT), 'MP_REQUEST_TIMEOUT');

      const pNet = m.client.uploadMobileAttachment('wxfile://n.jpg');
      env.uploadCalls()[1].fail({ errMsg: 'uploadFile:fail net' });
      const rN = await pNet;
      assert.strictEqual(rN.status, 0);
      assert.strictEqual(m.api.getApiErrorCode(rN), 'MP_NETWORK_ERROR');

      // 无本地会话时上传不带 Authorization，后端返回 401：客户端不刷新不触发额外登录跳转
      m.session.clearSession();
      const reBefore = env.state.reLaunches.length;
      const pAnon = m.client.uploadMobileAttachment('wxfile://anon.jpg');
      assert.strictEqual(env.uploadCalls()[2].header.Authorization, undefined);
      env.uploadCalls()[2].respond(401, { success: false, code: 401, message: '未提供认证令牌' });
      const rAnon = await pAnon;
      assert.strictEqual(rAnon.ok, false);
      assert.strictEqual(rAnon.status, 401);
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(env.state.reLaunches.length, reBefore);
      assert.strictEqual(m.session.getSession(), null);
    },
  },
];

(async () => {
  const results = [];
  console.log('HSE-R04-T0A-FIX01 上传会话竞态与附件回归离线测试（零真实网络）');
  console.log('被测代码 worktree: ' + repoRoot);
  for (const sc of scenarios) {
    let scenarioTimer = null;
    try {
      await Promise.race([
        sc.run(),
        new Promise((_, reject) => {
          scenarioTimer = setTimeout(() => reject(new Error('单场景超时(3s)：存在未处理的请求回调或 Promise 悬挂')), 3000);
        }),
      ]);
      results.push({ id: sc.id, title: sc.title, pass: true });
      console.log('PASS ' + sc.id + ' ' + sc.title);
    } catch (e) {
      results.push({ id: sc.id, title: sc.title, pass: false, error: String((e && e.message) || e) });
      console.log('FAIL ' + sc.id + ' ' + sc.title + ' | ' + String((e && e.message) || e));
    } finally {
      if (scenarioTimer) clearTimeout(scenarioTimer);
      delete global.wx;
      delete global.getCurrentPages;
      await tick(5);
    }
  }
  try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch (_e) { /* ignore */ }
  const failed = results.filter((r) => !r.pass);
  const summary = { total: results.length, passed: results.length - failed.length, failed: failed.length, failedIds: failed.map((f) => f.id), results };
  fs.writeFileSync(path.join(os.tmpdir(), 'r04-t0a-fix01-offline-results.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('SUMMARY FIX01-OFFLINE: total=' + summary.total + ' passed=' + summary.passed + ' failed=' + summary.failed + (failed.length ? ' failedIds=' + summary.failedIds.join(',') : ''));
  if (failed.length > 0) process.exitCode = 1;
})();
