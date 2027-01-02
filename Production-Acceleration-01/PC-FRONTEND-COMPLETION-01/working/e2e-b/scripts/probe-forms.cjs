'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

(async () => {
  const { browser, ctx, page } = await H.launch();
  await B.resilientLogin(page);

  // positions modal
  await page.goto(`${H.BASE}/personnel/positions`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2500);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(1000);
  const p = await page.evaluate(() => {
    const m = document.querySelector('.n-modal');
    if (!m) return { err: 'no modal' };
    return {
      labels: Array.from(m.querySelectorAll('.n-form-item-label, label')).map((l) => l.innerText.trim()),
      selects: Array.from(m.querySelectorAll('.n-base-selection')).map((s) => s.innerText.trim()),
      footers: Array.from(m.querySelectorAll('button')).map((b) => b.innerText.trim()).filter(Boolean),
    };
  });
  console.log('POSITION MODAL', JSON.stringify(p, null, 1));
  // open dept tree select
  const sel = page.locator('.n-modal .n-base-selection').first();
  await sel.click(); await B.pageWait(600);
  const opts = await page.evaluate(() => Array.from(document.querySelectorAll('.n-tree-select-option, .n-base-select-option, .n-tree-node-content, [class*="tree-select"] *')).map((o) => o.innerText && o.innerText.trim()).filter(Boolean).slice(0, 20));
  console.log('DEPT OPTIONS', JSON.stringify(opts));
  await B.shot(page, 'probe-position-modal');

  // users modal
  await page.keyboard.press('Escape').catch(() => {});
  await page.goto(`${H.BASE}/system/users`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2500);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(1000);
  const u = await page.evaluate(() => {
    const m = document.querySelector('.n-modal');
    if (!m) return { err: 'no modal' };
    return {
      labels: Array.from(m.querySelectorAll('.n-form-item-label, label')).map((l) => l.innerText.trim()),
      footers: Array.from(m.querySelectorAll('button')).map((b) => b.innerText.trim()).filter(Boolean),
    };
  });
  console.log('USER MODAL', JSON.stringify(u, null, 1));
  await B.shot(page, 'probe-user-modal');
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
