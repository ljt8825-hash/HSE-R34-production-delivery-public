/*
 * HSE-R30 WP-A：真实 Express 配置 fail-closed 验证。
 * 分别以 HAZARD_MASTER_TABLE=hazard_record 与空值启动隔离测试服务（数据库仍为 test_hse_r27_e2e_01），
 * 写开关故意设为 true，验证统一隐患上报仍返回 403 HAZARD_MASTER_NOT_APPROVED 且 PG 无新行。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { spawn } = require('child_process');
const { Client } = require('pg');

const SERVER_DIR = path.resolve(__dirname, '..', '..', 'server');
const DB_NAME = process.env.DB_NAME || 'test_hse_r27_e2e_01';
const OUT_DIR = process.env.R30_EVIDENCE_DIR || path.resolve(__dirname, '..', '..', 'evidence', 'r30', 'config-failclosed');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const DB_PASSWORD = process.env.DB_PASSWORD || undefined;

if (!/^test_hse_r27_[a-z0-9_]+$/.test(DB_NAME)) {
  console.error('REFUSE: only test_hse_r27_* database allowed');
  process.exit(2);
}

function safeLog(step, data) {
  console.log(JSON.stringify({ step, ok: true, at: new Date().toISOString(), ...data }));
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitHealth(base, child, getStderr) {
  const deadline = Date.now() + 35000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early code=${child.exitCode} stderr=${getStderr().slice(0, 500)}`);
    try {
      const r = await fetch(base + '/api/health');
      if (r.status === 200) return;
    } catch (_e) { /* retry */ }
    await sleep(400);
  }
  throw new Error(`health timeout; stderr=${getStderr().slice(0, 500)}`);
}
async function http(base, method, p, { token, json } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const resp = await fetch(base + p, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined });
  const text = await resp.text();
  let body = null;
  try { body = JSON.parse(text); } catch (_e) { /* ignore */ }
  return { status: resp.status, body };
}
async function snapshotHazardRecord(db) {
  const r = await db.query(
    "SELECT count(*)::int AS n, md5(COALESCE(string_agg(id::text || '|' || COALESCE(status,'') || '|' || COALESCE(description,''), ',' ORDER BY id), '')) AS digest FROM public.hazard_record"
  );
  return { n: r.rows[0].n, digest: r.rows[0].digest };
}

async function runCase(label, masterTableValue, port) {
  const base = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    PORT: String(port), NODE_ENV: 'development', APP_ENV: 'development',
    DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_NAME, DB_USER: 'hse_app', DB_DISABLE_MEMORY_FALLBACK: 'true',
    JWT_SECRET: crypto.randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: crypto.randomBytes(48).toString('hex'),
    HSE_HAZARD_WRITE_ENABLED: 'true', HAZARD_MASTER_TABLE: masterTableValue,
    ATTACHMENT_STORAGE_DRIVER: 'local', ATTACHMENT_LOCAL_DIR: path.join(OUT_DIR, 'attachments-unused'),
    SERVE_DIST: '0', RATE_LIMIT_MAX_REQUESTS: '1000',
  };
  if (DB_PASSWORD) env.DB_PASSWORD = DB_PASSWORD; else delete env.DB_PASSWORD;

  let stderr = '';
  const child = spawn(process.execPath, ['app.js'], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  const db = new Client({ host: '127.0.0.1', port: 5432, user: 'hse_app', password: DB_PASSWORD, database: DB_NAME });
  await db.connect();
  try {
    await waitHealth(base, child, () => stderr);
    const before = await snapshotHazardRecord(db);
    const login = await http(base, 'POST', '/api/auth/login', { json: { username: 'r27_reviewer_a', password: PASSWORD } });
    assert.strictEqual(login.status, 200, `login failed status=${login.status}`);
    const d = login.body && login.body.data;
    const token = d && (d.token || d.accessToken);
    assert.ok(token, 'token missing');
    const marker = `R30_CONFIG_REJECT_${label}_${Date.now()}`;
    const rep = await http(base, 'POST', '/api/hse/v1/hazard/report', {
      token, json: { description: marker, hazardType: '其他', location: 'R30配置拒绝验证', riskLevel: '一般', clientRequestId: `r30-config-reject-${label}-${Date.now()}` },
    });
    assert.strictEqual(rep.status, 403, `expected 403 got ${rep.status} bodyKeys=${Object.keys(rep.body || {}).join(',')}`);
    assert.strictEqual(rep.body && rep.body.errorCode, 'HAZARD_MASTER_NOT_APPROVED');
    const inHazards = (await db.query('SELECT count(*)::int AS n FROM public.hazards WHERE description = $1', [marker])).rows[0].n;
    const after = await snapshotHazardRecord(db);
    assert.strictEqual(inHazards, 0, 'rejected config wrote a hazards row');
    assert.deepStrictEqual(after, before, 'hazard_record changed under rejected config');
    return {
      label, configuredMasterTable: masterTableValue === '' ? '(empty)' : masterTableValue, writeFlag: 'true',
      reportHttpStatus: rep.status, errorCode: rep.body && rep.body.errorCode,
      hazardsRowsWritten: inHazards, hazardRecordUnchanged: true, hazardRecordCount: after.n,
    };
  } finally {
    await db.end().catch(() => {});
    try { child.kill(); } catch (_e) { /* ignore */ }
    await sleep(500);
  }
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = { database: DB_NAME, startedAt: new Date().toISOString(), cases: [], ok: false };
  try {
    out.cases.push(await runCase('hazard-record', 'hazard_record', 5688));
    safeLog('config-hazard-record-rejected', out.cases[out.cases.length - 1]);
    out.cases.push(await runCase('empty', '', 5689));
    safeLog('config-empty-rejected', out.cases[out.cases.length - 1]);
    out.ok = true;
    out.finishedAt = new Date().toISOString();
  } catch (e) {
    out.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(OUT_DIR, 'r30-config-failclosed-result.json'), JSON.stringify(out, null, 2));
  }
})();