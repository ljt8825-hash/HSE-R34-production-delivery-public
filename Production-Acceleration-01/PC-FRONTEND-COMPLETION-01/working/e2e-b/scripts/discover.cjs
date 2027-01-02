'use strict';
// Discovery pass: login -> visit each target route -> record API calls, controls, rows, excerpt.
const fs = require('node:fs');
const path = require('node:path');
const H = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');

const OUT = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b';
const SHOT = `${OUT}/screenshots/discover`;
fs.mkdirSync(SHOT, { recursive: true });

const ROUTES = [
  ['training-plans', '/training/plans'],
  ['training-records-manage', '/training/records-manage'],
  ['training-exam-results', '/training/exam-results'],
  ['training-certificates', '/training/certificates'],
  ['emergency-plans', '/emergency/plans'],
  ['emergency-materials', '/emergency/materials'],
  ['personnel-employee', '/personnel/employee'],
  ['personnel-profile', '/personnel/profile'],
  ['personnel-import', '/personnel/import'],
  ['personnel-over-age', '/personnel/over-age'],
  ['personnel-departments', '/personnel/departments'],
  ['personnel-positions', '/personnel/positions'],
  ['system-users', '/system/users'],
  ['system-roles', '/system/roles'],
  ['system-audit', '/system/audit'],
];

(async () => {
  const { browser, ctx, page } = await H.launch();
  const loginUrl = await H.login(page);
  const results = [];
  for (const [slug, route] of ROUTES) {
    const api = []; const errors = [];
    page.on('response', (res) => { const u = res.url(); if (u.includes('/api/')) { let p = u; try { const x = new URL(u); p = x.pathname + x.search; } catch {} api.push({ method: res.request().method(), status: res.status(), path: p }); } });
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    const rec = { slug, route };
    try {
      await page.goto(`${H.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2000);
      const facts = await page.evaluate(() => {
        const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const txt = (document.body.innerText || '').replace(/\r/g, '');
        const btns = Array.from(document.querySelectorAll('button')).filter(vis).map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 40);
        const inputs = Array.from(document.querySelectorAll('input,textarea')).filter(vis).map((i) => ({ type: i.type, placeholder: i.placeholder || '', name: i.name || '' })).slice(0, 30);
        const selects = Array.from(document.querySelectorAll('.n-base-selection, .n-select')).filter(vis).length;
        const rows = Array.from(document.querySelectorAll('table tbody tr, .n-data-table-tr')).filter(vis).length;
        const emptyWords = ['暂无数据', '暂无相关数据', '无数据', '没有数据', '暂无记录', '敬请期待', '开发中', '建设中', '待开发', '占位', '演示数据', '示例数据'].filter((w) => txt.includes(w));
        const errWords = ['加载失败', '请求失败', '网络错误', '接口异常', '服务异常', '无权限', '403', '404', '500'].filter((w) => txt.includes(w));
        return { url: location.href, textLen: txt.length, excerpt: txt.slice(0, 500).replace(/\n+/g, ' | '), btns, inputs, selects, rows, emptyWords, errWords };
      });
      Object.assign(rec, facts, { api, errors });
      await H.shot(page, `${SHOT}/${slug}.jpg`);
    } catch (e) { rec.error = String(e.message || e).slice(0, 300); rec.api = api; rec.errors = errors; }
    console.log(`\n=== ${route} rows=${rec.rows} btns=${(rec.btns || []).length} api=${api.length} err=${rec.error || ''}`);
    console.log('API:', api.map((a) => `${a.method}${a.status}${a.path}`).join(' | '));
    console.log('BTN:', (rec.btns || []).join(' / '));
    console.log('EXCERPT:', (rec.excerpt || '').slice(0, 220));
    results.push(rec);
  }
  fs.writeFileSync(`${OUT}/discover.json`, JSON.stringify({ loginUrl, finishedAt: new Date().toISOString(), results }, null, 2));
  await browser.close();
})().catch(async (e) => { console.error('FATAL', e.stack || e); process.exit(1); });
