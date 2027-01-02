/** Targeted re-smoke after binding test admin employee_id=20001; avoids 429 test artifact, captures detailed page errors. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(__filename);
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const { chromium } = req('F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const BASE = 'http://127.0.0.1:5299';
const ROUTES = ['/risk/list', '/risk/map', '/profile', '/ledger/grid', '/ledger/violation', '/objectives/assessment-monthly/mirror/grid-ledger', '/objectives/assessment-monthly/mirror/violation-ledger', '/objectives/budget/material-price', '/objectives/budget/annual', '/objectives/budget/monthly-plan'];
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const OUT = `${ROOT}/evidence/pc-browser-smoke-recheck.json`;
const LOG = `${ROOT}/logs/pc-browser-smoke-recheck.log`;
fs.writeFileSync(LOG, '');
const log = (s) => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await sleep(15000);
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-crashpad'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = ctx.pages()[0] || (await ctx.newPage());
  let api = []; let apiFails = []; let perrs = []; let cerrs = [];
  page.on('response', (res) => { let p; try { const u = new URL(res.url()); if (!u.pathname.startsWith('/api/')) return; p = u.pathname + u.search; } catch { return; } api.push({ method: res.request().method(), status: res.status(), path: p }); if (res.status() >= 400) apiFails.push({ method: res.request().method(), status: res.status(), path: p }); });
  page.on('pageerror', (e) => perrs.push(String((e && (e.stack || e.message)) || e).slice(0, 1000)));
  page.on('console', (m) => { if (m.type() === 'error') cerrs.push(m.text().slice(0, 500)); });
  await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForTimeout(3000);
  const inputs = page.locator('input'); await inputs.first().waitFor({ timeout: 60000 });
  await inputs.first().fill('pcfe20270102a_admin'); await page.locator('input[type="password"]').fill('[REDACTED_LOCAL_TEST_PASSWORD]');
  await page.waitForTimeout(500);
  const slider = page.locator('div[name="captcha-action"]').first();
  if (await slider.count()) { const h = await slider.boundingBox(); const bar = await slider.locator('xpath=..').boundingBox(); await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await page.mouse.down(); const tx = bar.x + bar.width - 5; for (let i = 1; i <= 14; i++) { await page.mouse.move(h.x + h.width / 2 + ((tx - h.x - h.width / 2) * i) / 14, h.y + h.height / 2, { steps: 3 }); await page.waitForTimeout(60); } await page.mouse.up(); await page.waitForTimeout(800); }
  await page.locator('button:has-text("登录")').first().click();
  await page.waitForURL((u) => !String(u).includes('/auth/login'), { timeout: 120000 });
  await page.waitForTimeout(5000);
  log(`login ok ${page.url()}`);
  const results = [];
  for (const route of ROUTES) {
    let rec = { route, tries: 0 };
    for (let attempt = 1; attempt <= 2; attempt++) {
      rec.tries = attempt; api = []; apiFails = []; perrs = []; cerrs = [];
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3500);
      const data = await page.evaluate(() => { const txt = document.body.innerText || ''; return { url: location.href, textLen: txt.length, excerpt: txt.replace(/\s+/g, ' ').slice(0, 300), buttons: Array.from(document.querySelectorAll('button')).filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 25), tables: document.querySelectorAll('table').length, rows: document.querySelectorAll('table tbody tr').length }; });
      Object.assign(rec, data, { api: [...api], apiFail: [...apiFails], pageErrors: [...perrs], consoleErrors: [...cerrs] });
      if (!apiFails.some((x) => x.status === 429)) break;
      log(`429 on ${route}, wait 20s retry`); await sleep(20000);
    }
    await page.screenshot({ path: `${ROOT}/screenshots/smoke/recheck-${route.replace(/[^a-zA-Z0-9]+/g, '_')}.jpg`, type: 'jpeg', quality: 60, timeout: 15000 }).catch(() => {});
    results.push(rec);
    log(`${route} text=${rec.textLen} rows=${rec.rows} fail=${JSON.stringify(rec.apiFail)} pageErr=${JSON.stringify(rec.pageErrors.slice(0, 2))}`);
    fs.writeFileSync(OUT, JSON.stringify({ base: BASE, updatedAt: new Date().toISOString(), results }, null, 2));
    await sleep(2500);
  }
  log('DONE');
  await browser.close();
})().catch((e) => { log('FATAL ' + (e.stack || e)); process.exit(1); });
