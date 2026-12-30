'use strict';
const fs = require('fs');
const { Client } = require(process.env.FIX02_PG_MODULE || 'F:/hse-sprint13-fix02/worktrees/candidate/server/node_modules/pg');
const a = process.env.DB_A, b = process.env.DB_B;
(async () => {
  const ca = new Client({ host: '127.0.0.1', port: 55433, user: 'postgres', database: a });
  const cb = new Client({ host: '127.0.0.1', port: 55433, user: 'postgres', database: b });
  await ca.connect(); await cb.connect();
  async function snap(c) {
    const ts = (await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows.map(r => r.table_name);
    const out = {};
    for (const t of ts) {
      const q = `SELECT count(*)::int n, coalesce(md5(string_agg(x::text,'|' ORDER BY x::text)),'') h FROM public."${t}" x`;
      const r = (await c.query(q)).rows[0];
      out[t] = { n: r.n, h: r.h };
    }
    return out;
  }
  const sa = await snap(ca), sb = await snap(cb);
  const diffs = [];
  for (const t of Object.keys(sa)) if (!sb[t] || sb[t].n !== sa[t].n || sb[t].h !== sa[t].h) diffs.push({ table: t, a: sa[t], b: sb[t] || null });
  for (const t of Object.keys(sb)) if (!sa[t]) diffs.push({ table: t, a: null, b: sb[t] });
  const rows = Object.values(sa).reduce((s, x) => s + x.n, 0);
  const result = { dbA: a, dbB: b, tablesA: Object.keys(sa).length, tablesB: Object.keys(sb).length, rowsA: rows, diffs, identical: diffs.length === 0 };
  fs.writeFileSync(process.env.FIX02_OUT || 'F:/hse-sprint13-fix02/evidence/db-compare.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ identical: result.identical, tablesA: result.tablesA, tablesB: result.tablesB, rowsA: result.rowsA, diffs: result.diffs.length }));
  await ca.end(); await cb.end();
})().catch(e => { console.error(e.message); process.exit(1); });