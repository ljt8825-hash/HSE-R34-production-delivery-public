/**
 * FIX-ACCEPTANCE-03 / D 线 · 培训记录六类接口 dev 真实链路验证
 *
 * 守卫（红线）：
 *  - 仅连 safety_dashboard_dev；require config/db 前硬设 DB_NAME；首条 SQL 断言 current_database()；
 *  - fixture 全部落 dev 库并显式标注 remark，结束后软删清理；
 *  - 生产库零接触。
 *
 * 验证内容（HTTP 真实链路 http://127.0.0.1:5877）：
 *  1. production（org A=4 子树）列表只见 A 不见 B/无归属；
 *  2. 详情猜 B 记录 id → code -2；
 *  3. 新增伪造 org B 员工 → 403；为本单位员工 → 200 且 dept_id 服务端派生=A；
 *  4. 编辑 B 记录 → -2；改绑 B 员工 → 403；
 *  5. 删除 B 记录 → -2；
 *  6. 导出：production 被路由层 requireRole('admin','hse_manager') 拦截 403
 *     （service 层 exportRecords 亦带与列表同一范围条件，纵深防御）；
 *     admin 全量导出含 A/B 全部 fixture（既有全量管理口径，未扩大权限）；
 *  7. admin 行为不变（全量可见）；
 *  8. 统计接口 200。
 */
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.NODE_ENV = 'development';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';
// JWT_SECRET/JWT_REFRESH_SECRET 一律来自 server/.env（下方 serverRequire('dotenv') 载入），不硬设占位值

const { pool, testConnection } = require('../server/config/db');
// pg/jsonwebtoken 只装在 server/ 下：用 createRequire 从 server/package.json 解析
const { createRequire } = require('module');
const serverRequire = createRequire(require('path').resolve(__dirname, '..', 'server', 'package.json'));
const jwt = serverRequire('jsonwebtoken');
const http = require('http');
// 与后端同一密钥来源（server/.env，gitignore；不打印不落盘）
serverRequire('dotenv').config({ path: require('path').join(__dirname, '..', 'server', '.env') });

const BASE = 'http://127.0.0.1:5877';
const API = '/api';
const MARK = 'FIXACC03-VERIFY';
const results = [];
let passCount = 0;

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (ok) passCount++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

function req(method, path, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const r = http.request(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '2h', jwtid: `fixacc03-${user.id}-${Date.now()}` },
  );
}

if (!process.env.JWT_SECRET) { console.error('[FATAL] JWT_SECRET 未配置（server/.env）'); process.exit(1); }

async function main() {
  await testConnection();
  const db = await pool.query('SELECT current_database() AS db');
  if (db.rows[0].db !== 'safety_dashboard_dev') { console.error('[GUARD] 非 dev 库', db.rows[0].db); process.exit(2); }
  console.log('[GUARD] current_database =', db.rows[0].db);

  // 0. 服务健康
  const health = await new Promise((resolve) => {
    const r = http.get(`${BASE}/api/hse/rules/trainings`, { headers: { Authorization: 'Bearer x' } }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(0));
  });
  if (!health) { console.error('[FATAL] 5877 服务未就绪'); process.exit(1); }

  // 1. 用户与身份
  const prod = (await pool.query("SELECT id, username, role FROM users WHERE id = 1783 AND is_active = true")).rows[0];
  const admin = (await pool.query("SELECT id, username, role FROM users WHERE id = 1 AND is_active = true")).rows[0];
  if (!prod || !admin) { console.error('[FATAL] 测试用户缺失'); process.exit(1); }
  const prodToken = signToken(prod);
  const adminToken = signToken(admin);
  check('身份就绪', true, `prod=${prod.username}(org A 子树根=4) admin=${admin.username}`);

  // 2. fixture：A 记录（dept_id=4）、B 记录（dept_id=2）、无归属记录
  const ins = async (name, deptId, empId) => (await pool.query(
    `INSERT INTO training_records (name, dept, position, training_type, training_date, content, result, remark, employee_id, dept_id, is_deleted)
     VALUES ($1, 'fixture', 'fixture', 'HSE', CURRENT_DATE, $2, '合格', $3, $4, $5, false) RETURNING id`,
    [name, MARK, `${MARK} fixture`, empId, deptId],
  )).rows[0].id;
  const idA = await ins(`${MARK}-A`, 4, 6704);
  const idB = await ins(`${MARK}-B`, 2, 6692);
  const idN = (await pool.query(
    `INSERT INTO training_records (name, dept, position, training_type, training_date, content, result, remark, is_deleted)
     VALUES ($1, 'fixture', 'fixture', 'HSE', CURRENT_DATE, $2, '合格', $3, false) RETURNING id`,
    [`${MARK}-NOORG`, MARK, `${MARK} fixture-noorg`],
  )).rows[0].id;
  check('fixture 就绪', true, `A=${idA}(dept4) B=${idB}(dept2) 无归属=${idN}`);

  // 3. 列表：production 只见 A
  const listR = await req('GET', `${API}/training/records?keyword=${MARK}&pageSize=50`, prodToken);
  const listBody = JSON.parse(listR.text);
  const names = (listBody.data?.list || []).map((x) => x.name);
  check('列表隔离', listR.status === 200 && names.includes(`${MARK}-A`) && !names.includes(`${MARK}-B`) && !names.includes(`${MARK}-NOORG`),
    `status=${listR.status} 可见=${JSON.stringify(names)}`);

  // 4. 详情：B 记录 → -2（不泄露）
  const getB = await req('GET', `${API}/training/records/${idB}`, prodToken);
  const getBBody = JSON.parse(getB.text);
  check('详情不泄露', getBBody.code === -2 && getBBody.data === null, `code=${getBBody.code}`);
  const getA = await req('GET', `${API}/training/records/${idA}`, prodToken);
  const getABody = JSON.parse(getA.text);
  check('详情本单位', getABody.code === 0 && getABody.data && getABody.data.id === idA, `code=${getABody.code}`);

  // 5. 新增：org B 员工 → 403
  const cB = await req('POST', `${API}/training/records`, prodToken, { name: `${MARK}-cross`, employee_id: 6692, dept_id: 2 });
  check('新增他组织 403', cB.status === 403, `status=${cB.status}`);
  const cA = await req('POST', `${API}/training/records`, prodToken, { name: `${MARK}-own`, employee_id: 6704 });
  const cABody = JSON.parse(cA.text);
  const ownId = cABody.data?.id;
  const ownDept = ownId ? (await pool.query('SELECT dept_id FROM training_records WHERE id=$1', [ownId])).rows[0].dept_id : null;
  check('新增本单位 200 且 dept_id 派生=4', cA.status === 200 && Number(ownDept) === 4, `status=${cA.status} dept_id=${ownDept}`);
  const dupCheck = await pool.query('SELECT COUNT(*)::int AS c FROM training_records WHERE name=$1 AND remark LIKE $2 AND is_deleted=false', [`${MARK}-cross`, `%${MARK}%`]);
  check('新增他组织零落库', dupCheck.rows[0].c === 0, `count=${dupCheck.rows[0].c}`);

  // 6. 编辑：B 记录 → -2；改绑 B 员工 → 403
  const uB = await req('PUT', `${API}/training/records/${idB}`, prodToken, { score: 1 });
  check('编辑他组织 -2', JSON.parse(uB.text).code === -2, `status=${uB.status}`);
  const uMove = await req('PUT', `${API}/training/records/${idA}`, prodToken, { employee_id: 6692 });
  check('改绑他组织员工 403', uMove.status === 403, `status=${uMove.status}`);

  // 7. 删除：production 被路由层 requireRole('admin','hse_manager') 拦截 → 403（纵深防御正确行为；
  //    service 层归属校验（-2）由 lineATrainingOrgScope 单测覆盖，路由层对 production 不放行）
  const dB = await req('DELETE', `${API}/training/records/${idB}`, prodToken);
  check('删除他组织被路由拦截 403', dB.status === 403, `status=${dB.status}`);

  // 8. 导出：production 被路由 requireRole 拦截 403；admin 导出不含 A 限制但 fixture 均为本轮创建可核对
  const eProd = await req('GET', `${API}/training/records/export`, prodToken);
  check('导出路由拦截 production', eProd.status === 403, `status=${eProd.status}`);
  const eAdmin = await req('GET', `${API}/training/records/export`, adminToken);
  const csv = eAdmin.text || '';
  check('admin 导出含 fixture（全量口径）', eAdmin.status === 200 && csv.includes(`${MARK}-A`) && csv.includes(`${MARK}-B`), `status=${eAdmin.status} 含A=${csv.includes(`${MARK}-A`)} 含B=${csv.includes(`${MARK}-B`)}`);

  // 9. admin 列表全量可见
  const listAdmin = await req('GET', `${API}/training/records?keyword=${MARK}&pageSize=50`, adminToken);
  const aNames = (JSON.parse(listAdmin.text).data?.list || []).map((x) => x.name);
  check('admin 全量可见', aNames.includes(`${MARK}-A`) && aNames.includes(`${MARK}-B`) && aNames.includes(`${MARK}-NOORG`), `可见=${JSON.stringify(aNames)}`);

  // 10. 统计 200
  const st = await req('GET', `${API}/training/stats`, prodToken);
  const stEnh = await req('GET', `${API}/training/stats/enhanced`, prodToken);
  check('统计接口 production 200', st.status === 200 && stEnh.status === 200, `stats=${st.status} enhanced=${stEnh.status}`);

  // 清理 fixture（软删）
  const clean = await pool.query(
    `UPDATE training_records SET is_deleted = true WHERE (name LIKE $1 OR remark LIKE $2) AND is_deleted = false`,
    [`${MARK}-%`, `%${MARK}%`],
  );
  check('fixture 清理', true, `软删 ${clean.rowCount} 行（履历留存于 dev 库，生产零接触）`);

  console.log(`\n===== 汇总：${passCount}/${results.length} PASS =====`);
  const fs = require('fs');
  fs.writeFileSync(__dirname + '/evidence/fixacc03-d-training-e2e.json', JSON.stringify({
    generatedAt: new Date().toISOString(), database: 'safety_dashboard_dev', base: BASE, mark: MARK,
    summary: `${passCount}/${results.length}`, results,
  }, null, 2));
  await pool.end();
  process.exit(passCount === results.length ? 0 : 1);
}

main().catch((e) => { console.error('[FATAL]', e); process.exit(1); });
