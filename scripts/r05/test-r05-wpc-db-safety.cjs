#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 一体化数据库安全/迁移/备份恢复/最小权限/连接池/对账/密钥综合实测脚本。
 * 仅在隔离 test_ 数据库上执行真实 PostgreSQL 17 演练；维护连接 postgres 仅用于：
 *   - 启动时记录 pg_database 清单；
 *   - CREATE DATABASE / DROP DATABASE 本脚本自建的 test_hse_r05_wpc_* 临时库；
 *   - 结束时核对数据库清单。
 * 密码只通过环境变量传递（PGPASSWORD / DB_PASSWORD），从不进入命令行参数。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const LOG_DIR = process.env.R05_WPC_LOG_DIR || path.join(require('os').tmpdir(), 'hse-r05-wpc-logs');
fs.mkdirSync(LOG_DIR, { recursive: true });

const PG = require(path.join(ROOT, 'server/node_modules/pg'));
const safety = require(path.join(ROOT, 'scripts/deploy/lib/db-safety.cjs'));
const snapLib = require(path.join(ROOT, 'scripts/deploy/lib/db-snapshot.cjs'));
const migrateMod = require(path.join(ROOT, 'scripts/deploy/db-migrate.cjs'));
const rollbackMod = require(path.join(ROOT, 'scripts/deploy/db-rollback.cjs'));
const backupMod = require(path.join(ROOT, 'scripts/deploy/db-backup.cjs'));
const restoreMod = require(path.join(ROOT, 'scripts/deploy/db-restore.cjs'));
const rolesMod = require(path.join(ROOT, 'scripts/deploy/apply-db-roles.cjs'));
const poolMod = require(path.join(ROOT, 'server/config/dbPoolOptions.js'));
const reconcileMod = require(path.join(ROOT, 'scripts/deploy/reconcile-data.cjs'));
const secretsMod = require(path.join(ROOT, 'scripts/deploy/check-secrets.cjs'));

const PG_HOST = process.env.WPC_TEST_PG_HOST || '127.0.0.1';
const PG_PORT = String(process.env.WPC_TEST_PG_PORT || '5432');
const PG_USER = process.env.WPC_TEST_PG_USER || 'postgres';
const PG_PASSWORD = process.env.WPC_TEST_PG_PASSWORD || 'test-only';

const RUN_TAG = `${process.pid}_${Date.now()}`;
const TMP_ROOT = path.join(LOG_DIR, `wpc-fixtures-${RUN_TAG}`);
fs.mkdirSync(TMP_ROOT, { recursive: true });

const ctx = {
  sessionPreExistingDbs: new Set(),
  createdDbs: new Set(),
  keepDbs: new Set(['test_hse_r05_wpc', 'test_hse_r05_wpc_restore']),
  evidence: {
    backupRestore: null,
    leastPrivilege: null,
    secrets: null,
    poolReal: {},
    migration: {},
  },
};

const results = [];

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

function assertEq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`ASSERT EQ FAILED: ${msg || ''} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}

function childEnvFor(dbName, extra = {}) {
  const env = { ...process.env };
  delete env.CONFIRM_PROD_DB_NAME;
  delete env.PGSERVICE;
  env.DB_HOST = PG_HOST;
  env.DB_PORT = PG_PORT;
  env.DB_USER = PG_USER;
  env.DB_PASSWORD = PG_PASSWORD;
  env.PGPASSWORD = PG_PASSWORD;
  if (dbName) env.DB_NAME = dbName;
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined || v === null) delete env[k];
    else env[k] = String(v);
  }
  return env;
}

function runNodeCli(scriptRelPath, args, { dbName, extraEnv, timeoutMs = 180000 } = {}) {
  const scriptAbs = path.isAbsolute(scriptRelPath) ? scriptRelPath : path.join(ROOT, scriptRelPath);
  const started = Date.now();
  const r = spawnSync(process.execPath, [scriptAbs, ...args], {
    cwd: ROOT,
    env: childEnvFor(dbName, extraEnv),
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
  });
  const durationMs = Date.now() - started;
  let json = null;
  try { json = JSON.parse(String(r.stdout || '').trim()); } catch (_) {
    const firstBrace = String(r.stdout || '').indexOf('{');
    if (firstBrace !== -1) {
      try { json = JSON.parse(String(r.stdout).slice(firstBrace).trim()); } catch (_) { /* keep null */ }
    }
  }
  return { code: typeof r.status === 'number' ? r.status : -1, stdout: String(r.stdout || ''), stderr: String(r.stderr || ''), json, durationMs, spawnError: r.error };
}

async function connectMaintenance() {
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: 'postgres',
    connectionTimeoutMillis: 10000, application_name: 'r05-wpc-maint-only',
  });
  await c.connect();
  return c;
}

async function connectTestDb(dbName) {
  // 非维护库连接前强制校验 test_ 安全门禁
  safety.assertSafeTargetDatabase(dbName, { env: { ...process.env, CONFIRM_PROD_DB_NAME: '' } });
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: dbName,
    connectionTimeoutMillis: 10000, application_name: 'r05-wpc-test-client',
  });
  await c.connect();
  const cur = (await c.query('SELECT current_database() AS db')).rows[0].db;
  if (cur !== dbName) {
    await c.end().catch(() => {});
    throw new Error(`连接的库 ${cur} 与期望 ${dbName} 不符`);
  }
  return c;
}

async function createFreshTestDb(dbName) {
  assert(safety && dbName.startsWith('test_hse_r05_wpc') && dbName !== 'test_hse_r05_wpc', `临时库名前缀不合法: ${dbName}`);
  const m = await connectMaintenance();
  try {
    const exists = (await m.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName])).rows.length > 0;
    if (exists) throw new Error(`拒绝覆盖/删除已存在的数据库（非本会话新建）: ${dbName}`);
    await m.query(`CREATE DATABASE ${safety.quoteIdent(dbName)}`);
    ctx.createdDbs.add(dbName);
  } finally {
    await m.end();
  }
}

async function listDbNames() {
  const m = await connectMaintenance();
  try {
    return (await m.query('SELECT datname FROM pg_database ORDER BY datname')).rows.map((r) => r.datname);
  } finally {
    await m.end();
  }
}

async function publicTableNames(client) {
  return (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`)).rows.map((r) => r.tablename);
}

async function publicRelCount(client) {
  return Number((await client.query(
    `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`
  )).rows[0].n);
}

async function tableCount(client, table) {
  safety.assertIdentifier(table);
  return Number((await client.query(`SELECT count(*)::int AS n FROM public.${safety.quoteIdent(table)}`)).rows[0].n);
}

async function test(id, name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    const durationMs = Date.now() - started;
    results.push({ id, name, pass: true, durationMs, detail: detail === undefined ? null : detail });
    const short = detail && typeof detail === 'object' ? JSON.stringify(detail).slice(0, 220) : (detail ? String(detail).slice(0, 220) : '');
    console.log(`[PASS] ${id} ${name} (${durationMs}ms)${short ? ' ' + short : ''}`);
  } catch (err) {
    const durationMs = Date.now() - started;
    const msg = safety.redactSecrets(err.message || String(err), [PG_PASSWORD]);
    results.push({ id, name, pass: false, durationMs, error: msg });
    console.log(`[FAIL] ${id} ${name} (${durationMs}ms) ERROR: ${msg}`);
  }
}

async function cleanupEphemeral() {
  const errors = [];
  // 1. 先回收最小权限测试角色（角色为集群级对象；连 test_hse_r05_wpc 或仍存在的临时 test 库执行清理）
  try {
    const targetForRoleCleanup = (await listDbNames()).includes('test_hse_r05_wpc')
      ? 'test_hse_r05_wpc'
      : [...ctx.createdDbs].find((d) => !ctx.keepDbs.has(d));
    if (targetForRoleCleanup) {
      await rolesMod.cleanupRoles({ dbName: targetForRoleCleanup, prefix: 'r05_hse_', host: PG_HOST, port: PG_PORT, user: PG_USER, env: { ...process.env, DB_PASSWORD: PG_PASSWORD, DB_HOST: PG_HOST } });
    }
  } catch (e) {
    errors.push(`role cleanup: ${safety.redactSecrets(e.message, [PG_PASSWORD])}`);
  }

  // 2. 仅 DROP 本会话 createFreshTestDb 明确创建、且不在 keepDbs 白名单中的 test_hse_r05_wpc* 库
  const m = await connectMaintenance();
  try {
    for (const name of [...ctx.createdDbs].sort()) {
      if (ctx.keepDbs.has(name)) continue;
      if (!name.startsWith('test_hse_r05_wpc_')) { errors.push(`跳过非预期前缀库 DROP: ${name}`); continue; }
      if (ctx.sessionPreExistingDbs.has(name)) { errors.push(`跳过会话前已存在库 DROP: ${name}`); continue; }
      try {
        await m.query(`DROP DATABASE IF EXISTS ${safety.quoteIdent(name)} WITH (FORCE)`);
      } catch (e) {
        errors.push(`drop ${name}: ${e.message}`);
      }
    }
  } finally {
    await m.end();
  }

  const finalDbs = await listDbNames();
  const tempRemaining = [...ctx.createdDbs].filter((n) => !ctx.keepDbs.has(n) && finalDbs.includes(n));
  if (tempRemaining.length) errors.push(`临时库未删净: ${tempRemaining.join(',')}`);
  for (const keep of ctx.keepDbs) {
    if (!finalDbs.includes(keep)) errors.push(`需保留库缺失: ${keep}`);
  }
  return { ok: errors.length === 0, errors, remainingTempDbs: tempRemaining, keptDbsPresent: [...ctx.keepDbs].every((k) => finalDbs.includes(k)) };
}

async function runAll() {
  // 启动快照 pg_database（仅 SELECT 清单，不连接业务库）
  const initialDbs = await listDbNames();
  ctx.sessionPreExistingDbs = new Set(initialDbs);
  console.log(`[INIT] session pre-existing DB count=${initialDbs.length}; test_hse_r05_wpc present=${ctx.sessionPreExistingDbs.has('test_hse_r05_wpc')}; test_hse_r05_wpc_restore pre-existing=${ctx.sessionPreExistingDbs.has('test_hse_r05_wpc_restore')}`);
  assert(ctx.sessionPreExistingDbs.has('test_hse_r05_wpc'), '模板隔离库 test_hse_r05_wpc 必须存在');

  const baseConn = () => ({ host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD });
  const pgEnvOpts = () => ({ host: PG_HOST, port: PG_PORT, user: PG_USER, env: { DB_HOST: PG_HOST, DB_PORT: PG_PORT, DB_USER: PG_USER, DB_PASSWORD: PG_PASSWORD, CONFIRM_PROD_DB_NAME: '' } });

  // =========================================================================
  // Group A: DB safety gate / identifiers / redaction / before-spawn proof
  // =========================================================================
  await test('A01', 'db-safety allows test_ and maintenance postgres only explicitly', () => {
    assert(safety.assertSafeTargetDatabase('test_hse_r05_wpc').mode === 'test', 'test_ accepted');
    assert(safety.assertSafeTargetDatabase('postgres', { allowMaintenance: true }).mode === 'maintenance', 'maintenance postgres accepted');
    let threw = false;
    try { safety.assertSafeTargetDatabase('postgres'); } catch (e) { threw = e.code === 'DB_SAFETY_GATE'; }
    assert(threw, 'postgres rejected without maintenance flag');
    threw = false;
    try { safety.assertSafeTargetDatabase('TEST_upper'); } catch (_) { threw = true; }
    assert(threw, 'case-sensitive test_ prefix enforced');
    return { prefixCaseSensitive: true };
  });

  await test('A02', 'db-safety rejects prod-ish names and single-half prod gates', () => {
    const badNames = ['safety_dashboard', 'hse_db', 'ningjin_hse', 'postgres', 'template0', 'template1', 'safety_dashboard_dev', 'test_safety_dashboard', 'test_hse_db', 'prod_hse', 'simple_web_app', 'nonexistent_db'];
    for (const n of badNames) {
      let threw = false;
      try { safety.assertSafeTargetDatabase(n); } catch (e) { threw = e.code === 'DB_SAFETY_GATE'; }
      assert(threw, `expected gate reject for ${n}`);
    }
    const probe = 'nonexistent_harmless_prod_probe';
    let flagOnly = false, envOnly = false;
    try { safety.assertSafeTargetDatabase(probe, { allowProduction: true, env: {} }); } catch (_) { flagOnly = true; }
    try { safety.assertSafeTargetDatabase(probe, { allowProduction: false, env: { CONFIRM_PROD_DB_NAME: probe } }); } catch (_) { envOnly = true; }
    assert(flagOnly && envOnly, 'neither single gate component may pass non-test DB');
    return { rejectedCount: badNames.length, doubleGatePartialBlocked: true };
  });

  await test('A03', 'gate blocks BEFORE pg_dump/pg_restore spawn and BEFORE pg Client construction (mock)', async () => {
    let spawnCalls = 0;
    const mockSpawn = () => { spawnCalls++; return { status: 0, stdout: '', stderr: '' }; };
    const outDump = path.join(TMP_ROOT, 'should-never-exist.dump');
    await assertRejectAsync(() => backupMod.runBackup({ dbName: 'safety_dashboard', out: outDump, ...pgEnvOpts() }, { spawnSyncImpl: mockSpawn }));
    await assertRejectAsync(() => restoreMod.runRestore({ dbName: 'safety_dashboard', file: path.join(TMP_ROOT, 'nonexistent.dump'), ...pgEnvOpts() }, { spawnSyncImpl: mockSpawn }));
    assertEq(spawnCalls, 0, 'mock spawnSync must never be called on gate failure');
    assert(!fs.existsSync(outDump), 'no dump file created on gate failure');

    let clientConstructions = 0;
    class SpyClient { constructor() { clientConstructions++; throw new Error('Client must not be constructed'); } }
    for (const fn of [
      () => migrateMod.runMigrations({ dbName: 'hse_db', ...pgEnvOpts() }, { Client: SpyClient }),
      () => rollbackMod.runRollback({ dbName: 'ningjin_hse', ...pgEnvOpts() }, { Client: SpyClient }),
      () => restoreMod.runRestore({ dbName: 'safety_dashboard', file: outDump, ...pgEnvOpts() }, { Client: SpyClient, spawnSyncImpl: mockSpawn }),
      () => rolesMod.applyRoles({ dbName: 'safety_dashboard', ...pgEnvOpts() }, { Client: SpyClient }),
      () => reconcileMod.runReconcile({ sourceDb: 'test_hse_r05_wpc', targetDb: 'safety_dashboard', pairs: 'a:b', ...pgEnvOpts() }, { Client: SpyClient }),
    ]) {
      await assertRejectAsync(fn, 'DB_SAFETY_GATE');
    }
    assertEq(clientConstructions, 0, 'pg Client constructor must never run when gate rejects');
    assertEq(spawnCalls, 0, 'no child process spawned');
    return { mockSpawnCalls: spawnCalls, clientConstructions };
  });

  await test('A04', 'real CLI gate rejects non-test DBs on unreachable port without attempting connect', () => {
    const badPortEnv = { DB_PORT: '5999' }; // 该端口无监听；若越过门禁去连接必报 ECONNREFUSED
    const cases = [
      ['scripts/deploy/db-migrate.cjs', ['--db', 'safety_dashboard'], 'test_hse_r05_wpc'],
      ['scripts/deploy/db-rollback.cjs', ['--db', 'hse_db'], 'test_hse_r05_wpc'],
      ['scripts/deploy/db-backup.cjs', ['--db', 'ningjin_hse', '--out', path.join(TMP_ROOT, 'cli-gate-should-not-exist.dump')], 'test_hse_r05_wpc'],
      ['scripts/deploy/db-restore.cjs', ['--db', 'safety_dashboard', '--dry-gate-only'], 'test_hse_r05_wpc'],
      ['scripts/deploy/db-restore.cjs', ['--db', 'safety_dashboard', '--file', path.join(TMP_ROOT, 'no.dump')], 'test_hse_r05_wpc'],
      ['scripts/deploy/reconcile-data.cjs', ['--source-db', 'test_hse_r05_wpc', '--target-db', 'safety_dashboard', '--pairs', 'a:b', '--mode', 'dry-run'], 'test_hse_r05_wpc'],
      ['scripts/deploy/apply-db-roles.cjs', ['--db', 'safety_dashboard'], 'test_hse_r05_wpc'],
    ];
    for (const [script, args] of cases) {
      const r = runNodeCli(script, args, { dbName: 'test_hse_r05_wpc', extraEnv: badPortEnv });
      assert(r.code !== 0, `${script} must exit non-zero for prod DB`);
      assert(r.json && r.json.ok === false, `${script} stdout must be structured JSON ok:false, got: ${r.stdout.slice(0, 200)}`);
      const blob = r.stdout + r.stderr;
      assert(/DB_SAFETY_GATE/.test(blob), `${script} error should carry DB_SAFETY_GATE marker: ${blob.slice(0, 300)}`);
      assert(!/ECONNREFUSED|password authentication failed|pg_dump: error|FATAL:/.test(blob), `${script} must fail before connecting: ${blob.slice(0, 300)}`);
    }
    assert(!fs.existsSync(path.join(TMP_ROOT, 'cli-gate-should-not-exist.dump')), 'gate must prevent dump file creation');
    return { cliCases: cases.length, allBlockedBeforeConnect: true };
  });

  await test('A05', 'identifier whitelist, conninfo sans password, redaction, and tuple SQL parameter check', async () => {
    for (const bad of ['A_upper', '1leading', 'x;DROP', 'x"y', 'a-b', '']) {
      assertThrows(() => safety.quoteIdent(bad), `identifier ${bad} should fail`);
    }
    assertEq(safety.quoteIdent('valid_col_1'), '"valid_col_1"', 'quoteIdent normal');
    const conn = safety.makeConninfo({ host: '127.0.0.1', port: 5432, user: 'postgres', database: 'test_hse_r05_wpc' });
    assert(!/password/i.test(conn) && !conn.includes(PG_PASSWORD), 'conninfo has no password');
    const redTestPw = 'super' + 'SecretPw123';
    const uriSample = 'url postgres://u:' + redTestPw + '@h/db ' + 'password=' + redTestPw;
    assert(safety.redactSecrets(uriSample, [redTestPw]) === 'url postgres://u:***REDACTED***@h/db password=***REDACTED***', 'redaction masks URI and keyword password');

    const { runTool } = safety;
    assertThrows(() => runTool('pg_dump', ['--version'], { spawnSyncImpl: () => ({ status: 2, stdout: '', stderr: `auth failed using ${PG_PASSWORD}` }), password: PG_PASSWORD }), 'runTool fail');

    const c = await connectTestDb('test_hse_r05_wpc');
    try {
      const r = await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND (table_name, column_name) IN (($1,$2),($3,$4))", ['users', 'id', 'users', 'nope_col']);
      assertEq(r.rows.length, 1, 'parameterized tuple IN works');
    } finally { await c.end(); }
    return { conninfoSanitized: true };
  });

  // =========================================================================
  // Group B: migrations & rollback
  // =========================================================================
  const migFixDir = path.join(TMP_ROOT, 'mig-fixtures');
  fs.mkdirSync(migFixDir, { recursive: true });
  fs.writeFileSync(path.join(migFixDir, '901_r05_alpha.sql'),
    `CREATE TABLE public.wpc_mig_alpha (id integer PRIMARY KEY, label text NOT NULL);\nINSERT INTO public.wpc_mig_alpha (id, label) VALUES (1, 'a'), (2, 'b');\n`, 'utf8');
  fs.writeFileSync(path.join(migFixDir, '902_r05_beta.sql'),
    `DO $fn$ BEGIN PERFORM 1; PERFORM 2; END $fn$;\nCREATE TABLE public.wpc_mig_beta (id serial PRIMARY KEY, note text);\n`, 'utf8');
  fs.writeFileSync(path.join(migFixDir, '903_r05_gamma.sql'),
    `-- leading comment ; with semicolon\nCREATE TABLE public.wpc_mig_gamma (id integer PRIMARY KEY);\n/* block ; /* nested ; */ end */\nINSERT INTO public.wpc_mig_gamma VALUES (1);\n`, 'utf8');

  const migDb = 'test_hse_r05_wpc_mig';
  const emptyDb = 'test_hse_r05_wpc_empty';
  await createFreshTestDb(migDb);
  await createFreshTestDb(emptyDb);

  await test('B01', 'dry-run on fresh empty DB with zero ledger performs zero mutation + statement counts', () => {
    return (async () => {
      const c = await connectTestDb(emptyDb);
      let before;
      try {
        before = { rels: await publicRelCount(c), tables: (await publicTableNames(c)).length };
        assertEq(before.tables, 0, 'fresh DB starts with 0 public tables');
      } finally { await c.end(); }

      const r = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', emptyDb, '--dir', migFixDir, '--dry-run'], { dbName: emptyDb });
      assertEq(r.code, 0, `dry-run exit 0: ${r.stdout}`);
      const j = r.json;
      assert(j && j.ok && j.mode === 'dry-run' && j.mutationPerformed === false, 'dry-run summary flags');
      assertEq(j.ledgerExists, false, 'ledger absent reported without creating');
      assertEq(j.pendingCount, 3, '3 pending files reported');
      for (const p of j.pending) {
        assert(p.name && /^[0-9a-f]{64}$/.test(p.sha256), 'each pending has name and sha256');
      }
      assertEq(j.pending.map((p) => p.statementCount), [2, 2, 2], 'statementCount accurate incl dollar-quoted DO block & comments');

      const c2 = await connectTestDb(emptyDb);
      let after;
      try {
        after = { rels: await publicRelCount(c2), tables: (await publicTableNames(c2)).length };
        assert(!(await c2.query(`SELECT to_regclass('public.schema_migrations') AS r`)).rows[0].r, 'schema_migrations still absent after dry-run');
      } finally { await c2.end(); }
      assertEq(after, before, 'table/relation counts identical before/after dry-run');

      // 空目录优雅处理（0 迁移、退出 0，execute 也不乱建账本）
      const emptyDir = path.join(TMP_ROOT, 'empty-sql-dir');
      fs.mkdirSync(emptyDir, { recursive: true });
      const eDry = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', emptyDb, '--dir', emptyDir, '--dry-run'], { dbName: emptyDb });
      const eExec = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', emptyDb, '--dir', emptyDir], { dbName: emptyDb });
      assertEq(eDry.code, 0, 'empty dir dry-run exit 0');
      assertEq(eDry.json.pendingCount, 0, 'empty dir 0 migrations');
      assertEq(eExec.code, 0, 'empty dir execute exit 0');
      assertEq(eExec.json.appliedCount, 0, 'empty dir applied 0');
      return { dryRunZeroMutation: true, emptyDirHandled: true };
    })();
  });

  await test('B02', 'migration execute applies in per-file tx, writes ledger matching run-migrations conventions + snapshots', async () => {
    const snapBefore = path.join(TMP_ROOT, 'mig-snap-before.json');
    const snapAfter = path.join(TMP_ROOT, 'mig-snap-after.json');
    const r = runNodeCli('scripts/deploy/db-migrate.cjs', [
      '--db', migDb, '--dir', migFixDir, '--snapshot-before', snapBefore, '--snapshot-after', snapAfter,
      '--report', path.join(LOG_DIR, 'wpc-migration-apply-report.json'),
    ], { dbName: migDb });
    assertEq(r.code, 0, `execute exit 0: ${r.stdout}`);
    assertEq(r.json.appliedCount, 3, '3 migrations applied');
    const sb = JSON.parse(fs.readFileSync(snapBefore, 'utf8'));
    const sa = JSON.parse(fs.readFileSync(snapAfter, 'utf8'));
    assert(!sb.tables.wpc_mig_alpha && sa.tables.wpc_mig_alpha.rowCount === 2, 'snapshots captured before/after tables & row counts');
    assert(sa.tables.wpc_mig_alpha.primaryKeyCount === 1, 'snapshot contains PK constraint count');

    const c = await connectTestDb(migDb);
    try {
      const rows = (await c.query('SELECT version, name, sha256, execution_ms FROM public.schema_migrations ORDER BY version')).rows;
      assertEq(rows.map((x) => x.version), ['901', '902', '903'], 'version is 3-digit prefix like run-migrations.cjs');
      assertEq(rows.map((x) => x.name), ['901_r05_alpha.sql', '902_r05_beta.sql', '903_r05_gamma.sql'], 'name is filename');
      for (const row of rows) assertEq(String(row.sha256).trim(), safety.sha256File(path.join(migFixDir, row.name)), 'ledger sha256 matches file');
      assertEq(await tableCount(c, 'wpc_mig_alpha'), 2, 'alpha rows inserted');
      ctx.evidence.migration.ledgerConvention = rows.map((x) => ({ version: x.version, name: x.name }));
    } finally { await c.end(); }
    return { applied: r.json.appliedCount };
  });

  await test('B03', 'idempotency: second migrate applies 0 and reports alreadyApplied; post-apply dry-run pending 0', async () => {
    const r2 = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', migFixDir], { dbName: migDb });
    assertEq(r2.code, 0, 'second run exit 0');
    assertEq(r2.json.appliedCount, 0, 'second run applies 0');
    assertEq(r2.json.alreadyAppliedCount, 3, 'reports 3 already applied');
    assert(r2.json.alreadyApplied.length === 3, 'alreadyApplied list length 3');
    const dry = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', migFixDir, '--dry-run'], { dbName: migDb });
    assertEq(dry.json.pendingCount, 0, 'post-apply dry-run pending 0');
    return { secondApplied: r2.json.appliedCount, alreadyApplied: r2.json.alreadyAppliedCount };
  });

  await test('B04', 'SHA256 tamper detection: modified applied file AND forged ledger row both fail hard', async () => {
    const tamperDir = path.join(TMP_ROOT, 'tamper-fixtures');
    fs.mkdirSync(tamperDir, { recursive: true });
    for (const f of fs.readdirSync(migFixDir)) fs.copyFileSync(path.join(migFixDir, f), path.join(tamperDir, f));
    fs.appendFileSync(path.join(tamperDir, '901_r05_alpha.sql'), '\n-- modified after apply\n', 'utf8');
    const r1 = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', tamperDir], { dbName: migDb });
    assert(r1.code !== 0 && r1.json && r1.json.code === 'MIGRATION_TAMPERED', `modified applied SQL must fail tamper: ${r1.stdout}`);

    // 伪造账本 sha 与真实文件不符 -> 拒绝执行该版本及后续
    const fakeDir = path.join(TMP_ROOT, 'fake-ledger-fixtures');
    fs.mkdirSync(fakeDir, { recursive: true });
    fs.writeFileSync(path.join(fakeDir, '909_r05_forged.sql'), 'CREATE TABLE public.wpc_mig_forged_should_not_exist (id int);\n', 'utf8');
    const c = await connectTestDb(migDb);
    try {
      await c.query(`INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ('909', '909_r05_forged.sql', $1, 0)`, ['0'.repeat(64)]);
    } finally { await c.end(); }

    const r2 = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', fakeDir], { dbName: migDb });
    assert(r2.code !== 0 && r2.json && r2.json.code === 'MIGRATION_TAMPERED', `forged sha must fail tamper: ${r2.stdout}`);

    const c2 = await connectTestDb(migDb);
    try {
      const tbl = (await c2.query(`SELECT to_regclass('public.wpc_mig_forged_should_not_exist') AS r`)).rows[0].r;
      assert(!tbl, 'forged migration DDL must never run');
      await c2.query(`DELETE FROM public.schema_migrations WHERE version = '909'`);
    } finally { await c2.end(); }
    return { modifiedFileCode: r1.json.code, forgedLedgerCode: r2.json.code };
  });

  await test('B05', 'failed migration rolls back its partial DDL, ledger unmarked, remaining migrations aborted', async () => {
    const failDir = path.join(TMP_ROOT, 'fail-fixtures');
    fs.mkdirSync(failDir, { recursive: true });
    fs.writeFileSync(path.join(failDir, '911_r05_ok.sql'), 'CREATE TABLE public.wpc_mig_911 (id int PRIMARY KEY);\n', 'utf8');
    fs.writeFileSync(path.join(failDir, '912_r05_fail.sql'), 'CREATE TABLE public.wpc_mig_912_partial (id int);\nSELECT 1/0;\n', 'utf8');
    fs.writeFileSync(path.join(failDir, '913_r05_after.sql'), 'CREATE TABLE public.wpc_mig_913 (id int);\n', 'utf8');

    const r = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', failDir], { dbName: migDb });
    assert(r.code !== 0, 'failing migration must exit non-zero');
    assert(r.json && r.json.ok === false, 'failure summary JSON');
    assertEq(r.json.appliedCount, 1, 'first migration committed in its own tx');
    assertEq(r.json.applied[0].version, '911', '911 applied');
    assert(r.json.abortedRemaining.includes('913_r05_after.sql'), '913 aborted');

    const c = await connectTestDb(migDb);
    try {
      const ver = (await c.query('SELECT version FROM public.schema_migrations WHERE version IN (\'911\',\'912\',\'913\') ORDER BY version')).rows.map((x) => x.version);
      assertEq(ver, ['911'], 'failed 912 NOT marked in ledger');
      assert((await c.query(`SELECT to_regclass('public.wpc_mig_911') AS r`)).rows[0].r, '911 table exists');
      assert(!(await c.query(`SELECT to_regclass('public.wpc_mig_912_partial') AS r`)).rows[0].r, '912 partial DDL rolled back');
      assert(!(await c.query(`SELECT to_regclass('public.wpc_mig_913') AS r`)).rows[0].r, '913 never ran');
    } finally { await c.end(); }
    return { appliedBeforeFail: r.json.appliedCount, ledgerVersions: ['911'] };
  });

  await test('B06', 'rollback runs down SQL in reverse filename order in one tx and removes matching ledger rows', async () => {
    const chainDir = path.join(TMP_ROOT, 'chain-up');
    const chainDownDir = path.join(TMP_ROOT, 'chain-down');
    fs.mkdirSync(chainDir, { recursive: true });
    fs.mkdirSync(chainDownDir, { recursive: true });
    fs.writeFileSync(path.join(chainDir, '921_parent.sql'), 'CREATE TABLE public.wpc_chain_parent (id int PRIMARY KEY);\nINSERT INTO public.wpc_chain_parent VALUES (1);\n', 'utf8');
    fs.writeFileSync(path.join(chainDir, '922_child.sql'), 'CREATE TABLE public.wpc_chain_child (id int PRIMARY KEY, pid int REFERENCES public.wpc_chain_parent(id));\n', 'utf8');
    fs.writeFileSync(path.join(chainDownDir, '921_parent_down.sql'), 'DROP TABLE public.wpc_chain_parent;\n', 'utf8');
    fs.writeFileSync(path.join(chainDownDir, '922_child_down.sql'), 'DROP TABLE public.wpc_chain_child;\n', 'utf8');

    const up = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', migDb, '--dir', chainDir], { dbName: migDb });
    assertEq(up.code, 0, 'chain up ok');

    // 逆序 922->921 才不会因 FK 依赖报错
    const down = runNodeCli('scripts/deploy/db-rollback.cjs', ['--db', migDb, '--dir', chainDownDir], { dbName: migDb });
    assertEq(down.code, 0, `chain down exit 0 (reverse filename order required): ${down.stdout}`);
    assertEq(down.json.rolledBack.map((x) => x.version), ['922', '921'], 'down executed in reverse filename order');
    assertEq(down.json.rolledBackCount, 2, '2 rolled back');

    const again = runNodeCli('scripts/deploy/db-rollback.cjs', ['--db', migDb, '--dir', chainDownDir], { dbName: migDb });
    assertEq(again.code, 0, 'second default down no-op exit 0');
    assertEq(again.json.rolledBackCount, 0, '0 rolled back on second run');
    assertEq(again.json.skippedNotApplied.length, 2, 'not-applied down files reported skipped');

    const badExplicit = runNodeCli('scripts/deploy/db-rollback.cjs', ['--db', migDb, '--dir', chainDownDir, '--file', '922_child_down.sql'], { dbName: migDb });
    assert(badExplicit.code !== 0, 'explicit --file on non-ledgered version refused');

    const c = await connectTestDb(migDb);
    try {
      assert(!(await c.query(`SELECT to_regclass('public.wpc_chain_parent') AS r`)).rows[0].r, 'parent dropped');
      assert(!(await c.query(`SELECT to_regclass('public.wpc_chain_child') AS r`)).rows[0].r, 'child dropped');
      const vers = (await c.query(`SELECT version FROM public.schema_migrations WHERE version IN ('921','922')`)).rows;
      assertEq(vers.length, 0, 'ledger rows for 921/922 removed');
    } finally { await c.end(); }
    return { rollbackOrder: ['922', '921'] };
  });

  const real060 = path.join(ROOT, 'server/db/migrations/r05/060_r05_migration_run_log.sql');
  const real060Down = path.join(ROOT, 'server/db/migrations/r05/rollback/060_r05_db_readiness_down.sql');

  await test('B07', 'real default r05 dir migrations apply cleanly on test_hse_r05_wpc (pre-clean residue, exact pending CREATE TABLE delta), with-base dry-run sees 001, then rolls back to exact baseline in finally', async () => {
    // 前置清理：本脚本保留共享库 test_hse_r05_wpc，若上次运行在默认目录扫描新增 061 后中断，
    // 060/061 会残留在账本中导致下次默认扫描 0 applied。先按默认 rollback 目录清理未回滚的 r05 迁移。
    const preDown = runNodeCli('scripts/deploy/db-rollback.cjs', ['--db', 'test_hse_r05_wpc'], { dbName: 'test_hse_r05_wpc' });
    assertEq(preDown.code, 0, `pre-clean default rollback exit 0: ${preDown.stdout}`);

    const c0 = await connectTestDb('test_hse_r05_wpc');
    let tablesBefore, ledgerBefore;
    try {
      tablesBefore = await publicTableNames(c0);
      ledgerBefore = (await c0.query('SELECT version, name, sha256, execution_ms FROM public.schema_migrations ORDER BY version')).rows;
      assert(tablesBefore.includes('users') && tablesBefore.length >= 19, 'baseline test_hse_r05_wpc tables present');
    } finally { await c0.end(); }

    // 以只读 dry-run 计算本次默认目录实际待应用迁移及其 CREATE TABLE 精确数量（060 建 1 表、061 建 4 表等）
    const dry = await migrateMod.runMigrations({ dbName: 'test_hse_r05_wpc', dryRun: true, ...pgEnvOpts() });
    assert(dry.pending.some((x) => x.version === '060'), '060 is pending before up');
    let expectedNewTables = 0;
    for (const m of dry.pending) {
      const sqlText = fs.readFileSync(m.filename || m.file || path.join(ROOT, 'server/db/migrations/r05', m.name), 'utf8');
      const matches = sqlText.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?/gi);
      expectedNewTables += matches ? matches.length : 0;
    }

    let down;
    try {
      const up = runNodeCli('scripts/deploy/db-migrate.cjs', ['--db', 'test_hse_r05_wpc'], { dbName: 'test_hse_r05_wpc' });
      assertEq(up.code, 0, `default r05 dir migrate exit 0: ${up.stdout}`);
      assert(up.json.applied.some((x) => x.version === '060'), '060 applied via default r05 dir scan');

      const c1 = await connectTestDb('test_hse_r05_wpc');
      try {
        assert((await c1.query(`SELECT to_regclass('public.r05_migration_run_log') AS r`)).rows[0].r, 'r05_migration_run_log created');
        const logs = (await c1.query(`SELECT version, direction, status, name FROM public.r05_migration_run_log WHERE version='060'`)).rows;
        assert(logs.some((x) => x.direction === 'up' && x.status === 'applied'), '060 writes run log audit row');
        assertEq((await publicTableNames(c1)).length, tablesBefore.length + expectedNewTables, 'new tables count equals exact CREATE TABLE sum of pending migrations');
      } finally { await c1.end(); }

      const withBaseDry = await migrateMod.runMigrations({ dbName: 'test_hse_r05_wpc', withBase: true, dryRun: true, ...pgEnvOpts() });
      assert(withBaseDry.alreadyApplied.some((x) => x.version === '001' && x.name === '001_r03_core_tables.sql'), 'with-base recognizes ledgered 001 with matching sha256');
    } finally {
      // 无论中间断言是否通过都执行默认回滚，避免残留账本污染后续运行或 G 组备份基线
      down = runNodeCli('scripts/deploy/db-rollback.cjs', ['--db', 'test_hse_r05_wpc'], { dbName: 'test_hse_r05_wpc' });
    }
    assertEq(down.code, 0, `rollback on test_hse_r05_wpc exit 0: ${down.stdout}`);
    assert(down.json.rolledBack.some((x) => x.version === '060'), '060 rolled back');

    const c2 = await connectTestDb('test_hse_r05_wpc');
    try {
      assert(!(await c2.query(`SELECT to_regclass('public.r05_migration_run_log') AS r`)).rows[0].r, 'r05_migration_run_log dropped on rollback');
      assertEq(await publicTableNames(c2), tablesBefore, 'public tables restored to exact pre-test set');
      const ledgerAfter = (await c2.query('SELECT version, name, sha256, execution_ms FROM public.schema_migrations ORDER BY version')).rows;
      assertEq(ledgerAfter, ledgerBefore, 'ledger rows identical to pre-test baseline');
    } finally { await c2.end(); }
    return { appliedAndRolledBack: dry.pending.map((x) => x.version), expectedNewTables, withBaseRecognizes001: true, tablesRestoredToBaseline: tablesBefore.length };
  });

  await test('B08', 'real 060 round-trip up -> rollback -> up on isolated temp test DB', async () => {
    const up1 = await migrateMod.runMigrations({ dbName: migDb, files: [real060], ...pgEnvOpts() });
    assert(up1.applied.some((x) => x.version === '060'), 'roundtrip up1');
    const down = await rollbackMod.runRollback({ dbName: migDb, files: ['060_r05_db_readiness_down.sql'], ...pgEnvOpts() });
    assert(down.rolledBack.some((x) => x.version === '060'), 'roundtrip down');
    const c = await connectTestDb(migDb);
    try {
      assert(!(await c.query(`SELECT to_regclass('public.r05_migration_run_log') AS r`)).rows[0].r, 'down dropped log table');
      assertEq((await c.query(`SELECT count(*)::int AS n FROM public.schema_migrations WHERE version='060'`)).rows[0].n, 0, 'down removed ledger 060');
    } finally { await c.end(); }
    const up2 = await migrateMod.runMigrations({ dbName: migDb, files: [real060], ...pgEnvOpts() });
    assert(up2.applied.some((x) => x.version === '060'), 'roundtrip up2 re-applies cleanly');
    assert(safety.sha256File(real060) === up2.applied[0].sha256 && fs.existsSync(real060Down), '060 sha & down file present');
    return { upDownUpOk: true };
  });

  await test('B09', 'SQL statement lexer edge cases and server/config/db.js untouched by WP-C', () => {
    const parts = migrateMod.splitSqlStatements(`-- a ; comment\nSELECT 1; /* outer ; /* inner ; */ still */ SELECT 'a;b''c'; DO $tag$ BEGIN PERFORM 1; PERFORM 2; END $tag$;`);
    assertEq(parts.length, 3, 'lexer counts 3 real statements ignoring nested comments & dollar body');
    // 确认我方脚本绝不 require server/config/db.js（避免 dotenv 读取 .env）
    const scriptsToCheck = [
      'scripts/deploy/db-migrate.cjs', 'scripts/deploy/db-rollback.cjs', 'scripts/deploy/db-backup.cjs',
      'scripts/deploy/db-restore.cjs', 'scripts/deploy/apply-db-roles.cjs', 'scripts/deploy/reconcile-data.cjs',
      'scripts/deploy/check-secrets.cjs', 'server/config/dbPoolOptions.js',
    ];
    for (const s of scriptsToCheck) {
      const txt = fs.readFileSync(path.join(ROOT, s), 'utf8');
      assert(!/require\([^)]*config[\\/]db['"]?\)/.test(txt), `${s} must not require server/config/db.js`);
      assert(!/require\(['"]dotenv['"]\)/.test(txt), `${s} must not require dotenv`);
    }
    const diff = spawnSync('git', ['diff', '--exit-code', '--', 'server/config/db.js', '.gitignore'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    assertEq(diff.status, 0, 'server/config/db.js and root .gitignore unmodified');
    return { noDotenvOrDbJsRequire: true, dbJsUntouched: true };
  });

  // =========================================================================
  // Group C: dbPoolOptions pure module + real PG statement_timeout / pool timeout
  // =========================================================================
  await test('C01', 'pool config defaults, min/max clamps, NaN rejection, password omission', () => {
    const def = poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_PASSWORD: '' });
    assertEq(def.max, 20, 'default max 20');
    assertEq(def.idleTimeoutMillis, 30000, 'default idle 30000');
    assertEq(def.connectionTimeoutMillis, 5000, 'default conn timeout 5000');
    assertEq(def.statement_timeout, 15000, 'default statement_timeout 15000');
    assertEq(def.keepAlive, true, 'default keepAlive true');
    assertEq(def.application_name, 'hse-api', 'default app name');
    assert(!Object.prototype.hasOwnProperty.call(def, 'password'), 'empty password omitted');

    assertEq(poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_POOL_MAX: '1' }).max, 2, 'max clamp min 2');
    assertEq(poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_POOL_MAX: '999' }).max, 100, 'max clamp 100');
    assertEq(poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_IDLE_TIMEOUT_MS: '50' }).idleTimeoutMillis, 1000, 'idle min 1000');
    assertEq(poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_CONNECTION_TIMEOUT_MS: '10' }).connectionTimeoutMillis, 500, 'conn timeout min 500');
    assertEq(poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_KEEPALIVE: 'false' }).keepAlive, false, 'DB_KEEPALIVE=false');
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_POOL_MAX: 'abc' }), 'NaN max rejected');
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_POOL_MAX: 'NaN' }), 'literal NaN rejected');
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_IDLE_TIMEOUT_MS: 'xyz' }), 'NaN idle rejected');
    return { defaultsAndClampsOk: true };
  });

  await test('C02', 'statement_timeout positive-only guard, query_timeout grace and application_name sanitize', () => {
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_STATEMENT_TIMEOUT_MS: '0' }), '0 timeout rejected');
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_STATEMENT_TIMEOUT_MS: '0', NODE_ENV: 'production' }), '0 timeout rejected in prod');
    assertThrows(() => poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_STATEMENT_TIMEOUT_MS: '5000', DB_QUERY_TIMEOUT_MS: '4000' }), 'query_timeout <= statement_timeout rejected');
    const c1 = poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_STATEMENT_TIMEOUT_MS: '5000' });
    assert(c1.query_timeout > c1.statement_timeout, 'default query_timeout exceeds statement_timeout');
    const app = poolMod.buildPgPoolConfig({ DB_NAME: 'test_x', DB_APPLICATION_NAME: 'hse api; DROP --' + 'x'.repeat(80) });
    assert(/^[A-Za-z0-9_.-]{1,64}$/.test(app.application_name), `sanitized app name: ${app.application_name}`);
    return { zeroTimeoutRejected: true };
  });

  await test('C03', 'shouldAllowMemoryFallback policy matrix', () => {
    assertEq(poolMod.shouldAllowMemoryFallback({ NODE_ENV: 'production' }), false, 'prod false');
    assertEq(poolMod.shouldAllowMemoryFallback({ NODE_ENV: 'production', DB_DISABLE_MEMORY_FALLBACK: 'false' }), false, 'prod false even env false');
    assertEq(poolMod.shouldAllowMemoryFallback({ NODE_ENV: 'production', DB_DISABLE_MEMORY_FALLBACK: 'true' }), false, 'prod + disable true false');
    assertEq(poolMod.shouldAllowMemoryFallback({ NODE_ENV: 'development' }), true, 'dev default true');
    assertEq(poolMod.shouldAllowMemoryFallback({ NODE_ENV: 'development', DB_DISABLE_MEMORY_FALLBACK: 'true' }), false, 'dev opt-out false');
    return { matrixOk: true };
  });

  await test('C04', 'validateDbConfig production explicit DB_NAME/password/user and trust warning', () => {
    const noDb = poolMod.validateDbConfig({ NODE_ENV: 'production', DB_USER: 'u', DB_PASSWORD: 'p', PGDATABASE: 'safety_dashboard' });
    assertEq(noDb.ok, false, 'prod missing DB_NAME/DB_DATABASE/POSTGRES_DB rejected');
    const noPw = poolMod.validateDbConfig({ NODE_ENV: 'production', DB_NAME: 'prod_explicit', DB_USER: 'u' });
    assertEq(noPw.ok, false, 'prod missing password rejected');
    const trust = poolMod.validateDbConfig({ NODE_ENV: 'production', DB_NAME: 'prod_explicit', DB_USER: 'u', DB_ALLOW_TRUST_AUTH: 'true' });
    assertEq(trust.ok, true, 'trust auth allowed only explicit flag');
    assert(trust.warnings.length > 0, 'trust warning emitted');
    const emptyUser = poolMod.validateDbConfig({ NODE_ENV: 'production', DB_NAME: 'x', DB_USER: '', DB_PASSWORD: 'p' });
    assertEq(emptyUser.ok, false, 'empty DB_USER rejected');
    const good = poolMod.validateDbConfig({ NODE_ENV: 'production', DB_NAME: 'explicit_prod_db', DB_USER: 'u', DB_PASSWORD: 'strong' });
    assertEq(good.ok, true, 'valid prod config passes');
    return { prodChecksOk: true };
  });

  await test('C05', 'REAL PG startup parameter statement_timeout=5000 applies as 5s and application_name set', async () => {
    const cfg = poolMod.buildPgPoolConfig({
      DB_HOST: PG_HOST, DB_PORT: PG_PORT, DB_USER: PG_USER, DB_PASSWORD: PG_PASSWORD, DB_NAME: 'test_hse_r05_wpc',
      DB_STATEMENT_TIMEOUT_MS: '5000', DB_APPLICATION_NAME: 'hse-api',
    });
    const pool = new PG.Pool(cfg);
    try {
      const r = await pool.query(`SELECT current_setting('statement_timeout') AS st, current_setting('application_name') AS app`);
      assertEq(r.rows[0].st, '5s', `expected current_setting('statement_timeout')='5s', got ${r.rows[0].st}`);
      assertEq(r.rows[0].app, 'hse-api', 'application_name startup param applied');
      ctx.evidence.poolReal.statementTimeoutSetting = r.rows[0].st;
    } finally { await pool.end(); }
    return { setting: '5s' };
  });

  await test('C06', 'REAL PG pg_sleep(4) cancelled with SQLSTATE 57014 under 2s statement_timeout, pool recovers', async () => {
    const cfg = poolMod.buildPgPoolConfig({
      DB_HOST: PG_HOST, DB_PORT: PG_PORT, DB_USER: PG_USER, DB_PASSWORD: PG_PASSWORD, DB_NAME: 'test_hse_r05_wpc',
      DB_STATEMENT_TIMEOUT_MS: '2000',
    });
    const pool = new PG.Pool(cfg);
    try {
      const t0 = Date.now();
      let caught = null;
      try { await pool.query('SELECT pg_sleep(4)'); } catch (e) { caught = e; }
      const elapsed = Date.now() - t0;
      assert(caught, 'pg_sleep(4) must be cancelled');
      assertEq(caught.code, '57014', `expected query_canceled 57014, got ${caught.code}: ${caught.message}`);
      assert(/statement timeout|语句执行超时|取消查询/i.test(caught.message), `error message mentions statement timeout (en/zh): ${caught.message}`);
      assert(elapsed >= 1700 && elapsed < 3700, `cancel elapsed ~2s, got ${elapsed}ms`);
      const ok = await pool.query('SELECT 42::int AS n');
      assertEq(ok.rows[0].n, 42, 'pool still serves queries after cancellation');
      ctx.evidence.poolReal.pgSleepCancel = { code: caught.code, message: caught.message, elapsedMs: elapsed, recovered: true };
    } finally { await pool.end(); }
    return ctx.evidence.poolReal.pgSleepCancel;
  });

  await test('C07', 'REAL pool exhaustion max=2 causes 3rd connect to time out (not hang forever)', async () => {
    const cfg = poolMod.buildPgPoolConfig({
      DB_HOST: PG_HOST, DB_PORT: PG_PORT, DB_USER: PG_USER, DB_PASSWORD: PG_PASSWORD, DB_NAME: 'test_hse_r05_wpc',
      DB_POOL_MAX: '2', DB_CONNECTION_TIMEOUT_MS: '500',
    });
    const pool = new PG.Pool(cfg);
    const held = [];
    try {
      held.push(await pool.connect());
      held.push(await pool.connect());
      const t0 = Date.now();
      let timeoutErr = null;
      try {
        const c3 = await pool.connect();
        c3.release();
        throw new Error('3rd connect should have timed out while 2 clients held');
      } catch (e) { timeoutErr = e; }
      const elapsed = Date.now() - t0;
      assert(/timeout exceeded when trying to connect/i.test(timeoutErr.message), `expected pool checkout timeout error, got: ${timeoutErr.message}`);
      assert(elapsed >= 400 && elapsed < 2500, `checkout timeout around 500ms, got ${elapsed}ms`);
      held.forEach((c) => c.release());
      held.length = 0;
      const after = await pool.connect();
      const one = await after.query('SELECT 1 AS ok');
      after.release();
      assertEq(one.rows[0].ok, 1, 'pool usable after releasing held clients');
      ctx.evidence.poolReal.poolExhaustion = { message: timeoutErr.message, elapsedMs: elapsed, recovered: true };
    } finally {
      held.forEach((c) => c.release());
      await pool.end();
    }
    return ctx.evidence.poolReal.poolExhaustion;
  });

  // =========================================================================
  // Group D: least privilege (real SET ROLE) + cleanup
  // =========================================================================
  await test('D01', 'apply r05_hse_* NOLOGIN roles and pass all SET ROLE positive/negative privilege checks', () => {
    return (async () => {
      // 防预存同名角色检查
      const c0 = await connectTestDb('test_hse_r05_wpc');
      try {
        const pre = (await c0.query(`SELECT rolname FROM pg_roles WHERE rolname IN ('r05_hse_app_runtime','r05_hse_backup_reader','r05_hse_migrator')`)).rows;
        assertEq(pre.length, 0, 'r05_hse_* roles must not pre-exist before test');
      } finally { await c0.end(); }

      const sqlOut = path.join(LOG_DIR, 'wpc-least-privilege-grants.sql');
      const reportPath = path.join(LOG_DIR, 'wpc-least-privilege-apply-verify.json');
      const r = runNodeCli('scripts/deploy/apply-db-roles.cjs', [
        '--db', 'test_hse_r05_wpc', '--prefix', 'r05_hse_', '--verify', '--sql-out', sqlOut, '--report', reportPath,
      ], { dbName: 'test_hse_r05_wpc' });
      assertEq(r.code, 0, `roles apply+verify CLI exit 0: ${r.stdout.slice(-1500)}`);
      assert(r.json && r.json.ok && r.json.verification.ok, 'least privilege verification ok');
      assert(r.json.verification.total >= 17 && r.json.verification.fail === 0, 'all SET ROLE checks pass');
      assert(r.json.verification.rowCountBefore === r.json.verification.rowCountAfter, 'no data residue from SET ROLE tests');
      assert(fs.existsSync(sqlOut), 'generated grants SQL saved');
      const prodNames = rolesMod.roleNames('hse_');
      assertEq(prodNames, { app: 'hse_app_runtime', backup: 'hse_backup_reader', migrator: 'hse_migrator' }, 'production role name mapping documented & deterministic');
      ctx.evidence.leastPrivilege = {
        prefix: 'r05_hse_',
        productionNames: prodNames,
        testRoleNames: r.json.roleNames,
        verificationPass: r.json.verification.pass,
        verificationTotal: r.json.verification.total,
        checks: r.json.verification.checks,
        sqlPath: sqlOut,
        reportPath,
        appendOnlyPolicy: 'r04_hazard_transition_audit / r05_biz_review_audit / sys_operation_log / r05_migration_run_log = SELECT,INSERT only; token_blacklist = SELECT,INSERT only (cleanupBlacklist() in server/middleware/auth.js:78-84 defined but never scheduled in runtime code); schema_migrations = SELECT only for runtime',
      };
      fs.writeFileSync(path.join(LOG_DIR, 'wpc-least-privilege.log'),
        `R05 least-privilege verification on test_hse_r05_wpc (roles NOLOGIN, applied -> SET ROLE verified -> dropped)\n`
        + JSON.stringify(ctx.evidence.leastPrivilege, null, 2) + '\n', 'utf8');
      return { pass: r.json.verification.pass, total: r.json.verification.total };
    })();
  });

  await test('D02', 'cleanup revokes privileges and drops all r05_hse_* roles with zero leftover', () => {
    return (async () => {
      const r = runNodeCli('scripts/deploy/apply-db-roles.cjs', ['--db', 'test_hse_r05_wpc', '--prefix', 'r05_hse_', '--cleanup'], { dbName: 'test_hse_r05_wpc' });
      assertEq(r.code, 0, `cleanup CLI exit 0: ${r.stdout}`);
      assert(r.json.ok && r.json.remaining.length === 0, 'no roles remaining after cleanup');
      const c = await connectTestDb('test_hse_r05_wpc');
      try {
        const left = (await c.query(`SELECT rolname FROM pg_roles WHERE rolname LIKE 'r05\\_hse\\_%'`)).rows;
        assertEq(left.length, 0, 'pg_roles has zero r05_hse_* roles');
      } finally { await c.end(); }
      ctx.evidence.leastPrivilege.rolesDroppedInCleanup = r.json.dropped;
      return { dropped: r.json.dropped.length, rolesRemaining: 0 };
    })();
  });

  // =========================================================================
  // Group E: historical data map & reconcile-data.cjs on real src/dst test DBs
  // =========================================================================
  const srcDb = 'test_hse_r05_wpc_src';
  const dstDb = 'test_hse_r05_wpc_dst';
  await createFreshTestDb(srcDb);
  await createFreshTestDb(dstDb);

  await test('E00', 'seed real src/dst fixture tables (PK/FK/NOT NULL, 20 parents + 500 items)', async () => {
    const sc = await connectTestDb(srcDb);
    const tc = await connectTestDb(dstDb);
    try {
      await sc.query(`
        CREATE TABLE wpc_rec_parent (id bigint PRIMARY KEY, name varchar(100) NOT NULL);
        CREATE TABLE wpc_rec_item (id bigint PRIMARY KEY, parent_id bigint, title varchar(100) NOT NULL, qty integer NOT NULL DEFAULT 0);
        INSERT INTO wpc_rec_parent (id, name) SELECT i, 'P' || i FROM generate_series(1, 20) i;
        INSERT INTO wpc_rec_item (id, parent_id, title, qty) SELECT i, ((i % 20) + 1), 'item-' || i, i % 7 FROM generate_series(1, 500) i;
      `);
      await tc.query(`
        CREATE TABLE wpc_rec_parent (id bigint PRIMARY KEY, name varchar(100) NOT NULL);
        CREATE TABLE wpc_rec_item (
          id bigint PRIMARY KEY,
          parent_id bigint NOT NULL REFERENCES wpc_rec_parent(id),
          title varchar(100) NOT NULL,
          qty integer NOT NULL DEFAULT 0,
          origin_tag varchar(32) NOT NULL
        );
        CREATE TABLE wpc_notnull_tgt (id bigint PRIMARY KEY, title varchar(100) NOT NULL, required_extra text NOT NULL);
        CREATE TABLE wpc_block_tgt (id bigint PRIMARY KEY, name varchar(100) NOT NULL);
      `);
    } finally { await sc.end(); await tc.end(); }

    const pairCfg = {
      mappings: [
        { id: 'parents', enabled: true, status: 'READY_FOR_DRY_RUN', sourceTable: 'wpc_rec_parent', targetTable: 'wpc_rec_parent' },
        {
          id: 'items', enabled: true, status: 'READY_FOR_DRY_RUN', sourceTable: 'wpc_rec_item', targetTable: 'wpc_rec_item',
          columnMap: { id: 'id', parent_id: 'parent_id', title: 'title', qty: 'qty' }, constants: { origin_tag: 'r05_hist' },
          batchSize: 120,
        },
        {
          id: 'disabled_demo', enabled: false, status: 'BLOCKED_BUSINESS_DECISION', blockedBy: 'BLOCKED_BUSINESS_DECISION',
          sourceTable: 'wpc_rec_parent', targetTable: 'wpc_block_tgt',
        },
      ],
    };
    const p = path.join(TMP_ROOT, 'reconcile-pairs.json');
    fs.writeFileSync(p, JSON.stringify(pairCfg, null, 2), 'utf8');
    ctx.evidence.reconcilePairCfgPath = p;
    return { srcItems: 500, targetTablesCreated: 4 };
  });

  const reconCommon = () => ['--source-db', srcDb, '--target-db', dstDb, '--config', ctx.evidence.reconcilePairCfgPath];

  await test('E01', 'historical-migration-map.json has 7 honest domain mappings and strict identity policy', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy/config/historical-migration-map.json'), 'utf8'));
    assertEq(cfg.mappings.length, 7, 'exactly 7 domain mappings');
    for (const m of cfg.mappings) {
      assert(m.enabled === false, `unapproved historical entry ${m.id} must be enabled=false`);
      assert(m.status !== 'READY_FOR_DRY_RUN', `${m.id} must not claim READY_FOR_DRY_RUN`);
      assert(Array.isArray(m.transformNotes) && m.transformNotes.length > 0, `${m.id} transform notes`);
      assert(m.identityMapping && m.identityMapping.approvedByBusiness === false, `${m.id} identity mapping not falsely approved`);
      safety.assertIdentifier(m.sourceTable);
      safety.assertIdentifier(m.targetTable);
    }
    const hz = cfg.mappings.find((m) => m.id === 'hazard-master-dual-table');
    assert(hz.sourceTable === 'hazards' && hz.targetTable === 'hazard_record' && hz.blockedBy === 'BLOCKED_BUSINESS_DECISION', 'hazard entry matches spec blocked decision');
    assertEq(cfg.globalRules.employeeIdAuthoritativeChain, 'req.user.id -> users.employee_id -> employee.id -> inspector_employee_id', 'authoritative identity chain recorded');
    return { domains: 7, readyFalseCount: cfg.mappings.filter((m) => !m.enabled).length };
  });

  await test('E02', 'real historical map dry-run on baseline reports SKIPPED/BLOCKED and mutates nothing', async () => {
    const tcBefore = await connectTestDb(dstDb);
    let beforeCounts;
    try {
      beforeCounts = {};
      for (const t of await publicTableNames(tcBefore)) beforeCounts[t] = await tableCount(tcBefore, t);
    } finally { await tcBefore.end(); }

    const mapPath = path.join(ROOT, 'deploy/config/historical-migration-map.json');
    const r = runNodeCli('scripts/deploy/reconcile-data.cjs', [
      '--source-db', 'test_hse_r05_wpc', '--target-db', dstDb, '--config', mapPath, '--mode', 'dry-run',
      '--report', path.join(LOG_DIR, 'wpc-historical-map-dry-run.json'),
    ], { dbName: srcDb });
    assertEq(r.code, 0, `historical map dry-run exit 0: ${r.stdout.slice(-800)}`);
    assertEq(r.json.pairs.length, 7, '7 pairs reported');
    for (const p of r.json.pairs) {
      assert(['SKIPPED_SOURCE_ABSENT', 'BLOCKED'].includes(p.pairStatus), `honest dry-run status for ${p.id}: ${p.pairStatus}`);
      assert(p.classification !== 'READY', 'no unapproved historical pair reported executable');
    }
    const strictR = runNodeCli('scripts/deploy/reconcile-data.cjs', [
      '--source-db', 'test_hse_r05_wpc', '--target-db', dstDb, '--config', mapPath, '--mode', 'dry-run', '--strict',
    ], { dbName: srcDb });
    assertEq(strictR.code, 0, 'all enabled=false -> strict mode also exit 0');

    const tcAfter = await connectTestDb(dstDb);
    let afterCounts = {};
    try {
      for (const t of await publicTableNames(tcAfter)) afterCounts[t] = await tableCount(tcAfter, t);
    } finally { await tcAfter.end(); }
    assertEq(afterCounts, beforeCounts, 'target table row counts unchanged after historical dry-run');
    return { statuses: r.json.pairs.map((p) => `${p.id}:${p.pairStatus}`), targetRowsUnchanged: true };
  });

  await test('E03', 'reconcile dry-run checks prechecks & FK orphans on real SQL and leaves target row counts at 0', async () => {
    const r = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'dry-run', '--report', path.join(LOG_DIR, 'wpc-reconcile-dry-run.json')], { dbName: srcDb });
    assertEq(r.code, 0, `reconcile dry-run exit 0: ${r.stdout.slice(-800)}`);
    const parents = r.json.pairs.find((p) => p.id === 'parents');
    const items = r.json.pairs.find((p) => p.id === 'items');
    assertEq([parents.classification, items.classification], ['READY', 'READY'], 'both enabled pairs READY');
    assertEq(parents.sourceRowCount, 20, 'source parents count 20');
    assertEq(items.sourceRowCount, 500, 'source items count 500');
    assertEq(items.targetRowCountBefore, 0, 'target items 0 before');
    assert(items.fkOrphans.length >= 1 && items.fkOrphans[0].checked, 'FK metadata from pg_constraint checked with real SQL');
    assertEq(items.fkOrphans[0].orphansVsSourceParent, 0, '0 FK orphans on clean source');
    assertEq(items.precheck.fkOrphanSummary.checkedConstraints >= 1, true, 'FK checked');

    const tc = await connectTestDb(dstDb);
    try {
      assertEq(await tableCount(tc, 'wpc_rec_parent'), 0, 'dry-run left wpc_rec_parent at 0 rows');
      assertEq(await tableCount(tc, 'wpc_rec_item'), 0, 'dry-run left wpc_rec_item at 0 rows');
    } finally { await tc.end(); }
    return { sourceCounts: [20, 500], targetCountsAfterDryRun: [0, 0] };
  });

  await test('E04', 'reconcile execute copies 20+500 rows (batched in one tx, constant bound) and verify PASS exit 0', async () => {
    const r = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'execute', '--report', path.join(LOG_DIR, 'wpc-reconcile-execute.json')], { dbName: srcDb });
    assertEq(r.code, 0, `reconcile execute exit 0: ${r.stdout.slice(-1200)}`);
    const itemCopy = r.json.copied.find((x) => x.id === 'items');
    assertEq(itemCopy.insertedRows, 500, '500 item rows inserted');
    assertEq(itemCopy.batches, 5, 'batchSize=120 -> 5 batches');
    assert(r.json.disabledSkipped.includes('disabled_demo'), 'disabled entry never executed');

    const tc = await connectTestDb(dstDb);
    try {
      assertEq(await tableCount(tc, 'wpc_rec_parent'), 20, 'target parents 20');
      assertEq(await tableCount(tc, 'wpc_rec_item'), 500, 'target items 500');
      assertEq(Number((await tc.query(`SELECT count(*)::int AS n FROM wpc_rec_item WHERE origin_tag='r05_hist'`)).rows[0].n), 500, 'parameterized constant applied on all 500 rows');
      assertEq(await tableCount(tc, 'wpc_block_tgt'), 0, 'disabled pair target table untouched');
    } finally { await tc.end(); }

    const v = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'verify', '--report', path.join(LOG_DIR, 'wpc-reconcile-verify-pass.json')], { dbName: srcDb });
    assertEq(v.code, 0, `verify pass exit 0: ${v.stdout.slice(-800)}`);
    assert(v.json.ok && v.json.pairs.every((p) => p.missingInTarget === 0 && p.extraInTarget === 0 && p.checksumMatch), 'all row/PK/checksum checks pass');
    return { copiedRows: r.json.copiedRowsTotal, batchesFor500: itemCopy.batches, verifyPass: true };
  });

  await test('E05', 'reconcile execute default conflict-mode=error blocks re-copy over non-empty PK without changing target', async () => {
    const r = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'execute'], { dbName: srcDb });
    assert(r.code !== 0 && r.code === 1, `conflict error mode re-run must exit 1, got ${r.code}`);
    assert(r.json.abortedBeforeTransaction === true && r.json.targetTouched === false, 'precheck aborts before transaction');
    assert(r.json.precheckFailedPairs.some((p) => p.id === 'items'), 'items precheck conflict reported');
    const tc = await connectTestDb(dstDb);
    try { assertEq(await tableCount(tc, 'wpc_rec_item'), 500, 'target row count unchanged after conflict block'); } finally { await tc.end(); }
    return { exitCode: r.code, targetUnchanged: 500 };
  });

  await test('E06', 'FK orphan risk counted by real SQL; FK violation during skip-mode execute rolls back whole transaction', async () => {
    const sc = await connectTestDb(srcDb);
    try {
      await sc.query(`INSERT INTO wpc_rec_item (id, parent_id, title, qty) VALUES (10001, 999999, 'orphan-row', 1)`);
    } finally { await sc.end(); }

    const orphanCfgPath = path.join(TMP_ROOT, 'orphan-cfg.json');
    fs.writeFileSync(orphanCfgPath, JSON.stringify({
      mappings: [{
        id: 'items_orphan_test', enabled: true, status: 'READY_FOR_DRY_RUN', sourceTable: 'wpc_rec_item', targetTable: 'wpc_rec_item',
        columnMap: { id: 'id', parent_id: 'parent_id', title: 'title', qty: 'qty' }, constants: { origin_tag: 'r05_hist' },
      }],
    }), 'utf8');

    const dry = runNodeCli('scripts/deploy/reconcile-data.cjs', ['--source-db', srcDb, '--target-db', dstDb, '--config', orphanCfgPath, '--mode', 'dry-run'], { dbName: srcDb });
    assertEq(dry.code, 0, 'orphan dry-run exit 0');
    const fk = dry.json.pairs[0].fkOrphans[0];
    assertEq(fk.orphansVsSourceParent, 1, 'real SQL counted 1 FK orphan vs source parent');
    assertEq(fk.orphansVsTargetParent, 1, 'real SQL counted 1 FK orphan vs target parent');

    const exec = runNodeCli('scripts/deploy/reconcile-data.cjs', ['--source-db', srcDb, '--target-db', dstDb, '--config', orphanCfgPath, '--mode', 'execute', '--conflict-mode', 'skip'], { dbName: srcDb });
    assertEq(exec.code, 1, `FK violating orphan insert must fail exit 1: ${exec.stdout.slice(-600)}`);
    assert(exec.json.transactionRolledBack === true && exec.json.committedPairs === 0, 'whole target transaction rolled back');

    const tc = await connectTestDb(dstDb);
    try {
      assertEq(await tableCount(tc, 'wpc_rec_item'), 500, 'target items count still 500 after FK rollback');
      assertEq((await tc.query('SELECT 1 FROM wpc_rec_item WHERE id=10001')).rows.length, 0, 'orphan row absent in target');
    } finally { await tc.end(); }

    const sc2 = await connectTestDb(srcDb);
    try { await sc2.query('DELETE FROM wpc_rec_item WHERE id = 10001'); } finally { await sc2.end(); }
    return { orphansDetected: 1, fkErrorRolledBack: true, targetStill500: true };
  });

  await test('E07', 'conflict-mode=skip skips existing duplicates cleanly; blocked enabled pairs never execute (strict exit 2)', async () => {
    const skipR = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'execute', '--conflict-mode', 'skip'], { dbName: srcDb });
    assertEq(skipR.code, 0, `skip conflict mode exit 0: ${skipR.stdout.slice(-500)}`);
    const itemRes = skipR.json.copied.find((x) => x.id === 'items');
    assertEq(itemRes.insertedRows, 0, 'skip mode inserted 0 duplicates');
    assertEq(itemRes.targetRowCountAfter, 500, 'target still 500');

    // enabled=true 但被业务阻塞 -> execute 绝不执行，strict 退出 2
    const blockCfgPath = path.join(TMP_ROOT, 'block-cfg.json');
    fs.writeFileSync(blockCfgPath, JSON.stringify({
      mappings: [{
        id: 'blocked_enabled_biz', enabled: true, status: 'READY_FOR_DRY_RUN', blockedBy: 'BLOCKED_BUSINESS_DECISION',
        sourceTable: 'wpc_rec_parent', targetTable: 'wpc_block_tgt',
      }, {
        id: 'identity_unapproved_flip', enabled: true, status: 'READY_FOR_DRY_RUN',
        sourceTable: 'wpc_rec_parent', targetTable: 'wpc_block_tgt',
        columnMap: { id: 'id' }, constants: { name: 'x' },
        identityMapping: { targetColumn: 'id', requiresApprovedMapping: true, approvedByBusiness: false },
      }],
    }), 'utf8');
    const strictExec = runNodeCli('scripts/deploy/reconcile-data.cjs', ['--source-db', srcDb, '--target-db', dstDb, '--config', blockCfgPath, '--mode', 'execute', '--strict'], { dbName: srcDb });
    assertEq(strictExec.code, 2, `strict execute blocked enabled pairs exit 2, got ${strictExec.code}`);
    assert(strictExec.json.abortedBeforeTransaction === true, 'strict block aborts before tx');

    const nonStrictExec = runNodeCli('scripts/deploy/reconcile-data.cjs', ['--source-db', srcDb, '--target-db', dstDb, '--config', blockCfgPath, '--mode', 'execute'], { dbName: srcDb });
    assertEq(nonStrictExec.code, 0, 'non-strict skips business-blocked enabled pairs');
    assert(nonStrictExec.json.businessBlockedSkipped.length === 2, 'both blocked entries reported skipped');
    assert(nonStrictExec.json.businessBlockedSkipped.some((x) => x.reasonCode === 'BLOCKED_BUSINESS_DECISION'), 'explicit blockedBy preserved');
    assert(nonStrictExec.json.pairs.some((p) => p.id === 'identity_unapproved_flip' && p.businessBlockReason === 'BLOCKED_BUSINESS_MAPPING'), 'identity unapproved blocked with BLOCKED_BUSINESS_MAPPING');

    const tc = await connectTestDb(dstDb);
    try { assertEq(await tableCount(tc, 'wpc_block_tgt'), 0, 'blocked target table still 0 rows (never executed)'); } finally { await tc.end(); }
    return { skipInserted: 0, strictExitCode: strictExec.code, blockedTargetRows: 0 };
  });

  await test('E08', 'unmapped NOT NULL column without default caught by precheck; strict dry-run=2, execute=1, target unchanged', async () => {
    const dryArgs = ['--source-db', srcDb, '--target-db', dstDb, '--pairs', 'wpc_rec_item:wpc_notnull_tgt', '--mode', 'dry-run'];
    const dry = runNodeCli('scripts/deploy/reconcile-data.cjs', dryArgs, { dbName: srcDb });
    assertEq(dry.code, 0, 'non-strict dry-run exits 0 with findings');
    const p = dry.json.pairs[0];
    assertEq(p.precheck.passed, false, 'precheck fails');
    assert(p.precheck.unmappedRequiredColumns.includes('required_extra'), `unmapped NOT NULL required_extra detected: ${JSON.stringify(p.precheck.unmappedRequiredColumns)}`);
    assert(p.reason.includes('required_extra'), 'reason mentions missing column');

    const strictDry = runNodeCli('scripts/deploy/reconcile-data.cjs', [...dryArgs, '--strict'], { dbName: srcDb });
    assertEq(strictDry.code, 2, 'strict dry-run exit 2');

    const exec = runNodeCli('scripts/deploy/reconcile-data.cjs', ['--source-db', srcDb, '--target-db', dstDb, '--pairs', 'wpc_rec_item:wpc_notnull_tgt', '--mode', 'execute'], { dbName: srcDb });
    assertEq(exec.code, 1, 'execute on unmapped NOT NULL exits 1');
    assertEq(exec.json.abortedBeforeTransaction, true, 'execute refused before transaction');

    const tc = await connectTestDb(dstDb);
    try { assertEq(await tableCount(tc, 'wpc_notnull_tgt'), 0, 'target table unchanged (0 rows) after refused execute'); } finally { await tc.end(); }
    return { unmappedColumns: p.precheck.unmappedRequiredColumns, strictDryExit: strictDry.code, execExit: exec.code, targetRows: 0 };
  });

  await test('E09', 'verify detects delete 1 row + modify 1 row in target: non-zero exit, missingInTarget=1, checksum mismatch', async () => {
    const tc = await connectTestDb(dstDb);
    try {
      await tc.query('DELETE FROM wpc_rec_item WHERE id = 7');
      await tc.query(`UPDATE wpc_rec_item SET title = 'TAMPERED_VALUE' WHERE id = 8`);
    } finally { await tc.end(); }

    const v = runNodeCli('scripts/deploy/reconcile-data.cjs', [...reconCommon(), '--mode', 'verify', '--report', path.join(LOG_DIR, 'wpc-reconcile-verify-mismatch.json')], { dbName: srcDb });
    assertEq(v.code, 1, `verify mismatch must exit 1, got ${v.code}`);
    assert(v.json && v.json.ok === false, 'verify report ok:false');
    const items = v.json.pairs.find((p) => p.id === 'items');
    assert(items, 'items verification present');
    assertEq(items.missingInTarget, 1, `exact missingInTarget=1 expected, got ${items.missingInTarget}`);
    assertEq(items.checksumMatch, false, 'checksumMatch must be false');
    assertEq(items.targetRowCount, 499, 'target has 499 rows vs source 500');
    assertEq(v.json.mismatches.some((m) => m.kind === 'CHECKSUM_MISMATCH'), true, 'mismatches list includes CHECKSUM_MISMATCH');
    return { exitCode: v.code, missingInTarget: items.missingInTarget, checksumMatch: items.checksumMatch, targetRows: items.targetRowCount };
  });

  // =========================================================================
  // Group F: secrets / env template / .gitignore
  // =========================================================================
  await test('F01', 'production.env.example complete R05 variables with >=48 CHANGE_ME JWT placeholders and 0 real secrets', () => {
    const t = secretsMod.checkEnvTemplate(path.join(ROOT, 'deploy/config/production.env.example'));
    assertEq(t.ok, true, `env template check failed: ${JSON.stringify(t.errors)} ${JSON.stringify(t.suspiciousPlaceholders)}`);
    assertEq(t.realLookingSecretCount, 0, '0 real-looking secret values in template');
    assert(t.keysChecked >= 35, 'comprehensive env key count');
    return { keysChecked: t.keysChecked, realLookingSecrets: t.realLookingSecretCount };
  });

  await test('F02', '.gitignore properly ignores .env and was not modified', () => {
    const g = secretsMod.checkGitignore(ROOT);
    assert(g.ok && g.envIgnored && g.serverEnvIgnored && g.envExampleUnignored, `gitignore check failed: ${JSON.stringify(g)}`);
    assertEq(g.edited, false, 'gitignore not edited by WP-C');
    return { envIgnored: g.envIgnored, serverEnvIgnored: g.serverEnvIgnored, r05TemplateUnignored: g.r05TemplateUnignored };
  });

  await test('F03', 'secret scanner passes all R05 deliverables and honestly scans default roots without whole-repo claim', () => {
    const r05Files = [
      'server/config/dbPoolOptions.js',
      'scripts/deploy/lib/db-safety.cjs',
      'scripts/deploy/lib/db-snapshot.cjs',
      'scripts/deploy/db-migrate.cjs',
      'scripts/deploy/db-rollback.cjs',
      'scripts/deploy/db-backup.cjs',
      'scripts/deploy/db-restore.cjs',
      'scripts/deploy/apply-db-roles.cjs',
      'scripts/deploy/reconcile-data.cjs',
      'scripts/deploy/check-secrets.cjs', // self 文件会在 scope.selfExcluded 如实声明并跳过自身正则字面量
      'deploy/config/production.env.example',
      'deploy/config/historical-migration-map.json',
      'deploy/db-roles/r05_least_privilege.sql',
      'server/db/migrations/r05/060_r05_migration_run_log.sql',
      'server/db/migrations/r05/rollback/060_r05_db_readiness_down.sql',
      'scripts/r05/test-r05-wpc-db-safety.cjs',
    ];
    const clean = secretsMod.runSecretCheck({ files: r05Files });
    assert(clean.ok && clean.findings.length === 0, `R05 files must be secret-clean: ${JSON.stringify(clean.findings)}`);
    assert(clean.scope.wholeRepoCleanClaim === false && clean.scope.disclaimer, 'scope disclaimer & no whole-repo claim');

    const def = secretsMod.runSecretCheck({});
    assertEq(def.scope.wholeRepoCleanClaim, false, 'default scan also labels no whole-repo claim');
    assert(def.scope.filesScanned > 400, `default scan really scanned baseline files: ${def.scope.filesScanned}`);
    const composeHit = def.findings.find((f) => f.file === 'deploy/docker-compose.production.yml');
    // FIX04 根因更正：deploy/docker-compose.production.yml 自 a464553c 起已加固为 ${POSTGRES_PASSWORD:?...} 强制外部注入，
    // 不含 ${...:-default} 回退口令，扫描 0 命中是真实安全改善结果而非漏扫（植入 ${POSTGRES_PASSWORD:-...} 的正向检出由 F04 覆盖）。
    assert(!composeHit, `hardened compose template must NOT contain fallback password findings: ${JSON.stringify(composeHit)}`);
    const composeSrc = fs.readFileSync(path.join(ROOT, 'deploy/docker-compose.production.yml'), 'utf8');
    assert(composeSrc.includes('POSTGRES_PASSWORD:?'), 'compose template must require external POSTGRES_PASSWORD injection');
    assert(!JSON.stringify(def.findings).includes('hse_prod_password_2024'), 'scanner must mask matched secret value in report');

    ctx.evidence.secrets = {
      cleanR05Scope: { ok: clean.ok, filesScanned: clean.scope.filesScanned, findingsCount: clean.findings.length, envTemplateOk: clean.envTemplate.ok, gitignoreOk: clean.gitignore.ok },
      defaultScope: { ok: def.ok, filesScanned: def.scope.filesScanned, entriesExcluded: def.scope.entriesExcludedFromDefaultWalk, findingsCount: def.findings.length, findings: def.findings },
      baselineFindingNote: 'deploy/docker-compose.production.yml 已使用 ${POSTGRES_PASSWORD:?...} 强制外部注入，无硬编码回退口令，默认扫描 0 命中符合预期；F04 植入测试证明扫描器对回退口令检出能力正常。',
    };
    return { cleanFilesScanned: clean.scope.filesScanned, defaultFilesScanned: def.scope.filesScanned, baselineFindingsHonestlyReported: def.findings.length };
  });

  await test('F04', 'secret scanner catches planted private key/password/compose fallback via CLI (exit 1) and masks values; catches real random token in env template copy', () => {
    const plantDir = path.join(TMP_ROOT, 'secret-plants');
    fs.mkdirSync(plantDir, { recursive: true });
    const cleanF = path.join(plantDir, 'clean.js');
    fs.writeFileSync(cleanF, `module.exports = { password: process.env.DB_PASSWORD, secret: process.env.JWT_SECRET };\n`, 'utf8');

    const pkHeader = '-----BEGIN ' + 'PRIVATE KEY-----';
    const fakePw = 'Zx9' + 'HardcodedPassw0rd!' + '7721';
    const composeFallback = 'qwe' + 'Rty_prod_fallback_' + '5555';
    const p1 = path.join(plantDir, 'plant-key.txt');
    fs.writeFileSync(p1, `${pkHeader}\nMIIfakebytesnotreal\n`, 'utf8');
    const p2 = path.join(plantDir, 'plant-db.js');
    fs.writeFileSync(p2, `const cfg = { DB_PASSWORD: '${fakePw}' };\n`, 'utf8');
    const p3 = path.join(plantDir, 'plant-compose.yml');
    fs.writeFileSync(p3, `services:\n  db:\n    environment:\n      - POSTGRES_PASSWORD=\${POSTGRES_PASSWORD:-${composeFallback}}\n`, 'utf8');

    const cleanRun = runNodeCli('scripts/deploy/check-secrets.cjs', ['--files', cleanF], { dbName: 'test_hse_r05_wpc' });
    assertEq(cleanRun.code, 0, `clean temp file must pass scanner exit 0: ${cleanRun.stdout}`);

    const plantRun = runNodeCli('scripts/deploy/check-secrets.cjs', ['--files', `${cleanF},${p1},${p2},${p3}`], { dbName: 'test_hse_r05_wpc' });
    assertEq(plantRun.code, 1, 'planted secrets must exit 1');
    assert(plantRun.json && plantRun.json.ok === false, 'plant report ok:false');
    const rules = new Set(plantRun.json.findings.map((f) => f.rule));
    assert(rules.has('private_key_block') && rules.has('hardcoded_credential_assignment'), `detected rules: ${[...rules].join(',')}`);
    const reportStr = JSON.stringify(plantRun.json);
    assert(!reportStr.includes(fakePw) && !reportStr.includes(composeFallback), 'planted secret values must NOT be echoed unmasked in report');

    const tplCopy = path.join(plantDir, 'production.env.example');
    const origTpl = fs.readFileSync(path.join(ROOT, 'deploy/config/production.env.example'), 'utf8');
    const randomHex = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(tplCopy, origTpl.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomHex}`), 'utf8');
    const badTpl = secretsMod.checkEnvTemplate(tplCopy);
    assertEq(badTpl.ok, false, 'env template with 64-hex random-looking JWT_SECRET must fail');
    assert(badTpl.suspiciousPlaceholders.length >= 1, 'suspicious placeholder reported');
    return { plantExitCode: plantRun.code, plantFindings: plantRun.json.findings.length, secretsMaskedInReport: true, tamperedEnvTemplateRejected: true };
  });

  // =========================================================================
  // Group G: REAL full backup & restore rehearsal on test_hse_r05_wpc -> test_hse_r05_wpc_restore
  // =========================================================================
  const sourceDbName = 'test_hse_r05_wpc';
  const restoreDbName = 'test_hse_r05_wpc_restore';
  const dumpFile = path.join(LOG_DIR, 'wpc-backup-1.dump');
  const preSnapFile = path.join(LOG_DIR, 'wpc-source-pre-backup-snapshot.json');
  let preSnapshot = null;
  let backupResult = null;
  let restore1Report = null;
  let recoveryReport = null;

  await test('G01', 'pre-backup identity check on test_hse_r05_wpc and full per-table snapshot with SHA256 checksums', async () => {
    const t0 = Date.now();
    const c = await connectTestDb(sourceDbName);
    let sourceLiveTables = 0;
    try {
      const ident = (await c.query('SELECT current_database() AS db, current_user AS usr')).rows[0];
      console.log(`[REHEARSAL] source current_database()=${ident.db}, current_user=${ident.usr}`);
      assertEq(ident.db, sourceDbName, 'source current_database() confirmed test_hse_r05_wpc');
      sourceLiveTables = (await publicTableNames(c)).length;
      preSnapshot = await snapLib.collectSnapshot(c, { includeChecksums: true });
    } finally { await c.end(); }
    ctx.evidence.preSnapshotMs = Date.now() - t0;
    fs.writeFileSync(preSnapFile, JSON.stringify(preSnapshot, null, 2), 'utf8');
    assertEq(preSnapshot.tableCount, sourceLiveTables, 'snapshot table count matches live public tables');
    assert(preSnapshot.tableCount >= 19, 'all baseline tables captured');
    assert(preSnapshot.totalRows > 0, 'non-empty baseline rows captured');
    for (const [name, t] of Object.entries(preSnapshot.tables)) {
      assert(typeof t.sha256 === 'string' && t.sha256.length === 64, `table ${name} sha256 computed`);
      assert(typeof t.foreignKeyCount === 'number' && typeof t.indexCount === 'number', `table ${name} FK/index counts recorded`);
    }
    return { database: preSnapshot.database, tables: preSnapshot.tableCount, totalRows: preSnapshot.totalRows, totalFKs: preSnapshot.totalForeignKeys, totalIndexes: preSnapshot.totalIndexes };
  });

  await test('G02', 'real pg_dump custom backup via db-backup.cjs -> SHA256/bytes/.meta.json/TOC verified', async () => {
    const r = runNodeCli('scripts/deploy/db-backup.cjs', [
      '--db', sourceDbName, '--out', dumpFile, '--report', path.join(LOG_DIR, 'wpc-backup-1.json'),
    ], { dbName: sourceDbName });
    assertEq(r.code, 0, `backup CLI exit 0: ${r.stdout}`);
    backupResult = r.json;
    assert(backupResult.ok, 'backup ok');
    const meta = JSON.parse(fs.readFileSync(`${dumpFile}.meta.json`, 'utf8'));
    assertEq(Object.keys(meta).sort(), ['bytes', 'createdAt', 'dbName', 'pgDumpVersion', 'sha256', 'tableCount', 'tocCount'].sort(), 'meta.json exact required keys');
    assertEq(meta.dbName, sourceDbName, 'meta dbName source');
    assertEq(meta.sha256, safety.sha256File(dumpFile), 'meta sha256 matches dump file');
    assertEq(meta.bytes, fs.statSync(dumpFile).size, 'meta bytes matches file size');
    assert(meta.tableCount === preSnapshot.tableCount && meta.tableCount > 0, 'meta tableCount matches all public tables');
    assert(meta.tocCount > meta.tableCount, 'TOC entries readable and include data/index entries');
    assert(meta.pgDumpVersion.startsWith('17'), 'pg_dump 17 used');
    return { bytes: meta.bytes, tableCount: meta.tableCount, tocCount: meta.tocCount, sha256: meta.sha256.slice(0, 16) + '...', durationMs: r.json.durationMs };
  });

  await test('G03', 'create fresh empty test_hse_r05_wpc_restore and restore with --verify-against-snapshot (100% match exit 0)', async () => {
    await createFreshTestDb(restoreDbName); // 断言非预存 -> CREATE DATABASE 全新空库
    const c = await connectTestDb(restoreDbName);
    try { assertEq((await publicTableNames(c)).length, 0, 'fresh restore target starts with 0 tables'); } finally { await c.end(); }

    const reportPath = path.join(LOG_DIR, 'wpc-restore-1-report.json');
    const r = runNodeCli('scripts/deploy/db-restore.cjs', [
      '--db', restoreDbName, '--file', dumpFile, '--verify-against-snapshot', preSnapFile, '--report', reportPath,
    ], { dbName: restoreDbName });
    assertEq(r.code, 0, `restore exit 0 expected: ${r.stdout.slice(-2000)}`);
    restore1Report = r.json;
    assert(restore1Report.ok && restore1Report.mismatches.length === 0, '0 mismatches');
    assertEq(restore1Report.tablesRestored, preSnapshot.tableCount, 'all tables restored');
    assertEq(restore1Report.rowsVerified, preSnapshot.totalRows, 'all rows verified equal');
    assertEq(restore1Report.checksumMismatches, 0, '0 checksum mismatches across every table');
    return { tablesRestored: restore1Report.tablesRestored, rowsVerified: restore1Report.rowsVerified, mismatches: restore1Report.mismatches.length };
  });

  await test('G04', 'restore safety: non-empty target refused without flags, SHA256-tampered dump refused BEFORE pg_restore spawn, prod gate refused', async () => {
    // 1. 非空目标默认拒绝（mock spawn 证明 pg_restore 子进程未启动）
    let spawnCalls = 0;
    const mockSpawn = () => { spawnCalls++; return { status: 0, stdout: '', stderr: '' }; };
    await assertRejectAsync(() => restoreMod.runRestore({
      dbName: restoreDbName, file: dumpFile, allowNonempty: false, replace: false, ...pgEnvOpts(),
    }, { spawnSyncImpl: mockSpawn }), 'TARGET_NOT_EMPTY');
    assertEq(spawnCalls, 0, 'pg_restore not spawned when target non-empty refused');

    // 2. 复制备份并翻转 1 个字节（保留原 .meta.json） -> SHA256 不符必须在碰目标库前中止
    const tamperedDump = path.join(LOG_DIR, 'wpc-backup-tampered.dump');
    fs.copyFileSync(dumpFile, tamperedDump);
    fs.copyFileSync(`${dumpFile}.meta.json`, `${tamperedDump}.meta.json`);
    const buf = fs.readFileSync(tamperedDump);
    buf[Math.floor(buf.length / 2)] ^= 0x5A;
    fs.writeFileSync(tamperedDump, buf);

    const targetBefore = await (async () => {
      const c = await connectTestDb(restoreDbName);
      try { return await snapLib.collectSnapshot(c, { includeChecksums: true }); } finally { await c.end(); }
    })();

    let tamperMockCalls = 0;
    const tamperMock = () => { tamperMockCalls++; return { status: 0, stdout: '', stderr: '' }; };
    await assertRejectAsync(() => restoreMod.runRestore({
      dbName: restoreDbName, file: tamperedDump, replace: true, ...pgEnvOpts(),
    }, { spawnSyncImpl: tamperMock }), 'BACKUP_SHA256_MISMATCH');
    assertEq(tamperMockCalls, 0, 'pg_restore child process never spawned for tampered dump (even with --replace)');

    const cliTamper = runNodeCli('scripts/deploy/db-restore.cjs', [
      '--db', restoreDbName, '--file', tamperedDump, '--replace',
      '--report', path.join(LOG_DIR, 'wpc-restore-tamper-refusal.json'),
    ], { dbName: restoreDbName });
    assert(cliTamper.code !== 0 && cliTamper.json && cliTamper.json.code === 'BACKUP_SHA256_MISMATCH', 'CLI tamper restore exits non-zero with BACKUP_SHA256_MISMATCH');
    assert(cliTamper.json.pgRestoreExecuted === false && cliTamper.json.targetDbTouched === false, 'tamper refusal flags target untouched');

    const targetAfter = await (async () => {
      const c = await connectTestDb(restoreDbName);
      try { return await snapLib.collectSnapshot(c, { includeChecksums: true }); } finally { await c.end(); }
    })();
    const diffAfterTamper = snapLib.compareSnapshots(targetBefore, targetAfter);
    assert(diffAfterTamper.ok, 'target DB content byte-identical before/after tampered restore attempt');

    // 3. 生产库名门禁（--dry-gate-only 与普通调用均立即拒绝）
    for (const extraArgs of [['--dry-gate-only'], []]) {
      const g = runNodeCli('scripts/deploy/db-restore.cjs', ['--db', 'safety_dashboard', '--file', dumpFile, ...extraArgs], {
        dbName: sourceDbName, extraEnv: { DB_PORT: '5999' },
      });
      assert(g.code !== 0 && g.json && g.json.code === 'DB_SAFETY_GATE', 'safety_dashboard gate refused before connect');
      assert(/DB_SAFETY_GATE/.test(g.json.error) && !/ECONNREFUSED/.test(g.json.error), 'gate message not connect error');
    }
    return { nonemptyRefusedNoSpawn: true, tamperRefusedNoSpawn: true, targetUnchangedAfterTamper: true, prodGateRefused: true };
  });

  await test('G05', 'disaster recovery: simulate data loss in restore DB, verify mismatch, --replace restore recovers 100% + live source check', async () => {
    const tc = await connectTestDb(restoreDbName);
    try {
      await tc.query('DELETE FROM public.r04_hazard_transition_audit');
      await tc.query('DELETE FROM public.hazards WHERE id IN (SELECT id FROM public.hazards ORDER BY id LIMIT 2)');
      const damagedSnap = await snapLib.collectSnapshot(tc, { includeChecksums: true });
      const beforeRecovery = snapLib.compareSnapshots(preSnapshot, damagedSnap);
      assert(beforeRecovery.ok === false && beforeRecovery.mismatches.length > 0, 'simulated data loss really creates mismatches vs backup snapshot');
      ctx.evidence.disasterSimulatedMismatchesBeforeRecovery = beforeRecovery.mismatches.length;
    } finally { await tc.end(); }

    const reportPath = path.join(LOG_DIR, 'wpc-restore-recovery-report.json');
    const r = runNodeCli('scripts/deploy/db-restore.cjs', [
      '--db', restoreDbName, '--file', dumpFile, '--replace', '--source-db', sourceDbName, '--report', reportPath,
    ], { dbName: restoreDbName });
    assertEq(r.code, 0, `--replace disaster recovery exit 0 expected: ${r.stdout.slice(-2500)}`);
    recoveryReport = r.json;
    assert(recoveryReport.ok && recoveryReport.mismatches.length === 0, 'recovery 0 mismatches via live source');
    assertEq(recoveryReport.rowsVerified, preSnapshot.totalRows, 'recovery rowsVerified equals pre-backup totalRows');

    // 独立再比对原始备份前快照（每表 SHA256）证明恢复内容与备份前一致
    const cAfter = await connectTestDb(restoreDbName);
    let recoveredSnap;
    try { recoveredSnap = await snapLib.collectSnapshot(cAfter, { includeChecksums: true }); } finally { await cAfter.end(); }
    const vsOriginal = snapLib.compareSnapshots(preSnapshot, recoveredSnap);
    assert(vsOriginal.ok, `recovered DB matches original pre-backup snapshot 100%: ${JSON.stringify(vsOriginal.mismatches).slice(0, 500)}`);
    ctx.evidence.recoveryVsOriginalSnapshotMismatches = vsOriginal.mismatches.length;
    return { preRecoveryMismatches: ctx.evidence.disasterSimulatedMismatchesBeforeRecovery, postRecoveryMismatches: vsOriginal.mismatches.length, rowsRecovered: recoveryReport.rowsVerified };
  });

  await test('G06', 'consolidate real rehearsal metrics and verify source DB + restore DB both intact for Integration Owner', async () => {
    const sc = await connectTestDb(sourceDbName);
    const tc = await connectTestDb(restoreDbName);
    let srcCmp, dstCmp, srcTables, dstTables;
    try {
      srcCmp = snapLib.compareSnapshots(preSnapshot, await snapLib.collectSnapshot(sc, { includeChecksums: true }));
      dstCmp = snapLib.compareSnapshots(preSnapshot, await snapLib.collectSnapshot(tc, { includeChecksums: true }));
      srcTables = preSnapshot.tableCount;
      dstTables = Object.keys((await snapLib.collectSnapshot(tc, { includeChecksums: false })).tables).length;
    } finally { await sc.end(); await tc.end(); }
    assert(srcCmp.ok && dstCmp.ok, 'both source and restore DB match pre-backup snapshot 100% at end');

    ctx.evidence.backupRestore = {
      sourceDb: sourceDbName,
      targetDb: restoreDbName,
      sourceCurrentDatabaseVerified: sourceDbName,
      dumpPath: dumpFile,
      dumpSha256: backupResult.sha256,
      dumpBytes: backupResult.bytes,
      pgDumpVersion: backupResult.pgDumpVersion,
      tocCount: backupResult.tocCount,
      tablesRestored: recoveryReport.tablesRestored || dstTables,
      sourceTableCount: srcTables,
      rowsVerified: recoveryReport.rowsVerified,
      preBackupTotalRows: preSnapshot.totalRows,
      totalForeignKeys: preSnapshot.totalForeignKeys,
      totalIndexes: preSnapshot.totalIndexes,
      totalConstraints: preSnapshot.totalConstraints,
      mismatches: dstCmp.mismatches.length,
      checksumMismatches: dstCmp.checksumMismatches,
      disasterSimulatedMismatchesBeforeRecovery: ctx.evidence.disasterSimulatedMismatchesBeforeRecovery,
      recoveryVsOriginalSnapshotMismatches: ctx.evidence.recoveryVsOriginalSnapshotMismatches,
      durationsMs: {
        preSnapshot: ctx.evidence.preSnapshotMs,
        backupTotal: backupResult.durationMs,
        pgDump: backupResult.dumpDurationMs,
        tocVerify: backupResult.tocVerifyDurationMs,
        restoreFreshTotal: restore1Report.durationMs,
        restoreFreshPgRestore: restore1Report.pgRestoreDurationMs,
        disasterRecoveryTotal: recoveryReport.durationMs,
        disasterRecoveryPgRestore: recoveryReport.pgRestoreDurationMs,
      },
      keptIntactForIntegration: [sourceDbName, restoreDbName],
      artifacts: {
        dumpMeta: `${dumpFile}.meta.json`,
        sourceSnapshot: preSnapFile,
        backupReport: path.join(LOG_DIR, 'wpc-backup-1.json'),
        restoreFreshReport: path.join(LOG_DIR, 'wpc-restore-1-report.json'),
        recoveryReport: path.join(LOG_DIR, 'wpc-restore-recovery-report.json'),
      },
    };
    fs.writeFileSync(path.join(LOG_DIR, 'wpc-backup-restore-evidence.json'), JSON.stringify(ctx.evidence.backupRestore, null, 2), 'utf8');
    return { dumpBytes: backupResult.bytes, tablesRestored: ctx.evidence.backupRestore.tablesRestored, rowsVerified: ctx.evidence.backupRestore.rowsVerified, mismatches: 0 };
  });
}

async function assertRejectAsync(fn, expectedCodeOrSubstr) {
  let threw = null;
  try { await fn(); } catch (e) { threw = e; }
  if (!threw) throw new Error(`Expected async rejection but resolved (${expectedCodeOrSubstr || ''})`);
  if (expectedCodeOrSubstr) {
    const codeOrMsg = `${threw.code || ''} ${threw.message || ''}`;
    if (!codeOrMsg.includes(expectedCodeOrSubstr)) {
      throw new Error(`Expected rejection code/message containing ${expectedCodeOrSubstr}, got code=${threw.code} msg=${threw.message}`);
    }
  }
  return threw;
}

function assertThrows(fn, msg) {
  let threw = false;
  try { fn(); } catch (_) { threw = true; }
  if (!threw) throw new Error(`Expected sync throw: ${msg}`);
}

async function main() {
  const allStarted = Date.now();
  let fatalError = null;
  try {
    await runAll();
  } catch (e) {
    fatalError = e;
    console.error(`[FATAL RUNNER ERROR] ${safety.redactSecrets(e.stack || e.message, [PG_PASSWORD])}`);
  }

  // 清理临时库与角色（不删除 test_hse_r05_wpc 和 test_hse_r05_wpc_restore），并作为测试项计入 SUMMARY
  let cleanupResult;
  try {
    cleanupResult = await cleanupEphemeral();
  } catch (e) {
    cleanupResult = { ok: false, errors: [e.message] };
  }
  if (cleanupResult.ok && !fatalError) {
    results.push({ id: 'Z01', name: 'cleanup temporary DBs/roles while keeping test_hse_r05_wpc and test_hse_r05_wpc_restore intact', pass: true, durationMs: 0, detail: cleanupResult });
    console.log('[PASS] Z01 cleanup temporary DBs/roles while keeping test_hse_r05_wpc and test_hse_r05_wpc_restore intact');
  } else {
    results.push({ id: 'Z01', name: 'cleanup temporary DBs/roles while keeping test_hse_r05_wpc and test_hse_r05_wpc_restore intact', pass: false, error: JSON.stringify({ cleanupResult, fatal: fatalError ? fatalError.message : null }) });
    console.log(`[FAIL] Z01 cleanup error: ${JSON.stringify(cleanupResult)} fatal=${fatalError ? fatalError.message : 'none'}`);
  }

  const total = results.length;
  const pass = results.filter((r) => r.pass).length;
  const fail = total - pass;

  const evidenceDoc = {
    generatedAt: new Date().toISOString(),
    totalDurationMs: Date.now() - allStarted,
    summary: { total, pass, fail },
    tests: results,
    evidence: ctx.evidence,
    cleanup: cleanupResult,
    databaseRetention: {
      kept: [...ctx.keepDbs],
      temporaryDropped: [...ctx.createdDbs].filter((n) => !ctx.keepDbs.has(n)),
    },
  };
  fs.writeFileSync(path.join(LOG_DIR, 'wpc-test-evidence.json'), JSON.stringify(evidenceDoc, null, 2) + '\n', 'utf8');
  console.log(`SUMMARY: total=${total} pass=${pass} fail=${fail}`);
  process.exitCode = fail === 0 ? 0 : 1;
}

main();
