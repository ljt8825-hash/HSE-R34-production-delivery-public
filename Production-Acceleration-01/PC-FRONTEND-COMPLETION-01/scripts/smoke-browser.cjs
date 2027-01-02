/**
 * HSE-PC-FRONTEND-COMPLETION-01 — PC 前端全量路由真实浏览器冒烟。
 * 真实登录 -> 逐 PC 静态路由 goto -> 采集页面/接口/按钮/空态/错误/截图。
 * 不代替逐模块写操作 E2E，仅构成全量页面可达性与真实接口调用基线。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const require2 = createRequire(__filename);
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const PW = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core';
const { chromium } = require2(PW);
const BASE = 'http://127.0.0.1:5299';
const OUT = `${ROOT}/evidence/pc-browser-smoke.json`;
const SHOT_DIR = `${ROOT}/screenshots/smoke`;
const LOG = `${ROOT}/logs/pc-browser-smoke.log`;
fs.mkdirSync(SHOT_DIR, { recursive: true });
const logLines = [];
function log(s) { const line = `[${new Date().toISOString()}] ${s}`; logLines.push(line); console.log(s); fs.appendFileSync(LOG, line + '\n'); }
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));
const USER = process.env.PCFE_USER || 'pcfe20270102a_admin';
const PASS = process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
const inv = JSON.parse(fs.readFileSync(`${ROOT}/evidence/pc-inventory.json`, 'utf8'));
const EXCLUDE = new Set(['Authentication', 'MobileRoot', 'MwRoot', 'MobileLogin', 'Demos', 'VbenAbout']);
const routes = inv.routes.filter((r) => !EXCLUDE.has(r.topModule) && !String(r.fullPath).includes(':'));

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-crashpad', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', acceptDownloads: false });
  const page = ctx.pages()[0] || (await ctx.newPage());
  const pageErrors = []; const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 400)); });
  let api = []; let fails = [];
  page.on('response', (res) => { const u = res.url(); if (u.includes('/api/')) { let p = u; try { const x = new URL(u); p = x.pathname + x.search; } catch {} api.push({ method: res.request().method(), status: res.status(), path: p.replace(BASE, '') }); } });
  page.on('requestfailed', (req) => { const u = req.url(); if (u.includes('/api/')) { let p = u; try { p = new URL(u).pathname; } catch {} fails.push(`${req.method()} ${p} ${req.failure()?.errorText || ''}`); } });

  async function login() {
    log(`登录页打开...`);
    await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForTimeout(4000);
    if (page.url().includes('/auth/login')) {
      const inputs = page.locator('input');
      await inputs.first().waitFor({ timeout: 60000 });
      await inputs.first().fill(USER);
      await page.locator('input[type="password"]').fill(PASS);
      await page.waitForTimeout(600);
      const slider = page.locator('div[name="captcha-action"]').first();
      if (await slider.count()) {
        log('检测到滑块验证');
        const h = await slider.boundingBox();
        const bar = await slider.locator('xpath=..').boundingBox();
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await page.mouse.down();
        const tx = bar.x + bar.width - 5;
        for (let i = 1; i <= 14; i += 1) { await page.mouse.move(h.x + h.width / 2 + ((tx - h.x - h.width / 2) * i) / 14, h.y + h.height / 2, { steps: 3 }); await page.waitForTimeout(60); }
        await page.mouse.up();
        await page.waitForTimeout(800);
      }
      await page.locator('button:has-text("登录")').first().click();
      await page.waitForURL((u) => !String(u).includes('/auth/login'), { timeout: 90000 });
    }
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    log(`登录后 URL=${page.url()}`);
    if (page.url().includes('/auth/login')) { await page.screenshot({ path: `${ROOT}/screenshots/smoke/LOGIN-FAIL.png` }); throw new Error('登录失败'); }
  }

  await login();
  // warm up app chunks
  await page.goto(`${BASE}/workspace`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(6000);
  const results = [];
  let i = 0;
  for (const r of routes) {
    i += 1;
    api = []; fails = []; pageErrors.length = 0; consoleErrors.length = 0;
    const slug = `${String(i).padStart(3, '0')}-${r.fullPath.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'root'}`.slice(0, 90);
    let status = 'OK'; let errMsg = null; let data = {};
    try {
      await page.goto(`${BASE}${r.fullPath}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      data = await page.evaluate(() => {
        const txt = (document.body.innerText || '').replace(/\r/g, '');
        const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const btns = Array.from(document.querySelectorAll('button')).filter(vis).map((b) => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 60);
        const rows = Array.from(document.querySelectorAll('table tbody tr, .n-data-table-tr')).filter(vis).length;
        const cards = Array.from(document.querySelectorAll('.n-card')).filter(vis).length;
        const inputs = Array.from(document.querySelectorAll('input,textarea,.n-base-selection')).filter(vis).length;
        const header = (document.querySelector('.n-layout-header, header')?.innerText || '').replace(/\s+/g, ' ').slice(0, 120);
        const emptyWords = ['暂无数据', '暂无相关数据', '无数据', '没有数据', '暂无记录', '暂无内容', '暂无信息', '暂无任务', '敬请期待', '开发中', '建设中', '待开发', '占位', '演示数据', '示例数据', 'mock', 'Mock'];
        const foundEmpty = emptyWords.filter((w) => txt.includes(w));
        const errWords = ['加载失败', '请求失败', '网络错误', '接口异常', '服务异常', '页面不存在', '无权限访问', '403', '404', '500'].filter((w) => txt.includes(w));
        return { finalUrl: location.href, title: document.title, textLen: txt.length, excerpt: txt.slice(0, 700).replace(/\n+/g, ' | '), buttons: btns, rows, cards, inputs, header, foundEmpty, errWords, hasLoginForm: !!document.querySelector('input[type="password"]') };
      });
      const redirectedToLogin = data.finalUrl.includes('/auth/login') || data.hasLoginForm;
      if (redirectedToLogin) status = 'REDIRECT_LOGIN';
      await page.screenshot({ path: `${SHOT_DIR}/${slug}.jpg`, type: 'jpeg', quality: 55, fullPage: false, timeout: 15000 }).catch(() => {});
    } catch (e) { status = 'NAV_ERROR'; errMsg = String(e.message || e).slice(0, 400); }
    const apiFail = api.filter((a) => a.status >= 400);
    const nonAuthApi = api.filter((a) => !a.path.startsWith('/api/auth/'));
    if (status === 'OK' && nonAuthApi.length === 0 && data.textLen < 80) status = 'BLANK_NO_API';
    else if (status === 'OK' && apiFail.length && nonAuthApi.length === apiFail.length) status = 'API_ALL_FAILED';
    const rec = { order: i, module: r.topModule, moduleTitle: r.topModuleTitle || r.topTitle, path: r.fullPath, title: r.title, component: r.component, hideInMenu: !!r.hideInMenu, status, errMsg, apiCount: api.length, apiFail, apiSample: api.slice(0, 25), failCount: fails.length, fails: fails.slice(0, 10), pageErrors: pageErrors.slice(0, 8), consoleErrors: consoleErrors.slice(0, 8), ...data, screenshot: `screenshots/smoke/${slug}.jpg` };
    results.push(rec);
    log(`${i}/${routes.length} ${status} ${r.fullPath} api=${api.length} fail=${apiFail.length} rows=${data.rows || 0} cards=${data.cards || 0} text=${data.textLen || 0} empty=${JSON.stringify(data.foundEmpty || [])} btns=${(data.buttons || []).length}`);
    if (status !== 'OK' || apiFail.length || pageErrors.length) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, startedAt: new Date().toISOString(), partial: true, total: routes.length, results }, null, 2));
  }
  const summary = { total: routes.length, ok: results.filter((x) => x.status === 'OK').length, redirectLogin: results.filter((x) => x.status === 'REDIRECT_LOGIN').length, blankNoApi: results.filter((x) => x.status === 'BLANK_NO_API').length, apiAllFailed: results.filter((x) => x.status === 'API_ALL_FAILED').length, navError: results.filter((x) => x.status === 'NAV_ERROR').length, withApiFail: results.filter((x) => x.apiFail && x.apiFail.length).length, withPageErrors: results.filter((x) => x.pageErrors && x.pageErrors.length).length };
  fs.writeFileSync(OUT, JSON.stringify({ base: BASE, finishedAt: new Date().toISOString(), partial: false, summary, results }, null, 2));
  log('DONE ' + JSON.stringify(summary));
  await browser.close();
})().catch(async (e) => { log('FATAL ' + (e.stack || e)); process.exit(1); });
