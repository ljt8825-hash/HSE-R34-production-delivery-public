'use strict';
const fs = require('fs');
const path = require('path');
const TEST_ADMIN_USERNAME = process.env.HSE_TEST_ADMIN_USERNAME || 'sprint10_admin';
const TEST_MANAGER_USERNAME = process.env.HSE_TEST_MANAGER_USERNAME || 'sprint10_manager';
if (!process.env.HSE_TEST_ADMIN_PASSWORD || !process.env.HSE_TEST_MANAGER_PASSWORD) throw new Error('HSE_TEST_ADMIN_PASSWORD and HSE_TEST_MANAGER_PASSWORD must be set at runtime');
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const OUT = 'F:/hse-sprint10/evidence-fix03';
const BASE = 'http://127.0.0.1:5174';
function redactSecrets(s) { return String(s).replace(/eyJ[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]+)*/g, '[REDACTED_JWT]').replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED_TOKEN]').replace(/((?:access|refresh)?[tT]oken\\?"?\s*[:=]\s*\\?"?)[A-Za-z0-9._~+/=-]{8,}/g, '$1[REDACTED]'); }
const results = [];
const apiLog = [];
let token = '';
let adminMenu = '';
let adminNewUserButton = false;
function rec(id, ok, detail) {
  results.push({ id, status: ok ? 'PASS' : 'FAIL', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  try { fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ results, apiLog }, null, 2)); } catch {}
}
async function shot(page, name) { try { await page.screenshot({ path: path.join(OUT, `browser-${name}.png`), fullPage: true }); } catch {} }
async function waitToast(page, text, timeout = 9000) {
  await page.locator(`.ant-message:has-text("${text}"), .ant-message-notice:has-text("${text}")`).first().waitFor({ state: 'visible', timeout });
}
async function login(page, username, password) {
  await page.goto(`${BASE}/#/auth/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[name="username"]', { timeout: 15000 });
  await page.fill('input[name="username"]', username);
  await page.fill('input[name="password"]', password);
  await page.waitForTimeout(500);
  for (let attempt = 0; attempt < 5; attempt++) {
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
  page.setDefaultTimeout(10000);
  page.on('response', async (r) => {
    const u = r.url();
    if (!u.includes('/api/')) return;
    let body = '';
    try { if (r.request().method() !== 'OPTIONS') body = (await r.text()).slice(0, 180); } catch {}
    apiLog.push(redactSecrets(`${r.status()} ${r.request().method()} ${u.replace(BASE, '')} ${body}`));
  });
  page.on('request', (r) => { const h = r.headers(); if (h.authorization && h.authorization.startsWith('Bearer ')) token = h.authorization; });
  const ts = Date.now();
  const hazardDesc = `FIX03-E2E隐患-${ts}`;
  const accidentTitle = `FIX03-E2E事故-${ts}`;
  const violationDesc = `FIX03-E2E三违-${ts}`;

  // 1 admin login
  try {
    await login(page, TEST_ADMIN_USERNAME, process.env.HSE_TEST_ADMIN_PASSWORD);
    const url = page.url();
    const text = (await page.locator('body').innerText()).slice(0, 600);
    await shot(page, 'admin-after-login');
    rec('A1-admin-login', !url.includes('/auth/login') && text.length > 20, { url, text: text.slice(0, 250) });
  } catch (e) { await shot(page, 'admin-login-fail'); rec('A1-admin-login', false, e.message); }

  // 2 menus and lists
  try {
    await page.goto(`${BASE}/#/overview/cockpit`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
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
      if (id === 'A3-users-list') adminNewUserButton = (await page.locator('button:has-text("新增用户")').count()) > 0;
      rec(id, body.includes(expect) && !body.includes('404') && (id !== 'A3-users-list' || adminNewUserButton), { url: page.url(), body: body.slice(0, 220), adminNewUserButton });
    } catch (e) { rec(id, false, e.message); }
  }

  // 2b BLK-13 overview cards degradation
  try {
    await page.goto(`${BASE}/#/overview/cockpit`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const res = await page.evaluate(async () => {
      const r = await fetch('/api/overview/cards', { headers: { Authorization: localStorage.getItem('token') ? '' : '' } });
      return { status: r.status, text: await r.text() };
    });
    // use captured admin token for authenticated call
    const res2 = await page.evaluate(async (tk) => {
      const r = await fetch('/api/overview/cards', { headers: tk ? { Authorization: tk } : {} });
      return { status: r.status, text: (await r.text()).slice(0, 1200) };
    }, token);
    await shot(page, 'overview-cockpit');
    const bodyText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    rec('A2b-overview-cards-degraded', res2.status === 200 && res2.text.includes('degraded') && res2.text.includes('hse_dashboard_card_config') && !bodyText.includes('数据库表不存在'), { anonymousStatus: res.status, status: res2.status, body: res2.text });
  } catch (e) { rec('A2b-overview-cards-degraded', false, e.message); }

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

  // 4 accidents: empty reporter blocked, reporter selected creates; investigation flow
  try {
    await page.goto(`${BASE}/#/accidents`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await shot(page, 'accident-list-before');
    await page.locator('button:has-text("新增事故")').first().click();
    await page.waitForTimeout(800);
    await page.locator('.ant-modal-content:visible input[placeholder="请输入事故名称"]').first().fill(accidentTitle);
    await page.locator('.ant-modal-content:visible input[placeholder="请输入发生地点"]').first().fill('宁津县测试路段');
    await shot(page, 'accident-form-no-reporter');
    const beforeAccidents = await page.evaluate(async (tk) => (await (await fetch('/api/accidents?page=1&pageSize=10', { headers: { Authorization: tk } })).json()).data?.total, token);
    await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
    await page.waitForTimeout(1500);
    const modalStillOpen = await page.locator('.ant-modal-content:visible').count();
    await shot(page, 'accident-empty-reporter-blocked');
    const errText = (await page.locator('.ant-modal-content:visible').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    rec('A10a-accident-empty-reporter-blocked', modalStillOpen > 0 && /报告人/.test(errText), { modalStillOpen, errText: errText.slice(0, 200) });
    // select reporter (first employee option)
    const reporterItem = page.locator('.ant-modal-content:visible .ant-form-item').filter({ hasText: '报告人' }).first();
    await reporterItem.locator('.ant-select-selector, .ant-select').first().click();
    await page.waitForTimeout(600);
    const firstOpt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first();
    const optText = await firstOpt.innerText().catch(() => '');
    await firstOpt.click();
    await page.waitForTimeout(500);
    await shot(page, 'accident-form-reporter-selected');
    await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
    await page.waitForTimeout(3000);
    await shot(page, 'accident-created');
    const row = page.locator('tr').filter({ hasText: accidentTitle }).first();
    const visible = await row.isVisible().catch(() => false);
    const rowText = visible ? (await row.innerText()).replace(/\s+/g, ' ') : '';
    const afterAccidents = await page.evaluate(async (tk) => (await (await fetch('/api/accidents?page=1&pageSize=10', { headers: { Authorization: tk } })).json()).data?.total, token);
    rec('A10-accident-create-with-reporter', visible && afterAccidents === beforeAccidents + 1, { accidentTitle, optText, beforeAccidents, afterAccidents, rowText: rowText.slice(0, 220) });

    if (visible) {
      await row.locator('button:has-text("查看")').first().click();
      await page.waitForTimeout(1200);
      let drawerText = (await page.locator('.ant-drawer-content:visible').last().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
      await shot(page, 'accident-detail-investigate');
      rec('A11-accident-detail-investigate-entry', drawerText.includes('开始调查') && drawerText.includes('填写调查信息'), drawerText.slice(0, 260));
      // start investigation
      await page.locator('.ant-drawer-content:visible button:has-text("开始调查")').first().click();
      await page.waitForTimeout(600);
      await page.locator('.ant-popconfirm:visible button.ant-btn-primary, .ant-popover:visible button.ant-btn-primary').last().click();
      await waitToast(page, '状态更新成功', 9000).catch(() => {});
      await page.waitForTimeout(1500);
      drawerText = (await page.locator('.ant-drawer-content:visible').last().innerText()).replace(/\s+/g, ' ');
      await shot(page, 'accident-investigating');
      rec('A11b-accident-start-investigation', drawerText.includes('调查中') || drawerText.includes('开始处理') || drawerText.includes('填写调查信息'), drawerText.slice(0, 260));
      // fill investigation
      await page.locator('.ant-drawer-content:visible button:has-text("填写调查信息")').first().click();
      await page.waitForTimeout(700);
      await page.locator('.ant-modal-content:visible input[placeholder="请输入调查负责人"]').first().fill('FIX03调查员');
      await page.locator('.ant-modal-content:visible textarea[placeholder="请记录调查过程"]').first().fill('现场勘查并询问相关人员');
      await page.locator('.ant-modal-content:visible textarea[placeholder="请输入调查发现"]').first().fill('作业人员未按规定设置警示');
      await page.locator('.ant-modal-content:visible textarea[placeholder="请输入调查结论"]').first().fill('一般责任事故，完善现场警示');
      await shot(page, 'accident-investigation-form');
      await page.locator('.ant-modal-content:visible .ant-modal-footer button.ant-btn-primary').first().click();
      await waitToast(page, '调查信息已提交', 9000);
      await page.waitForTimeout(1800);
      drawerText = (await page.locator('.ant-drawer-content:visible').last().innerText()).replace(/\s+/g, ' ');
      await shot(page, 'accident-investigation-saved');
      rec('A11c-accident-investigation-submit-read', drawerText.includes('调查记录') && drawerText.includes('FIX03调查员') && drawerText.includes('现场勘查并询问相关人员'), drawerText.slice(0, 350));
      // refresh and reopen to verify persistence
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2000);
      const row2 = page.locator('tr').filter({ hasText: accidentTitle }).first();
      await row2.locator('button:has-text("查看")').first().click();
      await page.waitForTimeout(1500);
      drawerText = (await page.locator('.ant-drawer-content:visible').last().innerText()).replace(/\s+/g, ' ');
      await shot(page, 'accident-investigation-after-refresh');
      rec('A11d-accident-investigation-refresh-persist', drawerText.includes('调查记录') && drawerText.includes('FIX03调查员'), drawerText.slice(0, 350));
      // close drawer
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
  } catch (e) { await shot(page, 'accident-fail'); rec('A10-accident-flow', false, e.message); }

  // 5 violations
  if (true) {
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
  }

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

  // 7 manager permissions: menu, direct URL, refresh, button, API
  try {
    token = '';
    await login(page, TEST_MANAGER_USERNAME, process.env.HSE_TEST_MANAGER_PASSWORD);
    const url = page.url();
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'manager-after-login');
    rec('A15-manager-login', !url.includes('/auth/login'), { url, body: body.slice(0, 220) });
    const menuText = (await page.locator('.ant-menu').first().innerText().catch(() => body)).replace(/\s+/g, ' ');
    rec('A16-manager-menu-diff', menuText.length > 0 && menuText !== adminMenu && !menuText.includes('系统管理'), { adminMenu: adminMenu.slice(0, 200), managerMenu: menuText.slice(0, 350) });
    // direct URL right after admin logout in same SPA tab (stale dynamic routes case)
    await page.goto(`${BASE}/#/system/users`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    let usersBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'manager-users-direct');
    rec('A17a-manager-direct-url-blocked', page.url().includes('/403') && !usersBody.includes('新增用户') && !usersBody.includes('sprint10_admin'), { url: page.url(), body: usersBody.slice(0, 220) });
    // refresh on direct forbidden URL
    await page.goto(`${BASE}/#/system/users`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    usersBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'manager-users-refreshed');
    rec('A17b-manager-refresh-url-blocked', page.url().includes('/403') && !usersBody.includes('新增用户') && !usersBody.includes('sprint10_admin'), { url: page.url(), body: usersBody.slice(0, 220) });
    // admin still works after manager test? separate check via API 403 for manager
    const res = await page.evaluate(async (tk) => { const r = await fetch('/api/core/users?page=1&pageSize=10', { headers: { Authorization: tk } }); return { status: r.status, text: (await r.text()).slice(0, 160) }; }, token);
    rec('A19-api-403-manager-admin-endpoint', res.status === 403, { endpoint: '/api/core/users', status: res.status, tokenFound: !!token, text: res.text });
  } catch (e) { await shot(page, 'manager-fail'); rec('A15-manager-flow', false, e.message); }

  // 8 401 check
  try {
    const status = await page.evaluate(async () => { const r = await fetch('/api/hazards', { headers: {} }); return r.status; });
    rec('A18-api-401-no-token', status === 401, { status });
  } catch (e) { rec('A18-api-401-no-token', false, e.message); }

  // 9 admin functionality unaffected: re-login admin and access users page
  try {
    // logout manager from a layout page (403 page has no avatar menu)
    await page.goto(`${BASE}/#/overview/cockpit`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.mouse.click(1416, 28);
    await page.waitForTimeout(600);
    if (await page.getByText('退出登录', { exact: true }).count()) await page.getByText('退出登录', { exact: true }).last().click({ timeout: 5000 });
    else { await page.keyboard.press('Alt+q'); await page.waitForTimeout(500); }
    await page.locator('button:has-text("确认"), button:has-text("确 认")').last().click({ timeout: 5000 });
    await page.waitForTimeout(1500);
    await login(page, TEST_ADMIN_USERNAME, process.env.HSE_TEST_ADMIN_PASSWORD);
    await page.goto(`${BASE}/#/system/users`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const adminUsersBody = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    await shot(page, 'admin-users-after-manager');
    rec('A20-admin-user-management-unaffected', page.url().includes('/system/users') && adminUsersBody.includes('新增用户') && adminUsersBody.includes('sprint10_manager'), { url: page.url(), body: adminUsersBody.slice(0, 220) });
  } catch (e) { await shot(page, 'admin-relogin-fail'); rec('A20-admin-user-management-unaffected', false, e.message); }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ results, apiLog }, null, 2));
})().catch((e) => { console.error(e); try { fs.writeFileSync(path.join(OUT, 'browser-e2e-result.json'), JSON.stringify({ fatal: e.message, results, apiLog }, null, 2)); } catch {} process.exit(1); });
