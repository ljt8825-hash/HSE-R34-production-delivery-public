const { chromium } = require('F:/hse-production-acceleration-01/worktrees/business-integration-frontend-02/安全看板vben/node_modules/@playwright/test');
async function login(page, username, password) {
  await page.goto('http://127.0.0.1:5174/auth/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(2000);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  const action = page.locator('[name="captcha-action"]');
  const ab = await action.boundingBox();
  const wb = await action.evaluateHandle(el => el.parentElement).then(h => h.asElement().boundingBox());
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(ab.x + ab.width / 2 + ((wb.x + wb.width - ab.width / 2 - 2) - (ab.x + ab.width / 2)) * i / 15, ab.y + ab.height / 2, { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await page.locator('button').filter({ hasText: /^\s*登录\s*$/ }).first().click();
  await page.waitForFunction(() => !location.pathname.includes('/auth/login'), { timeout: 30000 });
  await page.waitForTimeout(2500);
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const logs = [];
  page.on('console', m => { if (m.type() === 'error') logs.push(`[console:error] ${m.text().slice(0,300)}`); });
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  await login(page, 'qa_admin', 'Hse@2026Test');
  await page.goto('http://127.0.0.1:5174/hazards/list', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(7000);
  console.log('URL=' + page.url());
  console.log('BODY=' + (await page.locator('body').innerText()).slice(0, 2200));
  console.log('BUTTONS=' + JSON.stringify(await page.locator('button').evaluateAll(els => els.filter(e => e.offsetWidth || e.offsetHeight).map(e => e.innerText.trim()).filter(Boolean))));
  await page.screenshot({ path: 'F:/hse-production-acceleration-01/deliveries/business-integration-frontend-02/logs/browser-e2e/probe-hazards-list.png', fullPage: true });
  const createBtn = page.locator('button').filter({ hasText: /^\s*新增\s*$/ }).first();
  console.log('CREATE_BTN=' + await createBtn.count() + ' visible=' + await createBtn.isVisible().catch(()=>false));
  if (await createBtn.count()) {
    await createBtn.click();
    await page.waitForTimeout(1200);
    const modal = page.locator('.n-modal, .n-card.n-modal').first();
    console.log('MODAL_COUNT=' + await page.locator('.n-modal').count());
    console.log('MODAL_TEXT=' + (await page.locator('body').innerText()).slice(-1800));
    console.log('MODAL_INPUTS=' + JSON.stringify(await page.locator('.n-modal input, .n-modal textarea').evaluateAll(els => els.map(e => ({tag:e.tagName, placeholder:e.placeholder, value:e.value, type:e.type, cls:e.className.slice(0,50)})))));
    await page.screenshot({ path: 'F:/hse-production-acceleration-01/deliveries/business-integration-frontend-02/logs/browser-e2e/probe-hazards-create-modal.png', fullPage: true });
  }
  console.log('LOGS=' + JSON.stringify(logs.slice(-10)));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
