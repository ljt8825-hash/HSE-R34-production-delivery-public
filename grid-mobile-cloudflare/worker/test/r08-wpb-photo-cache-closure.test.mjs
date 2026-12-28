/* HSE-R08-HIGH-ISSUES-CLOSURE-01 WP-B：照片缓存窗口关闭（NEW-M-02）专项测试（离线 mock）。
 * 验证：
 *   - 用户A读自己附件 200；用户B读用户A附件 403；跨用户不共享缓存鉴权结果
 *   - 缓存命中仍用 getRecord 实时重读记录并重验 token（保留索引缓存但不作为授权依据）
 *   - 台账权限撤销（经理→子树移除管理员；安环管理部→调离）立即生效，不等 30s TTL
 *   - 业务对象归属变更（照片从 A 记录移到 B 记录）立即生效；照片解绑后立即 404
 *   - 同一浏览器切换用户（不同 Bearer）不沿用前一用户缓存
 *   - 旧 token 篡改 role=公司管理 不能越权读取他人照片（角色以实时台账为准）
 *   - 并发读取共享 in-flight 扫描；并发失效后重扫且均拒绝
 *   - PG v1: token 与不存在的 file_token 仍 400/404
 * 运行：node test/r08-wpb-photo-cache-closure.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r08-wpb-cache-secret-0123456789';
const APP = 'r08-wpb-cache-app-token';
const LEDGER_ID = 'tblCacheLedger';
const PROD_ID = 'tblCacheProd';
const HAZARD_ID = 'tblCacheHazard';
const P = { chen: '13900000401', liu: '13900000402', zhao: '13900000403', li: '13900000404', an: '13900000405' };
const T_ZHAO = 'tokCacheZhaoOwn0001';
const T_LI = 'tokCacheLiOther0002';
const T_HAZ = 'tokCacheHazard0003';
let ledgerRows = [];
let prodRows = [];
let hazardRows = [];
let scanCounts = { ledger: 0, patrol: 0, hazard: 0 };
let singleReads = { patrol: 0, hazard: 0 };
let scanDelayMs = 0;
function resetData() {
  ledgerRows = [
    { record_id: 'L1', fields: { '姓名': '陈总', '直接上级': '', '所属部门': '安环管理部', '职位': '负责人', '手机号': P.chen, '分级': '公司管理' } },
    { record_id: 'L2', fields: { '姓名': '刘经理', '直接上级': '陈总', '所属部门': '测试片区', '职位': '乡镇作业中心经理', '手机号': P.liu, '分级': '乡镇作业中心经理' } },
    { record_id: 'L3', fields: { '姓名': '赵管理', '直接上级': '刘经理', '所属部门': '测试一班', '职位': '管理员', '手机号': P.zhao, '分级': '管理员' } },
    { record_id: 'L4', fields: { '姓名': '李管理', '直接上级': '', '所属部门': '测试二班', '职位': '管理员', '手机号': P.li, '分级': '管理员' } },
    { record_id: 'L5', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '管理员', '手机号': P.an, '分级': '管理员' } },
  ];
  prodRows = [
    { record_id: 'PR1', fields: { '巡查人ID': P.zhao, '违章照片': [{ file_token: T_ZHAO }], '整改后照片': [] } },
    { record_id: 'PR2', fields: { '巡查人ID': P.li, '违章照片': [{ file_token: T_LI }], '整改后照片': [] } },
  ];
  hazardRows = [{ record_id: 'HZ1', fields: { '现场照片': [{ file_token: T_HAZ }], '整改后照片': [] } }];
  scanCounts = { ledger: 0, patrol: 0, hazard: 0 };
  singleReads = { patrol: 0, hazard: 0 };
  scanDelayMs = 0;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) return new Response(JSON.stringify({ code: 0, tenant_access_token: 'mock-token', expire: 7200 }), { status: 200 });
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    return new Response(JSON.stringify({ code: 0, data: { items: [{ table_id: LEDGER_ID, name: 'H5移动端身份表' }, { table_id: PROD_ID, name: 'H5员工日常不安全行为台账' }, { table_id: HAZARD_ID, name: 'H5隐患排查台账表' }], has_more: false } }), { status: 200 });
  }
  const single = u.match(/\/tables\/([^/]+)\/records\/([^/?]+)/);
  if (single) {
    const tableId = single[1]; const rid = decodeURIComponent(single[2]);
    if (tableId === PROD_ID) singleReads.patrol++; else if (tableId === HAZARD_ID) singleReads.hazard++;
    const rows = tableId === PROD_ID ? prodRows : (tableId === HAZARD_ID ? hazardRows : ledgerRows);
    const row = rows.find((r) => r.record_id === rid);
    if (!row) return new Response(JSON.stringify({ code: 1254042, msg: 'RecordNotFound' }), { status: 404 });
    return new Response(JSON.stringify({ code: 0, data: { record: row } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    scanCounts.ledger++;
    return new Response(JSON.stringify({ code: 0, data: { items: ledgerRows, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/records`)) {
    scanCounts.patrol++;
    if (scanDelayMs) await sleep(scanDelayMs);
    return new Response(JSON.stringify({ code: 0, data: { items: prodRows.map((r) => ({ ...r, fields: { ...r.fields } })), has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${HAZARD_ID}/records`)) {
    scanCounts.hazard++;
    return new Response(JSON.stringify({ code: 0, data: { items: hazardRows, has_more: false } }), { status: 200 });
  }
  const mm = u.match(/\/drive\/v1\/medias\/([^/]+)\/download/);
  if (mm) return new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2]), { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '6' } });
  throw new Error('UNMOCKED URL: ' + u);
};
const ENV = { STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: APP, FS_APP_ID: 'a', FS_APP_SECRET: 's', FS_LEDGER_TABLE_ID: LEDGER_ID, FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID, FS_HAZARD_TABLE_ID: HAZARD_ID, ROSTER_CACHE_TTL_MS: '0', WORKER_SESSION_SECRET: SECRET };
let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); } else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
const SUB_BY_NAME = { '陈总': P.chen, '刘经理': P.liu, '赵管理': P.zhao, '李管理': P.li, '安管理': P.an };
async function tok(name, role, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: extra.sub || SUB_BY_NAME[name] || 'x', name, role, department: extra.department || '', iat: now, exp: now + 1800, jti: 'jc-' + name + (extra.tag || '') }, extra.secret || SECRET);
}
async function photo(ft, token, envOverride) {
  const res = await worker.fetch(new Request('https://worker.local/api/mobile/photo?ft=' + encodeURIComponent(ft), { method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {} }), envOverride || ENV);
  const buf = new Uint8Array(await res.arrayBuffer()); let json = null; try { json = JSON.parse(new TextDecoder().decode(buf)); } catch {}
  return { status: res.status, headers: res.headers, body: buf, json };
}
const tZhao = await tok('赵管理', '管理员', { department: '测试一班' });
const tLi = await tok('李管理', '管理员', { department: '测试二班' });
const tLiu = await tok('刘经理', '经理', { department: '测试片区' });
const tAn = await tok('安管理', '管理员', { department: '安环管理部' });
const tStaleZhao = await tok('赵管理', '公司管理', { department: '测试一班', tag: 'stale' });

console.log('===== A. 基础访问 + 跨用户隔离 =====');
resetData();
{
  const a = await photo(T_ZHAO, tZhao);
  ck('A1 用户A读自己附件 200，且响应禁止浏览器缓存（no-store）', a.status === 200 && a.headers.get('cache-control') === 'private, no-store', `${a.status}/${a.headers.get('cache-control')}`);
  const before = scanCounts.patrol;
  const b = await photo(T_ZHAO, tLi);
  ck('A2 用户B读A附件 403，响应不泄露图片字节', b.status === 403 && b.json && b.json.code === 'FORBIDDEN' && b.body[0] !== 0xFF, JSON.stringify(b.json));
  ck('A3 跨用户请求不复用A的缓存鉴权：B 必须新建自己的索引/扫描', b.status === 403 && scanCounts.patrol > before, `before=${before} after=${scanCounts.patrol}`);
  const a2 = await photo(T_ZHAO, tZhao);
  ck('A4 同用户缓存命中保留性能：不重复全表扫描，改用 getRecord 重验记录', a2.status === 200 && scanCounts.patrol === before + 1 && singleReads.patrol >= 1, JSON.stringify({ scans: scanCounts.patrol, single: singleReads.patrol }));
  const bOwn = await photo(T_LI, tLi);
  ck('A5 用户B读自己附件 200', bOwn.status === 200, String(bOwn.status));
  const aOther = await photo(T_LI, tZhao);
  ck('A6 用户A读B附件 403（替换附件 token / 猜 ID 均拒绝）', aOther.status === 403 && aOther.json.code === 'FORBIDDEN', JSON.stringify(aOther.json));
  for (const guess of ['tokCacheZhaoOwn000', 'tokCacheZhaoOwn000X', 'tokCacheZhaoOwn0002']) {
    const g = await photo(guess, tZhao);
    ck('A7 猜测相邻附件 token ' + guess + ' → 404 PHOTO_NOT_BOUND', g.status === 404 && g.json.code === 'PHOTO_NOT_BOUND', JSON.stringify(g.json));
  }
}

console.log('===== B. 台账权限撤销立即生效（不等 30s） =====');
resetData();
{
  const before = await photo(T_ZHAO, tLiu);
  ck('B1 刘经理初始：赵管理在子树内 → 200', before.status === 200, String(before.status));
  const l3 = ledgerRows.find((r) => r.record_id === 'L3');
  l3.fields['直接上级'] = ''; // 撤销刘经理对赵管理的管理关系，台账实时变化
  const after = await photo(T_ZHAO, tLiu);
  ck('B2 台账撤销子树关系后，刘经理立即 403（deptScopeCache/旧快照不再授权）', after.status === 403 && after.json.code === 'FORBIDDEN', JSON.stringify(after.json));
  l3.fields['直接上级'] = '刘经理';
  const restored = await photo(T_ZHAO, tLiu);
  ck('B3 恢复台账关系后立即恢复 200', restored.status === 200, String(restored.status));
  const anBefore = await photo(T_HAZ, tAn);
  ck('B4 安环管理部管理员初始读隐患照片 200', anBefore.status === 200, String(anBefore.status));
  const l5 = ledgerRows.find((r) => r.record_id === 'L5');
  l5.fields['所属部门'] = '测试二班'; // 调离安环管理部
  const anAfter = await photo(T_HAZ, tAn);
  ck('B5 台账调离安环管理部后，旧 token.department 仍写安环管理部也立即 403', anAfter.status === 403 && anAfter.json.code === 'FORBIDDEN', JSON.stringify(anAfter.json));
  l5.fields['所属部门'] = '安环管理部';
}

console.log('===== C. 业务对象归属变更 / 解绑立即生效 =====');
resetData();
{
  const a1 = await photo(T_ZHAO, tZhao);
  ck('C1 赵管理初始可读 200', a1.status === 200);
  const r1 = prodRows.find((r) => r.record_id === 'PR1'); const r2 = prodRows.find((r) => r.record_id === 'PR2');
  r1.fields['违章照片'] = [];
  r2.fields['违章照片'] = [{ file_token: T_ZHAO }];
  const a2 = await photo(T_ZHAO, tZhao);
  ck('C2 照片从 PR1 移挂到 PR2（巡查人=李管理）后，赵管理立即 403', a2.status === 403 && a2.json.code === 'FORBIDDEN', JSON.stringify(a2.json));
  const b2 = await photo(T_ZHAO, tLi);
  ck('C3 归属变更后，新记录所有人李管理立即 200', b2.status === 200, String(b2.status));
  r2.fields['违章照片'] = [];
  const a3 = await photo(T_ZHAO, tZhao);
  const b3 = await photo(T_ZHAO, tLi);
  ck('C4 照片解绑后，原双方立即 404 PHOTO_NOT_BOUND', a3.status === 404 && b3.status === 404 && a3.json.code === 'PHOTO_NOT_BOUND', `${a3.status}/${b3.status}`);
  r1.fields['违章照片'] = [{ file_token: T_ZHAO }];
  const back = await photo(T_ZHAO, tZhao);
  ck('C5 重新绑定回 PR1 后赵管理立即 200（新绑定不被缓存挡住）', back.status === 200, String(back.status));
}

console.log('===== D. 同一浏览器切换用户 / 篡改旧 token 角色 =====');
resetData();
{
  const a = await photo(T_ZHAO, tZhao);
  const b = await photo(T_ZHAO, tLi);
  const aAgain = await photo(T_ZHAO, tZhao);
  ck('D1 同一客户端依次 A→B→A：A200 / B403 / A200，无身份串用', a.status === 200 && b.status === 403 && aAgain.status === 200, `${a.status}/${b.status}/${aAgain.status}`);
  const stale = await photo(T_LI, tStaleZhao);
  ck('D2 赵管理旧 token.role=公司管理 读李管理照片 → 仍 403（角色以实时台账为准）', stale.status === 403 && stale.json.code === 'FORBIDDEN', JSON.stringify(stale.json));
  const v1 = await photo('v1:123', tZhao);
  ck('D3 PG v1: 附件 token 不走旧 Worker：400', v1.status === 400 && v1.json.code === 'PG_ATTACHMENT_TOKEN_REQUIRES_BACKEND', JSON.stringify(v1.json));
  const noAuth = await photo(T_ZHAO, null);
  const fake = await photo(T_ZHAO, 'bad.jwt.token');
  ck('D4 未登录/伪造 token → 401', noAuth.status === 401 && fake.status === 401, `${noAuth.status}/${fake.status}`);
}

console.log('===== E. 并发读取 + 缓存失效 =====');
resetData();
{
  const envConc = { ...ENV, FS_APP_TOKEN: 'TEST_ONLY_Aa1!82458cda57b9a974' };
  scanDelayMs = 40;
  const [c1, c2] = await Promise.all([photo(T_ZHAO, tZhao, envConc), photo(T_ZHAO, tZhao, envConc)]);
  ck('E1 并发首次读取：两个请求均 200，in-flight 只触发 1 次巡查表全表扫描', c1.status === 200 && c2.status === 200 && scanCounts.patrol === 1, JSON.stringify({ s1: c1.status, s2: c2.status, scans: scanCounts.patrol }));
  const before = scanCounts.patrol;
  const r1 = prodRows.find((r) => r.record_id === 'PR1');
  r1.fields['违章照片'] = []; // 缓存命中期间解绑
  const [d1, d2] = await Promise.all([photo(T_ZHAO, tZhao, envConc), photo(T_ZHAO, tZhao, envConc)]);
  ck('E2 并发缓存命中期间失效：两请求均 404，且重扫在并发间合并为 1 次', d1.status === 404 && d2.status === 404 && scanCounts.patrol === before + 1, JSON.stringify({ s1: d1.status, s2: d2.status, before, after: scanCounts.patrol }));
  scanDelayMs = 0;
  r1.fields['违章照片'] = [{ file_token: T_ZHAO }];
  const [e1, e2] = await Promise.all([photo(T_ZHAO, tZhao, envConc), photo(T_ZHAO, tLi, envConc)]);
  ck('E3 并发不同用户读同一附件：A 200、B 403，各自按身份授权', e1.status === 200 && e2.status === 403, `${e1.status}/${e2.status}`);
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);