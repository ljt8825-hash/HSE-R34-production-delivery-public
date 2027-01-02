'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const checks = [
    ['hazards', "description", `PCFEA_20270102-%`],
    ['accidents', "description", `PCFEA_20270102-%`],
    ['inspection_plan', "plan_name", `PCFEA_20270102-%`],
    ['inspection_task', "task_name", `PCFEA_20270102-%`],
    ['violation_records', "description", `PCFEA_20270102-%`],
  ];
  for (const [table, col, like] of checks) {
    try {
      const r = await c.query(`SELECT count(*)::int n FROM public.${table} WHERE ${col} LIKE $1`, [like]);
      console.log(`${table}.${col} = ${r.rows[0].n}`);
      if (r.rows[0].n > 0) {
        const rows = await c.query(`SELECT * FROM public.${table} WHERE ${col} LIKE $1 ORDER BY id DESC LIMIT 5`, [like]);
        console.log(JSON.stringify(rows.rows, null, 1).slice(0, 1500));
      }
    } catch (e) { console.log(`ERR ${table}: ${e.message}`); }
  }
  await c.end();
})();
