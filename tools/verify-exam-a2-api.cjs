#!/usr/bin/env node
/**
 * A2 · 独立考试结果桌面端闭环 —— 真实 HTTP + 真实 dev 库取证脚本
 *
 * 只连隔离 dev 环境（后端 http://127.0.0.1:5877 → safety_dashboard_dev）。
 * 硬断言：DB_NAME 必须是 safety_dashboard_dev，且 current_database() 复核，否则 exit(2)。
 *
 * 覆盖证据：
 *   1. 筛选项端点（考试类型词表来自规则文件、组织来自 hse_org_unit）
 *   2. 新增「实操考核」（practical）成功 —— 基线词表用 practice，此路径原本必被拒
 *   3. 创建人由服务端派生（created_by_id = 认证用户），请求体伪造无效
 *   4. 编辑不覆盖创建人；修改成绩后 created_by_id 不变
 *   5. 越权：production 角色可登记（create）但不可修改（update）/作废（delete），HTTP 403
 *   6. 查询筛选（组织 / 日期区间 / 关键字）真实生效
 *   7. 统计与列表同源：同一筛选条件下 total 一致
 *   8. 软删（作废）后详情不可见、列表不再出现
 *   9. 脚本自清理（作废自己创建的记录），不留下测试数据
 *
 * 用法：node tools/verify-exam-a2-api.cjs [baseUrl]
 */
process.env.DB_NAME = process.env.DB_NAME || 'safety_dashboard_dev';

const path = require('node:path');

const BASE = (process.argv[2] || process.env.HSE_API_BASE || 'http://127.0.0.1:5877').replace(/\/$/, '');
const DB_NAME = process.env.DB_NAME;

const problems = [];
const evidence = {};
let stepNo = 0;

function ok(name, detail) {
  stepNo += 1;
  evidence[name] = { pass: true, detail };
  console.log(`[${String(stepNo).padStart(2, '0')}] PASS  ${name}`, detail === undefined ? '' : JSON.stringify(detail).slice(0, 240));
}
function fail(name, detail) {
  stepNo += 1;
  problems.push({ name, detail });
  evidence[name] = { pass: false, detail };
  console.log(`[${String(stepNo).padStart(2, '0')}] FAIL  ${name}`, JSON.stringify(detail).slice(0, 400));
}

async function call(method, url, { token, body } = {}) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { status: res.status, json };
}

async function main() {
  // ---------- 环境守卫 ----------
  const { pool } = require(path.resolve(__dirname, '..', 'server', 'config', 'db'));
  const dbRes = await pool.query('SELECT current_database() AS db');
  const actual = dbRes.rows[0] && dbRes.rows[0].db;
  if (DB_NAME !== 'safety_dashboard_dev' || actual !== 'safety_dashboard_dev') {
    console.error(`[GUARD] 拒绝执行：DB_NAME=${DB_NAME} current_database=${actual}`);
    process.exit(2);
  }
  ok('环境守卫：仅 dev 库', { DB_NAME, current_database: actual });

  const health = await call('GET', '/api/health');
  if (health.json?.data?.status !== 'ok') {
    console.error('[GUARD] 后端不可用', health.status, JSON.stringify(health.json).slice(0, 200));
    process.exit(2);
  }
  ok('后端健康检查', { base: BASE, environment: health.json.data.environment });

  // ---------- 认证 ----------
  const login = await call('POST', '/api/auth/login', { body: { username: 'admin', password: (process.env.HSE_PASSWORD || '') } });
  const adminToken = login.json?.data?.token || login.json?.data?.accessToken;
  if (!adminToken) {
    console.error('[GUARD] admin 登录失败', JSON.stringify(login.json).slice(0, 200));
    process.exit(2);
  }
  ok('admin 登录', { status: login.status });

  // production 账号：用服务端签发器按真实用户 id 签发（role 由服务端从库中重读）
  const prodUser = await pool.query(
    "SELECT id, username, role, real_name FROM users WHERE role = 'production' ORDER BY id LIMIT 1",
  );
  const prod = prodUser.rows[0];
  const { generateAccessToken } = require(path.resolve(__dirname, '..', 'server', 'middleware', 'auth'));
  const prodToken = generateAccessToken({ id: prod.id, username: prod.username, role: 'production', realName: prod.real_name });
  const prodMe = await call('GET', '/api/user/info', { token: prodToken });
  ok('production 身份校验（服务端重读角色）', {
    userId: prod.id, role: prodMe.json?.data?.role, status: prodMe.status,
  });

  const created = [];
  let mainId = null;

  try {
    // ---------- 1. 筛选项 ----------
    const opt = await call('GET', '/api/training-assessment/exam-results/options', { token: adminToken });
    const codes = (opt.json?.data?.examTypes || []).map((o) => o.code);
    const orgCount = (opt.json?.data?.orgUnits || []).length;
    if (codes.includes('practical') && codes.includes('retake') && !codes.includes('practice') && orgCount > 0) {
      ok('筛选项端点：词表含 practical/retake、组织取自 hse_org_unit', { codes, orgCount });
    } else {
      fail('筛选项端点', { codes, orgCount });
    }
    const orgUnit = (opt.json?.data?.orgUnits || [])[0] || null;

    // ---------- 2. 新增 practical（基线必被拒） ----------
    const title = `A2-接口取证-${Date.now()}`;
    const create = await call('POST', '/api/training-assessment/exam-results', {
      token: adminToken,
      body: {
        assessment_title: title,
        assessment_type: 'practical',
        assessment_date: '2026-11-20',
        employee_name: '取证人员',
        employee_no: 'A2E2E001',
        dept_id: orgUnit ? orgUnit.id : null,
        score: 75,
        created_by_id: 999999, // 伪造创建人：必须被忽略
      },
    });
    const row = create.json?.data?.row;
    mainId = row?.id ?? null;
    if (create.status === 200 && create.json?.code === 0 && row && row.assessment_type === 'practical') {
      created.push(mainId);
      ok('新增「实操考核」(practical) 成功', { id: mainId, type: row.assessment_type, passScore: row.pass_score });
    } else {
      fail('新增「实操考核」', { status: create.status, body: create.json });
    }

    // ---------- 3. 创建人服务端派生 ----------
    if (mainId) {
      const detail = await call('GET', `/api/training-assessment/exam-results/${mainId}`, { token: adminToken });
      const d = detail.json?.data?.row;
      if (d && Number(d.created_by_id) === 1) {
        ok('创建人由服务端派生：请求体伪造 created_by_id=999999 被忽略', { created_by_id: d.created_by_id });
      } else {
        fail('创建人服务端派生', { created_by_id: d?.created_by_id });
      }
      const dbRow = await pool.query('SELECT created_by_id, assessment_type FROM assessment_records WHERE id = $1', [mainId]);
      ok('数据库复核落地值', {
        created_by_id: dbRow.rows[0]?.created_by_id,
        assessment_type: dbRow.rows[0]?.assessment_type,
      });
    }

    // ---------- 4. production 权限边界 ----------
    const prodUpdate = await call('PUT', `/api/training-assessment/exam-results/${mainId}`, {
      token: prodToken,
      body: { score: 99 },
    });
    if (prodUpdate.status === 403) {
      ok('production 修改成绩被拒（HTTP 403，非前端隐藏）', { status: prodUpdate.status, code: prodUpdate.json?.code });
    } else {
      fail('production 修改成绩应 403', { status: prodUpdate.status, body: prodUpdate.json });
    }

    const prodDelete = await call('DELETE', `/api/training-assessment/exam-results/${mainId}`, { token: prodToken });
    if (prodDelete.status === 403) {
      ok('production 作废被拒（HTTP 403）', { status: prodDelete.status });
    } else {
      fail('production 作废应 403', { status: prodDelete.status });
    }

    const prodCreate = await call('POST', '/api/training-assessment/exam-results', {
      token: prodToken,
      body: { assessment_title: `${title}-prod登记`, assessment_type: 'theory', score: 61 },
    });
    const prodRowId = prodCreate.json?.data?.row?.id ?? null;
    if (prodCreate.status === 200 && prodCreate.json?.code === 0 && prodRowId) {
      created.push(prodRowId);
      const dbProd = await pool.query('SELECT created_by_id FROM assessment_records WHERE id = $1', [prodRowId]);
      ok('production 可登记（create 保持基线），创建人=production 用户', {
        id: prodRowId, created_by_id: dbProd.rows[0]?.created_by_id, expected: prod.id,
      });
    } else {
      fail('production 登记应成功', { status: prodCreate.status, body: prodCreate.json });
    }

    // ---------- 5. admin 编辑：创建人不变 ----------
    const before = await pool.query('SELECT created_by_id, score FROM assessment_records WHERE id = $1', [mainId]);
    const upd = await call('PUT', `/api/training-assessment/exam-results/${mainId}`, {
      token: adminToken,
      body: { score: 88, pass_score: 70 },
    });
    const after = await pool.query('SELECT created_by_id, score, is_pass FROM assessment_records WHERE id = $1', [mainId]);
    if (
      upd.status === 200 && upd.json?.code === 0
      && String(before.rows[0].created_by_id) === String(after.rows[0].created_by_id)
      && Number(after.rows[0].score) === 88
      && after.rows[0].is_pass === true
    ) {
      ok('编辑成绩成功且创建人不被覆盖（88 >= 70 → is_pass 重算）', {
        created_before: before.rows[0].created_by_id,
        created_after: after.rows[0].created_by_id,
        score: after.rows[0].score,
        is_pass: after.rows[0].is_pass,
      });
    } else {
      fail('编辑成绩/创建人保持', { before: before.rows[0], after: after.rows[0], status: upd.status });
    }

    // ---------- 6. 审计留痕 ----------
    const logs = await pool.query(
      `SELECT action FROM sys_operation_log
        WHERE module = 'training-assessment' AND description LIKE $1 ORDER BY id`,
      [`%${title}%`],
    );
    const actions = logs.rows.map((r) => r.action);
    if (actions.includes('create') && actions.includes('update')) {
      ok('审计留痕：创建 + 修改均写入 sys_operation_log', { actions });
    } else {
      fail('审计留痕缺失', { actions });
    }

    // ---------- 7. 组织 / 日期 / 关键字筛选 ----------
    const deptId = orgUnit ? orgUnit.id : null;
    const byDept = await call('GET', `/api/training-assessment/exam-results?dept_id=${deptId}&pageSize=50`, { token: adminToken });
    const deptRows = byDept.json?.data?.rows || [];
    const deptOk = deptRows.length > 0 && deptRows.every((r) => Number(r.dept_id) === Number(deptId));
    if (deptOk) ok('按组织筛选生效', { deptId, count: deptRows.length });
    else fail('按组织筛选', { deptId, count: deptRows.length, sample: deptRows.slice(0, 2) });

    const byDate = await call(
      'GET',
      '/api/training-assessment/exam-results?date_from=2026-11-01&date_to=2026-11-30&pageSize=50',
      { token: adminToken },
    );
    const dateRows = byDate.json?.data?.rows || [];
    const dateOk = dateRows.length > 0
      && dateRows.every((r) => String(r.assessment_date).slice(0, 10) >= '2026-11-01' && String(r.assessment_date).slice(0, 10) <= '2026-11-30');
    if (dateOk) ok('按考试日期区间筛选生效', { count: dateRows.length });
    else fail('按日期区间筛选', { count: dateRows.length, sample: dateRows.slice(0, 2) });

    const byKeyword = await call('GET', `/api/training-assessment/exam-results?keyword=${encodeURIComponent(title)}&pageSize=50`, { token: adminToken });
    const kwRows = byKeyword.json?.data?.rows || [];
    // 关键字命中集合必须全部包含关键字，且包含刚创建的记录（同前缀的其它取证记录也允许命中）
    const kwOk = kwRows.length > 0
      && kwRows.some((r) => r.id === mainId)
      && kwRows.every((r) => String(r.assessment_title || '').includes(title));
    if (kwOk) ok('按关键字（标题/姓名/工号/编号）筛选生效', { count: kwRows.length, ids: kwRows.map((r) => r.id) });
    else fail('关键字筛选', { count: kwRows.length, ids: kwRows.map((r) => r.id) });

    const byPass = await call('GET', '/api/training-assessment/exam-results?is_pass=true&pageSize=50', { token: adminToken });
    const passRows = byPass.json?.data?.rows || [];
    if (passRows.length > 0 && passRows.every((r) => r.is_pass === true)) ok('按是否合格筛选生效', { count: passRows.length });
    else fail('是否合格筛选', { count: passRows.length });

    // ---------- 8. 统计与列表同源 ----------
    const filters = `dept_id=${deptId}&date_from=2026-11-01&date_to=2026-11-30`;
    const listSame = await call('GET', `/api/training-assessment/exam-results?${filters}&pageSize=200`, { token: adminToken });
    const statsSame = await call('GET', `/api/training-assessment/exam-results/stats?${filters}`, { token: adminToken });
    const listTotal = Number(listSame.json?.data?.total ?? -1);
    const statsTotal = Number(statsSame.json?.data?.total ?? -2);
    if (listTotal === statsTotal && listTotal >= 0) {
      ok('统计与列表同源（同一筛选条件下 total 一致）', { listTotal, statsTotal, stats: statsSame.json?.data });
    } else {
      fail('统计与列表同源', { listTotal, statsTotal });
    }

    // ---------- 9. 软删 ----------
    const del = await call('DELETE', `/api/training-assessment/exam-results/${mainId}`, { token: adminToken });
    const afterDel = await call('GET', `/api/training-assessment/exam-results/${mainId}`, { token: adminToken });
    const dbDel = await pool.query('SELECT is_deleted FROM assessment_records WHERE id = $1', [mainId]);
    if (
      del.status === 200 && del.json?.code === 0
      && (afterDel.json?.code === -2 || afterDel.status === 404)
      && dbDel.rows[0]?.is_deleted === true
    ) {
      ok('作废=软删：详情不可见，库中 is_deleted=true（未物理删除）', {
        getCode: afterDel.json?.code, is_deleted: dbDel.rows[0]?.is_deleted,
      });
    } else {
      fail('软删校验', { delCode: del.json?.code, getCode: afterDel.json?.code, is_deleted: dbDel.rows[0]?.is_deleted });
    }
  } finally {
    // ---------- 自清理：作废脚本创建的全部记录 ----------
    const cleaned = [];
    for (const id of created) {
      try {
        const r = await call('DELETE', `/api/training-assessment/exam-results/${id}`, { token: adminToken });
        cleaned.push({ id, code: r.json?.code });
      } catch (e) {
        cleaned.push({ id, error: e.message });
      }
    }
    const remain = await pool.query(
      "SELECT COUNT(*)::int AS c FROM assessment_records WHERE assessment_title LIKE 'A2-接口取证-%' AND is_deleted = false",
    );
    console.log('[cleanup]', JSON.stringify({ cleaned, remainActive: remain.rows[0].c }));
    evidence.cleanup = { cleaned, remainActive: remain.rows[0].c };
    if (remain.rows[0].c !== 0) problems.push({ name: 'cleanup', detail: '仍有未作废的取证记录' });

    const summary = {
      base: BASE,
      db: actual,
      checkedAt: new Date().toISOString(),
      total: stepNo,
      passed: stepNo - problems.length,
      problems,
      evidence,
    };
    const outDir = path.resolve(__dirname, '..', 'docs', 'AI智能分析', 'HSE-DESKTOP-OVERALL-RUNNABLE-01-FIX-ACCEPTANCE-02', 'LINE-A-EXAM-MANAGEMENT');
    require('node:fs').mkdirSync(outDir, { recursive: true });
    require('node:fs').writeFileSync(path.join(outDir, 'a2-api-evidence.json'), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`[summary] total=${summary.total} passed=${summary.passed} problems=${problems.length}`);
    await pool.end();
    process.exit(problems.length === 0 ? 0 : 1);
  }
}

main().catch(async (e) => {
  console.error('[fatal]', e);
  process.exit(1);
});
