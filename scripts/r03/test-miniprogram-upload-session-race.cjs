'use strict';
/**
 * HSE-R03-CLOSURE-FIX01 WP-E（E2）：小程序上传期间会话切换竞争离线时序测试
 *
 * - 直接读取并编译本仓库 worktree 内真实的 utils/request.ts、utils/session.ts、utils/api.ts、utils/config.ts
 *   （typescript 使用本机已有依赖，不新增任何 npm 依赖，除 Node 内置模块外无第三方运行时依赖）。
 * - mock wx.request / wx.uploadFile / wx.getStorageSync / wx.reLaunch 全部为「手动控制回调时机」的 deferred 句柄，
 *   真实模拟「请求发出 → 未回调前执行登录/写新 token/退出/切账号 → 再触发旧请求迟到 401 回调」的时间交错。
 * - 不打印任何 token 值；任一场景失败设置 process.exitCode = 1。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

function loadTypeScript() {
  const candidates = [
    process.env.R03_TYPESCRIPT_PATH,
    'G:/hse-dashboard/安全看板vben/node_modules/.pnpm/typescript@5.9.3/node_modules/typescript',
    'typescript',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (e) {
      // try next candidate
    }
  }
  throw new Error('未找到本机已有 typescript 模块（可用 R03_TYPESCRIPT_PATH 指定路径）');
}

const ts = loadTypeScript();
const repoRoot = process.env.R03_WORKTREE_ROOT
  ? path.resolve(process.env.R03_WORKTREE_ROOT)
  : path.resolve(__dirname, '..', '..');
const mpInner = path.join(repoRoot, 'miniprogram', 'miniprogram');
const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r03-wpe-session-race-build-'));

function compileTs(relFromInner, outRel) {
  const srcPath = path.join(mpInner, relFromInner);
  const src = fs.readFileSync(srcPath, 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      strict: true,
    },
    fileName: srcPath,
  }).outputText;
  const dest = path.join(buildDir, outRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out, 'utf8');
}

compileTs('utils/config.ts', 'utils/config.js');
compileTs('utils/session.ts', 'utils/session.js');
compileTs('utils/request.ts', 'utils/request.js');
compileTs('utils/api.ts', 'utils/api.js');

function loadFreshModules() {
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(buildDir)) delete require.cache[key];
  }
  return {
    session: require(path.join(buildDir, 'utils', 'session.js')),
    requestMod: require(path.join(buildDir, 'utils', 'request.js')),
    api: require(path.join(buildDir, 'utils', 'api.js')),
  };
}

function cloneForStorage(value) {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  return JSON.parse(JSON.stringify(value));
}

function makeEmployee(code = 'E001', name = '张三') {
  return { employee_code: code, name, department: '安全部', position: '巡查员', grid_level: '网格' };
}

function makeWxEnv() {
  const storage = new Map();
  const state = {
    currentRoutes: [{ route: 'pages/hazard/form' }],
    reLaunchCalls: [],
    reLaunchUrls: [],
    requests: [],
    uploads: [],
    downloads: [],
  };

  function makeRecord(kind, opts) {
    const rec = {
      kind,
      url: opts.url,
      method: opts.method || (kind === 'upload' ? 'POST' : 'GET'),
      header: Object.assign({}, opts.header || {}),
      data: opts.data,
      timeout: opts.timeout,
      filePath: opts.filePath || null,
      settled: false,
      respond(res) {
        if (rec.settled) throw new Error('重复触发已完成回调: ' + rec.url);
        rec.settled = true;
        if (typeof opts.success === 'function') opts.success(res);
      },
      fail(err) {
        if (rec.settled) throw new Error('重复触发已完成回调: ' + rec.url);
        rec.settled = true;
        if (typeof opts.fail === 'function') opts.fail(err);
      },
    };
    return rec;
  }

  global.wx = {
    getStorageSync: (key) => (storage.has(key) ? cloneForStorage(storage.get(key)) : ''),
    setStorageSync: (key, value) => {
      storage.set(key, cloneForStorage(value));
    },
    removeStorageSync: (key) => {
      storage.delete(key);
    },
    reLaunch: (opts) => {
      state.reLaunchUrls.push(opts.url);
      state.reLaunchCalls.push(opts);
    },
    switchTab: () => {},
    showToast: () => {},
    showModal: () => {},
    request: (opts) => {
      const rec = makeRecord('request', opts);
      state.requests.push(rec);
      return { abort() { rec.fail({ errMsg: 'request:fail abort' }); } };
    },
    uploadFile: (opts) => {
      const rec = makeRecord('upload', opts);
      state.uploads.push(rec);
      return { abort() { rec.fail({ errMsg: 'uploadFile:fail abort' }); } };
    },
    downloadFile: (opts) => {
      const rec = makeRecord('download', opts);
      state.downloads.push(rec);
      return { abort() {} };
    },
  };
  global.getCurrentPages = () => state.currentRoutes.map((r) => ({ route: r.route }));

  return {
    state,
    storage,
    refreshCalls: () => state.requests.filter((r) => r.url.endsWith('/api/wechat-auth/refresh')),
    apiCalls: () => state.requests.filter((r) => !r.url.endsWith('/api/wechat-auth/refresh')),
    completeReLaunches() {
      const pending = state.reLaunchCalls.splice(0);
      for (const opts of pending) {
        const route = String(opts.url || '').replace(/^\//, '');
        state.currentRoutes = [{ route }];
        if (typeof opts.complete === 'function') opts.complete();
      }
    },
  };
}

function loginHse(mods, { token, refreshToken, userId = 1, username = 'zhangsan' } = {}) {
  return mods.session.saveHseSession({
    accessToken: token,
    refreshToken,
    expiresInSeconds: 7200,
    user: { id: userId, username, realName: username, role: 'user' },
    employee: makeEmployee('E' + userId, username),
    permissions: [],
    personas: [],
    menus: [],
  });
}

function observe(promise) {
  return Promise.resolve(promise).then(
    (value) => ({ fulfilled: true, value }),
    (error) => ({ fulfilled: false, error }),
  );
}

async function waitFor(cond, label) {
  for (let i = 0; i < 300; i++) {
    if (cond()) return;
    await Promise.resolve();
  }
  throw new Error('微任务推进后条件仍不满足: ' + label);
}

async function flushMicrotasks(turns = 20) {
  for (let i = 0; i < turns; i++) await Promise.resolve();
}

async function expectUploadRejected401(promise, label) {
  const out = await observe(promise);
  assert.strictEqual(out.fulfilled, false, label + '：应当 reject 而不是 resolve');
  assert(out.error instanceof Error, label + '：reject 原因应为 Error');
  assert.strictEqual(out.error.message, '登录态已失效', label + '：错误文案应保持登录态失效');
  assert.strictEqual(out.error.status, 401, label + '：错误 status 应为 401');
  return out.error;
}

const scenarios = [
  {
    id: 'E2-1',
    title: '开始无 Token 匿名上传在飞期间新登录产生 Token/sessionId，旧上传迟到 401 不清新会话、不借新身份重试、直接 reject 401',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();
      assert.strictEqual(mods.session.getSession(), null);

      const p = mods.requestMod.uploadPhoto('/tmp/anon-1.jpg');
      assert.strictEqual(env.state.uploads.length, 1);
      assert.strictEqual(env.state.uploads[0].header.Authorization, undefined, '匿名上传不得携带 Authorization');
      assert.strictEqual(env.state.uploads[0].url, 'https://njbkxxhpt.cn/api/mobile/upload');

      // 上传未回调前，用户在另一路径完成新登录（写入新 token + refreshToken + 新 sessionId）
      const sNew = loginHse(mods, { token: 'TEST_ONLY_AT_NEW_LOGIN_1', refreshToken: 'TEST_ONLY_RT_NEW_LOGIN_1', userId: 7, username: 'newuser' });
      assert(sNew.sessionId && typeof sNew.sessionId === 'string');

      // 再触发旧匿名上传的迟到 401 回调
      env.state.uploads[0].respond({ statusCode: 401, data: '{"success":false,"message":"unauthorized"}' });
      await expectUploadRejected401(p, 'E2-1');

      const after = mods.session.getSession();
      assert(after, '新登录会话不得被清除');
      assert.strictEqual(after.token, 'TEST_ONLY_AT_NEW_LOGIN_1');
      assert.strictEqual(after.refreshToken, 'TEST_ONLY_RT_NEW_LOGIN_1');
      assert.strictEqual(after.sessionId, sNew.sessionId);
      assert.strictEqual(after.user.id, 7);
      assert.strictEqual(env.state.uploads.length, 1, '不得拿新登录 token 重试旧匿名上传');
      assert.strictEqual(env.refreshCalls().length, 0, '匿名旧请求 401 不得触发刷新');
      assert.strictEqual(env.state.reLaunchUrls.length, 0, '不得误触发跳登录 reLaunch');

      // 补充：全程始终无会话的匿名 401 同样安静 reject，不清不跳
      const pAnon2 = mods.requestMod.uploadPhoto('/tmp/anon-2.jpg');
      mods.session.clearSession();
      env.state.uploads[1].respond({ statusCode: 401, data: '{}' });
      await expectUploadRejected401(pAnon2, 'E2-1b');
      assert.strictEqual(mods.session.getSession(), null);
      assert.strictEqual(env.state.reLaunchUrls.length, 0);
    },
  },
  {
    id: 'E2-2',
    title: '开始带 Token（sessionId=S1）在飞期间退出并切换账号/重新登录（新 sessionId=S2），旧迟到 401 不清 S2、不重放、不刷新',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();

      // 子情形 A：切到不同账号 B
      const sA = loginHse(mods, { token: 'TEST_ONLY_AT_USER_A', refreshToken: 'TEST_ONLY_RT_USER_A', userId: 1, username: 'userA' });
      const p = mods.requestMod.uploadPhoto('/tmp/user-a.jpg');
      assert.strictEqual(env.state.uploads[0].header.Authorization, 'Bearer AT_USER_A');

      mods.session.clearSession();
      const sB = loginHse(mods, { token: 'TEST_ONLY_AT_USER_B', refreshToken: 'TEST_ONLY_RT_USER_B', userId: 2, username: 'userB' });
      assert.notStrictEqual(sB.sessionId, sA.sessionId, '重新登录必须生成新的 sessionId');

      env.state.uploads[0].respond({ statusCode: 401, data: '{"message":"token expired"}' });
      await expectUploadRejected401(p, 'E2-2A');

      const afterB = mods.session.getSession();
      assert(afterB, '会话 B 不得被旧 401 清除');
      assert.strictEqual(afterB.token, 'TEST_ONLY_AT_USER_B');
      assert.strictEqual(afterB.refreshToken, 'TEST_ONLY_RT_USER_B');
      assert.strictEqual(afterB.sessionId, sB.sessionId);
      assert.strictEqual(afterB.user.username, 'userB');
      assert.strictEqual(env.state.uploads.length, 1, '旧上传不得拿账号 B 的 token 重放');
      assert.strictEqual(env.refreshCalls().length, 0, '会话已切换不得再触发旧会话刷新');
      assert.strictEqual(env.state.reLaunchUrls.length, 0);

      // 子情形 B：同一账号退出后重新登录（token 更新且 sessionId 也更新）同样受保护
      const sA2 = loginHse(mods, { token: 'TEST_ONLY_AT_USER_A_RELOGIN', refreshToken: 'TEST_ONLY_RT_USER_A_RELOGIN', userId: 1, username: 'userA' });
      assert.notStrictEqual(sA2.sessionId, afterB.sessionId);
      const pOldB = mods.requestMod.uploadPhoto('/tmp/user-b-old.jpg');
      const sA3 = loginHse(mods, { token: 'TEST_ONLY_AT_USER_A_RELOGIN2', refreshToken: 'TEST_ONLY_RT_USER_A_RELOGIN2', userId: 1, username: 'userA' });
      assert.notStrictEqual(sA3.sessionId, sA2.sessionId);
      env.state.uploads[1].respond({ statusCode: 401, data: '{}' });
      await expectUploadRejected401(pOldB, 'E2-2B');
      assert.strictEqual(mods.session.getSession().token, 'TEST_ONLY_AT_USER_A_RELOGIN2');
      assert.strictEqual(mods.session.getSession().sessionId, sA3.sessionId);
      assert.strictEqual(env.state.uploads.length, 2, '旧会话请求不得重放');
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(env.state.reLaunchUrls.length, 0);
    },
  },
  {
    id: 'E2-3',
    title: '(c) 同一 sessionId 内并发请求刷新 Token 后旧上传迟到 401：直接复用当前新 token 重试 1 次成功，不重复刷新、不清会话',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();
      const sA = loginHse(mods, { token: 'TEST_ONLY_AT_ROT_1', refreshToken: 'TEST_ONLY_RT_ROT_1' });

      // 并发业务请求先 401 并发起单飞刷新
      const pApi = mods.api.apiGet('/api/mobile/protected-data');
      assert.strictEqual(env.apiCalls().length, 1);
      env.apiCalls()[0].respond({ statusCode: 401, data: { message: 'expired' } });
      await waitFor(() => env.refreshCalls().length === 1, '单飞刷新已发出');

      // 上传与刷新同时在飞（上传携带旧 token）
      const pUp = mods.requestMod.uploadPhoto('/tmp/concurrent-refresh.jpg');
      assert.strictEqual(env.state.uploads.length, 1);
      assert.strictEqual(env.state.uploads[0].header.Authorization, 'Bearer AT_ROT_1');

      // 并发刷新先完成：轮换 accessToken，但 sessionId 必须保持不变
      env.refreshCalls()[0].respond({
        statusCode: 200,
        data: { success: true, data: { accessToken: 'TEST_ONLY_AT_ROT_2', refreshToken: 'TEST_ONLY_RT_ROT_2', expiresIn: 7200 } },
      });
      await waitFor(() => mods.session.getSession().token === 'TEST_ONLY_AT_ROT_2', '会话 token 已轮换为 AT_ROT_2');
      assert.strictEqual(mods.session.getSession().sessionId, sA.sessionId, '刷新 Token 必须保持 sessionId 不变');

      // 上传随后迟到 401 → 应当识别为「同一 sessionId 内 Token 已被并发刷新」，直接拿 AT_ROT_2 重试，不再刷新
      env.state.uploads[0].respond({ statusCode: 401, data: '{}' });
      await waitFor(() => env.state.uploads.length === 2, '上传已用新 token 重试一次');
      assert.strictEqual(env.state.uploads[1].header.Authorization, 'Bearer AT_ROT_2');
      env.state.uploads[1].respond({
        statusCode: 200,
        data: JSON.stringify({ success: true, file_token: 'ft_after_concurrent_refresh' }),
      });

      // 并发 apiGet 的迟到重试同样成功
      await waitFor(() => env.apiCalls().length === 2, 'apiGet 已用新 token 重试');
      assert.strictEqual(env.apiCalls()[1].header.Authorization, 'Bearer AT_ROT_2');
      env.apiCalls()[1].respond({ statusCode: 200, data: { success: true, data: { v: 1 } } });

      const upToken = await pUp;
      const apiRes = await pApi;
      assert.strictEqual(upToken, 'ft_after_concurrent_refresh');
      assert.strictEqual(apiRes.ok, true);
      assert.strictEqual(apiRes.status, 200);
      assert.strictEqual(env.refreshCalls().length, 1, '同一 sessionId 内已完成并发刷新，不得二次刷新');
      assert.strictEqual(env.state.uploads.length, 2, '上传总次数必须恰好为 2（初次 + 最多 1 次重试）');
      assert.strictEqual(mods.session.getSession().token, 'TEST_ONLY_AT_ROT_2');
      assert.strictEqual(mods.session.getSession().sessionId, sA.sessionId);
      assert.strictEqual(env.state.reLaunchUrls.length, 0);
    },
  },
  {
    id: 'E2-4',
    title: '(d) 同一 sessionId 内 401 单飞刷新成功后重试仍 401 且会话未变：清理该失效会话、并发只 reLaunch 一次、最多重试 1 次',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();
      const sA = loginHse(mods, { token: 'TEST_ONLY_AT_BAD_1', refreshToken: 'TEST_ONLY_RT_STILL_BAD' });

      // 两个并发上传共享同一次单飞刷新
      const p1 = observe(mods.requestMod.uploadPhoto('/tmp/bad-1.jpg'));
      const p2 = observe(mods.requestMod.uploadPhoto('/tmp/bad-2.jpg'));
      assert.strictEqual(env.state.uploads.length, 2);
      env.state.uploads[0].respond({ statusCode: 401, data: '{}' });
      env.state.uploads[1].respond({ statusCode: 401, data: '{}' });
      await waitFor(() => env.refreshCalls().length === 1, '两个上传共享一次刷新请求');

      // 刷新接口返回 200 新 token（sessionId 保持 S1），模拟“刷新接口签发成功但资源侧仍拒绝”
      env.refreshCalls()[0].respond({
        statusCode: 200,
        data: { success: true, data: { accessToken: 'TEST_ONLY_AT_BAD_2', refreshToken: 'TEST_ONLY_RT_BAD_2', expiresIn: 3600 } },
      });
      await waitFor(() => env.state.uploads.length === 4, '两个上传各重试 1 次');
      assert.strictEqual(env.state.uploads[2].header.Authorization, 'Bearer AT_BAD_2');
      assert.strictEqual(env.state.uploads[3].header.Authorization, 'Bearer AT_BAD_2');
      assert.strictEqual(mods.session.getSession().sessionId, sA.sessionId);

      // 重试仍 401（此时用户尚未切走，仍是同一 sessionId、同一 retryToken）
      env.state.uploads[2].respond({ statusCode: 401, data: '{}' });
      env.state.uploads[3].respond({ statusCode: 401, data: '{}' });

      const [o1, o2] = await Promise.all([p1, p2]);
      assert.strictEqual(o1.fulfilled, false);
      assert.strictEqual(o2.fulfilled, false);
      assert.strictEqual(o1.error.status, 401);
      assert.strictEqual(o2.error.status, 401);
      assert.strictEqual(mods.session.getSession(), null, '确认同一 sessionId 重试仍 401 后必须清理失效会话');
      assert.strictEqual(env.state.uploads.length, 4, '每个上传严格最多重试 1 次（共 4 次底层上传，绝不死循环）');
      assert.strictEqual(env.refreshCalls().length, 1, '重试 401 后不得再次循环刷新');

      env.completeReLaunches();
      await flushMicrotasks();
      assert.strictEqual(env.state.reLaunchUrls.length, 1, '并发 401 清理会话后跳登录必须去重，只 reLaunch 一次');
      assert.strictEqual(env.state.reLaunchUrls[0], '/pages/login/login');

      // 已处于登录页时再有残留失效会话 401：清理但绝不重复 reLaunch
      env.state.currentRoutes = [{ route: 'pages/login/login' }];
      mods.session.saveSession('TEST_ONLY_AT_RESIDUAL_NO_RT', 3600, makeEmployee(), false);
      const pStale = mods.requestMod.request('/api/mobile/still-stale');
      const staleCall = env.state.requests[env.state.requests.length - 1];
      staleCall.respond({ statusCode: 401, data: {} });
      const rLoginPage = await pStale;
      assert.strictEqual(rLoginPage.status, 401);
      assert.strictEqual(mods.session.getSession(), null);
      assert.strictEqual(env.state.reLaunchUrls.length, 1, '登录页内不得重复 reLaunch');
    },
  },
  {
    id: 'E2-5',
    title: '(e) 上传/请求在飞期间用户主动退出登录（session 清空）：保持无会话、不重试、不报错循环、不重复 reLaunch',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();

      // 子情形 A：用户走「退出登录」按钮标准流程 clearSession() + goLogin()（me.ts onLogout 同款）
      env.state.currentRoutes = [{ route: 'pages/me/me' }];
      loginHse(mods, { token: 'TEST_ONLY_AT_LOGOUT_A', refreshToken: 'TEST_ONLY_RT_LOGOUT_A' });
      const pUp = observe(mods.requestMod.uploadPhoto('/tmp/logout-a.jpg'));
      const pApi = observe(mods.api.apiGet('/api/mobile/me'));
      assert.strictEqual(env.state.uploads.length, 1);
      assert.strictEqual(env.apiCalls().length, 1);

      mods.session.clearSession();
      mods.session.goLogin(); // 主动退出的唯一一次 reLaunch
      assert.strictEqual(env.state.reLaunchUrls.length, 1);
      assert.strictEqual(mods.session.getSession(), null);

      // 退出后才收到旧请求的迟到 401
      env.state.uploads[0].respond({ statusCode: 401, data: '{}' });
      env.apiCalls()[0].respond({ statusCode: 401, data: { message: 'unauthorized' } });
      const [oUp, oApi] = await Promise.all([pUp, pApi]);

      assert.strictEqual(oUp.fulfilled, false);
      assert.strictEqual(oUp.error.status, 401);
      assert.strictEqual(oUp.error.message, '登录态已失效');
      assert.strictEqual(oApi.fulfilled, true);
      assert.strictEqual(oApi.value.ok, false);
      assert.strictEqual(oApi.value.status, 401);

      env.completeReLaunches(); // 完成第一次 reLaunch 跳转到登录页
      await flushMicrotasks();
      assert.strictEqual(mods.session.getSession(), null, '退出后必须保持无会话');
      assert.strictEqual(env.state.uploads.length, 1, '退出后旧上传不得重试');
      assert.strictEqual(env.apiCalls().length, 1, '退出后旧普通请求不得重试');
      assert.strictEqual(env.refreshCalls().length, 0, '退出后不得触发刷新');
      assert.strictEqual(env.state.reLaunchUrls.length, 1, '除用户主动退出的一次跳转外不得有任何追加 reLaunch');

      // 子情形 B：仅 clearSession（如解绑/权限变更清会话），尚未跳转且不在登录页 → 也不追加 reLaunch、保持无会话
      loginHse(mods, { token: 'TEST_ONLY_AT_LOGOUT_B', refreshToken: 'TEST_ONLY_RT_LOGOUT_B', userId: 3 });
      env.state.reLaunchUrls.length = 0;
      env.state.currentRoutes = [{ route: 'pages/home/home' }];
      const pUpB = observe(mods.requestMod.uploadPhoto('/tmp/logout-b.jpg'));
      mods.session.clearSession();
      env.state.uploads[1].respond({ statusCode: 401, data: '{}' });
      const oUpB = await pUpB;
      await flushMicrotasks();
      assert.strictEqual(oUpB.fulfilled, false);
      assert.strictEqual(oUpB.error.status, 401);
      assert.strictEqual(mods.session.getSession(), null);
      assert.strictEqual(env.state.reLaunchUrls.length, 0);
      assert.strictEqual(env.state.uploads.length, 2);
    },
  },
  {
    id: 'E2-6',
    title: '单飞刷新在飞期间用户退出并登录新账号 B，旧会话刷新迟到 200 不覆盖/不污染 B 的会话，旧上传与旧请求均不借 B 身份重试',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();
      const sA = loginHse(mods, { token: 'TEST_ONLY_AT_PRE_REFRESH_A', refreshToken: 'TEST_ONLY_RT_PRE_REFRESH_A', userId: 1, username: 'userA' });

      const pUp = observe(mods.requestMod.uploadPhoto('/tmp/refresh-inflight.jpg'));
      const pReq = observe(mods.requestMod.request('/api/mobile/inflight'));
      assert.strictEqual(env.state.uploads.length, 1);
      assert.strictEqual(env.apiCalls().length, 1);

      // 旧请求先返回 401，触发单飞刷新（refreshToken = TEST_ONLY_RT_PRE_REFRESH_A）
      env.state.uploads[0].respond({ statusCode: 401, data: '{}' });
      env.apiCalls()[0].respond({ statusCode: 401, data: '{}' });
      await waitFor(() => env.refreshCalls().length === 1, '刷新请求在飞');
      assert.strictEqual(env.refreshCalls()[0].data.refreshToken, 'TEST_ONLY_RT_PRE_REFRESH_A');

      // 刷新响应还没回来时，用户退出并登录账号 B
      mods.session.clearSession();
      const sB = loginHse(mods, { token: 'TEST_ONLY_AT_FRESH_B', refreshToken: 'TEST_ONLY_RT_FRESH_B', userId: 2, username: 'userB' });
      assert.notStrictEqual(sB.sessionId, sA.sessionId);

      // 旧会话的迟到刷新成功响应此时才回来（带新 accessToken + 新 refreshToken）
      env.refreshCalls()[0].respond({
        statusCode: 200,
        data: { success: true, data: { accessToken: 'TEST_ONLY_AT_STALE_REFRESHED_A', refreshToken: 'TEST_ONLY_RT_STALE_ROTATED_A', expiresIn: 3600 } },
      });

      const [oUp, oReq] = await Promise.all([pUp, pReq]);
      await flushMicrotasks();

      assert.strictEqual(oUp.fulfilled, false, '旧上传必须以 401 reject，不得拿 B 的身份重试');
      assert.strictEqual(oUp.error.status, 401);
      assert.strictEqual(oReq.fulfilled, true, '普通 request 返回 401 ApiResponse 而不是 reject');
      assert.strictEqual(oReq.value.status, 401);

      const cur = mods.session.getSession();
      assert(cur, '新登录会话 B 必须完整保留');
      assert.strictEqual(cur.token, 'TEST_ONLY_AT_FRESH_B', '迟到刷新结果绝不得覆盖新登录 token');
      assert.strictEqual(cur.refreshToken, 'TEST_ONLY_RT_FRESH_B', '迟到刷新结果绝不得覆盖新登录 refreshToken');
      assert.strictEqual(cur.sessionId, sB.sessionId);
      assert.strictEqual(cur.user.id, 2);
      assert.strictEqual(env.state.uploads.length, 1, '旧上传绝不重放');
      assert.strictEqual(env.apiCalls().length, 1, '旧普通请求绝不重放');
      assert.strictEqual(env.refreshCalls().length, 1, '不二次发起刷新');
      assert.strictEqual(env.state.reLaunchUrls.length, 0);
    },
  },
  {
    id: 'E2-7',
    title: 'sessionId 生命周期与旧持久化会话无 sessionId 兼容迁移：补齐一次落盘、跨模块重载稳定不变、刷新/改密不变、新登录必变、清除即移除',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();

      // 1) 模拟旧版本 App 持久化的会话（没有 sessionId 字段）
      const legacyStored = {
        token: 'TEST_ONLY_AT_LEGACY',
        refreshToken: 'TEST_ONLY_RT_LEGACY',
        expiresAt: Date.now() + 3600 * 1000,
        mustChangePassword: false,
        employee: makeEmployee(),
      };
      env.storage.set('hse_mp_session', cloneForStorage(legacyStored));

      const s1 = mods.session.getSession();
      assert(s1 && typeof s1.sessionId === 'string' && s1.sessionId.length > 8, '旧会话首次读取应补齐非空 sessionId');

      // 模拟页面刷新 / 小程序重进：清掉 require 缓存重新加载 session.ts（storage 不变）
      const modsReloaded = loadFreshModules();
      const sAfterReload = modsReloaded.session.getSession();
      assert.strictEqual(sAfterReload.sessionId, s1.sessionId, '迁移后跨页面刷新/模块重载 sessionId 必须稳定不变');
      for (let i = 0; i < 10; i++) {
        assert.strictEqual(modsReloaded.session.getSession().sessionId, s1.sessionId);
      }

      // 2) 同会话内 Token 刷新 / patchToken 改密换 token / 资料回填：sessionId 均保持不变
      modsReloaded.session.patchSession({ token: 'TEST_ONLY_AT_LEGACY_R1', refreshToken: 'TEST_ONLY_RT_LEGACY_R1' });
      assert.strictEqual(modsReloaded.session.getSession().sessionId, s1.sessionId);
      modsReloaded.session.patchToken('TEST_ONLY_AT_LEGACY_PWD', 3600);
      assert.strictEqual(modsReloaded.session.getSession().token, 'TEST_ONLY_AT_LEGACY_PWD');
      assert.strictEqual(modsReloaded.session.getSession().sessionId, s1.sessionId);
      modsReloaded.session.patchSession({ employee: makeEmployee('E002', '张三改') });
      assert.strictEqual(modsReloaded.session.getSession().sessionId, s1.sessionId);

      // 3) 新登录（saveSession 与 saveHseSession）必须生成全新的 sessionId
      const sSave = modsReloaded.session.saveSession('TEST_ONLY_AT_VIA_SAVE', 3600, makeEmployee(), false);
      assert.notStrictEqual(sSave.sessionId, s1.sessionId);
      const sHse = loginHse(modsReloaded, { token: 'TEST_ONLY_AT_VIA_HSE', refreshToken: 'TEST_ONLY_RT_VIA_HSE' });
      assert.notStrictEqual(sHse.sessionId, sSave.sessionId);

      // 4) 清除会话即移除 sessionId；重新登录不复用旧 sessionId
      modsReloaded.session.clearSession();
      assert.strictEqual(modsReloaded.session.getSession(), null);
      assert.strictEqual(env.storage.has('hse_mp_session'), false, 'clearSession 必须移除整个持久化会话对象（含 sessionId）');
      const sRelogin = loginHse(modsReloaded, { token: 'TEST_ONLY_AT_VIA_HSE', refreshToken: 'TEST_ONLY_RT_VIA_HSE' });
      assert.notStrictEqual(sRelogin.sessionId, sHse.sessionId, '相同账号重新登录也必须使用新 sessionId');

      // 5) 批量唯一性校验：连续 300 次新登录生成的 sessionId 零碰撞
      const ids = new Set();
      for (let i = 0; i < 300; i++) {
        ids.add(modsReloaded.session.saveSession('TEST_ONLY_AT_U_' + i, 3600, makeEmployee(), false).sessionId);
      }
      assert.strictEqual(ids.size, 300, '连续登录生成的 sessionId 必须互不重复');
    },
  },
  {
    id: 'E2-8',
    title: '普通请求 apiGet/apiPost/request 共享同一防竞争语义且返回契约不变、登录页不重复 reLaunch、auth:false 不触发刷新/清理',
    async run() {
      const env = makeWxEnv();
      const mods = loadFreshModules();

      // 8a: 普通 GET/POST 在飞期间切换账号 B，迟到 401 返回原 status 401（不清 B、不重放），apiGet/apiPost 返回字段契约完全不变
      loginHse(mods, { token: 'TEST_ONLY_AT_API_A', refreshToken: 'TEST_ONLY_RT_API_A', userId: 1 });
      const pGet = mods.api.apiGet('/api/mobile/old-get');
      const pPost = mods.api.apiPost('/api/mobile/old-post', { key: 'v1' });
      const sB = loginHse(mods, { token: 'TEST_ONLY_AT_API_B', refreshToken: 'TEST_ONLY_RT_API_B', userId: 2, username: 'userB' });
      env.apiCalls()[0].respond({ statusCode: 401, data: { code: 401, message: 'expired' } });
      env.apiCalls()[1].respond({ statusCode: 401, data: { code: 401, message: 'expired' } });

      const [rGet, rPost] = await Promise.all([pGet, pPost]);
      assert.deepStrictEqual(Object.keys(rGet).sort(), ['body', 'data', 'message', 'ok', 'status']);
      assert.deepStrictEqual(Object.keys(rPost).sort(), ['body', 'data', 'message', 'ok', 'status']);
      assert.strictEqual(rGet.ok, false);
      assert.strictEqual(rGet.status, 401);
      assert.strictEqual(rPost.ok, false);
      assert.strictEqual(rPost.status, 401);
      assert.strictEqual(env.apiCalls().length, 2, '切账号后旧 GET/POST 均不得拿新 token 重放');
      assert.strictEqual(env.refreshCalls().length, 0);
      assert.strictEqual(mods.session.getSession().token, 'TEST_ONLY_AT_API_B');
      assert.strictEqual(mods.session.getSession().sessionId, sB.sessionId);
      assert.strictEqual(env.state.reLaunchUrls.length, 0);

      // 8b: 同会话内重试后仍 401 清理会话时，apiGet 仍返回 {ok:false,status:401,...} 契约（不被改成 status:0 网络异常）
      const baseApi = env.apiCalls().length;
      loginHse(mods, { token: 'TEST_ONLY_AT_STILL_401', refreshToken: 'TEST_ONLY_RT_BAD' });
      env.state.currentRoutes = [{ route: 'pages/hazard/form' }];
      const pStill = mods.api.apiGet('/api/mobile/always-401');
      assert.strictEqual(env.apiCalls().length, baseApi + 1);
      env.apiCalls()[baseApi].respond({ statusCode: 401, data: { message: 'expired' } });
      await waitFor(() => env.refreshCalls().length === 1, '8b 刷新已发出');
      env.refreshCalls()[0].respond({
        statusCode: 200,
        data: { success: true, data: { accessToken: 'TEST_ONLY_AT_STILL_401_R', refreshToken: 'TEST_ONLY_RT_STILL_BAD', expiresIn: 3600 } },
      });
      await waitFor(() => env.apiCalls().length === baseApi + 2, '8b 已发起重试');
      assert.strictEqual(env.apiCalls()[baseApi + 1].header.Authorization, 'Bearer AT_STILL_401_R');
      env.apiCalls()[baseApi + 1].respond({ statusCode: 401, data: { message: 'still unauthorized' } });
      const rStill = await pStill;
      assert.deepStrictEqual(Object.keys(rStill).sort(), ['body', 'data', 'message', 'ok', 'status']);
      assert.strictEqual(rStill.ok, false);
      assert.strictEqual(rStill.status, 401);
      assert.strictEqual(mods.session.getSession(), null);
      assert.strictEqual(env.refreshCalls().length, 1, '8b 全程仅一次单飞刷新');
      env.completeReLaunches();

      // 8c: auth:false（登录/绑定接口）401 不刷新、不清已有会话、不跳登录，直接原样返回 status/data
      const sKeep = loginHse(mods, { token: 'TEST_ONLY_AT_KEEP_SESSION', refreshToken: 'TEST_ONLY_RT_KEEP_SESSION' });
      env.state.currentRoutes = [{ route: 'pages/login/login' }];
      const pAuthFalse = mods.requestMod.request('/api/wechat-auth/login', {
        method: 'POST',
        auth: false,
        data: { code: 'wx_code_only' },
      });
      const authFalseCall = env.apiCalls()[env.apiCalls().length - 1];
      assert.strictEqual(authFalseCall.header.Authorization, undefined, 'auth:false 不得注入 Bearer token');
      authFalseCall.respond({ statusCode: 401, data: { code: 401, message: '凭证错误' } });
      const rAuthFalse = await pAuthFalse;
      assert.strictEqual(rAuthFalse.status, 401);
      assert.strictEqual(rAuthFalse.data.message, '凭证错误');
      assert.strictEqual(mods.session.getSession().sessionId, sKeep.sessionId, 'auth:false 的 401 不得清除当前会话');
      assert.strictEqual(env.refreshCalls().length, 1, '不应新增刷新调用');
      assert.strictEqual(env.state.reLaunchUrls.length, 1, '不新增 reLaunch');
    },
  },
];

(async () => {
  const watchdog = setTimeout(() => {
    console.error('FATAL: E2 测试超时（存在未完成的挂起 Promise）');
    process.exit(1);
  }, 20000);

  const results = [];
  console.log('WP-E E2 小程序上传会话竞争时序测试（离线 mock，零真实网络）');
  console.log('代码来源 worktree: ' + repoRoot);
  console.log('被测编译文件: ' + mpInner);
  console.log('场景数: ' + scenarios.length);

  try {
    for (const sc of scenarios) {
      try {
        await sc.run();
        results.push({ id: sc.id, title: sc.title, pass: true });
        console.log('PASS ' + sc.id + ' ' + sc.title);
      } catch (err) {
        results.push({ id: sc.id, title: sc.title, pass: false, error: String((err && err.stack) || err) });
        console.log('FAIL ' + sc.id + ' ' + sc.title);
        console.log('  原因: ' + String((err && err.message) || err));
      } finally {
        delete global.wx;
        delete global.getCurrentPages;
        await flushMicrotasks(5);
      }
    }
  } finally {
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(buildDir)) delete require.cache[key];
    }
    try {
      fs.rmSync(buildDir, { recursive: true, force: true });
    } catch (e) {
      // 忽略临时目录清理失败
    }
  }

  clearTimeout(watchdog);
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  console.log('SUMMARY E2: total=' + results.length + ' passed=' + passed + ' failed=' + failed);
  process.exitCode = failed === 0 ? 0 : 1;
})().catch((err) => {
  console.error('FATAL: E2 测试执行异常', err && err.message);
  process.exitCode = 1;
});
