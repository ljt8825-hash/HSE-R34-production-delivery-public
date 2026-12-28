/* HSE-R08-PHASE0 WP-C：PG 登录后 H5 首屏 401/跳登录诊断与角色映射专项测试（纯离线 vm）。
 * 用 vm 加载真实 frontend/app.js，注入 mock localStorage/fetch/HseSession，验证：
 *   1. PG 登录后未迁移 GET（roster/org/...）不再静默走旧 Worker，不触发 401→清会话→跳登录；返回明确 501 not_migrated
 *   2. /me 返回 group_admin → 角色映射为「公司管理」（不被映射成经理/管理员）；经理/管理员映射不回退
 *   3. PG 映射接口 502 回退旧只读：无旧凭据时明确 compat_unavailable、不跳登录；有旧会话仅只读并标记 feishu_fallback；
 *      旧通道 401 不清理 PG 会话、不跳登录
 *   4. PG 会话仍有效时 ensureSession() 不请求 /api/mobile/auth/login（不要求旧飞书凭据）
 *   5. 旧模式（非 PG）行为保持不变：未迁移 roster 仍走旧 Worker 并携带旧 token
 * 运行：node test/r08-wpc-pg-login.test.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const appSrc = readFileSync(path.join(root, 'frontend', 'app.js'), 'utf8');
const checkSrc = readFileSync(path.join(root, 'frontend', 'check.app.js'), 'utf8');

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}

function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(String(k), String(v)); },
    removeItem(k) { m.delete(k); },
  };
}

function loadApp({ pgMode, storageInit = {}, fetchImpl = async () => { throw new Error('unexpected fetch'); }, pgSession = null }) {
  const localStorage = makeStorage(Object.assign({}, storageInit));
  if (pgMode) localStorage.setItem('hse_data_mode', 'pg');
  const sessionStorage = makeStorage();
  const loc = { pathname: '/check', replace(to) { loc.replaced.push(to); loc.pathname = String(to); }, replaced: [] };
  const calls = { login: 0, createSessionOpts: null };
  const sess = pgSession || {
    getAccessToken: () => 'pg-access-token',
    getRefreshToken: () => 'pg-refresh-token',
    isAuthenticated: () => true,
    async refresh() { return true; },
    async login() { return { role: 'township_manager' }; },
    async logout() {},
    async getMe() { return { data: {} }; },
    async getPatrolList() { return { data: { rows: [] } }; },
    async getTrainingList() { return { data: { rows: [] } }; },
    async getSummary() { return { data: {} }; },
  };
  const HseSession = { createHseSession(opts) { calls.createSessionOpts = opts; return sess; } };
  const windowObj = { HseSession };
  const sandbox = {
    window: windowObj, HseSession, localStorage, sessionStorage, location: loc,
    fetch: (u, i) => fetchImpl(u, i), fetchWithTimeout: (u, i) => fetchImpl(u, i),
    setTimeout, clearTimeout, AbortController, FormData: class {}, console, Date, Math, JSON,
    API_BASE: 'https://worker.local', encodeURIComponent, decodeURIComponent, URLSearchParams,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appSrc, sandbox, { filename: 'app.js' });
  return { sandbox, localStorage, sessionStorage, loc, calls, sess, windowObj };
}

console.log('===== A. PG 模式：未迁移 GET 不再触发 401 → 清会话 → 跳登录 =====');
{
  const fetched = [];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh-token' }, fetchImpl: async (u, i) => { fetched.push({ u, i }); return { status: 401, ok: false, json: async () => ({ success: false }) }; } });
  const r = await env.sandbox.mobileApi('/api/mobile/roster?limit=1', null, 'GET');
  ck('A1 roster?limit=1 返回明确 501 PG_READ_ENDPOINT_NOT_MIGRATED', r.status === 501 && r.body && r.body.code === 'PG_READ_ENDPOINT_NOT_MIGRATED', JSON.stringify(r));
  ck('A2 显式标记 dataSource=not_migrated（非 pg、非飞书数据）', r.body.dataSource === 'not_migrated' && r.body._source === 'not_migrated');
  ck('A3 不向旧 Worker / 旧登录接口发任何请求', fetched.length === 0, JSON.stringify(fetched.map((x) => x.u)));
  ck('A4 不跳登录页', env.loc.replaced.length === 0, JSON.stringify(env.loc.replaced));
  ck('A5 PG 令牌未被清理', env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.localStorage.getItem('hse_backend_refresh_token') === 'pg-refresh-token');
  ck('A6 未伪造/写入旧 h5_session_token', env.localStorage.getItem('h5_session_token') === null);
}
{
  // 其它未迁移 GET（org/inbox/dispatched/patrol/meta/photo 旧 ft/详情等）同样 fail-closed
  const paths = ['/api/mobile/patrol/meta', '/api/mobile/org/tree', '/api/mobile/inbox', '/api/mobile/dispatched', '/api/mobile/assign/list', '/api/mobile/patrol/attach', '/api/mobile/patrol/detail?id=3', '/api/mobile/photo?ft=FT_x'];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' } });
  const results = [];
  for (const p of paths) results.push(await env.sandbox.mobileApi(p, null, 'GET'));
  ck('A7 8 个未迁移 GET 全部 501 not_migrated，且零网络、零跳转', results.every((r) => r.status === 501 && r.body.code === 'PG_READ_ENDPOINT_NOT_MIGRATED') && env.loc.replaced.length === 0, JSON.stringify(results.map((r) => r.status)));
  ck('A8 未迁移写路径仍被阻断（501 PG_UNMAPPED_WRITE_BLOCKED，不受本次影响）', (await env.sandbox.mobileApi('/api/mobile/roster', { x: 1 }, 'POST')).body.code === 'PG_UNMAPPED_WRITE_BLOCKED');
}

console.log('===== B. /me 角色映射（含 group_admin） =====');
{
  const cases = [
    [{ user: { role: 'group_admin' }, employee: { employeeId: 7, name: '张总' } }, '公司管理'],
    [{ user: { role: 'township_manager' }, employee: { employeeId: 8, name: '李经理' } }, '经理'],
    [{ user: { role: 'manager' }, employee: { employeeId: 9, name: '王经理' } }, '经理'],
    [{ user: { role: 'admin' }, employee: { employeeId: 10, name: '赵管理' } }, '管理员'],
    [{ user: { role: 'hse_manager' }, employee: { employeeId: 11, name: '孙安环' } }, '管理员'],
    [{ user: { role: 'system_admin' }, employee: { employeeId: 12, name: '钱系统' } }, '管理员'],
  ];
  for (const [meBody, expected] of cases) {
    const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getMe() { return { data: meBody }; } } });
    const r = await env.sandbox.mobileApi('/api/mobile/me', null, 'GET');
    ck(`B ${meBody.user.role} → ${expected}（status 200, _source pg）`, r.status === 200 && r.body.success === true && r.body.employee.role === expected && r.body._source === 'pg', JSON.stringify(r.body));
  }
}
{
  // group_admin 走真实 buildSession 能进入首页（不被 fail-closed）
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getMe() { return { data: { user: { role: 'group_admin' }, employee: { employeeId: 7, name: '张总', employee_code: '13800000001' } } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/me', null, 'GET');
  const bs0 = checkSrc.indexOf('function buildSession(e){'); const bs1 = checkSrc.indexOf('const $ = s =>', bs0); const buildSession = new Function(checkSrc.slice(bs0, bs1) + '\nreturn buildSession;')();
  const sess = buildSession(r.body.employee);
  ck('B7 group_admin 经 buildSession → session.role=公司管理（可进首页）', !!sess && sess.role === '公司管理', JSON.stringify(sess));
}

console.log('===== C. PG 映射接口失败时的旧只读回退：不跳登录、不改数据源标签 =====');
{
  // C1：PG 502 且无旧会话 → 明确返回不可用，不请求旧 Worker，不跳登录
  const fetched = [];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh-token' }, fetchImpl: async (u) => { fetched.push(u); return { status: 200 }; } });
  env.sess.getPatrolList = async () => { const e = new Error('upstream 502'); e.status = 502; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('C1 PG 502 + 无旧会话：不请求旧 Worker，不跳登录', fetched.length === 0 && env.loc.replaced.length === 0, JSON.stringify(fetched));
  ck('C2 返回明确失败且标记 feishu_fallback_failed（不伪装成 pg 空数据）', r.body.success === false && r.body._source === 'feishu_fallback_failed', JSON.stringify(r.body));
  ck('C3 PG 令牌保留', env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token');
}
{
  // C4：PG 502 且有未过期旧会话 → 只读旧通道并携带旧 token，返回标记 feishu_fallback，不调用旧登录
  const fetched = [];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token-1', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async (u, i) => { fetched.push({ u, i }); return { status: 200, json: async () => ({ success: true, records: [{ record_id: 'L1' }] }) }; } });
  env.sess.getPatrolList = async () => { const e = new Error('timeout'); e.isTimeout = true; e.status = 0; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('C4 旧会话存在时只读兼容：路径正确 + 携带旧 token', fetched.length === 1 && fetched[0].u === 'https://worker.local/api/mobile/patrol/records' && fetched[0].i.headers.Authorization === 'Bearer legacy-token-1', JSON.stringify(fetched));
  ck('C5 回退成功数据明确标记 _source=feishu_fallback / _dataSource=feishu_fallback', r.status === 200 && r.body._source === 'feishu_fallback' && r.body._dataSource === 'feishu_fallback', JSON.stringify(r.body));
  ck('C6 未调用旧登录，未跳登录', env.loc.replaced.length === 0 && !fetched.some((x) => x.u.includes('/auth/login')));
}
{
  // C7：旧兼容读取返回 401 → 不清 PG 会话、不跳登录
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh-token', h5_session_token: 'legacy-expired', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => ({ status: 401, json: async () => ({ success: false, message: 'old session expired' }) }) });
  env.sess.getPatrolList = async () => { const e = new Error('502'); e.status = 502; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('C7 旧兼容 401：不跳登录、不清 PG 令牌、旧 h5 token 原样保留', env.loc.replaced.length === 0 && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.localStorage.getItem('h5_session_token') === 'legacy-expired', JSON.stringify({ replaced: env.loc.replaced, b: r.body }));
  ck('C8 不回退成功时标记 feishu_fallback_failed', r.body._source === 'feishu_fallback_failed', JSON.stringify(r.body));
}
{
  // C9：PG 401 不回退旧通道（既有规则保留），不跳登录（不扩大鉴权）
  const fetched = [];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token-1', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async (u) => { fetched.push(u); return { status: 200, json: async () => ({ success: true }) }; } });
  env.sess.getPatrolList = async () => { const e = new Error('unauthorized'); e.status = 401; e.errorCode = 'UNAUTHORIZED'; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('C9 PG 401：不回退旧通道、原样返回 401 + 来源 pg_error（契约）', fetched.length === 0 && r.status === 401 && r.body._source === 'pg_error' && r.body._dataSource === 'pg_error' && r.body.dataSource === 'pg_error' && r.body.pgAvailable === false, JSON.stringify(r));
}

console.log('===== D. PG 已登录时 ensureSession 不要求旧飞书凭据 =====');
{
  const fetched = [];
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh-token' }, fetchImpl: async (u, i) => { fetched.push(u); return { status: 200, json: async () => ({}) }; } });
  const ok = await env.sandbox.ensureSession();
  ck('D1 PG 令牌有效时 ensureSession=true，且未请求 /api/mobile/auth/login', ok === true && !fetched.some((u) => String(u).includes('/auth/login')), JSON.stringify(fetched));
  ck('D2 未写入旧登录凭据', env.localStorage.getItem('hse_login_creds_v1') === null && env.localStorage.getItem('h5_session_token') === null);
}

console.log('===== E. 旧模式（非 PG）行为保持不变 =====');
{
  const fetched = [];
  const env = loadApp({ pgMode: false, storageInit: { h5_session_token: 'legacy-token-1', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async (u, i) => { fetched.push({ u, i }); return { status: 200, json: async () => ({ success: true, rows: [] }) }; } });
  const r = await env.sandbox.mobileApi('/api/mobile/roster?limit=1', null, 'GET');
  ck('E1 旧模式 roster 仍走旧 Worker 并带旧 token', r.status === 200 && fetched.length === 1 && fetched[0].u === 'https://worker.local/api/mobile/roster?limit=1' && fetched[0].i.headers.Authorization === 'Bearer legacy-token-1', JSON.stringify(fetched));
}

console.log('===== F. WPC-WPD-API-CONTRACT-01 共享契约：三元来源标记与回退上游值 =====');
{
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getMe() { return { data: { user: { role: 'group_admin' }, employee: { employeeId: 7, name: '张总' } } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/me', null, 'GET');
  ck('F1 /me 成功同时标记 _source/_dataSource/dataSource=pg', r.status === 200 && r.body.employee.role === '公司管理' && r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg', JSON.stringify(r.body));
}
{
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token-1', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => ({ status: 200, json: async () => ({ success: true, dataSource: 'feishu_compat', rows: [] }) }) });
  env.sess.getPatrolList = async () => { const e = new Error('network down'); e.status = 0; e.isNetworkError = true; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('F2 PG 网络故障+旧兼容成功：顶层三元来源均为 feishu_fallback，绝不标 pg', r.status === 200 && r.body._source === 'feishu_fallback' && r.body._dataSource === 'feishu_fallback' && r.body.dataSource === 'feishu_fallback', JSON.stringify(r.body));
  ck('F3 旧通道自报 feishu_compat 仅保存在 upstreamSource 诊断字段', r.body.upstreamSource === 'feishu_compat', JSON.stringify(r.body));
}
{
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' } });
  env.sess.getPatrolList = async () => { const e = new Error('network down'); e.status = 0; e.isNetworkError = true; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('F4 PG 网络故障且无旧会话：status 0 + 三元来源 feishu_fallback_failed，不伪造 200/空数据', r.status === 0 && r.body.success === false && r.body._source === 'feishu_fallback_failed' && r.body._dataSource === 'feishu_fallback_failed' && r.body.dataSource === 'feishu_fallback_failed' && r.body.pgAvailable === false, JSON.stringify(r));
}
{
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token' } });
  env.sess.getPatrolList = async () => { const e = new Error('network down'); e.status = 0; e.isNetworkError = true; throw e; };
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('F5 无旧会话时旧兼容不发请求（503 LEGACY_COMPAT_SESSION_UNAVAILABLE 在内部路径生效）', r.body._source === 'feishu_fallback_failed' && env.loc.replaced.length === 0, JSON.stringify(r.body));
}
{
  // 501 不能被当作登录过期：直接调用 mobileApi 多次，PG 令牌与跳转状态保持
  const env = loadApp({ pgMode: true, storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh-token' } });
  for (const p of ['/api/mobile/roster?limit=1', '/api/mobile/org/towns', '/api/mobile/org/teams?town=大曹镇', '/api/mobile/inbox']) {
    const r = await env.sandbox.mobileApi(p, null, 'GET');
    ck('F6 未迁移 ' + p.split('?')[0] + ' → 501 not_migrated 且不清会话', r.status === 501 && r.body.code === 'PG_READ_ENDPOINT_NOT_MIGRATED' && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.loc.replaced.length === 0, JSON.stringify(r));
  }
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);