'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const tag = 'accidents';
  const ev = { module: 'accidents', runId: L.RUN_ID, steps: [], api: [], shots: [], status: 'NOT_RUN' };
  const log = (m) => { console.log(`[accidents] ${m}`); ev.steps.push(m); };
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  try {
    await L.robustLogin(page);
    log(`login ok: ${page.url()}`);

    await page.goto(`${h.BASE}/accidents`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-list-initial.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-list-initial.png`);

    ev.beforeCount = await L.countRows('accidents', `WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}%`]);
    log(`before our-prefix count = ${ev.beforeCount}`);

    const title = `${L.RUN_ID}-事故-${L.ts()}`;
    ev.uniqueKey = title;
    const like = `${L.RUN_ID}%`;

    await L.clickVisible(page, '新增');
    await page.waitForTimeout(1000);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-open.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-open.png`);

    await L.fillText(page, '事故标题', title);
    await L.setDatePicker(page, '发生时间', new Date().toISOString().slice(0, 10));
    await L.fillText(page, '当事人', `${L.RUN_ID}-当事人兜底`);
    await L.fillText(page, '事故描述', title);
    await page.waitForTimeout(300);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-filled.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-filled.png`);

    trk.clear();
    const res = await L.waitApiRetry(page, (p) => p.method === 'POST' && p.path === '/api/accidents', async () => {
      await L.clickVisible(page, '保存');
    }, { timeout: 20000 });
    ev.api.push(res);
    ev.postStatus = res.response?.status;
    log(`POST status=${ev.postStatus} body=${(res.response?.body || '').slice(0, 200)}`);

    await page.waitForTimeout(1500);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-create.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-create.png`);

    ev.dbRowsAfter = await L.dbQuery(
      `SELECT id, description, level, accident_date, involved_person, status, is_deleted FROM public.accidents WHERE description LIKE $1 ORDER BY id DESC LIMIT 5`,
      [`${L.RUN_ID}%`]);
    log(`DB rows after create: ${ev.dbRowsAfter.length}`);

    await L.fillByPlaceholder(page, '搜索事故标题/描述', title);
    await L.clickVisible(page, '查询');
    await page.waitForTimeout(1500);
    ev.tableAfterSearch = await L.readTableRows(page);
    ev.visibleAfterRefresh = ev.tableAfterSearch.some((r) => r.includes(title));
    log(`table rows: ${ev.tableAfterSearch.length}, visible=${ev.visibleAfterRefresh}`);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-search.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-search.png`);

    // cleanup best-effort UI delete, DB fallback
    try {
      const row = await L.rowLocator(page, title);
      const del = row.locator('button:has-text("删除"):visible').first();
      if (await del.count()) { await del.click(); await page.waitForTimeout(600);
        const confirm = page.locator('.n-popconfirm:visible button:has-text("确定"), .n-popconfirm:visible button:has-text("确认")').first();
        if (await confirm.count()) await confirm.click();
        await page.waitForTimeout(1500); ev.uiCleanup = 'delete + popconfirm';
      } else ev.uiCleanup = 'UI delete not located';
    } catch (e) { ev.uiCleanup = 'UI delete failed: ' + String(e).slice(0, 150); }

    let residual = await L.countRows('accidents', `WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}%`]);
    if (residual > 0) {
      await L.dbQuery(`DELETE FROM public.accidents WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}%`]);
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
