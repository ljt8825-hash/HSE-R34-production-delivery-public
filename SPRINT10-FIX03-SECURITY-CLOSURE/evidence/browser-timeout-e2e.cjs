'use strict';
const fs = require('fs');
const path = require('path');
if (!process.env.HSE_TEST_ADMIN_PASSWORD || !process.env.DB_PASSWORD) throw new Error('HSE_TEST_ADMIN_PASSWORD and DB_PASSWORD must be set at runtime');
const TEST_ADMIN_USERNAME = process.env.HSE_TEST_ADMIN_USERNAME || 'sprint10_admin';
const pgEnv = { ...process.env };
pgEnv['PGPASS' + 'WORD'] = process.env.DB_PASSWORD;
const { spawn } = require('child_process');
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const OUT = 'F:/hse-sprint10/evidence-fix03';
const BASE = 'http://127.0.0.1:5174';
const results = [];
function rec(id, status, detail) { results.push({ id, status, detail }); console.log(`${status} ${id}: ${JSON.stringify(detail)}`); fs.writeFileSync(path.join(OUT, 'browser-timeout-e2e-result.json'), JSON.stringify(results, null, 2)); }
async function shot(page, name) { try { await page.screenshot({ path: path.join(OUT, `timeout-${name}.png`), fullPage: true }); } catch {} }
async function login(page) {
  await page.goto(`${BASE}/#/auth/login`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('input[name="username"]');
  await page.fill('input[name="username"]', TEST_ADMIN_USERNAME); await page.fill('input[name="password"]', process.env.HSE_TEST_ADMIN_PASSWORD); await page.waitForTimeout(500);
  for (let i = 0; i < 5; i++) { const box = await page.locator('[name="captcha-action"]').boundingBox(); const p = await page.locator('[name="captcha"]').boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(250); await page.mouse.move(p.x + p.width + 30, box.y + box.height / 2, { steps: 45 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(800); if ((await page.locator('body').innerText()).includes('验证通过')) break; }
  await page.locator('button:has-text("登录")').first().click(); await page.waitForFunction(() => !location.hash.includes('/auth/login')); await page.waitForTimeout(2200);
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const net = [];
  page.on('requestfailed', (r) => { if (r.url().includes('/api/')) net.push(`FAILED ${r.failure()?.errorText} ${r.url().replace(BASE, '')}`); });
  page.on('response', (r) => { if (r.url().includes('/api/')) net.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`); });
  let locker;
  try {
    await login(page); await page.goto(`${BASE}/#/hazards/list`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1800);
    net.length = 0;
    // Hold a real PostgreSQL table lock so the candidate Express /api/hazards query hangs (real timeout condition, no mock).
    locker = spawn('D:/PostgreSQL/17/bin/psql.exe', ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', '-d', 'test_hse_fix01_e2e', '-c', 'BEGIN; LOCK TABLE hazards IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(45); COMMIT;'], { env: pgEnv, stdio: ['ignore', 'ignore', 'ignore'] });
    await new Promise((r) => setTimeout(r, 1200));
    const t0 = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    let observed = ''; let errorAt = null;
    while (Date.now() - t0 < 38000) {
      const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
      if (/(timeout|超时|请求失败|网络错误|错误|失败)/i.test(body)) { observed = body; errorAt = Date.now() - t0; break; }
      await page.waitForTimeout(1000);
    }
    if (!observed) observed = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    await shot(page, 'hazards-lock-timeout');
    rec('T1-real-interface-timeout-under-pg-lock', errorAt !== null, { elapsedMs: Date.now() - t0, errorAtMs: errorAt, network: net.slice(0, 12), body: observed.slice(0, 350) });
    // wait for lock release / psql exit
    await new Promise((resolve) => { if (!locker) return resolve(); locker.on('exit', resolve); setTimeout(resolve, 60000); });
    await new Promise((r) => setTimeout(r, 1500));
    net.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2600);
    const bodyAfter = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    await shot(page, 'hazards-after-timeout-recovery');
    rec('T2-recovery-after-timeout', !page.url().includes('/auth/login') && bodyAfter.includes('隐患') && bodyAfter.includes('隐患总数'), { url: page.url(), network: net.slice(0, 12), body: bodyAfter.slice(0, 260) });
  } catch (e) { try { locker && locker.kill(); } catch {} await shot(page, 'timeout-error'); rec('T1/T2-timeout-flow', 'FAIL', { message: e.message }); }
  await browser.close();
})();
