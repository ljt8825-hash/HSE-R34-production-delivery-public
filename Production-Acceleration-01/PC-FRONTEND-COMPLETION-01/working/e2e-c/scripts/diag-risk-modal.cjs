'use strict';
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const { browser, page } = await H.launch();
  try {
    await H.login(page);
    await page.goto(`${H.BASE}/risk/list`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const btn = page.locator('button:has-text("新增")').first();
    console.log('btn count', await btn.count());
    await btn.click();
    await page.waitForTimeout(1200);
    const dump = await page.evaluate(() => {
      const modals = Array.from(document.querySelectorAll('.n-modal, .n-dialog, [role="dialog"]'));
      return modals.map((m, i) => {
        const vis = m.offsetWidth > 0 && m.offsetHeight > 0;
        const labels = Array.from(m.querySelectorAll('.n-form-item__label')).map((l) => l.innerText.trim());
        const inputs = Array.from(m.querySelectorAll('input, textarea')).map((x) => ({ ph: x.placeholder, type: x.type }));
        return { i, vis, labels, inputs, html: m.outerHTML.slice(0, 300) };
      });
    });
    fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/diag-risk-modal.json', JSON.stringify(dump, null, 2));
    console.log('modals', dump.length, JSON.stringify(dump.map((d) => ({ i: d.i, vis: d.vis, labels: d.labels }))));
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/diag-risk-modal.png');
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
