'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const VBE = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/安全看板vben';
const require2 = createRequire(__filename);
const { chromium } = require2(`${VBE}/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core`);
const BASE = 'http://127.0.0.1:5299';
const SHOT = 'F:/HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01/working/final-c/screenshots';
fs.mkdirSync(SHOT, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, args: ['--no-sandbox', '--disable-gpu'] });
  const page = ctx.pages()[0] || await ctx.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`[console.${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${String(e)}`));
  await page.addInitScript(() => { window.addEventListener('error', (ev) => { window.__err = (window.__err || []) + '|' + String(ev.message); }); })
  page.on('requestfailed', (r) => logs.push(`[reqfail] ${r.method()} ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http${r.status()}] ${r.request().method()} ${r.url().slice(0, 120)}`); });

  await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(12000);
  console.log('URL:', page.url());
  console.log('INPUT COUNT:', await page.locator('input').count());
  console.log('BODY TEXT:', (await page.locator('body').innerText().catch(() => '')).slice(0, 500));
  console.log('APP HTML:', (await page.locator('#app').innerHTML().catch(() => '')).slice(0, 400));
  console.log('WIN ERR:', await page.evaluate(() => window.__err || ''));
  console.log('--- LOGS ---');
  logs.slice(0, 60).forEach((l) => console.log(l));
  await page.screenshot({ path: path.join(SHOT, 'debug-login.png'), fullPage: true });
  await browser.close();
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
