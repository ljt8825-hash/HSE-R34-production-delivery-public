'use strict';
const L = require('./lib.cjs');
const h = L.h;
(async () => {
  const { browser, ctx, page } = await h.launch();
  const api = [];
  page.on('response', (r) => { const u = r.url(); if (u.includes('/api/')) api.push({ m: r.request().method(), status: r.status(), p: new URL(u).pathname }); });
  try {
    await page.goto(`${h.BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    await page.locator('input[name="username"]').fill('pcfe20270102a_admin');
    await page.locator('input[name="password"]').fill('[REDACTED_LOCAL_TEST_PASSWORD]');
    await page.waitForTimeout(400);
    const slider = page.locator('div[name="captcha-action"]').first();
    const sbox = await slider.boundingBox();
    const bar = await slider.locator('xpath=..').boundingBox();
    await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
    await page.mouse.down();
    const tx = bar.x + bar.width - 5;
    for (let i = 1; i <= 14; i += 1) { await page.mouse.move(sbox.x + sbox.width / 2 + ((tx - sbox.x - sbox.width / 2) * i) / 14, sbox.y + sbox.height / 2, { steps: 3 }); await page.waitForTimeout(60); }
    await page.mouse.up();
    await page.waitForTimeout(800);
    await h.shot(page, `${L.SHOT_DIR}/login-after-slider.png`);
    await page.locator('button:has-text("登录")').first().click();
    await page.waitForTimeout(6000);
    console.log('URL after:', page.url());
    console.log('API:', JSON.stringify(api, null, 1));
    await h.shot(page, `${L.SHOT_DIR}/login-after-submit.png`);
  } finally { await browser.close(); }
})();
