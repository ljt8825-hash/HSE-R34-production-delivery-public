'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');
(async () => {
  const { browser, ctx, page } = await H.launch();
  await B.resilientLogin(page);
  await page.goto(`${H.BASE}/emergency/plans`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2500);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(1000);
  const dump = await page.evaluate(() => {
    const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    return Array.from(document.querySelectorAll('.n-modal')).filter(vis).map((m) => ({
      title: (m.querySelector('[class*="header"]')?.innerText || '').trim(),
      labels: Array.from(m.querySelectorAll('.n-form-item-label, label')).map((l) => l.innerText.trim()),
      inputs: Array.from(m.querySelectorAll('input')).map((i) => i.placeholder),
      footers: Array.from(m.querySelectorAll('button')).map((b) => b.innerText.trim()).filter(Boolean),
    }));
  });
  console.log(JSON.stringify(dump, null, 1));
  await B.shot(page, 'probe-emplan-modal');
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
