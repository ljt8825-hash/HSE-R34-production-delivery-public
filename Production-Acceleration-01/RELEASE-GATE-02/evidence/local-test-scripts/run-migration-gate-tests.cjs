#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-02 本机验证：生产迁移包装器安全门禁 + 006/009/013/014 专项 + JSONB 边界。
 * 仅连接 127.0.0.1:55437 的 test_rg2_* 合成测试库；不连接任何生产库。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { Client } = require('F:/hse-production-acceleration-01/worktrees/candidate/server/node_modules/pg');

const SERVER_DIR = 'F:/hse-production-acceleration-01/worktrees/candidate/server';
const WRAPPER = path.join(SERVER_DIR, 'db/migrations/run-production-migrations.cjs');
const MIG_DIR = path.join(SERVER_DIR, 'db/migrations');
const FIX_DIR = 'F:/hse-local-test/scripts/release-gate-02/fixtures';
const OUT_DIR = 'F:/hse-local-test/logs/release-gate-02';
const BACKUP_DIR = 'F:/hse-local-test/backups/release-gate-02-migration-fixtures';
const PG_BIN = 'D:/PostgreSQL/17/bin';
const PG_HOST = '127.0.0.1';
const PG_PORT = 55437;
const PG_USER = 'postgres';
const CONFIRM_LOCK_KEY = 781003001;

const results = [];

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
  if (!/^test_rg2_[a-z0-9_]+$/.test(dbName)) throw new Error(`refuse db name ${dbName}`);
  await admin(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${dbName}`);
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
  const env = { ...process.env, PGPASSWORD: 'local-trust-placeholder', ...envOverrides };
  const r = spawnSync(process.execPath, [script, ...args], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 180000 });
  return { exitCode: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message) : null };
}
async function backupDb(dbName, label) {
  const dir = path.join(BACKUP_DIR, `${dbName}-${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const r = runNode('scripts/native-pg-backup.cjs', ['--host', PG_HOST, '--port', String(PG_PORT), '--database', dbName, '--user', PG_USER, '--output-dir', dir, '--pg-bin-dir', PG_BIN, '--label', label]);
  let parsed = null;
  try { parsed = JSON.parse(r.stdout); } catch (_) {}
  if (r.exitCode !== 0 || !parsed || parsed.status !== 'PASS') throw new Error(`backup failed db=${dbName}: exit=${r.exitCode} ${r.stdout.slice(0, 500)} ${r.stderr.slice(0, 300)}`);
  return parsed;
}
function token(db, host, from, to) { return `MIGRATE ${db} ON ${host} VERSIONS ${from}-${to}`; }
function runWrapper(dbName, from, to, backupMetaFile, extraArgs = [], envOverrides = {}) {
  const args = [
    '--expected-db', dbName, '--expected-host', PG_HOST, '--from', from, '--to', to,
    '--backup-verification-file', backupMetaFile,
    '--confirm', token(dbName, PG_HOST, from, to),
    '--audit-file', path.join(OUT_DIR, `wrapper-audit-${dbName}.jsonl`),
    ...extraArgs,
  ];
  if (!extraArgs.includes('--synthetic-test-only') && !envOverrides.__noSynthetic) args.unshift('--synthetic-test-only');
  const env = {
    ...process.env,
    ALLOW_PRODUCTION_MIGRATION: '1', DB_HOST: PG_HOST, DB_PORT: String(PG_PORT), DB_USER: PG_USER, DB_NAME: dbName,
    PGPASSWORD: '',
    ...envOverrides,
  };
  if (envOverrides.__noSynthetic) delete env.__noSynthetic;
  const r = spawnSync(process.execPath, [WRAPPER, ...args], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 120000 });
  let json = null; try { json = JSON.parse(r.stdout); } catch (_) {}
  return { exitCode: r.status, json, stdout: r.stdout, stderr: r.stderr };
}
function record(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 500)}`);
}

async function gateRejectionTests() {
  const baseValid = {
    db: 'test_rg2_gate_dummy', from: '006', to: '006',
    backup: path.join(OUT_DIR, 'does-not-exist-meta.json'),
    confirm: token('test_rg2_gate_dummy', PG_HOST, '006', '006'),
  };
  const runGate = (label, { args, env = {}, expectedBlocker }) => {
    const envFull = {
      ...process.env,
      ALLOW_PRODUCTION_MIGRATION: '1', DB_HOST: PG_HOST, DB_PORT: String(PG_PORT), DB_USER: PG_USER, DB_NAME: baseValid.db,
      ...env,
    };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete envFull[k];
    const r = spawnSync(process.execPath, [WRAPPER, ...args], { cwd: SERVER_DIR, env: envFull, encoding: 'utf8', timeout: 30000 });
    let json = null; try { json = JSON.parse(r.stdout); } catch (_) {}
    const blockers = (json && json.blockers) || [];
    const pass = r.status === 2 && blockers.some((b) => String(b).includes(expectedBlocker));
    record(`gate:${label}`, pass, { exitCode: r.status, expectedBlocker, blockers, stderr: r.stderr.slice(0, 200) });
  };
  // 1) 完全无参数（默认拒绝）
  runGate('no-args-default-deny', { args: [], env: { ALLOW_PRODUCTION_MIGRATION: undefined }, expectedBlocker: 'ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED' });
  // 2) 缺生产开关
  runGate('missing-switch', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    env: { ALLOW_PRODUCTION_MIGRATION: undefined }, expectedBlocker: 'ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED',
  });
  // 3) 缺 expected-db
  runGate('missing-expected-db', {
    args: ['--synthetic-test-only', '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    expectedBlocker: 'EXPECTED_DB_MISSING',
  });
  // 4) 缺 expected-host
  runGate('missing-expected-host', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    expectedBlocker: 'EXPECTED_HOST_MISSING',
  });
  // 5) 缺版本范围
  runGate('missing-range', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    expectedBlocker: 'VERSION_RANGE_MISSING',
  });
  // 6) 缺备份校验文件
  runGate('missing-backup-file-arg', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--confirm', baseValid.confirm],
    expectedBlocker: 'BACKUP_VERIFICATION_FILE_MISSING',
  });
  // 7) 缺人工确认
  runGate('missing-confirm', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup],
    expectedBlocker: 'MANUAL_CONFIRM_MISSING',
  });
  // 8) 禁止 --force 绕过
  runGate('forbid-force-arg', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm, '--force'],
    expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--force',
  });
  // 9) 禁止 --skip-sha
  runGate('forbid-skip-sha-arg', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm, '--skip-sha'],
    expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--skip-sha',
  });
  // 10) 禁止 --password（任何密码参数）
  runGate('forbid-password-arg', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm, '--password=should-not-be-accepted'],
    expectedBlocker: 'UNKNOWN_OR_FORBIDDEN_ARG:--password=should-not-be-accepted',
  });
  // 11) 确认参数不匹配
  runGate('confirm-mismatch', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', 'MIGRATE wrong ON wrong VERSIONS 006-006'],
    expectedBlocker: 'MANUAL_CONFIRM_MISMATCH',
  });
  // 12) 环境连接库名与预期不一致
  runGate('env-db-mismatch', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    env: { DB_NAME: 'test_rg2_other_db' }, expectedBlocker: 'ENV_DB_NAME_NE_EXPECTED_DB',
  });
  // 13) 环境主机与预期不一致
  runGate('env-host-mismatch', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    env: { DB_HOST: '10.0.0.99' }, expectedBlocker: 'ENV_DB_HOST_NE_EXPECTED_HOST',
  });
  // 14) synthetic 模式拒绝非 test_* 库
  runGate('synthetic-refuses-non-test-db', {
    args: ['--synthetic-test-only', '--expected-db', 'prod_hse', '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', token('prod_hse', PG_HOST, '006', '006')],
    env: { DB_NAME: 'prod_hse' }, expectedBlocker: 'SYNTHETIC_TEST_DB_MUST_MATCH_test_*',
  });
  // 15) synthetic 模式拒绝 5432
  runGate('synthetic-refuses-port-5432', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    env: { DB_PORT: '5432' }, expectedBlocker: 'SYNTHETIC_TEST_PORT_MUST_NOT_BE_5432',
  });
  // 16) 非 synthetic 模式拒绝 test_* + loopback（不能把本机测试库伪称生产）
  runGate('non-synthetic-refuses-test-db-and-loopback', {
    args: ['--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    expectedBlocker: 'NON_SYNTHETIC_MODE_REFUSES_TEST_DB',
  });
  // 17) 版本范围未知
  runGate('unknown-version-range', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '999', '--backup-verification-file', baseValid.backup, '--confirm', token(baseValid.db, PG_HOST, '006', '999')],
    expectedBlocker: 'VERSION_RANGE_UNKNOWN_VERSION',
  });
  // 18) 版本倒置
  runGate('inverted-version-range', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '013', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', token(baseValid.db, PG_HOST, '013', '006')],
    expectedBlocker: 'VERSION_RANGE_INVERTED',
  });
  // 19) 备份校验文件不存在
  runGate('backup-verification-file-not-found', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', baseValid.backup, '--confirm', baseValid.confirm],
    expectedBlocker: 'BACKUP_VERIFICATION_FILE_NOT_FOUND',
  });
  // 20) 备份元数据 status 非 PASS
  const badMeta = path.join(OUT_DIR, 'rg2-bad-backup-meta.json');
  fs.writeFileSync(badMeta, JSON.stringify({ status: 'FAIL', database: baseValid.db, host: PG_HOST, pgRestoreListVerified: false, dumpSha256: '0'.repeat(64), backupFile: 'missing', completedAt: new Date().toISOString() }));
  runGate('backup-status-not-pass', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', badMeta, '--confirm', baseValid.confirm],
    expectedBlocker: 'BACKUP_STATUS_NOT_PASS',
  });
  // 21) 备份过旧
  const oldMeta = path.join(OUT_DIR, 'rg2-old-backup-meta.json');
  fs.writeFileSync(oldMeta, JSON.stringify({ status: 'PASS', database: baseValid.db, host: PG_HOST, pgRestoreListVerified: true, dumpSha256: '0'.repeat(64), backupFile: 'missing', size: 1, completedAt: '2020-01-01T00:00:00.000Z' }));
  runGate('backup-too-old', {
    args: ['--synthetic-test-only', '--expected-db', baseValid.db, '--expected-host', PG_HOST, '--from', '006', '--to', '006', '--backup-verification-file', oldMeta, '--confirm', baseValid.confirm],
    expectedBlocker: 'BACKUP_TOO_OLD_HOURS',
  });
}

async function test006Jsonb() {
  const db = 'test_rg2_jsonb_01';
  await recreateDb(db);
  await execSqlFile(db, 'jsonb-legacy-006-fixture.sql');
  await createLedger(db, ['001', '005']);
  const backup = await backupDb(db, 'pre006');
  // 备份篡改检测（synthetic 门禁，未连接目标库前拒绝）
  const copyDir = path.join(OUT_DIR, 'tamper-test');
  fs.mkdirSync(copyDir, { recursive: true });
  const tamperedBackupFile = path.join(copyDir, 'tampered.dump');
  fs.copyFileSync(backup.backupFile, tamperedBackupFile);
  const tamperedMeta = JSON.parse(fs.readFileSync(backup.metaFile, 'utf8'));
  tamperedMeta.backupFile = tamperedBackupFile;
  fs.appendFileSync(tamperedBackupFile, Buffer.from('tampered'));
  const tamperedMetaFile = path.join(copyDir, 'tampered.meta.json');
  fs.writeFileSync(tamperedMetaFile, JSON.stringify(tamperedMeta));
  const tamperRun = runWrapper(db, '006', '006', tamperedMetaFile);
  record('006:backup-tamper-refused', tamperRun.exitCode === 2 && tamperRun.json && tamperRun.json.blockers.includes('BACKUP_DUMP_SHA256_MISMATCH'), { exitCode: tamperRun.exitCode, blockers: tamperRun.json && tamperRun.json.blockers });

  // 锁冲突 -> 事务回滚、不写账本、DDL 未生效
  const blocker = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: db });
  await blocker.connect();
  await blocker.query('SELECT pg_advisory_lock($1)', [CONFIRM_LOCK_KEY]);
  const lockRun = runWrapper(db, '006', '006', backup.metaFile, ['--lock-timeout-ms', '500']);
  await blocker.query('SELECT pg_advisory_unlock($1)', [CONFIRM_LOCK_KEY]);
  await blocker.end();
  const afterLockState = await withDb(db, async (c) => {
    const col = (await c.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log' AND column_name='detail'")).rows[0];
    const ledger = (await c.query("SELECT version FROM public.schema_migrations ORDER BY version")).rows.map((r) => r.version);
    const cnt = (await c.query('SELECT count(*)::int AS n FROM public.sys_operation_log')).rows[0].n;
    return { detailType: col && col.data_type, ledger, cnt };
  });
  record('006:lock-conflict-aborted-without-partial-ddl-or-ledger', lockRun.exitCode === 1 && lockRun.json && lockRun.json.status === 'FAILED' && lockRun.json.error && lockRun.json.error.code === '55P03' && lockRun.json.error.migrationVersion === '006' && afterLockState.detailType === 'text' && !afterLockState.ledger.includes('006') && afterLockState.cnt === 14, { exitCode: lockRun.exitCode, error: lockRun.json && lockRun.json.error, afterLockState });
  // 异常中断后重试应成功
  const okRun = runWrapper(db, '006', '006', backup.metaFile, ['--lock-timeout-ms', '5000']);
  record('006:apply-after-lock-released-pass', okRun.exitCode === 0 && okRun.json && okRun.json.status === 'SUCCESS' && okRun.json.applied.some((a) => a.version === '006'), { exitCode: okRun.exitCode, status: okRun.json && okRun.json.status, applied: okRun.json && okRun.json.applied });

  const verify = await withDb(db, async (c) => {
    const rows = (await c.query('SELECT id, detail, username, ip_address, created_at FROM public.sys_operation_log ORDER BY id')).rows;
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    const failures = [];
    const stable = (v) => {
      if (Array.isArray(v)) return v.map(stable);
      if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = stable(v[k]); return o; }
      return v;
    };
    const assertEq = (label, actual, expected) => {
      const a = JSON.stringify(stable(actual)); const e = JSON.stringify(stable(expected));
      if (a !== e) failures.push(`${label}: actual=${a} expected=${e}`);
    };
    assertEq('rowCount', rows.length, 14);
    assertEq('ids', rows.map((r) => Number(r.id)), Array.from({ length: 14 }, (_, i) => 98001 + i));
    assertEq('98001 ordinary text legacy_text', byId.get(98001).detail, { legacy_text: '普通历史文本：新增隐患并完成整改' });
    assertEq('98002 legal object', byId.get(98002).detail, { oldField: '保留JSON', nested: { ok: true }, n: 12 });
    assertEq('98003 legal array', byId.get(98003).detail, [{ id: 1, msg: '合法数组' }, { id: 2, msg: '保留' }]);
    assertEq('98004 invalid { legacy_text', byId.get(98004).detail, { legacy_text: '{不是合法JSON: 用户填写内容 含中文与冒号' });
    assertEq('98005 invalid [ legacy_text', byId.get(98005).detail, { legacy_text: '[2026-12-31 普通记录未闭合 开头为左方括号' });
    assertEq('98006 empty string -> null', byId.get(98006).detail, null);
    assertEq('98007 null -> null', byId.get(98007).detail, null);
    assertEq('98008 whitespace -> null', byId.get(98008).detail, null);
    assertEq('98009 "{" -> legacy_text', byId.get(98009).detail, { legacy_text: '{' });
    assertEq('98010 "[" -> legacy_text', byId.get(98010).detail, { legacy_text: '[' });
    assertEq('98011 whitespace legal object', byId.get(98011).detail, { trimmed: true });
    assertEq('98012 invalid quote -> legacy_text', byId.get(98012).detail, { legacy_text: '{bad json "quote":"unclosed}' });
    assertEq('98013 legal string scalar', byId.get(98013).detail, '合法JSON字符串');
    assertEq('98014 legal number scalar', byId.get(98014).detail, 123);
    assertEq('operator->username backfilled', [...new Set(rows.map((r) => r.username))], ['legacy_op']);
    assertEq('ip->ip_address backfilled', byId.get(98001).ip_address, '10.0.0.1');
    // created_at old TIMESTAMP 按 Asia/Shanghai -> timestamptz：08:00+08 = 00:00Z
    const utc = new Date(byId.get(98001).created_at).toISOString();
    assertEq('created_at timezone conversion', utc, '2025-01-01T00:00:00.000Z');
    const col = (await c.query("SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='sys_operation_log' AND column_name='detail'")).rows[0];
    assertEq('detail type jsonb', col.data_type, 'jsonb');
    return { failures, rowCount: rows.length, snapshot: rows.map((r) => ({ id: Number(r.id), detail: r.detail, username: r.username, ip_address: r.ip_address, created_at: new Date(r.created_at).toISOString() })) };
  });
  record('006:jsonb-boundary-and-legacy-preservation', verify.failures.length === 0, verify.failures);

  // 重复执行包装器：幂等（applied 为空、alreadyApplied 包含 006）
  const repeatRun = runWrapper(db, '006', '006', backup.metaFile, ['--lock-timeout-ms', '5000']);
  const afterRepeat = await withDb(db, (c) => c.query('SELECT id, detail, username, ip_address, created_at FROM public.sys_operation_log ORDER BY id')).then((r) => r.rows.map((x) => ({ id: Number(x.id), detail: x.detail, username: x.username, ip_address: x.ip_address, created_at: new Date(x.created_at).toISOString() })));
  record('006:repeat-wrapper-idempotent', repeatRun.exitCode === 0 && repeatRun.json && repeatRun.json.applied.length === 0 && repeatRun.json.alreadyAppliedInRange.some((a) => a.version === '006') && JSON.stringify(afterRepeat) === JSON.stringify(verify.snapshot), { exitCode: repeatRun.exitCode, applied: repeatRun.json && repeatRun.json.applied, alreadyApplied: repeatRun.json && repeatRun.json.alreadyAppliedInRange });

  // 直接重复执行 006 SQL 两次，验证 SQL 本身幂等（不只是账本跳过）
  const sqlText = fs.readFileSync(path.join(MIG_DIR, '006_r04_dual_deploy_audit_table.sql'), 'utf8');
  const sqlRepeatOk = await withDb(db, async (c) => {
    for (let i = 0; i < 2; i += 1) {
      await c.query('BEGIN');
      await c.query(sqlText);
      await c.query('COMMIT');
    }
    const rows = (await c.query('SELECT id, detail, username, ip_address, created_at FROM public.sys_operation_log ORDER BY id')).rows;
    const snap = rows.map((x) => ({ id: Number(x.id), detail: x.detail, username: x.username, ip_address: x.ip_address, created_at: new Date(x.created_at).toISOString() }));
    return JSON.stringify(snap) === JSON.stringify(verify.snapshot);
  }).catch((e) => ({ error: String(e.message) }));
  record('006:direct-sql-repeat-idempotent', sqlRepeatOk === true, { result: sqlRepeatOk });

  return { db, backups: backup, okRun, verify: { failures: verify.failures, rowCount: verify.rowCount }, repeatRun };
}

async function test009() {
  const db = 'test_rg2_009_01';
  await recreateDb(db);
  await execSqlFile(db, 'migration-009-before-fixture.sql');
  await createLedger(db, ['001', '005', '006', '007', '008']);
  const backup = await backupDb(db, 'pre009');
  const blocker = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: db });
  await blocker.connect();
  await blocker.query('SELECT pg_advisory_lock($1)', [CONFIRM_LOCK_KEY]);
  const lockRun = runWrapper(db, '009', '009', backup.metaFile, ['--lock-timeout-ms', '500']);
  await blocker.query('SELECT pg_advisory_unlock($1)', [CONFIRM_LOCK_KEY]);
  await blocker.end();
  const afterLock = await withDb(db, async (c) => {
    const col = (await c.query("SELECT character_maximum_length AS len FROM information_schema.columns WHERE table_schema='public' AND table_name='legacy_migration_batches' AND column_name='status'")).rows[0];
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    const cnt = (await c.query('SELECT count(*)::int AS n FROM public.legacy_migration_batches')).rows[0].n;
    return { statusLen: Number(col.len), ledger, cnt };
  });
  record('009:lock-conflict-aborted-without-partial-ddl-or-ledger', lockRun.exitCode === 1 && lockRun.json && lockRun.json.error && lockRun.json.error.code === '55P03' && lockRun.json.error.migrationVersion === '009' && afterLock.statusLen === 16 && !afterLock.ledger.includes('009') && afterLock.cnt === 3, { exitCode: lockRun.exitCode, error: lockRun.json && lockRun.json.error, afterLock });
  const okRun = runWrapper(db, '009', '009', backup.metaFile, ['--lock-timeout-ms', '5000']);
  record('009:apply-pass', okRun.exitCode === 0 && okRun.json && okRun.json.status === 'SUCCESS' && okRun.json.applied.some((a) => a.version === '009'), { exitCode: okRun.exitCode, status: okRun.json && okRun.json.status, applied: okRun.json && okRun.json.applied });
  const verify = await withDb(db, async (c) => {
    const failures = [];
    const col = (await c.query("SELECT data_type, character_maximum_length AS len, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='legacy_migration_batches' AND column_name='status'")).rows[0];
    if (col.data_type !== 'character varying' || Number(col.len) !== 24) failures.push(`status type expected varchar(24), got ${JSON.stringify(col)}`);
    const rows = (await c.query('SELECT batch_id, status FROM public.legacy_migration_batches ORDER BY batch_id')).rows;
    const snap = rows.map((r) => ({ batch_id: r.batch_id, status: r.status }));
    const expected = [{ batch_id: 'RG2-009-BATCH-A', status: 'completed' }, { batch_id: 'RG2-009-BATCH-B', status: 'failed' }, { batch_id: 'RG2-009-BATCH-C', status: 'running' }];
    if (JSON.stringify(snap) !== JSON.stringify(expected)) failures.push(`rows changed: ${JSON.stringify(snap)}`);
    await c.query('BEGIN');
    await c.query("INSERT INTO public.legacy_migration_batches (batch_id, source_file, source_sha256, status) VALUES ('RG2-009-NEW', 'synthetic_new.xlsx', repeat('d', 64), 'completed_with_errors')");
    await c.query('ROLLBACK');
    return { failures, snapshot: snap, col };
  });
  record('009:width-24-data-preserved-and-insert-compatible', verify.failures.length === 0, verify.failures);
  const repeatRun = runWrapper(db, '009', '009', backup.metaFile, ['--lock-timeout-ms', '5000']);
  const afterRepeat = await withDb(db, (c) => c.query('SELECT batch_id, status FROM public.legacy_migration_batches ORDER BY batch_id')).then((r) => r.rows.map((x) => ({ batch_id: x.batch_id, status: x.status })));
  record('009:repeat-idempotent', repeatRun.exitCode === 0 && repeatRun.json && repeatRun.json.applied.length === 0 && repeatRun.json.alreadyAppliedInRange.some((a) => a.version === '009') && JSON.stringify(afterRepeat) === JSON.stringify(verify.snapshot), { exitCode: repeatRun.exitCode, applied: repeatRun.json && repeatRun.json.applied });
  return { db, backup, okRun, verify, repeatRun };
}

async function test013() {
  const db = 'test_rg2_013_01';
  await recreateDb(db);
  await execSqlFile(db, 'migration-013-before-fixture.sql');
  await createLedger(db, ['001', '005', '006', '007', '008', '009', '010', '011', '012']);
  const backup = await backupDb(db, 'pre013');
  const blocker = new Client({ host: PG_HOST, port: PG_PORT, user: PG_USER, database: db });
  await blocker.connect();
  await blocker.query('SELECT pg_advisory_lock($1)', [CONFIRM_LOCK_KEY]);
  const lockRun = runWrapper(db, '013', '013', backup.metaFile, ['--lock-timeout-ms', '500']);
  await blocker.query('SELECT pg_advisory_unlock($1)', [CONFIRM_LOCK_KEY]);
  await blocker.end();
  const afterLock = await withDb(db, async (c) => {
    const hasFileType = (await c.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='file_records' AND column_name='file_type'")).rows.length > 0;
    const ledger = (await c.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map((r) => r.version);
    const fileCnt = (await c.query('SELECT count(*)::int AS n FROM public.file_records')).rows[0].n;
    const importCnt = (await c.query('SELECT count(*)::int AS n FROM public.import_logs')).rows[0].n;
    return { hasFileType, ledger, fileCnt, importCnt };
  });
  record('013:lock-conflict-aborted-without-partial-ddl-or-ledger', lockRun.exitCode === 1 && lockRun.json && lockRun.json.error && lockRun.json.error.code === '55P03' && lockRun.json.error.migrationVersion === '013' && afterLock.hasFileType === false && !afterLock.ledger.includes('013') && afterLock.fileCnt === 1 && afterLock.importCnt === 2, { exitCode: lockRun.exitCode, error: lockRun.json && lockRun.json.error, afterLock });
  const okRun = runWrapper(db, '013', '013', backup.metaFile, ['--lock-timeout-ms', '5000']);
  record('013:apply-pass', okRun.exitCode === 0 && okRun.json && okRun.json.status === 'SUCCESS' && okRun.json.applied.some((a) => a.version === '013'), { exitCode: okRun.exitCode, status: okRun.json && okRun.json.status, applied: okRun.json && okRun.json.applied });
  const verify = await withDb(db, async (c) => {
    const failures = [];
    const fileCols = (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='file_records'")).rows.map((r) => r.column_name);
    for (const col of ['file_type', 'module_type', 'data_period', 'file_hash', 'status', 'import_job_id', 'metadata']) if (!fileCols.includes(col)) failures.push(`file_records missing col ${col}`);
    const fr = (await c.query('SELECT id, filename, original_name, size, status FROM public.file_records ORDER BY id')).rows;
    if (fr.length !== 1 || Number(fr[0].id) !== 92001 || fr[0].filename !== 'legacy-import.xlsx' || fr[0].original_name !== '历史导入台账.xlsx' || Number(fr[0].size) !== 12345) failures.push(`file_records history changed: ${JSON.stringify(fr)}`);
    const importColsInfo = (await c.query("SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='import_logs'")).rows;
    const nullable = Object.fromEntries(importColsInfo.map((r) => [r.column_name, r.is_nullable]));
    for (const col of ['job_id', 'module_type', 'data_period', 'target_table']) if (nullable[col] !== 'NO') failures.push(`import_logs.${col} expected NOT NULL got ${nullable[col]}`);
    const il = (await c.query("SELECT id, file_record_id, module_type, total_rows, status, operator, job_id::text AS job_id, data_period::text AS data_period, target_table, error_details FROM public.import_logs ORDER BY id")).rows;
    if (il.length !== 2) failures.push(`import_logs count changed: ${il.length}`);
    const r1 = il.find((r) => Number(r.id) === 93001); const r2 = il.find((r) => Number(r.id) === 93002);
    if (!r1 || r1.module_type !== 'hazards' || Number(r1.total_rows) !== 12 || r1.status !== 'completed' || r1.operator !== 'legacy_admin' || !r1.job_id || r1.target_table !== 'unknown' || !r1.data_period) failures.push(`import_logs 93001 history/backfill mismatch: ${JSON.stringify(r1)}`);
    if (!r2 || r2.module_type !== 'legacy' || r2.status !== 'pending' || r2.operator !== '' || !r2.job_id || r2.target_table !== 'unknown' || JSON.stringify(r2.error_details) !== '[]') failures.push(`import_logs 93002 backfill mismatch: ${JSON.stringify(r2)}`);
    const idx = (await c.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename IN ('file_records','import_logs')")).rows.map((r) => r.indexname);
    for (const ix of ['idx_file_records_module_type', 'idx_file_records_data_period', 'idx_file_records_file_hash', 'idx_file_records_status', 'idx_file_records_import_job_id', 'idx_import_logs_job_id', 'idx_import_logs_module_type', 'idx_import_logs_data_period', 'idx_import_logs_status', 'idx_import_logs_file_record_id']) if (!idx.includes(ix)) failures.push(`missing index ${ix}`);
    return { failures, fileRows: fr, importRows: il, indexes: idx };
  });
  record('013:legacy-columns-backfill-not-null-indexes-history-preserved', verify.failures.length === 0, verify.failures);
  const repeatRun = runWrapper(db, '013', '013', backup.metaFile, ['--lock-timeout-ms', '5000']);
  const afterRepeat = await withDb(db, (c) => c.query("SELECT id, file_record_id, module_type, total_rows, status, operator, job_id::text AS job_id, data_period::text AS data_period, target_table, error_details FROM public.import_logs ORDER BY id")).then((r) => r.rows);
  record('013:repeat-idempotent', repeatRun.exitCode === 0 && repeatRun.json && repeatRun.json.applied.length === 0 && repeatRun.json.alreadyAppliedInRange.some((a) => a.version === '013') && JSON.stringify(afterRepeat) === JSON.stringify(verify.importRows), { exitCode: repeatRun.exitCode, applied: repeatRun.json && repeatRun.json.applied });
  return { db, backup, okRun, verify, repeatRun };
}

async function test014() {
  const db = 'test_rg2_014_01';
  await recreateDb(db);
  await withDb(db, async (c) => {
    await c.query('CREATE TABLE public.hse_assessment_rule (id SERIAL PRIMARY KEY, rule_name TEXT, is_deleted BOOLEAN NOT NULL DEFAULT FALSE)');
    await c.query("INSERT INTO public.hse_assessment_rule (id, rule_name) VALUES (97001, '历史规则');");
  });
  await createLedger(db, ['001', '005', '006', '007', '008', '009', '010', '011', '012', '013']);
  const backup = await backupDb(db, 'pre014');
  const okRun = runWrapper(db, '014', '014', backup.metaFile, ['--lock-timeout-ms', '5000']);
  const verify = await withDb(db, async (c) => {
    const failures = [];
    const cols = (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='hse_assessment_rule'")).rows.map((r) => r.column_name);
    for (const col of ['adapter_key', 'integration_status', 'integration_note', 'last_run_at', 'last_run_cycle_id', 'last_scanned_count', 'last_deducted_count', 'last_run_summary']) if (!cols.includes(col)) failures.push(`missing col ${col}`);
    const rows = (await c.query('SELECT id, rule_name, integration_status FROM public.hse_assessment_rule ORDER BY id')).rows;
    if (rows.length !== 1 || Number(rows[0].id) !== 97001 || rows[0].rule_name !== '历史规则' || rows[0].integration_status !== 'manual') failures.push(`row/default mismatch: ${JSON.stringify(rows)}`);
    const idx = (await c.query("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='hse_assessment_rule'")).rows.map((r) => r.indexname);
    if (!idx.includes('idx_rule_integration')) failures.push('missing idx_rule_integration');
    return { failures };
  });
  record('014:apply-pass-without-inner-begin-commit', okRun.exitCode === 0 && okRun.json && okRun.json.status === 'SUCCESS' && okRun.json.applied.some((a) => a.version === '014'), { exitCode: okRun.exitCode, status: okRun.json && okRun.json.status, applied: okRun.json && okRun.json.applied, error: okRun.json && okRun.json.error });
  record('014:columns-index-default-history-preserved', verify.failures.length === 0, verify.failures);
  const repeatRun = runWrapper(db, '014', '014', backup.metaFile, ['--lock-timeout-ms', '5000']);
  record('014:repeat-idempotent', repeatRun.exitCode === 0 && repeatRun.json && repeatRun.json.applied.length === 0 && repeatRun.json.alreadyAppliedInRange.some((a) => a.version === '014'), { exitCode: repeatRun.exitCode, applied: repeatRun.json && repeatRun.json.applied });
  return { db, backup, okRun, verify, repeatRun };
}

(async () => {
  const startedAt = new Date().toISOString();
  try {
    await gateRejectionTests();
    const r006 = await test006Jsonb();
    const r009 = await test009();
    const r013 = await test013();
    const r014 = await test014();
    const summary = {
      tool: 'rg2-foundation-tests',
      startedAt, endedAt: new Date().toISOString(),
      candidateHead: process.env.CANDIDATE_HEAD || null,
      migrationShas: MIG_SHAS,
      total: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length,
      results, databases: { r006: r006.db, r009: r009.db, r013: r013.db, r014: r014.db },
    };
    fs.writeFileSync(path.join(OUT_DIR, 'rg2-foundation-tests-result.json'), JSON.stringify(summary, null, 2));
    console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed}`);
    process.exit(summary.failed ? 1 : 0);
  } catch (e) {
    console.error('RUNNER_ERROR', e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT_DIR, 'rg2-foundation-tests-result.json'), JSON.stringify({ tool: 'rg2-foundation-tests', startedAt, error: String(e && e.stack ? e.stack : e), results }, null, 2));
    process.exit(1);
  }
})();
