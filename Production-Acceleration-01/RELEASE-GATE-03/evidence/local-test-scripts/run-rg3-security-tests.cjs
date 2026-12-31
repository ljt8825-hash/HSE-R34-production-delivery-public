#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-03 本机验证：任务 A 生产迁移包装器安全加固 + 任务 B 原生备份/恢复脚本加固。
 * 仅连接 127.0.0.1:55437 的 test_rg3_* 合成测试库；不连接任何生产库、不读取生产业务数据。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { Client } = require('F:/hse-production-acceleration-01/worktrees/candidate/server/node_modules/pg');

const SERVER_DIR = 'F:/hse-production-acceleration-01/worktrees/candidate/server';
const WRAPPER = path.join(SERVER_DIR, 'db/migrations/run-production-migrations.cjs');
const MIG_DIR = path.join(SERVER_DIR, 'db/migrations');
const BACKUP_SCRIPT = path.join(SERVER_DIR, 'scripts/native-pg-backup.cjs');
const RESTORE_SCRIPT = path.join(SERVER_DIR, 'scripts/native-pg-restore-verify.cjs');
const TLS_MODULE = path.join(SERVER_DIR, 'scripts/lib/pg-tls-policy.cjs');
const FIX_DIR = 'F:/hse-local-test/scripts/release-gate-02/fixtures';
const OUT_DIR = 'F:/hse-local-test/logs/release-gate-03';
const WORK_DIR = 'F:/hse-local-test/tmp/release-gate-03';
const BACKUP_DIR = path.join(WORK_DIR, 'backups');
const PG_BIN = 'D:/PostgreSQL/17/bin';
const PG_HOST = '127.0.0.1';
const PG_PORT = 55437;
const PG_USER = 'postgres';
const CONFIRM_LOCK_KEY = 781003001;
const LOCAL_PASSWORD_PLACEHOLDER = 'local-trust-placeholder-rg03-do-not-log';

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const wrapperModule = require(WRAPPER);
const tlsModule = require(TLS_MODULE);
const results = [];
function record(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700)}`);
}
function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function migrationShas() {
  const out = {};
  for (const f of fs.readdirSync(MIG_DIR).filter((x) => /^\d{3}_.+\.sql$/.test(x)).sort()) {
    out[f.slice(0, 3)] = crypto.createHash('sha256').update(fs.readFileSync(path.join(MIG_DIR, f))).digest('hex');
  }
  return out;
}
const MIG_SHAS = migrationShas();

async function admin(sql) {
  const c = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: 'postgres' });
  await c.connect();
  try { return await c.query(sql); } finally { await c.end(); }
}
async function recreateDb(dbName) {
  if (!/^test_rg3_[a-z0-9_]+$/.test(dbName)) throw new Error(`refuse db name ${dbName}`);
  await admin(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${dbName}`);
}
async function dbExists(dbName) {
  const r = await admin(`SELECT 1 FROM pg_database WHERE datname = '${dbName}'`);
  return r.rows.length > 0;
}
async function withDb(dbName, fn) {
  const c = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: dbName });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
async function execSqlFile(dbName, file) {
  const sql = fs.readFileSync(path.join(FIX_DIR, file), 'utf8');
  return withDb(dbName, (c) => c.query(sql));
}
async function createLedger(dbName, versions) {
  await withDb(dbName, async (c) => {
    await c.query(`CREATE TABLE public.schema_migrations (
      version varchar(64) PRIMARY KEY, name varchar(255) NOT NULL, sha256 char(64) NOT NULL,
      execution_ms integer NOT NULL DEFAULT 0, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const v of versions) {
      const file = fs.readdirSync(MIG_DIR).find((f) => f.startsWith(`${v}_`) && /^\d{3}_[a-z0-9_]+\.sql$/.test(f));
      if (!file) throw new Error(`missing migration file for ledger ${v}`);
      await c.query('INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ($1,$2,$3,$4)', [v, file, MIG_SHAS[v], 1]);
    }
  });
}
function runNode(script, args, envOverrides = {}) {
  const env = { ...process.env, PGPASSWORD: LOCAL_PASSWORD_PLACEHOLDER, ...envOverrides };
  for (const [k, v] of Object.entries(envOverrides)) if (v === undefined) delete env[k];
  const r = spawnSync(process.execPath, [script, ...args], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 180000 });
  return { exitCode: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message) : null };
}
function parseJson(text) { try { return JSON.parse(text); } catch (_) { return null; } }

async function backupDb(dbName, label, extraArgs = []) {
  const dir = path.join(BACKUP_DIR, `${dbName}-${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const args = [
    '--host', PG_HOST, '--port', String(PG_PORT), '--database', dbName, '--user', PG_USER,
    '--output-dir', dir, '--pg-bin-dir', PG_BIN, '--label', label,
    '--synthetic-test-only', '--db-ssl-mode', 'disable', ...extraArgs,
  ];
  const r = runNode(BACKUP_SCRIPT, args);
  const parsed = parseJson(r.stdout);
  if (r.exitCode !== 0 || !parsed || parsed.status !== 'PASS') {
    throw new Error(`backup failed db=${dbName}: exit=${r.exitCode} ${r.stdout.slice(0, 600)} ${r.stderr.slice(0, 300)}`);
  }
  return { ...parsed, stdoutRaw: r.stdout, stderrRaw: r.stderr, backupArgs: args };
}
async function restoreVerify(args, envOverrides = {}) {
  const r = runNode(RESTORE_SCRIPT, args, envOverrides);
  return { exitCode: r.exitCode, json: parseJson(r.stdout), stdout: r.stdout, stderr: r.stderr };
}
function token(db, host, from, to) { return `MIGRATE ${db} ON ${host} VERSIONS ${from}-${to}`; }
function runWrapper(dbName, from, to, backupMetaFile, extraArgs = [], envOverrides = {}) {
  const auditFile = path.join(OUT_DIR, `wrapper-audit-${dbName}.jsonl`);
  const args = [
    '--expected-db', dbName, '--expected-host', PG_HOST, '--from', from, '--to', to,
    '--backup-verification-file', backupMetaFile,
    '--confirm', token(dbName, PG_HOST, from, to),
    '--audit-file', auditFile,
    ...extraArgs,
  ];
  if (!envOverrides.__noSynthetic && !extraArgs.includes('--synthetic-test-only')) args.unshift('--synthetic-test-only');
  const env = {
    ...process.env,
    ALLOW_PRODUCTION_MIGRATION: '1', DB_HOST: PG_HOST, DB_PORT: String(PG_PORT), DB_USER: PG_USER, DB_NAME: dbName,
    PGPASSWORD: '',
    ...envOverrides,
  };
  delete env.__noSynthetic;
  const r = spawnSync(process.execPath, [WRAPPER, ...args], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 120000 });
  const json = parseJson(r.stdout);
  return { exitCode: r.status, json, stdout: r.stdout, stderr: r.stderr, auditFile };
}

async function testTlsPolicyModule() {
  const requirePolicy = tlsModule.resolveTlsPolicy({ mode: 'require', syntheticTestOnly: false, host: 'db.example.com', port: 5432, database: 'hse' });
  const reqSsl = tlsModule.buildPgClientSsl(requirePolicy.policy, 'db.example.com');
  const reqEnv = tlsModule.buildLibpqEnv({}, requirePolicy.policy);
  record('tls:policy-require-node-and-libpq-consistent', requirePolicy.blockers.length === 0 && reqSsl && reqSsl.rejectUnauthorized === false && reqEnv.PGSSLMODE === 'require', { blockers: requirePolicy.blockers, reqSsl, pgssl: reqEnv.PGSSLMODE });

  const caPath = path.join(WORK_DIR, 'dummy-ca.pem');
  fs.writeFileSync(caPath, '-----BEGIN CERTIFICATE-----\nDUMMY-TEST-CA\n-----END CERTIFICATE-----\n', 'utf8');
  const verifyPolicy = tlsModule.resolveTlsPolicy({ mode: 'verify-full', caFile: caPath, syntheticTestOnly: false, host: 'db.example.com', port: 5432, database: 'hse' });
  const verifySsl = tlsModule.buildPgClientSsl(verifyPolicy.policy, 'db.example.com');
  const verifyEnv = tlsModule.buildLibpqEnv({}, verifyPolicy.policy);
  record('tls:policy-verify-full-ca-node-libpq-consistent', verifyPolicy.blockers.length === 0 && verifySsl && verifySsl.rejectUnauthorized === true && verifySsl.servername === 'db.example.com' && Buffer.isBuffer(verifySsl.ca) && verifySsl.ca.toString().includes('DUMMY-TEST-CA') && verifyEnv.PGSSLMODE === 'verify-full' && verifyEnv.PGSSLROOTCERT === caPath, { blockers: verifyPolicy.blockers, tls: tlsModule.describeTlsPolicy(verifyPolicy.policy), pgssl: verifyEnv.PGSSLMODE, hasRootCert: Boolean(verifyEnv.PGSSLROOTCERT) });

  const missing = tlsModule.resolveTlsPolicy({ mode: null, syntheticTestOnly: false, host: 'db.example.com', port: 5432, database: 'hse' });
  record('tls:production-missing-mode-fail-closed', missing.blockers.includes('DB_TLS_MODE_REQUIRED') && !missing.policy.mode, missing.blockers);
  const prodDisable = tlsModule.resolveTlsPolicy({ mode: 'disable', syntheticTestOnly: false, host: '127.0.0.1', port: 55437, database: 'test_x' });
  record('tls:production-disable-fail-closed', prodDisable.blockers.includes('DB_TLS_DISABLE_REQUIRES_SYNTHETIC_TEST_ONLY'), prodDisable.blockers);
  const synthDisable = tlsModule.resolveTlsPolicy({ mode: 'disable', syntheticTestOnly: true, host: '127.0.0.1', port: 55437, database: 'test_x' });
  record('tls:synthetic-loopback-disable-allowed', synthDisable.blockers.length === 0 && synthDisable.policy.mode === 'disable', synthDisable.blockers);
  const badCa = tlsModule.resolveTlsPolicy({ mode: 'verify-full', caFile: path.join(WORK_DIR, 'missing-ca.pem'), syntheticTestOnly: false, host: 'db.example.com', port: 5432, database: 'hse' });
  record('tls:verify-full-missing-ca-rejected', badCa.blockers.some((b) => b.startsWith('DB_SSL_CA_FILE_UNREADABLE')), badCa.blockers);
}

async function testGateRejections() {
  const dummyDb = 'test_rg3_gate_dummy';
  const confirm = token(dummyDb, PG_HOST, '006', '006');
  const baseArgs = ['--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', path.join(OUT_DIR, 'no-meta.json'), '--confirm', confirm];
  const runGate = (label, { args, env = {}, expectedBlocker }) => {
    const envFull = { ...process.env, ALLOW_PRODUCTION_MIGRATION: '1', DB_HOST: PG_HOST, DB_PORT: String(PG_PORT), DB_USER: PG_USER, DB_NAME: dummyDb, ...env };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete envFull[k];
    const r = spawnSync(process.execPath, [WRAPPER, ...args], { cwd: SERVER_DIR, env: envFull, encoding: 'utf8', timeout: 30000 });
    const json = parseJson(r.stdout);
    const blockers = (json && json.blockers) || [];
    record(`wrapper-gate:${label}`, r.status === 2 && blockers.some((b) => String(b).includes(expectedBlocker)), { exitCode: r.status, expectedBlocker, blockers });
  };
  runGate('no-args-default-deny', { args: [], env: { ALLOW_PRODUCTION_MIGRATION: undefined }, expectedBlocker: 'ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED' });
  runGate('missing-switch', { args: ['--synthetic-test-only', ...baseArgs], env: { ALLOW_PRODUCTION_MIGRATION: undefined }, expectedBlocker: 'ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED' });
  runGate('missing-expected-db', { args: ['--synthetic-test-only', '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', confirm], expectedBlocker: 'EXPECTED_DB_MISSING' });
  runGate('missing-expected-host', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', confirm], expectedBlocker: 'EXPECTED_HOST_MISSING' });
  runGate('missing-version-range', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--backup-verification-file', baseArgs[8], '--confirm', confirm], expectedBlocker: 'VERSION_RANGE_MISSING' });
  runGate('missing-backup-file', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--confirm', confirm], expectedBlocker: 'BACKUP_VERIFICATION_FILE_MISSING' });
  runGate('missing-confirm', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8]], expectedBlocker: 'MANUAL_CONFIRM_MISSING' });
  runGate('forbidden-force', { args: ['--synthetic-test-only', ...baseArgs, '--force'], expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--force' });
  runGate('forbidden-skip-sha', { args: ['--synthetic-test-only', ...baseArgs, '--skip-sha'], expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--skip-sha' });
  runGate('forbidden-password-arg', { args: ['--synthetic-test-only', ...baseArgs, '--password=should-not-be-accepted'], expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--password' });
  runGate('confirm-mismatch', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', 'MIGRATE wrong ON wrong VERSIONS 006-006'], expectedBlocker: 'MANUAL_CONFIRM_MISMATCH' });
  runGate('env-db-mismatch', { args: ['--synthetic-test-only', ...baseArgs], env: { DB_NAME: 'test_rg3_other_db' }, expectedBlocker: 'ENV_DB_NAME_NE_EXPECTED_DB' });
  runGate('env-host-mismatch', { args: ['--synthetic-test-only', ...baseArgs], env: { DB_HOST: '10.0.0.99' }, expectedBlocker: 'ENV_DB_HOST_NE_EXPECTED_HOST' });
  runGate('synthetic-refuses-non-test-db', { args: ['--synthetic-test-only', '--expected-db', 'prod_hse', '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', token('prod_hse', PG_HOST, '006', '006')], env: { DB_NAME: 'prod_hse' }, expectedBlocker: 'SYNTHETIC_TEST_DB_MUST_MATCH_test_*' });
  runGate('synthetic-refuses-port-5432', { args: ['--synthetic-test-only', ...baseArgs], env: { DB_PORT: '5432' }, expectedBlocker: 'SYNTHETIC_TEST_PORT_MUST_NOT_BE_5432' });
  runGate('non-synthetic-refuses-test-db-loopback', { args: ['--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', confirm], expectedBlocker: 'NON_SYNTHETIC_MODE_REFUSES_TEST_DB' });
  runGate('production-missing-tls-mode-fail-closed', { args: ['--expected-db', 'prod_hse', '--expected-host', 'db.example.com', '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', token('prod_hse', 'db.example.com', '006', '006')], env: { DB_NAME: 'prod_hse', DB_HOST: 'db.example.com' }, expectedBlocker: 'DB_TLS_MODE_REQUIRED' });
  runGate('production-tls-disable-fail-closed', { args: ['--db-ssl-mode', 'disable', '--expected-db', 'prod_hse', '--expected-host', 'db.example.com', '--from', '006', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', token('prod_hse', 'db.example.com', '006', '006')], env: { DB_NAME: 'prod_hse', DB_HOST: 'db.example.com' }, expectedBlocker: 'DB_TLS_DISABLE_REQUIRES_SYNTHETIC_TEST_ONLY' });
  runGate('verify-full-missing-ca-rejected', { args: ['--synthetic-test-only', '--db-ssl-mode', 'verify-full', '--db-ssl-ca-file', path.join(WORK_DIR, 'missing-ca.pem'), ...baseArgs], expectedBlocker: 'DB_SSL_CA_FILE_UNREADABLE' });
  runGate('timeout-lock-too-small', { args: ['--synthetic-test-only', ...baseArgs, '--lock-timeout-ms', '50'], expectedBlocker: 'invalid:lockTimeoutMs=50' });
  runGate('timeout-lock-too-large', { args: ['--synthetic-test-only', ...baseArgs, '--lock-timeout-ms', '99999999'], expectedBlocker: 'invalid:lockTimeoutMs=99999999' });
  runGate('timeout-statement-too-large', { args: ['--synthetic-test-only', ...baseArgs, '--statement-timeout-ms', '99999999'], expectedBlocker: 'invalid:statementTimeoutMs=99999999' });
  runGate('unknown-version-range', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '006', '--to', '999', '--backup-verification-file', baseArgs[8], '--confirm', token(dummyDb, PG_HOST, '006', '999')], expectedBlocker: 'VERSION_RANGE_UNKNOWN_VERSION' });
  runGate('inverted-version-range', { args: ['--synthetic-test-only', '--expected-db', dummyDb, '--expected-host', PG_HOST, '--from', '013', '--to', '006', '--backup-verification-file', baseArgs[8], '--confirm', token(dummyDb, PG_HOST, '013', '006')], expectedBlocker: 'VERSION_RANGE_INVERTED' });
}

async function testBackupAndRestore() {
  const sourceDb = 'test_rg3_backup_source_01';
  await recreateDb(sourceDb);
  await execSqlFile(sourceDb, 'backup-source.sql');

  // 禁止密码参数
  const rPwd = runNode(BACKUP_SCRIPT, ['--host', PG_HOST, '--port', String(PG_PORT), '--database', sourceDb, '--user', PG_USER, '--output-dir', path.join(BACKUP_DIR, 'pwd'), '--synthetic-test-only', '--db-ssl-mode', 'disable', '--password=SECRET_SHOULD_NOT_ECHO']);
  record('backup:password-arg-forbidden-no-echo', rPwd.exitCode === 2 && rPwd.stdout.includes('UNKNOWN_OR_FORBIDDEN_ARG') && !rPwd.stdout.includes('SECRET_SHOULD_NOT_ECHO'), { exitCode: rPwd.exitCode, stdout: rPwd.stdout.slice(0, 400) });

  // 生产缺 TLS / disable 非 synthetic 拒绝
  const rNoTls = runNode(BACKUP_SCRIPT, ['--host', PG_HOST, '--port', String(PG_PORT), '--database', sourceDb, '--user', PG_USER, '--output-dir', path.join(BACKUP_DIR, 'notls')]);
  record('backup:missing-tls-mode-fail-closed', rNoTls.exitCode === 2 && rNoTls.stdout.includes('DB_TLS_MODE_REQUIRED'), { exitCode: rNoTls.exitCode, stdout: rNoTls.stdout.slice(0, 400) });
  const rNoSynTls = runNode(BACKUP_SCRIPT, ['--host', PG_HOST, '--port', String(PG_PORT), '--database', sourceDb, '--user', PG_USER, '--output-dir', path.join(BACKUP_DIR, 'nosyn'), '--db-ssl-mode', 'disable']);
  record('backup:disable-without-synthetic-rejected', rNoSynTls.exitCode === 2 && rNoSynTls.stdout.includes('DB_TLS_DISABLE_REQUIRES_SYNTHETIC_TEST_ONLY'), { exitCode: rNoSynTls.exitCode, stdout: rNoSynTls.stdout.slice(0, 400) });

  const keyTables = ['schema_migrations', 'sys_operation_log', 'rg2_backup_fixture_rows'];
  const keyArgs = keyTables.flatMap((t) => ['--key-table', t]);
  const backup = await backupDb(sourceDb, 'rg3main', keyArgs);
  const meta = JSON.parse(fs.readFileSync(backup.metaFile, 'utf8'));
  const actualSha = sha256File(meta.backupFile);
  const actualSize = fs.statSync(meta.backupFile).size;
  const magic = fs.openSync(meta.backupFile, 'r');
  const mbuf = Buffer.alloc(5); fs.readSync(magic, mbuf, 0, 5, 0); fs.closeSync(magic);
  const listRes = spawnSync(path.join(PG_BIN, 'pg_restore.exe'), ['--list', meta.backupFile], { encoding: 'utf8', timeout: 30000 });
  const listEntries = String(listRes.stdout || '').split(/\r?\n/).filter((l) => /^\d+;/.test(l)).length;
  record('backup:meta-fields-tls-integrity-key-counts', meta.status === 'PASS' && meta.backupKind === 'self-managed-pg_dump-custom-format' && meta.tlsMode === 'disable' && meta.tlsCaFileUsed === false && meta.archiveMagicVerified === true && meta.fileIntegrityReverified === true && meta.pgRestoreListVerified === true && meta.pgRestoreListEntries === listEntries && meta.dumpSha256 === actualSha && meta.size === actualSize && mbuf.toString('ascii') === 'PGDMP' && meta.keyTableRowCounts && meta.keyTableRowCounts.schema_migrations === 2 && meta.keyTableRowCounts.sys_operation_log === 3 && meta.keyTableRowCounts.rg2_backup_fixture_rows === 2 && meta.note.includes('不等同于腾讯云自动备份/PITR'), { metaStatus: meta.status, tlsMode: meta.tlsMode, shaMatch: meta.dumpSha256 === actualSha, sizeMatch: meta.size === actualSize, magic: mbuf.toString('ascii'), listEntries, metaEntries: meta.pgRestoreListEntries, keyCounts: meta.keyTableRowCounts });
  record('backup:no-password-or-connection-secret-in-output-or-meta', !backup.stdoutRaw.includes(LOCAL_PASSWORD_PLACEHOLDER) && !JSON.stringify(meta).includes(LOCAL_PASSWORD_PLACEHOLDER) && !JSON.stringify(meta.commandArgsSanitized).includes('--password'), { stdoutHasSecret: backup.stdoutRaw.includes(LOCAL_PASSWORD_PLACEHOLDER), metaHasSecret: JSON.stringify(meta).includes(LOCAL_PASSWORD_PLACEHOLDER), args: meta.commandArgsSanitized });
  record('backup:filename-contains-db-timestamp-pg-major', new RegExp(`^pgdump_${sourceDb}_\\d{8}_\\d{6}Z_pg17_rg3main\\.dump$`).test(path.basename(meta.backupFile)), path.basename(meta.backupFile));

  // PGPASSFILE 凭据文件通道（无 PGPASSWORD）
  const pgpassFile = path.join(WORK_DIR, 'pgpass-test.conf');
  fs.writeFileSync(pgpassFile, `${PG_HOST}:${PG_PORT}:${sourceDb}:${PG_USER}:${LOCAL_PASSWORD_PLACEHOLDER}\n`, 'utf8');
  const passDir = path.join(BACKUP_DIR, 'passfile');
  fs.mkdirSync(passDir, { recursive: true });
  const rPass = runNode(BACKUP_SCRIPT, ['--host', PG_HOST, '--port', String(PG_PORT), '--database', sourceDb, '--user', PG_USER, '--output-dir', passDir, '--pg-bin-dir', PG_BIN, '--label', 'passfile', '--synthetic-test-only', '--db-ssl-mode', 'disable'], { PGPASSWORD: undefined, PGPASSFILE: pgpassFile });
  const passMeta = parseJson(rPass.stdout);
  record('backup:pgpassfile-channel-works-without-password-leak', rPass.exitCode === 0 && passMeta && passMeta.status === 'PASS' && !rPass.stdout.includes(LOCAL_PASSWORD_PLACEHOLDER) && !JSON.stringify(passMeta).includes(LOCAL_PASSWORD_PLACEHOLDER), { exitCode: rPass.exitCode, hasSecret: rPass.stdout.includes(LOCAL_PASSWORD_PLACEHOLDER) });

  // 元数据篡改/文件替换/截断/过期/归档损坏测试（直接通过 validateBackupVerification 验证）
  const tamperDir = path.join(WORK_DIR, 'tamper');
  fs.mkdirSync(tamperDir, { recursive: true });
  const validCheck = wrapperModule.validateBackupVerification({ filePath: meta.metaFile, expectedDb: sourceDb, expectedHost: PG_HOST, maxAgeHours: 24, expectedTlsMode: 'disable' });
  record('backup-verify:valid-backup-reverified-pass', validCheck.blockers.length === 0 && validCheck.verification.pgRestoreListReverified === true && validCheck.verification.archiveMagic === 'PGDMP' && validCheck.verification.actualSha256 === meta.dumpSha256, validCheck);
  const makeMeta = (name, patch, backupFileOverride = null) => {
    const m = JSON.parse(JSON.stringify(meta));
    if (backupFileOverride) m.backupFile = backupFileOverride;
    Object.assign(m, patch);
    const p = path.join(tamperDir, name);
    m.metaFile = p;
    fs.writeFileSync(p, JSON.stringify(m, null, 2));
    return p;
  };
  const checkTamper = (name, filePath, expectedBlocker, opts = {}) => {
    const c = wrapperModule.validateBackupVerification({ filePath, expectedDb: opts.db || sourceDb, expectedHost: opts.host || PG_HOST, maxAgeHours: opts.maxAgeHours || 24, expectedTlsMode: 'disable' });
    record(`backup-verify:${name}`, c.blockers.some((b) => String(b).includes(expectedBlocker)), { expectedBlocker, blockers: c.blockers });
  };
  checkTamper('fake-pass-json-missing-required-fields', (() => { const p = path.join(tamperDir, 'fake-only-pass.json'); fs.writeFileSync(p, JSON.stringify({ status: 'PASS', database: sourceDb, host: PG_HOST, pgRestoreListVerified: true, dumpSha256: '0'.repeat(64), backupFile: 'missing', completedAt: new Date().toISOString() })); return p; })(), 'BACKUP_KIND_INVALID');
  checkTamper('metadata-database-mismatch', makeMeta('db-mismatch.meta.json', { database: 'test_other_db' }), 'BACKUP_DATABASE_MISMATCH');
  checkTamper('metadata-host-mismatch', makeMeta('host-mismatch.meta.json', { host: '10.0.0.99' }), 'BACKUP_HOST_MISMATCH');
  checkTamper('metadata-expired-time', makeMeta('expired.meta.json', { completedAt: '2020-01-01T00:00:00.000Z' }), 'BACKUP_TOO_OLD_HOURS');
  checkTamper('metadata-size-tampered', makeMeta('size-tampered.meta.json', { size: meta.size + 1 }), 'BACKUP_SIZE_MISMATCH');
  checkTamper('metadata-sha-tampered', makeMeta('sha-tampered.meta.json', { dumpSha256: 'f'.repeat(64) }), 'BACKUP_DUMP_SHA256_MISMATCH');
  checkTamper('metadata-missing-size', makeMeta('missing-size.meta.json', { size: undefined }), 'BACKUP_SIZE_MISSING_OR_INVALID');
  const replacedFile = path.join(tamperDir, 'replaced.dump');
  fs.copyFileSync(meta.backupFile, replacedFile);
  fs.appendFileSync(replacedFile, Buffer.from('replacement-extra-bytes'));
  checkTamper('file-replaced-or-size-changed', makeMeta('replaced.meta.json', {}, replacedFile), 'BACKUP_SIZE_MISMATCH');
  const truncatedFile = path.join(tamperDir, 'truncated.dump');
  fs.writeFileSync(truncatedFile, fs.readFileSync(meta.backupFile).subarray(0, 100));
  checkTamper('file-truncated', makeMeta('truncated.meta.json', {}, truncatedFile), 'BACKUP_SIZE_MISMATCH');
  const corruptFile = path.join(tamperDir, 'corrupt.dump');
  const origBuf = fs.readFileSync(meta.backupFile);
  const corruptBuf = Buffer.from(origBuf);
  corruptBuf.write('XXXXX', 0, 5, 'ascii');
  fs.writeFileSync(corruptFile, corruptBuf);
  const corruptMetaPath = makeMeta('corrupt.meta.json', { size: corruptBuf.length, dumpSha256: sha256File(corruptFile), pgRestoreListEntries: meta.pgRestoreListEntries }, corruptFile);
  const corruptCheck = wrapperModule.validateBackupVerification({ filePath: corruptMetaPath, expectedDb: sourceDb, expectedHost: PG_HOST, maxAgeHours: 24, expectedTlsMode: 'disable' });
  record('backup-verify:corrupt-archive-magic-and-list-reverify-fail', corruptCheck.blockers.includes('BACKUP_ARCHIVE_MAGIC_INVALID_NOT_CUSTOM_FORMAT') && corruptCheck.blockers.some((b) => b.startsWith('BACKUP_PG_RESTORE_LIST_REVERIFY_FAILED')), corruptCheck.blockers);
  // 供 restore 脚本测试的损坏归档（meta 文件名必须与 backup 文件同路径 + .meta.json）
  const restoreCorruptDump = path.join(tamperDir, 'corrupt-restore.dump');
  fs.writeFileSync(restoreCorruptDump, corruptBuf);
  const restoreCorruptMeta = JSON.parse(JSON.stringify(meta));
  restoreCorruptMeta.backupFile = restoreCorruptDump;
  restoreCorruptMeta.size = corruptBuf.length;
  restoreCorruptMeta.dumpSha256 = sha256File(restoreCorruptDump);
  restoreCorruptMeta.metaFile = `${restoreCorruptDump}.meta.json`;
  fs.writeFileSync(`${restoreCorruptDump}.meta.json`, JSON.stringify(restoreCorruptMeta, null, 2));
  const tamperedWrapper = runWrapper('test_rg3_gate_dummy', '006', '006', corruptMetaPath);
  record('backup-verify:wrapper-rejects-tampered-before-connecting', tamperedWrapper.exitCode === 2 && tamperedWrapper.json && tamperedWrapper.json.status === 'REJECTED' && !tamperedWrapper.json.connectedIdentity, { exitCode: tamperedWrapper.exitCode, status: tamperedWrapper.json && tamperedWrapper.json.status, blockers: tamperedWrapper.json && tamperedWrapper.json.blockers });

  // 恢复验证：成功
  const restoreDb = 'test_rg3_restore_01';
  await admin(`DROP DATABASE IF EXISTS ${restoreDb} WITH (FORCE)`);
  const restoreReportFile = path.join(OUT_DIR, 'rg3-restore-success-report.json');
  const restoreOk = await restoreVerify(['--backup-file', meta.backupFile, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', restoreDb, '--user', PG_USER, '--pg-bin-dir', PG_BIN, '--report-file', restoreReportFile]);
  const rj = restoreOk.json || {};
  record('restore:success-reverifies-backup-structure-ledger-key-row-counts', restoreOk.exitCode === 0 && rj.status === 'PASS' && rj.backupIntegrityReverified === true && rj.backupSha256Reverified === true && rj.pgRestoreListReverified === true && rj.structureChecks && rj.structureChecks.schema_migrations && rj.structureChecks.schema_migrations.requiredColumnsPresent === true && rj.migrationLedger && rj.migrationLedger.match === true && rj.migrationLedger.restoredCount === 2 && rj.keyTableRowCountsVerified && Object.values(rj.keyTableRowCountsVerified).every((v) => v.match === true) && rj.restoredPublicTableCount === 3 && rj.residualState && rj.residualState.autoCleanupPerformed === false && rj.residualState.cleanupStatus === 'RETAINED_FOR_MANUAL_REVIEW', { exitCode: restoreOk.exitCode, status: rj.status, blockers: rj.blockers, errors: rj.errors, structure: rj.structureChecks, ledger: rj.migrationLedger, keyCounts: rj.keyTableRowCountsVerified, residual: rj.residualState });
  record('restore:target-test-db-retained-not-auto-dropped', await dbExists(restoreDb), { db: restoreDb });

  // 恢复验证：已存在目标库拒绝覆盖
  const restoreAgain = await restoreVerify(['--backup-file', meta.backupFile, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', restoreDb, '--user', PG_USER, '--pg-bin-dir', PG_BIN]);
  record('restore:existing-target-db-refused-no-overwrite', restoreAgain.exitCode === 2 && restoreAgain.json && restoreAgain.json.status === 'ARG_REJECTED' && restoreAgain.json.blockers.some((b) => b.includes('TARGET_DB_ALREADY_EXISTS_REFUSE_OVERWRITE')) && restoreAgain.json.targetCreated === false, { exitCode: restoreAgain.exitCode, blockers: restoreAgain.json && restoreAgain.json.blockers, targetCreated: restoreAgain.json && restoreAgain.json.targetCreated });

  // 恢复验证：门禁拒绝项
  const rejectRestore = async (name, args, expectedBlocker) => {
    const r = await restoreVerify(args);
    record(`restore-gate:${name}`, r.exitCode === 2 && r.json && r.json.status === 'ARG_REJECTED' && r.json.blockers.some((b) => String(b).includes(expectedBlocker)), { exitCode: r.exitCode, expectedBlocker, blockers: r.json && r.json.blockers });
  };
  await rejectRestore('non-loopback-host', ['--backup-file', meta.backupFile, '--host', '10.0.0.99', '--port', String(PG_PORT), '--target-db', 'test_rg3_reject_host', '--user', PG_USER], 'TARGET_HOST_MUST_BE_LOOPBACK');
  await rejectRestore('port-5432', ['--backup-file', meta.backupFile, '--host', PG_HOST, '--port', '5432', '--target-db', 'test_rg3_reject_port', '--user', PG_USER], 'TARGET_PORT_MUST_NOT_BE_5432');
  await rejectRestore('non-test-db', ['--backup-file', meta.backupFile, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', 'prod_hse', '--user', PG_USER], 'TARGET_DB_MUST_MATCH_test_');
  await rejectRestore('forbidden-password-arg', ['--backup-file', meta.backupFile, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', 'test_rg3_reject_pwd', '--user', PG_USER, '--password=SECRET'], 'UNKNOWN_OR_FORBIDDEN_ARG:--password');
  await rejectRestore('tampered-backup-archive-corrupt-precheck', ['--backup-file', restoreCorruptDump, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', 'test_rg3_restore_bad_01', '--user', PG_USER, '--pg-bin-dir', PG_BIN], 'BACKUP_ARCHIVE_MAGIC_INVALID');
  record('restore:tampered-precheck-did-not-create-target-db', !(await dbExists('test_rg3_restore_bad_01')), { db: 'test_rg3_restore_bad_01' });

  // 恢复失败后保留测试库并记录残留状态：构造 keyTableRowCounts 错误让恢复后校验失败
  const failDir = path.join(tamperDir, 'postcheck-fail');
  fs.mkdirSync(failDir, { recursive: true });
  const failDump = path.join(failDir, path.basename(meta.backupFile));
  const failMetaPath = `${failDump}.meta.json`;
  fs.copyFileSync(meta.backupFile, failDump);
  const failMeta = JSON.parse(fs.readFileSync(meta.metaFile, 'utf8'));
  failMeta.backupFile = failDump;
  failMeta.metaFile = failMetaPath;
  failMeta.keyTableRowCounts = { ...failMeta.keyTableRowCounts, rg2_backup_fixture_rows: 999 };
  fs.writeFileSync(failMetaPath, JSON.stringify(failMeta, null, 2));
  const failDb = 'test_rg3_restore_fail_01';
  await admin(`DROP DATABASE IF EXISTS ${failDb} WITH (FORCE)`);
  const restoreFail = await restoreVerify(['--backup-file', failDump, '--host', PG_HOST, '--port', String(PG_PORT), '--target-db', failDb, '--user', PG_USER, '--pg-bin-dir', PG_BIN]);
  const fj = restoreFail.json || {};
  record('restore:post-restore-postcheck-failure-records-residual-db', restoreFail.exitCode === 1 && fj.status === 'FAIL' && fj.targetCreated === true && fj.errors.some((e) => e.includes('KEY_TABLE_ROW_COUNT_MISMATCH')) && fj.residualState && fj.residualState.targetDb === failDb && fj.residualState.targetCreatedByThisRun === true && fj.residualState.autoCleanupPerformed === false && fj.residualState.cleanupStatus === 'RETAINED_FOR_MANUAL_REVIEW' && await dbExists(failDb), { exitCode: restoreFail.exitCode, status: fj.status, errors: fj.errors, residual: fj.residualState });

  return { backup, meta, restoreDb, restoreFailDb: failDb };
}

async function testMigrations() {
  // 006
  const db006 = 'test_rg3_006_01';
  await recreateDb(db006);
  await execSqlFile(db006, 'jsonb-legacy-006-fixture.sql');
  await createLedger(db006, ['001', '005']);
  const b006 = await backupDb(db006, 'pre006');
  const run006 = runWrapper(db006, '006', '006', b006.metaFile);
  const j006 = run006.json || {};
  record('006:wrapper-success-with-defaults-and-confirmed-session-timeouts', run006.exitCode === 0 && j006.status === 'SUCCESS' && j006.lockTimeoutMs === 5000 && j006.statementTimeoutMs === 60000 && j006.sessionSettingsConfirmed && j006.sessionSettingsConfirmed.lockTimeoutMs === 5000 && j006.sessionSettingsConfirmed.statementTimeoutMs === 60000 && j006.backupVerification && j006.backupVerification.pgRestoreListReverified === true && j006.backupVerification.archiveMagic === 'PGDMP' && j006.identityChecks && j006.identityChecks.connectedServerHostMatched === true && j006.identityChecks.connectedServerPortMatched === true && j006.tls && j006.tls.mode === 'disable' && j006.rowCountMode === 'exact' && j006.rowCountsBefore && j006.rowCountsBefore.schema_migrations && j006.rowCountsBefore.schema_migrations.status === 'exact' && j006.applied.some((a) => a.version === '006'), { exitCode: run006.exitCode, status: j006.status, blockers: j006.blockers, error: j006.error, timeouts: j006.sessionSettingsConfirmed, backup: j006.backupVerification, identity: j006.identityChecks, rowMode: j006.rowCountMode, rowBefore: j006.rowCountsBefore && j006.rowCountsBefore.schema_migrations });
  const rowVerify006 = await withDb(db006, async (c) => {
    const col = (await c.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log' AND column_name='detail'")).rows[0];
    const cnt = (await c.query('SELECT count(*)::int AS n FROM public.sys_operation_log')).rows[0].n;
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    return { detailType: col && col.data_type, cnt, ledger };
  });
  record('006:data-preserved-and-jsonb-ledger-applied', rowVerify006.detailType === 'jsonb' && rowVerify006.cnt === 14 && rowVerify006.ledger.includes('006'), rowVerify006);
  const repeat006 = runWrapper(db006, '006', '006', b006.metaFile);
  record('006:repeat-wrapper-idempotent', repeat006.exitCode === 0 && repeat006.json && repeat006.json.status === 'SUCCESS' && repeat006.json.applied.length === 0 && repeat006.json.alreadyAppliedInRange.some((a) => a.version === '006'), { exitCode: repeat006.exitCode, applied: repeat006.json && repeat006.json.applied, already: repeat006.json && repeat006.json.alreadyAppliedInRange });

  // 009
  const db009 = 'test_rg3_009_01';
  await recreateDb(db009);
  await execSqlFile(db009, 'migration-009-before-fixture.sql');
  await createLedger(db009, ['001', '005', '006', '007', '008']);
  const b009 = await backupDb(db009, 'pre009');
  const run009 = runWrapper(db009, '009', '009', b009.metaFile);
  const verify009 = await withDb(db009, async (c) => {
    const col = (await c.query("SELECT data_type, character_maximum_length AS len FROM information_schema.columns WHERE table_schema='public' AND table_name='legacy_migration_batches' AND column_name='status'")).rows[0];
    const rows = (await c.query('SELECT batch_id, status FROM public.legacy_migration_batches ORDER BY batch_id')).rows;
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    return { type: col.data_type, len: Number(col.len), rows, ledger };
  });
  record('009:wrapper-success-width-and-history-preserved', run009.exitCode === 0 && run009.json && run009.json.status === 'SUCCESS' && run009.json.sessionSettingsConfirmed && verify009.type === 'character varying' && verify009.len === 24 && verify009.rows.length === 3 && verify009.ledger.includes('009'), { exitCode: run009.exitCode, status: run009.json && run009.json.status, error: run009.json && run009.json.error, verify009 });
  const repeat009 = runWrapper(db009, '009', '009', b009.metaFile);
  record('009:repeat-wrapper-idempotent', repeat009.exitCode === 0 && repeat009.json && repeat009.json.applied.length === 0 && repeat009.json.alreadyAppliedInRange.some((a) => a.version === '009'), { exitCode: repeat009.exitCode, applied: repeat009.json && repeat009.json.applied });

  // 013 normal
  const db013 = 'test_rg3_013_01';
  await recreateDb(db013);
  await execSqlFile(db013, 'migration-013-before-fixture.sql');
  await createLedger(db013, ['001', '005', '006', '007', '008', '009', '010', '011', '012']);
  const b013 = await backupDb(db013, 'pre013');
  const run013 = runWrapper(db013, '013', '013', b013.metaFile);
  const verify013 = await withDb(db013, async (c) => {
    const cols = (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='file_records'")).rows.map((r) => r.column_name);
    const fileCnt = (await c.query('SELECT count(*)::int AS n FROM public.file_records')).rows[0].n;
    const importCnt = (await c.query('SELECT count(*)::int AS n FROM public.import_logs')).rows[0].n;
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    return { hasFileType: cols.includes('file_type'), fileCnt, importCnt, ledger };
  });
  record('013:wrapper-success-columns-and-history-preserved', run013.exitCode === 0 && run013.json && run013.json.status === 'SUCCESS' && verify013.hasFileType && verify013.fileCnt === 1 && verify013.importCnt === 2 && verify013.ledger.includes('013'), { exitCode: run013.exitCode, status: run013.json && run013.json.status, error: run013.json && run013.json.error, verify013 });
  const repeat013 = runWrapper(db013, '013', '013', b013.metaFile);
  record('013:repeat-wrapper-idempotent', repeat013.exitCode === 0 && repeat013.json && repeat013.json.applied.length === 0 && repeat013.json.alreadyAppliedInRange.some((a) => a.version === '013'), { exitCode: repeat013.exitCode, applied: repeat013.json && repeat013.json.applied });

  // 锁冲突独立测试（006）
  const lockDb = 'test_rg3_006_lock_01';
  await recreateDb(lockDb);
  await execSqlFile(lockDb, 'jsonb-legacy-006-fixture.sql');
  await createLedger(lockDb, ['001', '005']);
  const bLock = await backupDb(lockDb, 'pre006lock');
  const blocker = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: lockDb });
  await blocker.connect();
  await blocker.query('SELECT pg_advisory_lock($1)', [CONFIRM_LOCK_KEY]);
  const lockRun = runWrapper(lockDb, '006', '006', bLock.metaFile, ['--lock-timeout-ms', '500', '--statement-timeout-ms', '60000']);
  await blocker.query('SELECT pg_advisory_unlock($1)', [CONFIRM_LOCK_KEY]);
  await blocker.end();
  const afterLock = await withDb(lockDb, async (c) => {
    const col = (await c.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log' AND column_name='detail'")).rows[0];
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    const cnt = (await c.query('SELECT count(*)::int AS n FROM public.sys_operation_log')).rows[0].n;
    return { detailType: col && col.data_type, ledger, cnt };
  });
  record('006:lock-conflict-timeout-aborts-rollbacks-no-ledger', lockRun.exitCode === 1 && lockRun.json && lockRun.json.status === 'FAILED' && lockRun.json.error && lockRun.json.error.code === '55P03' && lockRun.json.error.migrationVersion === '006' && afterLock.detailType === 'text' && !afterLock.ledger.includes('006') && afterLock.cnt === 14, { exitCode: lockRun.exitCode, error: lockRun.json && lockRun.json.error, afterLock });
  const retryLock = runWrapper(lockDb, '006', '006', bLock.metaFile, ['--lock-timeout-ms', '5000', '--statement-timeout-ms', '60000']);
  record('006:apply-after-lock-released-passes', retryLock.exitCode === 0 && retryLock.json && retryLock.json.status === 'SUCCESS' && retryLock.json.applied.some((a) => a.version === '006'), { exitCode: retryLock.exitCode, status: retryLock.json && retryLock.json.status, error: retryLock.json && retryLock.json.error });

  // statement timeout 独立测试（013，通过事件触发器使迁移 DO 块超过 100ms）
  const toDb = 'test_rg3_013_timeout_01';
  await recreateDb(toDb);
  await execSqlFile(toDb, 'migration-013-before-fixture.sql');
  await createLedger(toDb, ['001', '005', '006', '007', '008', '009', '010', '011', '012']);
  await withDb(toDb, async (c) => {
    await c.query(`CREATE OR REPLACE FUNCTION public.rg3_slow_ddl() RETURNS event_trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF current_query() ILIKE '%file_records%' THEN PERFORM pg_sleep(0.6); END IF;
      END $$`);
    await c.query('CREATE EVENT TRIGGER rg3_slow_ddl_trigger ON ddl_command_start EXECUTE FUNCTION public.rg3_slow_ddl()');
  });
  const bTimeout = await backupDb(toDb, 'pre013timeout');
  const timeoutRun = runWrapper(toDb, '013', '013', bTimeout.metaFile, ['--lock-timeout-ms', '5000', '--statement-timeout-ms', '100']);
  const afterTimeout = await withDb(toDb, async (c) => {
    const hasFileType = (await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='file_records' AND column_name='file_type'")).rows.length > 0;
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    const fileCnt = (await c.query('SELECT count(*)::int AS n FROM public.file_records')).rows[0].n;
    return { hasFileType, ledger, fileCnt };
  });
  record('013:statement-timeout-aborts-rollbacks-no-partial-ddl-or-ledger', timeoutRun.exitCode === 1 && timeoutRun.json && timeoutRun.json.status === 'FAILED' && timeoutRun.json.error && timeoutRun.json.error.code === '57014' && timeoutRun.json.error.migrationVersion === '013' && afterTimeout.hasFileType === false && !afterTimeout.ledger.includes('013') && afterTimeout.fileCnt === 1, { exitCode: timeoutRun.exitCode, error: timeoutRun.json && timeoutRun.json.error, afterTimeout });
  await withDb(toDb, (c) => c.query('DROP EVENT TRIGGER rg3_slow_ddl_trigger'));
  const retryTimeout = runWrapper(toDb, '013', '013', bTimeout.metaFile, ['--lock-timeout-ms', '5000', '--statement-timeout-ms', '60000']);
  record('013:apply-after-statement-timeout-fixed-passes', retryTimeout.exitCode === 0 && retryTimeout.json && retryTimeout.json.status === 'SUCCESS' && retryTimeout.json.applied.some((a) => a.version === '013'), { exitCode: retryTimeout.exitCode, status: retryTimeout.json && retryTimeout.json.status, error: retryTimeout.json && retryTimeout.json.error });

  // A4 估算模式直接测试
  const cEst = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: db006 });
  await cEst.connect();
  const estimated = await wrapperModule.queryOptionalCounts(cEst, { mode: 'estimated' });
  const exact = await wrapperModule.queryOptionalCounts(cEst, { mode: 'exact' });
  await cEst.end();
  const estStatuses = Object.values(estimated).map((x) => x.status);
  const schemaEst = estimated.schema_migrations || {};
  record('counts:estimated-mode-never-runs-exact-and-marks-status', estStatuses.every((s) => s === 'estimated' || s === 'not_collected') && !estStatuses.includes('exact') && schemaEst.status === 'not_collected' && schemaEst.reason === 'NO_STATISTICS' && exact.schema_migrations && exact.schema_migrations.status === 'exact' && exact.schema_migrations.value === 3, { estimated: schemaEst, exact: exact.schema_migrations, statuses: estStatuses });
  const closedClient = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: db006 });
  await closedClient.end().catch(() => {});
  const failedCounts = await wrapperModule.queryOptionalCounts(closedClient, { mode: 'estimated' });
  record('counts:failure-not-silently-null-marked-not_collected-with-error', Object.values(failedCounts).every((x) => x.status === 'not_collected' && x.reason === 'QUERY_ERROR' && Boolean(x.errorCode)), failedCounts);

  return { db006, db009, db013, lockDb, timeoutDb: toDb };
}

(async () => {
  const startedAt = new Date().toISOString();
  try {
    await testTlsPolicyModule();
    await testGateRejections();
    const backupRestore = await testBackupAndRestore();
    const migrations = await testMigrations();
    const summary = {
      tool: 'rg3-security-tests',
      startedAt,
      endedAt: new Date().toISOString(),
      candidateHead: process.env.CANDIDATE_HEAD || null,
      total: results.length,
      passed: results.filter((r) => r.pass).length,
      failed: results.filter((r) => !r.pass).length,
      results,
      databases: { backupSource: 'test_rg3_backup_source_01', restore: backupRestore.restoreDb, restoreFailResidual: backupRestore.restoreFailDb, ...migrations },
    };
    fs.writeFileSync(path.join(OUT_DIR, 'rg3-security-tests-result.json'), JSON.stringify(summary, null, 2));
    console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed}`);
    process.exit(summary.failed ? 1 : 0);
  } catch (e) {
    console.error('RUNNER_ERROR', e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT_DIR, 'rg3-security-tests-result.json'), JSON.stringify({ tool: 'rg3-security-tests', startedAt, error: String(e && e.stack ? e.stack : e), results }, null, 2));
    process.exit(1);
  }
})();
