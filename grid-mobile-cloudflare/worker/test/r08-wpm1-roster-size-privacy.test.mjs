/* HSE-R08-WPM1（NEW-M-01）：rosterSize 信息范围收敛专项测试（离线 mock）
 * 覆盖：公司管理/乡镇经理/普通员工/未登录/伪造角色/跨乡镇/列表与人数一致性/其他接口重复计数。
 * 运行：node test/r08-wpm1-roster-size-privacy.test.mjs
 */
const fs = await import('node:fs');
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r08-wpm1-roster-privacy-mock-secret-0123456789';
const APP = 'TEST_ONLY_r08-wpm1-mock-app-token';
const LEDGER = 'tblWpm1Ledger01';
const ROSTER = 'tblWpm1Roster01';
const P = {
  chen: '13900002101', liu: '13900002102', zhao: '13900002103', wang: '13900002104',
  li: '13900002105', lim: '13900002106', emp: '13900002107', qian: '13900002108',
};

const LEDGER_ROWS = [
  { record_id: 'M1L1', fields: { 姓名: '陈总', 直接上级: '', 所属部门: '安环管理部', 职位: '负责人', 手机号: P.chen, 分级: '公司管理' } },
  { record_id: 'M1L2', fields: { 姓名: '刘经理', 直接上级: '陈总', 所属部门: '测试片区', 职位: '乡镇作业中心经理', 手机号: P.liu, 分级: '乡镇作业中心经理' } },
  { record_id: 'M1L3', fields: { 姓名: '赵管理', 直接上级: '刘经理', 所属部门: '测试一班', 职位: '管理员', 手机号: P.zhao, 分级: '管理员' } },
  { record_id: 'M1L4', fields: { 姓名: '王员工', 直接上级: '刘经理', 所属部门: '测试一班', 职位: '保洁员', 手机号: P.emp, 分级: '员工' } },
  { record_id: 'M1L5', fields: { 姓名: '李经理', 直接上级: '陈总', 所属部门: '测试大曹片区', 职位: '乡镇作业中心经理', 手机号: P.li, 分级: '乡镇作业中心经理' } },
  { record_id: 'M1L6', fields: { 姓名: '李管理', 直接上级: '李经理', 所属部门: '测试大曹一班', 职位: '管理员', 手机号: P.lim, 分级: '管理员' } },
  { record_id: 'M1L7', fields: { 姓名: '钱离职', 直接上级: '刘经理', 所属部门: '测试一班', 职位: '保洁员', 手机号: P.qian, 分级: '管理员' } },
];

const ROSTER_ROWS = [
  { record_id: 'M1R1', fields: { 员工编码: 'M001', 姓名: '刘经理', 用工关系状态: '正式员工', 所属部门: '测试片区', '负责区域（在职）': '测试片区', 手机号: P.liu, 职位: '经理', 性别: '男', 年龄: '40' } },
  { record_id: 'M1R2', fields: { 员工编码: 'M002', 姓名: '赵管理', 用工关系状态: '正式员工', 所属部门: '测试一班', '负责区域（在职）': '测试一班', 手机号: P.zhao, 职位: '管理员', 性别: '男', 年龄: '35' } },
  { record_id: 'M1R3', fields: { 员工编码: 'M003', 姓名: '王员工', 用工关系状态: '正式员工', 所属部门: '测试一班', '负责区域（在职）': '测试一班', 手机号: P.emp, 职位: '保洁员', 性别: '女', 年龄: '45' } },
  { record_id: 'M1R4', fields: { 员工编码: 'M004', 姓名: '李经理', 用工关系状态: '正式员工', 所属部门: '测试大曹片区', '负责区域（在职）': '测试大曹片区', 手机号: P.li, 职位: '经理', 性别: '男', 年龄: '42' } },
  { record_id: 'M1R5', fields: { 员工编码: 'M005', 姓名: '李管理', 用工关系状态: '正式员工', 所属部门: '测试大曹一班', '负责区域（在职）': '测试大曹一班', 手机号: P.lim, 职位: '管理员', 性别: '女', 年龄: '33' } },
  { record_id: 'M1R6', fields: { 员工编码: 'M006', 姓名: '钱离职', 用工关系状态: '离职', 所属部门: '测试一班', '负责区域（在职）': '测试一班', 手机号: P.qian, 职位: '保洁员', 性别: '男', 年龄: '50' } },
  { record_id: 'M1R7', fields: { 员工编码: 'M007', 姓名: '孙群众', 用工关系状态: '正式员工', 所属部门: '测试一班', '负责区域（在职）': '测试一班', 手机号: '13900002109', 职位: '保洁员', 性别: '男', 年龄: '52' } },
  { record_id: 'M1R8', fields: { 员工编码: 'M008', 姓名: '周群众', 用工关系状态: '正式员工', 所属部门: '测试大曹一班', '负责区域（在职）': '测试大曹一班', 手机号: '13900002110', 职位: '保洁员', 性别: '女', 年龄: '47' } },
];
// 在职共 7 人（钱离职剔除）：刘/赵/王/李经理/李管理/孙群众/周群众
const COMPANY_ACTIVE = 7;
const LIU_SUBTREE_ACTIVE = 3; // 刘经理+赵管理+王员工
const ZHAO_VISIBLE_ACTIVE = 1;

globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) return new Response(JSON.stringify({ code: 0, data: { items: [{ table_id: LEDGER, name: 'H5移动端身份表' }, { table_id: ROSTER, name: 'H5花名册表' }], has_more: false } }), { status: 200 });
  if (u.includes(`/tables/${LEDGER}/records`)) return new Response(JSON.stringify({ code: 0, data: { items: LEDGER_ROWS, has_more: false } }), { status: 200 });
  if (u.includes(`/tables/${ROSTER}/records`)) return new Response(JSON.stringify({ code: 0, data: { items: ROSTER_ROWS, has_more: false } }), { status: 200 });
  if (u.includes('/fields')) return new Response(JSON.stringify({ code: 0, data: { items: [], has_more: false } }), { status: 200 });
  throw new Error('UNMOCKED URL: ' + u);
};
const ENV = {
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: APP, FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: LEDGER, FS_IDENTITY_TABLE_ID: LEDGER, FS_ROSTER_TABLE_ID: ROSTER,
  WORKER_SESSION_SECRET: SECRET, ROSTER_CACHE_TTL_MS: '0',
};

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, role, sub, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department: extra.department || '', iat: now, exp: now + 1800, jti: 'wpm1-' + name + Math.random() }, SECRET);
}
async function get(path, token) {
  const res = await worker.fetch(new Request('https://worker.local' + path, { method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {} }), ENV);
  const text = await res.text(); let json = {}; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const tChen = await tok('陈总', '公司管理', P.chen, { department: '安环管理部' });
const tLiu = await tok('刘经理', '经理', P.liu, { department: '测试片区' });
const tZhao = await tok('赵管理', '管理员', P.zhao, { department: '测试一班' });
const tZhaoStaleCo = await tok('赵管理', '公司管理', P.zhao, { department: '安环管理部' });
const tEmp = await tok('王员工', '管理员', P.emp, { department: '测试一班' });
const tGhost = await tok('幽灵账号', '公司管理', '13900002999', { department: '安环管理部' });

console.log('===== A. 未登录 / 普通员工 / 台账外身份：不得获取任何人数 =====');
{
  const r0 = await get('/api/mobile/roster', null);
  ck('A1 未登录 → 401 且不含 rosterSize/人员', r0.status === 401 && !r0.text.includes('rosterSize') && !r0.text.includes('刘经理'), JSON.stringify(r0.json));
  const rEmp = await get('/api/mobile/roster', tEmp);
  ck('A2 普通员工（台账分级=员工，角色不在花名册白名单）→ 403 且无统计字段', rEmp.status === 403 && rEmp.json.code === 'ROSTER_IDENTITY_UNRESOLVED' && !rEmp.text.includes('rosterSize') && !rEmp.text.includes('"items"'), JSON.stringify(rEmp.json));
  const rG = await get('/api/mobile/roster', tGhost);
  ck('A3 台账外账号（旧 token=公司管理）→ 403，仍看不到全公司人数', rG.status === 403 && rG.json.code === 'ROSTER_IDENTITY_UNRESOLVED' && !rG.text.includes('rosterSize'), JSON.stringify(rG.json));
}

console.log('===== B. 公司管理：保留全量统计（业务不破坏） =====');
{
  const r = await get('/api/mobile/roster?area=' + encodeURIComponent('测试') + '&limit=50', tChen);
  ck('B1 公司管理 rosterSize=全公司在职数，scope=ALL，redacted=false', r.status === 200 && r.json.rosterSize === COMPANY_ACTIVE && r.json.visibleSize === COMPANY_ACTIVE && r.json.scope === 'ALL' && r.json.rosterSizeScope === 'ALL' && r.json.rosterSizeRedacted === false, JSON.stringify(r.json));
  ck('B2 公司管理 total 与 rosterSize 一致（无过滤）', r.json.total === COMPANY_ACTIVE && r.json.items.length === COMPANY_ACTIVE, JSON.stringify({ total: r.json.total, n: r.json.items.length }));
  ck('B3 公司管理跨乡镇可搜到李管理（正常业务保留）', (await get('/api/mobile/roster?q=' + encodeURIComponent('李管理'), tChen)).json.total === 1);
}

console.log('===== C. 乡镇经理 / 管理员：全公司 rosterSize 收敛为 null + 授权范围 visibleSize =====');
{
  const rLiu = await get('/api/mobile/roster?area=' + encodeURIComponent('测试'), tLiu);
  ck('C1 乡镇经理 rosterSize=null（不伪装 0），redacted=true，scope=SUBTREE', rLiu.status === 200 && rLiu.json.rosterSize === null && rLiu.json.rosterSizeRedacted === true && rLiu.json.rosterSizeScope === 'REDACTED' && rLiu.json.scope === 'SUBTREE', JSON.stringify(rLiu.json));
  ck('C2 乡镇经理 visibleSize=本人+子树在职人数 3，且 total 与列表一致', rLiu.json.visibleSize === LIU_SUBTREE_ACTIVE && rLiu.json.total === LIU_SUBTREE_ACTIVE && rLiu.json.items.length === LIU_SUBTREE_ACTIVE, JSON.stringify({ vs: rLiu.json.visibleSize, total: rLiu.json.total, n: rLiu.json.items.length }));
  ck('C3 乡镇经理列表不含大曹镇人员/不包含离职人员', !rLiu.text.includes('李管理') && !rLiu.text.includes('李经理') && !rLiu.text.includes('钱离职') && !rLiu.text.includes(P.lim), rLiu.text.slice(0, 300));
  ck('C4 乡镇经理响应中不存在全公司人数 7 的 rosterSize 字段', !rLiu.text.includes('"rosterSize":' + COMPANY_ACTIVE), rLiu.text.slice(0, 200));

  const rZhao = await get('/api/mobile/roster?area=' + encodeURIComponent('测试'), tZhao);
  ck('C5 管理员 rosterSize=null，visibleSize=1（本人），只返回本人', rZhao.status === 200 && rZhao.json.rosterSize === null && rZhao.json.visibleSize === ZHAO_VISIBLE_ACTIVE && rZhao.json.total === 1 && rZhao.json.items.length === 1 && rZhao.json.items[0].name === '赵管理', JSON.stringify(rZhao.json));

  const rCross = await get('/api/mobile/roster?q=' + encodeURIComponent('李管理'), tZhao);
  ck('C6 管理员跨乡镇搜索李管理 → 0 条，rosterSize 仍为 null（不泄露 7）', rCross.status === 200 && rCross.json.total === 0 && rCross.json.items.length === 0 && rCross.json.rosterSize === null && rCross.json.rosterSizeScope === 'REDACTED' && !rCross.json.items.some((x) => x.name === '李管理'), JSON.stringify(rCross.json));

  const rStale = await get('/api/mobile/roster?q=' + encodeURIComponent('李管理'), tZhaoStaleCo);
  ck('C7 管理员伪造旧 token=公司管理 → 仍按台账管理员，rosterSize=null、跨乡镇 0 条', rStale.status === 200 && rStale.json.scope === 'SUBTREE' && rStale.json.rosterSize === null && rStale.json.total === 0 && !rStale.json.items.some((x) => x.name === '李管理'), JSON.stringify(rStale.json));

  const rDef = await get('/api/mobile/roster', tZhao);
  ck('C8 默认按本人部门过滤时 rosterSize 仍为 null，visibleSize 仍为授权范围内在职数（不是伪装 0）', rDef.status === 200 && rDef.json.rosterSize === null && rDef.json.visibleSize === ZHAO_VISIBLE_ACTIVE && rDef.json.total === 1, JSON.stringify(rDef.json));
}

console.log('===== D. 其他接口/前端是否重复暴露全公司人数 =====');
{
  // 1) 非公司管理调用组织接口，检查不存在全公司在职人数 7 的泄露（WP-A 已对 peopleCount/rosterCount 做范围收敛）
  const org1 = await get('/api/mobile/org/towns', tZhao);
  const org2 = await get('/api/mobile/org/subordinates', tZhao);
  const firstTown = (org1.json.towns && org1.json.towns[0] && org1.json.towns[0].town) || '';
  const org3 = firstTown ? await get('/api/mobile/org/teams?town=' + encodeURIComponent(firstTown), tZhao) : { status: 400, json: {}, text: '' };
  const noLeak = (r) => (r.status === 200 || r.status === 400) && !new RegExp('"(rosterSize|totalRosterSize|companySize|totalEmployees)"\\s*:\\s*' + COMPANY_ACTIVE).test(r.text) && !r.text.includes('李管理') && !r.text.includes('李经理');
  ck('D1 非公司管理 org/towns、org/subordinates、org/teams 均不重复暴露全公司人数/他镇人员', noLeak(org1) && noLeak(org2) && noLeak(org3), JSON.stringify({ s1: org1.status, s2: org2.status, s3: org3.status, te: org3.text.slice(0, 160) }));
  const teams = org3.json.teams || [];
  ck('D2 非公司管理 org/teams 的 rosterCount/peopleCount 为 null 或已收敛（未见 7）', teams.every((x) => (x.rosterCount === null || x.rosterCount === undefined) && (x.peopleCount === null || x.peopleCount === undefined || x.peopleCount <= ZHAO_VISIBLE_ACTIVE)), JSON.stringify(teams));
  // 2) 全 frontend/worker 源码中 rosterSize 仅 handleRoster 输出一处；PC check.app.js 已改用 rosterHasNoActive 兼容 null
  const checkJs = fs.readFileSync(new URL('../../frontend/check.app.js', import.meta.url), 'utf8');
  ck('D3 frontend/check.app.js 不再直接使用 !body.rosterSize 判空（改为 rosterHasNoActive + visibleSize 语义）', !checkJs.includes('!body.rosterSize') && checkJs.includes('rosterHasNoActive') && checkJs.includes('body.visibleSize'), 'check.app.js still uses !body.rosterSize');
  const workerSrc = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  ck('D4 Worker 仅 handleRoster 响应输出 rosterSize 字段（无第二处同类全公司计数）', (workerSrc.match(/rosterSize\s*[:=]/g) || []).length <= 3 && !/rosterSize:\s*active\.length\s*,/.test(workerSrc), String((workerSrc.match(/rosterSize\s*[:=]/g) || []).length));
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);
