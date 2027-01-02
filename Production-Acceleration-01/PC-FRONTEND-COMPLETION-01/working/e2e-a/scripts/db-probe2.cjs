'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  for (const name of ['employee', 'personnel', 'hse_operation_unit', 'hse_org_unit']) {
    try {
      const cnt = await c.query(`SELECT count(*)::int AS n FROM public.${name}`);
      console.log(`COUNT ${name} = ${cnt.rows[0].n}`);
    } catch (e) { console.log(`ERR ${name}: ${e.message}`); }
  }
  const emp = await c.query(`SELECT id, name, department_id FROM public.employee ORDER BY id LIMIT 8`).catch(() => null);
  if (emp) console.log('employees:', JSON.stringify(emp.rows));
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
