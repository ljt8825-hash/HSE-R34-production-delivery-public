const { chromium } = require('F:/hse-production-acceleration-01/worktrees/business-integration-frontend-02/安全看板vben/node_modules/@playwright/test');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const reqs = [];
  page.on('request', r => { if (r.url().includes('/api/')) reqs.push(`${r.method()} ${r.url()}`); });
  page.on('response', r => { if (r.url().includes('/api/')) reqs.push(`<- ${r.status()} ${r.request().method()} ${r.url()}`); });
  await page.goto('http://127.0.0.1:5174/auth/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(2500);
  await page.locator('input[name="username"]').fill('qa_admin');
  await page.locator('input[name="password"]').fill('Hse@2026Test');
  const action = page.locator('[name="captcha-action"]');
  const ab = await action.boundingBox();
  const wrap = await action.evaluateHandle(el => el.parentElement);
  const wb = await wrap.asElement().boundingBox();
  console.log('ACTION=' + JSON.stringify(ab) + ' WRAP=' + JSON.stringify(wb));
  if (ab && wb) {
    await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.mouse.down();
    const target = wb.x + wb.width - ab.width / 2 - 2;
    for (let i = 1; i <= 12; i++) await page.mouse.move(ab.x + ab.width / 2 + ((target - (ab.x + ab.width / 2)) * i) / 12, ab.y + ab.height / 2, { steps: 2 });
    await page.mouse.up();
  }
  await page.waitForTimeout(1000);
  console.log('AFTER_CAPTCHA=' + (await page.locator('body').innerText()).split('\n').filter(x => x.includes('验证') || x.includes('成功')).join('|'));
  await page.locator('button:has-text("登录")').first().click();
  await page.waitForTimeout(5000);
  console.log('URL_AFTER_LOGIN=' + page.url());
  console.log('TOKEN_PRESENT=' + await page.evaluate(() => !!(localStorage.getItem('vben-access') || localStorage.getItem('accessToken') || JSON.stringify(localStorage).includes('token'))));
  console.log('LS_KEYS=' + await page.evaluate(() => Object.keys(localStorage).join(',')));
  await page.goto('http://127.0.0.1:5174/hazards/list', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(8000);
  console.log('URL_HAZARDS=' + page.url());
  console.log('BODY_HAZARDS=' + (await page.locator('body').innerText()).slice(0, 1600));
  console.log('REQS=' + JSON.stringify(reqs.slice(-35)));
  await page.screenshot({ path: 'F:/hse-production-acceleration-01/deliveries/business-integration-frontend-02/logs/browser-e2e/probe-hazards.png', fullPage: true });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
