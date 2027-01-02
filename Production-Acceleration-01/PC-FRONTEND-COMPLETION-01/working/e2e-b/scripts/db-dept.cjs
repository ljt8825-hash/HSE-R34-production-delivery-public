'use strict';
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await db();
  const cols = await c.query(`select column_name from information_schema.columns where table_name='department'`);
  console.log('COLS', cols.rows.map((r) => r.column_name).join(','));
  const r = await c.query('select * from public.department');
  console.log('DEPT', JSON.stringify(r.rows, null, 1));
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
