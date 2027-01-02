'use strict';
// Read-only DB probe: list relevant tables + counts + sample columns. Isolated test_pcfe_01 only.
const path = require('node:path');
const { db } = require(path.resolve('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-shared/pcfe-e2e-helper.cjs'));

(async () => {
  const c = await db();
  const res = await c.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name`);
  const names = res.rows.map((r) => r.table_name);
  const pats = /train|emergency|material|drill|employee|personnel|depart|position|user|role|audit|certif|exam|record|hazard|plan/i;
  const rel = names.filter((n) => pats.test(n));
  console.log('TOTAL_TABLES', names.length);
  for (const t of rel) {
    const col = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [t]);
    const cnt = await c.query(`SELECT count(*)::int AS n FROM public.${t}`);
    console.log(`\nTABLE ${t} rows=${cnt.rows[0].n} cols=${col.rows.map((x) => x.column_name).join(',')}`);
  }
  await c.end();
})().catch((e) => { console.error('DB ERR', e.message); process.exit(1); });
