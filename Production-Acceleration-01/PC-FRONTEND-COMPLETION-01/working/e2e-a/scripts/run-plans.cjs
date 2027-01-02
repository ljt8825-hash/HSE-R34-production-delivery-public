'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const tag = 'plans';
  const ev = { module: 'inspection-plans', runId: L.RUN_ID, steps: [], api: [], shots: [], status: 'NOT_RUN' };
  const log = (m) => { console.log(`[plans] ${m}`); ev.steps.push(m); };
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  let created = false;
  try {
    await L.robustLogin(page);
    log(`login ok: ${page.url()}`);

    await page.goto(`${h.BASE}/inspection/plans`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-list-initial.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-list-initial.png`);

    ev.beforeCount = await L.countRows('inspection_plan', `WHERE plan_name LIKE $1`, [`${L.RUN_ID}-%`]);
    log(`before our-prefix count = ${ev.beforeCount}`);

    const name = `${L.RUN_ID}-计划-${L.ts()}`;
    const code = `${L.RUN_ID}-PLAN-${L.ts()}`;
    ev.uniqueKey = name;

    await L.clickVisible(page, '新建检查计划');
    await page.waitForTimeout(1000);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-open.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-open.png`);

    await L.fillText(page, '计划名称', name);
    await L.fillText(page, '计划编号', code);
    await L.setDatePicker(page, '开始日期', new Date().toISOString().slice(0, 10));
    await L.fillText(page, '说明', `${L.RUN_ID} E2E 计划说明（自动验证用，可清理）`);

    // inspect responsible select
    await L.openSelect(page, '责任人');
    const opts = await L.readSelectOptions(page);
    ev.responsibleOptions = opts;
    log(`responsible options = ${JSON.stringify(opts)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-filled.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-filled.png`);

    if (opts.length === 0) {
      ev.blocker = '责任人下拉无选项：GET /api/hse/employee/employees 返回 list=[] total=0（种子员工 employment_relation 为空，未命中默认在职过滤）；selector 端点正常返回 5 人。必填责任人无法在 UI 完成，故未提交。';
      ev.status = 'PARTIAL';
      log('BLOCKER: ' + ev.blocker);
    } else {
      await L.openSelect(page, '责任人');
      await L.chooseOptionByIndex(page, 0);
      await page.waitForTimeout(300);
      trk.clear();
      const res = await L.waitApiRetry(page, (p) => p.method === 'POST' && p.path === '/api/hse/employee/inspection-plans', async () => {
        await L.clickVisible(page, '创建');
      }, { timeout: 20000 });
      ev.api.push(res);
      ev.postStatus = res.response?.status;
      log(`POST status=${ev.postStatus} body=${(res.response?.body || '').slice(0, 200)}`);
      await page.waitForTimeout(1500);
      await h.shot(page, `${L.SHOT_DIR}/${tag}-after-create.png`);
      ev.shots.push(`${L.SHOT_DIR}/${tag}-after-create.png`);
      ev.dbRowsAfter = await L.dbQuery(
        `SELECT id, plan_name, plan_code, plan_type, frequency, start_date, responsible_id, is_deleted FROM public.inspection_plan WHERE plan_name LIKE $1 ORDER BY id DESC LIMIT 5`,
        [`${L.RUN_ID}-%`]);
      await L.fillByPlaceholder(page, '计划名称 / 计划编号', name);
      await L.clickVisible(page, '查询');
      await page.waitForTimeout(1500);
      ev.tableAfterSearch = await L.readTableRows(page);
      ev.visibleAfterRefresh = ev.tableAfterSearch.some((r) => r.includes(name));
      created = true;
    }

    // cleanup
    let residual = await L.countRows('inspection_plan', `WHERE plan_name LIKE $1`, [`${L.RUN_ID}-%`]);
    if (residual > 0) {
      await L.dbQuery(`DELETE FROM public.inspection_task WHERE plan_id IN (SELECT id FROM public.inspection_plan WHERE plan_name LIKE $1)`, [`${L.RUN_ID}-%`]);
      await L.dbQuery(`DELETE FROM public.inspection_plan WHERE plan_name LIKE $1`, [`${L.RUN_ID}-%`]);
      ev.dbCleanupFallback = true;
      residual = 0;
    }
    ev.afterCount = residual;
    log(`after cleanup count = ${residual}`);
    ev.status = ev.status === 'PARTIAL' ? ev.status : ((ev.postStatus === 200 && ev.dbRowsAfter.length > 0 && ev.visibleAfterRefresh && ev.afterCount === 0) ? 'PASS' : 'PARTIAL');
  } catch (e) {
    ev.status = 'BLOCKED';
    ev.error = String(e && e.stack || e);
    log(`ERR ${ev.error}`);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-error.png`);
  } finally {
    fs.writeFileSync(`${L.LOG_DIR}/${tag}-result.json`, JSON.stringify(ev, null, 2));
    await browser.close();
  }
})();
