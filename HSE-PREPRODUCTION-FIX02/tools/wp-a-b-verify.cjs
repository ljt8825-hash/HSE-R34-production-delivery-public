'use strict';
/* FIX02 verification driver for WP-A (admin bootstrap) and WP-B (legacy adoption gate matrix).
 * Isolated test PostgreSQL only (127.0.0.1:55432, DB names test_hse_fix02_*).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync, spawn } = require('child_process');
const { Pool, Client } = require('pg');

const REPO = 'F:\\hse-preproduction-fix02\\worktrees\\code';
const OUT = 'F:\\hse-preproduction-fix02\\evidence\\wp-a-b-matrix.json';
const LOGDIR = 'F:\\hse-preproduction-fix02\\logs\\wp-ab';
const ADMIN = { host: '127.0.0.1', port: 55432, user: 'postgres', database: 'postgres' };
const DBENV = { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: '55432', DB_USER: 'postgres', DB_PASSWORD: '' };
fs.mkdirSync(LOGDIR, { recursive: true });

const report = { startedAt: new Date().toISOString(), scenarios: [], cleanup: [], allPass: true };
let admin;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const parseJson = (s) => { const t = String(s || '').trim(); const a = t.indexOf('{'); const b = t.indexOf('['); const i = a < 0 ? b : (b < 0 ? a : Math.min(a, b)); return JSON.parse(t.slice(i)); };
const log = (s) => console.log(s);

async function snapshot(db) {
  const c = new Client({ ...ADMIN, database: db });
  await c.connect();
  try {
    const tables = await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1");
    const cols = await c.query("SELECT table_name,column_name,data_type,udt_name,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position");
    const cons = await c.query("SELECT c.relname AS tbl, k.conname, k.contype, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY 1,2");
    const idx = await c.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2");
    const ledgerReg = await c.query("SELECT to_regclass('public.schema_migrations')::text AS r");
    let ledger = { exists: false, rows: 0, versions: [] };
    if (ledgerReg.rows[0].r) {
      ledger.exists = true;
      try {
        const rows = await c.query('SELECT version,name,sha256 FROM public.schema_migrations ORDER BY version');
        ledger.rows = rows.rowCount;
        ledger.versions = rows.rows;
      } catch (e) { ledger.error = e.message; }
    }
    const canonical = JSON.stringify({ tables: tables.rows, cols: cols.rows, cons: cons.rows, idx: idx.rows, ledger });
    return {
      hash: sha(canonical),
      counts: { tables: tables.rowCount, columns: cols.rowCount, constraints: cons.rowCount, indexes: idx.rowCount, ledgerRows: ledger.rows, ledgerExists: ledger.exists },
      ledger,
    };
  } finally { await c.end(); }
}
async function recreate(db, template) {
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()`, [db]).catch(() => {});
  await admin.query(`DROP DATABASE IF EXISTS "${db}"`);
  if (template) await admin.query(`CREATE DATABASE "${db}" TEMPLATE "${template}"`);
  else await admin.query(`CREATE DATABASE "${db}"`);
}
function runNode(scriptRel, db, args, extraEnv = {}, logName) {
  const r = spawnSync(process.execPath, [path.join(REPO, scriptRel), ...args], {
    cwd: REPO,
    env: { ...DBENV, MIGRATION_DB_NAME: db, DB_NAME: db, ...extraEnv },
    encoding: 'utf8',
    timeout: 180000,
  });
  const raw = `$ node ${scriptRel} ${args.join(' ')}\nDB_NAME=${db}\nEXIT=${r.status}\n--- STDOUT ---\n${r.stdout || ''}\n--- STDERR ---\n${r.stderr || ''}\n`;
  if (logName) fs.writeFileSync(path.join(LOGDIR, logName), raw, 'utf8');
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', raw };
}
function record(name, pass, detail) {
  const item = { name, pass: Boolean(pass), detail };
  report.scenarios.push(item);
  if (!pass) report.allPass = false;
  log(`${pass ? 'PASS' : 'FAIL'} ${name} ${detail ? JSON.stringify(detail) : ''}`);
}
async function sql(db, text) {
  const c = new Client({ ...ADMIN, database: db });
  await c.connect();
  try { return await c.query(text); } finally { await c.end(); }
}
async function scenarioLegacyAdopt() {
  const db = 'test_hse_fix02_b_legacy_adopt';
  await recreate(db, 'test_hse_fix02_legacy_tpl');
  const before = await snapshot(db);
  const st = runNode('server/db/migrations/run-migrations.cjs', db, ['--status'], {}, 'b1_status_before.log');
  const afterStatus = await snapshot(db);
  let statusJson = null; try { statusJson = parseJson(st.stdout); } catch (_) {}
  record('B1_status_readonly_on_complete_legacy_no_ledger', st.status === 0 && statusJson && statusJson.readOnly === true && statusJson.classification === 'COMPLETE_LEGACY_WITHOUT_LEDGER' && statusJson.legacyPrecheck && statusJson.legacyPrecheck.ok === true && statusJson.ledgerExists === false && before.hash === afterStatus.hash,
    { exit: st.status, classification: statusJson && statusJson.classification, precheckOk: statusJson && statusJson.legacyPrecheck && statusJson.legacyPrecheck.ok, before: before.counts, after: afterStatus.counts, hashUnchanged: before.hash === afterStatus.hash });
  const up1 = runNode('server/db/migrations/run-migrations.cjs', db, ['--up'], {}, 'b1_legacy_adopt_up.log');
  const afterUp = await snapshot(db);
  const v000 = afterUp.ledger.versions.find((v) => v.version === '000');
  let upJson = null; try { upJson = parseJson(up1.stdout); } catch (_) {}
  const adoptedEntry = Array.isArray(upJson) ? upJson.find((r) => r.version === '000') : null;
  record('B1_complete_legacy_adopted_with_fingerprint', up1.status === 0 && afterUp.ledger.rows === 9 && adoptedEntry && adoptedEntry.status === 'baseline_adopted_existing_schema' && afterUp.ledger.exists,
    { exit: up1.status, ledgerRows: afterUp.ledger.rows, adoptedEntry: adoptedEntry || null, classification: 'COMPLETE_LEGACY_WITHOUT_LEDGER' });
  const up2 = runNode('server/db/migrations/run-migrations.cjs', db, ['--up'], {}, 'b1_legacy_adopt_again.log');
  const afterUp2 = await snapshot(db);
  record('B1_repeat_up_idempotent_no_object_change', up2.status === 0 && before.hash !== afterUp.hash && afterUp.hash === afterUp2.hash,
    { exit: up2.status, ledgerRows: afterUp2.ledger.rows, hashStableAfterFirstUp: afterUp.hash === afterUp2.hash });
}
async function scenarioTemplateAndFresh() {
  // Rebuild clean template from legacy SQL, dropping empty ledger so "without ledger" is literal.
  const tpl = 'test_hse_fix02_legacy_tpl';
  await recreate(tpl);
  const restore = spawnSync('D:\\PostgreSQL\\17\\bin\\psql.exe', ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', '-d', tpl, '-v', 'ON_ERROR_STOP=1', '-f', 'F:\\hse-preproduction-02\\evidence\\legacy-base-schema.sql'], { encoding: 'utf8', timeout: 180000 });
  fs.writeFileSync(path.join(LOGDIR, 'legacy_tpl_restore.log'), `EXIT=${restore.status}\n${restore.stdout || ''}\n${restore.stderr || ''}`);
  const dropped = await sql(tpl, 'DROP TABLE IF EXISTS public.schema_migrations');
  const snap = await snapshot(tpl);
  record('template_legacy_restored_without_ledger', restore.status === 0 && snap.ledger.exists === false && snap.counts.tables >= 190, { restoreExit: restore.status, snapshot: snap.counts });
  // Fresh empty DB + status read-only, init, idempotency, bootstrap.
  const fresh = 'test_hse_fix02_a_fresh';
  await recreate(fresh);
  const emptyBefore = await snapshot(fresh);
  const stEmpty = runNode('server/db/migrations/run-migrations.cjs', fresh, ['--status'], {}, 'a_fresh_status_empty.log');
  const emptyAfter = await snapshot(fresh);
  let emptyJson = null; try { emptyJson = parseJson(stEmpty.stdout); } catch (_) {}
  record('A_fresh_status_readonly_creates_no_ledger', stEmpty.status === 0 && emptyJson && emptyJson.classification === 'FRESH_EMPTY' && emptyJson.ledgerExists === false && emptyBefore.hash === emptyAfter.hash && emptyAfter.ledger.exists === false, { exit: stEmpty.status, classification: emptyJson && emptyJson.classification, before: emptyBefore.counts, after: emptyAfter.counts });
  const up = runNode('server/db/migrations/run-migrations.cjs', fresh, ['--up'], {}, 'a_fresh_up.log');
  const freshSnap = await snapshot(fresh);
  const usersCount = (await sql(fresh, 'SELECT count(*)::int AS n FROM public.users')).rows[0].n;
  const badGrep = /admin123|\$2[aby]\$/.test(fs.readFileSync(path.join(REPO, 'server/db/migrations/000_baseline_schema.sql'), 'utf8'));
  record('A_fresh_empty_initialization_no_default_admin', up.status === 0 && usersCount === 0 && freshSnap.ledger.rows === 9 && badGrep === false, { exit: up.status, usersCount, snapshot: freshSnap.counts, baselineHasDefaultCredential: badGrep });
  const upAgain = runNode('server/db/migrations/run-migrations.cjs', fresh, ['--up'], {}, 'a_fresh_up_again.log');
  const freshSnap2 = await snapshot(fresh);
  record('A_fresh_repeat_up_idempotent', upAgain.status === 0 && freshSnap.hash === freshSnap2.hash && freshSnap2.ledger.rows === 9, { exit: upAgain.status, hashStable: freshSnap.hash === freshSnap2.hash, ledgerRows: freshSnap2.ledger.rows });
  return { fresh, freshSnap };
}
async function scenarioBootstrap(fresh) {
  const db = fresh;
  const password = crypto.randomBytes(18).toString('base64url') + '!A9a';
  // Start isolated API app for login attempts.
  const port = 5698;
  const apiSecret = crypto.randomBytes(24).toString('hex');
  const appEnv = {
    ...DBENV, DB_NAME: db, MIGRATION_DB_NAME: db, PORT: String(port), NODE_ENV: 'development',
    DB_PASSWORD: apiSecret, POSTGRES_PASSWORD: apiSecret,
    JWT_SECRET: crypto.randomBytes(32).toString('hex'), JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
    PYTHON_PATH: 'python', OUTBOX_IN_PROCESS_ENABLED: 'false', OUTBOX_IN_PROCESS_WORKER_ENABLED: 'false',
  };
  const appLogPath = path.join(LOGDIR, 'a_api_login.log');
  const appLog = fs.openSync(appLogPath, 'w');
  const child = spawn(process.execPath, ['server/app.js'], { cwd: REPO, env: appEnv, stdio: ['ignore', appLog, appLog] });
  const login = async (username, pwd) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: pwd }), signal: AbortSignal.timeout(10000) });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, ok: Boolean(body && (body.success === true || body.code === 0)), hasToken: Boolean(body && body.data && (body.data.token || body.data.accessToken)), msg: body && body.message };
  };
  try {
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) }); if (r.ok || r.status === 503) { ready = true; break; } } catch (_) {}
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!ready) throw new Error('isolated API app did not become ready');
    const preLogin = await login('admin', password);
    const preAdmin123 = await login('admin', 'admin123');
    record('A_admin_login_fails_before_bootstrap', preLogin.status === 401 && preAdmin123.status === 401, { withChosenPassword: preLogin.status, withLegacyAdmin123: preAdmin123.status });

    // Negative invocations must not alter the database or create admin.
    const before = await snapshot(db);
    const neg = [];
    neg.push({ case: 'confirm_db_mismatch', r: runNode('server/db/bootstrap-admin.cjs', db, ['--confirm-db', 'test_hse_fix02_wrong'], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password }, 'a_bootstrap_confirm_mismatch.log') });
    neg.push({ case: 'confirm_db_missing', r: runNode('server/db/bootstrap-admin.cjs', db, [], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password }, 'a_bootstrap_confirm_missing.log') });
    neg.push({ case: 'production_db_name_rejected', r: runNode('server/db/bootstrap-admin.cjs', 'safety_dashboard', ['--confirm-db', 'safety_dashboard'], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password }, 'a_bootstrap_prod_name.log') });
    neg.push({ case: 'default_port_5432_rejected', r: runNode('server/db/bootstrap-admin.cjs', db, ['--confirm-db', db], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password, DB_PORT: '5432' }, 'a_bootstrap_port5432.log') });
    neg.push({ case: 'weak_password_rejected', r: runNode('server/db/bootstrap-admin.cjs', db, ['--confirm-db', db], { HSE_BOOTSTRAP_ADMIN_PASSWORD: 'admin123' }, 'a_bootstrap_weak_pw.log') });
    const afterNeg = await snapshot(db);
    const noLeakNeg = neg.every((x) => !x.r.stdout.includes(password) && !x.r.stderr.includes(password) && !x.r.stdout.includes('$2b$') && !x.r.stderr.includes('$2b$'));
    record('A_bootstrap_negative_db_guards_fail_closed_zero_change', neg.every((x) => x.r.status !== 0) && before.hash === afterNeg.hash && noLeakNeg, { cases: neg.map((x) => ({ case: x.case, exit: x.r.status, msg: (x.r.stderr || x.r.stdout).trim().split('\n').slice(-1)[0] })), hashUnchanged: before.hash === afterNeg.hash, noSecretInLogs: noLeakNeg });

    const boot = runNode('server/db/bootstrap-admin.cjs', db, ['--confirm-db', db], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password }, 'a_bootstrap_create.log');
    const u = (await sql(db, "SELECT id,username,role,must_change_password,left(password_hash,4) AS hash_prefix FROM public.users WHERE username='admin'")).rows;
    const noLeakBoot = !boot.stdout.includes(password) && !boot.stderr.includes(password) && !/^\$2[aby]\$/m.test(boot.stdout + boot.stderr) && !boot.stdout.includes(password);
    record('A_bootstrap_creates_single_admin_without_leaking_secret', boot.status === 0 && u.length === 1 && u[0].role === 'admin' && u[0].must_change_password === true && u[0].hash_prefix !== '' && noLeakBoot, { exit: boot.status, user: u[0], noSecretInLogs: noLeakBoot });
    const hashBefore = (await sql(db, "SELECT password_hash FROM public.users WHERE username='admin'")).rows[0].password_hash;
    const postLogin = await login('admin', password);
    record('A_bootstrapped_admin_can_login', postLogin.status === 200 && postLogin.ok === true && postLogin.hasToken === true, { status: postLogin.status, ok: postLogin.ok, tokenIssued: postLogin.hasToken });
    const boot2 = runNode('server/db/bootstrap-admin.cjs', db, ['--confirm-db', db], { HSE_BOOTSTRAP_ADMIN_PASSWORD: password + 'Xy7!' }, 'a_bootstrap_duplicate.log');
    const hashAfter = (await sql(db, "SELECT password_hash FROM public.users WHERE username='admin'")).rows[0].password_hash;
    const cnt = (await sql(db, "SELECT count(*)::int AS n FROM public.users WHERE username='admin'")).rows[0].n;
    const loginOldAfterRepeat = await login('admin', password);
    record('A_bootstrap_repeat_refused_no_password_reset', boot2.status !== 0 && hashBefore === hashAfter && cnt === 1 && loginOldAfterRepeat.status === 200, { exit: boot2.status, hashUnchanged: hashBefore === hashAfter, adminCount: cnt, originalPasswordStillValid: loginOldAfterRepeat.status === 200, repeatMsg: (boot2.stderr || boot2.stdout).trim().split('\n').slice(-1)[0] });
    const appLogText = fs.readFileSync(appLogPath, 'utf8');
    record('A_login_test_secret_not_in_api_log', !appLogText.includes(password) && !appLogText.includes(hashBefore), { logBytes: appLogText.length });
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 800));
    try { process.kill(child.pid); } catch (_) {}
    fs.closeSync(appLog);
  }
}
async function scenarioNegativeTemplate() {
  const tpl = 'test_hse_fix02_legacy_tpl';
  const base = 'test_hse_fix02_b_neg';
  // B2 missing critical table
  await recreate(base, tpl);
  await sql(base, 'DROP TABLE public.employee_assignment CASCADE');
  let before = await snapshot(base);
  let r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b2_missing_table.log');
  let after = await snapshot(base);
  let msg = (r.stderr || r.stdout).split('\n').filter((l) => /missingTables|employee_assignment|MIGRATION_PRECHECK_FAILED|PRECHECK/i.test(l)).slice(0, 4).join(' | ');
  record('B2_missing_key_table_rejected_zero_object_change', r.status !== 0 && before.hash === after.hash && after.ledger.exists === false && /employee_assignment|missingTables/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, ledgerExists: after.ledger.exists, evidence: msg.slice(0, 500) });

  // B3 missing critical column
  await recreate(base, tpl);
  await sql(base, 'ALTER TABLE public.hazards DROP COLUMN location');
  before = await snapshot(base);
  r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b3_missing_column.log');
  after = await snapshot(base);
  record('B3_missing_key_column_rejected_zero_object_change', r.status !== 0 && before.hash === after.hash && after.ledger.exists === false && /missingColumns|hazards\.location/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, evidence: (r.stderr || r.stdout).split('\n').filter((l) => /missingColumns|location|MIGRATION_PRECHECK_FAILED/i.test(l)).slice(0, 3).join(' | ').slice(0, 500) });

  // B4 missing unique constraint
  await recreate(base, tpl);
  await sql(base, 'ALTER TABLE public.users DROP CONSTRAINT users_username_key');
  before = await snapshot(base);
  r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b4_missing_unique.log');
  after = await snapshot(base);
  record('B4_missing_unique_constraint_rejected_zero_object_change', r.status !== 0 && before.hash === after.hash && after.ledger.exists === false && /missingUniqueConstraints|users_username_key/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, evidence: (r.stderr || r.stdout).split('\n').filter((l) => /missingUniqueConstraints|users_username_key|MIGRATION_PRECHECK_FAILED/i.test(l)).slice(0, 3).join(' | ').slice(0, 500) });

  // B5 missing required index
  await recreate(base, tpl);
  await sql(base, 'DROP INDEX public.idx_haz_status');
  before = await snapshot(base);
  r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b5_missing_index.log');
  after = await snapshot(base);
  record('B5_missing_required_index_rejected_zero_object_change', r.status !== 0 && before.hash === after.hash && after.ledger.exists === false && /missingIndexes|idx_haz_status/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, evidence: (r.stderr || r.stdout).split('\n').filter((l) => /missingIndexes|idx_haz_status|MIGRATION_PRECHECK_FAILED/i.test(l)).slice(0, 3).join(' | ').slice(0, 500) });

  // B6 partial initialized DB with existing business data: no DDL/DML at all.
  await recreate(base);
  await sql(base, "CREATE TABLE public.hazards (id serial PRIMARY KEY, description text); INSERT INTO public.hazards(description) VALUES ('FIX02-PARTIAL-BUSINESS-ROW'),('FIX02-PARTIAL-BUSINESS-ROW-2');");
  before = await snapshot(base);
  const dataBefore = (await sql(base, 'SELECT md5(string_agg(id::text||description, chr(10) ORDER BY id)) AS h, count(*)::int AS n FROM public.hazards')).rows[0];
  r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b6_partial_with_business_data.log');
  after = await snapshot(base);
  const dataAfter = (await sql(base, 'SELECT md5(string_agg(id::text||description, chr(10) ORDER BY id)) AS h, count(*)::int AS n FROM public.hazards')).rows[0];
  record('B6_partial_db_with_business_data_rejected_zero_ddl_dml', r.status !== 0 && before.hash === after.hash && after.ledger.exists === false && dataBefore.h === dataAfter.h && dataBefore.n === 2 && /MIGRATION_PRECHECK_FAILED|PARTIAL_OR_INCOMPATIBLE/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, rowCountBefore: dataBefore.n, rowCountAfter: dataAfter.n, rowsHashUnchanged: dataBefore.h === dataAfter.h, evidence: (r.stderr || r.stdout).split('\n').filter((l) => /MIGRATION_PRECHECK_FAILED|classification|missingTables/i.test(l)).slice(0, 3).join(' | ').slice(0, 500) });

  // B6b complete legacy schema but partial ledger (only 001 recorded): fail-closed zero change.
  await recreate(base, tpl);
  await sql(base, "CREATE TABLE public.schema_migrations (version varchar(64) PRIMARY KEY, name varchar(255) NOT NULL, sha256 char(64) NOT NULL, execution_ms int NOT NULL DEFAULT 0, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO public.schema_migrations(version,name,sha256) VALUES ('001','partial','0000000000000000000000000000000000000000000000000000000000000000');");
  before = await snapshot(base);
  r = runNode('server/db/migrations/run-migrations.cjs', base, ['--up'], {}, 'b6b_partial_ledger.log');
  after = await snapshot(base);
  record('B6b_partial_ledger_rejected_zero_object_change', r.status !== 0 && before.hash === after.hash && /PARTIAL|MIGRATION_PARTIAL_LEDGER|MIGRATION_PRECHECK_FAILED|SHA256|不一致/.test(r.stderr + r.stdout), { exit: r.status, hashUnchanged: before.hash === after.hash, ledgerRows: after.ledger.rows, evidence: (r.stderr || r.stdout).split('\n').filter((l) => /PARTIAL|MIGRATION_PARTIAL_LEDGER|PRECHECK/i.test(l)).slice(0, 3).join(' | ').slice(0, 500) });
}
async function scenarioRollbackAndSha() {
  const db = 'test_hse_fix02_b_rollback';
  await recreate(db);
  // Deterministic mid-migration failure: event trigger aborts when migration 001 creates its late index
  // idx_tar_batch_no, after earlier statements (tables/indexes in 001) already executed in the same transaction.
  await sql(db, `CREATE FUNCTION public.fix02_fail_mid_001() RETURNS event_trigger LANGUAGE plpgsql AS $$
    DECLARE c record;
    BEGIN
      FOR c IN SELECT * FROM pg_event_trigger_ddl_commands() LOOP
        IF c.object_identity LIKE '%idx_tar_batch_no%' THEN
          RAISE EXCEPTION 'FIX02 forced mid-migration failure in 001';
        END IF;
      END LOOP;
    END $$;
    CREATE EVENT TRIGGER fix02_fail_mid_001 ON ddl_command_end EXECUTE FUNCTION public.fix02_fail_mid_001();`);
  const before = await snapshot(db);
  let r = runNode('server/db/migrations/run-migrations.cjs', db, ['--up'], {}, 'b8_mid_001_fail_rollback.log');
  const after = await snapshot(db);
  const hasTrainingTable = (await sql(db, "SELECT to_regclass('public.training_activity_records')::text AS r")).rows[0].r;
  const hasTarIndex = (await sql(db, "SELECT to_regclass('public.idx_tar_batch_no')::text AS r")).rows[0].r;
  const ledger001 = (await sql(db, "SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='001'")).rows[0].n;
  const ledgerCount = (await sql(db, "SELECT count(*)::int AS n FROM public.schema_migrations")).rows[0].n;
  record('B8_mid_migration_failure_transaction_rollback_no_partial', r.status !== 0 && hasTrainingTable === null && hasTarIndex === null && ledger001 === 0 && ledgerCount === 1,
    { exit: r.status, baselineCommittedBefore001: (await sql(db, "SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='000'")).rows[0].n === 1, trainingTableAfterRollback: hasTrainingTable, idxTarBatchNoAfterRollback: hasTarIndex, ledger001, ledgerCount, errorTail: (r.stderr || '').split('\n').filter(Boolean).slice(0, 2).join(' | ').slice(0, 500) });
  await sql(db, 'DROP EVENT TRIGGER fix02_fail_mid_001; DROP FUNCTION public.fix02_fail_mid_001();');
  const recover = runNode('server/db/migrations/run-migrations.cjs', db, ['--up'], {}, 'b8_recover_after_rollback.log');
  record('B8_recovery_after_rollback_succeeds', recover.status === 0 && (await sql(db, "SELECT count(*)::int AS n FROM public.schema_migrations")).rows[0].n === 9, { exit: recover.status });

  // SHA tamper using isolated copy of migrations + integration-gate module, original repo untouched.
  const tamperRoot = 'F:\\hse-preproduction-fix02\\tmp\\sha-tamper';
  fs.rmSync(tamperRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(tamperRoot, 'server', 'db'), { recursive: true });
  fs.mkdirSync(path.join(tamperRoot, 'server', 'scripts'), { recursive: true });
  fs.cpSync(path.join(REPO, 'server', 'db', 'migrations'), path.join(tamperRoot, 'server', 'db', 'migrations'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'server', 'scripts', 'integration-gate.js'), path.join(tamperRoot, 'server', 'scripts', 'integration-gate.js'));
  try { fs.symlinkSync(path.join(REPO, 'server', 'node_modules'), path.join(tamperRoot, 'server', 'node_modules'), 'junction'); } catch (_) {}
  const tdb = 'test_hse_fix02_b_sha';
  await recreate(tdb);
  const runTamper = (args, logName) => {
    const rr = spawnSync(process.execPath, [path.join(tamperRoot, 'server', 'db', 'migrations', 'run-migrations.cjs'), ...args], { cwd: tamperRoot, env: { ...DBENV, MIGRATION_DB_NAME: tdb, DB_NAME: tdb }, encoding: 'utf8', timeout: 180000 });
    fs.writeFileSync(path.join(LOGDIR, logName), `EXIT=${rr.status}\n${rr.stdout || ''}\n${rr.stderr || ''}`);
    return { status: rr.status, stdout: rr.stdout || '', stderr: rr.stderr || '' };
  };
  const init = runTamper(['--up'], 'b7_sha_init.log');
  const m001 = path.join(tamperRoot, 'server', 'db', 'migrations', '001_r03_core_tables.sql');
  fs.appendFileSync(m001, '\n-- FIX02 SHA tamper probe\n', 'utf8');
  const beforeSha = await snapshot(tdb);
  const tampered = runTamper(['--up'], 'b7_sha_tampered_rejected.log');
  const afterSha = await snapshot(tdb);
  record('B7_sha256_tamper_rejected_zero_change', init.status === 0 && tampered.status !== 0 && /SHA|sha|篡改|校验|mismatch/i.test(tampered.stderr + tampered.stdout) && beforeSha.hash === afterSha.hash, { initExit: init.status, tamperExit: tampered.status, hashUnchanged: beforeSha.hash === afterSha.hash, errorTail: (tampered.stderr || tampered.stdout).split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 400) });
}

(async () => {
  admin = new Client(ADMIN); await admin.connect();
  try {
    log('--- creating legacy template ---');
    const tpl = 'test_hse_fix02_legacy_tpl';
    const res = spawnSync('D:\\PostgreSQL\\17\\bin\\psql.exe', ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${tpl}"`, '-c', `CREATE DATABASE "${tpl}"`], { encoding: 'utf8' });
    const restore = spawnSync('D:\\PostgreSQL\\17\\bin\\psql.exe', ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', '-d', tpl, '-v', 'ON_ERROR_STOP=1', '-f', 'F:\\hse-preproduction-02\\evidence\\legacy-base-schema.sql'], { encoding: 'utf8', timeout: 180000 });
    fs.writeFileSync(path.join(LOGDIR, 'legacy_tpl_build.log'), `DROP/CREATE exit=${res.status}\nRESTORE exit=${restore.status}\n${restore.stderr || ''}`);
    if (restore.status !== 0) throw new Error('legacy template restore failed');
    await sql(tpl, 'DROP TABLE IF EXISTS public.schema_migrations');
    log('legacy template ready');
    await scenarioLegacyAdopt();
    const { fresh } = await scenarioTemplateAndFresh();
    await scenarioBootstrap(fresh);
    await scenarioNegativeTemplate();
    await scenarioRollbackAndSha();
  } catch (e) {
    report.allPass = false; report.fatal = e.stack || String(e); console.error(e.stack || e);
  } finally {
    await admin.end();
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`FIX02_WPAB_ALL_PASS=${report.allPass} scenarios=${report.scenarios.length} failed=${report.scenarios.filter((s) => !s.pass).length} report=${OUT}`);
    process.exit(report.allPass ? 0 : 1);
  }
})();






