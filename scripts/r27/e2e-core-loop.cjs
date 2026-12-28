/*
 * HSE-R27 WP-B/E2E: real Express + isolated PostgreSQL closed-loop verification.
 * Isolated DB only; never targets safety_dashboard or production.
 * Required env: R27_BASE_URL, DB_NAME=test_hse_r27_*, R27_EVIDENCE_DIR.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { Client } = require('pg');

const BASE = process.env.R27_BASE_URL || 'http://127.0.0.1:5677';
const TEST_PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R27_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r27');
if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) {
  console.error('REFUSE: E2E only allowed on test_hse_r27_* database');
  process.exit(2);
}

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const runId = new Date().toISOString().replace(/[-:.TZ]/g, '') + '_' + crypto.randomBytes(3).toString('hex');
const steps = [];

function record(name, data) {
  const item = { step: name, ok: true, at: new Date().toISOString(), ...data };
  steps.push(item);
  console.log(JSON.stringify(item));
}
function safeBody(text) {
  try { const j = JSON.parse(text); return { code: j.code, message: j.message, errorCode: j.errorCode || (j.data && j.data.errorCode) }; } catch (_e) { return { raw: String(text || '').slice(0, 200) }; }
}
async function http(method, urlPath, { token, json, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form !== undefined) body = form;
  const resp = await fetch(BASE + urlPath, { method, headers, body });
  if (raw) {
    const ab = await resp.arrayBuffer();
    return { status: resp.status, buffer: Buffer.from(ab), contentType: resp.headers.get('content-type') || '' };
  }
  const text = await resp.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (_e) { parsed = null; }
  return { status: resp.status, body: parsed, text, summary: safeBody(text) };
}
function dataOf(r) { return (r.body && r.body.data !== undefined) ? r.body.data : r.body; }
async function loginH5(username) {
  const r = await http('POST', '/api/h5/auth/login', { json: { username, password: TEST_PASSWORD } });
  assert.strictEqual(r.status, 200, `H5 login ${username} status=${r.status} ${JSON.stringify(r.summary)}`);
  const d = dataOf(r);
  assert.ok(d && d.token, 'H5 login token missing');
  return { token: d.token, user: { id: d.user.id, role: d.user.role, username: d.user.username }, employeeId: d.employeeId };
}
async function loginPC(username) {
  const r = await http('POST', '/api/auth/login', { json: { username, password: TEST_PASSWORD } });
  assert.strictEqual(r.status, 200, `PC login ${username} status=${r.status} ${JSON.stringify(r.summary)}`);
  const d = dataOf(r);
  const token = d && (d.token || d.accessToken);
  assert.ok(token, 'PC login token missing');
  return { token, user: d.user, employeeId: d.user && d.user.employeeId };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const db = new Client({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USER || 'hse_app', password: process.env.DB_PASSWORD || undefined, database: DB_NAME });
  await db.connect();
  const summary = { runId, base: BASE, database: DB_NAME, startedAt: new Date().toISOString(), steps: [], assertions: {}, ok: false };
  try {
    const health = await http('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    record('health', { status: health.status, environment: dataOf(health).environment });

    const reporter = await loginH5('r27_reporter_a');
    const reviewer = await loginH5('r27_reviewer_a');
    const worker = await loginPC('r27_worker_a'); // no H5 channel => miniprogram binding gate must pass
    const managerB = await loginH5('r27_manager_b');
    assert.strictEqual(reviewer.user.role, 'hse_manager');
    assert.strictEqual(worker.user.role, 'grid_inspector');
    record('login', { reporterRole: reporter.user.role, reviewerRole: reviewer.user.role, workerRole: worker.user.role, managerBRole: managerB.user.role, workerChannel: 'non-h5 (wechat binding required)' });

    // WP-D: role name invariant and cross-township spoof attempt
    const spoof = await http('POST', '/api/mobile/v1/hazard/report', { token: managerB.token, json: { description: 'R27跨属地上报伪造测试', townshipCode: 'R27_TOWN_A', clientRequestId: `r27-spoof-${runId}` } });
    assert.strictEqual(spoof.status, 403, `township spoof expected 403 got ${spoof.status}`);
    assert.strictEqual(spoof.body && spoof.body.errorCode, 'TOWNSHIP_SCOPE_FORBIDDEN');
    record('township-spoof-rejected', { status: spoof.status, errorCode: spoof.body.errorCode });

    // WP-B/D: upload photo as reporter A
    const fd = new FormData();
    fd.append('slot', 'scene');
    fd.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'r27-hazard-photo.png');
    const up = await http('POST', '/api/mobile/v1/attachments', { token: reporter.token, form: fd });
    assert.strictEqual(up.status, 201, `upload expected 201 got ${up.status} ${JSON.stringify(up.summary)}`);
    const attachmentId = String(dataOf(up).attachmentId);
    assert.ok(/^\d+$/.test(attachmentId));
    record('attachment-upload', { status: up.status, attachmentId, mimeType: dataOf(up).mimeType, sizeBytes: dataOf(up).sizeBytes, statusField: dataOf(up).status });

    // WP-B: report hazard with attachment bound in same transaction
    const clientRequestId = `r27-e2e-${runId}`;
    const reportPayload = { description: `R27端到端测试隐患 ${runId}`, hazardType: '其他', location: 'R27测试点位A', riskLevel: '一般', attachmentIds: [attachmentId], clientRequestId, comment: 'R27真实E2E上报' };
    const rep = await http('POST', '/api/mobile/v1/hazard/report', { token: reporter.token, json: reportPayload });
    assert.strictEqual(rep.status, 200, `hazard report expected 200 got ${rep.status} ${JSON.stringify(rep.summary)}`);
    const rd = dataOf(rep);
    const hazardId = Number(rd.id);
    assert.ok(Number.isInteger(hazardId) && hazardId > 0);
    assert.strictEqual(rd.smStatus, 'submitted');
    assert.deepStrictEqual(rd.attachmentIds || [], [attachmentId]);
    record('hazard-report', { status: rep.status, hazardId, smStatus: rd.smStatus, smVersion: rd.smVersion, attachmentIds: rd.attachmentIds, source: rd.source, masterTable: rd.masterTable });

    // Idempotent replay: same key + same payload => same hazard, no duplicate
    const replay = await http('POST', '/api/mobile/v1/hazard/report', { token: reporter.token, json: reportPayload });
    assert.strictEqual(replay.status, 200);
    assert.strictEqual(Number(dataOf(replay).id), hazardId);
    assert.strictEqual(dataOf(replay).idempotent, true);
    record('hazard-report-idempotent-replay', { status: replay.status, hazardId: Number(dataOf(replay).id), idempotent: dataOf(replay).idempotent, attachmentIds: dataOf(replay).attachmentIds });

    // Confirm PG persistence: hazard row, workflow row, attachment bound
    const hzRow = (await db.query('SELECT id, description, township, status, responsible_id, check_township FROM (SELECT id, description, township, status, responsible_id, NULL::text AS check_township FROM public.hazards WHERE id=$1) t', [hazardId])).rows[0];
    assert.ok(hzRow, 'hazard row missing in PG');
    assert.strictEqual(hzRow.township, 'R27_TOWN_A');
    const wf1 = (await db.query('SELECT master_table, hazard_id, sm_status, version, reporter_user_id, reporter_employee_id, assignee_employee_id FROM public.r04_biz_hazard_workflow WHERE hazard_id=$1', [hazardId])).rows[0];
    assert.ok(wf1 && wf1.sm_status === 'submitted' && Number(wf1.version) === 1);
    const att1 = (await db.query('SELECT id, status, biz_type, biz_id, slot, object_key, sha256 FROM public.biz_attachments WHERE id=$1', [attachmentId])).rows[0];
    assert.strictEqual(att1.status, 'bound');
    assert.strictEqual(att1.biz_type, 'hazard');
    assert.strictEqual(Number(att1.biz_id), hazardId);
    assert.strictEqual(att1.sha256, sha256(PNG_1X1));
    record('pg-after-report', { hazardRow: hzRow, workflow: wf1, attachment: { id: String(att1.id), status: att1.status, biz_type: att1.biz_type, biz_id: Number(att1.biz_id), slot: att1.slot, sha256Match: att1.sha256 === sha256(PNG_1X1) } });

    // Attachment authz before assignment: uploader/reviewer allowed, worker(not yet assignee) & manager B denied, anonymous denied
    const contentBeforeWorker = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { token: worker.token, raw: true });
    assert.strictEqual(contentBeforeWorker.status, 403, `worker pre-assign expected 403 got ${contentBeforeWorker.status}`);
    const contentAnon = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { raw: true });
    assert.strictEqual(contentAnon.status, 401);
    const contentB = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { token: managerB.token, raw: true });
    assert.strictEqual(contentB.status, 403);
    const contentReporter = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { token: reporter.token, raw: true });
    assert.strictEqual(contentReporter.status, 200);
    assert.strictEqual(sha256(contentReporter.buffer), sha256(PNG_1X1));
    record('attachment-authz-before-assign', { reporter: contentReporter.status, workerNotYetAssignee: contentBeforeWorker.status, managerB: contentB.status, anonymous: contentAnon.status });

    // Assign to worker A (employee 6694) by reviewer hse_manager
    const asg = await http('POST', `/api/mobile/v1/hazard/${hazardId}/assign`, { token: reviewer.token, json: { assigneeEmployeeId: 6694, comment: 'R27指派整改人A' } });
    assert.strictEqual(asg.status, 200, `assign expected 200 got ${asg.status} ${JSON.stringify(asg.summary)}`);
    assert.strictEqual(dataOf(asg).smStatus, 'rectifying');
    record('hazard-assign', { status: asg.status, smStatus: dataOf(asg).smStatus, smVersion: dataOf(asg).smVersion, assigneeEmployeeId: dataOf(asg).assigneeEmployeeId });

    // Attachment authz after assignment: assignee now allowed; out-of-town manager still denied
    const contentAfterWorker = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { token: worker.token, raw: true });
    assert.strictEqual(contentAfterWorker.status, 200, `worker post-assign expected 200 got ${contentAfterWorker.status}`);
    assert.strictEqual(sha256(contentAfterWorker.buffer), sha256(PNG_1X1));
    const urlAfterWorker = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/url`, { token: worker.token });
    assert.strictEqual(urlAfterWorker.status, 200);
    const contentBAfter = await http('GET', `/api/mobile/v1/attachments/${attachmentId}/content`, { token: managerB.token, raw: true });
    assert.strictEqual(contentBAfter.status, 403);
    record('attachment-authz-after-assign', { assigneeContentStatus: contentAfterWorker.status, assigneeContentSha256Match: true, assigneeUrlStatus: urlAfterWorker.status, managerBContentStatus: contentBAfter.status });

    // Cross-township non-privileged user cannot view hazard or rectify other town hazard
    const detailB = await http('GET', `/api/mobile/v1/hazard/${hazardId}`, { token: managerB.token });
    assert.strictEqual(detailB.status, 403);
    const rectifyB = await http('POST', `/api/mobile/v1/hazard/${hazardId}/rectify`, { token: managerB.token, json: { rectification: 'R27越权整改尝试' } });
    assert.strictEqual(rectifyB.status, 403);
    record('cross-township-denied', { managerBHazardDetail: detailB.status, managerBRectify: rectifyB.status, rectifyErrorCode: rectifyB.body && rectifyB.body.errorCode });

    // Worker rectifies
    const rect = await http('POST', `/api/mobile/v1/hazard/${hazardId}/rectify`, { token: worker.token, json: { rectification: 'R27已完成整改并清理现场', comment: 'R27整改反馈' } });
    assert.strictEqual(rect.status, 200, `rectify expected 200 got ${rect.status} ${JSON.stringify(rect.summary)}`);
    assert.strictEqual(dataOf(rect).smStatus, 'rechecking');
    record('hazard-rectify', { status: rect.status, smStatus: dataOf(rect).smStatus, smVersion: dataOf(rect).smVersion, rectification: dataOf(rect).rectification });

    // Reviewer approves/closes
    const rev = await http('POST', `/api/mobile/v1/hazard/${hazardId}/review`, { token: reviewer.token, json: { decision: 'approved', comment: 'R27复核通过关闭', expectedVersion: 3 } });
    assert.strictEqual(rev.status, 200, `review expected 200 got ${rev.status} ${JSON.stringify(rev.summary)}`);
    assert.strictEqual(dataOf(rev).smStatus, 'closed');
    record('hazard-review-close', { status: rev.status, smStatus: dataOf(rev).smStatus, smVersion: dataOf(rev).smVersion });

    // Closed record cannot be rectified again (state machine terminal)
    const late = await http('POST', `/api/mobile/v1/hazard/${hazardId}/rectify`, { token: reviewer.token, json: { rectification: 'R27终态重复整改' } });
    assert.ok([409, 400].includes(late.status), `closed rectify expected 409/400 got ${late.status}`);
    record('closed-terminal-rejected', { status: late.status, errorCode: late.body && (late.body.errorCode || dataOf(late).errorCode) });

    // Read back full chain from PG
    const hzFinal = (await db.query('SELECT id, status, township, responsible_id, fixer_id, rectification, rectify_date, reviewer_id, review_date, review_result FROM public.hazards WHERE id=$1', [hazardId])).rows[0];
    const wfFinal = (await db.query('SELECT master_table, hazard_id, sm_status, version, reporter_user_id, reporter_employee_id, assignee_employee_id, reviewer_user_id, reviewer_employee_id, rectification FROM public.r04_biz_hazard_workflow WHERE hazard_id=$1', [hazardId])).rows[0];
    const audit = (await db.query('SELECT seq, from_status, to_status, actor_employee_id, source, comment FROM public.r04_hazard_transition_audit WHERE hazard_id=$1 ORDER BY seq', [hazardId])).rows;
    assert.strictEqual(hzFinal.status, 'closed');
    assert.strictEqual(wfFinal.sm_status, 'closed');
    assert.strictEqual(Number(wfFinal.version), 4);
    assert.strictEqual(Number(wfFinal.assignee_employee_id), 6694);
    assert.strictEqual(Number(hzFinal.responsible_id), 6694);
    assert.strictEqual(Number(hzFinal.fixer_id), 6694);
    assert.ok(audit.length >= 5, `expected >=5 audit rows got ${audit.length}`);
    const countByKey = (await db.query("SELECT count(*)::int AS n FROM public.hazards WHERE description=$1", [reportPayload.description])).rows[0].n;
    assert.strictEqual(countByKey, 1, 'idempotent replay created duplicate hazard');
    const auditApi = await http('GET', `/api/mobile/v1/hazard/transition-audit/${hazardId}`, { token: reviewer.token });
    assert.strictEqual(auditApi.status, 200, `audit api expected 200 got ${auditApi.status} ${JSON.stringify(auditApi.summary)}`);
    const detailApi = await http('GET', `/api/mobile/v1/hazard/${hazardId}`, { token: reviewer.token });
    assert.strictEqual(detailApi.status, 200, `detail api expected 200 got ${detailApi.status}`);
    record('pg-final-chain', { hazard: hzFinal, workflow: wfFinal, auditCount: audit.length, audit: audit.map((a) => ({ seq: a.seq, from: a.from_status, to: a.to_status, actorEmployeeId: Number(a.actor_employee_id), source: a.source })), duplicateHazardRowsForKey: countByKey, auditApiStatus: auditApi.status, detailApiStatus: detailApi.status });

    summary.steps = steps;
    summary.assertions = {
      h5ChannelReporterReviewerLogin: true,
      miniprogramBindingChannelWorkerLogin: true,
      hseManagerRoleAccepted: true,
      crossTownshipSpoofRejected: true,
      attachmentUploadedAndBoundInPG: true,
      reportIdempotentSingleRow: true,
      attachmentAuthzBeforeAssignDeniedToNonAssignee: true,
      attachmentAuthzAfterAssignAllowedToAssignee: true,
      attachmentAuthzCrossTownshipDenied: true,
      assignRectifyReviewCloseRealPg: true,
      terminalClosedRejectsRectify: true,
      auditTrailPersisted: true,
      hazardId,
      attachmentId,
    };
    summary.ok = true;
  } catch (e) {
    summary.ok = false;
    summary.error = e && e.message ? e.message : String(e);
    summary.steps = steps;
    console.error('E2E_FAILED:', summary.error);
    process.exitCode = 1;
  } finally {
    summary.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(OUT_DIR, 'r27-e2e-result.json'), JSON.stringify(summary, null, 2), 'utf8');
    await db.end().catch(() => {});
  }
})();