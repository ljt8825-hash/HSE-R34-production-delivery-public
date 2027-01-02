'use strict';
const fs = require('node:fs');
const path = require('node:path');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const DL = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/downloads';
fs.mkdirSync(DL, { recursive: true });
const out = { filter: {}, export: {} };

(async () => {
  const { browser, page } = await H.launch();
  try {
    await H.login(page);
    const track = H.track(page);
    await page.goto(`${H.BASE}/standards/regulations`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);

    // 1) 真实点击筛选：填关键词 -> 查询，记录列表请求参数
    const kw = page.locator('input[placeholder="搜索标题/文号/摘要"]').first();
    await kw.fill('PCFEC');
    const before = track.api.filter((a) => a.path.startsWith('/api/regulations?'));
    await page.locator('button:has-text("查询"), button:has-text("搜索")').first().click();
    await page.waitForTimeout(1500);
    const after = track.api.filter((a) => a.path.startsWith('/api/regulations?'));
    out.filter = {
      afterRequests: after.map((a) => `${a.method} ${a.status} ${a.path}`),
      keywordParam: after.map((a) => a.path).find((p) => p.includes('keyword')),
      rowCount: await page.evaluate(() => document.body.innerText.match(/共\s*\d+\s*条/)?.[0] || ''),
    };
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/regulations-filter.png');

    // 2) 真实导出：点击导出 -> 等待浏览器下载事件
    const downloadP = page.waitForEvent('download', { timeout: 20000 }).catch(() => null);
    await page.locator('button:has-text("导出")').first().click();
    const dl = await downloadP;
    if (dl) {
      const name = dl.suggestedFilename();
      const target = path.join(DL, name);
      await dl.saveAs(target);
      const size = fs.statSync(target).size;
      out.export = { triggered: true, filename: name, savedPath: target, sizeBytes: size, ext: path.extname(name), nonEmpty: size > 0 };
    } else {
      out.export = { triggered: false, note: '未捕获到下载事件' };
    }
    fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/interaction-filter-export.json', JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
