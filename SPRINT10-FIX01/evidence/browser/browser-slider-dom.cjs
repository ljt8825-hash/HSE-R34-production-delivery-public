'use strict';
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto('http://127.0.0.1:5173/#/auth/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  const html = await page.locator('text=请按住滑块拖动').first().evaluate((el) => {
    let p = el; for (let i = 0; i < 4 && p.parentElement; i++) p = p.parentElement;
    return p.outerHTML;
  });
  console.log(html.slice(0, 4000));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });