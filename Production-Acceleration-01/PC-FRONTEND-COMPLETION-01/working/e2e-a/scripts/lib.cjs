'use strict';
/* Shared harness for PCFE module A real-browser E2E. Isolated env only. */
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const fs = require('node:fs');
const path = require('node:path');

const RUN_ID = 'PCFEA_20270102';
const BASE_DIR = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-a';
const LOG_DIR = `${BASE_DIR}/logs`;
const SHOT_DIR = `${BASE_DIR}/screenshots`;
fs.mkdirSync(LOG_DIR, { recursive: true });
fs.mkdirSync(SHOT_DIR, { recursive: true });

function ts() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

// ---------- DB helpers ----------
async function dbQuery(sql, params = []) {
  const c = await h.db();
  try {
    const r = await c.query(sql, params);
    return r.rows;
  } finally { await c.end(); }
}

async function countRows(table, where, params = []) {
  const rows = await dbQuery(`SELECT count(*)::int AS n FROM public.${table} ${where}`, params);
  return rows[0].n;
}

// ---------- UI helpers ----------
async function modalLocator(page) {
  await page.waitForTimeout(300);
  const m = page.locator('.n-modal, .n-dialog, [role="dialog"]').filter({ visible: true }).last();
  return m;
}

async function formItem(page, label) {
  const modal = await modalLocator(page);
  const item = modal.locator('.n-form-item', { has: page.locator(`.n-form-item-label:text-is("${label}"), .n-form-item-label:has-text("${label}")`) }).first();
  return item;
}

async function fillText(page, label, value) {
  const item = await formItem(page, label);
  const inp = item.locator('input, textarea').first();
  await inp.click();
  await inp.fill('');
  await inp.fill(value);
  return true;
}

async function fillByPlaceholder(page, placeholder, value) {
  const inp = page.locator(`input[placeholder="${placeholder}"], textarea[placeholder="${placeholder}"]`).first();
  await inp.waitFor({ timeout: 8000 });
  await inp.click();
  await inp.fill('');
  await inp.fill(value);
  return true;
}

async function openSelect(page, label) {
  const item = await formItem(page, label);
  const sel = item.locator('.n-base-selection').first();
  await sel.click();
  await page.waitForTimeout(400);
}

async function closeDrawer(page) {
  // close any open NDrawer/modal overlay: Escape then explicit close button if still present
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const drawer = page.locator('.n-drawer:visible').first();
  if (await drawer.count()) {
    const close = drawer.locator('.n-drawer__close-button, button[aria-label="close"]').first();
    if (await close.count()) { await close.click(); await page.waitForTimeout(500); }
  }
}

async function readSelectOptions(page) {
  return page.evaluate(() => [...document.querySelectorAll('.n-base-select-option')].filter(o => o.offsetParent !== null).map(o => (o.innerText || '').trim()));
}

async function chooseOptionByIndex(page, idx = 0) {
  const opts = page.locator('.n-base-select-option:visible');
  await opts.nth(idx).click();
  await page.waitForTimeout(200);
}

async function setSelect(page, label, optionText) {
  const item = await formItem(page, label);
  const sel = item.locator('.n-base-selection').first();
  await sel.click();
  await page.waitForTimeout(300);
  const opt = page.locator('.n-base-select-option:visible', { hasText: optionText }).first();
  await opt.waitFor({ timeout: 8000 });
  await opt.click();
  await page.waitForTimeout(200);
  return true;
}

async function setDatePicker(page, label, dateStr) {
  const item = await formItem(page, label);
  const inp = item.locator('input').first();
  await inp.click();
  await inp.fill('');
  await inp.fill(dateStr);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}

async function clickVisible(page, text, opts = {}) {
  const btn = page.locator(`button:has-text("${text}"):visible`).first();
  await btn.waitFor({ timeout: opts.timeout || 8000 });
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
}

async function readTableRows(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('tbody tr, .n-data-table-tbody tr, .n-table-tbody tr')];
    return rows.map((r) => (r.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  });
}

async function rowLocator(page, text) {
  return page.locator('tbody tr', { hasText: text }).first();
}

async function modalText(page) {
  const m = await modalLocator(page);
  return m.innerText().catch(() => '');
}

/**
 * Run an action that triggers an API call; retry on 429 (shared-IP concurrency limiter).
 * Returns the matched response object. Retries up to `retries`, sleeping 12-18s between.
 */
async function waitApiRetry(page, predicate, action, opts = {}) {
  const retries = opts.retries ?? 3;
  const timeout = opts.timeout ?? 20000;
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    last = await h.waitApi(page, predicate, action, timeout);
    const st = last.response?.status;
    if (st !== 429 && last.response) return last;
    if (attempt === retries) return last;
    const sleep = 12000 + Math.floor(Math.random() * 6000);
    console.log(`[lib] API 429, retry ${attempt + 1}/${retries} after ${sleep}ms`);
    await page.waitForTimeout(sleep);
  }
  return last;
}

/** Robust UI login (mirrors shared helper with explicit selectors + retries for flaky slider). */
async function robustLogin(page, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await page.goto(`${h.BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(2500);
      await page.locator('input[name="username"]').waitFor({ timeout: 20000 });
      await page.locator('input[name="username"]').fill('pcfe20270102a_admin');
      await page.locator('input[name="password"]').fill('[REDACTED_LOCAL_TEST_PASSWORD]');
      await page.waitForTimeout(400);
      const slider = page.locator('div[name="captcha-action"]').first();
      if (await slider.count()) {
        const sbox = await slider.boundingBox();
        const bar = await slider.locator('xpath=..').boundingBox();
        await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
        await page.mouse.down();
        const tx = bar.x + bar.width - 5;
        for (let i = 1; i <= 14; i += 1) { await page.mouse.move(sbox.x + sbox.width / 2 + ((tx - sbox.x - sbox.width / 2) * i) / 14, sbox.y + sbox.height / 2, { steps: 3 }); await page.waitForTimeout(60); }
        await page.mouse.up();
        await page.waitForTimeout(800);
      }
      await page.locator('button:has-text("登录")').first().click();
      await page.waitForURL((u) => !String(u).includes('/auth/login'), { timeout: 40000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(800);
      return page.url();
    } catch (e) {
      lastErr = e;
      console.log(`[lib] login attempt ${attempt} failed: ${String(e).slice(0, 120)}`);
      await page.waitForTimeout(5000);
    }
  }
  throw lastErr;
}

/** Login via Node fetch, return token (for read-only HTTP probes / bypass checks). */
async function fetchToken() {
  const r = await fetch('http://127.0.0.1:5800/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'pcfe20270102a_admin', password: '[REDACTED_LOCAL_TEST_PASSWORD]' }),
  });
  const j = await r.json();
  return j.data.token;
}

async function httpProbe(method, path, token, body) {
  const r = await fetch('http://127.0.0.1:5800' + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let text = '';
  try { text = await r.text(); } catch {}
  return { status: r.status, body: text.slice(0, 500) };
}

module.exports = {
  RUN_ID, BASE_DIR, LOG_DIR, SHOT_DIR, ts,
  h, dbQuery, countRows,
  modalLocator, formItem, fillText, fillByPlaceholder, setSelect, setDatePicker, clickVisible, readTableRows, modalText,
  rowLocator, openSelect, readSelectOptions, chooseOptionByIndex, robustLogin, closeDrawer, waitApiRetry, fetchToken, httpProbe,
};
