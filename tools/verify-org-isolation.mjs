#!/usr/bin/env node
/**
 * B 线 · 组织数据隔离真实验证（dev 库 + 真实 HTTP）
 *
 * 与纯单测互补：这里用两个真实 production 账号（分别绑定组织 A / B），
 * 通过真实后端接口验证「跨组织读不到、参数篡改无效、无归属不可见」。
 *
 * 安全边界：
 *   - 只允许 DB_NAME === 'safety_dashboard_dev'，首条 SQL 断言 current_database()；
 *   - 夹具全部带 ORGISO-<ts> 前缀，结束在 finally 中清理（只删自己创建的行）；
 *   - 不触碰生产库、不做任何 DDL。
 *
 * 用法：
 *   DB_NAME=safety_dashboard_dev HSE_DB_ENV_FILE=<server/.env> \
 *     node tools/verify-org-isolation.mjs [http://127.0.0.1:5891] [output.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverRequire = createRequire(path.resolve(process.cwd(), 'server', 'package.json'));

const BASE = (process.argv[2] || process.env.HSE_BASE || 'http://127.0.0.1:5891').replace(/\/$/, '');
const OUT = process.argv[3] || 'org-isolation-evidence.json';

const envFile = process.env.HSE_DB_ENV_FILE;
if (envFile && fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !m[2].startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
if (process.env.DB_NAME !== 'safety_dashboard_dev') {
  console.error(`DB_GUARD_FAIL: DB_NAME=${process.env.DB_NAME || '(unset)'}; expected safety_dashboard_dev`);
  process.exit(2);
}

const { Client } = serverRequire('pg');
const bcrypt = serverRequire('bcryptjs');

const TS = Date.now();
const PREFIX = `ORGISO-${TS}`;
const PASSWORD = 'TEST_ONLY_Hse@2026Test';
const report = { base: BASE, checkedAt: new Date().toISOString(), fixtures: {}, checks: [], problems: [] };
const check = (name, pass, detail) => {
  report.checks.push({ name, pass, detail });
  if (!pass) report.problems.push(`${name}: ${detail}`);
};

const client = new Client({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function http(pathname, token, extraHeaders = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    signal: AbortSignal.timeout(20000),
  });
  let json = null;
  const text = await res.text();
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, json };
}

async function login(username) {
  const r = await http('/api/auth/login', null, { 'Content-Type': 'application/json' });
  // 用 POST 重新请求（上面只为拿统一解析）
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: PASSWORD }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, token: body?.data?.token || null, body };
}

async function main() {
  await client.connect();
  const cur = await client.query('SELECT current_database() AS db');
  if (cur.rows[0].db !== 'safety_dashboard_dev') {
    console.error('ASSERT_FAIL', cur.rows[0].db);
    process.exit(2);
  }
  report.currentDatabase = cur.rows[0].db;

  // ---------- 夹具 ----------
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const mkOrg = async (suffix) => {
    const r = await client.query(
      `INSERT INTO hse_org_unit (org_name, org_type, org_code, org_path, level, status)
       VALUES ($1, 'town_center', $2, $3, 3, 'active') RETURNING id`,
      [`${PREFIX}组织${suffix}`, `${PREFIX}-${suffix}`, `/${PREFIX}/${suffix}`],
    );
    return Number(r.rows[0].id);
  };
  const mkEmployee = async (suffix) => {
    const r = await client.query(
      'INSERT INTO employee (employee_code, name) VALUES ($1, $2) RETURNING id',
      [`${PREFIX}-${suffix}`, `${PREFIX}员工${suffix}`],
    );
    const employeeId = Number(r.rows[0].id);
    return employeeId;
  };
  const mkAssignment = async (employeeId, orgUnitId) => {
    await client.query(
      `INSERT INTO employee_assignment (employee_id, org_unit_id, is_current, status, is_primary, start_date)
       VALUES ($1, $2, TRUE, 'active', TRUE, CURRENT_DATE)`,
      [employeeId, orgUnitId],
    );
  };
  const mkUser = async (suffix, employeeId, role = 'production') => {
    const username = `orgiso_${suffix}_${TS}`;
    const r = await client.query(
      `INSERT INTO users (username, password_hash, role, is_active, real_name, employee_id)
       VALUES ($1, $2, $3, TRUE, $4, $5) RETURNING id`,
      [username, hash, role, `${PREFIX}账号${suffix}`, employeeId],
    );
    return { id: Number(r.rows[0].id), username };
  };

  const orgA = await mkOrg('A');
  const orgB = await mkOrg('B');
  const empA = await mkEmployee('A');
  const empB = await mkEmployee('B');
  await mkAssignment(empA, orgA);
  await mkAssignment(empB, orgB);
  const userA = await mkUser('A', empA);
  const userB = await mkUser('B', empB);
  const userNoOrg = await mkUser('NOORG', null);

  const hazardA = (
    await client.query(
      `INSERT INTO hazards (description, status, hazard_date, responsible_dept_id, deadline_days, is_deleted)
       VALUES ($1, 'discovered', CURRENT_DATE, $2, 30, FALSE) RETURNING id`,
      [`${PREFIX}-隐患A`, orgA],
    )
  ).rows[0].id;
  const hazardB = (
    await client.query(
      `INSERT INTO hazards (description, status, hazard_date, responsible_dept_id, deadline_days, is_deleted)
       VALUES ($1, 'discovered', CURRENT_DATE, $2, 30, FALSE) RETURNING id`,
      [`${PREFIX}-隐患B`, orgB],
    )
  ).rows[0].id;
  const hazardNoOrg = (
    await client.query(
      `INSERT INTO hazards (description, status, hazard_date, responsible_dept_id, deadline_days, is_deleted)
       VALUES ($1, 'discovered', CURRENT_DATE, NULL, 30, FALSE) RETURNING id`,
      [`${PREFIX}-隐患无归属`],
    )
  ).rows[0].id;

  const examA = (
    await client.query(
      `INSERT INTO assessment_records (assessment_no, assessment_title, assessment_type, assessment_date,
         employee_id, employee_name, dept_id, score, pass_score, is_pass, status, is_deleted)
       VALUES ($1,$2,'theory',CURRENT_DATE,$3,$4,$5,88,60,TRUE,'completed',FALSE) RETURNING id`,
      [`${PREFIX}-EXAM-A`, `${PREFIX}考试A`, empA, `${PREFIX}员工A`, orgA],
    )
  ).rows[0].id;
  const examB = (
    await client.query(
      `INSERT INTO assessment_records (assessment_no, assessment_title, assessment_type, assessment_date,
         employee_id, employee_name, dept_id, score, pass_score, is_pass, status, is_deleted)
       VALUES ($1,$2,'theory',CURRENT_DATE,$3,$4,$5,55,60,FALSE,'completed',FALSE) RETURNING id`,
      [`${PREFIX}-EXAM-B`, `${PREFIX}考试B`, empB, `${PREFIX}员工B`, orgB],
    )
  ).rows[0].id;

  const trainA = (
    await client.query(
      `INSERT INTO training_records (name, training_type, training_date, result, employee_id, dept_id, is_deleted)
       VALUES ($1,'安全培训',CURRENT_DATE,'合格',$2,$3,FALSE) RETURNING id`,
      [`${PREFIX}培训A`, empA, orgA],
    )
  ).rows[0].id;
  const trainB = (
    await client.query(
      `INSERT INTO training_records (name, training_type, training_date, result, employee_id, dept_id, is_deleted)
       VALUES ($1,'安全培训',CURRENT_DATE,'合格',$2,$3,FALSE) RETURNING id`,
      [`${PREFIX}培训B`, empB, orgB],
    )
  ).rows[0].id;

  report.fixtures = { orgA, orgB, empA, empB, hazardA, hazardB, hazardNoOrg, examA, examB, trainA, trainB, prefix: PREFIX };

  // ---------- 认证 ----------
  const authA = await login(userA.username);
  const authB = await login(userB.username);
  const authNoOrg = await login(userNoOrg.username);
  check('production 账号 A 登录成功', Boolean(authA.token), `status=${authA.status}`);
  check('production 账号 B 登录成功', Boolean(authB.token), `status=${authB.status}`);
  check('未绑定组织的 production 账号登录成功', Boolean(authNoOrg.token), `status=${authNoOrg.status}`);
  if (!authA.token || !authB.token) throw new Error('登录失败，无法继续验证');

  // ---------- 隐患：列表隔离 ----------
  const hzA = await http(`/api/hazards?limit=100&keyword=${encodeURIComponent(PREFIX)}`, authA.token);
  const hzB = await http(`/api/hazards?limit=100&keyword=${encodeURIComponent(PREFIX)}`, authB.token);
  const listA = (hzA.json?.data?.list || []).map((r) => r.description || '');
  const listB = (hzB.json?.data?.list || []).map((r) => r.description || '');
  check('隐患列表：A 能看到本单位隐患', listA.some((d) => d.endsWith('隐患A')), `A=${JSON.stringify(listA)}`);
  check('隐患列表：A 看不到 B 单位隐患', !listA.some((d) => d.endsWith('隐患B')), `A=${JSON.stringify(listA)}`);
  check('隐患列表：B 看不到 A 单位隐患', !listB.some((d) => d.endsWith('隐患A')), `B=${JSON.stringify(listB)}`);
  check('隐患列表：无组织归属记录不对受限角色开放', !listA.some((d) => d.includes('隐患无归属')) && !listB.some((d) => d.includes('隐患无归属')), 'both hidden');

  // ---------- 隐患：参数篡改 ----------
  const tamper = await http(
    `/api/hazards?limit=100&keyword=${encodeURIComponent(PREFIX)}&department_id=${orgB}&responsible_dept_id=${orgB}&org_unit_id=${orgB}`,
    authA.token,
  );
  const tamperList = (tamper.json?.data?.list || []).map((r) => r.description || '');
  check('参数篡改：伪造 department_id/org_unit_id 仍读不到 B 单位隐患', !tamperList.some((d) => d.endsWith('隐患B')), JSON.stringify(tamperList));

  // ---------- 隐患：详情越权 ----------
  const detailCross = await http(`/api/hazards/${hazardB}`, authA.token);
  check('隐患详情：A 读 B 单位隐患被拒绝', [403, 404].includes(detailCross.status), `status=${detailCross.status}`);
  const detailOwn = await http(`/api/hazards/${hazardA}`, authA.token);
  check('隐患详情：A 读本单位隐患成功', detailOwn.status === 200, `status=${detailOwn.status}`);

  // ---------- 告警中心：原先完全无范围 ----------
  const alA = await http('/api/hse/alerts?pageSize=100', authA.token);
  const alB = await http('/api/hse/alerts?pageSize=100', authB.token);
  const alListA = (alA.json?.data?.list || []).map((r) => r.description || '');
  const alListB = (alB.json?.data?.list || []).map((r) => r.description || '');
  check('告警中心：A 的列表不含 B 单位隐患', !alListA.some((d) => d.endsWith('隐患B')), `status=${alA.status} sample=${JSON.stringify(alListA.slice(0, 3))}`);
  check('告警中心：B 的列表不含 A 单位隐患', !alListB.some((d) => d.endsWith('隐患A')), `status=${alB.status}`);
  const alDetailCross = await http(`/api/hse/alerts/${hazardB}`, authA.token);
  check('告警中心：A 读 B 单位告警详情被拒（404）', alDetailCross.status === 404, `status=${alDetailCross.status}`);
  const alNoOrg = await http('/api/hse/alerts', authNoOrg.token);
  check('告警中心：未绑定组织账号 403 fail-closed', alNoOrg.status === 403, `status=${alNoOrg.status}`);

  // ---------- 考试结果 ----------
  const exA = await http(`/api/training-assessment/exam-results?pageSize=100&keyword=${encodeURIComponent(PREFIX)}`, authA.token);
  const exB = await http(`/api/training-assessment/exam-results?pageSize=100&keyword=${encodeURIComponent(PREFIX)}`, authB.token);
  const exRowsA = (exA.json?.data?.rows || []).map((r) => r.assessment_title || '');
  const exRowsB = (exB.json?.data?.rows || []).map((r) => r.assessment_title || '');
  check('考试结果：A 只看到本单位成绩', exRowsA.some((t) => t.endsWith('考试A')) && !exRowsA.some((t) => t.endsWith('考试B')), `A=${JSON.stringify(exRowsA)}`);
  check('考试结果：B 只看到本单位成绩', exRowsB.some((t) => t.endsWith('考试B')) && !exRowsB.some((t) => t.endsWith('考试A')), `B=${JSON.stringify(exRowsB)}`);
  const exDetailCross = await http(`/api/training-assessment/exam-results/${examB}`, authA.token);
  check('考试结果：A 读 B 单位成绩详情被拒', exDetailCross.status === 200 && exDetailCross.json?.code !== 0, `status=${exDetailCross.status} code=${exDetailCross.json?.code}`);
  const exNoOrg = await http('/api/training-assessment/exam-results?pageSize=5', authNoOrg.token);
  check('考试结果：未绑定组织账号 403 fail-closed', exNoOrg.status === 403, `status=${exNoOrg.status}`);

  // ---------- 培训记录 ----------
  const trA = await http('/api/training/records?pageSize=200', authA.token);
  const trB = await http('/api/training/records?pageSize=200', authB.token);
  const trListA = (trA.json?.data?.list || []).map((r) => r.name || '');
  const trListB = (trB.json?.data?.list || []).map((r) => r.name || '');
  check('培训记录：A 列表不含 B 单位记录', !trListA.some((n) => n.endsWith('培训B')), `status=${trA.status}`);
  check('培训记录：B 列表不含 A 单位记录', !trListB.some((n) => n.endsWith('培训A')), `status=${trB.status}`);
  const trNoOrg = await http('/api/training/records?pageSize=5', authNoOrg.token);
  check('培训记录：未绑定组织账号 fail-closed（非 200 全量）', trNoOrg.status === 403 || trNoOrg.json?.code !== 0, `status=${trNoOrg.status} code=${trNoOrg.json?.code}`);

  // ---------- 管理角色保持项目公司范围 ----------
  const adminLogin = await (async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: (process.env.HSE_PASSWORD || '') }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json().catch(() => ({}));
    return body?.data?.token || null;
  })();
  if (adminLogin) {
    const alAdmin = await http('/api/hse/alerts?pageSize=100', adminLogin);
    const adminList = (alAdmin.json?.data?.list || []).map((r) => r.description || '');
    check('管理角色（admin）仍可看到范围内全部告警（行为不变）', alAdmin.status === 200 && adminList.length > 0, `count=${adminList.length}`);
  } else {
    check('admin 登录（用于对照）', false, 'admin 登录失败（HSE_PASSWORD 未设置或口令错误），未做对照');
  }
}

async function cleanup() {
  try {
    await client.query('DELETE FROM hazard_versions WHERE hazard_id IN (SELECT id FROM hazards WHERE description LIKE $1)', [`${PREFIX}%`]);
    await client.query('DELETE FROM hazards WHERE description LIKE $1', [`${PREFIX}%`]);
    await client.query('DELETE FROM assessment_records WHERE assessment_no LIKE $1', [`${PREFIX}%`]);
    await client.query('DELETE FROM training_records WHERE name LIKE $1', [`${PREFIX}%`]);
    await client.query('DELETE FROM users WHERE username LIKE $1', [`orgiso_%_${TS}`]);
    await client.query('DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE $1)', [`${PREFIX}%`]);
    await client.query('DELETE FROM employee WHERE employee_code LIKE $1', [`${PREFIX}%`]);
    await client.query('DELETE FROM hse_org_unit WHERE org_code LIKE $1', [`${PREFIX}%`]);
    report.cleanup = 'done';
  } catch (e) {
    report.cleanup = `failed: ${e.message}`;
  }
}

main()
  .catch((e) => {
    report.problems.push(`FATAL: ${e.message}`);
    console.error('FATAL', e.message);
  })
  .finally(async () => {
    await cleanup();
    try {
      await client.end();
    } catch {}
    fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
    fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
    const failed = report.checks.filter((c) => !c.pass);
    console.log(JSON.stringify({ total: report.checks.length, passed: report.checks.length - failed.length, failed: failed.map((f) => f.name) }, null, 2));
    process.exit(failed.length > 0 ? 1 : 0);
  });
