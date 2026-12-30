#!/usr/bin/env node
'use strict';
/**
 * Sprint-08 A1 isolated PostgreSQL verification for migration 010.
 * Guardrails: host must be 127.0.0.1, port must not be 5432, DB name must start test_sprint08_010_.
 * Uses one disposable test database and resets schema public per scenario.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require(require.resolve('pg', { paths: [path.resolve(__dirname, '../../../server')] }));

const HOST = process.env.TEST_PG_HOST || '127.0.0.1';
const PORT = Number(process.env.TEST_PG_PORT || 55432);
const USER = process.env.TEST_PG_USER || 'postgres';
if (HOST !== '127.0.0.1' || PORT === 5432) {
  console.error('Refusing non-isolated PG target (must be 127.0.0.1 and not 5432)');
  process.exit(2);
}
const MIGRATION_SQL = fs.readFileSync(path.resolve(__dirname, '../../../server/db/migrations/010_r04_mobile_v1_operations.sql'), 'utf8');
const MIGRATION_SHA = crypto.createHash('sha256').update(MIGRATION_SQL).digest('hex');
const LEDGER_DDL = `CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version varchar(64) PRIMARY KEY, name varchar(255) NOT NULL, sha256 char(64) NOT NULL,
  execution_ms integer NOT NULL DEFAULT 0, applied_at timestamptz NOT NULL DEFAULT now())`;
const DB_NAME = `test_sprint08_010_${Date.now()}_${process.pid}`;
const EXPECTED_INDEXES = [
  'ux_hazards_client_request_id', 'idx_hazards_township', 'idx_hazards_submitter', 'idx_hazards_assignee',
  'ux_gir_client_request_id', 'idx_gir_submitter', 'idx_gir_town',
  'ux_mobile_dispatch_client_request_id', 'idx_mobile_dispatch_assignee', 'idx_mobile_dispatch_assigner', 'idx_mobile_dispatch_record',
];
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'ok' : 'not ok'} - ${name}${detail ? ` (${detail})` : ''}`);
}
async function admin(sql) {
  const pool = new Pool({ host: HOST, port: PORT, user: USER, database: 'postgres', max: 1, connectionTimeoutMillis: 5000 });
  try { return await pool.query(sql); } finally { await pool.end(); }
}
async function withClient(fn) {
  const pool = new Pool({ host: HOST, port: PORT, user: USER, database: DB_NAME, max: 1, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();
  try { return await fn(client); } finally { client.release(); await pool.end(); }
}
async function resetPublic(client) {
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
}
async function indexNames(client) {
  const r = await client.query(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='i' AND c.relname = ANY($1::text[]) ORDER BY c.relname`,
    [EXPECTED_INDEXES]
  );
  return r.rows.map((x) => x.relname);
}
async function apply010(client) {
  await client.query(LEDGER_DDL);
  await client.query('BEGIN');
  try {
    await client.query(MIGRATION_SQL);
    await client.query(
      'INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ($1,$2,$3,$4)',
      ['010', '010_r04_mobile_v1_operations.sql', MIGRATION_SHA, 1]
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

async function main() {
  if (!/^test_sprint08_010_/.test(DB_NAME)) throw new Error('unsafe test db name');
  const version = await admin('SHOW server_version');
  check('isolated PG reachable on 127.0.0.1:' + PORT, true, 'PostgreSQL ' + version.rows[0].server_version);
  await admin(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
  await admin(`CREATE DATABASE "${DB_NAME}"`);

  await withClient(async (c) => {
    await resetPublic(c);
    await apply010(c);
    const idx1 = await indexNames(c);
    check('repeat: 11 expected indexes exist after first apply', idx1.length === 11, `count=${idx1.length}`);
    const source1 = await c.query('SELECT count(*)::int AS n FROM public.migration_010_created_objects');
    await c.query("DELETE FROM public.schema_migrations WHERE version='010'");
    await apply010(c);
    const idx2 = await indexNames(c);
    check('repeat: 010 re-executes cleanly after ledger loss (partial state)', idx2.length === 11, `count=${idx2.length}`);
    const source2 = await c.query('SELECT count(*)::int AS n FROM public.migration_010_created_objects');
    check('repeat: source ledger unchanged on replay', source1.rows[0].n === source2.rows[0].n, `${source1.rows[0].n}->${source2.rows[0].n}`);
    const ledger = await c.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='010'");
    check('repeat: ledger restored after replay', ledger.rows[0].n === 1);
  });

  await withClient(async (c) => {
    await resetPublic(c);
    await c.query("CREATE TABLE public.hazards (id bigserial PRIMARY KEY, township varchar(64), description text NOT NULL DEFAULT '')");
    await c.query('CREATE INDEX idx_hazards_township ON public.hazards (description)');
    let err = null;
    try { await apply010(c); } catch (e) { err = e; }
    check('mismatch: same-name different-definition index raises error', Boolean(err), err ? String(err.message).split('\n')[0].slice(0, 160) : 'no error');
    const col = await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='hazards' AND column_name='client_request_id'");
    check('mismatch: failed 010 transaction rolled back added columns', col.rowCount === 0);
    const ledgerTable = await c.query("SELECT to_regclass('public.schema_migrations') AS t");
    let ledger010 = 0;
    if (ledgerTable.rows[0].t) {
      const r = await c.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='010'");
      ledger010 = r.rows[0].n;
    }
    check('mismatch: failed 010 not recorded as applied', ledger010 === 0);
    await c.query('DROP INDEX public.idx_hazards_township');
    await apply010(c);
    const idx = await indexNames(c);
    const addedCol = await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='hazards' AND column_name='client_request_id'");
    const legacy = await c.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='hazards' AND column_name='description'");
    check('mismatch: rerun succeeds, adds columns/indexes, preserves pre-existing hazards', idx.length === 11 && addedCol.rowCount === 1 && legacy.rows[0].n === 1);
  });

  await withClient(async (c) => {
    await resetPublic(c);
    await apply010(c);
    await c.query("DELETE FROM public.schema_migrations WHERE version='010'");
    const before = await c.query('SELECT count(*)::int AS n FROM public.migration_010_created_objects');
    await c.query('DROP INDEX public.ux_hazards_client_request_id');
    await c.query('CREATE INDEX ux_hazards_client_request_id ON public.hazards (client_request_id)');
    let err = null;
    try { await apply010(c); } catch (e) { err = e; }
    check('unique: non-unique same-name index raises error', Boolean(err), err ? String(err.message).split('\n')[0].slice(0, 160) : 'no error');
    const after = await c.query('SELECT count(*)::int AS n FROM public.migration_010_created_objects');
    const ledger = await c.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='010'");
    check('unique: failed migration leaves source ledger unchanged', before.rows[0].n === after.rows[0].n, `${before.rows[0].n}->${after.rows[0].n}`);
    check('unique: failed migration not recorded in migration ledger', ledger.rows[0].n === 0);
    await c.query('DROP INDEX public.ux_hazards_client_request_id');
    await c.query('CREATE UNIQUE INDEX ux_hazards_client_request_id ON public.hazards (client_request_id) WHERE client_request_id IS NOT NULL');
    await apply010(c);
    const rec = await c.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='010'");
    check('unique: rerun succeeds after restoring correct unique index', rec.rows[0].n === 1);
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`summary: total=${results.length} passed=${passed} failed=${failed}`);
  console.log(`test_database=${DB_NAME}`);
  return failed === 0;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  console.error(`test_database=${DB_NAME}`);
  process.exit(1);
});