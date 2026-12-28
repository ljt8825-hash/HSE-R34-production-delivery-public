/* HSE-R21-WP-A：/wps/records/create 默认 fail-closed + 显式兼容开关 + 方法门禁
 * 注意：该路由位于 PWD_GUARDED_ROUTES，外层先要求 Worker Session（pwd=1），
 * 内层 handleRecordCreate 再验 JWT_VERIFY_SECRET；默认无开关时在双门之后仍直接 410。
 */
const workerMod = await import('../index.js');
const { signJwtHs256 } = workerMod;
const WS = 'r21-wp-a-worker-session-secret-0123456789';
const LEGACY = 'r21-wp-a-legacy-jwt-secret-0123456789';
let fetchCalls = 0;
let batchBodies = [];
globalThis.fetch = async (url, init) => {
  fetchCalls++;
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'mock', expire: 7200 }), { status: 200 });
  }
  if (u.includes('/records/batch_create')) {
    batchBodies.push(JSON.parse(String(init.body || '{}')));
    return new Response(JSON.stringify({ code: 0, data: { records: [{ record_id: 'rec-wp-a-1' }] } }), { status: 200 });
  }
  throw new Error('UNMOCKED_URL ' + u);
};
const ENV = {
  FS_APP_TOKEN: 'TEST_ONLY_Aa1!91c1b8d7ea497183', FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: 'tblLedger', FS_IDENTITY_TABLE_ID: 'tblLedger', FS_ROSTER_TABLE_ID: 'tblRoster', FS_PATROL_PRODUCTION_TABLE_ID: 'tblProd', FS_HAZARD_TABLE_ID: 'tblHazard',
  JWT_VERIFY_SECRET: LEGACY, WORKER_SESSION_SECRET: WS,
};
const now = Math.floor(Date.now() / 1000);
async function workerToken(secret = WS) {
  return signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: '13900003001', name: '张三', role: '管理员', department: '宁城街道片区', iat: now, exp: now + 1800, jti: 'wp-a-' + Math.random().toString(36).slice(2, 8), pwd: 1 }, secret);
}
async function legacyToken(secret = LEGACY) {
  return signJwtHs256({ iss: 'hse-local', aud: 'hse-worker', sub: 'u1', role: 'admin', iat: now, exp: now + 3600 }, secret);
}
let pass = 0, failn = 0;
function ck(name, cond, detail = '') { if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); } }
async function call(body, env, token = '', method = 'POST') {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  return workerMod.default.fetch(new Request('https://worker.local/wps/records/create', { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body) }), env);
}
const body = { records: [{ '姓名': '张三', '日期': '2026-12-27' }] };

let r = await call(body, ENV, await workerToken());
let j = await r.json();
ck('A1 默认未授权开关（已通过外层 Worker Session）→ 410 LEGACY_WPS_RECORD_CREATE_DISABLED', r.status === 410 && j.code === 'LEGACY_WPS_RECORD_CREATE_DISABLED', `${r.status}/${j.code}`);
ck('A2 默认拒绝不触达上游/不写主台账', fetchCalls === 0 && batchBodies.length === 0, `fetch=${fetchCalls}/batch=${batchBodies.length}`);

r = await call(body, ENV);
j = await r.json();
ck('A3 无 Worker Session → 外层门 401（未进入旧 JWT 逻辑）', r.status === 401 && j.code === 'UNAUTHORIZED' && fetchCalls === 0, `${r.status}/${j.code}`);

r = await call(body, { ...ENV, LEGACY_WPS_RECORD_CREATE_ENABLED: 'true' }, await workerToken(), 'GET');
j = await r.json();
ck('A4 非 POST 方法 → 405 METHOD_NOT_ALLOWED', r.status === 405 && j.code === 'METHOD_NOT_ALLOWED', `${r.status}/${j.code}`);

r = await call(body, { ...ENV, LEGACY_WPS_RECORD_CREATE_ENABLED: 'true' }, await workerToken());
j = await r.json();
ck('A5 显式开启 + Worker Session 但不是旧 JWT 密钥 → 内层 401', r.status === 401 && j.code === 'UNAUTHORIZED' && fetchCalls === 0, `${r.status}/${j.code}`);

// 显式开启且 JWT secret 与 Worker Session secret 相同的兼容场景（仅用于证明开关开启后旧逻辑仍保留白名单保护）
const compatEnv = { ...ENV, LEGACY_WPS_RECORD_CREATE_ENABLED: 'true', JWT_VERIFY_SECRET: WS };
r = await call(body, compatEnv, await workerToken(WS));
j = await r.json();
ck('A6 显式开启 + 双验签通过 → 200 兼容写入', r.status === 200 && j.success === true && j.recordIds?.[0] === 'rec-wp-a-1' && batchBodies.length === 1, `${r.status}/${j.code}/batch=${batchBodies.length}`);

r = await call({ records: [{ '身份证号': 'X', '手机号': '13900000000' }] }, compatEnv, await workerToken(WS));
j = await r.json();
ck('A7 显式开启时受保护/非白名单字段仍被剥离 → 400', r.status === 400 && j.code === 'BAD_REQUEST' && batchBodies.length === 1, `${r.status}/${j.code}`);

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);