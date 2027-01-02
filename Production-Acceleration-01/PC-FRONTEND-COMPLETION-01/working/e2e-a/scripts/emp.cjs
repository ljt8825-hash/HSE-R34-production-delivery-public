'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const r = await c.query(`SELECT id, name FROM public.employee ORDER BY id LIMIT 10`);
  console.log(JSON.stringify(r.rows, null, 1));
  await c.end();
})();
