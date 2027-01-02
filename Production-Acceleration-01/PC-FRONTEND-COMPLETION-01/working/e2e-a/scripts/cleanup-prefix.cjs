'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const LIKE = 'PCFEA_20270102%';
(async () => {
  const c = await h.db();
  const tables = [
    ['hazards', 'description'],
    ['accidents', 'description'],
    ['inspection_plan', 'plan_name'],
    ['inspection_task', 'task_name'],
    ['violation_records', 'description'],
  ];
  for (const [t, col] of tables) {
    try {
      const before = (await c.query(`SELECT count(*)::int n FROM public.${t} WHERE ${col} LIKE $1`, [LIKE])).rows[0].n;
      // tasks first (FK to plan), then plans
      if (t === 'inspection_task') {
        const d = await c.query(`DELETE FROM public.${t} WHERE ${col} LIKE $1 RETURNING id`, [LIKE]);
        console.log(`${t}: deleted ${d.rows.length} (was ${before})`);
      } else {
        const d = await c.query(`DELETE FROM public.${t} WHERE ${col} LIKE $1 RETURNING id`, [LIKE]);
        console.log(`${t}: deleted ${d.rows.length} (was ${before})`);
      }
    } catch (e) { console.log(`ERR ${t}: ${e.message}`); }
  }
  await c.end();
})();
