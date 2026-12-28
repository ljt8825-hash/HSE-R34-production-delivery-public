/* HSE-R08-PHASE0 WP-A：花名册接口安全止血专项测试（离线 mock，无真实网络/无生产库）。
 * 覆盖任务书要求：
 *   - 未登录访问 / 伪造 token / 过期 token
 *   - 无授权访问（身份不在台账、同名歧义、角色不在白名单）
 *   - 伪造乡镇参数 area、修改 q / area / limit / offset 试图扩大范围
 *   - 跨乡镇访问
 *   - 手机号等敏感字段的返回范围（数据最小化：仅返回白名单字段，身份证号等不外泄）
 *   - 合法授权用户（经理=本人+子树；公司管理=全量）正常查询
 * 运行：node test/r08-wpa-roster-security.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SESSION_SECRET = 'TEST_ONLY_r08-wpa-mock-session-secret-0123456789';
const FS_APP_TOKEN = 'TEST_ONLY_r08-wpa-mock-fs-token';
const LEDGER_TABLE_ID = 'tblR08Ledger';
const ROSTER_TABLE_ID = 'tblR08Roster';
const FAKE_ID_CARD = '370101199001011234';

const PHONE = {
  chen: '13900000201', liu: '13900000202', zhao: '13900000203', li: '13900000204',
  other: '13900000205', amb1: '13900000206', amb2: '13900000207',
};
// 可信身份台账：陈总(公司管理) → 刘经理(乡镇作业中心经理) → 赵管理(管理员)；李保洁不在任何子树
const LEDGER_ROWS = [
  { record_id: 'GL1', fields: { '姓名': '陈总', '直接上级': '', '所属部门': '安环管理部', '职位': '负责人', '手机号': PHONE.chen, '分级': '公司管理' } },
  { record_id: 'GL2', fields: { '姓名': '刘经理', '直接上级': '陈总', '所属部门': '测试片区', '职位': '乡镇作业中心经理', '手机号': PHONE.liu, '分级': '乡镇作业中心经理' } },
  { record_id: 'GL3', fields: { '姓名': '赵管理', '直接上级': '刘经理', '所属部门': '测试一班', '职位': '管理员', '手机号': PHONE.zhao, '分级': '管理员' } },
  { record_id: 'GL4', fields: { '姓名': '重名', '直接上级': '陈总', '所属部门': '甲组', '职位': '管理员', '手机号': PHONE.amb1, '分级': '管理员' } },
  { record_id: 'GL5', fields: { '姓名': '重名', '直接上级': '陈总', '所属部门': '乙组', '职位': '管理员', '手机号': PHONE.amb2, '分级': '管理员' } },
  // 分级不在 LEDGER_ROLE_MAP 白名单 → 角色无法派生 → fail-closed
  { record_id: 'GL6', fields: { '姓名': '临时人', '直接上级': '陈总', '所属部门': '测试二班', '职位': '临时工', '手机号': PHONE.other, '分级': '临时工' } },
];
const ROSTER_ROWS = [
  { record_id: 'RR1', fields: { 员工编码: 'A001', 姓名: '赵管理', 用工关系状态: '正式员工', 所属部门: '测试一班', '负责区域（在职）': '一网格', 手机号: PHONE.zhao, 性别: '男', 年龄: '41', 职位: '管理员', 身份证号码: FAKE_ID_CARD } },
  { record_id: 'RR2', fields: { 员工编码: 'A002', 姓名: '李保洁', 用工关系状态: '正式员工', 所属部门: '测试一班', '负责区域（在职）': '二网格', 手机号: PHONE.li, 性别: '女', 年龄: '50', 职位: '保洁员', 身份证号码: FAKE_ID_CARD } },
  { record_id: 'RR3', fields: { 员工编码: 'A003', 姓名: '王三', 用工关系状态: '正式员工', 所属部门: '测试二班', '负责区域（在职）': '三网格', 手机号: '13900000299', 性别: '男', 年龄: '38', 职位: '司机' } },
  { record_id: 'RR4', fields: { 员工编码: 'A004', 姓名: '离职甲', 用工关系状态: '离职', 所属部门: '测试一班', '负责区域（在职）': '一网格', 手机号: '13900000298', 性别: '男', 年龄: '60', 职位: '保洁员' } },
];

let ledgerFail = false;
let ledgerConfigured = true;
const ROSTER_ROWS_REAL = ROSTER_ROWS;

globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock-fs-tenant-token', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    const tables = [
      ...(ledgerConfigured ? [{ table_id: LEDGER_TABLE_ID, name: 'H5移动端身份表' }] : []),
      { table_id: ROSTER_TABLE_ID, name: 'H5花名册表' },
    ];
    return new Response(JSON.stringify({ code: 0, data: { items: tables, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_TABLE_ID}/records`)) {
    if (!ledgerConfigured) return new Response(JSON.stringify({ code: 91402, msg: 'table not found' }), { status: 404 });
    if (ledgerFail) return new Response(JSON.stringify({ code: 500, msg: 'TEST_ONLY_mock upstream down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: LEDGER_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER_TABLE_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: ROSTER_ROWS_REAL, has_more: false } }), { status: 200 });
  }
  throw new Error('UNMOCKED URL (guard): ' + u);
};

const ENV = {
  STORAGE_BACKEND: 'feishu',
  FS_APP_TOKEN, FS_APP_ID: 'TEST_ONLY_mock-app-id', FS_APP_SECRET: 'TEST_ONLY_mock-app-secret',
  FS_LEDGER_TABLE_ID: LEDGER_TABLE_ID,
  FS_ROSTER_TABLE_ID: ROSTER_TABLE_ID,
  ROSTER_CACHE_TTL_MS: '0',
  WORKER_SESSION_SECRET: SESSION_SECRET,
};

let pass = 0; let failn = 0;
const results = [];
function ck(name, cond, detail = '') {
  if (cond) { pass++; results.push('PASS ' + name); }
  else { failn++; results.push('FAIL ' + name + ' :: ' + detail); }
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name + (cond ? '' : ' :: ' + detail));
}

async function tok(name, role, extra = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return signJwtHs256({
    iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: `r08-${name}`,
    name, role, department: extra.department || '', iat: nowSec, exp: nowSec + 1800, jti: 'r08-' + name,
    ...(extra.claims || {}),
  }, extra.secret || SESSION_SECRET);
}
async function get(path, token, envOverride) {
  const req = new Request('https://worker.local' + path, {
    method: 'GET',
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });
  const res = await worker.fetch(req, envOverride || ENV);
  const text = await res.text();
  let json = {}; try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}
const names = (j) => (j.items || []).map((x) => x.name).sort().join(',');

const tChen = await tok('陈总', '公司管理', { department: '安环管理部' });
const tLiu = await tok('刘经理', '经理', { department: '测试片区' });
const tZhao = await tok('赵管理', '管理员', { department: '测试一班' });
const tAmbig = await tok('重名', '管理员', { department: '甲组' });
const tTemp = await tok('临时人', '管理员', { department: '测试二班' });
const tGhost = await tok('幽灵账号', '管理员');
// 旧角色残留：签名有效但 payload.role 仍是「公司管理」，台账当前分级是管理员 → 必须以台账为准
const tStaleEscalation = await tok('赵管理', '公司管理', { department: '测试一班' });
const nowSec = Math.floor(Date.now() / 1000);
const tExpired = await signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: 'r08', name: '赵管理', role: '管理员', iat: nowSec - 1000, exp: nowSec - 10, jti: 'exp' }, SESSION_SECRET);
const tWrongKey = await tok('陈总', '公司管理', { secret: 'wrong-secret-0123456789abcdef' });

console.log('===== A. 未登录 / 伪造 / 过期 token =====');
{
  const r = await get('/api/mobile/roster');
  ck('A1 未登录 → 401 UNAUTHORIZED', r.status === 401 && r.json.code === 'UNAUTHORIZED', `${r.status}/${r.json.code}`);
  ck('A1b 未登录响应不含任何花名册条目', !r.json.items && !r.text.includes('李保洁'), r.text.slice(0, 120));
  const r2 = await get('/api/mobile/roster', 'not-a-jwt');
  ck('A2 伪造 token（非 JWT）→ 401', r2.status === 401, `${r2.status}`);
  const r3 = await get('/api/mobile/roster', tWrongKey);
  ck('A3 伪造签名 token（错误密钥）→ 401', r3.status === 401, `${r3.status}`);
  const r4 = await get('/api/mobile/roster', tExpired);
  ck('A4 过期 token → 401', r4.status === 401, `${r4.status}`);
}

console.log('===== B. 无授权 / 身份异常 → fail-closed =====');
{
  const r = await get('/api/mobile/roster?q=保洁&limit=200', tGhost);
  ck('B1 身份不在台账 → 403 ROSTER_IDENTITY_UNRESOLVED（不返回任何人）', r.status === 403 && r.json.code === 'ROSTER_IDENTITY_UNRESOLVED' && !r.text.includes('李保洁'), `${r.status}/${r.json.code}`);
  const r2 = await get('/api/mobile/roster?q=保洁', tAmbig);
  ck('B2 台账同名歧义 → 403 fail-closed', r2.status === 403 && r2.json.code === 'ROSTER_IDENTITY_UNRESOLVED', `${r2.status}/${r2.json.code}`);
  const r3 = await get('/api/mobile/roster', tTemp);
  ck('B3 分级不在白名单（角色无法派生）→ 403', r3.status === 403 && r3.json.code === 'ROSTER_IDENTITY_UNRESOLVED', `${r3.status}/${r3.json.code}`);
  const r4 = await get('/api/mobile/roster?area=' + encodeURIComponent('测试二班'), tTemp);
  ck('B4 无授权角色伪造 area 仍 403', r4.status === 403, `${r4.status}`);
}

console.log('===== C. 经理 / 管理员：只能看本人 + 台账子树，参数无法扩大范围 =====');
{
  const r0 = await get('/api/mobile/roster', tLiu);
  ck('C1a 经理无参调用默认收敛本人部门（测试片区，无花名册人员）→ 0 条，不泄露他人', r0.status === 200 && r0.json.total === 0 && !r0.text.includes('李保洁'), `${r0.status}/${r0.json.total}`);
  const r = await get('/api/mobile/roster?q=' + encodeURIComponent('赵'), tLiu);
  ck('C1 经理 q=赵 只返回子树内人员（赵管理），不含子树外李保洁/王三', r.status === 200 && names(r.json) === '赵管理', `${r.status}/${names(r.json)}`);
  ck('C2 经理响应 scope=SUBTREE、dataSource=feishu_compat', r.json.scope === 'SUBTREE' && r.json.dataSource === 'feishu_compat', `${r.json.scope}/${r.json.dataSource}`);
  const r2 = await get('/api/mobile/roster?q=' + encodeURIComponent('李'), tLiu);
  ck('C3 经理按姓名 q 搜索子树外人员 → 0 条（不可枚举全公司）', r2.status === 200 && r2.json.total === 0 && !r2.text.includes('李保洁'), `total=${r2.json.total}`);
  const r3 = await get('/api/mobile/roster?area=' + encodeURIComponent('测试二班'), tLiu);
  ck('C4 经理跨乡镇 area=测试二班 → 0 条', r3.status === 200 && r3.json.total === 0 && !r3.text.includes('王三'), `total=${r3.json.total}`);
  const r4 = await get('/api/mobile/roster?area=' + encodeURIComponent('测试一班'), tLiu);
  ck('C5 经理 area=测试一班 仅返回子树内赵管理（不含同班组子树外李保洁）', names(r4.json) === '赵管理' && !r4.text.includes('李保洁'), names(r4.json));
  const r5 = await get('/api/mobile/roster?q=' + encodeURIComponent('保洁'), tLiu);
  ck('C6 经理 q=保洁 → 0 条', r5.json.total === 0, `total=${r5.json.total}`);
  const r6 = await get('/api/mobile/roster?limit=200&offset=0&area=' + encodeURIComponent('测试一班'), tLiu);
  ck('C7 经理 limit=200/offset=0 仍仅 1 条', r6.json.total === 1 && r6.json.items.length === 1, `total=${r6.json.total}`);
  const r7 = await get('/api/mobile/roster?limit=200&offset=1', tLiu);
  ck('C8 经理 offset=1 → 0 条（偏移无法越出授权集合）', r7.json.items.length === 0, `items=${r7.json.items.length}`);
  const r8 = await get('/api/mobile/roster?q=' + encodeURIComponent('赵') + '&townshipCode=' + encodeURIComponent('测试二班') + '&department=' + encodeURIComponent('测试二班'), tLiu);
  ck('C9 客户端 townshipCode/department 参数不改变授权范围', names(r8.json) === '赵管理', names(r8.json));
  const r9 = await get('/api/mobile/roster?q=' + encodeURIComponent('王三'), tLiu);
  ck('C10 经理按工号/姓名猜其他人 → 空', r9.json.total === 0, `total=${r9.json.total}`);
}
{
  const r = await get('/api/mobile/roster', tZhao);
  ck('C11 管理员（无下级）只能看本人 1 条', r.status === 200 && names(r.json) === '赵管理' && r.json.total === 1, `${r.status}/${names(r.json)}`);
  const r2 = await get('/api/mobile/roster?area=' + encodeURIComponent('测试一班'), tZhao);
  ck('C12 管理员 area=测试一班 仍只返回本人，不含同班组李保洁', names(r2.json) === '赵管理' && !r2.text.includes('李保洁'), names(r2.json));
  const r3 = await get('/api/mobile/roster?q=A002', tZhao);
  ck('C13 管理员按编码查询他人 → 0 条', r3.json.total === 0, `total=${r3.json.total}`);
}
{
  // 旧角色残留（payload.role=公司管理，但台账分级=管理员）→ 必须以台账为准，不能拿全量
  const r = await get('/api/mobile/roster?q=' + encodeURIComponent('保洁'), tStaleEscalation);
  ck('C14 token 旧角色=公司管理 但台账分级=管理员 → 仍只返回子树（不放大）', r.status === 200 && r.json.scope === 'SUBTREE' && !r.text.includes('李保洁'), `${r.json.scope}/${names(r.json)}`);
  const r2 = await get('/api/mobile/roster', tStaleEscalation);
  ck('C15 旧角色 token 无参 → 仅本人赵管理', names(r2.json) === '赵管理', names(r2.json));
}

console.log('===== D. 公司管理（既有已批准口径）：可见全量，过滤/分页正常 =====');
{
  const r = await get('/api/mobile/roster?area=' + encodeURIComponent('测试一班'), tChen);
  ck('D1 公司管理 area=测试一班 命中赵管理+李保洁（离职甲已剔除）', r.status === 200 && names(r.json) === '李保洁,赵管理', `${r.status}/${names(r.json)}`);
  ck('D2 公司管理 scope=ALL', r.json.scope === 'ALL', r.json.scope);
  const r2 = await get('/api/mobile/roster?q=' + encodeURIComponent('李'), tChen);
  ck('D3 公司管理 q=李 → 李保洁', names(r2.json) === '李保洁', names(r2.json));
  const r3 = await get('/api/mobile/roster?limit=1&offset=1&area=' + encodeURIComponent('测试一班'), tChen);
  ck('D4 合法分页：limit=1&offset=1 → 返回第 2 条且 truncated=false（其后无更多）', r3.json.items.length === 1 && r3.json.truncated === false && r3.json.total === 2, `items=${r3.json.items.length} truncated=${r3.json.truncated} total=${r3.json.total}`);
  const r4 = await get('/api/mobile/roster?limit=9999&offset=-5&area=' + encodeURIComponent('测试一班'), tChen);
  ck('D5 异常 limit/offset 被夹紧（limit≤200, offset≥0）', r4.json.limit === 200 && r4.json.offset === 0 && r4.json.items.length === 2, `limit=${r4.json.limit} offset=${r4.json.offset}`);
  const r5 = await get('/api/mobile/roster?limit=abc&offset=xyz', tChen);
  ck('D6 非数字 limit/offset 回落默认值（50/0）', r5.json.limit === 50 && r5.json.offset === 0, `limit=${r5.json.limit} offset=${r5.json.offset}`);
}

console.log('===== E. 敏感字段最小化 =====');
{
  const r = await get('/api/mobile/roster?area=' + encodeURIComponent('测试一班'), tChen);
  const it = r.json.items[0] || {};
  const keys = Object.keys(it).sort().join(',');
  ck('E1 单条字段严格为白名单（recordId,code,name,job,dept,area,sex,age,phone）', keys === 'age,area,code,dept,job,name,phone,recordId,sex', keys);
  ck('E2 不返回身份证号等表内其他列', !r.text.includes(FAKE_ID_CARD) && !/\d{17}[\dXx]/.test(r.text), 'id card leaked');
  ck('E3 不泄漏会话密钥/飞书密钥/ Tenant Token', !r.text.includes(SESSION_SECRET) && !r.text.includes('TEST_ONLY_mock-app-secret') && !r.text.includes('tenant_access_token'), 'secret leaked');
  const m = await get('/api/mobile/roster?area=' + encodeURIComponent('测试一班'), tLiu);
  ck('E4 经理仅能看到子树内人员手机号（本人子树合法联系用途），看不到子树外手机号', m.text.includes(PHONE.zhao) && !m.text.includes(PHONE.li) && !m.text.includes('13900000299'), 'phone scope');
  const mgrCeiling = await get('/api/mobile/roster?limit=200&area=' + encodeURIComponent('测试一班'), tLiu);
  ck('E5 经理 limit=200 也仅返回 1 条本人子树记录', mgrCeiling.json.items.length === 1, `items=${mgrCeiling.json.items.length}`);
}

console.log('===== F. 上游异常 → fail-closed =====');
{
  ledgerFail = true;
  const r = await get('/api/mobile/roster', tChen);
  ck('F1 身份台账上游失败 → 502（不降级为全量/部门文字推断）', r.status === 502 && r.json.code === 'UPSTREAM_ERROR' && !r.text.includes('李保洁'), `${r.status}/${r.json.code}`);
  ledgerFail = false;
  ledgerConfigured = false;
  const r2 = await get('/api/mobile/roster', tChen, { ...ENV, FS_APP_TOKEN: 'TEST_ONLY_Aa1!c76077d1f1fe1fa6', FS_LEDGER_TABLE_ID: '' });
  ck('F2 身份台账未配置 → 503 IDENTITY_NOT_CONFIGURED', r2.status === 503 && r2.json.code === 'IDENTITY_NOT_CONFIGURED', `${r2.status}/${r2.json.code}`);
  ledgerConfigured = true;
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);
