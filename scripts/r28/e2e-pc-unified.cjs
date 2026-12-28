/*
 * HSE-R28 WP-C/WP-F: PC unified /api/hse/v1 hazard closed-loop E2E on isolated PostgreSQL.
 * Refuses non test_hse_r27_* databases. Never touches safety_dashboard.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { Client } = require('pg');

const BASE = process.env.R28_BASE_URL || 'http://127.0.0.1:5677';
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R28_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r28-pc-unified');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) {
  console.error('REFUSE: E2E only allowed on test_hse_r27_* database');
  process.exit(2);
}
const runId = new Date().toISOString().replace(/[-:.TZ]/g, '') + '_' + crypto.randomBytes(3).toString('hex');
const steps = [];
function record(step, data) {
  const item = { step, ok: true, at: new Date().toISOString(), ...data };
  steps.push(item);
  console.log(JSON.stringify(item));
}
function dataOf(r) { return r.body && r.body.data !== undefined ? r.body.data : r.body; }
async function http(method, urlPath, { token, json } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const resp = await fetch(BASE + urlPath, { method, headers, body });
  const text = await resp.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (_e) { parsed = null; }
  return { status: resp.status, body: parsed, text, summary: { code: parsed && parsed.code, message: parsed && parsed.message, errorCode: parsed && parsed.errorCode } };
}
async function loginPC(username) {
  const r = await http('POST', '/api/auth/login', { json: { username, password: PASSWORD } });
  assert.strictEqual(r.status, 200, `PC login ${username} status=${r.status} ${JSON.stringify(r.summary)}`);
  const d = dataOf(r);
  const token = d && (d.token || d.accessToken);
  assert.ok(token, 'PC login token missing');
  return { token, user: d.user };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const db = new Client({
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'hse_app', password: process.env.DB_PASSWORD || undefined, database: DB_NAME,
  });
  await db.connect();
  const summary = { runId, base: BASE, database: DB_NAME, startedAt: new Date().toISOString(), steps, assertions: {}, ok: false };
  try {
    const health = await http('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    record('health', { status: health.status });

    const managerA = await loginPC('r27_reviewer_a');
    const managerB = await loginPC('r27_manager_b');
    const worker = await loginPC('r27_worker_a');
    assert.strictEqual(managerA.user.role, 'hse_manager');
    record('login', { managerARole: managerA.user.role, managerBRole: managerB.user.role, workerRole: worker.user.role });

    const anon = await http('GET', '/api/hse/v1/hazard/list');
    assert.strictEqual(anon.status, 401);
    const workerList = await http('GET', '/api/hse/v1/hazard/list', { token: worker.token });
    assert.ok([401, 403].includes(workerList.status), `worker PC list should be denied, got ${workerList.status}`);
    const managerBList = await http('GET', '/api/hse/v1/hazard/list', { token: managerB.token });
    assert.ok([401, 403].includes(managerBList.status), `township_manager PC list should be denied, got ${managerBList.status}`);
    record('permission-boundary', { anon: anon.status, worker: workerList.status, managerB: managerBList.status });

    const clientRequestId = `r28-pc-${runId}`;
    const reportBody = {
      description: `R28 PC统一链路隐患-${runId}`,
      hazardType: '设施设备',
      riskLevel: '二级',
      location: 'R27_TOWN_A 村道护栏',
      hazardDate: '2026-12-27',
      deadlineDays: 3,
      comment: 'PC 上报走 /api/hse/v1/hazard/report',
      clientRequestId,
    };
    const report = await http('POST', '/api/hse/v1/hazard/report', { token: managerA.token, json: reportBody });
    assert.strictEqual(report.status, 200, `report status=${report.status} ${JSON.stringify(report.summary)}`);
    const reportData = dataOf(report);
    const hazardId = Number(reportData.id || (reportData.record && reportData.record.id));
    assert.ok(hazardId > 0, 'hazardId missing');
    assert.strictEqual(reportData.smStatus, 'submitted');
    record('pc-report', { status: report.status, hazardId, smStatus: reportData.smStatus, masterTable: reportData.masterTable });

    const replay = await http('POST', '/api/hse/v1/hazard/report', { token: managerA.token, json: reportBody });
    assert.strictEqual(replay.status, 200, `idempotent replay status=${replay.status}`);
    const replayData = dataOf(replay);
    assert.strictEqual(Number(replayData.id), hazardId);
    assert.strictEqual(replayData.idempotent, true);
    record('report-idempotent', { hazardId, idempotent: replayData.idempotent });

    const list = await http('GET', `/api/hse/v1/hazard/list?page=1&pageSize=20&status=discovered`, { token: managerA.token });
    assert.strictEqual(list.status, 200, `list status=${list.status}`);
    const listData = dataOf(list);
    assert.ok(Array.isArray(listData.rows), 'list rows missing');
    assert.ok(listData.rows.some((r) => Number(r.id) === hazardId), 'new hazard not visible in list');
    record('pc-list', { status: list.status, total: listData.total, containsNew: true });

    const detail = await http('GET', `/api/hse/v1/hazard/${hazardId}`, { token: managerA.token });
    assert.strictEqual(detail.status, 200, `detail status=${detail.status}`);
    assert.strictEqual(Number(dataOf(detail).id), hazardId);
    record('pc-detail', { status: detail.status, hazardId });

    const stats = await http('GET', '/api/hse/v1/hazard/stats', { token: managerA.token });
    assert.strictEqual(stats.status, 200, `stats status=${stats.status} ${JSON.stringify(stats.summary)}`);
    record('pc-stats', { status: stats.status, total: dataOf(stats).total });

    const assign = await http('POST', `/api/hse/v1/hazard/${hazardId}/assign`, {
      token: managerA.token, json: { assigneeEmployeeId: 6694, deadlineDays: 3, comment: 'PC 指派给网格员 A' },
    });
    assert.strictEqual(assign.status, 200, `assign status=${assign.status} ${JSON.stringify(assign.summary)}`);
    assert.strictEqual(dataOf(assign).smStatus, 'rectifying');
    record('pc-assign', { status: assign.status, smStatus: dataOf(assign).smStatus });

    const rectifyByWorker = await http('POST', `/api/hse/v1/hazard/${hazardId}/rectify`, {
      token: worker.token, json: { rectification: '网格员不应通过 PC 管理端写入' },
    });
    assert.ok([401, 403].includes(rectifyByWorker.status), `worker PC rectify should be denied, got ${rectifyByWorker.status}`);
    record('worker-pc-rectify-denied', { status: rectifyByWorker.status });

    const rectify = await http('POST', `/api/hse/v1/hazard/${hazardId}/rectify`, {
      token: managerA.token, json: { rectification: '已更换护栏并复核现场照片', comment: 'PC 管理代整改' },
    });
    assert.strictEqual(rectify.status, 200, `rectify status=${rectify.status} ${JSON.stringify(rectify.summary)}`);
    assert.strictEqual(dataOf(rectify).smStatus, 'rechecking');
    record('pc-rectify', { status: rectify.status, smStatus: dataOf(rectify).smStatus });

    const review = await http('POST', `/api/hse/v1/hazard/${hazardId}/review`, {
      token: managerA.token, json: { decision: 'approved', comment: 'PC 复核通过关闭' },
    });
    assert.strictEqual(review.status, 200, `review status=${review.status} ${JSON.stringify(review.summary)}`);
    assert.strictEqual(dataOf(review).smStatus, 'closed');
    record('pc-review-close', { status: review.status, smStatus: dataOf(review).smStatus });

    const wf = await db.query('SELECT master_table, sm_status, version, assignee_employee_id, reporter_user_id FROM r04_biz_hazard_workflow WHERE hazard_id = $1 ORDER BY master_table', [hazardId]);
    assert.ok(wf.rows.length >= 1, 'workflow row missing');
    const wfHazards = wf.rows.find((r) => r.master_table === 'hazards');
    assert.ok(wfHazards, 'workflow master_table=hazards missing');
    assert.strictEqual(wfHazards.sm_status, 'closed');
    assert.strictEqual(Number(wfHazards.assignee_employee_id), 6694);
    const audit = await db.query('SELECT from_status, to_status, source FROM r04_hazard_transition_audit WHERE hazard_id = $1 ORDER BY seq, id', [hazardId]);
    const transitions = audit.rows.map((r) => `${r.from_status}->${r.to_status}`);
    for (const expected of ['draft->submitted', 'submitted->rectifying', 'rectifying->rectified', 'rectified->rechecking', 'rechecking->closed']) {
      assert.ok(transitions.includes(expected), `missing transition ${expected}; got ${transitions.join(',')}`);
    }
    const master = await db.query('SELECT status, responsible_id FROM hazards WHERE id = $1', [hazardId]);
    assert.strictEqual(master.rows[0].status, 'closed');
    record('pg-persistence', { workflowStatus: wfHazards.sm_status, version: wfHazards.version, auditCount: audit.rows.length, transitions, masterStatus: master.rows[0].status });

    const finalList = await http('GET', `/api/hse/v1/hazard/list?page=1&pageSize=20&status=closed`, { token: managerA.token });
    assert.strictEqual(finalList.status, 200);
    assert.ok(dataOf(finalList).rows.some((r) => Number(r.id) === hazardId), 'closed hazard not in list');
    record('pc-list-closed', { containsNew: true });

    summary.assertions = { hazardId, transitions, workflowStatus: wfHazards.sm_status, closedVisible: true };
    summary.ok = true;
    summary.finishedAt = new Date().toISOString();
  } catch (e) {
    summary.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    await db.end();
    fs.writeFileSync(path.join(OUT_DIR, 'r28-pc-unified-result.json'), JSON.stringify(summary, null, 2));
  }
})();