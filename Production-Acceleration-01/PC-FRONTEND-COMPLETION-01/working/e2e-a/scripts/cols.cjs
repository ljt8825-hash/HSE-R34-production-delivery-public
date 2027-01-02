'use strict';
const h = require('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const c = await h.db();
  const r = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_name='accidents' ORDER BY ordinal_position`);
  console.log(r.rows.map(x => x.column_name).join('\n'));
  await c.end();
})();
