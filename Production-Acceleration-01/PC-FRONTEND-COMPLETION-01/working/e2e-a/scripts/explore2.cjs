'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const fs = require('node:fs');
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-a/logs';
const SHOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-a/screenshots';

const cases = [
  { route: '/hazards/list', btn: '新增', tag: 'hazards' },
  { route: '/inspection/plans', btn: '新建检查计划', tag: 'plans' },
  { route: '/inspection/tasks', btn: '新建检查任务', tag: 'tasks' },
  { route: '/accidents', btn: '新增', tag: 'accidents' },
  { route: '/site/violation/records', btn: '新增', tag: 'violations' },
];

(async () => {
  const { browser, ctx, page } = await h.launch();
  try {
    await h.login(page);
    for (const c of cases) {
      await page.goto(h.BASE + c.route, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1200);
      const btn = page.locator(`button:has-text("${c.btn}"):visible`).first();
      await btn.click();
      await page.waitForTimeout(1200);
      const dump = await page.evaluate(() => {
        const modal = document.querySelector('.n-modal, .n-dialog, [role="dialog"]');
        if (!modal) return { modal: false };
        const items = [...modal.querySelectorAll('.n-form-item')].map(f => {
          const label = (f.querySelector('.n-form-item-label')?.innerText || '').replace(/\s+/g,' ').trim();
          const inp = f.querySelector('input, textarea');
          const sel = !!f.querySelector('.n-base-selection');
          const req = f.querySelector('.n-form-item-label--required') != null;
          return { label, required: req, input: inp ? { tag: inp.tagName, ph: inp.placeholder, type: inp.type } : null, select: sel };
        });
        const buttons = [...modal.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.innerText.trim()).filter(Boolean);
        return { modal: true, title: modal.innerText.slice(0, 80), items, buttons };
      });
      fs.writeFileSync(`${OUT}/form-${c.tag}.json`, JSON.stringify(dump, null, 2));
      await h.shot(page, `${SHOT}/form-${c.tag}.png`);
      console.log('\n===', c.tag, '===');
      console.log(JSON.stringify(dump, null, 1).slice(0, 4000));
      // close modal
      const close = page.locator('.n-modal button:has-text("关闭"):visible, .n-modal button:has-text("取消"):visible').first();
      if (await close.count()) await close.click();
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
    }
  } catch (e) {
    console.error('ERR', e);
    await h.shot(page, `${SHOT}/explore2-error.png`);
  } finally { await browser.close(); }
})();
