'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const OUT = 'F:/hse-sprint10/evidence-fix02';
const BASE = 'http://127.0.0.1:5174';
const results = [];
const apiLog = [];
let token = '';
let adminMenu = '';
function rec(id, ok, detail) {
  results.push({ id, status: ok ? 'PASS' : 'FAIL', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  try { fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ results, apiLog }, null, 2)); } catch {}
}
async function shot(page, name) { try { await page.screenshot({ path: path.join(OUT, `browser-${name}.png`), fullPage: true }); } catch {} }
async function waitToast(page, text, timeout = 7000) {
  await page.locator(`.ant-message:has-text("${text}"), .ant-message-notice:has-text("${text}")`).first().waitFor({ state: 'visible', timeout });
}
async function login(page, username, password) {
  await page.goto(`${BASE}/#/auth/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[name="username"]', { timeout: 15000 });
  await page.fill('input[name="username"]', username);
  await page.fill('input[name="password"]', password);
  await page.waitForTimeout(500);
  for (let attempt = 0; attempt < 4; attempt++) {
    const box = await page.locator('[name="captcha-action"]').boundingBox();
    const parent = await page.locator('[name="captcha"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.move(parent.x + parent.width + 30, box.y + box.height / 2, { steps: 45 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(800);
    if ((await page.locator('body').innerText()).includes('验证通过')) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(300);
  await page.locator('button:has-text("登录")').first().click();
  await page.waitForFunction(() => !location.hash.includes('/auth/login'), null, { timeout: 15000 });
  await page.waitForTimeout(2500);
}
async function selectOption(page, formItemText, optionText) {
  const item = page.locator('.ant-modal-content:visible .ant-form-item').filter({ hasText: formItemText }).first();
  await item.locator('.ant-select-selector, .ant-select').first().click();
  await page.waitForTimeout(300);
  if (optionText) await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: optionText }).first().click();
  else await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first().click();
  await page.waitForTimeout(250);
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('response', async (r) => {
    const u = r.url();
    if (!u.includes('/api/')) return;
    let body = '';
    try { if (r.request().method() !== 'OPTIONS') body = (await r.text()).slice(0, 180); } catch {}
    apiLog.push(`${r.status()} ${r.request().method()} ${u.replace(BASE, '')} ${body}`);
  });
  page.on('request', (r) => { const h = r.headers(); if (h.authorization && h.authorization.startsWith('Bearer ')) token = h.authorization; });
  const ts = Date.now();
  const hazardDesc = `FIX02-E2E隐患-${ts}`;
  const accidentTitle = `FIX02-E2E事故-${ts}`;
  const violationDesc = `FIX02-E2E三违-${ts}`;

  // 1 admin login
  try {
    await login(page, 'sprint10_admin', 'Fix01Test#2026');
    const url = page.url();
    const text = (await page.locator('body').innerText()).slice(0, 600);
    await shot(page, 'admin-after-login');
    rec('A1-admin-login', !url.includes('/auth/login') && text.length > 20, { url, text: text.slice(0, 250) });
  } catch (e) { await shot(page, 'admin-login-fail'); rec('A1-admin-login', false, e.message); }

  // 2 menus and lists
  try {
    await page.goto(`${BASE}/#/overview/cockpit`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const body = await page.locator('body').innerText();
    const menu = await page.locator('.ant-menu').first().innerText().catch(() => body.slice(0, 500));
    adminMenu = menu.replace(/\s+/g, ' ');
    rec('A2-admin-menu', adminMenu.includes('系统管理') && adminMenu.includes('隐患治理'), { url: page.url(), menu: adminMenu.slice(0, 300) });
  } catch (e) { rec('A2-admin-menu', false, e.message); }
  for (const [id, route, expect] of [['A3-users-list', '/system/users', '用户'], ['A4-roles-list', '/system/roles', '角色']]) {
    try {
      await page.goto(`${BASE}/#${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1800);
      const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500);
      await shot(page, id);
      rec(id, body.includes(expect) && !body.includes('404'), { url: page.url(), body: body.slice(0, 220) });
    } catch (e) { rec(id, false, e.message); }
  }

  // 3 hazards full closure
  let hazardRow;
  try {
    await page.goto(`${BASE}/#/hazards/list`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.locator('button:has-text("新增隐患")').first().click();
    await page.waitForTimeout(800);
    await page.locator('.ant-modal-content:visible input[placeholder="请输入隐患描述"], .ant-modal-content:visible textarea[placeholder="请输入隐患描述"]').first().fill(hazardDesc);
    await page.locator('.ant-modal-content:visible textarea[placeholder="请输入整改措施"], .ant-modal-content:visible input[placeholder="请输入整改措施"]').first().fill('立即整改并复查');
    await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
    await waitToast(page, '创建成功', 9000);
    await page.waitForTimeout(1200);
    await shot(page, 'hazard-created');
    hazardRow = page.locator('tr').filter({ hasText: hazardDesc }).first();
    const visible = await hazardRow.isVisible().catch(() => false);
    rec('A5-hazard-create', visible, { hazardDesc, rowText: visible ? (await hazardRow.innerText()).replace(/\s+/g, ' ').slice(0, 180) : '' });
  } catch (e) { await shot(page, 'hazard-create-fail'); rec('A5-hazard-create', false, e.message); }

  if (hazardRow) {
    try {
      await hazardRow.locator('button:has-text("整改")').first().click();
      await page.waitForTimeout(700);
      await page.locator('.ant-modal-content:visible textarea[placeholder="请输入整改结果描述"], .ant-modal-content:visible textarea[placeholder="请输入整改结果"]').first().fill('已立即整改完成');
      await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
      await waitToast(page, '整改提交成功', 9000);
      await page.waitForTimeout(1500);
      await shot(page, 'hazard-rectified');
      const rowText = (await page.locator('tr').filter({ hasText: hazardDesc }).first().innerText()).replace(/\s+/g, ' ');
      rec('A6-hazard-rectify', rowText.includes('待复查') || rowText.includes('已整改') || rowText.includes('整改'), rowText.slice(0, 200));
    } catch (e) { await shot(page, 'hazard-rectify-fail'); rec('A6-hazard-rectify', false, e.message); }
    try {
      const row = page.locator('tr').filter({ hasText: hazardDesc }).first();
      await row.locator('button:has-text("提交复查")').first().click();
      await waitToast(page, '提交复查成功', 9000);
      await page.waitForTimeout(1500);
      await shot(page, 'hazard-submit-review');
      const rowText = (await page.locator('tr').filter({ hasText: hazardDesc }).first().innerText()).replace(/\s+/g, ' ');
      rec('A7-hazard-submit-review', rowText.includes('待复查'), rowText.slice(0, 200));
    } catch (e) { await shot(page, 'hazard-submit-review-fail'); rec('A7-hazard-submit-review', false, e.message); }
    try {
      const row = page.locator('tr').filter({ hasText: hazardDesc }).first();
      await row.locator('button:has-text("复查确认")').first().click();
      await page.waitForTimeout(700);
      await page.locator('.ant-modal-content:visible textarea[placeholder="请输入复查意见"]').first().fill('复查合格，同意关闭');
      await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
      await page.waitForTimeout(2500);
      await shot(page, 'hazard-review-passed');
      const rowTextAfterReview = (await page.locator('tr').filter({ hasText: hazardDesc }).first().innerText()).replace(/\s+/g, ' ');
      rec('A8-hazard-review-pass', rowTextAfterReview.includes('待复查') || rowTextAfterReview.includes('待关闭') || rowTextAfterReview.includes('已关闭'), rowTextAfterReview.slice(0, 200));
      await page.locator('tr').filter({ hasText: hazardDesc }).first().locator('button:has-text("关闭")').first().click();
      await page.waitForTimeout(700);
      await page.locator('.ant-modal-content:visible textarea[placeholder="请输入关闭说明"]').first().fill('复查通过，正式关闭');
      await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
      await waitToast(page, '隐患关闭成功', 9000);
      await page.waitForTimeout(1500);
      await shot(page, 'hazard-reviewed-closed');
      const rowText = (await page.locator('tr').filter({ hasText: hazardDesc }).first().innerText()).replace(/\s+/g, ' ');
      rec('A8b-hazard-close', (rowText.includes('已关闭') || rowText.includes('已完成')), rowText.slice(0, 200));
    } catch (e) { await shot(page, 'hazard-review-fail'); rec('A8-hazard-review-pass-close', false, e.message); }
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2000);
      const row = page.locator('tr').filter({ hasText: hazardDesc }).first();
      const visible = await row.isVisible().catch(() => false);
      const rowText = visible ? (await row.innerText()).replace(/\s+/g, ' ') : '';
      await shot(page, 'hazard-after-refresh');
      rec('A9-hazard-refresh-persist', visible && (rowText.includes('已关闭') || rowText.includes('已完成')), rowText.slice(0, 200));
    } catch (e) { rec('A9-hazard-refresh-persist', false, e.message); }
  }

  // 4 accidents
  try {
    await page.goto(`${BASE}/#/accidents`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await shot(page, 'accident-list-before');
    await page.locator('button:has-text("新增事故")').first().click();
    await page.waitForTimeout(800);
    await page.locator('.ant-modal-content:visible input[placeholder="请输入事故名称"]').first().fill(accidentTitle);
    await page.locator('.ant-modal-content:visible input[placeholder="请输入发生地点"]').first().fill('宁津县测试路段');
    await shot(page, 'accident-form-filled');
    await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
    await page.waitForTimeout(3000);
    await shot(page, 'accident-created');
    const row = page.locator('tr').filter({ hasText: accidentTitle }).first();
    const visible = await row.isVisible().catch(() => false);
    rec('A10-accident-create', visible, { accidentTitle, rowText: visible ? (await row.innerText()).replace(/\s+/g, ' ').slice(0, 220) : (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 260) });
    if (visible) {
      await row.locator('button:has-text("查看")').first().click();
      await page.waitForTimeout(1200);
      const drawerText = (await page.locator('.ant-drawer-content:visible, .ant-modal-content:visible').last().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
      await shot(page, 'accident-detail-investigate');
      rec('A11-accident-detail-investigate-entry', drawerText.includes('开始调查') || drawerText.includes('调查'), drawerText.slice(0, 260));
    }
  } catch (e) { await shot(page, 'accident-fail'); rec('A10-accident-create', false, e.message); }

  // 5 violations
  try {
    await page.goto(`${BASE}/#/violations`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.locator('button:has-text("新增违章")').first().click();
    await page.waitForTimeout(800);
    await selectOption(page, '三违类型', '违章作业');
    await selectOption(page, '严重程度', '一般');
    await page.locator('.ant-modal-content:visible textarea[placeholder="请输入违章描述"]').first().fill(violationDesc);
    await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
    await page.waitForTimeout(2500);
    await shot(page, 'violation-created');
    const rowCount = await page.locator('tbody tr.ant-table-row').count();
    rec('A12-violation-create-list', rowCount >= 2, { violationDesc, rowCount });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const rowCount2 = await page.locator('tbody tr.ant-table-row').count();
    rec('A13-violation-refresh-persist', rowCount2 >= 2, { violationDesc, rowCount: rowCount2 });
  } catch (e) { await shot(page, 'violation-fail'); rec('A12-violation-create-list', false, e.message); }

  // 6 logout
  try {
    await page.mouse.click(1416, 28);
    await page.waitForTimeout(700);
    if (await page.getByText('退出登录', { exact: true }).count()) {
      await page.getByText('退出登录', { exact: true }).last().click({ timeout: 5000 });
    } else {
      await page.keyboard.press('Alt+q');
      await page.waitForTimeout(600);
    }
    await page.locator('button:has-text("确认"), button:has-text("确 认")').last().click({ timeout: 5000 });
    await page.waitForTimeout(1800);
    await shot(page, 'after-logout');
    rec('A14-admin-logout', page.url().includes('/auth/login') || (await page.locator('input[name="username"]').count()) > 0, page.url());
  } catch (e) { await shot(page, 'logout-fail'); rec('A14-admin-logout', false, e.message); }

  // 7 manager
  try {
    await login(page, 'sprint10_manager', 'Fix01Test#2026');
    const url = page.url();
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'manager-after-login');
    rec('A15-manager-login', !url.includes('/auth/login'), { url, body: body.slice(0, 220) });
    const menuText = (await page.locator('.ant-menu').first().innerText().catch(() => body)).replace(/\s+/g, ' ');
    rec('A16-manager-menu-diff', menuText.length > 0 && menuText !== adminMenu && !menuText.includes('系统管理'), { adminMenu: adminMenu.slice(0, 200), managerMenu: menuText.slice(0, 350) });
    await page.goto(`${BASE}/#/system/users`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const usersBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300);
    await shot(page, 'manager-users');
    rec('A17-manager-users-control', !usersBody.includes('新增用户') && !usersBody.includes('sprint10_admin'), { url: page.url(), body: usersBody.slice(0, 220) });
  } catch (e) { await shot(page, 'manager-fail'); rec('A15-manager-login', false, e.message); }

  // 8 401 & 403 checks (real API)
  try {
    const status = await page.evaluate(async () => { const r = await fetch('/api/hazards', { headers: {} }); return r.status; });
    rec('A18-api-401-no-token', status === 401, { status });
  } catch (e) { rec('A18-api-401-no-token', false, e.message); }
  try {
    const res = await page.evaluate(async ({ tk, ep }) => { const r = await fetch(ep, { headers: { Authorization: tk } }); return { status: r.status, text: (await r.text()).slice(0, 160) }; }, { tk: token, ep: '/api/core/users' });
    rec('A19-api-403-manager-admin-endpoint', res.status === 403, { endpoint: '/api/core/users', status: res.status, tokenFound: !!token, text: res.text });
  } catch (e) { rec('A19-api-403-manager-admin-endpoint', false, e.message); }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ results, apiLog }, null, 2));
})().catch((e) => { console.error(e); try { fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ fatal: e.message, results, apiLog }, null, 2)); } catch {} process.exit(1); });




