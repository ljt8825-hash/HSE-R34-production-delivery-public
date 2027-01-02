'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const cols = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_name='employee' ORDER BY ordinal_position`);
  console.log('COLS:', cols.rows.map(r => r.column_name).join(', '));
  const r = await c.query(`SELECT * FROM public.employee ORDER BY id LIMIT 5`);
  console.log(JSON.stringify(r.rows, null, 1).slice(0, 2000));
  await c.end();
})();
