/* HSE-R08-PHASE0 WP-B：前端照片/附件取流分流专项测试（纯离线 vm + mock fetch）。
 * 覆盖：
 *   - 旧模式：loadServerPhoto 走 /api/mobile/photo + 旧会话令牌（保持既有行为）
 *   - PG 模式 + v1:<id>：走 HseSession.getAttachmentContent(id) → /hse-api/attachments/:id/content，带底座 Bearer
 *   - PG 模式 + 旧飞书 file_token：不向旧 Worker 发任何请求（不把底座令牌发给旧 Worker），返回 null
 *   - PG 模式 + 非法 v1 id：不发请求
 *   - getAttachmentContent：405/401 处理、401 刷新一次后重试、403 不回退、非法 id 拒绝、token 不进入 URL
 * 运行：node test/r08-wpb-photo-frontend.test.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
require(path.join(root, 'frontend', 'hse-session.js'));
const HseSession = globalThis.HseSession;

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}

// ---- 提取 check.app.js 中真实的 loadServerPhoto 函数（不复制实现）----
const checkSrc = readFileSync(path.join(root, 'frontend', 'check.app.js'), 'utf8');
const start = checkSrc.indexOf('async function loadServerPhoto(ft){');
const end = checkSrc.indexOf('// 把一组 file_token 渲染成照片墙', start);
const loadServerPhotoSrc = checkSrc.slice(start, end).trim();
ck('F0 已从 check.app.js 提取到真实 loadServerPhoto 源码', start >= 0 && end > start && loadServerPhotoSrc.includes('getAttachmentContent'));

function makeLoadServerPhoto({ pgMode, sess, fetchImpl, legacyToken }) {
  let blobSeq = 0;
  const URLStub = { createObjectURL: () => 'blob:mock-' + (++blobSeq) };
  const fn = new Function(
    'API_BASE', 'fetch', 'isHsePgMode', 'getToken', 'window', 'URL', 'getHsePgSession',
    loadServerPhotoSrc + '\nreturn loadServerPhoto;',
  );
  return fn(
    'https://worker.local',
    fetchImpl,
    () => pgMode,
    () => legacyToken,
    { hsePgMode: () => pgMode, hsePgGetSession: () => sess },
    URLStub,
    () => sess,
  );
}

console.log('===== A. loadServerPhoto 分流 =====');
{
  // A1 旧模式：走旧 Worker，携带旧会话 token
  const calls = [];
  const fetchStub = async (url, init) => {
    calls.push({ url, auth: init && init.headers && init.headers.Authorization });
    return { ok: true, blob: async () => ({ size: 8 }) };
  };
  const fn = makeLoadServerPhoto({ pgMode: false, sess: null, fetchImpl: fetchStub, legacyToken: 'legacy-token-abc' });
  const url = await fn('tokLegacyPhoto001');
  ck('A1 旧模式：调用 /api/mobile/photo 并携带旧会话 token', url === 'blob:mock-1' && calls.length === 1 && calls[0].url === 'https://worker.local/api/mobile/photo?ft=tokLegacyPhoto001' && calls[0].auth === 'Bearer legacy-token-abc', JSON.stringify(calls));
}
{
  // A2 PG 模式 + v1:<id>：只走底座附件 content，不发旧 Worker 请求
  const calls = [];
  const sess = {
    async getAttachmentContent(id) {
      calls.push({ id });
      return { ok: true, blob: async () => ({ size: 16 }) };
    },
  };
  const fetchStub = async (url) => { calls.push({ unexpectedFetch: url }); throw new Error('should not fetch legacy worker'); };
  const fn = makeLoadServerPhoto({ pgMode: true, sess, fetchImpl: fetchStub, legacyToken: 'should-not-be-used' });
  const url = await fn('v1:12345');
  ck('A2 PG 模式 v1:<id>：走底座 getAttachmentContent(id) 且不发旧 Worker 请求', url === 'blob:mock-1' && calls.length === 1 && calls[0].id === '12345' && !calls.some((c) => c.unexpectedFetch), JSON.stringify(calls));
}
{
  // A3 PG 模式 + 旧飞书 file_token：不向旧 Worker 发请求（禁止跨系统 token），返回 null
  const calls = [];
  const sess = { async getAttachmentContent(id) { calls.push({ id }); return { ok: true, blob: async () => ({ size: 16 }) }; } };
  const fetchStub = async (url) => { calls.push({ unexpectedFetch: url }); return { ok: true, blob: async () => ({ size: 8 }) }; };
  const fn = makeLoadServerPhoto({ pgMode: true, sess, fetchImpl: fetchStub, legacyToken: 'legacy-token-should-not-leak' });
  const url = await fn('tokLegacyPhoto001');
  ck('A3 PG 模式旧飞书 file_token：返回 null 且零网络请求（不把底座 token 发给旧 Worker）', url === null && calls.length === 0, JSON.stringify(calls));
}
{
  // A4 PG 模式 + 非法 v1 id：不发请求
  const calls = [];
  const sess = { async getAttachmentContent(id) { calls.push({ id }); return { ok: true, blob: async () => ({ size: 1 }) }; } };
  const fn = makeLoadServerPhoto({ pgMode: true, sess, fetchImpl: async () => { throw new Error('no net'); }, legacyToken: '' });
  const u1 = await fn('v1:../../etc/passwd');
  const u2 = await fn('v1:');
  ck('A4 PG 模式非法 v1 id（路径穿越/空 id）→ null 且不调用底座', u1 === null && u2 === null && calls.length === 0, JSON.stringify(calls));
}
{
  // A5 PG 模式附件被服务端拒绝（403）→ 返回 null（不残留破图逻辑由调用方处理）
  const sess = { async getAttachmentContent() { const e = new Error('forbidden'); e.status = 403; throw e; } };
  const fn = makeLoadServerPhoto({ pgMode: true, sess, fetchImpl: async () => { throw new Error('no net'); }, legacyToken: '' });
  const u = await fn('v1:99');
  ck('A5 PG 模式底座 403/异常 → 返回 null（不抛异常、不回退旧通道）', u === null);
}
{
  // A6 旧模式 401 → null（既有行为不变）
  const fn = makeLoadServerPhoto({ pgMode: false, sess: null, fetchImpl: async () => ({ ok: false, status: 401 }), legacyToken: 'expired' });
  const u = await fn('tokLegacyPhoto001');
  ck('A6 旧模式 401 → null（既有行为不变）', u === null);
}

console.log('===== B. HseSession.getAttachmentContent =====');
{
  // B1 正常：GET /hse-api/attachments/<id>/content，Authorization Bearer 底座令牌；URL 不含 token
  const reqs = [];
  const storage = { m: new Map([['hse_backend_access_token', 'pg-access-A'], ['hse_backend_refresh_token', 'pg-refresh-A']]), getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const fetchImpl = async (url, init) => {
    reqs.push({ url, method: init.method, auth: init.headers.Authorization, accept: init.headers.Accept });
    return { status: 200, ok: true, body: null, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  const sess = HseSession.createHseSession({ baseUrl: '/hse-api', storage, fetchImpl });
  const res = await sess.getAttachmentContent('456');
  ck('B1 GET /hse-api/attachments/456/content + Bearer 底座令牌', res.status === 200 && reqs.length === 1 && reqs[0].url === '/hse-api/attachments/456/content' && reqs[0].method === 'GET' && reqs[0].auth === 'Bearer pg-access-A', JSON.stringify(reqs));
  ck('B2 token 不出现在 URL 中', !reqs[0].url.includes('pg-access-A') && !reqs[0].url.includes('token'), reqs[0].url);
}
{
  // B3 401 → refresh → 重试一次成功
  const reqs = [];
  const storage = { m: new Map([['hse_backend_access_token', 'pg-old'], ['hse_backend_refresh_token', 'pg-refresh']]), getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const fetchImpl = async (url, init) => {
    reqs.push({ url, auth: init.headers && init.headers.Authorization });
    if (url === '/hse-api/auth/refresh') return { status: 200, ok: true, text: async () => JSON.stringify({ success: true, data: { accessToken: 'pg-new', refreshToken: 'TEST_ONLY_Aa1!136e3bb880ddc2cf' } }) };
    if (reqs.filter((r) => r.url.includes('/attachments/')).length === 1) return { status: 401, ok: false, text: async () => JSON.stringify({ success: false, message: 'expired' }) };
    return { status: 200, ok: true, body: null };
  };
  const sess = HseSession.createHseSession({ baseUrl: '/hse-api', storage, fetchImpl });
  const res = await sess.getAttachmentContent('789');
  const attReqs = reqs.filter((r) => r.url.includes('/attachments/'));
  ck('B3 401 → 单次 refresh → 重试带上新令牌成功', res.status === 200 && attReqs.length === 2 && attReqs[1].auth === 'Bearer pg-new', JSON.stringify(reqs));
  ck('B4 refresh 走 /hse-api/auth/refresh（既有机制，未改登录核心）', reqs.some((r) => r.url === '/hse-api/auth/refresh'));
}
{
  // B5 403 → 不刷新、直接抛错（HseApiError.status=403），且不触发旧通道
  const reqs = [];
  const storage = { m: new Map([['hse_backend_access_token', 'pg-access-B']]), getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const fetchImpl = async (url) => {
    reqs.push(url);
    return { status: 403, ok: false, text: async () => JSON.stringify({ success: false, message: '无权访问该附件', errorCode: 'ATTACHMENT_FORBIDDEN' }) };
  };
  const sess = HseSession.createHseSession({ baseUrl: '/hse-api', storage, fetchImpl });
  let err = null;
  try { await sess.getAttachmentContent('1'); } catch (e) { err = e; }
  ck('B5 403 → 抛 HseApiError(status=403)，不 refresh 不重试', !!err && err.status === 403 && reqs.length === 1, `${err && err.status}/${JSON.stringify(reqs)}`);
}
{
  // B6 非法 id（非纯数字）→ 直接校验拒绝，零网络
  const reqs = [];
  const sess = HseSession.createHseSession({ baseUrl: '/hse-api', storage: { getItem: () => 'x', setItem() {}, removeItem() {} }, fetchImpl: async (u) => { reqs.push(u); return { status: 200, ok: true }; } });
  let e1 = null; try { await sess.getAttachmentContent('abc'); } catch (e) { e1 = e; }
  let e2 = null; try { await sess.getAttachmentContent('12/../34'); } catch (e) { e2 = e; }
  ck('B6 非数字/路径穿越附件 id → 校验拒绝且零网络请求', !!e1 && !!e2 && e1.status === 400 && e2.status === 400 && reqs.length === 0, JSON.stringify(reqs));
}
{
  // B7 无令牌：不透传 Authorization 头，服务端 401 → 抛错
  const reqs = [];
  const storage = { m: new Map(), getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }, setItem(k, v) { this.m.set(k, v); }, removeItem(k) { this.m.delete(k); } };
  const sess = HseSession.createHseSession({ baseUrl: '/hse-api', storage, fetchImpl: async (url, init) => { reqs.push({ url, auth: init.headers && init.headers.Authorization }); return { status: 401, ok: false, text: async () => '{}' }; } });
  let err = null; try { await sess.getAttachmentContent('5'); } catch (e) { err = e; }
  ck('B7 无本地令牌 → 不带 Authorization 头；401 抛错（不伪造令牌）', !!err && err.status === 401 && reqs[0].auth === undefined, JSON.stringify(reqs));
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);