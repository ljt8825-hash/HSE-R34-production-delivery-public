'use strict';
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const tables = [
  ['training_plans', 'title'], ['training_records', 'name'], ['assessment_records', 'assessment_title'],
  ['certificates', 'cert_name'], ['emergency_plans', 'name'], ['emergency_materials', 'name'],
  ['department', 'name'], ['position', 'name'], ['employee', 'name'],
  ['over_age_personnel', 'name'], ['users', 'username'], ['roles', 'name'], ['sys_operation_log', 'username'],
];
(async () => {
  const c = await db();
  const out = {};
  for (const [t, col] of tables) {
    try {
      const r = await c.query(`select count(*)::int total, count(*) filter (where ${col} ilike 'PCFEB%' or ${col} ilike 'pcfeb20270102b%')::int pref from public.${t}`);
      out[t] = { total: r.rows[0].total, prefixActive: r.rows[0].pref };
    } catch (e) { out[t] = { error: e.message.slice(0, 60) }; }
  }
  console.log(JSON.stringify(out, null, 1));
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
