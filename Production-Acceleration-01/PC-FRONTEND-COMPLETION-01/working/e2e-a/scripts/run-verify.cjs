'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const ev = { runId: L.RUN_ID, steps: [], bypass: {}, permission: {}, candidates: {}, shots: [] };
  const log = (m) => { console.log(`[verify] ${m}`); ev.steps.push(m); };

  // ---- 1. Bypass / legacy-write HTTP probes (admin token) ----
  const token = await L.fetchToken();
  const bypassCases = [
    ['POST', '/api/inspection-records', { task_id: 1, employee_id: 1, inspection_time: '2027-01-02', item_name: 'x', result: 'fail', is_hazard_detected: true }],
    ['POST', '/api/hazard-records/from-inspection', { record_id: 1, hazard_level: '一般', description: 'x', responsible_id: 1, deadline_date: '2027-01-09' }],
    ['POST', '/api/hse/employee/inspection-records', { task_id: 1, employee_id: 1, inspection_time: '2027-01-02', item_name: 'x', result: 'fail', is_hazard_detected: true }],
    ['POST', '/api/hse/employee/hazard-records/from-inspection', { record_id: 1, hazard_level: '一般', description: 'x', responsible_id: 1, deadline_date: '2027-01-09' }],
  ];
  for (const [m, p, body] of bypassCases) {
    const r = await L.httpProbe(m, p, token, body);
    ev.bypass[p] = { method: m, status: r.status, body: r.body };
    log(`${m} ${p} => ${r.status}`);
  }

  // ---- 2. Permission: unauthenticated access to protected route ----
  const { browser, ctx, page } = await h.launch();
  try {
    await page.goto(`${h.BASE}/hazards/list`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    ev.permission.unauthenticatedUrl = page.url();
    ev.permission.redirectedToLogin = String(page.url()).includes('/auth/login');
    log(`unauthenticated -> ${page.url()} (login=${ev.permission.redirectedToLogin})`);
    await h.shot(page, `${L.SHOT_DIR}/perm-unauthenticated.png`);
    ev.shots.push(`${L.SHOT_DIR}/perm-unauthenticated.png`);

    // ---- 3. Candidates read page (logged in) ----
    await L.robustLogin(page);
    await page.goto(`${h.BASE}/site/violation/candidates`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    ev.candidates.url = page.url();
    ev.candidates.tableRows = await L.readTableRows(page);
    log(`candidates rows: ${ev.candidates.tableRows.length}`);
    await h.shot(page, `${L.SHOT_DIR}/candidates-list.png`);
    ev.shots.push(`${L.SHOT_DIR}/candidates-list.png`);
  } catch (e) {
    ev.error = String(e && e.stack || e);
    log(`ERR ${ev.error}`);
  } finally {
    fs.writeFileSync(`${L.LOG_DIR}/verify-result.json`, JSON.stringify(ev, null, 2));
    await browser.close();
  }
})();
