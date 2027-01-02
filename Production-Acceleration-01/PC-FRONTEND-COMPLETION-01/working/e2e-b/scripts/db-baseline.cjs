'use strict';
const fs = require('node:fs');
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const tables = [
  ['training_plans', 'title'], ['training_records', 'name'], ['assessment_records', 'assessment_title'],
  ['certificates', 'cert_name'], ['emergency_plans', 'name'], ['emergency_materials', 'name'],
  ['department', 'name'], ['departments', 'name'], ['position', 'name'], ['employee', 'name'],
  ['personnel', 'name'], ['over_age_personnel', 'name'], ['users', 'username'], ['roles', 'name'],
  ['sys_operation_log', 'username'],
];
(async () => {
  const c = await db();
  const out = { capturedAt: new Date().toISOString(), counts: {} };
  for (const [t, col] of tables) {
    try {
      const r = await c.query(`SELECT count(*)::int n FROM public.${t}`);
      const pref = await c.query(`SELECT count(*)::int n FROM public.${t} WHERE ${col} ILIKE 'PCFEB_20270102%'`);
      out.counts[t] = { total: r.rows[0].n, prefixRows: pref.rows[0].n };
    } catch (e) { out.counts[t] = { error: e.message.slice(0, 80) }; }
  }
  await c.end();
  fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b/db/baseline.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => { console.error(e.message); process.exit(1); });
