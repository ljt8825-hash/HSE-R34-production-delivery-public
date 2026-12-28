/*
 * HSE-R27 WP-A fail-closed check on isolated test database.
 * Temporarily refuses new connections to test_hse_r27_e2e_01 (never prod DB),
 * verifies business write/read fail explicitly (no 2xx/empty success), then restores.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { Client } = require('pg');

const BASE = process.env.R27_BASE_URL || 'http://127.0.0.1:5677';
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R27_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r27');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) { console.error('REFUSE: only test_hse_r27_* allowed'); process.exit(2); }

async function jsonReq(method, p, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (_e) { /* ignore */ }
  return { status: r.status, body: j, text: text.slice(0, 500) };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = { database: DB_NAME, base: BASE, startedAt: new Date().toISOString(), checks: {}, ok: false };
  const admin = new Client({ host: '127.0.0.1', port: 5432, user: 'postgres', database: 'postgres' });
  let denyApplied = false;
  try {
    const login = await jsonReq('POST', '/api/h5/auth/login', null, { username: 'r27_reporter_a', password: PASSWORD });
    assert.strictEqual(login.status, 200, 'precondition login failed');
    const token = login.body.data.token;
    const loginReviewer = await jsonReq('POST', '/api/h5/auth/login', null, { username: 'r27_reviewer_a', password: PASSWORD });
    assert.strictEqual(loginReviewer.status, 200, 'precondition reviewer login failed');
    const reviewerToken = loginReviewer.body.data.token;
    const desc = `R27_PG_FAILCLOSED_${Date.now()}`;
    out.checks.preconditionList = (await jsonReq('GET', '/api/mobile/v1/hazard/list', reviewerToken)).status;

    await admin.connect();
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()", [DB_NAME]);
    await admin.query(`ALTER DATABASE ${DB_NAME} ALLOW_CONNECTIONS false`);
    denyApplied = true;
    out.checks.databaseConnectionsDisabled = true;

    const write = await jsonReq('POST', '/api/mobile/v1/hazard/report', token, { description: desc, hazardType: '其他', location: 'R27故障注入', clientRequestId: `r27-failclosed-${Date.now()}` });
    const list = await jsonReq('GET', '/api/mobile/v1/hazard/list', reviewerToken);
    out.checks.writeDuringOutage = { status: write.status, errorCode: write.body && write.body.errorCode, message: write.body && write.body.message };
    out.checks.readDuringOutage = { status: list.status, errorCode: list.body && list.body.errorCode, message: list.body && list.body.message };
    assert.ok(write.status >= 500, `write must fail closed, got ${write.status}`);
    assert.ok(list.status >= 500, `read must fail explicitly, got ${list.status}`);

    await admin.query(`ALTER DATABASE ${DB_NAME} ALLOW_CONNECTIONS true`);
    denyApplied = false;
    await new Promise((r) => setTimeout(r, 1200));

    const verify = new Client({ host: '127.0.0.1', port: 5432, user: 'hse_app', database: DB_NAME });
    await verify.connect();
    const cnt = (await verify.query('SELECT count(*)::int AS n FROM public.hazards WHERE description=$1', [desc])).rows[0].n;
    await verify.end();
    out.checks.rowsWrittenDuringOutage = cnt;
    assert.strictEqual(cnt, 0, 'no hazard row may be written during PG outage');

    const recovered = await jsonReq('GET', '/api/mobile/v1/hazard/list', reviewerToken);
    out.checks.recoveredListStatus = recovered.status;
    assert.strictEqual(recovered.status, 200, `recovery list expected 200 got ${recovered.status}`);
    out.ok = true;
    console.log(JSON.stringify({ ok: true, checks: out.checks }, null, 2));
  } catch (e) {
    out.error = e && e.message ? e.message : String(e);
    console.error('FAILCLOSED_CHECK_FAILED:', out.error);
    process.exitCode = 1;
  } finally {
    try {
      if (!admin._ended && admin._connected) { /* noop */ }
      if (denyApplied) await admin.query(`ALTER DATABASE ${DB_NAME} ALLOW_CONNECTIONS true`);
      await admin.end().catch(() => {});
    } catch (e) { out.cleanupError = e.message; }
    out.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(OUT_DIR, 'pg-fail-closed-result.json'), JSON.stringify(out, null, 2), 'utf8');
  }
})();