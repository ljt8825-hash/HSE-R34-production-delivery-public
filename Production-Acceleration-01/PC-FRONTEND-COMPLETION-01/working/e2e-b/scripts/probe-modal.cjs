'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

(async () => {
  const { browser, ctx, page } = await H.launch();
  await B.resilientLogin(page);
  await page.goto(`${H.BASE}/training/plans`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2000);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(1000);
  const dump = await page.evaluate(() => {
    const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const sels = ['.n-modal', '.n-modal-card', '.n-dialog', '[role="dialog"]', '.n-popover', '.n-dialog__card'];
    const out = {};
    for (const s of sels) {
      out[s] = Array.from(document.querySelectorAll(s)).filter(vis).map((m) => ({ cls: m.className.slice(0, 60), btns: m.querySelectorAll('button').length, txt: (m.innerText || '').slice(0, 40) }));
    }
    return out;
  });
  console.log('MODALS', JSON.stringify(dump, null, 2));
  await B.shot(page, 'probe-modal-plan');
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
