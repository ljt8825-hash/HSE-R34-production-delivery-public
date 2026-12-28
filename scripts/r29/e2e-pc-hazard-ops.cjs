/*
 * HSE-R29 WP-C: PC remaining hazard operations unified PG E2E.
 * Covers: edit / soft delete / attachment upload-list-content-delete / legacy attachment read-only / versions / reminders.
 * Refuses non test_hse_r27_* databases. Never touches safety_dashboard.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { Client } = require('pg');

const BASE = process.env.R29_BASE_URL || 'http://127.0.0.1:5677';
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R29_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r29-pc-hazard-ops');
const CODE_ROOT = path.resolve(__dirname, '..', '..');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const PNG_SHA256 = crypto.createHash('sha256').update(PNG_1X1).digest('hex');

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
  return {
    status: resp.status, body: parsed, text,
    summary: { code: parsed && parsed.code, message: parsed && parsed.message, errorCode: parsed && parsed.errorCode },
  };
}
async function httpBinary(urlPath, { token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(BASE + urlPath, { method: 'GET', headers });
  const ab = await resp.arrayBuffer();
  return {
    status: resp.status,
    buffer: Buffer.from(ab),
    contentType: resp.headers.get('content-type') || '',
    sha256: crypto.createHash('sha256').update(Buffer.from(ab)).digest('hex'),
  };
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
async function reportHazard(token, body) {
  const r = await http('POST', '/api/hse/v1/hazard/report', { token, json: body });
  assert.strictEqual(r.status, 200, `report status=${r.status} ${JSON.stringify(r.summary)}`);
  const d = dataOf(r);
  const id = Number(d.id || (d.record && d.record.id));
  assert.ok(id > 0, 'hazardId missing');
  return { id, data: d, status: r.status };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const db = new Client({
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'hse_app', password: process.env.DB_PASSWORD || undefined, database: DB_NAME,
  });
  await db.connect();
  const summary = { runId, base: BASE, database: DB_NAME, startedAt: new Date().toISOString(), steps, assertions: {}, ok: false };
  let legacyFilePath = null;
  let legacyRowId = null;
  let hazardId = null;
  let overdueHazardId = null;
  let attachmentId = null;
  try {
    const health = await http('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    record('health', { status: health.status });

    const managerA = await loginPC('r27_reviewer_a');
    const managerB = await loginPC('r27_manager_b');
    const worker = await loginPC('r27_worker_a');
    assert.strictEqual(managerA.user.role, 'hse_manager');
    record('login', { managerARole: managerA.user.role, managerBRole: managerB.user.role, workerRole: worker.user.role });

    // ── report first hazard (high risk, submitted) ──
    const rep = await reportHazard(managerA.token, {
      description: `R29 PC五项操作统一隐患-${runId}`,
      hazardType: '设施设备', riskLevel: '重大', location: 'R27_TOWN_A 村道护栏',
      hazardDate: '2026-12-27', deadlineDays: 3, comment: 'R29 E2E 主隐患',
      clientRequestId: `r29-pc-main-${runId}`,
    });
    hazardId = rep.id;
    record('report-main', { hazardId, smStatus: rep.data.smStatus });

    // ── 1) ordinary edit ──
    const edit = await http('PUT', `/api/hse/v1/hazard/${hazardId}`, {
      token: managerA.token,
      json: { description: `R29 PC编辑后-${runId}`, location: 'R27_TOWN_A 村道护栏(已编辑)', measure: '设置警示牌', remark: 'R29编辑测试' },
    });
    assert.strictEqual(edit.status, 200, `edit status=${edit.status} ${JSON.stringify(edit.summary)}`);
    const editData = dataOf(edit);
    assert.strictEqual(editData.changedFields.includes('description'), true);
    const masterAfterEdit = await db.query('SELECT description, location, measure, remark, status, is_deleted FROM hazards WHERE id = $1', [hazardId]);
    assert.strictEqual(masterAfterEdit.rows[0].description, `R29 PC编辑后-${runId}`);
    assert.strictEqual(masterAfterEdit.rows[0].location, 'R27_TOWN_A 村道护栏(已编辑)');
    assert.strictEqual(masterAfterEdit.rows[0].status, 'discovered');
    const wfAfterEdit = await db.query("SELECT sm_status, version FROM r04_biz_hazard_workflow WHERE master_table='hazards' AND hazard_id = $1", [hazardId]);
    assert.strictEqual(wfAfterEdit.rows[0].sm_status, 'submitted');
    assert.strictEqual(Number(wfAfterEdit.rows[0].version), 2);
    const versionAfterEdit = await db.query("SELECT change_type, change_summary FROM hazard_versions WHERE hazard_id = $1 ORDER BY id DESC LIMIT 1", [hazardId]);
    assert.strictEqual(versionAfterEdit.rows[0].change_type, 'update');
    record('edit-pg', { status: edit.status, smVersion: editData.smVersion, changedFields: editData.changedFields, masterStatus: masterAfterEdit.rows[0].status });

    // edit protected field rejected; worker/anon denied; old PUT retired 410
    const editProtected = await http('PUT', `/api/hse/v1/hazard/${hazardId}`, { token: managerA.token, json: { description: '不应成功', status: 'closed' } });
    assert.strictEqual(editProtected.status, 400);
    assert.strictEqual(editProtected.body.errorCode, 'HAZARD_PROTECTED_FIELD');
    const editByWorker = await http('PUT', `/api/hse/v1/hazard/${hazardId}`, { token: worker.token, json: { description: 'worker 不应成功' } });
    assert.ok([401, 403].includes(editByWorker.status), `worker edit should be denied, got ${editByWorker.status}`);
    const editByManagerB = await http('PUT', `/api/hse/v1/hazard/${hazardId}`, { token: managerB.token, json: { description: 'township manager 不应成功' } });
    assert.ok([401, 403].includes(editByManagerB.status));
    const editAnon = await http('PUT', `/api/hse/v1/hazard/${hazardId}`, { json: { description: 'anon' } });
    assert.strictEqual(editAnon.status, 401);
    const legacyPut = await http('PUT', `/api/hazards/${hazardId}`, { token: managerA.token, json: { description: '旧接口应410' } });
    assert.strictEqual(legacyPut.status, 410, `legacy PUT expected 410, got ${legacyPut.status}`);
    assert.strictEqual(legacyPut.body.errorCode, 'LEGACY_HAZARD_WRITE_RETIRED');
    const legacyDelete = await http('DELETE', `/api/hazards/${hazardId}`, { token: managerA.token });
    assert.strictEqual(legacyDelete.status, 410);
    record('edit-boundaries', { protected: editProtected.status, worker: editByWorker.status, managerB: editByManagerB.status, anon: editAnon.status, legacyPut: legacyPut.status, legacyDelete: legacyDelete.status });

    // ── 2) attachment upload/list/content/delete ──
    const upload = await httpMultipart(`/api/hse/v1/hazard/${hazardId}/attachments`, {
      token: managerA.token, fileBuffer: PNG_1X1, filename: `r29-${runId}.png`, mimeType: 'image/png', fields: { slot: 'scene' },
    });
    assert.strictEqual(upload.status, 200, `upload status=${upload.status} ${JSON.stringify(upload.summary)}`);
    const uploadData = dataOf(upload);
    attachmentId = Number(uploadData.attachmentId || (uploadData.attachment && uploadData.attachment.id));
    assert.ok(attachmentId > 0, 'attachmentId missing');
    const attRow = await db.query('SELECT id, status, biz_type, biz_id, mime_type, size_bytes, sha256 FROM biz_attachments WHERE id = $1', [attachmentId]);
    assert.strictEqual(attRow.rows[0].status, 'bound');
    assert.strictEqual(attRow.rows[0].biz_type, 'hazard');
    assert.strictEqual(Number(attRow.rows[0].biz_id), hazardId);
    assert.strictEqual(attRow.rows[0].sha256, PNG_SHA256);
    record('attachment-upload-pg', { attachmentId, status: attRow.rows[0].status, sha256: attRow.rows[0].sha256, sizeBytes: Number(attRow.rows[0].size_bytes) });

    const listAtt = await http('GET', `/api/hse/v1/hazard/${hazardId}/attachments`, { token: managerA.token });
    assert.strictEqual(listAtt.status, 200, `list attachments status=${listAtt.status}`);
    const listAttData = dataOf(listAtt);
    assert.ok(Array.isArray(listAttData.items));
    assert.ok(listAttData.items.some((a) => Number(a.id) === attachmentId && a.source === 'biz_attachments'));
    record('attachment-list', { unifiedCount: listAttData.unifiedCount, legacyCount: listAttData.legacyCount });

    const content = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: managerA.token });
    assert.strictEqual(content.status, 200, `attachment content status=${content.status}`);
    assert.strictEqual(content.sha256, PNG_SHA256);
    assert.ok(content.contentType.includes('image/png'));
    const contentAnon = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`);
    assert.strictEqual(contentAnon.status, 401);
    const contentWorker = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: worker.token });
    assert.ok([401, 403].includes(contentWorker.status), `worker attachment content should be denied, got ${contentWorker.status}`);
    const contentManagerB = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: managerB.token });
    assert.ok([401, 403].includes(contentManagerB.status));
    record('attachment-content-acl', { status: content.status, sha256: content.sha256, contentType: content.contentType, anon: contentAnon.status, worker: contentWorker.status, managerB: contentManagerB.status });

    // ── legacy hazard_attachments read-only compatibility ──
    const legacyDir = path.join(CODE_ROOT, 'server', 'uploads', 'documents');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyName = `r29-legacy-${runId}.png`;
    legacyFilePath = path.join(legacyDir, legacyName);
    fs.writeFileSync(legacyFilePath, PNG_1X1);
    const legacyIns = await db.query(
      `INSERT INTO hazard_attachments (hazard_id, filename, original_name, file_type, file_size, file_url, version, uploaded_by, is_latest, is_deleted)
       VALUES ($1, $2, $3, 'image/png', $4, $5, '1.0', 'legacy-test', TRUE, FALSE) RETURNING id`,
      [hazardId, legacyName, `legacy-${runId}.png`, PNG_1X1.length, `${BASE}/uploads/documents/${legacyName}`]
    );
    legacyRowId = Number(legacyIns.rows[0].id);
    const listWithLegacy = await http('GET', `/api/hse/v1/hazard/${hazardId}/attachments`, { token: managerA.token });
    assert.strictEqual(listWithLegacy.status, 200);
    const legacyItem = dataOf(listWithLegacy).items.find((a) => Number(a.id) === -legacyRowId);
    assert.ok(legacyItem, 'legacy attachment not listed');
    assert.strictEqual(legacyItem.source, 'legacy_hazard_attachments_readonly');
    assert.strictEqual(legacyItem.canDelete, false);
    const legacyContent = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${-legacyRowId}/content`, { token: managerA.token });
    assert.strictEqual(legacyContent.status, 200, `legacy content status=${legacyContent.status}`);
    assert.strictEqual(legacyContent.sha256, PNG_SHA256);
    const legacyContentWorker = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${-legacyRowId}/content`, { token: worker.token });
    assert.ok([401, 403].includes(legacyContentWorker.status));
    const legacyDeleteTry = await http('POST', `/api/hse/v1/hazard/${hazardId}/attachments/${-legacyRowId}/delete`, { token: managerA.token, json: {} });
    assert.ok([400, 404, 409].includes(legacyDeleteTry.status), `legacy delete should reject, got ${legacyDeleteTry.status}`);
    record('legacy-attachment-readonly', { legacyId: legacyRowId, listed: true, contentStatus: legacyContent.status, sha256: legacyContent.sha256, workerStatus: legacyContentWorker.status, deleteStatus: legacyDeleteTry.status });

    // soft-delete unified attachment
    const delAtt = await http('POST', `/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/delete`, { token: managerA.token, json: { reason: 'R29 E2E 软删除附件' } });
    assert.strictEqual(delAtt.status, 200, `delete attachment status=${delAtt.status} ${JSON.stringify(delAtt.summary)}`);
    assert.strictEqual(dataOf(delAtt).softDeleted, true);
    const attAfterDel = await db.query('SELECT status FROM biz_attachments WHERE id = $1', [attachmentId]);
    assert.strictEqual(attAfterDel.rows[0].status, 'deleted');
    const contentAfterDel = await httpBinary(`/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/content`, { token: managerA.token });
    assert.strictEqual(contentAfterDel.status, 404);
    const delAttAgain = await http('POST', `/api/hse/v1/hazard/${hazardId}/attachments/${attachmentId}/delete`, { token: managerA.token, json: {} });
    assert.strictEqual(delAttAgain.status, 409);
    record('attachment-soft-delete', { status: delAtt.status, dbStatus: attAfterDel.rows[0].status, contentAfter: contentAfterDel.status, secondDelete: delAttAgain.status, physicalRowRetained: true });

    // ── 3) versions ──
    const versions = await http('GET', `/api/hse/v1/hazard/${hazardId}/versions`, { token: managerA.token });
    assert.strictEqual(versions.status, 200, `versions status=${versions.status}`);
    const versionsData = dataOf(versions);
    assert.ok(Array.isArray(versionsData.items));
    assert.ok(versionsData.items.some((v) => v.source === 'r04_hazard_transition_audit'));
    assert.ok(versionsData.items.some((v) => v.source === 'hazard_versions' && v.changeType === 'update'));
    assert.ok(versionsData.items.some((v) => v.source === 'hazard_versions' && v.changeType === 'create'));
    assert.ok(versionsData.items.some((v) => v.source === 'hazard_versions' && v.changeType === 'delete'));
    record('versions-audit', { status: versions.status, total: versionsData.items.length, sources: [...new Set(versionsData.items.map((v) => v.source))], workflowVersion: versionsData.workflowVersion });

    // ── 4) reminders ──
    const highRisk = await http('GET', '/api/hse/v1/hazard/reminders/high-risk', { token: managerA.token });
    assert.strictEqual(highRisk.status, 200, `high-risk status=${highRisk.status} ${JSON.stringify(highRisk.summary)}`);
    assert.ok(dataOf(highRisk).list.some((x) => Number(x.id) === hazardId), 'new high-risk hazard missing in reminders');
    const highRiskWorker = await http('GET', '/api/hse/v1/hazard/reminders/high-risk', { token: worker.token });
    assert.ok([401, 403].includes(highRiskWorker.status));
    record('reminders-high-risk', { status: highRisk.status, total: dataOf(highRisk).total, containsNew: true, workerStatus: highRiskWorker.status, source: dataOf(highRisk).source });

    // overdue hazard + reminders + soft delete
    const repOverdue = await reportHazard(managerA.token, {
      description: `R29 超期提醒隐患-${runId}`,
      hazardType: '作业环境', riskLevel: '二级', location: 'R27_TOWN_A 超期点',
      hazardDate: '2026-12-01', deadlineDays: 1, comment: 'R29 E2E 超期隐患',
      clientRequestId: `r29-pc-overdue-${runId}`,
    });
    overdueHazardId = repOverdue.id;
    const overdue = await http('GET', '/api/hse/v1/hazard/reminders/overdue', { token: managerA.token });
    assert.strictEqual(overdue.status, 200, `overdue status=${overdue.status} ${JSON.stringify(overdue.summary)}`);
    assert.ok(dataOf(overdue).list.some((x) => Number(x.id) === overdueHazardId), 'overdue hazard missing in reminders');
    const respOverdue = await http('GET', '/api/hse/v1/hazard/analysis/responsible-overdue', { token: managerA.token });
    assert.strictEqual(respOverdue.status, 200, `responsible-overdue status=${respOverdue.status}`);
    assert.ok(Array.isArray(dataOf(respOverdue).list));
    record('reminders-overdue', { overdueStatus: overdue.status, overdueTotal: dataOf(overdue).total, containsNew: true, responsibleAnalysisStatus: respOverdue.status, source: dataOf(overdue).source });

    // ── 5) soft delete hazard (only submitted allowed) ──
    const delHazard = await http('POST', `/api/hse/v1/hazard/${overdueHazardId}/delete`, { token: managerA.token, json: { reason: 'R29 E2E 软删除未指派隐患' } });
    assert.strictEqual(delHazard.status, 200, `soft delete hazard status=${delHazard.status} ${JSON.stringify(delHazard.summary)}`);
    assert.strictEqual(dataOf(delHazard).softDeleted, true);
    const deletedRow = await db.query('SELECT id, is_deleted, status FROM hazards WHERE id = $1', [overdueHazardId]);
    assert.strictEqual(deletedRow.rows.length, 1, 'soft deleted row must still exist');
    assert.strictEqual(deletedRow.rows[0].is_deleted, true);
    const delAgain = await http('POST', `/api/hse/v1/hazard/${overdueHazardId}/delete`, { token: managerA.token, json: {} });
    assert.strictEqual(delAgain.status, 404);
    const listAfterDel = await http('GET', '/api/hse/v1/hazard/list?page=1&pageSize=50', { token: managerA.token });
    assert.strictEqual(listAfterDel.status, 200);
    assert.ok(!dataOf(listAfterDel).rows.some((r) => Number(r.id) === overdueHazardId), 'soft deleted hazard should not appear in list');
    const versionAfterDel = await db.query("SELECT change_type FROM hazard_versions WHERE hazard_id = $1 ORDER BY id DESC LIMIT 1", [overdueHazardId]);
    assert.strictEqual(versionAfterDel.rows[0].change_type, 'delete');
    record('hazard-soft-delete', { status: delHazard.status, dbIsDeleted: deletedRow.rows[0].is_deleted, rowRetained: true, secondDelete: delAgain.status, listContains: false, versionRecorded: true });

    // edit after delete should 404
    const editDeleted = await http('PUT', `/api/hse/v1/hazard/${overdueHazardId}`, { token: managerA.token, json: { description: '删除后不可编辑' } });
    assert.strictEqual(editDeleted.status, 404);

    summary.assertions = {
      hazardId, overdueHazardId, attachmentId, legacyRowId,
      editUnified: true, deleteSoft: true, attachmentUnified: true, legacyReadOnly: true,
      versionsUnified: true, remindersUnified: true, legacyWriteRetired410: true,
      workerDenied: true, anonymous401: true, pgPersistence: true,
    };
    summary.ok = true;
    summary.finishedAt = new Date().toISOString();
  } catch (e) {
    summary.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    try {
      if (legacyRowId) await db.query('DELETE FROM hazard_attachments WHERE id = $1', [legacyRowId]).catch(() => {});
      if (legacyFilePath) fs.rmSync(legacyFilePath, { force: true });
      await db.end();
    } catch (_e) { /* ignore cleanup */ }
    fs.writeFileSync(path.join(OUT_DIR, 'r29-pc-hazard-ops-result.json'), JSON.stringify(summary, null, 2));
  }
})();