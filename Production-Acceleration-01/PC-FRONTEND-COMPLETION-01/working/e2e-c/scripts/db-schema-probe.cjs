/**
 * PG 只读 schema probe for e2e-c (isolated DB test_pcfe_01).
 * Lists tables + columns for the modules in scope and row counts.
 */
'use strict';
const fs = require('node:fs');
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');

(async () => {
  const c = await H.db();
  const tables = (await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name`)).rows.map((r) => r.table_name);
  const focus = tables.filter((t) => /hazard|risk|regulation|standard|transfer|responsibility|insurance|training|workflow|todo|task|report|ledger|violation|fire|grid|driver|objective|budget/i.test(t));
  const out = {};
  for (const t of focus) {
    const cols = (await c.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [t])).rows.map((r) => `${r.column_name}:${r.data_type}`);
    const cnt = (await c.query(`SELECT count(*)::int AS n FROM "public"."${t}"`)).rows[0].n;
    out[t] = { count: cnt, columns: cols };
  }
  fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/db-schema.json', JSON.stringify({ totalTables: tables.length, focus: out }, null, 2));
  for (const t of focus) console.log(`${t} (n=${out[t].count})`);
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
