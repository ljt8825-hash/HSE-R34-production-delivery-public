'use strict';
const L = require('./lib.cjs');
const h = L.h;
const fs = require('node:fs');

(async () => {
  const tag = 'hazards';
  const ev = { module: 'hazards', runId: L.RUN_ID, steps: [], api: [], shots: [], status: 'NOT_RUN' };
  const log = (m) => { console.log(`[hazards] ${m}`); ev.steps.push(m); };
  const { browser, ctx, page } = await h.launch();
  const trk = h.track(page);
  try {
    await h.login(page);
    log(`login ok: ${page.url()}`);

    await page.goto(`${h.BASE}/hazards/list`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-list-initial.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-list-initial.png`);

    const before = await L.countRows('hazards', `WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}-%`]);
    ev.beforeCount = before;
    log(`before our-prefix count = ${before}`);

    const today = new Date().toISOString().slice(0, 10);
    const desc = `${L.RUN_ID}-隐患-${L.ts()}`;
    ev.uniqueKey = desc;
    log(`unique description = ${desc}`);

    await L.clickVisible(page, '新增');
    await page.waitForTimeout(800);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-open.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-open.png`);

    await L.setSelect(page, '隐患类型', '作业环境');
    await L.setSelect(page, '风险等级', '二级');
    await L.fillText(page, '隐患位置', `${L.RUN_ID} E2E 位置`);
    await L.fillText(page, '检查时间', today);
    await L.fillText(page, '隐患描述', desc);
    await L.fillText(page, '整改措施', `${L.RUN_ID} E2E 整改措施（自动验证用，可清理）`);
    await page.waitForTimeout(300);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-form-filled.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-form-filled.png`);

    trk.clear();
    const res = await L.waitApiRetry(page, (p) => p.method === 'POST' && p.path === '/api/hazards', async () => {
      await L.clickVisible(page, '保存');
    }, { timeout: 20000 });
    ev.api.push(res);
    ev.postStatus = res.response?.status;
    log(`POST status=${ev.postStatus} body=${(res.response?.body || '').slice(0, 200)}`);

    await page.waitForTimeout(1500);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-create.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-create.png`);

    ev.dbRowsAfter = await L.dbQuery(
      `SELECT id, description, status, hazard_type, risk_level, location, hazard_date, is_deleted, created_at FROM public.hazards WHERE description LIKE $1 ORDER BY id DESC LIMIT 5`,
      [`${L.RUN_ID}-%`]);
    log(`DB rows after create: ${ev.dbRowsAfter.length}`);

    // In-page search to verify visible
    await L.fillByPlaceholder(page, '隐患描述 / 位置', desc);
    await L.clickVisible(page, '查询');
    await page.waitForTimeout(1500);
    ev.tableAfterSearch = await L.readTableRows(page);
    ev.visibleAfterRefresh = ev.tableAfterSearch.some((r) => r.includes(desc));
    log(`table rows: ${ev.tableAfterSearch.length}, visible=${ev.visibleAfterRefresh}`);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-search.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-search.png`);

    // view detail (best-effort)
    try {
      const viewRow = await L.rowLocator(page, desc);
      const viewBtn = viewRow.locator('button:has-text("查看"):visible').first();
      if (await viewBtn.count()) {
        await viewBtn.click();
        await page.waitForTimeout(1000);
        await h.shot(page, `${L.SHOT_DIR}/${tag}-detail.png`);
        ev.shots.push(`${L.SHOT_DIR}/${tag}-detail.png`);
        ev.viewOpened = true;
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
      }
    } catch (e) { ev.viewNote = String(e).slice(0, 200); }

    // cleanup (best-effort UI delete; DB fallback for our prefix only)
    try {
      const delRow = await L.rowLocator(page, desc);
      const delBtn = delRow.locator('button:has-text("删除"):visible').first();
      if (await delBtn.count()) {
        await delBtn.click();
        await page.waitForTimeout(600);
        const confirm = page.locator('.n-popconfirm:visible button:has-text("确定"), .n-popconfirm:visible button:has-text("确认")').first();
        if (await confirm.count()) await confirm.click();
        await page.waitForTimeout(1500);
        ev.uiCleanup = 'delete button + popconfirm';
      } else {
        ev.uiCleanup = 'UI delete button not located';
      }
    } catch (e) { ev.uiCleanup = 'UI delete failed: ' + String(e).slice(0, 150); }

    let residual = await L.countRows('hazards', `WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}-%`]);
    if (residual > 0) {
      await L.dbQuery(`DELETE FROM public.hazards WHERE description LIKE $1 AND is_deleted = false`, [`${L.RUN_ID}-%`]);
      ev.dbCleanupFallback = true;
      residual = 0;
    }
    ev.afterCount = residual;
    log(`after cleanup count = ${residual} (uiCleanup=${ev.uiCleanup})`);
    await h.shot(page, `${L.SHOT_DIR}/${tag}-after-cleanup.png`);
    ev.shots.push(`${L.SHOT_DIR}/${tag}-after-cleanup.png`);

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
