'use strict';
const fs = require('node:fs');
const base = 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs';
const load = (f) => { try { return JSON.parse(fs.readFileSync(`${base}/${f}`, 'utf8')); } catch { return null; } };
const out = {};
for (const f of ['cluster1.json', 'cluster2.json', 'cluster3.json', 'cluster4.json']) {
  const j = load(f);
  if (!j) continue;
  for (const r of j.results || []) {
    const biz = r.api.filter((a) => !a.path.startsWith('/src/') && !a.path.startsWith('/@'));
    out[r.path] = {
      label: r.label,
      rows: r.metrics?.rows, cards: r.metrics?.cards, textLen: r.metrics?.textLen,
      buttons: r.metrics?.buttons,
      emptyHits: r.metrics?.emptyHits, errHits: r.metrics?.errHits,
      navError: r.error,
      api: biz.map((a) => `${a.method} ${a.status} ${a.path}`),
      apiFail: r.apiFail.map((a) => `${a.method} ${a.status} ${a.path}`),
      screenshot: r.screenshot,
    };
  }
}
fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/aggregate-pages.json', JSON.stringify(out, null, 2));
console.log('pages', Object.keys(out).length);
for (const [p, v] of Object.entries(out)) console.log(`${p} | fail=${v.apiFail.length} | ${v.api.join(' ; ')}`);
