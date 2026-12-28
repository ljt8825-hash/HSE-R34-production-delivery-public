/* HSE-R08-PHASE0 WP-B：照片/附件鉴权专项测试（离线 mock，无真实网络/无生产库）。
 * 覆盖：
 *   - 未登录 / 伪造 token / 过期 token
 *   - 替换他人附件 token（越权读取）→ 403
 *   - 跨乡镇附件访问（经理只能看本人+台账子树）→ 403
 *   - 不存在 / 未绑定任何业务记录的 file_token → 404 PHOTO_NOT_BOUND
 *   - 业务记录存在但上游 media 404 → 404 NOT_FOUND
 *   - 隐患照片：仅安环管理部身份可读；其他身份 403
 *   - 待办接收人 / 派发人 可读对应记录照片
 *   - PG 底座附件 token（v1:<id>）不得走旧 Worker 代理 → 400
 *   - 畸形 ft / 缺 ft → 400
 *   - 上游台账读取失败 → 502（不误判 404 也不放行）
 * 运行：node test/r08-wpb-photo-auth.test.mjs
 */
const workerMod = await import('../index.js');
const worker = workerMod.default;
const { signJwtHs256 } = workerMod;

const SECRET = 'TEST_ONLY_r08-wpb-mock-session-secret-0123456789';
const APP_TOKEN = 'TEST_ONLY_Aa1!b640dd1b6c2ef9e2';
const LEDGER_ID = 'tblWpbLedger';
const PROD_ID = 'tblWpbProd';
const HAZARD_ID = 'tblWpbHazard';

const P = {
  chen: '13900000301', // 公司管理（安环管理部）
  liu: '13900000302',  // 经理（测试片区）→ 子树：赵管理
  zhao: '13900000303', // 管理员（测试一班）
  li: '13900000304',   // 管理员（测试二班，不在刘经理子树）
  an: '13900000305',   // 安环管理部 管理员
};
const LEDGER_ROWS = [
  { record_id: 'L1', fields: { '姓名': '陈总', '直接上级': '', '所属部门': '安环管理部', '职位': '负责人', '手机号': P.chen, '分级': '公司管理' } },
  { record_id: 'L2', fields: { '姓名': '刘经理', '直接上级': '陈总', '所属部门': '测试片区', '职位': '乡镇作业中心经理', '手机号': P.liu, '分级': '乡镇作业中心经理' } },
  { record_id: 'L3', fields: { '姓名': '赵管理', '直接上级': '刘经理', '所属部门': '测试一班', '职位': '管理员', '手机号': P.zhao, '分级': '管理员' } },
  { record_id: 'L4', fields: { '姓名': '李管理', '直接上级': '', '所属部门': '测试二班', '职位': '管理员', '手机号': P.li, '分级': '管理员' } },
  { record_id: 'L5', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '管理员', '手机号': P.an, '分级': '管理员' } },
];

// file_token：10~200 位字母数字
const T_ZHAO = 'tokZahaoOwnPhoto001';     // 赵管理本人的巡查照片
const T_LI = 'tokLiOtherPhoto0002';      // 李管理本人的巡查照片（刘经理子树外）
const T_TODO_LIU = 'tokTodoForLiu00003'; // 派给刘经理整改的照片（巡查人=李管理）
const T_ASSIGNER_LIU = 'tokAssignerLiu004'; // 刘经理派发的照片（巡查人=李管理，指派人=刘经理）
const T_HAZ_SCENE = 'tokHazardScene005';   // 隐患现场照片
const T_HAZ_RECT = 'tokHazardRect006';    // 隐患整改后照片
const T_MISSING_MEDIA = 'tokMedia404Case007'; // 绑定在赵管理记录上但 media 404
const T_UNBOUND = 'tokUnboundNowhere08';  // 不绑定任何记录

const PROD_ROWS = [
  { record_id: 'PR1', fields: { '巡查人ID': P.zhao, '违章照片': [{ file_token: T_ZHAO }], '整改后照片': [] } },
  { record_id: 'PR2', fields: { '巡查人ID': P.li, '违章照片': [{ file_token: T_LI }], '整改后照片': [] } },
  { record_id: 'PR3', fields: { '巡查人ID': P.li, '违章照片': [{ file_token: T_TODO_LIU }], '整改接收人ID': P.liu, '整改状态': '待整改' } },
  { record_id: 'PR4', fields: { '巡查人ID': P.zhao, '违章照片': [{ file_token: T_ASSIGNER_LIU }], '指派人ID': P.liu, '派发链路ID': [P.liu, P.zhao].join('\u001f') } },
  { record_id: 'PR5', fields: { '巡查人ID': P.zhao, '违章照片': [{ file_token: T_MISSING_MEDIA }] } },
  // 隐患照片 token 不出现在巡查主台账，只能经隐患台账归属
];
const HAZARD_ROWS = [
  { record_id: 'HZ1', fields: { '现场照片': [{ file_token: T_HAZ_SCENE }], '整改后照片': [{ file_token: T_HAZ_RECT }] } },
];

let failHazardTable = false;
let failPatrolTable = false;
let media404 = new Set([T_MISSING_MEDIA]);

globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock-fs-tenant-token', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    const items = [
      { table_id: LEDGER_ID, name: 'H5移动端身份表' },
      { table_id: PROD_ID, name: 'H5员工日常不安全行为台账' },
      { table_id: HAZARD_ID, name: 'H5隐患排查台账表' },
    ];
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: LEDGER_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/records`)) {
    if (failPatrolTable) return new Response(JSON.stringify({ code: 500, msg: 'down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: PROD_ROWS, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${HAZARD_ID}/records`)) {
    if (failHazardTable) return new Response(JSON.stringify({ code: 500, msg: 'down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: HAZARD_ROWS, has_more: false } }), { status: 200 });
  }
  const mm = u.match(/\/drive\/v1\/medias\/([^/]+)\/download/);
  if (mm) {
    const tok = decodeURIComponent(mm[1]);
    if (media404.has(tok)) return new Response('not found', { status: 404 });
    return new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]), {
      status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '8' },
    });
  }
  throw new Error('UNMOCKED URL (guard): ' + u);
};

const ENV = {
  STORAGE_BACKEND: 'feishu',
  FS_APP_TOKEN: APP_TOKEN, FS_APP_ID: 'TEST_ONLY_mock-app-id', FS_APP_SECRET: 'TEST_ONLY_mock-app-secret',
  FS_LEDGER_TABLE_ID: LEDGER_ID,
  FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID,
  FS_HAZARD_TABLE_ID: HAZARD_ID,
  ROSTER_CACHE_TTL_MS: '0',
  WORKER_SESSION_SECRET: SECRET,
};

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, sub, role, department, extra = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return signJwtHs256({
    iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department,
    iat: nowSec, exp: nowSec + 1800, jti: 'r08b-' + sub + '-' + Math.random().toString(36).slice(2, 8),
    ...(extra.claims || {}),
  }, extra.secret || SECRET);
}
async function photo(ft, token, envOverride) {
  const q = ft === undefined ? '' : ('?ft=' + encodeURIComponent(ft));
  const req = new Request('https://worker.local/api/mobile/photo' + q, {
    method: 'GET', headers: token ? { authorization: 'Bearer ' + token } : {},
  });
  const res = await worker.fetch(req, envOverride || ENV);
  const buf = await res.arrayBuffer();
  let json = null; try { json = JSON.parse(new TextDecoder().decode(buf)); } catch { /* binary */ }
  return { status: res.status, json, bytes: buf.byteLength, ct: res.headers.get('content-type'), src: res.headers.get('x-data-source') };
}

const tChen = await tok('陈总', P.chen, '公司管理', '安环管理部');
const tLiu = await tok('刘经理', P.liu, '经理', '测试片区');
const tZhao = await tok('赵管理', P.zhao, '管理员', '测试一班');
const tLi = await tok('李管理', P.li, '管理员', '测试二班');
const tAn = await tok('安管理', P.an, '管理员', '安环管理部');
const nowSec = Math.floor(Date.now() / 1000);
const tExpired = await signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: P.zhao, name: '赵管理', role: '管理员', department: '测试一班', iat: nowSec - 1000, exp: nowSec - 10, jti: 'exp' }, SECRET);
const tWrong = await tok('陈总', P.chen, '公司管理', '安环管理部', { secret: 'wrong-secret-0000000000' });

console.log('===== A. 身份认证 =====');
{
  const r1 = await photo(T_ZHAO, null);
  ck('A1 未登录 → 401 UNAUTHORIZED', r1.status === 401 && r1.json && r1.json.code === 'UNAUTHORIZED', `${r1.status}/${r1.json && r1.json.code}`);
  const r2 = await photo(T_ZHAO, 'not.a.jwt');
  ck('A2 伪造 token → 401', r2.status === 401, `${r2.status}`);
  const r3 = await photo(T_ZHAO, tWrong);
  ck('A3 错误密钥签名 token → 401', r3.status === 401, `${r3.status}`);
  const r4 = await photo(T_ZHAO, tExpired);
  ck('A4 过期 token → 401', r4.status === 401, `${r4.status}`);
}

console.log('===== B. 参数与跨系统 token =====');
{
  const r1 = await photo(undefined, tZhao);
  ck('B1 缺少 ft → 400', r1.status === 400 && r1.json.code === 'BAD_REQUEST', `${r1.status}/${r1.json && r1.json.code}`);
  const r2 = await photo('v1:123', tZhao);
  ck('B2 PG 底座附件 token v1:<id> 不走旧 Worker → 400 PG_ATTACHMENT_TOKEN_REQUIRES_BACKEND', r2.status === 400 && r2.json.code === 'PG_ATTACHMENT_TOKEN_REQUIRES_BACKEND', `${r2.status}/${r2.json && r2.json.code}`);
  const r3 = await photo('bad token!!', tZhao);
  ck('B3 畸形 ft（含非法字符）→ 400', r3.status === 400, `${r3.status}`);
  const r4 = await photo('short', tZhao);
  ck('B4 过短 ft → 400', r4.status === 400, `${r4.status}`);
}

console.log('===== C. 合法用户访问自己的附件 =====');
{
  const r = await photo(T_ZHAO, tZhao);
  ck('C1 赵管理读本人巡查照片 → 200 且返回图片字节', r.status === 200 && r.ct === 'image/jpeg' && r.bytes === 8, `${r.status}/${r.ct}/${r.bytes}`);
  ck('C2 响应标注兼容来源 x-data-source=feishu_compat', r.src === 'feishu_compat', `${r.src}`);
  const rc = await photo(T_LI, tChen);
  ck('C3 公司管理可读任意巡查照片（既有 ALL 口径）', rc.status === 200, `${rc.status}`);
  const rl = await photo(T_LI, tLi);
  ck('C4 李管理读本人巡查照片 → 200', rl.status === 200, `${rl.status}`);
  const rm = await photo(T_ZHAO, tLiu);
  ck('C5 经理读子树内（赵管理）照片 → 200', rm.status === 200, `${rm.status}`);
  const ra = await photo(T_TODO_LIU, tLiu);
  ck('C6 待办接收人（整改接收人ID=我）可读派给自己整改的照片 → 200', ra.status === 200, `${ra.status}`);
  const rd = await photo(T_ASSIGNER_LIU, tLiu);
  ck('C7 派发人（指派人ID/派发链路=我）可读自己派出的记录照片 → 200', rd.status === 200, `${rd.status}`);
}

console.log('===== D. 越权 / 替换 token / 跨乡镇 =====');
{
  const r1 = await photo(T_LI, tZhao);
  ck('D1 赵管理替换成李管理的照片 token → 403 FORBIDDEN', r1.status === 403 && r1.json.code === 'FORBIDDEN', `${r1.status}/${r1.json && r1.json.code}`);
  const r2 = await photo(T_LI, tAn);
  ck('D2 安环管理部普通管理员读巡查照片（非本人/非子树/非派发）→ 403', r2.status === 403, `${r2.status}`);
  const r3 = await photo(T_ZHAO, tLi);
  ck('D3 跨乡镇：李管理读赵管理照片 → 403', r3.status === 403, `${r3.status}`);
  const r4 = await photo(T_ZHAO, tLiu.replace(/x/g, 'x'));
  // 正常经理读子树允许（见 C5）；验证跨乡镇：刘经理读子树外李管理的照片
  const r5 = await photo(T_LI, tLiu);
  ck('D4 刘经理（测试片区）读子树外测试二班李管理的照片 → 403', r5.status === 403 && r5.json.code === 'FORBIDDEN', `${r5.status}/${r5.json && r5.json.code}`);
  const r6 = await photo(T_TODO_LIU, tLi);
  ck('D5 李管理（记录巡查人）读自己的记录照片仍 200', r6.status === 200, `${r6.status}`);
}

console.log('===== E. 附件归属校验（不存在的附件 / 未绑定业务记录 / 记录与附件不匹配） =====');
{
  const r1 = await photo(T_UNBOUND, tChen);
  ck('E1 未绑定任何业务记录的 token（即使公司管理）→ 404 PHOTO_NOT_BOUND', r1.status === 404 && r1.json.code === 'PHOTO_NOT_BOUND', `${r1.status}/${r1.json && r1.json.code}`);
  const r2 = await photo(T_UNBOUND, tZhao);
  ck('E2 未绑定 token 普通用户 → 404（不泄露是否存在）', r2.status === 404 && r2.json.code === 'PHOTO_NOT_BOUND', `${r2.status}`);
  const r3 = await photo(T_ZHAO, tLiu);
  const r4 = await photo('tokNotExistAtAll9999', tChen);
  ck('E3 完全不存在且未绑定的附件 → 404 PHOTO_NOT_BOUND', r4.status === 404 && r4.json.code === 'PHOTO_NOT_BOUND', `${r4.status}/${r4.json && r4.json.code}`);
  const r5 = await photo(T_MISSING_MEDIA, tZhao);
  ck('E4 已绑定记录但上游 media 404 → 404 NOT_FOUND（不复用 PHOTO_NOT_BOUND）', r5.status === 404 && r5.json.code === 'NOT_FOUND', `${r5.status}/${r5.json && r5.json.code}`);
}

console.log('===== F. 隐患照片：仅安环管理部身份（与 hazardGate 同口径） =====');
{
  const r1 = await photo(T_HAZ_SCENE, tAn);
  ck('F1 安环管理部读隐患现场照片 → 200', r1.status === 200, `${r1.status}`);
  const r2 = await photo(T_HAZ_RECT, tChen);
  ck('F2 公司管理（安环管理部）读隐患整改后照片 → 200', r2.status === 200, `${r2.status}`);
  const r3 = await photo(T_HAZ_SCENE, tZhao);
  ck('F3 非安环管理部读隐患照片 → 403', r3.status === 403 && r3.json.code === 'FORBIDDEN', `${r3.status}/${r3.json && r3.json.code}`);
  const r4 = await photo(T_HAZ_RECT, tLiu);
  ck('F4 经理（非安环管理部）读隐患照片 → 403', r4.status === 403, `${r4.status}`);
}

console.log('===== G. 上游异常 fail-closed =====');
{
  failHazardTable = true;
  const r1 = await photo(T_UNBOUND, tChen, { ...ENV, FS_APP_TOKEN: 'TEST_ONLY_Aa1!4039eba8ea92f783' });
  ck('G1 隐患台账读取失败且 token 未在巡查台账命中 → 502（不误判 404，更不放行）', r1.status === 502 && r1.json.code === 'WPS_UPSTREAM_ERROR', `${r1.status}/${r1.json && r1.json.code}`);
  failHazardTable = false;
  failPatrolTable = true;
  const r2 = await photo(T_HAZ_SCENE, tAn);
  ck('G2 巡查台账读取失败但隐患台账命中且有权 → 仍 200（可用源独立判定）', r2.status === 200, `${r2.status}`);
  const r3 = await photo(T_UNBOUND, tChen, { ...ENV, FS_APP_TOKEN: 'TEST_ONLY_Aa1!85347a46dd57c602' });
  ck('G3 巡查台账读取失败且未命中 → 502', r3.status === 502, `${r3.status}`);
  failPatrolTable = false;
}

console.log('===== H. 旧测试兼容：路由仍注册且 handler 仍要求登录态 =====');
{
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  ck('H1 /api/mobile/photo 路由仍注册', src.includes("if (p === '/api/mobile/photo') return handleServerPhoto"));
  ck('H2 handleServerPhoto 仍校验 Worker Session', /async function handleServerPhoto[\s\S]{0,900}verifyWorkerSession/.test(src));
  ck('H3 handleServerPhoto 仍调用 downloadMedia（未简单关闭照片功能）', /async function handleServerPhoto[\s\S]*?downloadMedia\(env, fileToken\)/.test(src));
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
if (failn) process.exit(1);
