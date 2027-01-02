'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

const routes = ['/training/plans', '/emergency/plans', '/emergency/materials', '/personnel/employee', '/personnel/positions', '/system/users', '/system/roles'];
(async () => {
  const { browser, ctx, page } = await H.launch();
  await B.resilientLogin(page);
  for (const r of routes) {
    await page.goto(`${H.BASE}${r}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await B.pageWait(2500);
    const dump = await page.evaluate(() => {
      const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      return Array.from(document.querySelectorAll('button')).filter(vis).map((b) => ({ t: (b.innerText || '').replace(/\s+/g, ' ').trim(), a: b.getAttribute('aria-label') || '', cls: (b.className || '').slice(0, 30) })).filter((x) => x.t || x.a);
    });
    console.log(`\n### ${r}`);
    console.log(JSON.stringify(dump, null, 1));
    await B.shot(page, `probe-btns-${r.replace(/\//g, '_')}`);
  }
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
