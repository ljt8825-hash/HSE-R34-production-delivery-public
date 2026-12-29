'use strict';
const fs = require('fs');
const path = require('path');
if (!process.env.HSE_TEST_ADMIN_PASSWORD || !process.env.DB_PASSWORD || !process.env.JWT_SECRET || !process.env.JWT_REFRESH_SECRET) throw new Error('HSE_TEST_ADMIN_PASSWORD, DB_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET must be set at runtime');
const TEST_ADMIN_USERNAME = process.env.HSE_TEST_ADMIN_USERNAME || 'sprint10_admin';
const { DB_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET } = process.env;
const { execFileSync, spawn } = require('child_process');
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const OUT = 'F:/hse-sprint10/evidence-fix03';
const BASE = 'http://127.0.0.1:5174';
const SERVER_DIR = 'E:/hse-sprint10-fix03/server';
const EXPRESS_PID_FILE = path.join(OUT, 'express-fix03.pid');
const results = [];
function rec(id, status, detail) { results.push({ id, status, detail }); console.log(`${status} ${id}: ${JSON.stringify(detail)}`); fs.writeFileSync(path.join(OUT, 'browser-fault-e2e-result.json'), JSON.stringify(results, null, 2)); }
async function shot(page, name) { try { await page.screenshot({ path: path.join(OUT, `fault-${name}.png`), fullPage: true }); } catch {} }
async function login(page) {
  await page.goto(`${BASE}/#/auth/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[name="username"]');
  await page.fill('input[name="username"]', TEST_ADMIN_USERNAME); await page.fill('input[name="password"]', process.env.HSE_TEST_ADMIN_PASSWORD);
  await page.waitForTimeout(500);
  for (let i = 0; i < 5; i++) {
    const box = await page.locator('[name="captcha-action"]').boundingBox(); const p = await page.locator('[name="captcha"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(250);
    await page.mouse.move(p.x + p.width + 30, box.y + box.height / 2, { steps: 45 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(800);
    if ((await page.locator('body').innerText()).includes('验证通过')) break;
  }
  await page.locator('button:has-text("登录")').first().click();
  await page.waitForFunction(() => !location.hash.includes('/auth/login')); await page.waitForTimeout(2200);
}
function startExpress() {
  const out = fs.openSync(path.join(OUT, 'express-fix03-fault-restart.out.log'), 'a');
  const err = fs.openSync(path.join(OUT, 'express-fix03-fault-restart.err.log'), 'a');
  const env = { ...process.env, NODE_ENV: 'development', PORT: '15812', FRONTEND_PORT: '5174', CORS_ORIGINS: 'http://127.0.0.1:5174', SERVE_DIST: '0', DB_HOST: '127.0.0.1', DB_PORT: '55432', DB_USER: 'postgres', DB_NAME: 'test_hse_fix01_e2e', DB_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET };
  const child = spawn(process.execPath, ['app.js'], { cwd: SERVER_DIR, env, detached: true, stdio: ['ignore', out, err], windowsHide: true });
  child.unref();
  fs.writeFileSync(EXPRESS_PID_FILE, String(child.pid));
  return child.pid;
}
async function waitHealth(expectOk, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch('http://127.0.0.1:15812/api/health'); if (expectOk ? r.status === 200 : r.status !== 200) return r.status; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return -1;
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const net = [];
  page.on('response', (r) => { if (r.url().includes('/api/')) net.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`); });
  let expressPid = Number(fs.readFileSync(EXPRESS_PID_FILE, 'utf8').trim());
  try {
    await login(page);
    await page.goto(`${BASE}/#/hazards/list`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1800);
    const baselineBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300);
    rec('F1-baseline-login-and-list', page.url().includes('/hazards') && !page.url().includes('/auth/login') && baselineBody.includes('隐患'), { url: page.url(), body: baselineBody.slice(0, 160) });
    const tokenBefore = await page.evaluate(() => localStorage.getItem('token') || localStorage.getItem('accessToken') || Object.keys(localStorage).length);
    // stop real Express process -> static proxy returns 502 for /api
    execFileSync('powershell', ['-NoProfile', '-Command', `Stop-Process -Id ${expressPid} -Force`]);
    await new Promise((r) => setTimeout(r, 1500));
    let apiStatus = -1; try { apiStatus = (await fetch('http://127.0.0.1:5174/api/health')).status; } catch (e) { apiStatus = -2; }
    net.length = 0;
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2600);
    const faultStatuses = net.slice(0, 20);
    const faultBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const hasErrorUI = /(502|503|失败|错误|无法|异常|不可用|网络|error|ECONNREFUSED)/i.test(faultBody);
    await shot(page, 'service-unavailable-502');
    rec('F2-service-unavailable-real-outage', apiStatus === 502 && faultStatuses.some((s) => s.startsWith('502')) && hasErrorUI, { expressPid, apiStatus, faultStatuses, errorTextSample: faultBody.slice(0, 400), hasErrorUI });
    const tokenDuring = await page.evaluate(() => localStorage.getItem('token') || localStorage.getItem('accessToken') || Object.keys(localStorage).length);
    const loginStateDuring = { url: page.url(), tokenPreserved: JSON.stringify(tokenBefore) === JSON.stringify(tokenDuring), tokenKeyCount: typeof tokenDuring === 'string' ? tokenDuring.length : tokenDuring };
    await shot(page, 'service-unavailable-login-state');
    // restart real candidate Express
    expressPid = startExpress();
    const healthAfter = await waitHealth(true, 90000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2600);
    await page.locator('button:has-text("查询"), button:has-text("搜索"), button:has-text("重置")').first().click().catch(() => {});
    await page.waitForTimeout(1200);
    const recoveredBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'service-recovered');
    rec('F3-service-recovery-retry', healthAfter === 200 && !page.url().includes('/auth/login') && recoveredBody.includes('隐患'), { newPid: expressPid, healthAfter, url: page.url(), loginStateDuring, recoveredBody: recoveredBody.slice(0, 200) });
  } catch (e) { await shot(page, 'fault-test-error'); rec('F2/F3-fault-flow', 'FAIL', { message: e.message, stack: String(e.stack || '').slice(0, 400) }); }
  try { rec('F4-interface-timeout', 'NOT_EXECUTED', { reason: '未在不改写候选 Express 或引入 Mock 的前提下找到可控真实超时注入方式；已完成真实服务不可用(代理502)与恢复重试、登录态保留验证；等待独立验收确认是否接受或需提供超时注入方案' }); } catch {}
  await browser.close();
})();
