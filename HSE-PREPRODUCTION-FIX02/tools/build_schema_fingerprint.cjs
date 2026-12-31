'use strict';
/**
 * Generates server/db/migrations/schema-fingerprint.json.
 * Canonical baseline structure is taken from a clean database initialized with the
 * repository migrations; compatibility is constrained to structures also present in
 * the captured complete 199-table legacy schema (so complete historical databases are
 * adoptable while partial/divergent databases fail closed).
 */
const fs = require('fs');
const crypto = require('crypto');
const { Client } = require('F:/hse-preproduction-fix02/worktrees/code/server/node_modules/pg');
const OUT = process.argv[2];
const CLEAN_DB = process.argv[3] || 'test_hse_fix02_clean_ref';
const LEGACY_DB = process.argv[4] || 'test_hse_fix02_legacy_src';
const HOST = { host: '127.0.0.1', port: 55432, user: 'postgres' };
function toArr(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.startsWith('{') && v.endsWith('}')) return v.slice(1, -1).split(',').filter(Boolean).map(s => s.replace(/^"|"$/g, ''));
  return v == null ? [] : [v];
}

function normType(dataType) {
  const t = String(dataType || '').toLowerCase();
  if (['smallint', 'integer', 'bigint'].includes(t)) return 'integer';
  if (['character varying', 'character', 'text', 'varchar'].includes(t)) return 'string';
  if (['timestamp without time zone', 'timestamp with time zone', 'date'].includes(t)) return t.startsWith('timestamp') ? 'timestamp' : 'date';
  if (['numeric', 'decimal', 'real', 'double precision'].includes(t)) return 'numeric';
  if (['json', 'jsonb'].includes(t)) return 'json';
  if (['boolean'].includes(t)) return 'boolean';
  return t;
}
function normIndex(def) {
  return String(def)
    .replace(/"/g, '')
    .replace(/public\./g, '')
    .replace(/::character varying/g, '')
    .replace(/::text/g, '')
    .replace(/::timestamp without time zone/g, '')
    .replace(/::timestamp with time zone/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
    .replace(/\s+,/g, ',')
    .toLowerCase().trim();
}
async function snapshot(db) {
  const c = new Client({ ...HOST, database: db }); await c.connect();
  const tables = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='public'`)).rows.map(r => r.tablename);
  const cols = (await c.query(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public'`)).rows;
  const pk = (await c.query(`SELECT t.relname table_name, array_agg(a.attname ORDER BY k.ord) AS columns FROM pg_constraint con JOIN pg_class t ON t.oid=con.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum WHERE n.nspname='public' AND con.contype='p' GROUP BY t.relname`)).rows;
  const cons = (await c.query(`SELECT t.relname table_name, con.contype, con.conname, pg_get_constraintdef(con.oid) def, array_agg(a.attname ORDER BY k.ord) FILTER (WHERE a.attname IS NOT NULL) AS columns, confrelid::regclass::text AS ref_table FROM pg_constraint con JOIN pg_class t ON t.oid=con.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum WHERE n.nspname='public' AND con.contype IN ('f','u') GROUP BY t.relname, con.contype, con.conname, con.oid, confrelid`)).rows;
  const idx = (await c.query(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public'`)).rows;
  await c.end(); return { tables, cols, pk, cons, idx };
}
function fkSig(r){return `${r.table_name}|${toArr(r.columns).join(',')}|${r.ref_table.replace(/^public\./,'')}|${String(r.def).match(/REFERENCES\s+([^(]+)\((.*?)\)/i)?.[2]?.replace(/\s/g,'').toLowerCase()||''}`;}
(async () => {
  const clean = await snapshot(CLEAN_DB); const legacy = await snapshot(LEGACY_DB);
  const cleanTables = new Set(clean.tables); const legacyTables = new Set(legacy.tables);
  const tables = [...cleanTables].filter(t => legacyTables.has(t) && t !== 'schema_migrations').sort();
  const tableSet = new Set(tables);
  const legacyCols = new Map(legacy.cols.map(r => [`${r.table_name}.${r.column_name}`, r]));
  const columns = {};
  for (const r of clean.cols) {
    if (!tableSet.has(r.table_name)) continue;
    const k = `${r.table_name}.${r.column_name}`; const l = legacyCols.get(k); if (!l) continue;
    const ct = normType(r.data_type), lt = normType(l.data_type); if (ct !== lt) continue;
    (columns[r.table_name] ||= {})[r.column_name] = { type: ct, nullable: r.is_nullable === 'YES' };
  }
  const cleanPk = new Map(clean.pk.map(r => [r.table_name, toArr(r.columns)])); const legacyPk = new Map(legacy.pk.map(r => [r.table_name, toArr(r.columns)]));
  const primaryKeys = {};
  for (const [t, cols] of [...cleanPk].sort()) { if (!tableSet.has(t)) continue; const l = legacyPk.get(t); if (l && l.join(',') === cols.join(',')) primaryKeys[t] = cols; }
  const legacyUnique = new Map(); for (const r of legacy.cons.filter(r=>r.contype==='u')) legacyUnique.set(`${r.table_name}|${toArr(r.columns).join(',')}`, r);
  const uniqueConstraints = [];
  for (const r of clean.cons.filter(r=>r.contype==='u')) { const sig=`${r.table_name}|${toArr(r.columns).join(',')}`; if (legacyUnique.has(sig)) uniqueConstraints.push({ table: r.table_name, columns: toArr(r.columns), name: r.conname }); }
  uniqueConstraints.sort((a,b)=>`${a.table}|${a.columns}`.localeCompare(`${b.table}|${b.columns}`));
  const legacyFk = new Map(); for (const r of legacy.cons.filter(r=>r.contype==='f')) legacyFk.set(fkSig(r), r);
  const foreignKeys = [];
  for (const r of clean.cons.filter(r=>r.contype==='f')) { const sig=fkSig(r); if (!legacyFk.has(sig)) continue; const m=String(r.def).match(/FOREIGN KEY \((.*?)\) REFERENCES ([^(]+)\((.*?)\)/i); if(!m) continue; foreignKeys.push({ table: r.table_name, columns: toArr(r.columns), referencesTable: m[2].replace(/^public\./,'').trim(), referencesColumns: m[3].split(',').map(s=>s.trim().replace(/"/g,'')) }); }
  foreignKeys.sort((a,b)=>`${a.table}|${a.columns}|${a.referencesTable}`.localeCompare(`${b.table}|${b.columns}|${b.referencesTable}`));
  const legacyIdx = new Map(); for (const r of legacy.idx) { const k = `${r.tablename}|${normIndex(r.indexdef)}`; legacyIdx.set(k, r); }
  const indexes = [];
  for (const r of clean.idx) { if (!tableSet.has(r.tablename)) continue; const n = normIndex(r.indexdef); if (!legacyIdx.has(`${r.tablename}|${n}`)) continue; indexes.push({ table: r.tablename, name: r.indexname, unique: /^CREATE UNIQUE/i.test(r.indexdef), definition: r.indexdef.replace(/^CREATE (UNIQUE )?INDEX \S+ ON /i,'ON ').replace(/public\./g,'') }); }
  indexes.sort((a,b)=>`${a.table}|${a.name}`.localeCompare(`${b.table}|${b.name}`));
  const fp = {
    version: 'HSE-PREPRODUCTION-FIX02-SCHEMA-FINGERPRINT-1.0.0',
    description: 'Baseline + 001..011 core structural fingerprint; compatibility intersection with captured 199-table historical schema.',
    source: { cleanReference: '000_baseline_schema.sql + 001,005-011 clean initialization', legacyReference: 'legacy-base-schema.sql captured 199-table historical schema', cleanTables: clean.tables.length, legacyTables: legacy.tables.length },
    counts: { tables: tables.length, columns: Object.values(columns).reduce((n,t)=>n+Object.keys(t).length,0), primaryKeys: Object.keys(primaryKeys).length, foreignKeys: foreignKeys.length, uniqueConstraints: uniqueConstraints.length, indexes: indexes.length },
    tables, columns, primaryKeys, foreignKeys, uniqueConstraints, indexes,
  };
  const text = JSON.stringify(fp, null, 2) + '\n';
  fs.writeFileSync(OUT, text, 'utf8');
  console.log(JSON.stringify({ out: OUT, bytes: Buffer.byteLength(text), sha256: crypto.createHash('sha256').update(text).digest('hex'), counts: fp.counts }, null, 2));
})().catch(e=>{console.error(e);process.exit(1)});
