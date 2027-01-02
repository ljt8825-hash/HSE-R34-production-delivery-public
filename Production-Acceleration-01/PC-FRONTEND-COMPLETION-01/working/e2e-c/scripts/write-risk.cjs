'use strict';
/**
 * e2e-c 写入流：风险清单 真实新增 -> 浏览器 API -> PG risk_sources 行 -> 刷新可读 -> 清理 -> 残留核验。
 */
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const RUN = process.env.RUN_ID || 'PCFEC_20270102';
const NAME = `${RUN}-风险点E2E`;
const AREA = `${RUN}-区域`;
const MEASURES = `${RUN}-管控措施`;
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/write-risk.json';
const evidence = { runId: RUN, steps: {} };

async function pgRows(c) {
  const r = await c.query(`SELECT id, name, area, level, status, is_deleted FROM risk_sources WHERE name LIKE $1`, [`${RUN}%`]);
  return r.rows;
}
async function directToken() {
  const lr = await fetch('http://127.0.0.1:5800/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: process.env.PCFE_USER || 'pcfe20270102a_admin', password: process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]' }) });
  const lb = await lr.json(); return lb.data.token;
}

(async () => {
  const db = await H.db();
  evidence.steps.prePg = await pgRows(db);
  const { browser, ctx, page } = await H.launch();
  try {
    const loginUrl = await H.login(page);
    evidence.steps.loginUrl = loginUrl;
    await page.goto(`${H.BASE}/risk/list`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);

    const createBtn = page.locator('.n-button--primary:has-text("新增"), button:has-text("新增")').first();
    evidence.steps.createBtnFound = await createBtn.count() > 0;
    await createBtn.click();
    await page.waitForTimeout(1000);
    const modal = H.modal(page);
    evidence.steps.modalOpen = await modal.count() > 0 && await modal.isVisible().catch(() => false);
    evidence.steps.buttons = await modal.locator('button').allInnerTexts().catch(() => []);

    // 该弹窗 label 未渲染为 .n-form-item__label，按输入框占位/序号定位（诊断见 diag-risk-modal.json）
    const fillByIndex = async (idx, value) => {
      const inp = modal.locator('input, textarea').nth(idx);
      await inp.waitFor({ timeout: 6000 });
      await inp.fill(value);
    };
    await fillByIndex(0, NAME);   // 风险点名称
    await fillByIndex(6, AREA);    // 区域
    await fillByIndex(12, MEASURES); // 管控措施 textarea
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/write-risk-form.png');

    const post = await H.waitApi(page, (a) => a.method === 'POST' && a.path.startsWith('/api/risk-control'), async () => {
      await modal.locator('button:has-text("保存"), button:has-text("确定")').first().click();
    }, 20000);
    evidence.steps.post = { status: post.timeout ? 'TIMEOUT' : post.response?.status, path: post.response?.path, body: post.response?.body?.slice(0, 800), responses: post.responses };
    await page.waitForTimeout(1200);
    evidence.steps.postPgRows = await pgRows(db);

    // 刷新 + 关键词搜索
    await page.goto(`${H.BASE}/risk/list`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const kw = page.locator('input[placeholder="风险点名称 / 编号"]').first();
    await kw.fill(NAME);
    await page.locator('button:has-text("查询"), button:has-text("搜索")').first().click();
    await page.waitForTimeout(1500);
    evidence.steps.refreshReadable = await page.evaluate((t) => ({ text: document.body.innerText.includes(t), excerpt: (document.body.innerText || '').slice(0, 400) }), NAME);
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/write-risk-after-search.png');

    const token = await directToken();
    const rows = await pgRows(db);
    evidence.steps.toDelete = rows.map((r) => r.id);
    let del = [];
    for (const r of rows) {
      const dr = await fetch(`http://127.0.0.1:5800/api/risk-control/${r.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
 del.push({ id: r.id, status: dr.status });
    }
    evidence.steps.delete = del;
    await page.waitForTimeout(800);
    evidence.steps.postCleanupPg = await pgRows(db);
    evidence.steps.residual = evidence.steps.postCleanupPg.filter((r) => !r.is_deleted);
    evidence.status = evidence.steps.residual.length === 0 ? 'PASS' : 'PARTIAL';
    await db.end();
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2));
    console.log('DONE', evidence.status);
  } catch (e) {
    evidence.fatal = String(e.message || e).slice(0, 500);
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2));
    console.error('FATAL', evidence.fatal);
  } finally {
    await browser.close();
  }
})();
