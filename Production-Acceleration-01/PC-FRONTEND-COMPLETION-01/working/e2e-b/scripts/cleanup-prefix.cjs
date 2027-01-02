'use strict';
// Delete only this round's PCFEB prefix rows (probe/leftover). Never touches other data.
const { db } = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
const tables = [
  ['training_plans', 'title', 'PCFEB_20270102%'], ['training_records', 'name', 'PCFEB_20270102%'],
  ['emergency_plans', 'name', 'PCFEB_20270102%'], ['emergency_materials', 'name', 'PCFEB_20270102%'],
  ['department', 'name', 'PCFEB_20270102%'], ['position', 'name', 'PCFEB_20270102%'],
  ['employee', 'name', 'PCFEB_20270102%'], ['users', 'username', 'pcfeb20270102b%'], ['roles', 'name', 'PCFEB_20270102%'],
];
(async () => {
  const c = await db();
  for (const [t, col, pat] of tables) {
    try {
      const r = await c.query(`delete from public.${t} where ${col} ilike $1 returning id`, [pat]);
      if (r.rows.length) console.log(t, 'deleted', r.rows.length);
    } catch (e) { console.log(t, 'ERR', e.message.slice(0, 60)); }
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
