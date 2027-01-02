'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const r = await c.query(`SELECT id, description, level, accident_date, involved_person, status, is_deleted FROM public.accidents ORDER BY id DESC LIMIT 5`);
  console.log(JSON.stringify(r.rows, null, 1));
  await c.end();
})();
