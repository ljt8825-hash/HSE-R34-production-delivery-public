'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const tag = 'tasks';
  const ev = { module: 'inspection-tasks', runId: L.RUN_ID, steps: [], api: [], shots: [], status: 'NOT_RUN' };
  const log = (m) => { console.log(`[tasks] ${m}`); ev.steps.push(m); };
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  try {
    await L.robustLogin(page);
    log(`login ok: ${page.url()}`);

    await page.goto(`${h.BASE}/inspection/tasks`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-list-initial.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-list-initial.png`);

    ev.beforeCount = await L.countRows('inspection_task', `WHERE task_name LIKE $1`, [`${L.RUN_ID}-%`]);
    log(`before our-prefix count = ${ev.beforeCount}`);

    const name = `${L.RUN_ID}-任务-${L.ts()}`;
    const code = `${L.RUN_ID}-TASK-${L.ts()}`;
    ev.uniqueKey = name;

    await L.clickVisible(page, '新建检查任务');
    await page.waitForTimeout(1000);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-open.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-open.png`);

    await L.fillText(page, '任务名称', name);
    await L.fillText(page, '任务编号', code);

    // inspect plan select
    await L.openSelect(page, '所属计划');
    ev.planOptions = await L.readSelectOptions(page);
    log(`plan options = ${JSON.stringify(ev.planOptions)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // inspect assignee select
    await L.openSelect(page, '负责人');
    ev.assigneeOptions = await L.readSelectOptions(page);
    log(`assignee options = ${JSON.stringify(ev.assigneeOptions)}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-filled.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-filled.png`);

    if (ev.planOptions.length === 0 || ev.assigneeOptions.length === 0) {
      ev.blocker = `任务表单必填下拉无选项：所属计划=${ev.planOptions.length}（现有计划清单为空/种子计划不可选），负责人=${ev.assigneeOptions.length}（GET /employees 返回空，selector 端点正常）。必填项无法在 UI 完成，未提交。`;
      ev.status = 'PARTIAL';
      log('BLOCKER: ' + ev.blocker);
    } else {
      await L.openSelect(page, '所属计划'); await L.chooseOptionByIndex(page, 0);
      await L.openSelect(page, '负责人'); await L.chooseOptionByIndex(page, 0);
      await L.setDatePicker(page, '计划日期', new Date().toISOString().slice(0, 10));
      trk.clear();
      const res = await L.waitApiRetry(page, (p) => p.method === 'POST' && p.path === '/api/hse/employee/inspection-tasks', async () => {
        await L.clickVisible(page, '创建');
      }, { timeout: 20000 });
      ev.api.push(res);
      ev.postStatus = res.response?.status;
      await page.waitForTimeout(1500);
      await h.shot(page, `${L.SHOT_DIR}/${tag}-after-create.png`);
      ev.dbRowsAfter = await L.dbQuery(`SELECT id, task_name, task_code, assignee_id, scheduled_date, is_deleted FROM public.inspection_task WHERE task_name LIKE $1 ORDER BY id DESC LIMIT 5`, [`${L.RUN_ID}-%`]);
    }

    let residual = await L.countRows('inspection_task', `WHERE task_name LIKE $1`, [`${L.RUN_ID}-%`]);
    if (residual > 0) {
      await L.dbQuery(`DELETE FROM public.inspection_task WHERE task_name LIKE $1`, [`${L.RUN_ID}-%`]);
      ev.dbCleanupFallback = true; residual = 0;
    }
    ev.afterCount = residual;
    ev.status = ev.status === 'PARTIAL' ? ev.status : ((ev.postStatus === 200 && ev.dbRowsAfter.length > 0 && ev.afterCount === 0) ? 'PASS' : 'PARTIAL');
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
