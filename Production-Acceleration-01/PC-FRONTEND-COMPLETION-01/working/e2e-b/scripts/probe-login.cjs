'use strict';
// Resilient login probe: inspect login DOM, attempt real login with retries, capture screenshots.
const fs = require('node:fs');
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

(async () => {
  const { browser, ctx, page } = await H.launch();
  const user = process.env.PCFE_USER || 'pcfe20270102a_admin';
  const pass = process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]';
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
    console.log(`\n--- login attempt ${attempt}`);
    await page.goto(`${H.BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await B.pageWait(3000);
    const facts = await page.evaluate(() => {
      const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      return {
        url: location.href,
        inputs: Array.from(document.querySelectorAll('input')).filter(vis).map((i) => ({ type: i.type, ph: i.placeholder, name: i.name })),
        buttons: Array.from(document.querySelectorAll('button')).filter(vis).map((b) => b.innerText.trim()),
        slider: !!document.querySelector('div[name="captcha-action"], [class*="captcha"], [class*="slider"]'),
        body: document.body.innerText.slice(0, 300),
      };
    });
    console.log('FACTS', JSON.stringify(facts, null, 2));
    await B.shot(page, `probe-login-a${attempt}`);
    try {
      await page.locator('input').first().waitFor({ timeout: 30000 });
      await page.locator('input').first().fill(user);
      await page.locator('input[type="password"]').fill(pass);
      await B.pageWait(500);
      const slider = page.locator('div[name="captcha-action"]').first();
      if (await slider.count()) {
        const h = await slider.boundingBox();
        const bar = await slider.locator('xpath=..').boundingBox();
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await page.mouse.down();
        const tx = bar.x + bar.width - 5;
        for (let i = 1; i <= 14; i += 1) { await page.mouse.move(h.x + h.width / 2 + ((tx - h.x - h.width / 2) * i) / 14, h.y + h.height / 2, { steps: 3 }); await B.pageWait(60); }
        await page.mouse.up();
        await B.pageWait(800);
      }
      const btn = page.locator('button:has-text("登录")').first();
      console.log('login btn count', await btn.count(), 'visible', await btn.isVisible().catch(() => false));
      await btn.click();
      // poll for navigation
      const start = Date.now();
      while (Date.now() - start < 60000) {
        await B.pageWait(800);
        if (!page.url().includes('/auth/login')) { ok = true; break; }
      }
      console.log('url after submit:', page.url());
      await B.shot(page, `probe-login-b${attempt}`);
    } catch (e) { console.log('attempt err', String(e.message).slice(0, 200)); }
    if (!ok) { await B.pageWait(15000); }
  }
  console.log('LOGIN_OK', ok);
  if (ok) { await B.pageWait(2000); await B.shot(page, 'probe-login-home'); }
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
