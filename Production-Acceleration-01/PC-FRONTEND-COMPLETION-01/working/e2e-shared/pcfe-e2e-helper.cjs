/**
 * Shared helper for PCFE module real-browser E2E (isolated local env only).
 * Env: PCFE_USER / PCFE_PASS / RUN_ID (required by callers for test data prefix).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(__filename);
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const WT = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const PW = `${WT}/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core`;
const { chromium } = req(PW);
const SERVER_REQ = createRequire(`${WT}/server/package.json`);
const { Client } = SERVER_REQ('pg');
const BASE = 'http://127.0.0.1:5299';
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => fs.existsSync(p));

async function db() {
  const c = new Client({ host: '127.0.0.1', port: 55437, user: 'postgres', password: '[REDACTED_LOCAL_PG_PLACEHOLDER]', database: 'test_pcfe_01' });
  await c.connect();
  return c;
}

async function launch() {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-crashpad'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = ctx.pages()[0] || (await ctx.newPage());
  return { browser, ctx, page };
}

async function login(page, opts = {}) {
  const user = opts.user || process.env.PCFE_USER || 'pcfe20270102a_admin';
  const pass = opts.pass || process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
  await page.goto(`${BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForTimeout(3000);
  if (page.url().includes('/auth/login')) {
    const inputs = page.locator('input');
    await inputs.first().waitFor({ timeout: 60000 });
    await inputs.first().fill(user);
    await page.locator('input[type="password"]').fill(pass);
    await page.waitForTimeout(500);
    const slider = page.locator('div[name="captcha-action"]').first();
    if (await slider.count()) {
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
    await page.waitForURL((u) => !String(u).includes('/auth/login'), { timeout: 120000 });
  }
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1000);
  if (page.url().includes('/auth/login')) throw new Error(`login failed for ${user}`);
  return page.url();
}

function track(page) {
  const api = [];
  const errors = [];
  page.on('response', (res) => {
    const u = res.url();
    if (!u.includes('/api/')) return;
    let p = u; try { p = new URL(u).pathname + new URL(u).search; } catch {}
    api.push({ ts: Date.now(), method: res.request().method(), status: res.status(), path: p, postData: (() => { try { return res.request().postData(); } catch { return null; } })() });
  });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  return { api, errors, clear() { api.length = 0; errors.length = 0; } };
}

async function shot(page, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: false, timeout: 20000 }).catch(() => {});
}

/** 点击当前可见弹窗内文本匹配的按钮（Naive UI modal）。 */
function modal(page) {
  return page.locator('.n-modal, .n-dialog, [role="dialog"]').filter({ visible: true }).last();
}

async function waitApi(page, predicate, action, timeout = 20000) {
  const responses = [];
  const handler = (res) => { if (res.url().includes('/api/')) responses.push(res); };
  page.on('response', handler);
  try {
    await action();
    const start = Date.now();
    while (Date.now() - start < timeout) {
      for (const r of responses) {
        let p = r.url(); try { p = new URL(r.url()).pathname + new URL(r.url()).search; } catch {}
        if (predicate({ method: r.request().method(), status: r.status(), path: p, url: r.url() })) {
          let body = null; try { body = await r.text(); } catch {}
          return { response: { method: r.request().method(), status: r.status(), path: p, body: String(body || '').slice(0, 20000) }, responseTime: Date.now() - start };
        }
      }
      await page.waitForTimeout(150);
    }
  } finally { page.off('response', handler); }
  return { timeout: true, responses: responses.map((r) => { let p = r.url(); try { p = new URL(r.url()).pathname; } catch {} return `${r.request().method()} ${r.status()} ${p}`; }) };
}

module.exports = { ROOT, WT, BASE, db, launch, login, track, shot, modal, waitApi };
