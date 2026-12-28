/*
 * HSE-R30 WP-A：唯一正式隐患主表 public.hazards 真实 Express + 隔离 PG 回归。
 * 覆盖：list/detail 来源、report→assign→rectify→review→close、附件上传/列表/内容 ACL、
 *       版本、提醒、hazard_record 零写入、workflow 不出现非 hazards 主表。
 * 只允许 test_hse_r27_* 数据库；不操作 safety_dashboard。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { Client } = require('pg');

const BASE = process.env.R30_BASE_URL || 'http://127.0.0.1:5677';
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R30_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r30', 'master-table-e2e');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const PNG_SHA256 = crypto.createHash('sha256').update(PNG_1X1).digest('hex');

if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) {
  console.error('REFUSE: R30 E2E only allowed on test_hse_r27_* database');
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
async function httpBinary(urlPath, { token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(BASE + urlPath, { method: 'GET', headers });
  const buffer = Buffer.from(await resp.arrayBuffer());
  return { status: resp.status, buffer, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}
async function httpMultipart(urlPath, { token, fileBuffer, filename, mimeType, fields = {} } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const fd = new FormData();
  fd.append('file', new Blob([fileBuffer], { type: mimeType || 'image/png' }), filename || 'upload.png');
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  const resp = await fetch(BASE + urlPath, { method: 'POST', headers, body: fd });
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

async function snapshotHazardRecord(db) {
  const r = await db.query(
    "SELECT count(*)::int AS n, md5(COALESCE(string_agg(id::text || '|' || COALESCE(status,'') || '|' || COALESCE(description,''), ',' ORDER BY id), '')) AS digest FROM public.hazard_record"
  );
  return { n: r.rows[0].n, digest: r.rows[0].digest };
}
async function snapshotNonHazardsWorkflow(db) {
  const r = await db.query("SELECT count(*)::int AS n FROM public.r04_biz_hazard_workflow WHERE master_table <> 'hazards'");
  return r.rows[0].n;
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

    const hrBefore = await snapshotHazardRecord(db);
    const nonHzWfBefore = await snapshotNonHazardsWorkflow(db);
    record('snapshot-before', { hazardRecord: hrBefore, workflowNonHazardsRows: nonHzWfBefore });

    const managerA = await loginPC('r27_reviewer_a');
    const managerB = await loginPC('r27_manager_b');
    const worker = await loginPC('r27_worker_a');
    assert.strictEqual(managerA.user.role, 'hse_manager');
    record('login', { managerARole: managerA.user.role, managerBRole: managerB.user.role, workerRole: worker.user.role, workerEmployeeId: worker.user.employeeId });

    // 1) PC 列表来源与唯一主表标识
    const list0 = await http('GET', '/api/hse/v1/hazard/list?page=1&pageSize=10', { token: managerA.token });
    assert.strictEqual(list0.status, 200, `list status=${list0.status} ${JSON.stringify(list0.summary)}`);
    const list0Data = dataOf(list0);
    assert.strictEqual(list0Data.source, 'hazards_unified_master');
    assert.strictEqual(list0Data.masterTable, 'hazards');
    record('pc-list-source', { status: list0.status, source: list0Data.source, masterTable: list0Data.masterTable, total: list0Data.total });

    // 2) report（统一 PG API）
    const reportBody = {
      description: `R30 唯一主表闭环隐患-${runId}`,
      hazardType: '设施设备', riskLevel: '重大', location: 'R27_TOWN_A 村道护栏',
      hazardDate: '2026-12-27', deadlineDays: 3, comment: 'R30 WP-A 唯一主表 E2E',
      clientRequestId: `r30-master-${runId}`,
    };
    const rep = await http('POST', '/api/hse/v1/hazard/report', { token: managerA.token, json: reportBody });
    assert.strictEqual(rep.status, 200, `report status=${rep.status} ${JSON.stringify(rep.summary)}`);
    const repData = dataOf(rep);
    const hazardId = Number(repData.id);
    assert.ok(Number.isInteger(hazardId) && hazardId > 0, 'hazardId missing');
    assert.strictEqual(repData.smStatus, 'submitted');
    assert.strictEqual(repData.masterTable, 'hazards');
    assert.strictEqual(repData.source, 'hazards_unified_master');
    const hzRow0 = (await db.query('SELECT id, description, status, is_deleted FROM public.hazards WHERE id = $1', [hazardId])).rows[0];
    assert.ok(hzRow0 && hzRow0.description === reportBody.description && hzRow0.status === 'discovered' && hzRow0.is_deleted === false);
    record('report-pg', { status: rep.status, hazardId, smStatus: repData.smStatus, smVersion: repData.smVersion, masterTable: repData.masterTable, source: repData.source });

    // 3) detail 与 read source
    const detail0 = await http('GET', `/api/hse/v1/hazard/${hazardId}`, { token: managerA.token });
    assert.strictEqual(detail0.status, 200, `detail status=${detail0.status}`);
    assert.strictEqual(dataOf(detail0).masterTable, 'hazards');
    assert.strictEqual(dataOf(detail0).source, 'hazards_unified_master');
    record('pc-detail-source', { status: detail0.status, hazardId, source: dataOf(detail0).source, masterTable: dataOf(detail0).masterTable });

    // 4) 附件上传/列表/内容 ACL（全部绑定 public.hazards 业务行）
    const upload = await httpMultipart(`/api/hse/v1/hazard/${hazardId}/attachments`, {
      token: managerA.token, fileBuffer: PNG_1X1, filename: `r30-${runId}.png`, mimeType: 'image/png', fields: { slot: 'scene' },
    });
    assert.strictEqual(upload.status, 200, `upload status=${upload.status} ${JSON.stringify(upload.summary)}`);
    const attachData = dataOf(upload);
    const attachmentId = Number(attachData.attachmentId || (attachData.attachment && attachData.attachment.id));
    assert.ok(attachmentId > 0, 'attachmentId missing');
    const attRow = (await db.query('SELECT id, status, biz_type, biz_id, sha256 FROM public.biz_attachments WHERE id = $1', [attachmentId])).rows[0];
    assert.strictEqual(attRow.status, 'bound');
    assert.strictEqual(attRow.biz_type, 'hazard');
    assert.strictEqual(Number(attRow.biz_id), hazardId);
    assert.strictEqual(attRow.sha256, PNG_SHA256);

    const attList = await http('GET', `/api/hse/v1/hazard/${hazardId}/attachments`, { token: managerA.token });
    assert.strictEqual(attList.status, 200);
    assert.ok(dataOf(attList).items.some((a) => Number(a.id) === attachmentId && a.source === 'biz_attachments'));

    const contentOk = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: managerA.token });
    assert.strictEqual(contentOk.status, 200);
    assert.strictEqual(contentOk.sha256, PNG_SHA256);
    const contentAnon = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, {});
    const contentWorker = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: worker.token });
    const contentManagerB = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: managerB.token });
    assert.strictEqual(contentAnon.status, 401);
    assert.ok([401, 403].includes(contentWorker.status), `worker attachment read expected 401/403 got ${contentWorker.status}`);
    assert.ok([401, 403].includes(contentManagerB.status), `managerB attachment read expected 401/403 got ${contentManagerB.status}`);
    record('attachment-pg-acl', { attachmentId, status: attRow.status, bizId: Number(attRow.biz_id), sha256: attRow.sha256, listStatus: attList.status, contentManagerA: contentOk.status, contentAnon: contentAnon.status, contentWorker: contentWorker.status, contentManagerB: contentManagerB.status });

    // 5) high-risk reminder 读取 public.hazards 新行
    const highRisk = await http('GET', '/api/hse/v1/hazard/reminders/high-risk', { token: managerA.token });
    assert.strictEqual(highRisk.status, 200, `high-risk reminders status=${highRisk.status} ${JSON.stringify(highRisk.summary)}`);
    assert.ok(dataOf(highRisk).list.some((x) => Number(x.id) === hazardId), 'new hazard missing in high-risk reminders');
    record('reminder-high-risk', { status: highRisk.status, total: dataOf(highRisk).total, containsNew: true, source: dataOf(highRisk).source });

    // 6) 全生命周期：assign → rectify → review(close)
    const workerEmpId = Number(worker.user.employeeId || 6694);
    const assign = await http('POST', `/api/hse/v1/hazard/${hazardId}/assign`, {
      token: managerA.token, json: { assigneeEmployeeId: workerEmpId, deadlineDays: 3, comment: 'R30 指派整改' },
    });
    assert.strictEqual(assign.status, 200, `assign status=${assign.status} ${JSON.stringify(assign.summary)}`);
    assert.strictEqual(dataOf(assign).smStatus, 'rectifying');

    const rectify = await http('POST', `/api/hse/v1/hazard/${hazardId}/rectify`, {
      token: managerA.token, json: { rectification: '已更换护栏并复查现场', comment: 'R30 整改完成' },
    });
    assert.strictEqual(rectify.status, 200, `rectify status=${rectify.status} ${JSON.stringify(rectify.summary)}`);
    assert.strictEqual(dataOf(rectify).smStatus, 'rechecking');

    const review = await http('POST', `/api/hse/v1/hazard/${hazardId}/review`, {
      token: managerA.token, json: { decision: 'approved', comment: 'R30 人工复核通过关闭' },
    });
    assert.strictEqual(review.status, 200, `review status=${review.status} ${JSON.stringify(review.summary)}`);
    assert.strictEqual(dataOf(review).smStatus, 'closed');
    record('lifecycle-close', { assignStatus: assign.status, rectifyStatus: rectify.status, reviewStatus: review.status, smStatus: dataOf(review).smStatus, reviewerDecision: 'approved' });

    // 7) 版本与最终主表一致性
    const versions = await http('GET', `/api/hse/v1/hazard/${hazardId}/versions`, { token: managerA.token });
    assert.strictEqual(versions.status, 200, `versions status=${versions.status}`);
    const vd = dataOf(versions);
    assert.ok(Array.isArray(vd.items));
    assert.ok(vd.items.some((v) => v.source === 'r04_hazard_transition_audit'));
    assert.ok(vd.items.some((v) => v.source === 'hazard_versions' && v.changeType === 'create'));
    assert.strictEqual(Number(vd.masterTable || 0) === 0 || vd.masterTable === 'hazards', true);
    record('versions', { status: versions.status, total: vd.items.length, workflowVersion: vd.workflowVersion, workflowStatus: vd.workflowStatus });

    const closedList = await http('GET', '/api/hse/v1/hazard/list?page=1&pageSize=50&status=closed', { token: managerA.token });
    assert.strictEqual(closedList.status, 200);
    assert.ok(dataOf(closedList).rows.some((r) => Number(r.id) === hazardId), 'closed hazard missing in list');
    assert.strictEqual(dataOf(closedList).source, 'hazards_unified_master');
    assert.strictEqual(dataOf(closedList).masterTable, 'hazards');

    const hzFinal = (await db.query('SELECT id, status, is_deleted, responsible_id, rectification, review_result FROM public.hazards WHERE id = $1', [hazardId])).rows[0];
    assert.strictEqual(hzFinal.status, 'closed');
    assert.strictEqual(hzFinal.is_deleted, false);
    assert.ok(hzFinal.rectification && hzFinal.rectification.length > 0);
    const wfRows = (await db.query('SELECT master_table, sm_status, version FROM public.r04_biz_hazard_workflow WHERE hazard_id = $1 ORDER BY master_table', [hazardId])).rows;
    assert.ok(wfRows.length >= 1);
    assert.deepStrictEqual([...new Set(wfRows.map((r) => r.master_table))], ['hazards']);
    const wf = wfRows.find((r) => r.master_table === 'hazards');
    assert.strictEqual(wf.sm_status, 'closed');
    assert.ok(Number(wf.version) >= 4);
    const auditRows = (await db.query('SELECT count(*)::int AS n FROM public.r04_hazard_transition_audit WHERE hazard_id = $1', [hazardId])).rows[0].n;
    assert.ok(auditRows >= 5);
    record('pg-final', { hazardId, masterStatus: hzFinal.status, workflowMasterTables: [...new Set(wfRows.map((r) => r.master_table))], workflowStatus: wf.sm_status, workflowVersion: Number(wf.version), auditRows, closedVisible: true });

    // 8) 零跨表：hazard_record 指纹/行数完全不变，无任何非 hazards 主表工作流
    const hrAfter = await snapshotHazardRecord(db);
    const nonHzWfAfter = await snapshotNonHazardsWorkflow(db);
    const hrTouched = (await db.query('SELECT count(*)::int AS n FROM public.hazard_record WHERE description = $1', [reportBody.description])).rows[0].n;
    assert.deepStrictEqual(hrAfter, hrBefore, 'hazard_record changed during unified hazard write chain');
    assert.strictEqual(nonHzWfAfter, nonHzWfBefore, 'non-hazards workflow rows changed');
    assert.strictEqual(hrTouched, 0, 'hazard_record unexpectedly received unified hazard write');
    record('no-cross-table', { hazardRecordBefore: hrBefore, hazardRecordAfter: hrAfter, hazardRecordDigestUnchanged: hrAfter.digest === hrBefore.digest, workflowNonHazardsRowsBefore: nonHzWfBefore, workflowNonHazardsRowsAfter: nonHzWfAfter, hazardRecordRowsWithMarker: hrTouched });

    summary.assertions = { hazardId, attachmentId, masterTable: 'hazards', source: 'hazards_unified_master', lifecycleClosed: true, noCrossTableWrites: true };
    summary.ok = true;
    summary.finishedAt = new Date().toISOString();
  } catch (e) {
    summary.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    await db.end().catch(() => {});
    fs.writeFileSync(path.join(OUT_DIR, 'r30-master-table-e2e-result.json'), JSON.stringify(summary, null, 2));
  }
})();