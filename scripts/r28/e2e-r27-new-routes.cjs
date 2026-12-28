/*
 * HSE-R28 WP-A: real HTTP regression for R27 new mobile v1 read routes on isolated PG.
 * Routes: /api/mobile/v1/hazard/assignable, /hazard/self-list, /hazard/self/:id
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const BASE = process.env.R28_BASE_URL || 'http://127.0.0.1:5677';
const OUT_DIR = process.env.R28_EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'r28-r27-routes');
const PASSWORD = 'TEST_ONLY_R27_Local_E2E_Only#2026';
const HAZARD_ID = Number(process.env.R28_SELF_HAZARD_ID || 4437);

async function http(method, p, { token, json } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(BASE + p, { method, headers, body });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (_e) { /* ignore */ }
  return { status: r.status, body: j, text: text.slice(0, 300) };
}
async function loginH5(username) {
  const r = await http('POST', '/api/h5/auth/login', { json: { username, password: PASSWORD } });
  assert.strictEqual(r.status, 200, `H5 login ${username} status=${r.status}`);
  const d = r.body.data;
  return { token: d.token, employeeId: d.employeeId, role: d.user.role };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = { base: BASE, hazardId: HAZARD_ID, startedAt: new Date().toISOString(), checks: {}, ok: false };
  try {
    const reporter = await loginH5('r27_reporter_a');
    const reviewer = await loginH5('r27_reviewer_a');
    const managerB = await loginH5('r27_manager_b');
    out.checks.loginRoles = { reporter: reporter.role, reviewer: reviewer.role, managerB: managerB.role };

    const assignable = await http('GET', '/api/mobile/v1/hazard/assignable?limit=10', { token: reviewer.token });
    out.checks.assignable = { status: assignable.status, code: assignable.body && assignable.body.code };
    assert.strictEqual(assignable.status, 200, `assignable status=${assignable.status} ${assignable.text}`);

    const selfList = await http('GET', '/api/mobile/v1/hazard/self-list?limit=20', { token: reporter.token });
    out.checks.selfList = { status: selfList.status, count: Array.isArray(selfList.body && selfList.body.data) ? selfList.body.data.length : null };
    assert.strictEqual(selfList.status, 200, `self-list status=${selfList.status} ${selfList.text}`);

    const selfDetail = await http('GET', `/api/mobile/v1/hazard/self/${HAZARD_ID}`, { token: reporter.token });
    out.checks.selfDetail = { status: selfDetail.status, hazardId: selfDetail.body && selfDetail.body.data && selfDetail.body.data.id };
    assert.strictEqual(selfDetail.status, 200, `self detail status=${selfDetail.status} ${selfDetail.text}`);

    const crossTown = await http('GET', `/api/mobile/v1/hazard/self/${HAZARD_ID}`, { token: managerB.token });
    out.checks.crossTownshipSelfDetail = { status: crossTown.status, errorCode: crossTown.body && crossTown.body.errorCode };
    assert.ok([403, 404].includes(crossTown.status), `cross-township self detail expected 403/404 got ${crossTown.status}`);

    const anon = await http('GET', '/api/mobile/v1/hazard/self-list');
    out.checks.anonymous = anon.status;
    assert.strictEqual(anon.status, 401);

    out.ok = true;
    out.finishedAt = new Date().toISOString();
  } catch (e) {
    out.error = e.stack || String(e);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.join(OUT_DIR, 'r28-r27-routes-result.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
  }
})();