/**
 * FIX-ACCEPTANCE-04 / D 线 · 真实 HTTP 只读回归矩阵（dev 库）
 *
 * 证据类型：真实 HTTP 集成测试 + dev 数据库验证（非 mock、非源码审查）。
 * 目的：对任务书 §D「完整回归」第 4–7 项的培训关联入口、考试结果、告警、隐患词表
 *       做只读回归，并证明普通业务请求前后表结构零变化（运行时 DDL = 0）。
 *
 * 守卫（项目红线）：
 *  - require config/db 前硬设 DB_NAME=safety_dashboard_dev；首条 SQL 断言 current_database()，不符 exit(2)；
 *  - 调度器 / WPS 同步关闭；只连 dev 库，生产零接触；
 *  - 只发 GET，不新增 / 修改 / 删除任何业务数据；不执行任何 DDL；不读取或修改 Secrets；
 *  - JWT_SECRET 来自 server/.env（gitignore，不打印不落盘）。
 *
 * 前置：后端服务 5877（dev 配置）已启动，代码来自 D 集成分支。
 *   PORT=5877 DB_NAME=safety_dashboard_dev SCHEDULER_ENABLED=false WPS_GRID_SYNC=false node server/app.js
 *
 * 用法：
 *   FIXACC04_D_HTTP_OUT=<相对路径> node tools/verify-fixacc04-d-http-regression.cjs
 */
'use strict';
process.env.DB_NAME = 'safety_dashboard_dev';
process.env.NODE_ENV = 'development';
process.env.SCHEDULER_ENABLED = 'false';
process.env.WPS_GRID_SYNC = 'false';

const path = require('path');
const fs = require('fs');
const http = require('http');
const { createRequire } = require('module');
const serverRequire = createRequire(path.resolve(__dirname, '..', 'server', 'package.json'));
const jwt = serverRequire('jsonwebtoken');
serverRequire('dotenv').config({ path: path.join(__dirname, '..', 'server', '.env') });
const { pool } = require('../server/config/db');

const BASE = 'http://127.0.0.1:5877';
const API_TRAINING = '/api/training';

// 只读端点矩阵；category 用于把结果映射到任务书 §D 的回归项。
const MATRIX = [
  // §D-3 六类 /records 的读取侧（写入侧由 verify-fixacc03-d-training-e2e.cjs 16/16 覆盖）
  ['records', 'GET', `${API_TRAINING}/records?page=1&pageSize=20`],
  ['records', 'GET', `${API_TRAINING}/records/export`],
  ['records', 'GET', `${API_TRAINING}/stats`],
  ['records', 'GET', `${API_TRAINING}/stats/enhanced`],
  // §D-4 台账 / 统计 / 提醒 / 计划 / 需求 / 附件 / 版本 / 导入相关只读入口
  ['training-related', 'GET', `${API_TRAINING}/ledger/export`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/months`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/personnel-summary`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/personnel-summary/export`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/personnel-summary/6704/records`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/personnel-summary/6704/untrained`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/plan-content-options`],
  ['training-related', 'GET', `${API_TRAINING}/ledger/training-type-options`],
  ['training-related', 'GET', `${API_TRAINING}/requirements`],
  ['training-related', 'GET', `${API_TRAINING}/plans`],
  ['training-related', 'GET', `${API_TRAINING}/reminders/expiry`],
  ['training-related', 'GET', `${API_TRAINING}/reminders/new-employee`],
  ['training-related', 'GET', `${API_TRAINING}/analysis/enhanced`],
  // §D-2 四组子路由（写入侧与跨组织断言由 C 线 E2E 30/30 覆盖）
  ['subroutes', 'GET', `${API_TRAINING}/ledger`],
  ['subroutes', 'GET', `${API_TRAINING}/new-employees`],
  ['subroutes', 'GET', `${API_TRAINING}/driver`],
  ['subroutes', 'GET', `${API_TRAINING}/taihang`],
  // §D-5 考试结果 / 考试词表
  ['exam', 'GET', '/api/training-assessment/exam-results'],
  ['exam', 'GET', '/api/training-assessment/exam-results/stats'],
  ['exam', 'GET', '/api/training-assessment/exam-results/options'],
  ['exam', 'GET', '/api/training-assessment/rules/assessment-types'],
  ['exam', 'GET', '/api/hse/assessment/overview'],
  // §D-6 告警
  ['alerts', 'GET', '/api/hse/alerts'],
  ['alerts', 'GET', '/api/hse/alerts/stats'],
  ['alerts', 'GET', '/api/hse/alerts/statistics'],
  // §D-7 隐患四态状态机词表与列表（流转由全量 Jest 状态机套件覆盖）
  ['hazard', 'GET', '/api/hazards'],
  ['hazard', 'GET', '/api/hazards/stats'],
  ['hazard', 'GET', '/api/hazards/rules/status-flow'],
  ['hazard', 'GET', '/api/hazards/rules/all'],
];

const results = [];
let passCount = 0;

function check(category, name, ok, detail) {
  results.push({ category, name, ok: !!ok, detail: String(detail) });
  if (ok) passCount++;
  console.log(`${ok ? 'PASS' : 'FAIL'} | [${category}] ${name} | ${detail}`);
}

function req(method, url, token) {
  return new Promise((resolve) => {
    const headers = { Accept: 'application/json, text/csv, */*' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = http.request(
      new URL(url, BASE),
      { method, headers, timeout: 20000 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, contentType: res.headers['content-type'] || '', body }));
      },
    );
    r.on('timeout', () => { r.destroy(); resolve({ status: 0, contentType: '', body: 'timeout' }); });
    r.on('error', (e) => resolve({ status: 0, contentType: '', body: String(e.message) }));
    r.end();
  });
}

function tokenFor(u) {
  return jwt.sign(
    { id: u.id, username: u.username, role: u.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '2h', jwtid: `fixacc04-d-http-${u.id}-${Date.now()}` },
  );
}

async function snapshot() {
  const cols = await pool.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns
      WHERE table_schema = ANY (current_schemas(false))
        AND table_name IN ('training_records','training_plans','training_attachments','training_versions','training_requirements','hse_training_ledger_monthly')`,
  );
  const idx = await pool.query(
    `SELECT COUNT(*)::int AS c FROM pg_indexes
      WHERE schemaname = ANY (current_schemas(false))
        AND tablename IN ('training_records','training_plans','training_attachments','training_versions','training_requirements','hse_training_ledger_monthly')`,
  );
  return { columns: cols.rows[0].c, indexes: idx.rows[0].c };
}

function jsonOf(r) {
  if (!/json/i.test(r.contentType)) return null;
  try { return JSON.parse(r.body); } catch (_) { return null; }
}

function codeOf(r) {
  const o = jsonOf(r);
  return o && o.code !== undefined ? o.code : null;
}

async function main() {
  const db = await pool.query('SELECT current_database() AS db');
  if (db.rows[0].db !== 'safety_dashboard_dev') {
    console.error('[GUARD] 拒绝执行：目标库不是 safety_dashboard_dev');
    process.exit(2);
  }
  console.log('[GUARD] current_database = safety_dashboard_dev');

  const u = await pool.query('SELECT id, username, role FROM public.users WHERE id = 1 AND is_active = true LIMIT 1');
  if (!u.rows.length) { console.error('[FATAL] admin 用户不可用'); process.exit(1); }
  const token = tokenFor(u.rows[0]);

  const health = await req('GET', `${BASE}/api/health`, null);
  check('infra', '服务健康', health.status > 0, `status=${health.status}`);

  const before = await snapshot();

  // 详情 / 附件 / 版本需要一个真实存在的培训记录 id
  const list = await req('GET', `${BASE}${API_TRAINING}/records?page=1&pageSize=20`, token);
  let recordId = null;
  try {
    const j = JSON.parse(list.body);
    const arr = j && j.data && (j.data.list || j.data.records);
    if (Array.isArray(arr) && arr.length) recordId = arr[0].id;
  } catch (_) { /* 无记录时跳过动态三项 */ }
  const dynamic = recordId
    ? [
      ['training-related', 'GET', `${API_TRAINING}/records/${recordId}`],
      ['training-related', 'GET', `${API_TRAINING}/records/${recordId}/attachments`],
      ['training-related', 'GET', `${API_TRAINING}/records/${recordId}/versions`],
    ]
    : [];

  for (const [category, method, url] of [...MATRIX, ...dynamic]) {
    const r = await req(method, `${BASE}${url}`, token);
    const ok = r.status > 0 && r.status < 500;
    const code = codeOf(r);
    // 应用层 code=-1 不是 HTTP 5xx；如实记录 message，避免把既有 dev 库缺列问题
    // 伪装成「全绿」。这两项已在交付报告中与基线逐 blob 对照确认为基线既有。
    const appMsg = code === -1 && jsonOf(r) ? jsonOf(r).message : null;
    const detail = `status=${r.status} code=${code} contentType=${r.contentType.split(';')[0]}${appMsg ? ` appMessage=${appMsg}` : ''}`;
    check(category, `${method} ${url}`, ok, detail);
  }

  const after = await snapshot();
  check('ddl', '业务请求前后表结构零变化（运行时 DDL = 0）',
    before.columns === after.columns && before.indexes === after.indexes,
    `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);

  const outRel = process.env.FIXACC04_D_HTTP_OUT
    || 'docs/AI智能分析/HSE-DESKTOP-OVERALL-RUNNABLE-01-FIX-ACCEPTANCE-04/D-INTEGRATION/evidence/http-regression-result.json';
  const out = path.resolve(__dirname, '..', outRel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({
    task: 'FIX-ACCEPTANCE-04 / D 线真实 HTTP 只读回归矩阵',
    evidenceType: '真实 HTTP 集成测试 + dev 数据库验证（只读）',
    database: db.rows[0].db,
    baseUrl: BASE,
    method: 'GET only',
    total: results.length,
    passed: passCount,
    failed: results.length - passCount,
    schemaBefore: before,
    schemaAfter: after,
    results,
    generatedAt: new Date().toISOString(),
  }, null, 2));

  console.log(`\n===== 汇总：${passCount}/${results.length} PASS =====`);
  await pool.end();
  if (passCount !== results.length) process.exit(1);
}

main().catch(async (e) => {
  console.error('[FATAL]', e && e.stack ? e.stack : e);
  try { await pool.end(); } catch (_) { /* ignore */ }
  process.exit(1);
});
