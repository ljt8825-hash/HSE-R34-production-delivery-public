'use strict';
const fs = require('node:fs');
const r = JSON.parse(fs.readFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b/result.json', 'utf8'));
for (const [k, v] of Object.entries(r.results)) {
  if (k.startsWith('_')) { console.log(k, String(v).slice(0, 500)); continue; }
  console.log(`\n### ${k} [${v.status}] ${v.title || ''}`);
  console.log('pages:', (v.pages || []).map((p) => `${p.route} rows=${p.rows} api=${p.api.length}`).join(' ; '));
  for (const w of v.writes || []) {
    console.log(`  WRITE ${w.kind || ''}: api=${w.api} status=${w.apiStatus} db=${w.dbVerified} id=${w.rowId} refresh=${w.refreshVisible} blocked=${w.blockedReason || '-'}`);
  }
  console.log('  cleanup:', JSON.stringify(v.cleanup, null, 1).slice(0, 800));
  console.log('  notes:', (v.notes || []).join(' | '));
}
console.log('\nFATAL:', r.results._fatal || 'none');
