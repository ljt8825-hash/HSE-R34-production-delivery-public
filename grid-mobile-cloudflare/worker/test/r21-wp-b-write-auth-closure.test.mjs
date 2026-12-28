/* HSE-R21-WP-B：Worker 写接口实时身份授权闭环专项测试（离线 mock，无真实网络/无生产库）
 * 覆盖：
 *  A. resolveLiveWriteActor：在职/离职/停用/调岗/角色变更/部门scope变化/手机号变化/台账故障/花名册故障/重复手机号/重名/缓存过期与未过期
 *  B. resolveAssigneeLive：在职、离职、停用、公司管理、重复、台账不一致
 *  C. 路由级接线：upload/password/patrol submit/patrol attach/hazard submit/assign/rectify/review/assign/wx bind
 *     每个写入口在身份不满足时都在任何写入前 fail-closed；正常在职人员可进入业务（至少验证写前门放行）
 * 运行：node test/r21-wp-b-write-auth-closure.test.mjs
 */
const workerMod = await import('../index.js');
const {
  signJwtHs256, resolveLiveWriteActor, resolveAssigneeLive, verifyLiveWriteIdentity,
  handleUploadImage, handlePasswordChange, handlePatrolSubmit, handlePatrolAttach,
  handleHazardSubmit, handleHazardAssign, handleHazardRectify, handleHazardReview,
  handleAssign, handleWxBind, mapLedgerRecord, mapRosterRecord,
} = workerMod;

const SECRET = 'TEST_ONLY_r21-wpb-mock-session-secret-0123456789';
const LEDGER_ID = 'tblR21Ledger';
const ROSTER_ID = 'tblR21Roster';
const PROD_ID = 'tblR21Prod';
const HAZARD_ID = 'tblR21Hazard';
const P = {
  admin: '13900004000',   // 安环管理部 公司管理
  mgr: '13900004001',     // 宁城街道片区 经理
  emp: '13900004002',     // 宁城街道一班 管理员（接收人）
  comp2: '13900004003',   // 安环管理部 公司管理（公司管理接收人）
};

function ledgerRows() {
  return [
    { record_id: 'L0', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '公司管理', '手机号': P.admin, '分级': '公司管理' } },
    { record_id: 'L1', fields: { '姓名': '刘经理', '直接上级': '安管理', '所属部门': '宁城街道片区', '职位': '乡镇作业中心经理', '手机号': P.mgr, '分级': '经理' } },
    { record_id: 'L2', fields: { '姓名': '王员工', '直接上级': '刘经理', '所属部门': '宁城街道一班', '职位': '管理员', '手机号': P.emp, '分级': '管理员' } },
    { record_id: 'L3', fields: { '姓名': '陈管理', '直接上级': '', '所属部门': '安环管理部', '职位': '公司管理', '手机号': P.comp2, '分级': '公司管理' } },
  ];
}
function rosterRows() {
  return [
    { record_id: 'R0', fields: { '员工编码': 'E000', '姓名': '安管理', '用工关系状态': '在职', '所属部门': '安环管理部', '负责区域（在职）': '安环管理部', '职位': '公司管理', '手机号': P.admin } },
    { record_id: 'R1', fields: { '员工编码': 'E001', '姓名': '刘经理', '用工关系状态': '在职', '所属部门': '宁城街道片区', '负责区域（在职）': '宁城街道片区', '职位': '乡镇作业中心经理', '手机号': P.mgr } },
    { record_id: 'R2', fields: { '员工编码': 'E002', '姓名': '王员工', '用工关系状态': '在职', '所属部门': '宁城街道一班', '负责区域（在职）': '宁城街道一班', '职位': '管理员', '手机号': P.emp } },
    { record_id: 'R3', fields: { '员工编码': 'E003', '姓名': '陈管理', '用工关系状态': '在职', '所属部门': '安环管理部', '负责区域（在职）': '安环管理部', '职位': '公司管理', '手机号': P.comp2 } },
  ];
}

const mapL = (rows) => rows.map((r) => mapLedgerRecord({ record_id: r.record_id, fields: r.fields }));
const mapR = (rows) => rows.map((r) => mapRosterRecord({ record_id: r.record_id, fields: r.fields }));
let ledger = ledgerRows();
let roster = rosterRows();
const curL = () => mapL(ledger);
const curR = () => mapR(roster);
let ledgerMode = 'ok';   // ok | down | empty
let rosterMode = 'ok';   // ok | down
let writeCount = 0;
let rosterScans = 0;
const rosterStatusRow = (name, status) => roster.find((r) => r.fields['姓名'] === name).fields['用工关系状态'] = status;

const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(url) { const v = cacheStore.get(String(url)); return v ? v.clone() : undefined; },
    async put(url, res) { cacheStore.set(String(url), res.clone()); },
  },
};
globalThis.fetch = async (url, init) => {
  const u = String(url);
  const method = String((init && init.method) || 'GET').toUpperCase();
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    const items = [
      { table_id: LEDGER_ID, name: 'H5移动端身份表' },
      { table_id: ROSTER_ID, name: 'H5花名册表' },
      { table_id: PROD_ID, name: 'H5员工日常不安全行为台账' },
      { table_id: HAZARD_ID, name: 'H5隐患排查台账表' },
    ];
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes('/fields')) {
    return new Response(JSON.stringify({ code: 0, data: { items: [], has_more: false } }), { status: 200 });
  }
  if (method !== 'GET') writeCount++;   // 任何非 GET 上游请求都记为“发生写入/副作用”
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    if (ledgerMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'ledger down' }), { status: 500 });
    const items = ledgerMode === 'empty' ? [] : ledger;
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER_ID}/records`)) {
    rosterScans++;
    if (rosterMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'roster down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: roster, has_more: false } }), { status: 200 });
  }
  if (u.includes('/records/batch_create')) {
    return new Response(JSON.stringify({ code: 0, data: { records: [{ record_id: 'NEW1', fields: {} }] } }), { status: 200 });
  }
  if (u.includes('/records/batch_update') || method === 'PUT') {
    return new Response(JSON.stringify({ code: 0, data: { record: { record_id: 'X1', fields: {} } } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/records`) || u.includes(`/tables/${HAZARD_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: [], has_more: false } }), { status: 200 });
  }
  throw new Error('UNMOCKED URL: ' + method + ' ' + u);
};

const ENV = {
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: 'app-r21', FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_IDENTITY_TABLE_ID: LEDGER_ID, FS_LEDGER_TABLE_ID: LEDGER_ID, FS_ROSTER_TABLE_ID: ROSTER_ID,
  FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID, FS_HAZARD_TABLE_ID: HAZARD_ID,
  ROSTER_CACHE_TTL_MS: '1800', WORKER_SESSION_SECRET: SECRET, WX_APP_TOKEN: 'TEST_ONLY_wx-mock',
  LEGACY_WPS_RECORD_CREATE_ENABLED: 'false',
};

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, sub, role, department) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({
    iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department,
    iat: now, exp: now + 1800, jti: 'r21-' + sub + '-' + Math.random().toString(36).slice(2, 8), pwd: 1,
  }, SECRET);
}
function reset() {
  ledger = ledgerRows(); roster = rosterRows();
  ledgerMode = 'ok'; rosterMode = 'ok'; writeCount = 0; rosterScans = 0;
}
const tAdmin = await tok('安管理', P.admin, '公司管理', '安环管理部');
const tEmp = await tok('王员工', P.emp, '管理员', '宁城街道一班');
const tMgr = await tok('刘经理', P.mgr, '经理', '宁城街道片区');

console.log('===== A. resolveLiveWriteActor：10 类身份场景 =====');
{
  reset();
  let r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A1 正常在职人员 → ok，字段取实时台账', r.ok && r.phone === P.emp && r.department === '宁城街道一班' && r.role === '管理员', JSON.stringify(r));

  rosterStatusRow('王员工', '离职');
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A2 离职人员 → 403 LIVE_EMPLOYEE_INACTIVE', !r.ok && r.code === 'LIVE_EMPLOYEE_INACTIVE', JSON.stringify(r));

  rosterStatusRow('王员工', '停用');
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A3 停用人员 → 403 LIVE_EMPLOYEE_INACTIVE', !r.ok && r.code === 'LIVE_EMPLOYEE_INACTIVE', JSON.stringify(r));

  reset();
  ledger.find((x) => x.fields['姓名'] === '王员工').fields['所属部门'] = '大曹镇一班';
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A4a 调岗人员：旧 Session 部门不作授权依据，按实时台账新部门', r.ok && r.department === '大曹镇一班', JSON.stringify(r));

  ledger.find((x) => x.fields['姓名'] === '王员工').fields['分级'] = '公司管理';
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A4b 角色变更为公司管理：以实时台账为准 isCompany=true', r.ok && r.role === '公司管理' && r.isCompany === true, JSON.stringify(r));

  ledger.find((x) => x.fields['姓名'] === '王员工').fields['分级'] = '管理员';
  ledger.find((x) => x.fields['姓名'] === '王员工').fields['手机号'] = '13900004999';
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), curR());
  ck('A6 手机号变化：旧 Session 手机号在台账找不到 → 403 LIVE_IDENTITY_UNRESOLVED', !r.ok && r.code === 'LIVE_IDENTITY_UNRESOLVED', JSON.stringify(r));

  reset();
  const dupLedger = ledger.concat([{ record_id: 'L9', fields: { '姓名': '王员工', '所属部门': '宁城街道一班', '手机号': P.emp, '分级': '管理员' } }]);
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, mapL(dupLedger), curR());
  ck('A9a 台账重复手机号 → 403 LIVE_IDENTITY_UNRESOLVED', !r.ok && r.code === 'LIVE_IDENTITY_UNRESOLVED', JSON.stringify(r));

  reset();
  const dupRoster = roster.concat([{ record_id: 'R9', fields: { '员工编码': 'E009', '姓名': '王员工', '用工关系状态': '在职', '手机号': P.emp } }]);
  r = resolveLiveWriteActor({ sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' }, curL(), mapR(dupRoster));
  ck('A9b 花名册重复手机号 → 403 LIVE_EMPLOYEE_UNRESOLVED', !r.ok && r.code === 'LIVE_EMPLOYEE_UNRESOLVED', JSON.stringify(r));
}

console.log('===== B. verifyLiveWriteIdentity：故障/缓存场景 =====');
{
  reset();
  let r = await verifyLiveWriteIdentity(ENV, { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID }, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B1 正常在职 → ok，并返回实时 rosterRaw', r.ok && Array.isArray(r.rosterRaw) && r.rosterRaw.length === 4, JSON.stringify(r && { ok: r.ok, code: r.code }));

  ledgerMode = 'down';
  r = await verifyLiveWriteIdentity(ENV, { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID }, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B2 台账不可用 → 502 IDENTITY_UNAVAILABLE（fail-closed）', !r.ok && r.status === 502 && r.code === 'IDENTITY_UNAVAILABLE', JSON.stringify(r));
  reset();

  rosterMode = 'down';
  r = await verifyLiveWriteIdentity(ENV, { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID }, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B3 花名册不可用 → 502 ROSTER_UNAVAILABLE（不回退旧缓存）', !r.ok && r.status === 502 && r.code === 'ROSTER_UNAVAILABLE', JSON.stringify(r));
  reset();

  const cfg = { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID };
  r = await verifyLiveWriteIdentity(ENV, cfg, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B4a 缓存已写入后正常在职', r.ok, '');
  rosterStatusRow('王员工', '离职');
  r = await verifyLiveWriteIdentity(ENV, cfg, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B4b 花名册缓存未过期但实时已离职 → 仍 403 LIVE_EMPLOYEE_INACTIVE（写前绕缓存）', !r.ok && r.code === 'LIVE_EMPLOYEE_INACTIVE', JSON.stringify(r));
  reset();
  const scansBefore = rosterScans;
  r = await verifyLiveWriteIdentity(ENV, cfg, { sub: P.emp, name: '王员工', department: '宁城街道一班', role: '管理员' });
  ck('B4c 每次写校验都真实扫描花名册（增加 1 次）', r.ok && rosterScans === scansBefore + 1, `before=${scansBefore} after=${rosterScans}`);
  reset();
}

console.log('===== C. resolveAssigneeLive：接收人实时身份 =====');
{
  reset();
  const actor = await verifyLiveWriteIdentity(ENV, { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID }, { sub: P.admin, name: '安管理', department: '安环管理部', role: '公司管理' });
  let r = resolveAssigneeLive(actor, P.emp, '王员工');
  ck('C1 合法在职接收人 → ok', r.ok && r.phone === P.emp && r.name === '王员工', JSON.stringify(r));

  r = resolveAssigneeLive(actor, P.comp2, '陈管理');
  ck('C2 公司管理账号 → 403 ASSIGNEE_IS_COMPANY', !r.ok && r.code === 'ASSIGNEE_IS_COMPANY', JSON.stringify(r));

  actor.rosterRows.find((x) => x.name === '王员工').status = '离职';
  r = resolveAssigneeLive(actor, P.emp, '王员工');
  ck('C3 离职接收人 → 403 ASSIGNEE_INACTIVE', !r.ok && r.code === 'ASSIGNEE_INACTIVE', JSON.stringify(r));

  actor.rosterRows.find((x) => x.name === '王员工').status = '停用';
  r = resolveAssigneeLive(actor, P.emp, '王员工');
  ck('C4 停用接收人 → 403 ASSIGNEE_INACTIVE', !r.ok && r.code === 'ASSIGNEE_INACTIVE', JSON.stringify(r));

  reset();
  r = resolveAssigneeLive(actor, '13900009999', '不存在');
  ck('C5 花名册无此人 → 403 ASSIGNEE_UNRESOLVED', !r.ok && r.code === 'ASSIGNEE_UNRESOLVED', JSON.stringify(r));

  reset();
  rosterStatusRow('王员工', '在职');
  const actor2 = { ...actor, rosterRows: actor.rosterRows.concat([{ recordId: 'R9', code: 'E009', name: '王员工', status: '在职', phone: P.emp }]) };
  r = resolveAssigneeLive(actor2, P.emp, '王员工');
  ck('C6 花名册重复手机号 → 403 ASSIGNEE_UNRESOLVED', !r.ok && r.code === 'ASSIGNEE_UNRESOLVED', JSON.stringify(r));

  reset();
  const actorFresh = await verifyLiveWriteIdentity(ENV, { fileId: 'app-r21', ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID }, { sub: P.admin, name: '安管理', department: '安环管理部', role: '公司管理' });
  const actor3 = { ...actorFresh, ledgerRows: actorFresh.ledgerRows.map((x) => x.phone === P.emp ? { ...x, name: '王员工改名' } : x) };
  r = resolveAssigneeLive(actor3, P.emp, '王员工');
  ck('C7 台账姓名与花名册不一致 → 403 ASSIGNEE_UNRESOLVED', !r.ok && r.code === 'ASSIGNEE_UNRESOLVED', JSON.stringify(r));
  reset();
}

console.log('===== D. 路由级接线：每个写入口在身份异常时写入前 fail-closed =====');
function req(path, token, body) {
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  return new Request('https://worker.local' + path, { method: 'POST', headers, body: JSON.stringify(body || {}) });
}
const routes = [
  ['POST /api/mobile/upload', (t) => handleUploadImage(req('/api/mobile/upload', t, {}), ENV)],
  ['POST /api/mobile/auth/password', (t) => handlePasswordChange(req('/api/mobile/auth/password', t, { old_password: 'x', new_password: 'newpass123', confirm_password: 'newpass123' }), ENV)],
  ['POST /api/mobile/patrol/submit', (t) => handlePatrolSubmit(req('/api/mobile/patrol/submit', t, { problem_type: '一般问题', description: '测试' }), ENV, {})],
  ['POST /api/mobile/patrol/attach', (t) => handlePatrolAttach(req('/api/mobile/patrol/attach', t, { record_id: 'P1', kind: 'scene', file_token: 'ft' }), ENV)],
  ['POST /api/mobile/hazard/submit', (t) => handleHazardSubmit(req('/api/mobile/hazard/submit', t, { description: '测试隐患', category: '其他' }), ENV, {})],
  ['POST /api/mobile/hazard/assign', (t) => handleHazardAssign(req('/api/mobile/hazard/assign', t, { record_id: 'H1', assignee_id: P.emp }), ENV)],
  ['POST /api/mobile/hazard/rectify', (t) => handleHazardRectify(req('/api/mobile/hazard/rectify', t, { record_id: 'H1', note: '已整改' }), ENV)],
  ['POST /api/mobile/hazard/review', (t) => handleHazardReview(req('/api/mobile/hazard/review', t, { record_id: 'H1', action: 'pass' }), ENV)],
  ['POST /api/mobile/assign', (t) => handleAssign(req('/api/mobile/assign', t, { record_id: 'P1', assignee_id: P.emp, assignee_name: '王员工' }), ENV)],
  ['POST /api/mobile/wx/bind', (t) => handleWxBind(req('/api/mobile/wx/bind', t, { uid: 'TEST_ONLY_UID_mock' }), ENV)],
];
for (const [label, fn] of routes) {
  reset();
  rosterStatusRow('安管理', '离职');
  writeCount = 0;
  let res;
  try { res = await fn(tAdmin); } catch { res = null; }
  let body = null; let text = ''; if (res) { text = await res.text(); try { body = JSON.parse(text); } catch {} }
  ck(`D1 ${label}：离职人员 → 403 且无上游写入`, !!res && res.status === 403 && writeCount === 0 && body && body.code === 'LIVE_EMPLOYEE_INACTIVE', `status=${res && res.status} writes=${writeCount} body=${text.slice(0, 140)}`);

  reset();
  rosterMode = 'down';
  writeCount = 0;
  try { res = await fn(tAdmin); } catch { res = null; }
  body = null; text = ''; if (res) { text = await res.text(); try { body = JSON.parse(text); } catch {} }
  ck(`D2 ${label}：花名册故障 → 502 且无上游写入`, !!res && res.status === 502 && writeCount === 0 && body && body.code === 'ROSTER_UNAVAILABLE', `status=${res && res.status} writes=${writeCount} body=${text.slice(0, 140)}`);

  reset();
  ledgerMode = 'down';
  writeCount = 0;
  try { res = await fn(tAdmin); } catch { res = null; }
  body = null; text = ''; if (res) { text = await res.text(); try { body = JSON.parse(text); } catch {} }
  ck(`D3 ${label}：台账故障 → 502 且无上游写入`, !!res && res.status === 502 && writeCount === 0 && body && body.code === 'IDENTITY_UNAVAILABLE', `status=${res && res.status} writes=${writeCount} body=${text.slice(0, 140)}`);

  // 正向控制：在职人员不被身份门拦截（可能因 body 字段不完整/业务字段缺失返回 4xx，但不得是身份门错误，且可以进入业务层）
  reset();
  writeCount = 0;
  try { res = await fn(tAdmin); } catch { res = null; }
  body = null; text = ''; if (res) { text = await res.text(); try { body = JSON.parse(text); } catch {} }
  const identityBlocked = ['LIVE_EMPLOYEE_INACTIVE', 'LIVE_EMPLOYEE_UNRESOLVED', 'LIVE_IDENTITY_UNRESOLVED', 'LIVE_IDENTITY_STALE', 'IDENTITY_UNAVAILABLE', 'ROSTER_UNAVAILABLE', 'ROSTER_NOT_CONFIGURED', 'IDENTITY_NOT_CONFIGURED'].includes(body && body.code);
  ck(`D4 ${label}：在职人员通过身份门（不被实时身份守卫拦截）`, !!res && !identityBlocked, `status=${res && res.status} body=${text.slice(0, 160)}`);
}

reset();
console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);
