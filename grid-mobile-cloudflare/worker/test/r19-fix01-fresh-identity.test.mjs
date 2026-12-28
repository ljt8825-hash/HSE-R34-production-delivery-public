/* HSE-R19-FIX01：缓存开启（ROSTER_CACHE_TTL_MS=1800）时 handleAssignComplete 必须绕过花名册两级缓存。
 * 直接调用真实 handleAssignComplete 与真实 worker.fetch（普通花名册查询）；仅 mock 上游 fetch 与 Cache API。
 * 运行：node test/r19-fix01-fresh-identity.test.mjs
 */
const workerMod = await import('../index.js');
const { signJwtHs256, handleAssignComplete } = workerMod;
const SECRET = 'TEST_ONLY_r19-fix01-fresh-roster-secret-0123456789';
const LEDGER_ID = 'tblF01Ledger';
const ROSTER_ID = 'tblF01Roster';
const PROD_ID = 'tblF01Prod';
const P = { admin: '13900003000', zhangsan: '13900003001', lisi: '13900003002', wangwu: '13900003003' };
const TODO_FIELD_NAMES = ['整改接收人ID', '整改接收人姓名', '整改责任单位', '整改状态', '指派人ID', '指派人姓名', '指派人单位', '指派时间', '整改完成时间', '整改说明', '派发链路ID', '派发链路'];

function ledgerRows() {
  return [
    { record_id: 'L0', fields: { '姓名': '安管理', '直接上级': '', '所属部门': '安环管理部', '职位': '公司管理', '手机号': P.admin, '分级': '公司管理' } },
    { record_id: 'L1', fields: { '姓名': '张三', '直接上级': '', '所属部门': '宁城街道片区', '职位': '管理员', '手机号': P.zhangsan, '分级': '管理员' } },
    { record_id: 'L2', fields: { '姓名': '李四', '直接上级': '', '所属部门': '柴胡店镇片区', '职位': '管理员', '手机号': P.lisi, '分级': '管理员' } },
  ];
}
function rosterRows() {
  return [
    { record_id: 'R0', fields: { '员工编码': 'E000', '姓名': '安管理', '用工关系状态': '在职', '所属部门': '安环管理部', '手机号': P.admin } },
    { record_id: 'R1', fields: { '员工编码': 'E001', '姓名': '张三', '用工关系状态': '在职', '所属部门': '宁城街道片区', '手机号': P.zhangsan } },
    { record_id: 'R2', fields: { '员工编码': 'E002', '姓名': '李四', '用工关系状态': '在职', '所属部门': '柴胡店镇片区', '手机号': P.lisi } },
  ];
}
let ledger = ledgerRows();
let roster = rosterRows();
let ledgerMode = 'ok';
let rosterMode = 'ok';
let todoFields = { '整改接收人ID': P.zhangsan, '整改状态': '待整改' };
let updateCount = 0;
let lastUpdate = null;
let rosterScans = 0;

// 模拟 Cloudflare Cache API（跨 isolate 共享缓存）
const cacheStore = new Map();
let cacheMatchCalls = 0;
let cachePutCalls = 0;
globalThis.caches = {
  default: {
    async match(url) {
      cacheMatchCalls++;
      const v = cacheStore.get(String(url));
      return v ? v.clone() : undefined;
    },
    async put(url, res) {
      cachePutCalls++;
      cacheStore.set(String(url), res.clone());
    },
  },
};

globalThis.fetch = async (url, init) => {
  const u = String(url);
  const method = String((init && init.method) || 'GET').toUpperCase();
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'mock', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    const items = [
      { table_id: LEDGER_ID, name: 'H5移动端身份表' },
      { table_id: ROSTER_ID, name: 'H5花名册表' },
      { table_id: PROD_ID, name: 'H5员工日常不安全行为台账' },
    ];
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    if (ledgerMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'ledger down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: ledger, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER_ID}/records`)) {
    rosterScans++;
    if (rosterMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'roster down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: roster, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/fields`)) {
    return new Response(JSON.stringify({ code: 0, data: { items: TODO_FIELD_NAMES.map((field_name) => ({ field_name })), has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${PROD_ID}/records/`)) {
    if (method === 'PUT') {
      updateCount++;
      try { lastUpdate = JSON.parse(String((init && init.body) || '{}')); } catch { lastUpdate = null; }
      return new Response(JSON.stringify({ code: 0, data: { record: { record_id: 'P1', fields: (lastUpdate && lastUpdate.fields) || {} } } }), { status: 200 });
    }
    return new Response(JSON.stringify({ code: 0, data: { record: { record_id: 'P1', fields: todoFields } } }), { status: 200 });
  }
  throw new Error('UNMOCKED URL: ' + method + ' ' + u);
};

const ENV = {
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: 'app-f01', FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: LEDGER_ID, FS_ROSTER_TABLE_ID: ROSTER_ID, FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID,
  ROSTER_CACHE_TTL_MS: '1800', WORKER_SESSION_SECRET: SECRET,
};

let pass = 0; let failn = 0;
function ck(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { failn++; console.log('FAIL  ' + name + ' :: ' + detail); }
}
async function tok(name, sub, role, department, secret = SECRET) {
  const now = Math.floor(Date.now() / 1000);
  return signJwtHs256({
    iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub, name, role, department,
    iat: now, exp: now + 1800, jti: 'f01-' + sub + '-' + Math.random().toString(36).slice(2, 8),
  }, secret);
}
async function complete(token, handler = handleAssignComplete, env = ENV) {
  const req = new Request('https://worker.local/api/mobile/assign/complete', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ record_id: 'P1', note: 'f01 test' }),
  });
  const res = await handler(req, env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}
async function normalRosterQuery(token, env = ENV) {
  const req = new Request('https://worker.local/api/mobile/roster?q=' + encodeURIComponent('张三') + '&limit=5', {
    method: 'GET', headers: { authorization: 'Bearer ' + token },
  });
  const res = await workerMod.default.fetch(req, env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}
function reset() {
  ledger = ledgerRows(); roster = rosterRows(); ledgerMode = 'ok'; rosterMode = 'ok';
  todoFields = { '整改接收人ID': P.zhangsan, '整改状态': '待整改' };
  updateCount = 0; lastUpdate = null; rosterScans = 0;
}

console.log('===== A. 缓存开启：普通查询命中缓存，但 handleAssignComplete 不复用旧缓存 =====');
{
  reset();
  const adminT = await tok('安管理', P.admin, '公司管理', '安环管理部');
  const targetT = await tok('张三', P.zhangsan, '管理员', '宁城街道片区');
  let r = await normalRosterQuery(adminT);
  ck('A1 普通花名册查询首次成功并回源 + 写 Cache API', r.status === 200 && rosterScans === 1 && cachePutCalls >= 1, `${r.status}/scans=${rosterScans}/puts=${cachePutCalls}`);
  r = await normalRosterQuery(adminT);
  ck('A2 TTL=1800 普通查询第二次命中进程内缓存（不新增回源）', r.status === 200 && rosterScans === 1, `${r.status}/scans=${rosterScans}`);

  // 上游改为离职；普通查询仍命中旧缓存（证明缓存确实开启且陈旧）
  roster[1].fields['用工关系状态'] = '离职';
  r = await normalRosterQuery(adminT);
  const cachedHit = (r.json && JSON.stringify(r.json).includes('张三'));
  ck('A3 缓存开启下普通查询仍读旧缓存（对照，说明缓存未被全局关闭）', r.status === 200 && cachedHit && rosterScans === 1, `${r.status}/scans=${rosterScans}`);

  const scansBefore = rosterScans;
  const matchesBefore = cacheMatchCalls;
  r = await complete(targetT);
  ck('A4 缓存含旧在职数据时离职员工完成待办 → 403 ASSIGN_EMPLOYEE_INACTIVE', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE', `${r.status}/${r.json && r.json.code}`);
  ck('A5 拒绝写入：updateRecord 调用次数=0', updateCount === 0, `updates=${updateCount}`);
  ck('A6 安全路径绕过缓存：真实回源花名册 +1 且不读 Cache API', rosterScans === scansBefore + 1 && cacheMatchCalls === matchesBefore, `scans ${scansBefore}->${rosterScans}; matches ${matchesBefore}->${cacheMatchCalls}`);

  // 连续第二次仍必须回源（不复用任何缓存）
  const scans2 = rosterScans;
  r = await complete(targetT);
  ck('A7 连续第二次仍直接回源，不复用缓存 → 403 且 scans+1', r.status === 403 && rosterScans === scans2 + 1 && updateCount === 0, `${r.status}/scans ${scans2}->${rosterScans}`);

  // 恢复在职后正常完成待办
  roster[1].fields['用工关系状态'] = '在职';
  r = await complete(targetT);
  ck('A8 恢复在职后正常完成待办 → 200 且真实写入', r.status === 200 && r.json.success === true && updateCount === 1 && lastUpdate.fields['整改状态'] === '已完成', `${r.status}/updates=${updateCount}`);
}

console.log('===== B. Cache API 存在旧缓存（独立模块实例无进程内缓存）=====');
{
  reset();
  cacheStore.clear();
  const targetT = await tok('张三', P.zhangsan, '管理员', '宁城街道片区');
  // 用独立模块实例（无进程内缓存）执行普通查询，把「在职」快照写入 Cache API
  const adminT = await tok('安管理', P.admin, '公司管理', '安环管理部');
  const normalMod = await import('../index.js?fix01-normal-cacheapi=1');
  const req = new Request('https://worker.local/api/mobile/roster?q=' + encodeURIComponent('张三') + '&limit=5', {
    method: 'GET', headers: { authorization: 'Bearer ' + adminT },
  });
  const nres = await normalMod.default.fetch(req, ENV);
  let r = { status: nres.status };
  ck('B1 普通查询将旧在职快照写入 Cache API', r.status === 200 && cacheStore.size >= 1, `status=${r.status}/cacheSize=${cacheStore.size}`);
  // 上游改为停用；新模块实例无进程内缓存，但 Cache API 仍有旧数据
  roster[1].fields['用工关系状态'] = '停用';
  const freshMod = await import('../index.js?fix01-cache-api=1');
  const scansBefore = rosterScans;
  const matchesBefore = cacheMatchCalls;
  r = await complete(targetT, freshMod.handleAssignComplete);
  ck('B2 Cache API 有旧在职缓存、无进程缓存时停用员工 → 403 ASSIGN_EMPLOYEE_INACTIVE', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE', `${r.status}/${r.json && r.json.code}`);
  ck('B3 绕过 Cache API：match 调用不增加，且真实回源 +1，update=0', cacheMatchCalls === matchesBefore && rosterScans === scansBefore + 1 && updateCount === 0, `matches ${matchesBefore}->${cacheMatchCalls}; scans ${scansBefore}->${rosterScans}; updates=${updateCount}`);
}

console.log('===== C. 其他身份变化与故障 fail-closed =====');
{
  const targetT = await tok('张三', P.zhangsan, '管理员', '宁城街道片区');
  reset(); roster[1].fields['用工关系状态'] = '停用';
  let r = await complete(targetT);
  ck('C1 停用后旧 Session → 403 INACTIVE，不写入', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); roster[1].fields['手机号'] = P.lisi;
  r = await complete(targetT);
  ck('C2 花名册手机号变更后旧 Session → 403 ASSIGN_EMPLOYEE_UNRESOLVED', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_UNRESOLVED', `${r.status}/${r.json && r.json.code}`);

  reset(); roster[1].fields['姓名'] = '张三改';
  r = await complete(targetT);
  ck('C3 花名册姓名变化后旧 Session → 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE', `${r.status}/${r.json && r.json.code}`);

  reset(); ledger[1].fields['所属部门'] = '柴胡店镇片区';
  r = await complete(targetT);
  ck('C4 部门变化（调岗）后旧 Session → 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE', `${r.status}/${r.json && r.json.code}`);

  reset(); ledger[1].fields['分级'] = '公司管理';
  r = await complete(targetT);
  ck('C5 角色变化后旧 Session → 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE', `${r.status}/${r.json && r.json.code}`);

  reset(); roster.push({ record_id: 'R9', fields: { '员工编码': 'E009', '姓名': '张三', '用工关系状态': '在职', '所属部门': '宁城街道片区', '手机号': P.zhangsan } });
  r = await complete(targetT);
  ck('C6 花名册重复手机号 → 403 ASSIGN_EMPLOYEE_UNRESOLVED，不写入', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_UNRESOLVED' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); ledger.push({ record_id: 'L9', fields: { '姓名': '张三', '直接上级': '', '所属部门': '宁城街道片区', '职位': '管理员', '手机号': P.zhangsan, '分级': '管理员' } });
  r = await complete(targetT);
  ck('C7 身份台账重复手机号 → 403 ASSIGN_IDENTITY_UNRESOLVED，不写入', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_UNRESOLVED' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); ledgerMode = 'down';
  r = await complete(targetT);
  ck('C8 身份台账不可用 → 502 IDENTITY_UNAVAILABLE，不写入', r.status === 502 && r.json.code === 'IDENTITY_UNAVAILABLE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); rosterMode = 'down';
  r = await complete(targetT);
  ck('C9 花名册不可用 → 502 ROSTER_UNAVAILABLE，不回退缓存、不写入', r.status === 502 && r.json.code === 'ROSTER_UNAVAILABLE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);
}

console.log('===== D. 缓存清空/失效后恢复正常 =====');
{
  reset();
  cacheStore.clear();
  const targetT = await tok('张三', P.zhangsan, '管理员', '宁城街道片区');
  let r = await complete(targetT);
  ck('D1 清空 Cache API 后在职员工正常完成 → 200 且写入', r.status === 200 && updateCount === 1, `${r.status}/updates=${updateCount}`);
  reset();
  const freshMod = await import('../index.js?fix01-ttl0=1');
  const adminT = await tok('安管理', P.admin, '公司管理', '安环管理部');
  const scansBefore = rosterScans;
  r = await normalRosterQuery(adminT, { ...ENV, ROSTER_CACHE_TTL_MS: '0' });
  ck('D2 缓存失效（TTL=0）普通查询恢复回源', r.status === 200 && rosterScans === scansBefore + 1, `${r.status}/scans ${scansBefore}->${rosterScans}`);
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);