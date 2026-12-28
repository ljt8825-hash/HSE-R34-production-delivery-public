/**
 * FIX-ACCEPTANCE-04 / C 线 · 四组培训子路由「真实 dev 数据库 + 真实 HTTP 服务」跨组织集成验证
 *
 * 证据类型：真实 HTTP 集成测试（非 mock）。断言真实 HTTP 响应、**数据库最终状态**、
 * 导出文件内容、审计记录、结构快照（业务请求不得改变表结构）。
 *
 * 守卫（项目红线）：
 *  - require config/db 之前硬设 DB_NAME=safety_dashboard_dev；首条 SQL 断言 current_database()，不符 exit(2)；
 *  - 调度器 / WPS 同步关闭；只连 dev 库，生产零接触；
 *  - fixture 全部带 FIXACC04-C- 前缀，结束后软删；新建的 fixture 用户精确删除；
 *  - 不执行任何 DDL / 不读取或修改 Secrets / 不写真实口令。
 *
 * 前置：后端服务 5877（dev 配置）已启动。
 *   PORT=5877 DB_NAME=safety_dashboard_dev SCHEDULER_ENABLED=false WPS_GRID_SYNC=false node server/app.js
 *
 * 在基线上按设计失败（缺陷再现）；集成 A/B 后应全部通过。两次原始输出均保留为证据。
 */
'use strict';
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.NODE_ENV = 'development';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';
// JWT_SECRET 来自 server/.env（gitignore，不打印不落盘）

const path = require('path');
const http = require('http');
const fs = require('fs');
const { createRequire } = require('module');
const serverRequire = createRequire(path.resolve(__dirname, '..', 'server', 'package.json'));
const jwt = serverRequire('jsonwebtoken');
const { pool, testConnection } = require('../server/config/db');
serverRequire('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });

const BASE = 'http://127.0.0.1:5877';
const API = '/api/training';
const MARK = 'FIXACC04-C-';
const ORG_A = 4;      // 生产管理部（子树 = [4]）
const ORG_B = 7;      // 环卫作业中心（子树 = 7..19），与 4 互不隶属
const EMP_A = 6704;   // org 4 在职员工
const EMP_B = 6706;   // org 7 在职员工
const USER_A = 1783;  // production / employee 6704
const USER_B = 1785;  // production / employee 6706
const USER_NO_ORG = 1789; // production / employee 11699（无有效在职组织）
const USER_ADMIN = 1;

const results = [];
let passCount = 0;
let schemaSnapshot = null;
let startedAt = null;

function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: String(detail) });
  if (ok) passCount++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

function req(method, url, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const r = http.request(`${BASE}${url}`, { method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

function json(r) { try { return JSON.parse(r.text); } catch (_) { return {}; } }
function namesOf(r) { return ((json(r).data || {}).list || []).map((x) => x.name); }
function signToken(u) {
  return jwt.sign(
    { id: u.id, username: u.username, role: u.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '2h', jwtid: `fixacc04-c-${u.id}-${Date.now()}` },
  );
}

async function snapshot() {
  const cols = await pool.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = ANY (current_schemas(false))
        AND table_name IN ('training_records','training_plans','training_attachments','training_versions','training_requirements','hse_training_ledger_monthly')`);
  const idx = await pool.query(
    `SELECT COUNT(*)::int AS c FROM pg_indexes
      WHERE schemaname = ANY (current_schemas(false))
        AND tablename IN ('training_records','training_plans','training_attachments','training_versions','training_requirements','hse_training_ledger_monthly')`);
  return { columns: cols.rows[0].c, indexes: idx.rows[0].c };
}

async function insertRecord(name, deptId, empId, trainingType) {
  const r = await pool.query(
    `INSERT INTO training_records
      (name, dept, position, training_type, training_date, content, result, remark, employee_id, dept_id, is_deleted)
     VALUES ($1,'fixture','fixture',$2,CURRENT_DATE,$3,'合格',$4,$5,$6,false) RETURNING id`,
    [name, trainingType, MARK, `${MARK}fixture`, empId, deptId],
  );
  return r.rows[0].id;
}

async function main() {
  if (!process.env.JWT_SECRET) { console.error('[FATAL] JWT_SECRET 未配置（server/.env）'); process.exit(1); }
  await testConnection();
  const db = await pool.query('SELECT current_database() AS db');
  if (db.rows[0].db !== 'safety_dashboard_dev') { console.error('[GUARD] 非 dev 库', db.rows[0].db); process.exit(2); }
  console.log('[GUARD] current_database =', db.rows[0].db);
  startedAt = new Date();
  schemaSnapshot = await snapshot();

  const health = await new Promise((resolve) => {
    const r = http.get(`${BASE}/api/health`, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(0));
  });
  if (!health) { console.error('[FATAL] 5877 服务未就绪'); process.exit(1); }
  check('服务健康', health > 0, `status=${health}`);

  // ---- 身份（复用 dev 库既有 fixture 用户；新建一个无员工绑定用户）----
  const rows = await pool.query(
    'SELECT id, username, role, employee_id, is_active FROM public.users WHERE id = ANY($1::bigint[])',
    [[USER_A, USER_B, USER_NO_ORG, USER_ADMIN]]);
  const users = Object.fromEntries(rows.rows.map((x) => [x.id, x]));
  const tokA = signToken(users[USER_A]);
  const tokB = signToken(users[USER_B]);
  const tokNoOrg = signToken(users[USER_NO_ORG]);
  const tokAdmin = signToken(users[USER_ADMIN]);
  check('A/B 两类 production 身份就绪', !!users[USER_A] && !!users[USER_B],
    `A=${users[USER_A] && users[USER_A].username}(emp ${users[USER_A] && users[USER_A].employee_id}) B=${users[USER_B] && users[USER_B].username}(emp ${users[USER_B] && users[USER_B].employee_id})`);

  await pool.query('DELETE FROM public.users WHERE username = $1', [`${MARK}NOEMP`]);
  const nu = await pool.query(
    `INSERT INTO public.users (username, password_hash, role, employee_id, is_active, must_change_password)
     VALUES ($1,'!fixture-no-login!','production',NULL,true,false) RETURNING id`, [`${MARK}NOEMP`]);
  const tokNoEmp = signToken({ id: nu.rows[0].id, username: `${MARK}NOEMP`, role: 'production' });
  check('无员工绑定用户就绪', !!nu.rows[0].id, `id=${nu.rows[0].id} employee_id=NULL`);

  // ---- fixtures：A / B 四组子路由记录、无归属、无员工绑定、B 专属类型 ----
  const ids = { a: {}, b: {} };
  const types = [['ledger', 'HSE'], ['new-employees', '新员工'], ['driver', '驾驶员'], ['taihang', '太行']];
  for (const [key, type] of types) {
    ids.a[key] = await insertRecord(`${MARK}A-${key}`, ORG_A, EMP_A, type);
    ids.b[key] = await insertRecord(`${MARK}B-${key}`, ORG_B, EMP_B, type);
  }
  const idNoOrg = await insertRecord(`${MARK}NOORG`, null, null, 'HSE');
  const idNoEmp = await insertRecord(`${MARK}NOEMP-REC`, null, null, 'HSE');
  const idBOnly = await insertRecord(`${MARK}B-ONLY-TYPE`, ORG_B, EMP_B, `${MARK}BTYPE`);
  check('fixture 就绪', true,
    `A=${Object.values(ids.a).join(',')} B=${Object.values(ids.b).join(',')} 无归属=${idNoOrg} 无员工=${idNoEmp} B专属类型=${idBOnly}`);

  // ---- 1. 四组子路由 GET：A 只见 A ----
  for (const [key] of types) {
    const p = key === 'ledger' ? 'ledger' : key;
    const r = await req('GET', `${API}/${p}?keyword=${MARK}&pageSize=100`, tokA);
    const names = namesOf(r);
    check(`GET /${p} A 只见 A、不见 B/无归属`, r.status === 200 &&
      names.includes(`${MARK}A-${key}`) && !names.includes(`${MARK}B-${key}`) &&
      !names.includes(`${MARK}NOORG`) && !names.includes(`${MARK}NOEMP-REC`),
    `status=${r.status} 可见=${JSON.stringify(names)}`);
  }

  // ---- 2. B 用户只见 B ----
  const rB = await req('GET', `${API}/ledger?keyword=${MARK}&pageSize=100`, tokB);
  const namesB = namesOf(rB);
  check('GET /ledger B 用户只见 B', rB.status === 200 &&
    namesB.includes(`${MARK}B-ledger`) && !namesB.includes(`${MARK}A-ledger`),
  `status=${rB.status} 可见=${JSON.stringify(namesB)}`);

  // ---- 3. 关联枚举入口：A 用户不得看到 B 专属 training_type ----
  const rOpt = await req('GET', `${API}/ledger/training-type-options`, tokA);
  const optList = ((json(rOpt).data || {}).list || []);
  check('GET /ledger/training-type-options 不泄露 B 专属类型',
    rOpt.status === 200 && !optList.includes(`${MARK}BTYPE`),
  `status=${rOpt.status} 含B专属=${optList.includes(`${MARK}BTYPE`)} 数量=${optList.length}`);

  // ---- 4. 无组织 / 无员工 / 无登录态 fail-closed ----
  const rNoOrg = await req('GET', `${API}/ledger`, tokNoOrg);
  check('无组织绑定用户 403', rNoOrg.status === 403, `status=${rNoOrg.status}`);
  const rNoEmp = await req('GET', `${API}/ledger`, tokNoEmp);
  check('无员工绑定用户 403', rNoEmp.status === 403, `status=${rNoEmp.status}`);
  const rAnon = await req('GET', `${API}/ledger`, null);
  check('缺少登录态 401', rAnon.status === 401, `status=${rAnon.status}`);

  // ---- 5. POST：伪造归属 / 跨组织员工 → 403 且数据库零落库 ----
  const beforePost = (await pool.query(`SELECT COUNT(*)::int AS c FROM training_records WHERE remark = $1 AND is_deleted = false`, [`${MARK}fixture`])).rows[0].c;
  const postB = await req('POST', `${API}/ledger`, tokA, { name: `${MARK}POST-B`, employee_id: EMP_B, remark: MARK });
  check('POST 提交 B 组织 employee_id → 403', postB.status === 403, `status=${postB.status}`);
  const postForge = await req('POST', `${API}/driver`, tokA, { name: `${MARK}POST-FORGE`, dept_id: ORG_B, remark: MARK });
  check('POST 伪造 dept_id → 403', postForge.status === 403, `status=${postForge.status}`);
  const postDept = await req('POST', `${API}/new-employees`, tokA, { name: `${MARK}POST-DEPT`, department: '环卫作业中心', remark: MARK });
  check('POST 伪造 department → 403', postDept.status === 403, `status=${postDept.status}`);
  const zeroInsert = await pool.query(
    `SELECT COUNT(*)::int AS c FROM training_records WHERE name IN ($1,$2,$3) AND is_deleted = false`,
    [`${MARK}POST-B`, `${MARK}POST-FORGE`, `${MARK}POST-DEPT`]);
  check('越权 POST 数据库状态零变化', zeroInsert.rows[0].c === 0, `新增记录=${zeroInsert.rows[0].c}（fixture 基线=${beforePost}）`);

  // ---- 6. POST 本单位员工 → 200、dept_id 服务端派生=A、审计写入 ----
  const postOwn = await req('POST', `${API}/taihang`, tokA,
    { name: `${MARK}POST-OWN`, employee_id: EMP_A, dept: '伪造部门文本', remark: MARK });
  const ownBody = json(postOwn);
  const ownId = ownBody.data && ownBody.data.id;
  const ownRow = ownId ? (await pool.query('SELECT dept_id, dept, employee_id FROM training_records WHERE id=$1', [ownId])).rows[0] : null;
  check('POST 本单位 200 且 dept_id 服务端派生=4', postOwn.status === 200 && ownRow && Number(ownRow.dept_id) === ORG_A,
    `status=${postOwn.status} dept_id=${ownRow && ownRow.dept_id} employee_id=${ownRow && ownRow.employee_id}`);
  check('POST 伪造 dept 文本不改变归属', !ownRow || String(ownRow.dept || '') !== '伪造部门文本',
    `dept=${ownRow && ownRow.dept}`);
  const auditCreate = await pool.query(
    `SELECT COUNT(*)::int AS c FROM sys_operation_log WHERE module='training-subroute' AND action='create' AND created_at >= $1`,
    [startedAt]);
  check('成功写入产生事务内审计记录', auditCreate.rows[0].c >= 1, `审计条数=${auditCreate.rows[0].c}`);

  // ---- 7. PUT / DELETE：猜 B 记录 ID、归属转移 ----
  const beforeB = (await pool.query('SELECT content, is_deleted FROM training_records WHERE id=$1', [ids.b.ledger])).rows[0];
  const putB = await req('PUT', `${API}/ledger/${ids.b.ledger}`, tokA, { content: `${MARK}越权修改` });
  check('PUT 猜 B 记录 ID 被拒', putB.status === 403 || json(putB).code === -2, `status=${putB.status} code=${json(putB).code}`);
  const afterB = (await pool.query('SELECT content, is_deleted FROM training_records WHERE id=$1', [ids.b.ledger])).rows[0];
  check('越权 PUT 数据库状态零变化',
    afterB && afterB.content === beforeB.content && afterB.is_deleted === beforeB.is_deleted,
  `content 未变=${afterB && afterB.content === beforeB.content}`);

  const putMove = await req('PUT', `${API}/new-employees/${ids.a['new-employees']}`, tokA, { employee_id: EMP_B });
  check('PUT 改绑 B 组织员工 → 403', putMove.status === 403, `status=${putMove.status}`);
  const deptAfter = (await pool.query('SELECT dept_id FROM training_records WHERE id=$1', [ids.a['new-employees']])).rows[0];
  check('归属未发生跨组织转移', deptAfter && Number(deptAfter.dept_id) === ORG_A, `dept_id=${deptAfter && deptAfter.dept_id}`);

  const delB = await req('DELETE', `${API}/driver/${ids.b.driver}`, tokA);
  check('DELETE 猜 B 记录 ID 被拒', delB.status === 403 || json(delB).code === -2, `status=${delB.status} code=${json(delB).code}`);
  const bStill = (await pool.query('SELECT is_deleted FROM training_records WHERE id=$1', [ids.b.driver])).rows[0];
  check('越权 DELETE 数据库状态零变化', bStill && bStill.is_deleted === false, `is_deleted=${bStill && bStill.is_deleted}`);

  // ---- 8. 导出内容（既有全量管理口径；production 被路由层拦截）----
  const expProd = await req('GET', `${API}/ledger/export`, tokA);
  check('production 子路由导出被角色门禁拦截', expProd.status === 403, `status=${expProd.status}`);
  const expAdmin = await req('GET', `${API}/ledger/export`, tokAdmin);
  const csv = expAdmin.text || '';
  check('admin 导出 CSV 内容含本轮 A/B fixtures', expAdmin.status === 200 &&
    csv.includes(`${MARK}A-ledger`) && csv.includes(`${MARK}B-ledger`),
  `status=${expAdmin.status} 含A=${csv.includes(`${MARK}A-ledger`)} 含B=${csv.includes(`${MARK}B-ledger`)}`);

  // ---- 9. 结构快照：普通业务请求不得触发 DDL ----
  const afterSnap = await snapshot();
  check('业务请求前后表结构零变化（运行时 DDL = 0）',
    afterSnap.columns === schemaSnapshot.columns && afterSnap.indexes === schemaSnapshot.indexes,
  `before=${JSON.stringify(schemaSnapshot)} after=${JSON.stringify(afterSnap)}`);

  // ---- 10. 清库（软删记录 + 精确删除自建用户）----
  const cleanRec = await pool.query(
    `UPDATE training_records SET is_deleted = true WHERE (name LIKE $1 OR remark = $2) AND is_deleted = false`,
    [`${MARK}%`, MARK]);
  await pool.query('DELETE FROM public.users WHERE username = $1', [`${MARK}NOEMP`]);
  check('fixture 清理', true, `软删 ${cleanRec.rowCount} 行；删除自建用户 1 个（dev 库留痕，生产零接触）`);

  const outDir = path.join(__dirname, '..', 'docs', 'AI智能分析',
    'HSE-DESKTOP-OVERALL-RUNNABLE-01-FIX-ACCEPTANCE-04', 'LINE-C-ISOLATION-TESTS', 'evidence');
  fs.mkdirSync(outDir, { recursive: true });
  // 结果文件名由调用方显式指定：基线证据与集成后证据分别落盘，互不覆盖，且不产生未跟踪临时文件。
  const outName = process.env.FIXACC04_E2E_OUT || 'dev-e2e-result.json';
  fs.writeFileSync(path.join(outDir, outName), JSON.stringify({
    generatedAt: new Date().toISOString(), database: 'safety_dashboard_dev', base: BASE, mark: MARK,
    orgA: ORG_A, orgB: ORG_B, empA: EMP_A, empB: EMP_B,
    schemaBefore: schemaSnapshot, schemaAfter: afterSnap,
    summary: `${passCount}/${results.length}`, results,
  }, null, 2));
  console.log(`\n===== 汇总：${passCount}/${results.length} PASS =====`);
  await pool.end();
  process.exit(passCount === results.length ? 0 : 1);
}

main().catch((e) => { console.error('[FATAL]', e && e.stack || e); process.exit(1); });
