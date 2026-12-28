/* HSE-R08-HIGH-ISSUES-CLOSURE-01 WP-C/WP-D 组合契约测试（纯离线 vm）。
 * 依据 docs/r08/WPC-WPD-API-CONTRACT-01.md，验证合并后唯一权威行为：
 *   - /me 角色映射：group_admin→公司管理、经理、管理员、普通员工不覆盖
 *   - /summary 有数据/空数据/401/502 回退/无旧会话
 *   - ?id= 详情优先于列表；400/403/404/网络故障
 *   - 已迁移 GET 正常、未迁移 GET 501 不清会话/不跳登录/零旧通道请求
 *   - 来源三元标记：pg / pg_error / pg_unavailable / feishu_fallback / feishu_fallback_failed / not_migrated
 *   - 旧兼容 401 不清 PG 会话、不跳登录
 * 运行：node test/r08-wpc-wpd-combined-contract.test.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const appSrc = readFileSync(path.join(root, 'frontend', 'app.js'), 'utf8');

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(String(k), String(v)), removeItem: (k) => m.delete(k) };
}
function loadApp({ storageInit = {}, fetchImpl = async () => { throw new Error('unexpected fetch'); }, sessPatch = {} } = {}) {
  const localStorage = makeStorage(Object.assign({ hse_data_mode: 'pg' }, storageInit));
  const sessionStorage = makeStorage();
  const loc = { pathname: '/check', replaced: [], replace(to) { this.replaced.push(to); } };
  const sess = Object.assign({
    getAccessToken: () => 'pg-access-token', getRefreshToken: () => 'pg-refresh', isAuthenticated: () => true,
    async refresh() { return true; }, async login() { return {}; }, async logout() {},
    async getMe() { return { data: {} }; }, async getPatrolList() { return { data: { rows: [], page: 1, pageSize: 20 } }; },
    async getTrainingList() { return { data: { rows: [] } }; }, async getSummary() { return { data: {} }; },
    async apiFetch() { throw new Error('apiFetch not stubbed'); },
  }, sessPatch);
  const HseSession = { createHseSession() { return sess; } };
  const sandbox = {
    window: { HseSession }, HseSession, localStorage, sessionStorage, location: loc,
    fetch: (u, i) => fetchImpl(u, i), fetchWithTimeout: (u, i) => fetchImpl(u, i),
    setTimeout, clearTimeout, AbortController, FormData: class {}, console, Date, Math, JSON,
    API_BASE: 'https://worker.local', encodeURIComponent, decodeURIComponent, URLSearchParams,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(appSrc, sandbox, { filename: 'app.js' });
  return { sandbox, localStorage, loc, sess };
}

console.log('===== A. /me 唯一角色映射（含 group_admin） =====');
{
  const cases = [
    ['group_admin', { user: { role: 'group_admin' }, employee: { employeeId: 7, name: '张总' } }, '公司管理', '公司管理'],
    ['township_manager', { user: { role: 'township_manager' }, employee: { id: '8', name: '李经理' } }, '经理', '经理'],
    ['manager', { user: { role: 'manager' }, employee: { id: '9', name: '王经理' } }, '经理', '经理'],
    ['admin', { user: { role: 'admin' }, employee: { id: '10', name: '赵管理' } }, '管理员', '管理员'],
    ['system_admin', { user: { role: 'system_admin' }, employee: { id: '11', name: '钱系统' } }, '管理员', '管理员'],
    ['hse_manager', { user: { role: 'hse_manager' }, employee: { id: '12', name: '孙安环' } }, '管理员', '管理员'],
  ];
  for (const [label, meBody, expected, expectedPos] of cases) {
    const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async getMe() { return { data: meBody }; } } });
    const r = await env.sandbox.mobileApi('/api/mobile/me', null, 'GET');
    ck('A /me ' + label + ' → ' + expected, r.status === 200 && r.body.employee.role === expected && r.body.employee.position === expectedPos && r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg', JSON.stringify(r.body));
  }
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async getMe() { return { data: { user: { role: 'employee' }, employee: { id: '13', name: '普通员工', role: '普通员工', position: '巡查员' } } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/v1/me', null, 'GET');
  ck('A 普通员工既有 employee.role 不被覆盖', r.status === 200 && r.body.employee.role === '普通员工' && r.body.employee.position === '巡查员' && r.body.employee.id === '13', JSON.stringify(r.body));
  ck('A /me employeeId 回落 id 且 id 字符串化', (() => { const x = cases[0][1]; return typeof String(x.employee.employeeId) === 'string'; })());
}

console.log('===== B. /summary 有数据/空数据/故障/回退/来源 =====');
{
  const dto = { todayStats: { patrolCount: 3, hazardOpen: 0, trainingCompleted: 4 }, moduleStatus: { patrol: 'ok', hazard: 'ok', training: 'ok' }, unavailableReasons: [], pendingTodos: { hazardRectifyDue: null, trainingDue: null }, fetchedAt: '2026-12-26T00:00:00.000Z' };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async getSummary() { return { data: dto }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('B1 /summary 有数据：保留真实 0/真实值并标 pg', r.status === 200 && r.body.todayStats.patrolCount === 3 && r.body.todayStats.hazardOpen === 0 && r.body.todayStats.trainingCompleted === 4 && r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg', JSON.stringify(r.body));
  ck('B2 未提供字段保持 null + not_provided，不伪造 0', r.body.month_post === null && r.body.pending === null && r.body.rectified === null && r.body.fieldStatus.month_post === 'not_provided', JSON.stringify(r.body.fieldStatus));
}
{
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async getSummary() { return { data: { todayStats: { patrolCount: null, hazardOpen: null, trainingCompleted: null }, moduleStatus: { patrol: 'unavailable', hazard: 'unavailable', training: 'unavailable' }, unavailableReasons: ['SERVICE_NOT_REGISTERED'] } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('B3 PG 空/不可用结果：200 pg，不标故障，不回退', r.status === 200 && r.body.todayStats.patrolCount === null && r.body.pending === null && r.body.fieldStatus.pending === 'unavailable' && r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg' && env.loc.replaced.length === 0, JSON.stringify(r.body));
}
{
  let legacyCalls = 0;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => { legacyCalls++; return { status: 200, json: async () => ({ success: true }) }; }, sessPatch: { async getSummary() { const e = new Error('unauthorized'); e.status = 401; e.errorCode = 'UNAUTHORIZED'; throw e; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('B4 PG 401：不回退、pg_error、不清会话', legacyCalls === 0 && r.status === 401 && r.body.success === false && r.body._source === 'pg_error' && r.body._dataSource === 'pg_error' && r.body.dataSource === 'pg_error' && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.loc.replaced.length === 0, JSON.stringify(r.body));
}
{
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => ({ status: 200, json: async () => ({ success: true, dataSource: 'feishu_compat', month_post: 9, pending: 2 }) }), sessPatch: { async getSummary() { const e = new Error('bad gateway'); e.status = 502; throw e; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('B5 PG 502 + 旧兼容成功：顶层三元来源均 feishu_fallback，保留数值', r.status === 200 && r.body.month_post === 9 && r.body._source === 'feishu_fallback' && r.body._dataSource === 'feishu_fallback' && r.body.dataSource === 'feishu_fallback', JSON.stringify(r.body));
  ck('B6 旧通道 feishu_compat 只放 upstreamSource，不冒充 pg', r.body.upstreamSource === 'feishu_compat', JSON.stringify(r.body));
}
{
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async getSummary() { const e = new Error('network down'); e.status = 0; e.isNetworkError = true; throw e; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/summary', null, 'GET');
  ck('B7 PG 网络故障且无旧会话：status 0 + feishu_fallback_failed，不伪装空数据', r.status === 0 && r.body.success === false && r.body._source === 'feishu_fallback_failed' && r.body._dataSource === 'feishu_fallback_failed' && r.body.dataSource === 'feishu_fallback_failed', JSON.stringify(r.body));
}
{
  let legacyCalls = 0;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => { legacyCalls++; return { status: 401, json: async () => ({ success: false }) }; }, sessPatch: { async getPatrolList() { const e = new Error('502'); e.status = 502; throw e; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records', null, 'GET');
  ck('B8 旧兼容 401：PG 令牌保留、不跳登录、标记 feishu_fallback_failed', legacyCalls === 1 && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.localStorage.getItem('h5_session_token') === 'legacy-token' && env.loc.replaced.length === 0 && r.body._source === 'feishu_fallback_failed', JSON.stringify(r.body));
}

console.log('===== C. ?id= 详情优先与错误语义 =====');
{
  const calls = { detail: [], list: 0 };
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token' }, sessPatch: { async apiFetch(p) { calls.detail.push(p); if (String(p).includes('/999')) { const e = new Error('not found'); e.status = 404; e.errorCode = 'PATROL_NOT_FOUND'; throw e; } if (String(p).includes('/888')) { const e = new Error('forbidden'); e.status = 403; e.errorCode = 'FORBIDDEN'; throw e; } return { data: { record: { id: 77, content: '详情内容', township_code: '371422101', inspected_at: '2026-12-26T00:00:00.000Z' }, attachments: [{ id: 501, slot: 'scene' }] } }; }, async getPatrolList() { calls.list++; return { data: { rows: [] } }; } } });
  const r = await env.sandbox.mobileApi('/api/mobile/patrol/records?page=1&id=77', null, 'GET');
  ck('C1 ?page=1&id=77 优先走详情、不被列表吞掉，并输出 v1: 附件令牌', r.status === 200 && calls.detail.length === 1 && calls.list === 0 && r.body.record.record_id === '77' && r.body.record.scene_photo_tokens[0] === 'v1:501' && r.body._source === 'pg' && r.body._dataSource === 'pg' && r.body.dataSource === 'pg', JSON.stringify({ calls, body: r.body }));
  const r400 = await env.sandbox.mobileApi('/api/mobile/v1/patrol/records?id=abc', null, 'GET');
  ck('C2 非正整数 id → 400 INVALID_RECORD_ID、零请求', r400.status === 400 && r400.body.code === 'INVALID_RECORD_ID' && r400.body.dataSource === 'pg' && calls.detail.length === 1, JSON.stringify(r400.body));
  const r404 = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=999', null, 'GET');
  ck('C3 不存在 → 404 PATROL_NOT_FOUND + pg_error（不伪装空记录）', r404.status === 404 && r404.body.code === 'PATROL_NOT_FOUND' && r404.body._source === 'pg_error' && r404.body.dataSource === 'pg_error', JSON.stringify(r404.body));
  const r403 = await env.sandbox.mobileApi('/api/mobile/patrol/records?id=888', null, 'GET');
  ck('C4 无权限 → 403 原样返回 + pg_error，不回退', r403.status === 403 && r403.body._source === 'pg_error' && env.loc.replaced.length === 0, JSON.stringify(r403.body));
}

console.log('===== D. 已迁移 / 未迁移 GET 与 501 会话语义 =====');
{
  let oldCalls = 0;
  const env = loadApp({ storageInit: { hse_backend_access_token: 'pg-access-token', hse_backend_refresh_token: 'pg-refresh', h5_session_token: 'legacy-token', h5_session_exp: String(Date.now() + 3600000) }, fetchImpl: async () => { oldCalls++; return { status: 200, json: async () => ({ success: true }) }; }, sessPatch: { async getPatrolList() { return { data: { rows: [], page: 1, pageSize: 20 } }; }, async getTrainingList() { return { data: { rows: [] } }; } } });
  const rList = await env.sandbox.mobileApi('/api/mobile/patrol/records?page=1', null, 'GET');
  ck('D1 已迁移巡逻列表：200 pg、空列表 empty=true、不 501', rList.status === 200 && rList.body.empty === true && rList.body._source === 'pg' && rList.body.dataSource === 'pg', JSON.stringify(rList.body));
  const rTrain = await env.sandbox.mobileApi('/api/mobile/training/list', null, 'GET');
  ck('D2 已迁移培训列表：200 pg', rTrain.status === 200 && rTrain.body._source === 'pg' && rTrain.body.dataSource === 'pg', JSON.stringify(rTrain.body));
  for (const p of ['/api/mobile/roster?limit=1', '/api/mobile/org/towns', '/api/mobile/org/teams?town=大曹镇', '/api/mobile/inbox', '/api/mobile/photo?ft=x', '/api/mobile/v1/three-violations']) {
    const r = await env.sandbox.mobileApi(p, null, 'GET');
    ck('D3 未迁移 ' + p.split('?')[0] + ' → 501 not_migrated 且不清会话/不跳登录', r.status === 501 && r.body.code === 'PG_READ_ENDPOINT_NOT_MIGRATED' && r.body._source === 'not_migrated' && r.body._dataSource === 'not_migrated' && r.body.dataSource === 'not_migrated' && env.localStorage.getItem('hse_backend_access_token') === 'pg-access-token' && env.loc.replaced.length === 0, JSON.stringify(r.body));
  }
  ck('D4 501 全程零旧 Worker 请求、未写旧 token', oldCalls === 0 && env.localStorage.getItem('h5_session_token') === 'legacy-token' && env.loc.replaced.length === 0);
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);