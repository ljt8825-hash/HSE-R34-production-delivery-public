'use strict';
// Shared browser/DB helpers for PCFEB E2E module B. Isolated test_pcfe_01 only.
const fs = require('node:fs');
const path = require('node:path');
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');

const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b';
const RUN_ID = 'PCFEB_20270102';

function ts() { return String(Date.now()).slice(-6); }
function prefix(name) { return `${RUN_ID}-${name}-${ts()}`; }

// ---------- DB ----------
async function q(sql, params = []) {
  const c = await H.db();
  try { const r = await c.query(sql, params); return r.rows; } finally { await c.end(); }
}
async function count(table, where = '', params = []) {
  const w = where ? `WHERE ${where}` : '';
  const rows = await q(`SELECT count(*)::int AS n FROM public.${table} ${w}`, params);
  return rows[0].n;
}
async function findLike(table, col, like) {
  return q(`SELECT * FROM public.${table} WHERE ${col} ILIKE $1 ORDER BY id DESC LIMIT 5`, [like]);
}

// ---------- Browser UI utils ----------
async function visibleModals(page) {
  return page.locator('.n-modal').filter({ visible: true });
}

async function getModal(page) {
  const m = await visibleModals(page);
  const n = await m.count();
  if (!n) throw new Error('no visible modal');
  // prefer the modal that actually contains buttons (footer), not a transient popover
  for (let i = n - 1; i >= 0; i -= 1) {
    const cand = m.nth(i);
    if (await cand.locator('button').count()) return cand;
  }
  return m.nth(n - 1);
}

function labelText(item) {
  return item.locator('.n-form-item-label, label').innerText().catch(() => '');
}

/** Fill a plain text/textarea input inside a form item whose label matches. */
async function fillLabelInput(modal, label, value, opts = {}) {
  const items = modal.locator('.n-form-item');
  const cnt = await items.count();
  for (let i = 0; i < cnt; i += 1) {
    const it = items.nth(i);
    const lbl = (await labelText(it)).replace(/\s+/g, ' ').trim();
    if (lbl.includes(label)) {
      const input = it.locator(opts.password ? 'input[type=password]' : 'input:not([type=password]):not([type=number])').first();
      const ta = it.locator('textarea').first();
      if (await ta.count()) { await ta.fill(value); return 'textarea'; }
      if (await input.count()) { await input.fill(value); return 'input'; }
      throw new Error(`label ${label}: no input found`);
    }
  }
  throw new Error(`label not found: ${label}`);
}

/** Open a NSelect inside a form item and click option by label text. */
async function selectByLabel(page, modal, label, optionText) {
  const items = modal.locator('.n-form-item');
  const cnt = await items.count();
  let sel = null;
  for (let i = 0; i < cnt; i += 1) {
    const it = items.nth(i);
    const lbl = (await labelText(it)).replace(/\s+/g, ' ').trim();
    if (lbl.includes(label)) { sel = it.locator('.n-base-selection, .n-select').first(); break; }
  }
  if (!sel) throw new Error(`select label not found: ${label}`);
  await sel.click();
  await pageWait(300);
  const opt = page.locator(`.n-base-select-option:has-text("${optionText}"), .n-tree-select-option:has-text("${optionText}")`).filter({ visible: true }).first();
  if (!(await opt.count())) throw new Error(`option not found: ${optionText}`);
  await opt.click();
  await pageWait(200);
}

async function pageWait(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Click modal footer button. Resolves the visible modal first, then matches footer label. */
async function clickModalFooter(page, text) {
  const want = text || '保存';
  const labels = ['保存', '确定', '提交', '确认'];
  const modal = await getModal(page);
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    for (const c of [want, ...labels]) {
      const bt = modal.locator(`button:has-text("${c}")`).filter({ visible: true });
      const n = await bt.count();
      for (let i = 0; i < n; i += 1) {
        const b = bt.nth(i);
        const t = (await b.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        if (labels.includes(t) || t === want) { await b.click(); return true; }
      }
    }
    await pageWait(300);
  }
  const all = await modal.locator('button').allInnerTexts().catch(() => []);
  throw new Error(`footer button not found: ${want}; modal buttons=${JSON.stringify(all.slice(0, 20))}`);
}

async function clickToolbarButton(page, text) {
  const deadline = Date.now() + 10000;
  let last = [];
  while (Date.now() < deadline) {
    const btns = page.locator('button').filter({ visible: true });
    const n = await btns.count();
    for (let i = 0; i < n; i += 1) {
      const b = btns.nth(i);
      const t = (await b.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      const a = (await b.getAttribute('aria-label').catch(() => '')) || '';
      if (t === text || t.startsWith(text) || a === text) { await b.click(); return true; }
    }
    last = await btns.allInnerTexts().catch(() => []);
    await pageWait(500);
  }
  throw new Error(`toolbar button not found: ${text}; buttons=${JSON.stringify(last.slice(0, 20))}`);
}

/** Read visible toast/message text. */
async function readToast(page) {
  await pageWait(400);
  const msgs = await page.locator('.n-message, .n-notification').filter({ visible: true }).allInnerTexts().catch(() => []);
  return msgs.map((m) => m.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

async function shot(page, name) {
  fs.mkdirSync(`${OUT}/screenshots/${RUN_ID}`, { recursive: true });
  await H.shot(page, `${OUT}/screenshots/${RUN_ID}/${name}.jpg`);
}

/** Resilient real login: up to `retries` attempts, poll URL leave /auth/login. */
async function resilientLogin(page, opts = {}) {
  const user = opts.user || process.env.PCFE_USER || 'pcfe20270102a_admin';
  const pass = opts.pass || process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
  const retries = opts.retries || 3;
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await page.goto(`${H.BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await pageWait(3000);
      await page.locator('input').first().waitFor({ timeout: 30000 });
      await page.locator('input').first().fill(user);
      await page.locator('input[type="password"]').fill(pass);
      await pageWait(500);
      const slider = page.locator('div[name="captcha-action"]').first();
      if (await slider.count()) {
        const h = await slider.boundingBox();
        const bar = await slider.locator('xpath=..').boundingBox();
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await page.mouse.down();
        const tx = bar.x + bar.width - 5;
        for (let i = 1; i <= 14; i += 1) { await page.mouse.move(h.x + h.width / 2 + ((tx - h.x - h.width / 2) * i) / 14, h.y + h.height / 2, { steps: 3 }); await pageWait(60); }
        await page.mouse.up();
        await pageWait(800);
      }
      await page.locator('button:has-text("登录")').first().click();
      const start = Date.now();
      while (Date.now() - start < 60000) {
        await pageWait(700);
        if (!page.url().includes('/auth/login')) break;
      }
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await pageWait(1000);
      if (!page.url().includes('/auth/login')) return page.url();
      lastErr = 'still on login after submit';
    } catch (e) { lastErr = String(e.message || e).slice(0, 200); }
    await shot(page, `login-retry-${attempt}`);
    if (attempt < retries) await pageWait(15000);
  }
  throw new Error(`resilientLogin failed after ${retries} attempts: ${lastErr}`);
}

module.exports = { H, OUT, RUN_ID, ts, prefix, q, count, findLike, waitApi: H.waitApi,
  visibleModals, getModal, fillLabelInput, selectByLabel, pageWait,
  clickModalFooter, clickToolbarButton, readToast, shot, resilientLogin };
