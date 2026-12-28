/* HSE-R08-WPH（NEW-H-04）：旧 token 角色越权收口专项测试（离线 mock）
 * 覆盖：resolveViewScope 全部入口（patrol/records 列表与 ?id= 详情、patrol/attach）、
 *       assign、patrol/submit(assign_to)；合法公司管理/乡镇经理/普通员工；旧 token 高权限残留；
 *       token.sub 与台账手机号不一致；台账组织关系变化/降权后立即生效；未登录/身份不存在。
 * 运行：node test/r08-wph-view-scope-auth-closure.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r08-wph-view-scope-mock-secret-0123456789';
const APP = 'TEST_ONLY_r08-wph-mock-app-token';
const LEDGER = 'tblWphLedger01';
const PATROL = 'tblWphPatrol01';
const ROSTER = 'tblWphRoster01';

const PH = {
  co: '13900001101', mgr1: '13900001102', adm1: '13900001103',
  mgr2: '13900001104', adm2: '13900001105', emp: '13900001106',
};

function makeLedger() {
  return [
    { record_id: 'WL1', fields: { 姓名: '公司陈总', 直接上级: '', 所属部门: '安环管理部', 职位: '负责人', 手机号: PH.co, 分级: '公司管理' } },
    { record_id: 'WL2', fields: { 姓名: '刘经理', 直接上级: '公司陈总', 所属部门: '宁城街道片区', 职位: '乡镇作业中心经理', 手机号: PH.mgr1, 分级: '乡镇作业中心经理' } },
    { record_id: 'WL3', fields: { 姓名: '赵管理', 直接上级: '刘经理', 所属部门: '宁城街道一班', 职位: '管理员', 手机号: PH.adm1, 分级: '管理员' } },
    { record_id: 'WL4', fields: { 姓名: '李经理', 直接上级: '公司陈总', 所属部门: '大曹镇片区', 职位: '乡镇作业中心经理', 手机号: PH.mgr2, 分级: '乡镇作业中心经理' } },
    { record_id: 'WL5', fields: { 姓名: '李管理', 直接上级: '李经理', 所属部门: '大曹镇一班', 职位: '管理员', 手机号: PH.adm2, 分级: '管理员' } },
    { record_id: 'WL6', fields: { 姓名: '王员工', 直接上级: '刘经理', 所属部门: '宁城街道一班', 职位: '保洁员', 手机号: PH.emp, 分级: '员工' } },
  ];
}
let LEDGER_ROWS = makeLedger();

function makePatrol() {
  return [
    { record_id: 'WPRZHAO001', fields: { 巡查人ID: PH.adm1, 日期: 1760490000000, 描述: '赵的记录', 违章行为: '无', 违章照片: [], 整改后照片: [] } },
    { record_id: 'WPRWANG001', fields: { 巡查人ID: PH.emp, 日期: 1760490001000, 描述: '王的记录', 违章行为: '无', 违章照片: [], 整改后照片: [] } },
    { record_id: 'WPRLIU0001', fields: { 巡查人ID: PH.mgr1, 日期: 1760490002000, 描述: '刘的记录', 违章行为: '无', 违章照片: [], 整改后照片: [] } },
    { record_id: 'WPRLIM0001', fields: { 巡查人ID: PH.adm2, 日期: 1760490003000, 描述: '李管理的记录', 违章行为: '无', 违章照片: [], 整改后照片: [] } },
  ];
}
let PATROL_ROWS = makePatrol();

const ROSTER_ROWS = [
  { record_id: 'WR1', fields: { 员工编码: 'W001', 姓名: '公司陈总', 所属部门: '安环管理部', '负责区域（在职）': '安环管理部', 职位: '负责人', 手机号: PH.co, 用工关系状态: '在职' } },
  { record_id: 'WR2', fields: { 员工编码: 'W002', 姓名: '刘经理', 所属部门: '宁城街道片区', '负责区域（在职）': '宁城街道片区', 职位: '乡镇作业中心经理', 手机号: PH.mgr1, 用工关系状态: '在职' } },
  { record_id: 'WR3', fields: { 员工编码: 'W003', 姓名: '赵管理', 所属部门: '宁城街道一班', '负责区域（在职）': '宁城街道一班', 职位: '管理员', 手机号: PH.adm1, 用工关系状态: '在职' } },
  { record_id: 'WR4', fields: { 员工编码: 'W004', 姓名: '李经理', 所属部门: '大曹镇片区', '负责区域（在职）': '大曹镇片区', 职位: '乡镇作业中心经理', 手机号: PH.mgr2, 用工关系状态: '在职' } },
  { record_id: 'WR5', fields: { 员工编码: 'W005', 姓名: '李管理', 所属部门: '大曹镇一班', '负责区域（在职）': '大曹镇一班', 职位: '管理员', 手机号: PH.adm2, 用工关系状态: '在职' } },
  { record_id: 'WR6', fields: { 员工编码: 'W006', 姓名: '王员工', 所属部门: '宁城街道一班', '负责区域（在职）': '宁城街道一班', 职位: '保洁员', 手机号: PH.emp, 用工关系状态: '在职' } },
];

const FIELD_NAMES = ['巡查人ID', '巡查时间', '幂等键', '违章照片', '整改后照片', '检查时间', '是否三违', '违章行为', '违章人员姓名', '备注', '日期', '描述', '片区|班组', '来源',
  '整改接收人ID', '整改接收人', '责任单位', '整改状态', '指派人ID', '指派人姓名', '指派人单位', '派发时间', '完成时间', '整改说明', '派发链路ID', '派发链路'];

let createdCount = 0;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  const method = String((init && init.method) || 'GET').toUpperCase();
  if (u.includes('/auth/v3/tenant_access_token/internal')) return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    return new Response(JSON.stringify({ code: 0, data: { items: [{ table_id: LEDGER, name: 'H5移动端身份表' }, { table_id: PATROL, name: 'H5员工日常不安全行为台账' }, { table_id: ROSTER, name: 'H5花名册表' }], has_more: false } }), { status: 200 });
  }
  if (u.includes('/fields')) {
    return new Response(JSON.stringify({ code: 0, data: { items: FIELD_NAMES.map((n) => ({ field_name: n, type: 1 })), field: { field_name: 'TEST_ONLY_mock' }, has_more: false } }), { status: 200 });
  }
  if (u.includes('/records/search')) return new Response(JSON.stringify({ code: 0, data: { items: [], has_more: false } }), { status: 200 });
  const recM = u.match(/\/tables\/([^/?]+)\/records\/([^/?]+)/);
  if (recM && recM[1] !== 'search') {
    const tid = recM[1]; const rid = recM[2];
    const arr = tid === LEDGER ? LEDGER_ROWS : (tid === ROSTER ? ROSTER_ROWS : PATROL_ROWS);
    const row = arr.find((r) => r.record_id === rid);
    if (method === 'GET') {
      if (!row) return new Response(JSON.stringify({ code: 1254042, msg: 'RecordNotFound' }), { status: 404 });
      return new Response(JSON.stringify({ code: 0, data: { record: row } }), { status: 200 });
    }
    return new Response(JSON.stringify({ code: 0, data: { record: { record_id: rid, fields: (row && row.fields) || {} } } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER}/records`) || u.includes(`/tables/${PATROL}/records`) || u.includes(`/tables/${ROSTER}/records`)) {
    if (method === 'POST') { createdCount++; return new Response(JSON.stringify({ code: 0, data: { record: { record_id: 'WPRNEW0001', fields: {} } } }), { status: 200 }); }
    const items = u.includes(LEDGER) ? LEDGER_ROWS : (u.includes(ROSTER) ? ROSTER_ROWS : PATROL_ROWS);
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  throw new Error('UNMOCKED URL: ' + method + ' ' + u);
};
const ENV = { STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: APP, FS_APP_ID: 'a', FS_APP_SECRET: 's', FS_IDENTITY_TABLE_ID: LEDGER, FS_LEDGER_TABLE_ID: LEDGER, FS_ROSTER_TABLE_ID: ROSTER, FS_PATROL_PRODUCTION_TABLE_ID: PATROL, WORKER_SESSION_SECRET: SECRET, ROSTER_CACHE_TTL_MS: '0' };

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, role, sub, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department: extra.department || '', iat: now, exp: now + 1800, jti: 'wph-' + name + Math.random() }, SECRET);
}
async function req(method, path, token, body) {
  const res = await worker.fetch(new Request('https://worker.local' + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), ENV);
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const list = (t, qs = '') => req('GET', '/api/mobile/patrol/records' + qs, t);
const attach = (t, body) => req('POST', '/api/mobile/patrol/attach', t, body);
const assign = (t, body) => req('POST', '/api/mobile/assign', t, body);
const submit = (t, body) => req('POST', '/api/mobile/patrol/submit', t, body);

const tCo = await tok('公司陈总', '公司管理', PH.co, { department: '安环管理部' });
const tMgr1 = await tok('刘经理', '经理', PH.mgr1, { department: '宁城街道片区' });
const tZhao = await tok('赵管理', '管理员', PH.adm1, { department: '宁城街道一班' });
const tEmp = await tok('王员工', '管理员', PH.emp, { department: '宁城街道一班' });
// 旧 token 残留高权限
const tZhaoStaleCo = await tok('赵管理', '公司管理', PH.adm1, { department: '安环管理部' });
const tZhaoStaleMgr = await tok('赵管理', '经理', PH.adm1, { department: '宁城街道片区' });
const tLimStaleCo = await tok('李管理', '公司管理', PH.adm2, { department: '安环管理部' });
const tEmpStaleCo = await tok('王员工', '公司管理', PH.emp, { department: '安环管理部' });
const tGhost = await tok('幽灵账号', '公司管理', '13900001999', { department: '安环管理部' });
const tMismatch = await tok('赵管理', '公司管理', PH.emp, { department: '安环管理部' });

console.log('===== A. 未登录 / 身份不存在 / token 与台账不一致 fail-closed =====');
for (const p of ['/api/mobile/patrol/records', '/api/mobile/patrol/records?id=WPRZHAO001']) {
  const r0 = await req('GET', p);
  ck('A1 未登录 GET ' + p + ' → 401', r0.status === 401 && r0.json.code === 'UNAUTHORIZED', JSON.stringify(r0.json));
}
{
  const r0 = await attach(null, { record_id: 'WPRZHAO001', kind: 'scene', photo_tokens: ['FTWPHNEW0001'] });
  const r1 = await assign(null, { record_id: 'WPRZHAO001', assignee_id: PH.adm1, assignee_name: '赵管理' });
  ck('A2 未登录 attach / assign → 401', r0.status === 401 && r1.status === 401, `${r0.status}/${r1.status}`);
}
{
  const r = await list(tGhost);
  ck('A3 台账不存在账号（旧 token 公司管理）→ SELF/degraded，0 条且不含他人记录', r.status === 200 && r.json.scope === 'SELF' && r.json.scope_degraded === true && r.json.total === 0, JSON.stringify(r.json));
  const rd = await req('GET', '/api/mobile/patrol/records?id=WPRLIM0001', tGhost);
  ck('A4 台账不存在账号查他人详情 → 404', rd.status === 404, JSON.stringify(rd.json));
  const ra = await assign(tGhost, { record_id: 'WPRLIM0001', assignee_id: PH.adm2, assignee_name: '李管理' });
  ck('A5 台账不存在账号 assign → 403 VIEW_IDENTITY_UNRESOLVED', ra.status === 403 && ra.json.code === 'VIEW_IDENTITY_UNRESOLVED', JSON.stringify(ra.json));
}
{
  const r = await list(tMismatch);
  // 手机号不一致时不得解析为高权限；最坏退回 SELF（仅 token 手机号本人的 1 条），绝不能看到赵/李/刘的记录
  ck('A6 token.sub 与台账手机号不一致（旧 token 公司管理）→ SELF/degraded，仅 token 手机号本人 ≤1 条，不含赵/李/刘记录', r.status === 200 && r.json.scope === 'SELF' && r.json.scope_degraded === true && r.json.total <= 1 && !r.text.includes('WPRZHAO001') && !r.text.includes('WPRLIM0001') && !r.text.includes('WPRLIU0001'), JSON.stringify(r.json));
  const rd = await req('GET', '/api/mobile/patrol/records?id=WPRZHAO001', tMismatch);
  ck('A7 token/台账手机号不一致查详情 → 404', rd.status === 404, JSON.stringify(rd.json));
  const ra = await assign(tMismatch, { record_id: 'WPRZHAO001', assignee_id: PH.adm1, assignee_name: '赵管理' });
  ck('A8 token/台账手机号不一致 assign → 403 VIEW_IDENTITY_UNRESOLVED', ra.status === 403 && ra.json.code === 'VIEW_IDENTITY_UNRESOLVED', JSON.stringify(ra.json));
}

console.log('===== B. 旧 token 残留高权限角色无提权效果 =====');
{
  const r = await list(tZhaoStaleCo);
  ck('B1 管理员旧 token=公司管理 → scope=SELF，仅本人 1 条', r.status === 200 && r.json.scope === 'SELF' && r.json.total === 1 && r.json.records.length === 1 && r.json.records[0].record_id === 'WPRZHAO001', JSON.stringify(r.json));
  ck('B2 SELF 列表不含跨乡镇/他人记录', !r.text.includes('WPRLIM0001') && !r.text.includes('WPRWANG001') && !r.text.includes(PH.adm2), r.text.slice(0, 200));
  const rdCross = await req('GET', '/api/mobile/patrol/records?id=WPRLIM0001', tZhaoStaleCo);
  ck('B3 旧 token=公司管理 跨乡镇详情 → 404', rdCross.status === 404, JSON.stringify(rdCross.json));
  const rdOther = await req('GET', '/api/mobile/patrol/records?id=WPRWANG001', tZhaoStaleCo);
  ck('B4 旧 token=公司管理 同镇他人详情 → 404', rdOther.status === 404, JSON.stringify(rdOther.json));
  const rdOwn = await req('GET', '/api/mobile/patrol/records?id=WPRZHAO001', tZhaoStaleCo);
  ck('B5 本人详情仍正常 → 200', rdOwn.status === 200 && rdOwn.json.record && rdOwn.json.record.record_id === 'WPRZHAO001', JSON.stringify(rdOwn.json));
  const rMgr = await list(tZhaoStaleMgr);
  ck('B6 管理员旧 token=经理 → SELF，不含下属/他镇记录', rMgr.status === 200 && rMgr.json.scope === 'SELF' && rMgr.json.total === 1, JSON.stringify(rMgr.json));
  const rLim = await list(tLimStaleCo);
  ck('B7 李管理旧 token=公司管理 → 仅本人 1 条', rLim.status === 200 && rLim.json.scope === 'SELF' && rLim.json.total === 1 && rLim.json.records[0].record_id === 'WPRLIM0001', JSON.stringify(rLim.json));
  const rEmp = await list(tEmpStaleCo);
  ck('B8 普通员工（台账分级=员工）即使旧 token=公司管理 → 仍可正常访问本人记录，scope=SELF 1 条', rEmp.status === 200 && rEmp.json.scope === 'SELF' && rEmp.json.total === 1 && rEmp.json.records[0].record_id === 'WPRWANG001', JSON.stringify(rEmp.json));
}

console.log('===== C. 合法公司管理 / 乡镇经理 / 普通员工正常访问 =====');
{
  const rc = await list(tCo);
  ck('C1 合法公司管理 → scope=ALL，4 条全可见', rc.status === 200 && rc.json.scope === 'ALL' && rc.json.total === 4, JSON.stringify(rc.json));
  const coDetail = await req('GET', '/api/mobile/patrol/records?id=WPRLIM0001', tCo);
  ck('C2 合法公司管理跨乡镇详情 → 200', coDetail.status === 200 && coDetail.json.record && coDetail.json.record.record_id === 'WPRLIM0001', JSON.stringify(coDetail.json));
  const rm = await list(tMgr1);
  ck('C3 合法乡镇经理 → scope=DEPT，仅本人+子树（刘/赵/王）3 条，不含李管理', rm.status === 200 && rm.json.scope === 'DEPT' && rm.json.total === 3 && rm.json.records.every((x) => x.record_id !== 'WPRLIM0001'), JSON.stringify(rm.json));
  const mgrDetail = await req('GET', '/api/mobile/patrol/records?id=WPRZHAO001', tMgr1);
  ck('C4 合法经理看子树详情 → 200', mgrDetail.status === 200 && mgrDetail.json.record && mgrDetail.json.record.record_id === 'WPRZHAO001', JSON.stringify(mgrDetail.json));
  const mgrCross = await req('GET', '/api/mobile/patrol/records?id=WPRLIM0001', tMgr1);
  ck('C5 合法经理跨乡镇详情 → 404', mgrCross.status === 404, JSON.stringify(mgrCross.json));
  const re = await list(tEmp);
  ck('C6 普通员工（台账分级=员工）→ 正常访问本人记录，scope=SELF 1 条', re.status === 200 && re.json.scope === 'SELF' && re.json.total === 1 && re.json.records[0].record_id === 'WPRWANG001', JSON.stringify(re.json));
}

console.log('===== D. 台账组织关系变化 / 降权立即生效（无 5 分钟缓存） =====');
{
  const before = await req('GET', '/api/mobile/patrol/records?id=WPRZHAO001', tMgr1);
  ck('D1 变更前经理可见赵管理记录 → 200', before.status === 200, JSON.stringify(before.json));
  // 组织关系变化：赵管理调出刘经理子树
  const row = LEDGER_ROWS.find((r) => r.fields['姓名'] === '赵管理');
  const oldSup = row.fields['直接上级'];
  row.fields['直接上级'] = '公司陈总';
  const afterMove = await req('GET', '/api/mobile/patrol/records?id=WPRZHAO001', tMgr1);
  const afterList = await list(tMgr1);
  ck('D2 赵管理调出子树后，经理立即失去其详情（404）与列表（2 条）', afterMove.status === 404 && afterList.json.total === 2 && !afterList.text.includes('WPRZHAO001'), `${afterMove.status} ${JSON.stringify(afterList.json)}`);
  row.fields['直接上级'] = oldSup;
  // 降权：刘经理从乡镇经理降为管理员
  const mrow = LEDGER_ROWS.find((r) => r.fields['姓名'] === '刘经理');
  const oldGrade = mrow.fields['分级'];
  mrow.fields['分级'] = '管理员';
  const afterDemote = await list(tMgr1);
  ck('D3 经理降权为管理员后立即退回 SELF（仅本人 1 条）', afterDemote.status === 200 && afterDemote.json.scope === 'SELF' && afterDemote.json.total === 1 && afterDemote.json.records[0].record_id === 'WPRLIU0001', JSON.stringify(afterDemote.json));
  mrow.fields['分级'] = oldGrade;
}

console.log('===== E. resolveViewScope 全部入口：patrol/attach（scene 补传） =====');
{
  const resetPhotos = (id) => { const r = PATROL_ROWS.find((x) => x.record_id === id); if (r) r.fields['违章照片'] = []; };
  resetPhotos('WPRLIM0001');
  const rStaleCross = await attach(tZhaoStaleCo, { record_id: 'WPRLIM0001', kind: 'scene', photo_tokens: ['FTWPHCROSS001'] });
  ck('E1 旧 token=公司管理 跨乡镇补传 → 404', rStaleCross.status === 404, JSON.stringify(rStaleCross.json));
  resetPhotos('WPRWANG001');
  const rStaleOther = await attach(tZhaoStaleCo, { record_id: 'WPRWANG001', kind: 'scene', photo_tokens: ['FTWPHOTHER001'] });
  ck('E2 旧 token=公司管理 同镇他人记录补传 → 404', rStaleOther.status === 404, JSON.stringify(rStaleOther.json));
  resetPhotos('WPRZHAO001');
  const rOwn = await attach(tZhaoStaleCo, { record_id: 'WPRZHAO001', kind: 'scene', photo_tokens: ['FTWPHOWN000001'] });
  ck('E3 本人补传自己的空记录 → 200', rOwn.status === 200 && rOwn.json.success === true, JSON.stringify(rOwn.json));
  resetPhotos('WPRWANG001');
  const rMgrOk = await attach(tMgr1, { record_id: 'WPRWANG001', kind: 'scene', photo_tokens: ['FTWPHMGR000001'] });
  ck('E4 合法经理补传子树内记录 → 200', rMgrOk.status === 200 && rMgrOk.json.success === true, JSON.stringify(rMgrOk.json));
  resetPhotos('WPRLIM0001');
  const rMgrCross = await attach(tMgr1, { record_id: 'WPRLIM0001', kind: 'scene', photo_tokens: ['FTWPHMGRCROSS1'] });
  ck('E5 合法经理跨乡镇补传 → 404', rMgrCross.status === 404, JSON.stringify(rMgrCross.json));
  resetPhotos('WPRLIM0001');
  const rCoOk = await attach(tCo, { record_id: 'WPRLIM0001', kind: 'scene', photo_tokens: ['FTWPHCO0000001'] });
  ck('E6 合法公司管理补传任意空记录 → 200', rCoOk.status === 200 && rCoOk.json.success === true, JSON.stringify(rCoOk.json));
}

console.log('===== F. /api/mobile/assign 角色授权 =====');
{
  const rStaleCo = await assign(tZhaoStaleCo, { record_id: 'WPRLIM0001', assignee_id: PH.adm2, assignee_name: '李管理' });
  ck('F1 管理员旧 token=公司管理 指派他人记录 → 403 FORBIDDEN', rStaleCo.status === 403 && rStaleCo.json.code === 'FORBIDDEN', JSON.stringify(rStaleCo.json));
  const rCo = await assign(tCo, { record_id: 'WPRLIM0001', assignee_id: PH.adm2, assignee_name: '李管理', town: '大曹镇' });
  ck('F2 合法公司管理指派任意记录 → 200', rCo.status === 200 && rCo.json.success === true, JSON.stringify(rCo.json));
  const rMgrOut = await assign(tMgr1, { record_id: 'WPRLIU0001', assignee_id: PH.adm2, assignee_name: '李管理', town: '大曹镇' });
  ck('F3 合法经理指派非子树下级 → 403', rMgrOut.status === 403, JSON.stringify(rMgrOut.json));
  const rMgrIn = await assign(tMgr1, { record_id: 'WPRLIU0001', assignee_id: PH.adm1, assignee_name: '赵管理', town: '宁城街道' });
  ck('F4 合法经理指派本子树下级 → 200', rMgrIn.status === 200 && rMgrIn.json.success === true, JSON.stringify(rMgrIn.json));
  const rMismatch = await assign(tMismatch, { record_id: 'WPRZHAO001', assignee_id: PH.adm1, assignee_name: '赵管理' });
  ck('F5 token/台账不一致 assign → 403 VIEW_IDENTITY_UNRESOLVED', rMismatch.status === 403 && rMismatch.json.code === 'VIEW_IDENTITY_UNRESOLVED', JSON.stringify(rMismatch.json));
}

console.log('===== G. /api/mobile/patrol/submit assign_to 不采信旧 token 角色 =====');
{
  const base = {
    inspection_time: '2026-10-15 08:00', grid: '宁城街道片区', description: 'WPH 测试巡查', problem_type: '现场正常',
    is_violation: '否', client_request_id: 'WPHSUB00001', assign_to: { assignee_id: PH.adm2, assignee_name: '李管理', town: '大曹镇' },
  };
  // 刘经理台账角色=乡镇作业中心经理，但旧 token 伪造为“公司管理”：仍必须受“只能指派本子树下级”约束
  const tMgr1StaleCo = await tok('刘经理', '公司管理', PH.mgr1, { department: '安环管理部' });
  const rOut = await submit(tMgr1StaleCo, base);
  ck('G1 合法经理 + 旧 token=公司管理，指派跨单位接收人 → 403', rOut.status === 403, JSON.stringify(rOut.json));
  const rIn = await submit(tMgr1, { ...base, client_request_id: 'WPHSUB00002', assign_to: { assignee_id: PH.adm1, assignee_name: '赵管理', town: '宁城街道' } });
  ck('G2 合法经理指派本子树下级 → 200 提交成功', rIn.status === 200 && rIn.json.success === true, JSON.stringify(rIn.json));
  const rMismatch = await submit(tMismatch, { ...base, grid: '宁城街道一班', client_request_id: 'WPHSUB00003', assign_to: { assignee_id: PH.adm1, assignee_name: '赵管理' } });
  ck('G3 token/台账不一致且带 assign_to → 403 VIEW_IDENTITY_UNRESOLVED', rMismatch.status === 403 && rMismatch.json.code === 'VIEW_IDENTITY_UNRESOLVED', JSON.stringify(rMismatch.json));
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);
