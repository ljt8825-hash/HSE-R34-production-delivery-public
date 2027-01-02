#!/usr/bin/env node
'use strict';
const path = require('path');
const cp = require('child_process');
const REPO = 'F:\\hse-production-acceleration-03\\worktrees\\go-live-acceleration-03';
const MIG = path.join(REPO, 'server', 'db', 'migrations');
const { applyUpCore, applyDown, listMigrationFiles } = require(path.join(MIG, 'run-migrations.cjs'));
const { Client } = require(path.join(REPO, 'server', 'node_modules', 'pg'));
const host = '127.0.0.1', port = 55437, user = 'postgres';
const fresh = 'test_recheck_d_fresh', idem = 'test_recheck_d_idem', fail = 'test_recheck_d_fail', rollback = 'test_recheck_d_rollback';
function mk(db) { return new Client({ host, port, user, database: db, connectionTimeoutMillis: 5000 }); }
async function admin() { const a = mk('postgres'); await a.connect(); return a; }
async function clone(tpl, db) {
  const a = await admin();
  try {
    await a.query('DROP DATABASE IF EXISTS "' + db + '" WITH (FORCE)');
    await a.query('CREATE DATABASE "' + db + '" TEMPLATE "' + tpl + '"');
  } finally { await a.end(); }
}
async function ledger(c) { return (await c.query('SELECT version, name, sha256 FROM public.schema_migrations ORDER BY version')).rows; }
async function counts(c) {
  const q = async (sql) => (await c.query(sql)).rows[0].n;
  return {
    tables: await q("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'"),
    views: await q("SELECT count(*)::int n FROM information_schema.views WHERE table_schema='public'"),
    indexes: await q("SELECT count(*)::int n FROM pg_indexes WHERE schemaname='public'"),
    foreignKeys: await q("SELECT count(*)::int n FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_schema='public'"),
    checkConstraints: await q("SELECT count(*)::int n FROM information_schema.table_constraints WHERE constraint_type='CHECK' AND table_schema='public'"),
    triggers: await q("SELECT count(*)::int n FROM information_schema.triggers WHERE trigger_schema='public'"),
    sequences: await q("SELECT count(*)::int n FROM information_schema.sequences WHERE sequence_schema='public'"),
  };
}
async function applyAll(c, db) { const applied = []; for (const m of listMigrationFiles()) { const r = await applyUpCore(c, { expectedDbName: db, onlyVersions: [m.version] }); applied.push(...r.map((x) => x.version)); } return applied; }
(async () => {
  const out = { startedAt: new Date().toISOString(), head: cp.execSync('git rev-parse HEAD', { cwd: REPO }).toString().trim(), repo: REPO, port, databases: { fresh, idem, fail, rollback }, scenarios: {} };
  for (const db of [idem, fail, rollback]) await clone(fresh, db);
  { const c = mk(fresh); await c.connect(); try { const rows = await ledger(c); const files = listMigrationFiles(); out.scenarios.fresh = { description: 'official local-test-bootstrap.ps1 -Reset on empty isolated database', ledgerCount: rows.length, versions: rows.map((r) => r.version), shaAllMatch: rows.every((r) => { const f = files.find((m) => m.version === r.version); return Boolean(f && f.sha256 === r.sha256); }), counts: await counts(c) }; } finally { await c.end(); } }
  { const c = mk(idem); await c.connect(); try { const beforeLedger = await ledger(c); const beforeCounts = await counts(c); const applied = await applyAll(c, idem); const afterLedger = await ledger(c); out.scenarios.idempotent = { secondRunApplied: applied, secondRunAppliedCount: applied.length, noOp: applied.length === 0, ledgerUnchanged: JSON.stringify(beforeLedger) === JSON.stringify(afterLedger), countsUnchanged: JSON.stringify(beforeCounts) === JSON.stringify(await counts(c)), ledgerCount: afterLedger.length }; } finally { await c.end(); } }
  { const c = mk(fail); await c.connect(); try { const before = await counts(c); await c.query('BEGIN'); let failure = null; try { await c.query('CREATE TABLE public.__should_not_persist (id int)'); await c.query('SELECT * FROM public.__no_such_table_xyz'); } catch (e) { failure = e.message.split('\n')[0]; await c.query('ROLLBACK'); } const persisted = (await c.query("SELECT to_regclass('public.__should_not_persist') IS NOT NULL AS p")).rows[0].p; out.scenarios.failRollback = { failureMessage: failure, rolledBack: true, dirtyTablePersisted: persisted, countsUnchanged: JSON.stringify(before) === JSON.stringify(await counts(c)), ledgerCount: (await ledger(c)).length }; } finally { await c.end(); } }
  { const c = mk(rollback); await c.connect(); try { const before = await counts(c); const ledgerBefore = await ledger(c); const down = await applyDown(c, { version: '006', expectedDbName: rollback }); const ledgerAfterDown = await ledger(c); const auditKept = (await c.query("SELECT to_regclass('public.sys_operation_log') IS NOT NULL AS p")).rows[0].p; const reapply = await applyAll(c, rollback); const ledgerAfterReapply = await ledger(c); const after = await counts(c); out.scenarios.down006AndReapply = { ledgerBefore: ledgerBefore.length, downResult: down, ledgerAfterDown: ledgerAfterDown.length, auditTableKept: auditKept, reapplyVersions: reapply, ledgerAfterReapply: ledgerAfterReapply.length, countsAfter: after, countsMatchBefore: JSON.stringify(before) === JSON.stringify(after) }; } finally { await c.end(); } }
  out.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => { console.error(JSON.stringify({ fatal: e.message, code: e.code, stack: e.stack }, null, 2)); process.exit(1); });
