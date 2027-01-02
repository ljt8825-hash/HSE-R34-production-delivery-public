'use strict';
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await db();
  for (const [t, col] of [['employee', 'name'], ['department', 'name'], ['training_plans', 'title'], ['training_records', 'name'], ['emergency_plans', 'name'], ['emergency_materials', 'name'], ['position', 'name'], ['users', 'username'], ['roles', 'name']]) {
    const r = await c.query(`select id, ${col} from public.${t} where ${col} ilike 'PCFEB%'`);
    if (r.rows.length) console.log(t, JSON.stringify(r.rows));
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
