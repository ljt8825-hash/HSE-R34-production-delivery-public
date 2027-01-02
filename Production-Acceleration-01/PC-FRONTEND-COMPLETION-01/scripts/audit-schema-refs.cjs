/* Static scan of server code SQL table references vs isolated bootstrap DB schema (read-only). */
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const WT = 'F:/hse-production-acceleration-03/worktrees/go-live-acceleration-03';
const req = createRequire(`${WT}/server/package.json`);
const { Client } = req('pg');
const ROOT = 'F:/HSE-PC-FRONTEND-COMPLETION-01';
const SKIP_DIRS = new Set(['node_modules', 'tests', '__tests__', 'test', 'scripts', '.git', 'logs', 'uploads']);
const SQL_KW = new Set(['select','from','where','join','inner','left','right','full','outer','on','and','or','as','set','values','lateral','only','table','if','not','exists','unnest','generate_series','jsonb_array_elements','jsonb_each','json_to_recordset','json_array_elements','json_each','regexp_split_to_table','dual','t','x','s','v','a','b','c','d','e','r','i','u','p','g','l','o','q','w','z']);
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out); }
    else if (e.isFile() && /\.(js|cjs|mjs)$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) out.push(path.join(dir, e.name));
  }
}
(async () => {
  const files = []; walk(`${WT}/server`, files);
  const c = new Client({ host: '127.0.0.1', port: 55437, user: 'postgres', password: '[REDACTED_LOCAL_PG_PLACEHOLDER]', database: 'test_pcfe_01' });
  await c.connect();
  const r = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
  const existing = new Set(r.rows.map((x) => x.table_name));
  await c.end();
  const refs = new Map();
  const re = /\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi;
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    let m; while ((m = re.exec(txt))) {
      const name = m[1].toLowerCase();
      if (SQL_KW.has(name) || name.length < 3) continue;
      if (!refs.has(name)) refs.set(name, new Set());
      refs.get(name).add(path.relative(`${WT}/server`, f).replace(/\\/g, '/'));
    }
  }
  const missing = [];
  for (const [name, fsSet] of refs) {
    if (!existing.has(name)) missing.push({ table: name, refCount: fsSet.size, files: Array.from(fsSet).sort().slice(0, 25) });
  }
  missing.sort((a, b) => b.refCount - a.refCount || a.table.localeCompare(b.table));
  const out = { scannedFiles: files.length, existingTables: existing.size, referencedTables: refs.size, missingCount: missing.length, missing };
  fs.writeFileSync(`${ROOT}/evidence/schema-missing-tables-static.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ scannedFiles: files.length, existingTables: existing.size, referencedTables: refs.size, missingCount: missing.length }));
  for (const x of missing.slice(0, 80)) console.log(`${x.table} (${x.refCount}) ${x.files.slice(0, 6).join(',')}`);
})().catch((e) => { console.error(e); process.exit(1); });
