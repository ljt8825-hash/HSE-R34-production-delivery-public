'use strict';
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const reqs = [];
  page.on('response', (r) => { if (r.url().includes('/api/')) reqs.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(8000);
  console.log('URL', page.url());
  console.log('TITLE', await page.title());
  console.log('TEXT', (await page.locator('body').innerText()).slice(0, 1500));
  console.log('INPUTS', await page.locator('input').evaluateAll((els) => els.map((e) => ({ type: e.type, placeholder: e.placeholder, name: e.name }))));
  console.log('API', reqs.slice(0, 30).join('\n'));
  await page.screenshot({ path: 'F:/hse-sprint10/evidence-fix01/browser-login-page.png', fullPage: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });