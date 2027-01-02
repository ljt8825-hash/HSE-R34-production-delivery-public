/* Scan all public text columns in isolated test DB for this round's RUN_ID prefixes. */
'use strict';
const { createRequire } = require('module');
const req = createRequire('F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03/server/package.json');
const { Client } = req('pg');
const fs = require('fs');
(async () => {
  const c = new Client({ host: '127.0.0.1', port: 55437, user: 'postgres', password: '[REDACTED_LOCAL_PG_PLACEHOLDER]', database: 'test_pcfe_01' });
  await c.connect();
  const cols = await c.query(`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('text','character varying','character','json','jsonb') ORDER BY table_name, ordinal_position`);
  const byTable = new Map();
  for (const r of cols.rows) { if (!byTable.has(r.table_name)) byTable.set(r.table_name, []); byTable.get(r.table_name).push(r.column_name); }
  const pats = ['%PCFEA%', '%PCFEB%', '%PCFEC%', '%PCFE20270102%', '%pcfe20270102a%', '%pcfe20270102b%'];
  const hits = [];
  for (const [t, cs] of byTable) {
    const q = `SELECT ${cs.map((col, i) => `COUNT(*) FILTER (WHERE ${cs.map((c2) => `"${c2}"::text LIKE '${pats[0]}' OR "${c2}"::text LIKE '${pats[1]}' OR "${c2}"::text LIKE '${pats[2]}' OR "${c2}"::text LIKE '${pats[3]}' OR "${c2}"::text LIKE '${pats[4]}' OR "${c2}"::text LIKE '${pats[5]}'`).join(' OR ')} || '')`).join('')} FROM "public"."${t}"`;
    // simpler per-column count query to avoid huge expression
    for (const col of cs) {
      const where = pats.map((p) => `"${col}"::text LIKE '${p}'`).join(' OR ');
      let n = 0; try { const rr = await c.query(`SELECT count(*)::int AS n FROM "public"."${t}" WHERE ${where}`); n = rr.rows[0].n; } catch (e) { n = -1; }
      if (n > 0) hits.push({ table: t, column: col, count: n });
    }
  }
  const out = { scannedAt: new Date().toISOString(), prefixes: pats, hitCount: hits.reduce((a, b) => a + b.count, 0), hits };
  fs.writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/evidence/test-data-residual.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await c.end();
})().catch((e) => { console.error(e); process.exit(1); });
