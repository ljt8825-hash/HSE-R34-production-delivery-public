'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  for (const t of ['employee_assignment', 'employee_relation', 'hse_employee_org', 'hse_employee_relation']) {
    try {
      const n = (await c.query(`SELECT count(*)::int n FROM public.${t}`)).rows[0].n;
      console.log(t, n);
      if (n > 0) { const r = await c.query(`SELECT * FROM public.${t} LIMIT 5`); console.log(JSON.stringify(r.rows, null, 1).slice(0, 1200)); }
    } catch (e) { console.log(t, 'ERR', e.message); }
  }
  await c.end();
})();
