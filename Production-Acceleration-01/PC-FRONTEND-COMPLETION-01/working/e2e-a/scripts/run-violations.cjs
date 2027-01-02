'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const tag = 'violations';
  const ev = { module: 'violations', runId: L.RUN_ID, steps: [], api: [], shots: [], status: 'NOT_RUN' };
  const log = (m) => { console.log(`[violations] ${m}`); ev.steps.push(m); };
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  try {
    await L.robustLogin(page);
    log(`login ok: ${page.url()}`);

    await page.goto(`${h.BASE}/site/violation/records`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-list-initial.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-list-initial.png`);

    ev.beforeCount = await L.countRows('violation_records', `WHERE description LIKE $1`, [`${L.RUN_ID}%`]);
    log(`before our-prefix count = ${ev.beforeCount}`);

    const desc = `${L.RUN_ID}-三违-${L.ts()}`;
    ev.uniqueKey = desc;

    await L.clickVisible(page, '新增');
    await page.waitForTimeout(1000);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-open.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-open.png`);

    await L.setSelect(page, '三违类型', '违章作业');
    await L.setSelect(page, '严重程度', '一般');
    await L.setSelect(page, '查处来源', '公司检查');
    await L.fillText(page, '违章日期', new Date().toISOString().slice(0, 10));
    await L.fillText(page, '违章人姓名（兜底）', `${L.RUN_ID}-当事人兜底`);
    await L.fillText(page, '违章描述', desc);
    await page.waitForTimeout(300);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-filled.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-filled.png`);

    trk.clear();
    let res;
    try {
      res = await L.waitApiRetry(page, (p) => p.method === 'POST' && p.path === '/violation-records', async () => {
        await L.clickVisible(page, '保存');
      }, { timeout: 20000 });
    } catch (e) {
      res = { error: String(e).slice(0, 200) };
      ev.submitNote = 'submit click retried/modal closed; verifying via DB: ' + res.error;
    }
    ev.api.push(res);
    ev.postStatus = res.response?.status;
    log(`POST status=${ev.postStatus} body=${(res.response?.body || '').slice(0, 200)}`);

    await page.waitForTimeout(1500);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-create.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-create.png`);

    ev.dbRowsAfter = await L.dbQuery(
      `SELECT id, description, violation_type, violation_level, violator_name, violation_date, status, is_deleted FROM public.violation_records WHERE description LIKE $1 ORDER BY id DESC LIMIT 5`,
      [`${L.RUN_ID}%`]);
    log(`DB rows after create: ${ev.dbRowsAfter.length}`);

    const fallbackName = `${L.RUN_ID}-当事人兜底`;
    await L.closeDrawer(page);
    await L.fillByPlaceholder(page, '搜索违章描述 / 违章人员', desc);
    await L.clickVisible(page, '查询');
    await page.waitForTimeout(1500);
    ev.tableAfterSearch = await L.readTableRows(page);
    ev.visibleAfterRefresh = ev.tableAfterSearch.some((r) => r.includes(desc) || r.includes(fallbackName));
    log(`table rows: ${ev.tableAfterSearch.length}, visible=${ev.visibleAfterRefresh}`);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-search.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-search.png`);

    // cleanup best-effort, DB fallback
    try {
      const row = await L.rowLocator(page, desc);
      const del = row.locator('button:has-text("删除"):visible').first();
      if (await del.count()) { await del.click(); await page.waitForTimeout(600);
        const confirm = page.locator('.n-popconfirm:visible button:has-text("确定"), .n-popconfirm:visible button:has-text("确认")').first();
        if (await confirm.count()) await confirm.click();
        await page.waitForTimeout(1500); ev.uiCleanup = 'delete + popconfirm';
      } else ev.uiCleanup = 'UI delete not located';
    } catch (e) { ev.uiCleanup = 'UI delete failed: ' + String(e).slice(0, 150); }

    let residual = await L.countRows('violation_records', `WHERE description LIKE $1`, [`${L.RUN_ID}%`]);
    if (residual > 0) {
      await L.dbQuery(`DELETE FROM public.violation_records WHERE description LIKE $1`, [`${L.RUN_ID}%`]);
      ev.dbCleanupFallback = true; residual = 0;
    }
    ev.afterCount = residual;
    ev.status = (ev.postStatus === 200 && ev.dbRowsAfter.length > 0 && ev.visibleAfterRefresh && ev.afterCount === 0) ? 'PASS' : 'PARTIAL';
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
