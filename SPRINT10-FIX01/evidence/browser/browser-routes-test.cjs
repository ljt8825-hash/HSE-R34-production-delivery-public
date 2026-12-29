'use strict';
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
async function login(page, user, pass) {
  await page.goto('http://127.0.0.1:5173/#/auth/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  await page.fill('input[name="username"]', user);
  await page.fill('input[name="password"]', pass);
  const box = await page.locator('[name="captcha-action"]').boundingBox();
  const parent = await page.locator('[name="captcha"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(parent.x + parent.width + 20, box.y + box.height / 2, { steps: 15 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  await page.locator('button:has-text("登录")').first().click();
  await page.waitForTimeout(5000);
}
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const api = [];
  page.on('response', (r) => { if (r.url().includes('/api/')) api.push(`${r.status()} ${r.request().method()} ${r.url().replace('http://127.0.0.1:5173','')}`); });
  await login(page, 'sprint10_admin', 'Fix01Test#2026');
  console.log('AFTER_LOGIN', page.url(), (await page.locator('body').innerText()).slice(0, 500));
  for (const route of ['/overview/cockpit', '/hazards/list', '/accidents', '/site/violation', '/system/users', '/system/roles']) {
    await page.goto('http://127.0.0.1:5173/#' + route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400);
    console.log('ROUTE', route, '=>', text);
  }
  console.log('API_LAST', api.slice(-30).join('\n'));
  await page.screenshot({ path: 'F:/hse-sprint10/evidence-fix01/browser-routes.png', fullPage: false });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });