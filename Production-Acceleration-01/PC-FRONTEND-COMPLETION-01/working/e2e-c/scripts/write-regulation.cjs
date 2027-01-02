'use strict';
/**
 * e2e-c 写入流：规章制度 真实新增 -> 浏览器 API -> PG 行 -> 刷新可读 -> 清理 -> 残留核验。
 * 仅使用 RUN_ID 前缀数据；不改动非本前缀数据。证据写入 logs/write-regulation.json。
 */
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const RUN = process.env.RUN_ID || 'PCFEC_20270102';
const TITLE = `${RUN}-规章制度E2E`;
const DOCNO = `${RUN}-DOC-001`;
const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/write-regulation.json';
const evidence = { runId: RUN, steps: {} };

async function pgCount(c, where) {
  const r = await c.query(`SELECT id, title, document_no, status, is_deleted FROM regulations WHERE title LIKE $1 ${where || ''}`, [`${RUN}%`]);
  return r.rows;
}

async function directToken() {
  const lr = await fetch('http://127.0.0.1:5800/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: process.env.PCFE_USER || 'pcfe20270102a_admin', password: process.env.PCFE_PASS || '[REDACTED_LOCAL_TEST_PASSWORD]' }) });
  const lb = await lr.json(); return lb.data.token;
}

(async () => {
  const db = await H.db();
  evidence.steps.prePg = await pgCount(db, 'AND is_deleted = false');
  const { browser, ctx, page } = await H.launch();
  try {
    const loginUrl = await H.login(page);
    evidence.steps.loginUrl = loginUrl;
    const track = H.track(page);
    await page.goto(`${H.BASE}/standards/regulations`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);

    // 打开新增弹窗
    const createBtn = page.locator('button:has-text("新增"), button:has-text("新建")').first();
    evidence.steps.createBtnFound = await createBtn.count() > 0;
    await createBtn.click();
    await page.waitForTimeout(800);
    const modal = H.modal(page);
    const fillByPlaceholder = async (ph, value) => {
      const inp = modal.locator(`input[placeholder="${ph}"], textarea[placeholder="${ph}"]`).first();
      await inp.waitFor({ timeout: 6000 });
      await inp.fill(value);
    };
    await fillByPlaceholder('请输入制度标题', TITLE);
    await fillByPlaceholder('如 GB/T 28001-2011', DOCNO);
    await fillByPlaceholder('如 V2.0', 'V1.0');
    await fillByPlaceholder('YYYY-MM-DD', '2027-01-02');
    await fillByPlaceholder('请输入发布机构', `${RUN}-发布机构`);
    await fillByPlaceholder('请输入归口部门', `${RUN}-归口部门`);
    await fillByPlaceholder('请输入制度摘要', `${RUN}-摘要`);
    await fillByPlaceholder('请输入制度正文内容', `${RUN}-正文内容`);
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/write-regulation-form.png');

    const post = await H.waitApi(page, (a) => a.method === 'POST' && a.path.startsWith('/api/regulations'), async () => {
      await modal.locator('button:has-text("保存")').first().click();
    }, 20000);
    evidence.steps.post = { ...post };

    await page.waitForTimeout(1200);
    evidence.steps.postPgRows = await pgCount(db, '');

    // 刷新后读取：重新进入页面并按关键词搜索
    await page.goto(`${H.BASE}/standards/regulations`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const kw = page.locator('input[placeholder="搜索标题/文号/摘要"]').first();
    await kw.fill(TITLE);
    await page.locator('button:has-text("查询"), button:has-text("搜索")').first().click();
    await page.waitForTimeout(1500);
    const afterSearch = await page.evaluate((t) => ({ text: document.body.innerText.includes(t), excerpt: (document.body.innerText || '').slice(0, 400) }), TITLE);
    evidence.steps.refreshReadable = afterSearch;
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/write-regulation-after-search.png');

    // 清理：直接调用 DELETE API（真实后端接口），再 PG 核验残留
    const token = await directToken();
    const rows = await pgCount(db, 'AND is_deleted = false');
    evidence.steps.toDelete = rows.map((r) => r.id);
    let del = [];
    for (const r of rows) {
      const dr = await fetch(`http://127.0.0.1:5800/api/regulations/${r.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      del.push({ id: r.id, status: dr.status });
    }
    evidence.steps.delete = del;
    await page.waitForTimeout(800);
    evidence.steps.postCleanupPg = await pgCount(db, '');
    await db.end();
    evidence.steps.residual = evidence.steps.postCleanupPg.filter((r) => !r.is_deleted);
    evidence.status = evidence.steps.residual.length === 0 ? 'PASS' : 'PARTIAL';
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2));
    console.log('DONE', evidence.status, JSON.stringify(evidence.steps, null, 2));
  } catch (e) {
    evidence.fatal = String(e.message || e).slice(0, 500);
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2));
    console.error('FATAL', evidence.fatal);
  } finally {
    await browser.close();
  }
})();
