'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

(async () => {
  const { browser, ctx, page } = await H.launch();
  await H.login(page);
  await page.goto(`${H.BASE}/training/plans`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2000);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(800);
  const modal = await B.getModal(page);
  const dump = await modal.evaluate((el) => {
    const items = Array.from(el.querySelectorAll('.n-form-item'));
    return items.map((it) => ({
      label: (it.querySelector('.n-form-item-label, label')?.innerText || '').trim(),
      inputs: Array.from(it.querySelectorAll('input,textarea')).map((i) => ({ type: i.type, ph: i.placeholder })),
      select: !!it.querySelector('.n-base-selection, .n-select'),
    }));
  });
  console.log('MODAL FIELDS', JSON.stringify(dump, null, 2));
  await B.shot(page, 'probe-plan-modal');
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
