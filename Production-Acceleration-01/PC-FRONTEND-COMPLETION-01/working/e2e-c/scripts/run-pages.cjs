'use strict';
/**
 * e2e-c 通用页面遍历器：真实登录 -> 逐页 goto -> 采集 API / 页面指标 / 错误 / 截图。
 * 读取 PAGES_JSON（JSON 数组），输出 results 到 OUT_JSON。只读遍历，不写入。
 */
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
const PAGES = JSON.parse(fs.readFileSync(process.env.PAGES_JSON, 'utf8'));
const OUT = process.env.OUT_JSON;
const SHOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots';

(async () => {
  let browser, ctx, page;
  const results = [];
  let loginUrl;
  try {
    let loginOk = false;
    for (let attempt = 1; attempt <= 3 && !loginOk; attempt += 1) {
      const b = await H.launch();
      browser = b.browser; ctx = b.ctx; page = b.page;
      try {
        loginUrl = await H.login(page);
        loginOk = true;
        console.log('LOGIN_OK', loginUrl, 'attempt', attempt);
      } catch (le) {
        console.log('LOGIN attempt', attempt, 'failed:', String(le.message || le).slice(0, 120));
        await browser.close();
        await new Promise((r) => setTimeout(r, 12000));
      }
    }
    if (!loginOk) throw new Error('login failed after retries');
    {
    for (const p of PAGES) {
      const slug = p.slug || p.path.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const rec = { path: p.path, label: p.label, expect: p.expect || 'list', api: [], apiFail: [], errors: [], consoleErrors: [], pageErrors: [] };
      const track = H.track(page);
      try {
        await page.goto(`${H.BASE}${p.path}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(2200);
        await page.waitForTimeout(800);
      const has429 = () => track.api.some((a) => a.status === 429);
      let attempt = 0;
      while (has429() && attempt < 3) {
        attempt += 1;
        await page.waitForTimeout(12000);
        await page.goto(`${H.BASE}${p.path}`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(2200);
      }
      const met = await page.evaluate(() => {
          const txt = document.body.innerText || '';
          const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
          const btns = Array.from(document.querySelectorAll('button')).filter(vis).map((b) => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 50);
          const rows = Array.from(document.querySelectorAll('table tbody tr, .n-data-table-tr')).filter(vis).length;
          const cards = Array.from(document.querySelectorAll('.n-card')).filter(vis).length;
          const inputs = Array.from(document.querySelectorAll('input,textarea,.n-base-selection')).filter(vis).length;
          const emptyWords = ['暂无数据', '暂无相关数据', '无数据', '没有数据', '暂无记录', '暂无内容', '暂无信息', '暂无任务', '敬请期待', '开发中', '建设中', '待开发', '占位', '演示数据', '示例数据'];
          const errWords = ['加载失败', '请求失败', '网络错误', '接口异常', '服务异常', '页面不存在', '无权限访问', '403', '404', '500'];
          return {
            finalUrl: location.href, title: document.title, textLen: txt.length, excerpt: txt.slice(0, 600).replace(/\n+/g, ' | '),
            buttons: btns, rows, cards, inputs,
            emptyHits: emptyWords.filter((w) => txt.includes(w)),
            errHits: errWords.filter((w) => txt.includes(w)),
            hasLoginForm: !!document.querySelector('input[type="password"]'),
          };
        });
        rec.metrics = met;
        rec.redirectedLogin = met.finalUrl.includes('/auth/login') || met.hasLoginForm;
        rec.api = track.api.slice();
        rec.apiFail = track.api.filter((a) => a.status >= 400);
        rec.consoleErrors = track.errors.slice();
        const shotFile = `${SHOT}/${slug}.jpg`;
        await H.shot(page, shotFile);
        rec.screenshot = shotFile;
        console.log(`${p.path} api=${rec.api.length} fail=${rec.apiFail.length} rows=${met.rows} cards=${met.cards} text=${met.textLen} empty=${JSON.stringify(met.emptyHits)} err=${JSON.stringify(met.errHits)}`);
      } catch (e) {
        rec.error = String(e.message || e).slice(0, 400);
        console.log(`${p.path} NAV_ERROR ${rec.error}`);
      }
      results.push(rec);
    }
    fs.writeFileSync(OUT, JSON.stringify({ loginUrl, finishedAt: new Date().toISOString(), results }, null, 2));
    console.log('DONE', OUT);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
