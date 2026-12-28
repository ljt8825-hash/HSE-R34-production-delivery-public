/* HSE-R08-PHASE0 WP-D：/summary DTO 兼容、?id= 详情路由、数据来源标记专项测试（纯离线 vm）。
 * 用 vm 加载真实 frontend/app.js；applySummary 用真实 check.app.js 源码切片 + 桩 DOM 执行。
 * 运行：node test/r08-wpd-h5-api-compat.test.mjs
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
  return { m, getItem(k) { return m.has(k) ? m.get(k) : null; }, setItem(k, v) { m.set(String(k), String(v)); }, removeItem(k) { m.delete(k); } };
}
function loadApp({ storageInit = {}, fetchImpl = async () => { throw new Error('unexpected fetch'); }, pgSession = null, extra = {} } = {}) {
  const localStorage = makeStorage(Object.assign({ hse_data_mode: 'pg' }, storageInit));
  const sessionStorage = makeStorage();
  const loc = { pathname: '/check', replaced: [], replace(to) { this.replaced.push(to); } };
  const sess = pgSession || {
    getAccessToken: () => 'pg-access-token', getRefreshToken: () => 'pg-refresh', isAuthenticated: () => true,
    async refresh() { return true; }, async login() { return {}; }, async logout() {},
    async getPatrolList() { return { data: { rows: [], page: 1, pageSize: 20 } }; },
    async getTrainingList() { return { data: { rows: [] } }; },
    async getSummary() { return { data: {} }; },
    async getMe() { return { data: {} }; },
    async apiFetch() { throw new Error('apiFetch not stubbed'); },
  };
  const HseSession = { createHseSession() { return sess; } };
  const windowObj = { HseSession };
  const sandbox = {
    window: windowObj, HseSession, localStorage, sessionStorage, location: loc,
    fetch: (u, i) => fetchImpl(u, i), fetchWithTimeout: (u, i) => fetchImpl(u, i),
    setTimeout, clearTimeout, AbortController, FormData: class {}, console, Date, Math, JSON,
    API_BASE: 'https://worker.local', encodeURIComponent, decodeURIComponent, URLSearchParams, ...extra,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appSrc, sandbox, { filename: 'app.js' });
  return { sandbox, localStorage, sessionStorage, loc, sess };
}

console.log('===== A. /summary：PG DTO → H5 字段兼容（空值不伪造 0） =====');
{
  const pgDto = {
    userBrief: { userId: 1, displayName: '张', townshipName: '' },
    todayStats: { patrolCount: 3, hazardOpen: 2, trainingCompleted: 1 },
    moduleStatus: { patrol: 'ok', hazard: 'ok', training: 'ok' },
    unavailableReasons: [], pendingTodos: { hazardRectifyDue: null, trainingDue: null },
    fetchedAt: '2026-12-26T00:00:00.000Z', source: 'adapter',
  };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { return { data: pgDto }; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('A1 HTTP 200 且保留 PG todayStats 真实三项（不丢字段）', r.status === 200 && r.body.success === true && r.body.todayStats.patrolCount === 3 && r.body.todayStats.hazardOpen === 2 && r.body.todayStats.trainingCompleted === 1, JSON.stringify(r.body.todayStats));
  ck('A2 未提供的本月六项统一为 null（不再被前端 Number(x)||0 显示成 0）', ['month_post', 'month_dispatch', 'pending', 'rectified', 'dispatch_pending', 'dispatch_done'].every((k) => r.body[k] === null), JSON.stringify(r.body));
  ck('A3 fieldStatus 逐项标明未提供/不可用', r.body.fieldStatus.month_post === 'not_provided' && r.body.fieldStatus.month_dispatch === 'not_provided' && r.body.fieldStatus.rectified === 'not_provided');
  ck('A4 正常 PG 读取显式标记 _source/_dataSource/dataSource=pg', r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg');
  ck('A5 透传 moduleStatus/unavailableReasons/pendingTodos/fetchedAt', r.body.moduleStatus.training === 'ok' && Array.isArray(r.body.unavailableReasons) && r.body.fetchedAt === pgDto.fetchedAt);
}
{
  const pgDto = { todayStats: { patrolCount: null, hazardOpen: null, trainingCompleted: null }, moduleStatus: { patrol: 'unavailable', hazard: 'unavailable', training: 'unavailable' }, unavailableReasons: ['SERVICE_NOT_REGISTERED'] };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { return { data: pgDto }; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('A6 模块不可用（null）不变成 0，且 pending 标 unavailable', r.status === 200 && r.body.todayStats.patrolCount === null && r.body.pending === null && r.body.fieldStatus.pending === 'unavailable', JSON.stringify(r.body));
  ck('A7 unavailableReasons 原样保留', r.body.unavailableReasons[0] === 'SERVICE_NOT_REGISTERED');
}
{
  // PG 故障（401）→ 不回退、不伪装空数据
  let legacyCalled = 0;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => { legacyCalled++; return { status: 200, json: async () => ({ success: true }) }; }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { const e = new Error('unauthorized'); e.status = 401; e.errorCode = 'UNAUTHORIZED'; throw e; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('A8 PG 401：不回退旧通道，明确失败并标记 pg_error（非 pg 正常 200）', legacyCalled === 0 && r.status === 401 && r.body.success === false && r.body._source === 'pg_error' && r.body._dataSource === 'pg_error' && r.body.pgAvailable === false, JSON.stringify(r));
}
{
  // PG 502：无旧会话 → feishu_fallback_failed；不得标 pg
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { const e = new Error('bad gateway'); e.status = 502; throw e; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('A9 PG 502 无旧会话：明确 feishu_fallback_failed，不跳登录', r.body._source === 'feishu_fallback_failed' && env.loc.replaced.length === 0 && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token', JSON.stringify(r.body));
}
{
  // PG 502 + 旧会话成功 → feishu_fallback（不能误标 pg）
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => ({ status: 200, json: async () => ({ success: true, month_post: 9, month_dispatch: 4, pending: 2, rectified: 1, dispatch_pending: 1, dispatch_done: 3 }) }), pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { const e = new Error('bad gateway'); e.status = 502; throw e; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('A10 PG 502 + 旧会话：兼容读取结果显式标记 feishu_fallback，数据值保留且不标 pg', r.status === 200 && r.body.month_post === 9 && r.body._source === 'feishu_fallback' && r.body._dataSource === 'feishu_fallback' && r.body.dataSource === 'feishu_fallback', JSON.stringify(r.body));
}

console.log('===== B. 前端 applySummary：null 显示「—」，数值 0 仍显示 0 =====');
function runApplySummary(summary, sessionRole = '管理员') {
  const els = { 'stat-month': { textContent: '' }, 'stat-pending': { textContent: '' }, 'stat-rectified': { textContent: '' }, 'stat-month-card': { dataset: {} } };
  const badges = {};
  const s0 = checkSrc.indexOf('function applySummary(s){');
  const s1 = checkSrc.indexOf('function myChecks()', s0);
  const state = { monthlyDone: null, dispatchPending: 0, dispatchDone: 0 };
  let src = checkSrc.slice(s0, s1)
    .replace(/\binboxMonthlyDone\b/g, 'inboxState.monthlyDone')
    .replace(/\binboxDispatchPending\b/g, 'inboxState.dispatchPending')
    .replace(/\binboxDispatchDone\b/g, 'inboxState.dispatchDone');
  const fn = new Function('document', 'session', 'localUnsynced', 'syncMonthCardDrill', 'updateRectifiedStat', 'setBadge', 'DISPATCH_TAB_ROLES', 'inboxState', src + '\nreturn applySummary;');
  const syncDrill = () => { els['stat-month-card'].dataset.drill = (sessionRole === '公司管理' || sessionRole === '经理') ? 'month_dispatch' : 'month_post'; };
  const updRect = () => { els['stat-rectified'].textContent = state.monthlyDone === null ? '—' : state.monthlyDone; };
  const fnRun = fn({ getElementById: (id) => els[id] || null }, { role: sessionRole, id: 'u1', name: '测试' }, () => ({ post: 0, dispatch: 0, pending: 0 }), syncDrill, updRect, (id, v) => { badges[id] = v; }, ['公司管理', '经理'], state);
  fnRun(summary);
  return { els, badges };
}
{
  // 用真实 PG 映射结果驱动
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getSummary() { return { data: { todayStats: { patrolCount: 3, hazardOpen: 2, trainingCompleted: 1 }, moduleStatus: { patrol: 'ok', hazard: 'ok', training: 'ok' } } }; }, async getPatrolList() { return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  const out = runApplySummary(r.body, '管理员');
  ck('B1 PG 未提供字段：本月卡显示「—」而非 0', out.els['stat-month'].textContent === '—', String(out.els['stat-month'].textContent));
  ck('B2 待整改/已整改显示「—」而非 0', out.els['stat-pending'].textContent === '—' && out.els['stat-rectified'].textContent === '—', JSON.stringify(out.els));
  ck('B3 下钻口径按角色同步（管理员=month_post）', out.els['stat-month-card'].dataset.drill === 'month_post');
}
{
  const out = runApplySummary({ month_post: 7, month_dispatch: 5, pending: 2, rectified: 3, dispatch_pending: 1, dispatch_done: 4 }, '管理员');
  ck('B4 旧模式真实数值正常显示（回归）', out.els['stat-month'].textContent === 7 && out.els['stat-pending'].textContent === 2 && out.els['stat-rectified'].textContent === 3, JSON.stringify(out.els));
}
{
  const out = runApplySummary({ month_post: 0, month_dispatch: 0, pending: 0, rectified: 0, dispatch_pending: 0, dispatch_done: 0 }, '经理');
  ck('B5 旧模式真实 0 仍显示 0（不把真 0 当缺失）', out.els['stat-month'].textContent === 0 && out.els['stat-pending'].textContent === 0 && out.els['stat-rectified'].textContent === 0, JSON.stringify(out.els));
}

console.log('===== C. ?id= 详情路由不被列表映射吞掉 =====');
{
  const calls = { list: 0, apiFetch: [] };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: {
    getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; },
    async getPatrolList() { calls.list++; return { data: { rows: [] } }; },
    async apiFetch(p, o) { calls.apiFetch.push({ p, o }); return { data: { record: { id: 123, township_code: '371422001', inspector_employee_id: 55, inspected_at: '2026-12-20T02:00:00Z', content: '现场发现杂物堆放', created_at: '2026-12-20T02:01:00Z' }, attachments: [{ id: 9, slot: 'scene' }, { id: 10, slot: 'rectify' }] } }; },
  } });
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=123', null, 'GET');
  ck('C1 ?id=123 走 PG 详情端点 /patrol/records/123，不再调用列表 getPatrolList', calls.list === 0 && calls.apiFetch.length === 1 && calls.apiFetch[0].p === '/patrol/records/123' && calls.apiFetch[0].o.method === 'GET', JSON.stringify(calls));
  ck('C2 详情映射为 H5 既有 record 形状', r.status === 200 && r.body.success === true && r.body.record && r.body.record.record_id === '123' && r.body.record.description === '现场发现杂物堆放' && r.body.record.grid === '371422001' && r.body.record.inspection_time === '2026-12-20T02:00:00Z', JSON.stringify(r.body));
  ck('C3 附件映射为 v1: 令牌与计数（scene/rectify 分槽）', r.body.record.scene_photo_tokens[0] === 'v1:9' && r.body.record.rectify_photo_tokens[0] === 'v1:10' && r.body.record.photo_count === 1 && r.body.record.rectify_photo_count === 1, JSON.stringify(r.body.record));
  ck('C4 详情响应标记 _source/_dataSource=pg', r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.record._dataSource === 'pg');
}
{
  // 无 ?id 的列表仍走 getPatrolList；PG 空列表 → pg + empty=true（正常空结果）
  const calls = { list: 0, apiFetch: 0 };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getPatrolList() { calls.list++; return { data: { rows: [], page: 1, pageSize: 20 } }; }, async apiFetch() { calls.apiFetch++; return {}; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records?page=1&pageSize=20', null, 'GET');
  ck('C5 列表请求不受影响：走 getPatrolList 且不误入详情端点', calls.list === 1 && calls.apiFetch === 0 && r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.length === 0, JSON.stringify(calls));
  ck('C6 PG 空列表：success=true + empty=true + _dataSource=pg（与故障可区分）', r.body.success === true && r.body.empty === true && r.body._dataSource === 'pg', JSON.stringify(r.body));
}
{
  // 非法 id / 404 / 403 / 网络故障：不扩大范围、不回退旧通道
  const calls = { apiFetch: [], legacy: 0 };
  let nextErr = null;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => { calls.legacy++; return { status: 200, json: async () => ({ success: true }) }; }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async apiFetch(p) { calls.apiFetch.push(p); throw nextErr; }, async getPatrolList() { return { data: { rows: [] } }; } } });
  const bad = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=abc', null, 'GET');
  ck('C7 非数字 id → 400 INVALID_RECORD_ID，零请求（不扩大查询范围）', bad.status === 400 && bad.body.code === 'INVALID_RECORD_ID' && calls.apiFetch.length === 0, JSON.stringify(bad));
  nextErr = Object.assign(new Error('巡查记录不存在'), { status: 404, errorCode: 'PATROL_NOT_FOUND' });
  const nf = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=999', null, 'GET');
  ck('C8 记录不存在 → 404 PATROL_NOT_FOUND，不回退旧通道', nf.status === 404 && nf.body.success === false && nf.body.code === 'PATROL_NOT_FOUND' && calls.legacy === 0, JSON.stringify(nf));
  nextErr = Object.assign(new Error('无权访问'), { status: 403, errorCode: 'FORBIDDEN' });
  const fb = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=1000', null, 'GET');
  ck('C9 无权限 → 403 原样返回，不回退旧通道', fb.status === 403 && fb.body.success === false && calls.legacy === 0, JSON.stringify(fb));
  nextErr = Object.assign(new Error('network down'), { status: 0, isNetworkError: true });
  const ne = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=1001', null, 'GET');
  ck('C10 详情数据源异常 → status 0 + pg_unavailable，不回退、不伪装空记录', ne.status === 0 && ne.body.success === false && ne.body._dataSource === 'pg_unavailable' && calls.legacy === 0, JSON.stringify(ne));
}
{
  // C11：?id= 与列表参数同时出现，仍按详情处理（不被列表吞掉）
  const calls = { list: 0, apiFetch: [] };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, pgSession: { getAccessToken: () => 'pg-access-token', isAuthenticated: () => true, async refresh() { return true; }, async getPatrolList() { calls.list++; return {}; }, async apiFetch(p) { calls.apiFetch.push(p); return { data: { record: { id: 77, content: 'x' }, attachments: [] } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records?page=1&id=77', null, 'GET');
  ck('C11 ?page=1&id=77 优先按详情处理（id=77）', calls.list === 0 && calls.apiFetch[0] === '/patrol/records/77' && r.status === 200 && r.body.record.record_id === '77', JSON.stringify(calls));
}
{
  // C12：未迁移 GET 明确 not_migrated，不落入旧 Worker
  let legacyFetch = 0;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, fetchImpl: async () => { legacyFetch++; return { status: 401, json: async () => ({}) }; } });
  const r = await env.sandbox.mobileApi('/api/mobile/roster?limit=1', null, 'GET');
  ck('C12 未迁移 GET 返回 501 PG_READ_ENDPOINT_NOT_MIGRATED 且零旧通道请求、不跳登录', r.status === 501 && r.body.code === 'PG_READ_ENDPOINT_NOT_MIGRATED' && legacyFetch === 0 && env.loc.replaced.length === 0, JSON.stringify(r));
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);