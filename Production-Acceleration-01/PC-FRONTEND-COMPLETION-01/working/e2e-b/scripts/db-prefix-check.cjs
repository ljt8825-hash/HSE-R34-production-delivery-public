'use strict';
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await db();
  for (const [t, col] of [['training_plans', 'title'], ['training_records', 'name'], ['emergency_plans', 'name'], ['emergency_materials', 'name'], ['department', 'name'], ['position', 'name'], ['employee', 'name'], ['users', 'username'], ['roles', 'name']]) {
    const r = await c.query(`select count(*)::int n from public.${t} where ${col} ilike 'PCFEB%'`);
    console.log(t, r.rows[0].n);
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
