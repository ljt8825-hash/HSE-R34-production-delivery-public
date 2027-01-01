const { chromium } = require('F:/hse-production-acceleration-01/worktrees/business-integration-frontend-02/安全看板vben/node_modules/@playwright/test');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const logs = [];
  page.on('console', m => logs.push(`[console:${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  await page.goto('http://127.0.0.1:5174/auth/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(5000);
  console.log('URL=' + page.url());
  console.log('TITLE=' + await page.title());
  console.log('BODY_TEXT=' + (await page.locator('body').innerText()).slice(0, 1200));
  console.log('INPUTS=' + JSON.stringify(await page.locator('input').evaluateAll(els => els.map(e => ({ type: e.type, name: e.name, placeholder: e.placeholder, id: e.id, value: e.value })))));
  console.log('BUTTONS=' + JSON.stringify(await page.locator('button').allTextContents()));
  console.log('CAPTCHA=' + JSON.stringify(await page.locator('[name="captcha-action"]').evaluateAll(els => els.map(e => ({ tag: e.tagName, cls: e.className, rect: e.getBoundingClientRect().toJSON() })))));
  await page.screenshot({ path: 'F:/hse-production-acceleration-01/deliveries/business-integration-frontend-02/logs/browser-e2e/probe-login.png', fullPage: true });
  console.log('LOGS=' + JSON.stringify(logs.slice(-15)));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
