/* HSE-R10-WP-A：权限与身份安全修复专项测试（离线 mock，无真实网络/无生产库）
 * 覆盖：hazardGate 实时台账身份（不再信任 token.department）、调离/离职/同名/换绑/台账故障 fail-closed、
 *       ai-fill 路由部门门、照片身份手机号强一致、照片 token 替换越权。
 * 运行：node test/r10-wpa-identity-authorization-closure.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r10-wpa-mock-session-secret-0123456789';
const LEDGER_ID = 'tblR10Ledger';
const PROD_ID = 'tblR10Prod';
const HAZARD_ID = 'tblR10Hazard';
const ROSTER_ID = 'tblR10Roster';

const P = {
  an: '13900001001',      // 安环管理部 管理员
  anOld: '13900001002',   // 已调离安环管理部，旧 token 仍写安环管理部
  other: '13900001003',   // 非安环部门
  zhao: '13900001004',    // 普通管理员，有本人巡查照片
  li: '13900001005',      // 另一管理员，有本人巡查照片
};
// HSE-R21-WP-B：hazardGate 起改为实时台账 + 实时花名册在职双重校验，夹具补充花名册在职员工。
const ROSTER_ROWS = [
  { record_id: 'R1', fields: { '员工编码': 'R10-01', '姓名': '安管理', '所属部门': '安环管理部', '手机号': P.an, '用工关系状态': '在职', '职位': '安全员' } },
  { record_id: 'R2', fields: { '员工编码': 'R10-02', '姓名': '调离者', '所属部门': '作业中心', '手机号': P.anOld, '用工关系状态': '在职', '职位': '管理员' } },
  { record_id: 'R3', fields: { '员工编码': 'R10-03', '姓名': '外部人员', '所属部门': '作业中心', '手机号': P.other, '用工关系状态': '在职', '职位': '管理员' } },
  { record_id: 'R4', fields: { '员工编码': 'R10-04', '姓名': '赵管理', '所属部门': '安环管理部', '手机号': P.zhao, '用工关系状态': '在职', '职位': '管理员' } },
  { record_id: 'R5', fields: { '员工编码': 'R10-05', '姓名': '李管理', '所属部门': '安环管理部', '手机号': P.li, '用工关系状态': '在职', '职位': '管理员' } },
];
function ledgerRows() {
  return [
    { record_id: 'L1', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '安全员', '手机号': P.an, '分级': '管理员' } },
    { record_id: 'L2', fields: { '姓名': '调离者', '直接上级': '', '所属部门': '作业中心', '职位': '管理员', '手机号': P.anOld, '分级': '管理员' } },
    { record_id: 'L3', fields: { '姓名': '外部人员', '直接上级': '', '所属部门': '作业中心', '职位': '管理员', '手机号': P.other, '分级': '管理员' } },
    { record_id: 'L4', fields: { '姓名': '赵管理', '直接上级': '', '所属部门': '安环管理部', '职位': '管理员', '手机号': P.zhao, '分级': '管理员' } },
    { record_id: 'L5', fields: { '姓名': '李管理', '直接上级': '', '所属部门': '安环管理部', '职位': '管理员', '手机号': P.li, '分级': '管理员' } },
  ];
}
const T_ZHAO = 'tokR10ZhaoOwnPhoto01';
const T_LI = 'tokR10LiOtherPhoto002';
const PROD_ROWS = [
  { record_id: 'PR1', fields: { '巡查人ID': P.zhao, '违章照片': [{ file_token: T_ZHAO }], '整改后照片': [] } },
  { record_id: 'PR2', fields: { '巡查人ID': P.li, '违章照片': [{ file_token: T_LI }], '整改后照片': [] } },
];
const HAZARD_ROWS = [
  { record_id: 'HZ1', fields: { '隐患描述': 'TEST_ONLY_mock', '排查人ID': P.an, '排查人姓名': '安管理', '处理状态': '待整改' } },
];

let ledger = ledgerRows();
let ledgerMode = 'ok'; // ok | down | empty
globalThis.fetch = async (url, init) => {
  const u = String(url);
  const method = String((init && init.method) || 'GET').toUpperCase();
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    const items = [
      { table_id: LEDGER_ID, name: 'H5移动端身份表' },
      { table_id: PROD_ID, name: 'H5员工日常不安全行为台账' },
      { table_id: HAZARD_ID, name: 'H5隐患排查台账表' },
      { table_id: ROSTER_ID, name: 'H5花名册表' },
    ];
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes('/fields')) {
    return new Response(JSON.stringify({ code: 0, data: { items: [], has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    if (ledgerMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'ledger down' }), { status: 500 });
    const items = ledgerMode === 'empty' ? [] : ledger;
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: PROD_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${HAZARD_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: HAZARD_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: ROSTER_ROWS, has_more: false } }), { status: 200 });
  }
  const mm = u.match(/\/drive\/v1\/medias\/([^/]+)\/download/);
  if (mm) {
    return new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]), {
      status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '8' },
    });
  }
  if (u.startsWith('TEST_ONLY_https://ai.mock/')) return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), { status: 200 });
  throw new Error('UNMOCKED URL: ' + method + ' ' + u);
};
const ENV = {
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: 'app-r10', FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: LEDGER_ID, FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID, FS_HAZARD_TABLE_ID: HAZARD_ID,
  FS_ROSTER_TABLE_ID: ROSTER_ID,
  ROSTER_CACHE_TTL_MS: '0', WORKER_SESSION_SECRET: SECRET,
};

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, sub, role, department, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({
    iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department,
    iat: now, exp: now + 1800, jti: 'r10-' + sub + '-' + Math.random().toString(36).slice(2, 8),
    ...(extra.claims || {}),
  }, SECRET);
}
async function call(method, path, token, body) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = 'application/json';
  const res = await worker.fetch(new Request('https://worker.local' + path, {
    method, headers, ...(body ? { body: JSON.stringify(body) } : {}),
  }), ENV);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* binary/empty */ }
  return { status: res.status, json, text };
}
const hazardList = (t) => call('GET', '/api/mobile/hazard/list?scope=all', t);
async function photo(ft, token) {
  const res = await worker.fetch(new Request('https://worker.local/api/mobile/photo?ft=' + encodeURIComponent(ft), {
    method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {},
  }), ENV);
  const buf = await res.arrayBuffer();
  let json = null; try { json = JSON.parse(new TextDecoder().decode(buf)); } catch {}
  return { status: res.status, json, bytes: buf.byteLength };
}
function resetLedger() { ledger = ledgerRows(); ledgerMode = 'ok'; }
const ledgerRow = (name) => ledger.find((r) => r.fields['姓名'] === name);

const tAn = await tok('安管理', P.an, '管理员', '安环管理部');
const tAnForgedDept = await tok('安管理', P.an, '管理员', '作业中心'); // token 部门字段被改成非安环：仍应以台账为准
const tTransferred = await tok('调离者', P.anOld, '管理员', '安环管理部'); // 调离后旧 token 仍带安环
const tOtherForged = await tok('外部人员', P.other, '公司管理', '安环管理部');
const tPhoneMismatch = await tok('安管理', P.other, '管理员', '安环管理部');
const tGhost = await tok('未登记人员', P.other, '管理员', '安环管理部');
const tZhao = await tok('赵管理', P.zhao, '管理员', '安环管理部');
const tZhaoOldPhone = await tok('赵管理', P.li, '管理员', '安环管理部'); // 同名但手机号与台账不一致
const tLi = await tok('李管理', P.li, '管理员', '安环管理部');
const nowSec = Math.floor(Date.now() / 1000);
const tExpired = await signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: P.an, name: '安管理', role: '管理员', department: '安环管理部', iat: nowSec - 1000, exp: nowSec - 10, jti: 'r10-exp' }, SECRET);

console.log('===== A. hazardGate：服务端实时台账为准 =====');
resetLedger();
{
  let r = await hazardList(tAn);
  ck('A1 合法安环管理部 + 手机号一致 → 200', r.status === 200 && r.json && r.json.code === 'OK', `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(tAnForgedDept);
  ck('A2 合法台账身份但 token 部门字段被篡改 → 仍按台账放行（不信任 token.department）', r.status === 200, `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(tTransferred);
  ck('A3 已调离安环管理部，旧 token 仍写安环 → 403（权限滞留关闭）', r.status === 403 && r.json && r.json.code === 'FORBIDDEN_NOT_HAZARD_DEPT', `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(tOtherForged);
  ck('A4 非安环人员伪造 token.department=安环 + role=公司管理 → 403', r.status === 403 && r.json && r.json.code === 'FORBIDDEN_NOT_HAZARD_DEPT', `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(tPhoneMismatch);
  ck('A5 token 手机号与台账手机号不一致 → 403 fail-closed', r.status === 403 && r.json && r.json.code === 'VIEW_IDENTITY_UNRESOLVED', `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(tGhost);
  ck('A6 台账中不存在的人员 → 403', r.status === 403, `${r.status}/${r.json && r.json.code}`);
  r = await hazardList(null);
  ck('A7 无身份 → 401', r.status === 401, `${r.status}`);
  r = await hazardList(tExpired);
  ck('A8 过期身份 → 401', r.status === 401, `${r.status}`);

  // 同名不同人：台账出现两条“安管理”，必须拒绝
  ledger.push({ record_id: 'L9', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '管理员', '手机号': '13900001999', '分级': '管理员' } });
  r = await hazardList(tAn);
  ck('A9 同名不同人（台账重名）→ 403', r.status === 403 && r.json && r.json.code === 'VIEW_IDENTITY_UNRESOLVED', `${r.status}/${r.json && r.json.code}`);
  resetLedger();

  // 台账读取异常 → 502，不得凭 token 放行
  ledgerMode = 'down';
  r = await hazardList(tAn);
  ck('A10 台账查询异常 → 502 fail-closed', r.status === 502, `${r.status}/${r.json && r.json.code}`);
  ledgerMode = 'empty';
  r = await hazardList(tAn);
  ck('A11 台账为空 → 403 不得凭 token 放行', r.status === 403, `${r.status}/${r.json && r.json.code}`);
  resetLedger();
}

console.log('===== B. hazard/ai-fill 路由不得绕过部门门 =====');
{
  resetLedger();
  const body = { image: 'data:image/jpeg;base64,AAA' };
  let r = await call('POST', '/api/mobile/hazard/ai-fill', tOtherForged, body);
  ck('B1 伪造安环部门的非安环人员调用 ai-fill → 403', r.status === 403 && r.json && r.json.code === 'FORBIDDEN_NOT_HAZARD_DEPT', `${r.status}/${r.json && r.json.code}`);
  r = await call('POST', '/api/mobile/hazard/ai-fill', tAn, body);
  ck('B2 合法安环人员调用 ai-fill 通过部门门（未配置 provider → ai_disabled）', r.status === 200 && r.json && r.json.ai_disabled === true, `${r.status}/${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/mobile/hazard/ai-fill', null, body);
  ck('B3 未登录调用 ai-fill → 401', r.status === 401, `${r.status}`);
}

console.log('===== C. 照片身份手机号强一致 + 跨人员照片替换 =====');
{
  resetLedger();
  let r = await photo(T_ZHAO, tZhao);
  ck('C1 赵管理手机号一致读本人照片 → 200', r.status === 200 && r.bytes === 8, `${r.status}/${r.bytes}`);
  r = await photo(T_LI, tZhao);
  ck('C2 赵管理把 ft 替换为李管理照片 → 403', r.status === 403, `${r.status}/${r.json && r.json.code}`);
  r = await photo(T_ZHAO, tZhaoOldPhone);
  ck('C3 同名但 token 手机号与台账不一致 → 403（不再用台账手机号兜底）', r.status === 403 && r.json && r.json.code === 'PHOTO_IDENTITY_UNRESOLVED', `${r.status}/${r.json && r.json.code}`);
  // 安管理把手机号换成别人的，姓名仍唯一且角色合法 → 仍必须拒绝
  r = await photo(T_ZHAO, tPhoneMismatch);
  ck('C4 手机号被换绑后旧 token 读照片 → 403', r.status === 403 && r.json && r.json.code === 'PHOTO_IDENTITY_UNRESOLVED', `${r.status}/${r.json && r.json.code}`);
  r = await photo(T_ZHAO, tExpired);
  ck('C5 过期身份读照片 → 401', r.status === 401, `${r.status}`);
  r = await photo(T_ZHAO, null);
  ck('C6 无身份读照片 → 401', r.status === 401, `${r.status}`);

  // 台账不可用 → 502，不放行
  ledgerMode = 'down';
  r = await photo(T_ZHAO, tZhao);
  ck('C7 照片身份台账异常 → 502 fail-closed', r.status === 502, `${r.status}/${r.json && r.json.code}`);
  resetLedger();

  // 离职：从台账删除赵管理后旧 token 不再可读
  ledger = ledger.filter((x) => x.fields['姓名'] !== '赵管理');
  r = await photo(T_ZHAO, tZhao);
  ck('C8 人员离职（台账移除）后旧 token 读照片 → 403', r.status === 403, `${r.status}/${r.json && r.json.code}`);
  resetLedger();
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);
