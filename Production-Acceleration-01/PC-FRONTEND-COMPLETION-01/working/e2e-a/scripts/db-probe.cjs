'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const names = ['hazards','accidents','violation_records','hse_inspection_plans','hse_inspection_tasks','inspection_plan','inspection_task','inspection_record','hazard_record','grid_violation_candidates'];
  for (const name of names) {
    try {
      const cnt = await c.query(`SELECT count(*)::int AS n FROM public.${name}`);
      console.log(`COUNT ${name} = ${cnt.rows[0].n}`);
      const cols = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_name=$1 ORDER BY ordinal_position`, [name]);
      console.log('   cols: ' + cols.rows.map(r => r.column_name).join(', '));
    } catch (e) { console.log(`ERR ${name}: ${e.message}`); }
  }
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
