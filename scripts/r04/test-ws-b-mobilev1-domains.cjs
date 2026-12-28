/**
 * HSE-R04 工作线 B 测试：mobileV1Domains 薄封装
 * 被测对象 = worktree 真实 TS 源码（config/session/request/api/client/mobileV1Domains），
 * wx.request/wx.uploadFile 以模拟层驱动；非手工复刻 mock。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const TS_ROOT = path.resolve(__dirname, '../../miniprogram/miniprogram');
const FILES = ['utils/config.ts', 'utils/session.ts', 'utils/request.ts', 'utils/api.ts', 'api/client.ts', 'api/mobileV1Domains.ts'];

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

const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wsb-'));
for (const rel of FILES) {
  const srcPath = path.join(TS_ROOT, rel);
  const out = ts.transpileModule(fs.readFileSync(srcPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const dest = path.join(buildDir, rel.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out.outputText);
}
for (const k of Object.keys(require.cache)) { if (k.startsWith(buildDir)) delete require.cache[k]; }

// wx 模拟层（记录全部请求；可编程响应；真实内存存储以驱动 session.ts 读写）
const storage = new Map();
const wx = {
  _requests: [], _uploads: [], _onRequest: null,
  _nextResponse: () => ({ statusCode: 200, data: { success: true, code: 0, data: { echo: true } } }),
  request(opts) {
    wx._requests.push(opts);
    if (wx._onRequest) { wx._onRequest(opts); return; }
    setTimeout(() => opts.success(wx._nextResponse()), 0);
  },
  uploadFile(opts) {
    wx._uploads.push(opts);
    setTimeout(() => opts.success({ statusCode: 201, data: JSON.stringify({ success: true, code: 0, data: { attachmentId: 'att_1' } }) }), 0);
  },
  getStorageSync: (k) => storage.get(k), setStorageSync: (k, v) => storage.set(k, v), removeStorageSync: (k) => storage.delete(k),
  navigateTo: () => {}, reLaunch: () => {}, showToast: () => {},
};
global.wx = wx;

const sessionMod = require(path.join(buildDir, 'utils', 'session.js'));
const domains = require(path.join(buildDir, 'api', 'mobileV1Domains.js'));
const { request } = require(path.join(buildDir, 'utils', 'request.js'));

function reset() {
  wx._requests = []; wx._uploads = []; wx._onRequest = null;
  try { sessionMod.clearSession(); } catch (_e) { /* ignore */ }
}
function login(id, token) {
  const s = sessionMod.saveHseSession({
    accessToken: token,
    refreshToken: 'rt_' + id,
    expiresInSeconds: 7200,
    user: { userId: 'u_' + id, displayName: 'U' + id },
    employee: { employeeId: 1, employeeCode: 'E_' + id, employeeName: 'U' + id },
    permissions: [],
  });
  return s;
}

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++; }
  catch (e) { console.log('FAIL ' + name + ' :: ' + (e && e.message)); failed++; }
}

(async () => {
  await t('B-01 patrol.createInspection POST /api/mobile/v1/inspections 且带 Authorization（走 request 认证）', async () => {
    reset(); login('s1', 'AT_S1');
    const r = await domains.createInspection({ clientRequestId: 'cr1', townshipCode: 'T1', inspectedAt: '2026-12-24T00:00:00Z', content: 'x' });
    assert(wx._requests.length === 1, '恰好 1 次请求');
    const req = wx._requests[0];
    assert(req.url.includes('/api/mobile/v1/inspections'), 'URL ' + req.url);
    assert(req.method === 'POST', 'POST');
    assert(String(req.header.Authorization) === 'Bearer AT_S1', 'Bearer token');
    assert(r && r.ok === true, 'ok');
  });

  await t('B-02 hazard.transitionHazard POST transitions 端点，target/comment 透传', async () => {
    reset(); login('s1', 'AT_S1');
    await domains.transitionHazard('h1', 'rectified', 'done');
    const req = wx._requests[0];
    assert(req.url.includes('/api/mobile/v1/hazards/h1/transitions'), req.url);
    assert(req.data.target === 'rectified' && req.data.comment === 'done', 'body');
  });

  await t('B-03 activity.listActivities 四业务 kind 白名单透传，weekly_meeting 独立保留', async () => {
    reset(); login('s1', 'AT_S1');
    await domains.listActivities({ kind: 'weekly_meeting', page: 2, pageSize: 20 });
    const req = wx._requests[0];
    assert(req.url.includes('/api/mobile/v1/activities'), req.url);
    assert(req.data.kind === 'weekly_meeting' && req.data.page === 2, 'query');
  });

  await t('B-04 home.getHomeAggregate / profile GET 路径', async () => {
    reset(); login('s1', 'AT_S1');
    await domains.getHomeAggregate(); await domains.getProfile();
    assert(wx._requests[0].url.includes('/api/mobile/v1/home/aggregate'), wx._requests[0].url);
    assert(wx._requests[1].url.includes('/api/mobile/v1/profile'), wx._requests[1].url);
  });

  await t('B-05 induction 域 GET 路径与查询透传', async () => {
    reset(); login('s1', 'AT_S1');
    await domains.listInductions({ townshipCode: 'T9', page: 1 }); await domains.getMyEducationStatus();
    assert(wx._requests[0].url.includes('/api/mobile/v1/inductions'), wx._requests[0].url);
    assert(wx._requests[0].data.townshipCode === 'T9', 'query');
    assert(wx._requests[1].url.includes('/inductions/me/education'), wx._requests[1].url);
  });

  await t('B-06 401 同会话 token 轮换：域请求直接复用 request 状态机重试（不重复刷新）', async () => {
    reset(); login('s1', 'AT_OLD');
    let n = 0;
    wx._onRequest = (opts) => {
      n++;
      if (n === 1) {
        // 首个请求发出后、401 响应返回前，同会话 token 被并发刷新轮换（真实时序：resolveUnauthorizedAction 读会话前已轮换）
        sessionMod.patchSession({ token: 'AT_NEW' });
        setTimeout(() => opts.success({ statusCode: 401, data: { success: false, errorCode: 'UNAUTHORIZED' } }), 0);
      } else {
        setTimeout(() => opts.success({ statusCode: 200, data: { success: true, code: 0, data: { after: 'retry' } } }), 0);
      }
    };
    const r = await domains.listInspections({});
    assert(wx._requests.length === 2, '重试发生且仅 1 次，实际 ' + wx._requests.length);
    const retry = wx._requests[1];
    assert(String(retry.header.Authorization) === 'Bearer AT_NEW', '重试用当前新 token');
    assert(r.ok === true, '最终 ok');
    assert(n === 2, '无第二次刷新请求');
  });

  await t('B-07 401 跨会话：A 请求在 B 登录后返回 401 → reject，不借 B 刷新', async () => {
    reset();
    const sA = login('sA', 'AT_A');
    wx._nextResponse = () => ({ statusCode: 401, data: { success: false, errorCode: 'UNAUTHORIZED' } });
    // 确定性时序：401 响应返回前，A 退出且 B 完成新登录（新 sessionId）
    wx._onRequest = (opts) => {
      setTimeout(() => {
        sessionMod.clearSession();
        login('sB', 'AT_B');
        setTimeout(() => opts.success(wx._nextResponse()), 0);
      }, 0);
    };
    const r = await domains.listInspections({});
    assert(wx._requests.length === 1, '仅 1 次请求，无刷新无重试，实际 ' + wx._requests.length);
    assert(r.ok === false && r.status === 401, '401 透传');
    const cur = sessionMod.getSession();
    assert(cur && cur.token === 'AT_B', 'B 会话未被清理');
    assert(sA.sessionId !== cur.sessionId, 'B 为新会话');
  });

  await t('B-08 附件上传走 client.uploadMobileAttachment（wx.uploadFile，/attachments 端点）', async () => {
    reset(); login('s1', 'AT_S1');
    const r = await domains.uploadV1Attachment('wxfile://tmp/a.jpg', 'photo');
    assert(wx._uploads.length === 1, 'uploadFile 1 次');
    assert(wx._uploads[0].url.includes('/api/mobile/v1/attachments'), wx._uploads[0].url);
    assert(r.ok === true, '201 ok');
  });

  await t('B-09 静态边界：mobileV1Domains 源码零 wx.request 直调、零刷新实现、附件复用 client', () => {
    const raw = fs.readFileSync(path.join(TS_ROOT, 'api', 'mobileV1Domains.ts'), 'utf8');
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); // 去注释后静态检查
    assert(!/wx\s*\.\s*request\s*\(/.test(src), '不得直调 wx.request');
    assert(!/doRefreshTokens/.test(src), '不得重新实现刷新');
    assert(!/refreshInFlight/.test(src), '不得触碰单飞状态');
    assert(/import\s*\{[^}]*uploadMobileAttachment[^}]*\}\s*from\s*'\.\/client'/.test(raw), '附件必须复用 client');
    assert(/from '\.\.\/utils\/request'/.test(raw), '业务请求必须走 utils/request');
  });

  console.log('SUMMARY WS-B: total=8+1 passed=' + passed + ' failed=' + failed);
  process.exit(failed === 0 ? 0 : 1);
})();
