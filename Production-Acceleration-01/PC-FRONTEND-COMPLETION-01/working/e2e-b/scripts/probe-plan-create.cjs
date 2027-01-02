'use strict';
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const B = require('./e2b-helpers.cjs');

(async () => {
  const { browser, ctx, page } = await H.launch();
  await B.resilientLogin(page);
  await page.goto(`${H.BASE}/training/plans`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await B.pageWait(2500);
  await B.clickToolbarButton(page, '新增');
  await B.pageWait(1000);
  const name = B.prefix('培训计划');
  // dump labels
  const labels = await page.evaluate(() => Array.from(document.querySelectorAll('.n-modal .n-form-item-label, .n-modal label')).map((l) => l.innerText.trim()));
  console.log('LABELS', JSON.stringify(labels));
  await B.fillLabelInput((await B.getModal(page)), '培训名称', name);
  await B.fillLabelInput((await B.getModal(page)), '培训对象', '一线作业人员');
  await B.selectByLabel(page, await B.getModal(page), '计划类型', '年度培训计划');
  await B.fillLabelInput((await B.getModal(page)), '培训类型', '安全培训');
  await B.fillLabelInput((await B.getModal(page)), '开始日期', '2027-01-02');
  await B.fillLabelInput((await B.getModal(page)), '结束日期', '2027-01-03');
  const resp = await B.waitApi(page, (p) => p.method === 'POST' && p.path.includes('/training/plans'), async () => {
    await B.clickModalFooter(page, '保存');
  }, 15000);
  console.log('RESP', JSON.stringify({ timeout: resp.timeout, status: resp.response && resp.response.status, path: resp.response && resp.response.path, body: resp.response && resp.response.body }));
  await B.pageWait(1000);
  const rows = await B.findLike('training_plans', 'title', `${name}%`);
  console.log('DB ROWS', JSON.stringify(rows.map((r) => ({ id: r.id, title: r.title }))));
  await B.shot(page, 'probe-plan-create');
  await browser.close();
})().catch((e) => { console.error('FATAL', e.stack || e); process.exit(1); });
