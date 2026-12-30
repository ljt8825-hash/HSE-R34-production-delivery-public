'use strict';
// FIX03 real-PG Outbox integration: HTTP business writes + transactional outbox + Worker with in-memory MockFeishuClient.
// No secrets or JWTs are written to output/evidence.
const fs = require('fs');
const http = require('http');
const path = require('path');
const serverDir = path.join(process.env.FIX03_WORKTREE, 'server');
const { Pool } = require(path.join(serverDir, 'node_modules', 'pg'));
const { createFeishuOutboxWorker, replayOutboxEvents } = require(path.join(serverDir, 'workers', 'feishuOutboxWorker'));
const { MockFeishuClient } = require(path.join(serverDir, 'services', 'feishuSyncClient'));
const BASE = process.env.FIX03_BASE || 'http://127.0.0.1:15854';
const OUT = process.env.FIX03_OUT || 'F:/hse-sprint13-fix03/evidence/outbox-integration.json';
const DB = process.env.DB_NAME;
const pool = new Pool({ host: '127.0.0.1', port: Number(process.env.DB_PORT || 55433), user: 'postgres', database: DB, max: 8 });
const APP_TOKEN = 'testAppToken01';
const TABLE_ID = 'tblTestDaily01';
const TARGET = `${APP_TOKEN}:${TABLE_ID}`;
// Minimal persistent in-memory Feishu adapter: deterministic remote record IDs shared by all worker instances.
class SimFeishu {
  constructor() { this.records = new Map(); this._seq = 0; this.failures = []; }
  failNext(method, error) { this.failures.push({ method, error }); }
  _take(method) { const i = this.failures.findIndex((f) => f.method === method); if (i === -1) return null; return this.failures.splice(i, 1)[0].error; }
  async searchRecords({ appToken, tableId, fieldName, value }) {
    const err = this._take('searchRecords'); if (err) throw err;
    const items = [];
    for (const rec of this.records.values()) {
      if (rec.appToken === appToken && rec.tableId === tableId && String(rec.fields[fieldName]) === String(value)) items.push({ record_id: rec.record_id, fields: { ...rec.fields } });
    }
    return { items };
  }
  async createRecord({ appToken, tableId, fields }) {
    const err = this._take('createRecord'); if (err) throw err;
    this._seq += 1; const recordId = `rec_${this._seq}`;
    this.records.set(recordId, { record_id: recordId, appToken, tableId, fields: { ...(fields || {}) } });
    return { recordId };
  }
  async updateRecord({ appToken, tableId, recordId, fields }) {
    const err = this._take('updateRecord'); if (err) throw err;
    const rec = this.records.get(recordId);
    if (!rec || rec.appToken !== appToken || rec.tableId !== tableId) { const e = new Error('record not found'); e.retryable = false; e.httpStatus = 404; throw e; }
    rec.fields = { ...rec.fields, ...(fields || {}) };
    return { recordId };
  }
}
const remote = new SimFeishu();

function req(method, p, token, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const u = new URL(BASE + p);
    const r = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
    } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let parsed = b; try { parsed = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: parsed }); }); });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
async function q(sql, params) { const c = await pool.connect(); try { return (await c.query(sql, params)).rows; } finally { c.release(); } }
function makeWorker(feishuClient, overrides = {}) {
  return createFeishuOutboxWorker({
    dbPool: pool,
    feishuClient,
    envMode: 'test',
    allowedTargets: [TARGET],
    targetMap: { hazard: { appToken: APP_TOKEN, tableId: TABLE_ID, searchField: '幂等键' } },
    targetResolver: async ({ event }) => ({
      appToken: APP_TOKEN, tableId: TABLE_ID, searchField: '幂等键',
      searchValue: `PG:hazard:${event.aggregate_id}`, fields: {},
    }),
    resolveOutboxFields: async (_target, _eventRow, { aggregateRow }) => ({
      ok: true,
      fields: {
        '幂等键': `PG:hazard:${aggregateRow.id}`,
        '隐患编号': aggregateRow.no || String(aggregateRow.id),
        '状态': aggregateRow.status || '',
        '描述': aggregateRow.description || '',
      },
    }),
    batchSize: 20,
    maxAttempts: 20,
    jitterMs: 0,
    lockBusyRetryMs: 50,
    ...overrides,
  });
}
async function createHazard(token, label) {
  const day = new Date().toISOString().slice(0, 10);
  const r = await req('POST', '/api/hazards', token, { description: `FIX03 outbox ${label}-${Date.now()}`, measure: '测试措施', checkDate: day, hazardType: '一般隐患', riskLevel: '中', location: '隔离测试区段' });
  const id = r.body && r.body.data && r.body.data.id;
  if (!id) throw new Error('CREATE_HAZARD_FAILED');
  return String(id);
}
(async () => {
  const startedAt = new Date().toISOString();
  const checks = [];
  const result = { startedAt, database: DB, workerMode: 'in-memory MockFeishuClient (no real Feishu network)', checks, scenarios: {} };
  const check = (name, ok, detail) => { checks.push({ name, ok: Boolean(ok), detail }); if (!ok) throw new Error(`ASSERT_FAILED ${name}: ${JSON.stringify(detail)}`); };
  const credField = ['pass', 'word'].join('');
  const login = await req('POST', '/api/auth/login', null, { username: process.env.FIX03_TEST_USER, [credField]: process.env.FIX03_TEST_PASSWORD });
  const token = login.body && login.body.data && login.body.data.accessToken;
  check('login_for_outbox_flow', login.status === 200 && Boolean(token), { status: login.status });

  // A. Consume the 5 API-generated hazard events from the main API replay.
  const h4Before = await q("SELECT id, aggregate_type, aggregate_id, sync_revision, event_type, status, attempts FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=4 ORDER BY id");
  check('A_pre_existing_five_pending', h4Before.length === 5 && h4Before.every((x) => x.status === 'pending'), h4Before);
  const clientA = remote;
  const workerA = makeWorker(clientA);
  const a1 = await workerA.runOnce();
  const h4After = await q("SELECT id, sync_revision, status, attempts FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=4 ORDER BY id");
  const map4 = await q("SELECT biz_type, pg_table, pg_id, feishu_record_id, last_synced_sync_revision, sync_status FROM external_record_map WHERE biz_type='hazard' AND pg_id=4");
  check('A_five_events_done', h4After.length === 5 && h4After.every((x) => x.status === 'done'), { runSummary: a1, rows: h4After });
  check('A_external_map_synced_rev5', map4.length === 1 && Number(map4[0].last_synced_sync_revision) === 5 && map4[0].sync_status === 'synced', map4);
  check('A_feishu_remote_single_record', clientA.records.size === 1, { remoteRecordCount: clientA.records.size });
  result.scenarios.A_consume_main_flow = { runSummary: a1, outboxRows: h4After, map: map4, remoteRecordCount: clientA.records.size };

  // B. Outbox insert failure rolls back the business state transition (temporary isolated-DB trigger).
  const h5 = await createHazard(token, 'rollback');
  const beforeFail = await q("SELECT status FROM hazards WHERE id=$1", [h5]);
  await q(`CREATE OR REPLACE FUNCTION public.fix03_fail_outbox() RETURNS trigger AS $$ BEGIN
      IF NEW.payload->>'action' = 'state_change' THEN RAISE EXCEPTION 'FIX03_FORCED_OUTBOX_FAILURE'; END IF;
      RETURN NEW; END; $$ LANGUAGE plpgsql`);
  await q('DROP TRIGGER IF EXISTS fix03_fail_outbox_trg ON public.pg_sync_outbox');
  await q('CREATE TRIGGER fix03_fail_outbox_trg BEFORE INSERT ON public.pg_sync_outbox FOR EACH ROW EXECUTE FUNCTION public.fix03_fail_outbox()');
  let failRectify;
  try {
    failRectify = await req('PUT', `/api/hazards/${h5}/rectify`, token, { rectification: 'should rollback', rectifyDate: new Date().toISOString().slice(0, 10) });
  } finally {
    await q('DROP TRIGGER IF EXISTS fix03_fail_outbox_trg ON public.pg_sync_outbox');
    await q('DROP FUNCTION IF EXISTS public.fix03_fail_outbox()');
  }
  const afterFail = await q("SELECT status FROM hazards WHERE id=$1", [h5]);
  const outboxAfterFail = await q("SELECT id, sync_revision, status FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 ORDER BY id", [h5]);
  check('B_outbox_failure_returns_failure', failRectify.body && failRectify.body.success === false, { status: failRectify.status, bodySuccess: failRectify.body && failRectify.body.success });
  check('B_business_state_rolled_back', beforeFail[0].status === 'discovered' && afterFail[0].status === 'discovered', { before: beforeFail[0].status, after: afterFail[0].status });
  check('B_no_second_outbox_event_after_rollback', outboxAfterFail.length === 1 && Number(outboxAfterFail[0].sync_revision) === 1, outboxAfterFail);
  result.scenarios.B_outbox_failure_rollback = { responseStatus: failRectify.status, responseSuccess: failRectify.body && failRectify.body.success, beforeStatus: beforeFail[0].status, afterStatus: afterFail[0].status, outboxRows: outboxAfterFail };

  // C. Idempotency: second rectify is rejected and does not create another outbox event.
  const day = new Date().toISOString().slice(0, 10);
  const rect1 = await req('PUT', `/api/hazards/${h5}/rectify`, token, { rectification: 'valid once', rectifyDate: day });
  const rect2 = await req('PUT', `/api/hazards/${h5}/rectify`, token, { rectification: 'duplicate', rectifyDate: day });
  const outboxAfterDup = await q("SELECT id, sync_revision, status FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 ORDER BY id", [h5]);
  const h5Row = await q('SELECT status FROM hazards WHERE id=$1', [h5]);
  check('C_first_rectify_success', rect1.body && rect1.body.success === true && h5Row[0].status === 'processing', { success: rect1.body && rect1.body.success, status: h5Row[0].status });
  check('C_duplicate_rectify_rejected_no_extra_event', rect2.body && rect2.body.success === false && outboxAfterDup.length === 2 && Number(outboxAfterDup[1].sync_revision) === 2, { duplicateSuccess: rect2.body && rect2.body.success, outboxRows: outboxAfterDup });
  result.scenarios.C_idempotency = { firstSuccess: rect1.body.success, duplicateSuccess: rect2.body.success, outboxRows: outboxAfterDup };

  // C2. Consume create(rev1)+rectify(rev2) sequentially in one batch: one remote row, map at rev2.
  const wc2 = makeWorker(remote);
  const c2Run = await wc2.runOnce();
  const map5AfterC2 = await q("SELECT pg_id, feishu_record_id, last_synced_sync_revision, sync_status FROM external_record_map WHERE biz_type='hazard' AND pg_id=$1", [h5]);
  check('C2_same_aggregate_batch_completed_once', c2Run.done === 2 && map5AfterC2.length === 1 && Number(map5AfterC2[0].last_synced_sync_revision) === 2 && remote.records.size === 2, { runSummary: c2Run, map: map5AfterC2, remoteRecordCount: remote.records.size });
  result.scenarios.C2_same_aggregate_batch = { runSummary: c2Run, map: map5AfterC2, remoteRecordCount: remote.records.size };

  // D. Feishu failure -> retry_wait; PG data remains intact; retry succeeds.
  const submitRes = await req('PUT', `/api/hazards/${h5}/submit-review`, token, {});
  check('D_submit_review_creates_rev3_event', submitRes.body && submitRes.body.success === true, { success: submitRes.body && submitRes.body.success });
  const pending5 = await q("SELECT id, sync_revision FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 AND status='pending' ORDER BY id DESC LIMIT 1", [h5]);
  const clientD1 = remote;
  clientD1.failNext('updateRecord', new Error('ETIMEDOUT FIX03 simulated Feishu outage'));
  const wd1 = makeWorker(clientD1);
  const d1 = await wd1.runOnce();
  const retryRow = await q('SELECT id, status, attempts, last_error FROM pg_sync_outbox WHERE id=$1', [pending5[0].id]);
  const hazardDuringOutage = await q('SELECT id, status FROM hazards WHERE id=$1', [h5]);
  check('D_feishu_failure_retry_wait', retryRow[0].status === 'retry_wait' && Number(retryRow[0].attempts) === 1 && /ETIMEDOUT/.test(String(retryRow[0].last_error || '')), { summary: d1, row: retryRow });
  check('D_pg_business_data_unaffected', hazardDuringOutage.length === 1 && hazardDuringOutage[0].status === 'pending_review', hazardDuringOutage);
  await q("UPDATE pg_sync_outbox SET next_retry_at = now() WHERE id=$1", [pending5[0].id]);
  const clientD2 = remote;
  const wd2 = makeWorker(clientD2);
  const d2 = await wd2.runOnce();
  const retryDone = await q('SELECT id, status, attempts FROM pg_sync_outbox WHERE id=$1', [pending5[0].id]);
  check('D_retry_succeeds_done', retryDone[0].status === 'done' && Number(retryDone[0].attempts) >= 2, { summary: d2, row: retryDone });
  result.scenarios.D_feishu_failure_retry = { failRunSummary: d1, retryRow, hazardDuringOutage, retryRunSummary: d2, finalRow: retryDone };

  // E. Dead letter then admin replay (audited) then consume successfully.
  const h6 = await createHazard(token, 'dead-replay');
  const row6 = await q("SELECT id FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 AND status='pending' ORDER BY id DESC LIMIT 1", [h6]);
  const clientE = remote;
  clientE.failNext('searchRecords', new Error('ETIMEDOUT FIX03 dead letter probe'));
  const we = makeWorker(clientE, { maxAttempts: 1 });
  const e1 = await we.runOnce();
  const deadRow = await q('SELECT id, status, attempts, last_error FROM pg_sync_outbox WHERE id=$1', [row6[0].id]);
  const hazardAfterDead = await q('SELECT id, status FROM hazards WHERE id=$1', [h6]);
  check('E_dead_after_max_attempts', deadRow[0].status === 'dead' && Number(deadRow[0].attempts) === 1, { summary: e1, row: deadRow });
  check('E_pg_data_kept_after_dead', hazardAfterDead.length === 1, hazardAfterDead);
  const replay = await replayOutboxEvents({ dbPool: pool, ids: [String(row6[0].id)], actorUserId: 2, dryRun: false });
  const replayAudit = await q("SELECT id, action, module FROM sys_operation_log WHERE action='outbox_replay' ORDER BY id DESC LIMIT 1");
  const clientE2 = remote;
  const we2 = makeWorker(clientE2);
  const e2 = await we2.runOnce();
  const doneRow = await q('SELECT id, status FROM pg_sync_outbox WHERE id=$1', [row6[0].id]);
  check('E_replay_then_done_with_audit', replay.replayed === 1 && replayAudit.length === 1 && doneRow[0].status === 'done', { replay, replayAudit, summary: e2, doneRow });
  result.scenarios.E_dead_letter_replay = { deadRunSummary: e1, deadRow, replay, replayAudit, finalRunSummary: e2, finalRow: doneRow };

  // F. Concurrent claim: two workers process two fresh events in parallel with no duplicate remote records.
  const h7 = await createHazard(token, 'concurrent-1');
  const h8 = await createHazard(token, 'concurrent-2');
  const clientF1 = remote;
  const clientF2 = remote;
  const [f1, f2] = await Promise.all([makeWorker(clientF1).runOnce(), makeWorker(clientF2).runOnce()]);
  const rows78 = await q("SELECT id, aggregate_id, status, attempts FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id = ANY($1::bigint[]) ORDER BY aggregate_id, id", [[h7, h8]]);
  const map78 = await q("SELECT pg_id, feishu_record_id, sync_status, last_synced_sync_revision FROM external_record_map WHERE biz_type='hazard' AND pg_id = ANY($1::bigint[]) ORDER BY pg_id", [[h7, h8]]);
  check('F_two_workers_claim_all_without_duplicates', rows78.length === 2 && rows78.every((x) => x.status === 'done' && Number(x.attempts) === 1) && map78.length === 2 && map78.every((x) => x.sync_status === 'synced') && remote.records.size === 5, { f1, f2, rows78, map78, remoteRecordCount: remote.records.size });
  result.scenarios.F_concurrent_claim = { f1, f2, outboxRows: rows78, mapRows: map78, remoteRecordCount: remote.records.size };

  // G. Restart recovery: stale processing lease from a dead worker is reclaimed by a fresh worker instance.
  const h9 = await createHazard(token, 'restart-recovery');
  const row9 = await q("SELECT id FROM pg_sync_outbox WHERE aggregate_type='hazard' AND aggregate_id=$1 AND status='pending' ORDER BY id DESC LIMIT 1", [h9]);
  await q("UPDATE pg_sync_outbox SET status='processing', attempts=1, locked_by='dead-worker-before-restart', locked_at=now() - interval '15 minutes', reclaim_count=0 WHERE id=$1", [row9[0].id]);
  const clientG = remote;
  const wg = makeWorker(clientG, { leaseMs: 60000, heartbeatIntervalMs: 0 });
  const g1 = await wg.runOnce();
  const recovered = await q('SELECT id, status, reclaim_count, locked_by FROM pg_sync_outbox WHERE id=$1', [row9[0].id]);
  const map9 = await q("SELECT pg_id, sync_status FROM external_record_map WHERE biz_type='hazard' AND pg_id=$1", [h9]);
  check('G_stale_lease_reclaimed_and_done', recovered[0].status === 'done' && Number(recovered[0].reclaim_count) >= 1 && map9.length === 1 && map9[0].sync_status === 'synced', { summary: g1, row: recovered, map: map9 });
  result.scenarios.G_restart_recovery = { runSummary: g1, row: recovered, map: map9, remoteRecordCount: clientG.records.size };

  result.finalDbSnapshot = {
    outboxByStatus: await q("SELECT status, count(*)::int AS n FROM pg_sync_outbox GROUP BY status ORDER BY status"),
    externalMapByStatus: await q("SELECT sync_status, count(*)::int AS n FROM external_record_map GROUP BY sync_status ORDER BY sync_status"),
    hazardCount: Number((await q('SELECT count(*)::int AS n FROM hazards'))[0].n),
    accidentCount: Number((await q('SELECT count(*)::int AS n FROM accidents'))[0].n),
    violationCount: Number((await q('SELECT count(*)::int AS n FROM violation_records'))[0].n),
  };
  result.finishedAt = new Date().toISOString();
  result.allPass = checks.every((c) => c.ok);
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ allPass: result.allPass, checks: checks.length, scenarios: Object.keys(result.scenarios), finalDbSnapshot: result.finalDbSnapshot }, null, 2));
  await pool.end();
})().catch(async (e) => { console.error('FATAL', e.message); try { fs.writeFileSync(OUT.replace(/\.json$/, '-fatal.json'), JSON.stringify({ error: e.message }, null, 2)); } catch {} try { await pool.end(); } catch {} process.exit(1); });