/* HSE-R08-HIGH-ISSUES-CLOSURE-01 WP-A：组织接口权限旁路（NEW-H-01）关闭专项测试（离线 mock）。
 * 覆盖：
 *   - 未登录 / 伪造 / 过期 token
 *   - 普通员工（台账外）访问 org/towns、org/teams、org/subordinates
 *   - 管理员伪造 town、townshipCode、area、q 与跨乡镇访问
 *   - 旧 token 角色篡改为「公司管理」不得提权
 *   - 合法乡镇经理（本人+台账子树）与公司管理正常组织查询
 *   - 姓名/手机号/人数最小化：未授权班组、经理、管理员不泄露
 *   - 同名歧义/台账分级未知 fail-closed；上游台账故障 502
 * 运行：node test/r08-wpa-org-auth-closure.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r08-wpa-org-mock-secret-0123456789';
const APP = 'TEST_ONLY_r08-wpa-org-mock-app-token';
const LEDGER = 'tblR08OrgLedger';
const ROSTER = 'tblR08OrgRoster';

const P = {
  chen: '13900000301', liu: '13900000302', zhao: '13900000303',
  wang: '13900000304', li: '13900000305', lim: '13900000306',
  amb: '13900000307', temp: '13900000308', worker: '13900000309',
};
const LEDGER_ROWS = [
  { record_id: 'O1', fields: { '姓名': '陈总', '直接上级': '', '所属部门': '安环管理部', '职位': '负责人', '手机号': P.chen, '分级': '公司管理' } },
  { record_id: 'O2', fields: { '姓名': '刘经理', '直接上级': '陈总', '所属部门': '宁城街道片区', '职位': '乡镇作业中心经理', '手机号': P.liu, '分级': '乡镇作业中心经理' } },
  { record_id: 'O3', fields: { '姓名': '赵管理', '直接上级': '刘经理', '所属部门': '宁城街道一班', '职位': '管理员', '手机号': P.zhao, '分级': '管理员' } },
  { record_id: 'O4', fields: { '姓名': '王管理', '直接上级': '陈总', '所属部门': '宁城街道二班', '职位': '管理员', '手机号': P.wang, '分级': '管理员' } },
  { record_id: 'O5', fields: { '姓名': '李经理', '直接上级': '陈总', '所属部门': '大曹镇片区', '职位': '乡镇作业中心经理', '手机号': P.li, '分级': '乡镇作业中心经理' } },
  { record_id: 'O6', fields: { '姓名': '李管理', '直接上级': '李经理', '所属部门': '大曹镇一班', '职位': '管理员', '手机号': P.lim, '分级': '管理员' } },
  { record_id: 'O7', fields: { '姓名': '重名', '直接上级': '陈总', '所属部门': '宁城街道一班', '职位': '管理员', '手机号': P.amb, '分级': '管理员' } },
  { record_id: 'O8', fields: { '姓名': '重名', '直接上级': '陈总', '所属部门': '大曹镇一班', '职位': '管理员', '手机号': P.amb, '分级': '管理员' } },
  { record_id: 'O9', fields: { '姓名': '临时人', '直接上级': '陈总', '所属部门': '宁城街道一班', '职位': '临时工', '手机号': P.temp, '分级': '临时工' } },
  { record_id: 'O10', fields: { '姓名': '普通员工', '直接上级': '刘经理', '所属部门': '宁城街道一班', '职位': '保洁员', '手机号': P.worker, '分级': '员工' } },
];
const ROSTER_ROWS = [
  { record_id: 'R1', fields: { 员工编码: 'Z001', 姓名: '赵管理', 用工关系状态: '正式员工', 所属部门: '宁城街道一班', '负责区域（在职）': '一网格', 手机号: P.zhao } },
  { record_id: 'R2', fields: { 员工编码: 'W001', 姓名: '王管理', 用工关系状态: '正式员工', 所属部门: '宁城街道二班', '负责区域（在职）': '二网格', 手机号: P.wang } },
  { record_id: 'R3', fields: { 员工编码: 'W002', 姓名: '群众甲', 用工关系状态: '正式员工', 所属部门: '宁城街道二班', '负责区域（在职）': '二网格', 手机号: '13900000399' } },
  { record_id: 'R4', fields: { 员工编码: 'L001', 姓名: '李管理', 用工关系状态: '正式员工', 所属部门: '大曹镇一班', '负责区域（在职）': '三网格', 手机号: P.lim } },
];
let ledgerFail = false;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    return new Response(JSON.stringify({ code: 0, data: { items: [{ table_id: LEDGER, name: 'H5移动端身份表' }, { table_id: ROSTER, name: 'H5花名册表' }], has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER}/records`)) {
    if (ledgerFail) return new Response(JSON.stringify({ code: 500, msg: 'TEST_ONLY_mock ledger down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: LEDGER_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER}/records`)) return new Response(JSON.stringify({ code: 0, data: { items: ROSTER_ROWS, has_more: false } }), { status: 200 });
  throw new Error('UNMOCKED URL: ' + u);
};
const ENV = { STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: APP, FS_APP_ID: 'a', FS_APP_SECRET: 's', FS_LEDGER_TABLE_ID: LEDGER, FS_ROSTER_TABLE_ID: ROSTER, ROSTER_CACHE_TTL_MS: '0', WORKER_SESSION_SECRET: SECRET };

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, role, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: 'r08-' + name, name, role, department: extra.department || '', iat: now, exp: now + 1800, jti: 'j-' + name + (extra.claims && extra.claims.tag || ''), ...(extra.claims || {}) }, extra.secret || SECRET);
}
async function get(path, token) {
  const res = await worker.fetch(new Request('https://worker.local' + path, { method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {} }), ENV);
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const tChen = await tok('陈总', '公司管理', { department: '安环管理部' });
const tLiu = await tok('刘经理', '经理', { department: '宁城街道片区' });
const tZhao = await tok('赵管理', '管理员', { department: '宁城街道一班' });
const tLi = await tok('李经理', '经理', { department: '大曹镇片区' });
const tLim = await tok('李管理', '管理员', { department: '大曹镇一班' });
const tWorker = await tok('普通员工', '管理员', { department: '宁城街道一班' });
const tAmbig = await tok('重名', '管理员');
const tTemp = await tok('临时人', '管理员');
const tGhost = await tok('幽灵', '公司管理');
const tStaleZhao = await tok('赵管理', '公司管理', { department: '宁城街道一班', claims: { tag: 'stale' } });
const tStaleLi = await tok('李管理', '公司管理', { department: '大曹镇一班', claims: { tag: 'stale' } });
const now = Math.floor(Date.now() / 1000);
const tExpired = await signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: 'x', name: '赵管理', role: '管理员', iat: now - 1000, exp: now - 5, jti: 'exp' }, SECRET);

console.log('===== A. 未登录/伪造/过期 token：全部 401 =====');
for (const path of ['/api/mobile/org/towns', '/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道'), '/api/mobile/org/subordinates']) {
  const r0 = await get(path);
  ck('A 未登录 ' + path.split('?')[0] + ' → 401 UNAUTHORIZED 且不含手机号/姓名', r0.status === 401 && r0.json.code === 'UNAUTHORIZED' && !r0.text.includes(P.liu) && !r0.text.includes('刘经理'), JSON.stringify(r0.json));
  const r1 = await get(path, 'not-a-jwt');
  const r2 = await get(path, tExpired);
  ck('A 非法/过期 token ' + path.split('?')[0] + ' → 401', r1.status === 401 && r2.status === 401, `${r1.status}/${r2.status}`);
}

console.log('===== B. 普通员工 / 身份异常：fail-closed =====');
{
  for (const path of ['/api/mobile/org/towns', '/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道')]) {
    const r = await get(path, tWorker);
    ck('B 普通员工(台账分级=员工) ' + path.split('?')[0] + ' → 403 ORG_IDENTITY_UNRESOLVED，无组织数据', r.status === 403 && r.json.code === 'ORG_IDENTITY_UNRESOLVED' && !r.text.includes('刘经理') && !r.text.includes(P.liu), JSON.stringify(r.json));
  }
  const rGhost = await get('/api/mobile/org/towns', tGhost);
  const rAmbig = await get('/api/mobile/org/towns', tAmbig);
  const rTemp = await get('/api/mobile/org/teams?town=' + encodeURIComponent('大曹镇'), tTemp);
  ck('B 台账外/同名歧义/未知分级 → 403 fail-closed（即使旧 token 角色=公司管理）', rGhost.status === 403 && rGhost.json.code === 'ORG_IDENTITY_UNRESOLVED' && rAmbig.status === 403 && rAmbig.json.code === 'ORG_IDENTITY_UNRESOLVED' && rTemp.status === 403, `${rGhost.status}/${rAmbig.status}/${rTemp.status}`);
  const subWorker = await get('/api/mobile/org/subordinates', tWorker);
  const subAmbig = await get('/api/mobile/org/subordinates', tAmbig);
  ck('B 普通员工/重名 subordinates：不下发任何人员', subWorker.status === 403 && subWorker.json.code === 'ORG_IDENTITY_UNRESOLVED' && subAmbig.status === 200 && subAmbig.json.code === 'AMBIGUOUS_SELF' && (subAmbig.json.admins || []).length === 0 && (subAmbig.json.managers || []).length === 0 && (subAmbig.json.others || []).length === 0 && !subAmbig.text.includes('刘经理'), JSON.stringify({ sw: subWorker.json, sa: subAmbig.json }));
}

console.log('===== C. 管理员赵管理：仅本人班组；伪造 town/townshipCode/area/q 不扩大 =====');
{
  const rT = await get('/api/mobile/org/towns?townshipCode=' + encodeURIComponent('大曹镇') + '&area=' + encodeURIComponent('大曹镇') + '&q=' + encodeURIComponent('李'), tZhao);
  const towns = rT.json.towns || [];
  const allNames = JSON.stringify(towns);
  ck('C1 伪造 townshipCode/area/q：只返回宁城街道且 scope=subtree', rT.status === 200 && rT.json.scope === 'subtree' && towns.length === 1 && towns[0].town === '宁城街道', JSON.stringify(towns));
  ck('C2 普通管理员看不到本镇经理姓名/手机号（未授权经理）', towns[0].managerVisible === false && towns[0].managerName === '' && towns[0].managerPhone === '' && !rT.text.includes(P.liu) && !rT.text.includes(P.li), JSON.stringify(towns[0]));
  ck('C3 普通管理员只看到自己所在班组，看不到同镇二班/他镇大曹镇人员', towns[0].teams.map((x) => x.dept).join(',') === '宁城街道一班' && !allNames.includes('王管理') && !allNames.includes(P.wang) && !allNames.includes('大曹镇') && !rT.text.includes('李管理'), JSON.stringify(towns[0].teams));
  ck('C4 未授权班组人数脱敏 rosterCount=null / rosterCountRedacted=true', towns[0].peopleCount === null && towns[0].teams[0].rosterCount === null && towns[0].teams[0].rosterCountRedacted === true, JSON.stringify(towns[0]));
  const rOwn = await get('/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道'), tZhao);
  ck('C5 本镇 teams：200，只含授权班组与本人管理员，经理字段不可见', rOwn.status === 200 && rOwn.json.teams.length === 1 && rOwn.json.teams[0].dept === '宁城街道一班' && rOwn.json.teams[0].admins.length === 1 && rOwn.json.teams[0].admins[0].name === '赵管理' && rOwn.json.managerName === '' && rOwn.json.managerPhone === '' && rOwn.json.managerVisible === false && !rOwn.text.includes(P.liu) && !rOwn.text.includes(P.wang), JSON.stringify(rOwn.json));
  for (const town of ['大曹镇', '不存在镇']) {
    const r = await get('/api/mobile/org/teams?town=' + encodeURIComponent(town), tZhao);
    ck('C6 跨镇/伪造 town=' + town + ' → 403 ORG_SCOPE_FORBIDDEN 且无经理/他镇人数', r.status === 403 && r.json.code === 'ORG_SCOPE_FORBIDDEN' && !r.text.includes('李经理') && !r.text.includes(P.li) && !r.text.includes('王管理'), JSON.stringify(r.json));
  }
  const rBad = await get('/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道二班'), tZhao);
  ck('C6b 非作业中心格式 town → 400 BAD_REQUEST，不下发组织数据', rBad.status === 400 && rBad.json.code === 'BAD_REQUEST' && !rBad.text.includes('王管理'), JSON.stringify(rBad.json));
  const rSub = await get('/api/mobile/org/subordinates?under=' + encodeURIComponent('李经理'), tZhao);
  ck('C7 非授权 under=李经理 → 403', rSub.status === 403, JSON.stringify(rSub.json));
}
{
  const rT = await get('/api/mobile/org/towns?townshipCode=' + encodeURIComponent('大曹镇'), tLiu);
  const towns = rT.json.towns || [];
  ck('C8 合法乡镇经理：只返回本镇，经理手机号仅本镇经理可见', rT.status === 200 && towns.length === 1 && towns[0].town === '宁城街道' && towns[0].managerVisible === true && towns[0].managerName === '刘经理' && towns[0].managerPhone === P.liu, JSON.stringify(towns[0]));
  ck('C9 经理只看到本镇子树内管理员班组（赵管理），看不到二班王管理/大曹镇', towns[0].teams.map((x) => x.dept).join(',') === '宁城街道一班' && towns[0].teams[0].rosterCount === 1 && !rT.text.includes('王管理') && !rT.text.includes('大曹镇') && !rT.text.includes(P.lim), JSON.stringify(towns[0].teams));
  const rOwn = await get('/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道'), tLiu);
  ck('C10 经理 teams：本镇 200，经理可见，仅授权班组/管理员', rOwn.status === 200 && rOwn.json.managerName === '刘经理' && rOwn.json.managerPhone === P.liu && rOwn.json.teams.every((x) => x.dept !== '宁城街道二班') && !rOwn.text.includes('王管理'), JSON.stringify(rOwn.json));
  const rOther = await get('/api/mobile/org/teams?town=' + encodeURIComponent('大曹镇'), tLiu);
  ck('C11 经理跨镇 → 403，不泄露大曹镇经理姓名/手机号', rOther.status === 403 && rOther.json.code === 'ORG_SCOPE_FORBIDDEN' && !rOther.text.includes('李经理') && !rOther.text.includes(P.li), JSON.stringify(rOther.json));
}
{
  const rT = await get('/api/mobile/org/towns', tChen);
  const towns = rT.json.towns || [];
  const dacao = towns.find((x) => x.town === '大曹镇');
  const ning = towns.find((x) => x.town === '宁城街道');
  ck('C12 公司管理：全量乡镇+经理可见+scope=company', rT.status === 200 && rT.json.scope === 'company' && towns.length === 2 && dacao && ning && dacao.managerName === '李经理' && dacao.managerPhone === P.li && ning.managerName === '刘经理' && ning.managerPhone === P.liu, JSON.stringify(towns));
  ck('C13 公司管理：见全部班组与人数（宁城街道含二班、大曹镇含一班）', ning.teams.some((x) => x.dept === '宁城街道二班') && dacao.teams.some((x) => x.dept === '大曹镇一班') && ning.peopleCount > 0 && dacao.peopleCount > 0, JSON.stringify({ n: ning, d: dacao }));
  const rOther = await get('/api/mobile/org/teams?town=' + encodeURIComponent('大曹镇'), tChen);
  ck('C14 公司管理 teams 大曹镇：200，经理/管理员/人数完整', rOther.status === 200 && rOther.json.managerName === '李经理' && rOther.json.managerPhone === P.li && rOther.json.teams.some((x) => x.dept === '大曹镇一班' && x.admins.some((a) => a.name === '李管理')), JSON.stringify(rOther.json));
  const r404 = await get('/api/mobile/org/teams?town=' + encodeURIComponent('不存在镇'), tChen);
  ck('C15 公司管理不存在镇 → 404 NOT_FOUND', r404.status === 404 && r404.json.code === 'NOT_FOUND', JSON.stringify(r404.json));
  const rSub = await get('/api/mobile/org/subordinates', tChen);
  ck('C16 公司管理 subordinates：role=公司管理 且下发乡镇', rSub.status === 200 && rSub.json.me.role === '公司管理' && Array.isArray(rSub.json.towns) && rSub.json.towns.length === 2 && rSub.json.towns.every((x) => x.admins && x.managers && x.others), JSON.stringify(rSub.json));
}

console.log('===== D. 篡改旧 token 角色不得提权 =====');
{
  const rT = await get('/api/mobile/org/towns', tStaleZhao);
  const towns = rT.json.towns || [];
  ck('D1 赵管理旧 token.role=公司管理：仍按台账管理员，只看到宁城街道一班', rT.status === 200 && rT.json.scope === 'subtree' && towns.length === 1 && towns[0].teams.length === 1 && towns[0].teams[0].dept === '宁城街道一班' && !rT.text.includes(P.liu) && !rT.text.includes(P.li) && !rT.text.includes('大曹镇'), JSON.stringify(towns));
  const rOther = await get('/api/mobile/org/teams?town=' + encodeURIComponent('大曹镇'), tStaleZhao);
  ck('D2 旧 token 角色篡改后跨镇仍 403', rOther.status === 403 && rOther.json.code === 'ORG_SCOPE_FORBIDDEN' && !rOther.text.includes('李经理'), JSON.stringify(rOther.json));
  const rSub = await get('/api/mobile/org/subordinates', tStaleZhao);
  ck('D3 subordinates：role 取台账=管理员、towns=[]，不下发公司乡镇转派清单', rSub.status === 200 && rSub.json.me.role === '管理员' && Array.isArray(rSub.json.towns) && rSub.json.towns.length === 0, JSON.stringify(rSub.json));
  const rLiT = await get('/api/mobile/org/towns', tStaleLi);
  ck('D4 李管理旧 token.role=公司管理：不能读取宁城街道/本镇经理手机号', rLiT.status === 200 && rLiT.json.scope === 'subtree' && (rLiT.json.towns || []).length === 1 && rLiT.json.towns[0].town === '大曹镇' && rLiT.json.towns[0].managerVisible === false && !rLiT.text.includes(P.li) && !rLiT.text.includes(P.liu), JSON.stringify(rLiT.json));
}

console.log('===== E. 上游台账故障 fail-closed =====');
{
  ledgerFail = true;
  try {
    for (const path of ['/api/mobile/org/towns', '/api/mobile/org/teams?town=' + encodeURIComponent('宁城街道'), '/api/mobile/org/subordinates']) {
      const r = await get(path, tChen);
      ck('E 台账故障 ' + path.split('?')[0] + ' → 502 UPSTREAM_ERROR，不下发数据', r.status === 502 && r.json.code === 'UPSTREAM_ERROR' && !r.text.includes('刘经理') && !r.text.includes(P.liu), JSON.stringify(r.json));
    }
  } finally { ledgerFail = false; }
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);
