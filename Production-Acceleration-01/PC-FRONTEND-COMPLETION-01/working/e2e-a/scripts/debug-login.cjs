'use strict';
const L = require('./lib.cjs');
const h = L.h;
(async () => {
  const { browser, ctx, page } = await h.launch();
  try {
    await page.goto(`${h.BASE}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);
    const dump = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[name], .n-slider, [class*="captcha"], [class*="slider"], [class*="captcha"]')].map(e => ({ name: e.getAttribute('name'), cls: e.className, tag: e.tagName, visible: e.offsetParent !== null }));
      const buttons = [...document.querySelectorAll('button')].filter(b => b.offsetParent !== null).map(b => b.innerText.trim());
      return { url: location.href, els, buttons, html: document.body.innerText.slice(0, 400) };
    });
    console.log(JSON.stringify(dump, null, 2));
    await h.shot(page, `${L.SHOT_DIR}/login-debug.png`);
  } finally { await browser.close(); }
})();
