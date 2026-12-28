/* HSE-R19：handleAssignComplete 实时身份台账 + 员工花名册 fail-closed 集成测试（离线 mock，无网络/无生产库）
 * 直接调用真实业务处理函数 handleAssignComplete（不是独立辅助函数）。
 * 运行：node test/r19-assign-complete-identity.test.mjs
 */
const workerMod = await import('../index.js');
const { signJwtHs256, handleAssignComplete } = workerMod;
const SECRET = 'TEST_ONLY_r19-assign-complete-mock-secret-0123456789';
const LEDGER_ID = 'tblR19Ledger';
const ROSTER_ID = 'tblR19Roster';
const PROD_ID = 'tblR19Prod';
const P = { zhangsan: '13900002001', lisi: '13900002002', wangwu: '13900002003' };
const TODO_FIELD_NAMES = ['整改接收人ID', '整改接收人姓名', '整改责任单位', '整改状态', '指派人ID', '指派人姓名', '指派人单位', '指派时间', '整改完成时间', '整改说明', '派发链路ID', '派发链路'];

function ledgerRows() {
  return [
    { record_id: 'L1', fields: { '姓名': '张三', '直接上级': '', '所属部门': '宁城街道片区', '职位': '管理员', '手机号': P.zhangsan, '分级': '管理员' } },
    { record_id: 'L2', fields: { '姓名': '李四', '直接上级': '', '所属部门': '柴胡店镇片区', '职位': '管理员', '手机号': P.lisi, '分级': '管理员' } },
    { record_id: 'L3', fields: { '姓名': '王五', '直接上级': '', '所属部门': '杜集镇片区', '职位': '管理员', '手机号': P.wangwu, '分级': '管理员' } },
  ];
}
function rosterRows() {
  return [
    { record_id: 'R1', fields: { '员工编码': 'E001', '姓名': '张三', '用工关系状态': '在职', '所属部门': '宁城街道片区', '手机号': P.zhangsan } },
    { record_id: 'R2', fields: { '员工编码': 'E002', '姓名': '李四', '用工关系状态': '在职', '所属部门': '柴胡店镇片区', '手机号': P.lisi } },
    { record_id: 'R3', fields: { '员工编码': 'E003', '姓名': '王五', '用工关系状态': '在职', '所属部门': '杜集镇片区', '手机号': P.wangwu } },
  ];
}
let ledger = ledgerRows();
let roster = rosterRows();
let ledgerMode = 'ok'; // ok | down | empty
let rosterMode = 'ok'; // ok | down | empty
let todoFields = { '整改接收人ID': P.zhangsan, '整改状态': '待整改' };
let updateCount = 0;
let lastUpdate = null;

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
    ];
    return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${LEDGER_ID}/records`)) {
    if (ledgerMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'ledger down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: ledgerMode === 'empty' ? [] : ledger, has_more: false } }), { status: 200 });
  }
  if (u.includes(`/tables/${ROSTER_ID}/records`)) {
    if (rosterMode === 'down') return new Response(JSON.stringify({ code: 500, msg: 'roster down' }), { status: 500 });
    return new Response(JSON.stringify({ code: 0, data: { items: rosterMode === 'empty' ? [] : roster, has_more: false } }), { status: 200 });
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
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: 'app-r19', FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: LEDGER_ID, FS_ROSTER_TABLE_ID: ROSTER_ID, FS_PATROL_PRODUCTION_TABLE_ID: PROD_ID,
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
    iat: now, exp: now + 1800, jti: 'r19-' + sub + '-' + Math.random().toString(36).slice(2, 8),
    ...(extra.claims || {}),
  }, SECRET);
}
async function complete(token, recordId = 'P1') {
  const headers = token ? { authorization: 'Bearer ' + token } : {};
  const req = new Request('https://worker.local/api/mobile/assign/complete', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ record_id: recordId, note: 'r19 test' }),
  });
  const res = await handleAssignComplete(req, ENV);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}
function reset() {
  ledger = ledgerRows(); roster = rosterRows(); ledgerMode = 'ok'; rosterMode = 'ok';
  todoFields = { '整改接收人ID': P.zhangsan, '整改状态': '待整改' };
  updateCount = 0; lastUpdate = null;
}

console.log('===== A. 正常在职员工 =====');
{
  reset();
  const r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('A1 在职员工可完成本人待办 → 200 且真实写入 updateRecord', r.status === 200 && r.json && r.json.success === true && updateCount === 1, `${r.status}/${updateCount}/${r.text}`);
  ck('A2 写入状态=已完成、说明=note', lastUpdate && lastUpdate.fields && lastUpdate.fields['整改状态'] === '已完成' && lastUpdate.fields['整改说明'] === 'r19 test', JSON.stringify(lastUpdate));
}

console.log('===== B. 离职 / 停用 / 调岗 / 换绑 / 降权 =====');
{
  reset(); roster[0].fields['用工关系状态'] = '离职';
  let r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B1 离职员工旧 Session → 403 ASSIGN_EMPLOYEE_INACTIVE，不写入', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE' && updateCount === 0, `${r.status}/${r.json && r.json.code}/${updateCount}`);

  reset(); roster[0].fields['用工关系状态'] = '停用';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B2 员工被禁用 → 403 ASSIGN_EMPLOYEE_INACTIVE', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); roster[0].fields['用工关系状态'] = '';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B3 员工状态为空/不可确认 → 403 fail-closed', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_INACTIVE', `${r.status}/${r.json && r.json.code}`);

  reset(); ledger[0].fields['所属部门'] = '柴胡店镇片区';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B4 调岗后旧部门 Session → 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); ledger[0].fields['手机号'] = P.lisi;
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B5 手机号变更后旧 Session → 403 ASSIGN_IDENTITY_UNRESOLVED', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_UNRESOLVED' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); ledger[0].fields['分级'] = '公司管理';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B6 角色变化后旧 Session（旧角色快照）→ 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE', `${r.status}/${r.json && r.json.code}`);

  reset(); roster[0].fields['姓名'] = '张三改';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('B7 员工姓名变更后旧 Session → 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE', `${r.status}/${r.json && r.json.code}`);
}

console.log('===== C. 越权待办 / 跨部门 / 跨人 =====');
{
  reset(); todoFields['整改接收人ID'] = P.lisi;
  let r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('C1 身份合法但不是待办接收人 → 403 FORBIDDEN，不写入', r.status === 403 && r.json.code === 'FORBIDDEN' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); todoFields['整改接收人ID'] = '';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('C2 待办无接收人/归属不明 → 403 FORBIDDEN', r.status === 403 && r.json.code === 'FORBIDDEN', `${r.status}/${r.json && r.json.code}`);

  reset();
  r = await complete(await tok('张三', P.zhangsan, '管理员', '柴胡店镇片区'));
  ck('C3 跨部门 token（部门与实时台账不一致）→ 403 ASSIGN_IDENTITY_STALE', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_STALE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset();
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区', { claims: { tenantId: 'other-project', projectId: 'other-project' } }));
  ck('C4 跨项目 scope 声明不能替代台账身份：仍按实时台账授权且不扩大范围（200 仅本人待办）', r.status === 200 && updateCount === 1, `${r.status}/${updateCount}`);
}

console.log('===== D. 身份台账 / 花名册故障 fail-closed =====');
{
  reset(); ledgerMode = 'down';
  let r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('D1 身份台账查询失败 → 502 IDENTITY_UNAVAILABLE，不写入', r.status === 502 && r.json.code === 'IDENTITY_UNAVAILABLE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); ledgerMode = 'empty';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('D2 身份台账无记录 → 403 ASSIGN_IDENTITY_UNRESOLVED，不写入', r.status === 403 && r.json.code === 'ASSIGN_IDENTITY_UNRESOLVED' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); rosterMode = 'down';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('D3 花名册查询失败 → 502 ROSTER_UNAVAILABLE，不写入', r.status === 502 && r.json.code === 'ROSTER_UNAVAILABLE' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); rosterMode = 'empty';
  r = await complete(await tok('张三', P.zhangsan, '管理员', '宁城街道片区'));
  ck('D4 花名册无对应员工 → 403 ASSIGN_EMPLOYEE_UNRESOLVED，不写入', r.status === 403 && r.json.code === 'ASSIGN_EMPLOYEE_UNRESOLVED' && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); const old = await tok('张三', P.lisi, '管理员', '宁城街道片区');
  r = await complete(old);
  ck('D5 Session 与身份台账手机号/姓名不一致 → 403，不写入', r.status === 403 && updateCount === 0, `${r.status}/${r.json && r.json.code}`);

  reset(); const bad = await signJwtHs256({ iss: 'hse-worker-mobile', aud: 'hse-mobile-h5', sub: P.zhangsan, name: '张三', role: '管理员', department: '宁城街道片区', iat: Math.floor(Date.now() / 1000) - 1000, exp: Math.floor(Date.now() / 1000) - 10, jti: 'r19-exp' }, SECRET);
  r = await complete(bad);
  ck('D6 过期 Session → 401，不写入', r.status === 401 && updateCount === 0, `${r.status}/${r.json && r.json.code}`);
}

console.log(`\n===== RESULT: ${pass} passed, ${failn} failed =====`);
process.exit(failn ? 1 : 0);
