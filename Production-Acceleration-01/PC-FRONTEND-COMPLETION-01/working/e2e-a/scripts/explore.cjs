'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const fs = require('node:fs');
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-a/logs';
const SHOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-a/screenshots';

(async () => {
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  try {
    await h.login(page);
    console.log('logged in:', page.url());
    const routes = ['/hazards/list', '/inspection/plans', '/inspection/tasks', '/accidents', '/site/violation/records', '/site/violation/candidates'];
    for (const r of routes) {
      trk.clear();
      await page.goto(h.BASE + r, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const dump = await page.evaluate(() => {
        const txt = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim();
        const buttons = [...document.querySelectorAll('button')].filter(b => b.offsetParent !== null).map(b => txt(b)).filter(Boolean);
        const inputs = [...document.querySelectorAll('input, textarea, select')].filter(i => i.offsetParent !== null).map(i => ({ tag: i.tagName, ph: i.placeholder, type: i.type, label: (i.closest('.n-form-item')?.innerText || '').replace(/\s+/g,' ').slice(0,60) }));
        const tableRows = document.querySelectorAll('.n-table-tbody tr, .n-data-table-tbody tr').length;
        return { url: location.href, title: document.title, h1: txt(document.querySelector('h1,.n-page-header__title') || document.body).slice(0,120), buttons, inputs, tableRows };
      });
      const safe = r.replace(/\//g, '_');
      fs.writeFileSync(`${OUT}${safe}.json`, JSON.stringify({ dump, api: trk.api }, null, 2));
      await h.shot(page, `${SHOT}${safe}.png`);
      console.log('\n===', r, '===');
      console.log(JSON.stringify(dump, null, 1).slice(0, 3000));
    }
  } catch (e) {
    console.error('EXPLORE ERR', e);
    await h.shot(page, `${SHOT}/explore-error.png`);
  } finally {
    await browser.close();
  }
})();
