#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-A R04 受控基线迁移专项实测（真实 PostgreSQL，非 mock）。
 *
 * 安全边界：
 * - 只允许在本机 127.0.0.1:5432 上操作 4 个精确自建库：
 *   test_r07_wpa_fresh / test_r07_wpa_compat / test_r07_wpa_partial / test_r07_wpa_guard。
 * - 维护连接 postgres 仅用于 CREATE/DROP 上述自建库与读取 pg_database 清单、TEMPLATE 克隆。
 * - 对预存模板库 test_hse_r05_int 仅做 CREATE DATABASE ... TEMPLATE 与只读 SELECT；绝不写入/修改预存库。
 * - 绝不连接 5876，绝不读取 server/.env，绝不触碰 safety_dashboard。
 * - 所有报告 JSON 写入 D:\hse-r07-deliverables\evidence（或 R07_WPA_EVIDENCE_DIR 指定的非 G 盘目录）。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const PG = require(path.join(ROOT, 'server/node_modules/pg'));
const safety = require(path.join(ROOT, 'scripts/deploy/lib/db-safety.cjs'));
const migrateMod = require(path.join(ROOT, 'scripts/deploy/db-migrate.cjs'));
const rollbackMod = require(path.join(ROOT, 'scripts/deploy/db-rollback.cjs'));

const PG_HOST = process.env.R07_WPA_PG_HOST || '127.0.0.1';
const PG_PORT = String(process.env.R07_WPA_PG_PORT || '5432');
const PG_USER = process.env.R07_WPA_PG_USER || 'postgres';
const PG_PASSWORD = process.env.R07_WPA_PG_PASSWORD || 'test-only';
if (PG_PORT === '5876') throw new Error('安全门禁：严禁连接 5876 生产端口');

const DB_FRESH = 'test_r07_wpa_fresh';
const DB_COMPAT = 'test_r07_wpa_compat';
const DB_PARTIAL = 'test_r07_wpa_partial';
const DB_GUARD = 'test_r07_wpa_guard';
const ALLOWED_DBS = new Set([DB_FRESH, DB_COMPAT, DB_PARTIAL, DB_GUARD]);
const TEMPLATE_DB = 'test_hse_r05_int';

const EVIDENCE_DIR = process.env.R07_WPA_EVIDENCE_DIR || 'D:\\hse-r07-deliverables\\evidence';
if (/^g:/i.test(path.resolve(EVIDENCE_DIR))) throw new Error('安全门禁：证据目录不得写入 G 盘');
const ARTIFACT_DIR = path.join(EVIDENCE_DIR, 'wpa-test-artifacts');
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
const RESULT_JSON_PATH = path.join(EVIDENCE_DIR, 'wpa-r04-baseline-test-result.json');

const CONTRACT_PATH = path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.contract.json');
const BASELINE_SQL = path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.sql');
const contract = JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));

const EXPECTED_FRESH_TABLES = [
  'employee', 'users',
  'schema_migrations',
  'employee_induction_records', 'training_activity_records', 'wechat_user_bindings', 'biz_attachments',
  'pg_sync_outbox', 'external_record_map',
  'r04_grid_inspection_records', 'r04_induction_records', 'r04_hazard_transition_audit', 'r04_three_violation_records',
  'r05_migration_run_log',
  'r04_biz_review_audit', 'r04_biz_hazard_workflow', 'r05_biz_review_audit', 'r05_idempotency_keys',
].sort();

const results = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();
let sessionPreExistingDbs = new Set();
let clampTemplateAvailable = false;

function assert(cond, msg) { if (!cond) throw new Error(`ASSERT FAILED: ${msg}`); }
function assertEq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`ASSERT EQ FAILED: ${msg || ''} expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}

function childEnvFor(dbName, extra = {}) {
  const env = { ...process.env };
  for (const k of [
    'CONFIRM_PROD_DB_NAME', 'PGSERVICE', 'PGSERVICEFILE', 'PGHOST', 'PGPORT',
    'PGUSER', 'PGDATABASE', 'PGOPTIONS', 'PGPASSFILE', 'MIGRATION_DB_NAME',
  ]) delete env[k];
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

function runScriptCli(scriptRel, dbName, cliArgs, tag, extraEnv) {
  const reportPath = path.join(ARTIFACT_DIR, `${tag}-report.json`);
  if (fs.existsSync(reportPath)) fs.rmSync(reportPath, { force: true });
  const args = [path.join(ROOT, scriptRel), '--db', dbName, '--report', reportPath, ...cliArgs];
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT, env: childEnvFor(dbName, extraEnv), encoding: 'utf8', shell: false,
    windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 180000,
  });
  const stdout = String(r.stdout || '');
  const stderr = safety.redactSecrets(String(r.stderr || ''), [PG_PASSWORD]);
  let json = null;
  try { json = JSON.parse(stdout.trim()); } catch (_) {
    const i = stdout.indexOf('{');
    if (i !== -1) { try { json = JSON.parse(stdout.slice(i).trim()); } catch (__) { /* ignore */ } }
  }
  let fileReport = null;
  if (fs.existsSync(reportPath)) fileReport = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  return { code: typeof r.status === 'number' ? r.status : -1, stdout, stderr, json, fileReport, reportPath };
}

function runMigrateCli(dbName, cliArgs, tag, extraEnv) {
  return runScriptCli('scripts/deploy/db-migrate.cjs', dbName, cliArgs, tag, extraEnv);
}
function runPrecheckCli(dbName, cliArgs, tag, extraEnv) {
  return runScriptCli('scripts/deploy/r07-r04-baseline-precheck.cjs', dbName, cliArgs, tag, extraEnv);
}
function runVerifyCli(dbName, cliArgs, tag, extraEnv) {
  return runScriptCli('scripts/deploy/r07-r04-baseline-verify.cjs', dbName, cliArgs, tag, extraEnv);
}

async function connectMaintenance() {
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: 'postgres',
    connectionTimeoutMillis: 10000, application_name: 'r07-wpa-maint-only',
  });
  await c.connect();
  return c;
}

async function connectTestDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `拒绝连接非本脚本自建库: ${dbName}`);
  safety.assertSafeTargetDatabase(dbName, { env: { ...process.env, CONFIRM_PROD_DB_NAME: '' } });
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: dbName,
    connectionTimeoutMillis: 10000, application_name: 'r07-wpa-test-client',
  });
  await c.connect();
  const cur = (await c.query('SELECT current_database() AS db')).rows[0].db;
  if (cur !== dbName) { await c.end().catch(() => {}); throw new Error(`连接的库 ${cur} 与期望 ${dbName} 不符`); }
  return c;
}

async function connectTemplateReadOnly() {
  // 仅只读校验用：设置 default_transaction_read_only 防御任何写操作
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: TEMPLATE_DB,
    connectionTimeoutMillis: 10000, application_name: 'r07-wpa-template-readonly', options: '-c default_transaction_read_only=on',
  });
  await c.connect();
  return c;
}

async function listDbNames() {
  const m = await connectMaintenance();
  try {
    return (await m.query('SELECT datname FROM pg_database ORDER BY datname')).rows.map((r) => r.datname);
  } finally { await m.end(); }
}

async function dropOwnDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `DROP 门禁：仅允许 DROP 本脚本自建库，拒绝: ${dbName}`);
  const m = await connectMaintenance();
  try { await m.query(`DROP DATABASE IF EXISTS ${safety.quoteIdent(dbName)} WITH (FORCE)`); } finally { await m.end(); }
}

async function recreateOwnDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `CREATE 门禁：仅允许创建本脚本自建库，拒绝: ${dbName}`);
  await dropOwnDb(dbName);
  const m = await connectMaintenance();
  try { await m.query(`CREATE DATABASE ${safety.quoteIdent(dbName)}`); } finally { await m.end(); }
}

async function cloneTemplateDb(targetDb) {
  assertEq(targetDb, DB_COMPAT, '仅允许克隆到 DB_COMPAT');
  await dropOwnDb(targetDb);
  const m = await connectMaintenance();
  try {
    await m.query(`CREATE DATABASE ${safety.quoteIdent(targetDb)} TEMPLATE ${safety.quoteIdent(TEMPLATE_DB)}`);
  } finally { await m.end(); }
}

async function createIdentityStubs(client) {
  // 仅用于隔离演练模拟 BASE 既有身份表；这是测试桩，不是受控迁移内容，也不含任何业务数据
  await client.query(`CREATE TABLE public.users (
    id integer PRIMARY KEY,
    username varchar(64) NOT NULL DEFAULT '',
    role varchar(32) NOT NULL DEFAULT 'user'
  )`);
  await client.query(`CREATE TABLE public.employee (
    id bigint PRIMARY KEY,
    name varchar(100) NOT NULL DEFAULT '',
    employee_code varchar(64)
  )`);
}

async function publicTableNames(client) {
  return (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`)).rows.map((r) => r.tablename);
}
async function regclassOrNull(client, qualified) {
  return (await client.query('SELECT to_regclass($1) AS reg', [qualified])).rows[0].reg;
}
async function columnExists(client, table, column) {
  return (await client.query(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2) AS ok`,
    [table, column]
  )).rows[0].ok;
}
async function ledgerRows(client) {
  const reg = await regclassOrNull(client, 'public.schema_migrations');
  if (!reg) return null;
  return (await client.query('SELECT version, name, sha256, execution_ms, applied_at FROM public.schema_migrations ORDER BY version')).rows
    .map((r) => ({ version: r.version, name: r.name, sha256: String(r.sha256).trim(), execution_ms: r.execution_ms, applied_at: r.applied_at }));
}
async function tableFingerprint(client, table) {
  safety.assertSafeDbNameOnly(table);
  const r = await client.query(
    `SELECT count(*)::bigint AS n, coalesce(md5(string_agg(row_to_json(t)::text, E'\\n' ORDER BY t.id)), '') AS md5
       FROM public.${safety.quoteIdent(table)} t`
  );
  return { rowCount: Number(r.rows[0].n), md5: r.rows[0].md5 };
}
async function tableSchemaSignature(client, table) {
  safety.assertSafeDbNameOnly(table);
  const cols = (await client.query(
    `SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
       FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [table]
  )).rows;
  const cons = (await client.query(
    `SELECT conname, contype, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid=$1::regclass ORDER BY conname`,
    [`public.${table}`]
  )).rows;
  const idx = (await client.query(
    `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename=$1 ORDER BY indexname`, [table]
  )).rows;
  return { cols, cons, idx };
}

async function test(id, name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const durationMs = Date.now() - t0;
    results.push({ id, name, pass: true, durationMs, detail: detail === undefined ? null : detail });
    const short = detail && typeof detail === 'object' ? JSON.stringify(detail).slice(0, 300) : '';
    console.log(`[PASS] ${id} ${name} (${durationMs}ms)${short ? ' ' + short : ''}`);
  } catch (err) {
    const durationMs = Date.now() - t0;
    const msg = safety.redactSecrets((err && err.stack) || (err && err.message) || String(err), [PG_PASSWORD]);
    results.push({ id, name, pass: false, durationMs, error: msg });
    console.log(`[FAIL] ${id} ${name} (${durationMs}ms) ERROR: ${msg.split('\n')[0]}`);
  }
}

async function main() {
  const initialDbs = await listDbNames();
  sessionPreExistingDbs = new Set(initialDbs);
  clampTemplateAvailable = initialDbs.includes(TEMPLATE_DB);
  for (const db of ALLOWED_DBS) await recreateOwnDb(db);

  try {
    await test('U00', '静态契约/导出兼容/默认计划不变：059 文件安全、001/060/061 未改动、默认无 059、无自动 down', () => {
      assert(fs.existsSync(BASELINE_SQL), '基线 SQL 存在');
      const sqlSha = safety.sha256File(BASELINE_SQL);
      assertEq(sqlSha, contract.migration.sha256, '059 SQL SHA256 与契约一致');
      const sqlText = fs.readFileSync(BASELINE_SQL, 'utf8');
      // 去掉 SQL 注释后检查语句体，避免把“严禁 DROP”类注释误判为实际语句
      const sqlBody = sqlText
        .split(/\r?\n/)
        .filter((line) => !/^\s*--/.test(line))
        .join('\n')
        .replace(/\/\*[\s\S]*?\*\//g, '');
      assert(!/\b(DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s+public\.|INSERT\s+INTO|ALTER\s+TABLE|COPY\s+)/i.test(sqlBody), '059 SQL 不得包含破坏性/数据写语句');
      assert(!/\bGRANT\b|\bREVOKE\b|\bCREATE\s+ROLE\b/i.test(sqlBody), '059 SQL 不得包含权限授予语句');
      for (const t of Object.keys(contract.tables)) {
        assert(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t}`, 'i').test(sqlText), `基线 SQL 含 CREATE TABLE IF NOT EXISTS ${t}`);
      }
      for (const [ver, meta] of Object.entries(contract.unchangedMigrations)) {
        const f = ver === '001'
          ? path.join(ROOT, 'server/db/migrations/001_r03_core_tables.sql')
          : path.join(ROOT, `server/db/migrations/r05/${meta.file}`);
        assertEq(safety.sha256File(f), meta.sha256, `既有迁移 ${ver} 文件 SHA256 未被改动`);
      }
      // 默认 down 目录不得出现 059 自动回滚脚本（禁止危险自动 down）
      const downFiles = fs.readdirSync(rollbackMod.DEFAULT_DOWN_DIR).filter((f) => f.endsWith('.sql'));
      assert(!downFiles.some((f) => f.startsWith('059_')), '默认 rollback 目录不得包含 059 自动 down 文件');
      assert(downFiles.every((f) => /^(060|061)_/.test(f)), `默认 down 目录仅允许 060/061，实际: ${downFiles.join(',')}`);

      // 既有导出保持
      for (const k of ['LEDGER_DDL', 'splitSqlStatements', 'listMigrationFiles', 'checkLedgerTamper', 'checkMigrationPrerequisites', 'runMigrations', 'DEFAULT_R05_DIR']) {
        assert(migrateMod[k] !== undefined, `既有导出 ${k} 保持存在`);
      }
      assert(typeof migrateMod.isR04BaselineMigration === 'function', '新导出 isR04BaselineMigration');
      assert(typeof migrateMod.checkExistingR04BaselineTableCompatibility === 'function', '新导出 checkExistingR04BaselineTableCompatibility');

      // 默认计划不含 059（R06 安全口径不变）
      const defaultPlan = migrateMod.listMigrationFiles({ withBase: true });
      assertEq(defaultPlan.migrations.map((m) => m.version), ['001', '060', '061'], '默认 --with-base 计划仍仅 001/060/061');
      const baselinePlan = migrateMod.listMigrationFiles({ withBase: true, withR04Baseline: true });
      assertEq(baselinePlan.migrations.map((m) => m.version), ['001', '059', '060', '061'], '--with-r04-baseline 计划顺序 001→059→060→061');

      // 前置纯函数兼容
      const p061 = [{ version: '061', name: '061_r05_biz_write_support.sql' }];
      assertEq(migrateMod.checkMigrationPrerequisites(p061, {}).missingPrerequisites,
        ['public.r04_grid_inspection_records', 'public.r04_three_violation_records', 'public.users', 'public.employee'],
        '默认口径（无基线 flag）缺失清单保持 R06 原样');
      const fullFacts = {
        'public.r04_grid_inspection_records': true,
        'public.r04_three_violation_records': true,
        'public.r04_three_violation_records.review_status': true,
        'public.users': true,
        'public.employee': true,
      };
      assertEq(migrateMod.checkMigrationPrerequisites(p061, fullFacts).ok, true, '默认口径 fullFacts ok');
      assertEq(migrateMod.checkMigrationPrerequisites(p061, {}, { baselinePending: true }).missingPrerequisites,
        ['public.users', 'public.employee'], 'baselinePending 时仅校验身份表 users/employee');
      const baselinePendingList = [{ version: '059', name: '059_r07_r04_baseline.sql' }];
      assertEq(migrateMod.checkMigrationPrerequisites(baselinePendingList, { 'public.users': true, 'public.employee': true }, { baselinePending: true }).ok, true, 'baselinePending 身份表齐备则通过');
      assertEq(migrateMod.checkMigrationPrerequisites(baselinePendingList, {}, { baselinePending: true }).ok, false, 'baselinePending 缺身份表则不通过');

      // 既有表兼容纯函数
      assertEq(migrateMod.checkExistingR04BaselineTableCompatibility({}).ok, true, '无既有表时兼容');
      const fullCols = {};
      for (const [t, spec] of Object.entries(contract.tables)) fullCols[t] = spec.columns.map((c) => c.name);
      assertEq(migrateMod.checkExistingR04BaselineTableCompatibility(fullCols).ok, true, '完整列集合兼容');
      const compatBad = migrateMod.checkExistingR04BaselineTableCompatibility({ r04_grid_inspection_records: ['id', 'client_request_id'] });
      assertEq(compatBad.ok, false, '缺列既有表判定不兼容');
      assert(compatBad.conflicts[0].table === 'public.r04_grid_inspection_records', '冲突表名正确');
      // 契约 baseline 列与 db-migrate 兼容清单一致
      for (const [t, spec] of Object.entries(contract.tables)) {
        assertEq(spec.columns.filter((c) => c.origin === 'baseline').map((c) => c.name), migrateMod.R04_BASELINE_TABLE_COLUMNS[t], `契约 baseline 列与 db-migrate 清单一致: ${t}`);
      }
      return { baselineSha256: sqlSha, defaultPlan: ['001', '060', '061'], baselinePlan: ['001', '059', '060', '061'], downDirFiles: downFiles };
    });

    await test('T01', '全新空库：precheck 阻断；带/不带 --with-r04-baseline 均 fail-closed 且零 DDL 落库', async () => {
      await recreateOwnDb(DB_FRESH);
      const pre = runPrecheckCli(DB_FRESH, [], 't01-empty-precheck');
      assertEq(pre.code, 1, '空库 precheck 应 exit 1');
      assertEq(pre.json.ok, false, '空库 precheck ok=false');
      assertEq(pre.json.baseIdentityOk, false, '空库身份表前置不满足');
      assertEq(pre.json.mutationPerformed, false, 'precheck 无写入');
      const preFailIds = pre.json.checks.filter((c) => !c.ok).map((c) => c.id);
      assert(preFailIds.includes('ID-users') && preFailIds.includes('ID-employee'), `precheck 应报身份表缺失: ${preFailIds}`);

      const runB = runMigrateCli(DB_FRESH, ['--with-base', '--with-r04-baseline'], 't01-empty-with-baseline');
      assertEq(runB.code, 1, '空库带基线 execute 应 exit 1');
      assertEq(runB.json.code, 'MIGRATION_BASELINE_PREREQUISITE_MISSING', '带基线错误码');
      assertEq(runB.json.missingPrerequisites, ['public.users', 'public.employee'], '带基线缺失仅为身份表');
      assertEq(runB.json.appliedCount, 0, '带基线 appliedCount=0');
      assertEq(runB.json.mutationPerformed, false, '带基线 mutationPerformed=false');
      assert(runB.json.error.includes('001/059/061 依赖 BASE 既有身份表'), '带基线错误消息说明身份表依赖');

      const c = await connectTestDb(DB_FRESH);
      try {
        assertEq(await publicTableNames(c), [], '空库执行失败后 public 仍零表');
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'schema_migrations 未创建');
      } finally { await c.end(); }

      // 默认路径（不带 flag）仍保持 R06 口径：空库 --with-base dry-run 被 r04 基线前置拒绝
      const runDefault = runMigrateCli(DB_FRESH, ['--with-base', '--dry-run'], 't01-empty-default-dry');
      assertEq(runDefault.code, 1, '默认路径空库 dry-run 应 exit 1');
      assertEq(runDefault.json.code, 'MIGRATION_BASELINE_PREREQUISITE_MISSING', '默认路径错误码');
      assertEq(runDefault.json.missingPrerequisites,
        ['public.r04_grid_inspection_records', 'public.r04_three_violation_records', 'public.users', 'public.employee'],
        '默认路径缺失清单保持 R06 口径');
      assert(runDefault.json.error.includes('061 依赖未经受控迁移提供的 r04 基线表/列；禁止在生产直接执行，须先取得经批准的 r04 基线 DDL 并预置后再跑'), '默认路径错误消息保持原文');
      const c2 = await connectTestDb(DB_FRESH);
      try {
        assertEq(await publicTableNames(c2), [], '默认路径 dry-run 后 public 仍零表');
      } finally { await c2.end(); }
      return { precheckFailIds: preFailIds, withBaselineCode: runB.json.code, defaultDryCode: runDefault.json.code };
    });

    await test('T02', '全新库+身份桩表：precheck 通过 → dry-run 零写入 → execute 001/059/060/061 全链成功 → postcheck 全绿 → 幂等重跑', async () => {
      await recreateOwnDb(DB_FRESH);
      let c = await connectTestDb(DB_FRESH);
      try { await createIdentityStubs(c); } finally { await c.end(); }

      const pre = runPrecheckCli(DB_FRESH, [], 't02-precheck-ok');
      assertEq(pre.code, 0, `身份桩表就绪后 precheck 应 exit 0: ${pre.stdout} ${pre.stderr}`);
      assertEq(pre.json.ok, true, 'precheck ok=true');
      assertEq(pre.json.baseIdentityOk, true, 'baseIdentityOk=true');
      assertEq(pre.json.plan.pendingVersions, ['001', '059', '060', '061'], '计划 pending 顺序 001→059→060→061');
      assertEq(pre.json.existingR04Tables.r04_grid_inspection_records.exists, false, '迁移前基线表不存在');

      const dry = runMigrateCli(DB_FRESH, ['--with-base', '--with-r04-baseline', '--dry-run'], 't02-dry');
      assertEq(dry.code, 0, `dry-run 应 exit 0: ${dry.stdout} ${dry.stderr}`);
      assertEq(dry.json.ok, true, 'dry-run ok');
      assertEq(dry.json.pendingCount, 4, 'dry-run pendingCount=4');
      assertEq(dry.json.pending.map((m) => m.version), ['001', '059', '060', '061'], 'dry-run pending 顺序');
      assertEq(dry.json.mutationPerformed, false, 'dry-run 零写入');
      c = await connectTestDb(DB_FRESH);
      try {
        assertEq(await publicTableNames(c), ['employee', 'users'], 'dry-run 后仅身份桩表');
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'dry-run 未建账本');
      } finally { await c.end(); }

      const snapshotBefore = path.join(ARTIFACT_DIR, 't02-snapshot-before.json');
      const snapshotAfter = path.join(ARTIFACT_DIR, 't02-snapshot-after.json');
      const exec = runMigrateCli(DB_FRESH, ['--with-base', '--with-r04-baseline', '--snapshot-before', snapshotBefore, '--snapshot-after', snapshotAfter], 't02-exec');
      assertEq(exec.code, 0, `execute 应 exit 0: ${exec.stdout} ${exec.stderr}`);
      assertEq(exec.json.ok, true, 'execute ok');
      assertEq(exec.json.appliedCount, 4, 'execute appliedCount=4');
      assertEq(exec.json.applied.map((x) => x.version), ['001', '059', '060', '061'], '应用顺序 001/059/060/061');
      assertEq(exec.json.alreadyAppliedCount, 0, '首次 alreadyAppliedCount=0');

      const beforeSnap = JSON.parse(fs.readFileSync(snapshotBefore, 'utf8'));
      const afterSnap = JSON.parse(fs.readFileSync(snapshotAfter, 'utf8'));
      assertEq(beforeSnap.tableCount, 2, '迁移前快照 2 张身份桩表');
      assertEq(afterSnap.tableCount, 18, '迁移后快照 18 张表（2 桩 + 16 迁移对象）');
      assertEq(Object.keys(afterSnap.tables).sort(), EXPECTED_FRESH_TABLES, '迁移后 public 表清单精确匹配');
      // 业务表必须全为空（仅账本 schema_migrations=4 行与审计日志 r05_migration_run_log=2 行由迁移器自身写入）
      const businessTables = [
        ...Object.keys(contract.tables),
        'training_activity_records', 'employee_induction_records', 'wechat_user_bindings',
        'biz_attachments', 'pg_sync_outbox', 'external_record_map',
        'r04_biz_review_audit', 'r04_biz_hazard_workflow', 'r05_biz_review_audit', 'r05_idempotency_keys', 'employee', 'users',
      ];
      for (const bt of businessTables) {
        assertEq(afterSnap.tables[bt].rowCount, 0, `新建业务表 ${bt} 必须为空（未补造业务数据）`);
      }
      assertEq(afterSnap.tables.schema_migrations.rowCount, 4, '账本 4 行');
      assertEq(afterSnap.tables.r05_migration_run_log.rowCount, 2, '迁移日志 2 行（060/061）');
      assertEq(afterSnap.totalRows, 6, '全库总行数仅来自迁移账本/日志');

      c = await connectTestDb(DB_FRESH);
      try {
        const led = await ledgerRows(c);
        assertEq(led.map((r) => r.version), ['001', '059', '060', '061'], '账本 4 行 001/059/060/061');
        assertEq(led.find((r) => r.version === '059').name, '059_r07_r04_baseline.sql', '059 账本名');
        assertEq(led.find((r) => r.version === '059').sha256, contract.migration.sha256, '059 账本 SHA 与契约一致');
        for (const [ver, meta] of Object.entries(contract.unchangedMigrations)) {
          assertEq(led.find((r) => r.version === ver).sha256, meta.sha256, `账本 ${ver} SHA 与受保护文件一致`);
        }
        assert(await columnExists(c, 'r04_grid_inspection_records', 'review_status'), '061 已给 gir 补 review_status');
        assert(await columnExists(c, 'r04_three_violation_records', 'created_by_user_id'), '061 已给 tv 补 created_by_user_id');
        assert(await columnExists(c, 'r04_three_violation_records', 'review_status'), 'tv 基线已有 review_status');
        assertEq((await c.query('SELECT count(*)::int AS n FROM public.r04_grid_inspection_records')).rows[0].n, 0, 'gir 空表');
        assertEq((await c.query('SELECT count(*)::int AS n FROM public.r04_three_violation_records')).rows[0].n, 0, 'tv 空表');
        assertEq((await c.query('SELECT count(*)::int AS n FROM public.r04_induction_records')).rows[0].n, 0, 'induction 空表');
        assertEq((await c.query('SELECT count(*)::int AS n FROM public.r04_hazard_transition_audit')).rows[0].n, 0, 'hazard audit 空表');
      } finally { await c.end(); }

      const verify = runVerifyCli(DB_FRESH, ['--require-empty-baseline'], 't02-verify');
      assertEq(verify.code, 0, `verify 应 exit 0: ${verify.stdout} ${verify.stderr}`);
      assertEq(verify.json.ok, true, 'verify ok=true');
      assertEq(verify.json.checks.filter((x) => !x.ok), [], 'verify 全部检查通过');
      assertEq(verify.json.baselineRowCounts,
        { r04_grid_inspection_records: 0, r04_three_violation_records: 0, r04_hazard_transition_audit: 0, r04_induction_records: 0 },
        'verify 报告基线四表行数均为 0');
      assertEq(verify.json.ledger.rows.map((r) => r.version), ['001', '059', '060', '061'], 'verify 账本行');

      // 与预存模板库只读结构对照（仅当模板库存在）
      let templateCompare = { skipped: true };
      if (clampTemplateAvailable) {
        const tpl = await connectTemplateReadOnly();
        try {
          for (const table of Object.keys(contract.tables)) {
            const expectedSig = await tableSchemaSignature(tpl, table);
            const actualSig = verify.json.tables[table];
            assertEq(actualSig.columns.map((x) => [x.name, x.dataType, x.maxLength, x.nullable]),
              (await cColumnSig(tpl, table)), `全新库 ${table} 列结构签名与模板库一致`);
            assertEq(actualSig.constraints.map((x) => [x.name, x.type]),
              expectedSig.cons.map((x) => [x.conname, x.contype]), `全新库 ${table} 约束签名与模板库一致`);
            assertEq(actualSig.indexes, expectedSig.idx.map((x) => x.indexname), `全新库 ${table} 索引签名与模板库一致`);
          }
          templateCompare = { skipped: false, tablesCompared: Object.keys(contract.tables).length };
        } finally { await tpl.end(); }
      }

      // 幂等重跑：0 应用、账本 applied_at 完全不变
      c = await connectTestDb(DB_FRESH);
      const ledgerBeforeRerun = await ledgerRows(c);
      await c.end();
      const rerun = runMigrateCli(DB_FRESH, ['--with-base', '--with-r04-baseline'], 't02-rerun');
      assertEq(rerun.code, 0, `幂等重跑 exit 0: ${rerun.stdout} ${rerun.stderr}`);
      assertEq(rerun.json.appliedCount, 0, '幂等重跑 appliedCount=0');
      assertEq(rerun.json.alreadyAppliedCount, 4, '幂等重跑 alreadyAppliedCount=4');
      c = await connectTestDb(DB_FRESH);
      try {
        assertEq(await ledgerRows(c), ledgerBeforeRerun, '幂等重跑账本 4 行及 applied_at 完全未变');
      } finally { await c.end(); }

      return {
        appliedOrder: ['001', '059', '060', '061'],
        tablesBefore: beforeSnap.tableCount,
        tablesAfter: afterSnap.tableCount,
        verifyChecksPassed: verify.json.checks.length,
        templateCompare,
        idempotentAppliedCount: rerun.json.appliedCount,
        idempotentAlreadyAppliedCount: rerun.json.alreadyAppliedCount,
      };
    });

    await test('T03', '已有 R04 基线模板库克隆：precheck 通过 → 仅补记 059（幂等不改结构/不改数据）→ verify 通过 → 重复执行保护', async () => {
      assert(clampTemplateAvailable, `预存模板库 ${TEMPLATE_DB} 不存在，无法执行兼容性演练`);
      await cloneTemplateDb(DB_COMPAT);
      const tables = Object.keys(contract.tables);

      let c = await connectTestDb(DB_COMPAT);
      let beforeTables, beforeFingerprints = {}, beforeSchemas = {}, beforeLedger;
      try {
        beforeTables = await publicTableNames(c);
        beforeLedger = await ledgerRows(c);
        assertEq(beforeLedger.map((r) => r.version), ['001', '060', '061'], '模板克隆初始账本 001/060/061（无 059）');
        for (const t of tables) {
          beforeFingerprints[t] = await tableFingerprint(c, t);
          beforeSchemas[t] = await tableSchemaSignature(c, t);
        }
      } finally { await c.end(); }

      const pre = runPrecheckCli(DB_COMPAT, [], 't03-precheck-compat');
      assertEq(pre.code, 0, `兼容库 precheck 应 exit 0: ${pre.stdout} ${pre.stderr}`);
      assertEq(pre.json.ok, true, '兼容库 precheck ok');
      assertEq(pre.json.plan.pendingVersions, ['059'], '兼容库仅 059 待应用');
      for (const t of tables) {
        assertEq(pre.json.existingR04Tables[t].exists, true, `兼容库 ${t} 已存在`);
        assertEq(pre.json.existingR04Tables[t].rowCount, beforeFingerprints[t].rowCount, `兼容库 precheck ${t} 行数一致`);
      }

      const dry = runMigrateCli(DB_COMPAT, ['--with-base', '--with-r04-baseline', '--dry-run'], 't03-dry-compat');
      assertEq(dry.code, 0, `兼容库 dry-run exit 0: ${dry.stdout} ${dry.stderr}`);
      assertEq(dry.json.pending.map((m) => m.version), ['059'], '兼容库 dry-run pending=[059]');
      assertEq(dry.json.alreadyAppliedCount, 3, '兼容库 dry-run alreadyAppliedCount=3');

      const exec = runMigrateCli(DB_COMPAT, ['--with-base', '--with-r04-baseline'], 't03-exec-compat');
      assertEq(exec.code, 0, `兼容库 execute exit 0: ${exec.stdout} ${exec.stderr}`);
      assertEq(exec.json.ok, true, '兼容库 execute ok');
      assertEq(exec.json.applied.map((x) => x.version), ['059'], '兼容库仅应用 059');
      assertEq(exec.json.appliedCount, 1, '兼容库 appliedCount=1');
      assertEq(exec.json.alreadyAppliedCount, 3, '兼容库 alreadyAppliedCount=3');

      c = await connectTestDb(DB_COMPAT);
      try {
        assertEq(await publicTableNames(c), beforeTables, '兼容库表清单完全未变');
        for (const t of tables) {
          assertEq(await tableFingerprint(c, t), beforeFingerprints[t], `兼容库 ${t} 行数与内容校验和完全未变`);
          assertEq(await tableSchemaSignature(c, t), beforeSchemas[t], `兼容库 ${t} 列/约束/索引结构完全未变`);
        }
        assertEq((await ledgerRows(c)).map((r) => r.version), ['001', '059', '060', '061'], '兼容库账本补记 059 后为 4 行');
      } finally { await c.end(); }

      const verify = runVerifyCli(DB_COMPAT, [], 't03-verify-compat');
      assertEq(verify.code, 0, `兼容库 verify exit 0: ${verify.stdout} ${verify.stderr}`);
      assertEq(verify.json.ok, true, '兼容库 verify ok=true');
      assertEq(verify.json.checks.filter((x) => !x.ok), [], '兼容库 verify 全部检查通过');
      for (const t of tables) assertEq(verify.json.baselineRowCounts[t], beforeFingerprints[t].rowCount, `兼容库 verify ${t} 行数一致`);

      const rerun = runMigrateCli(DB_COMPAT, ['--with-base', '--with-r04-baseline'], 't03-rerun-compat');
      assertEq(rerun.code, 0, '兼容库幂等重跑 exit 0');
      assertEq(rerun.json.appliedCount, 0, '兼容库幂等重跑 appliedCount=0');
      assertEq(rerun.json.alreadyAppliedCount, 4, '兼容库幂等重跑 alreadyAppliedCount=4');

      const defaultDry = runMigrateCli(DB_COMPAT, ['--with-base', '--dry-run'], 't03-default-dry-compat');
      assertEq(defaultDry.code, 0, '兼容库默认路径 dry-run exit 0');
      assertEq(defaultDry.json.pendingCount, 0, '兼容库默认路径 pendingCount=0');

      return {
        templateDb: TEMPLATE_DB,
        initialLedger: ['001', '060', '061'],
        appliedVersions: ['059'],
        publicTableCountBefore: beforeTables.length,
        publicTableCountAfter: beforeTables.length,
        rowCountsPreserved: Object.fromEntries(tables.map((t) => [t, beforeFingerprints[t].rowCount])),
        schemaUnchanged: true,
        idempotentAppliedCount: rerun.json.appliedCount,
      };
    });

    await test('T04', '已存在不完整 r04 桩表：precheck 阻断；migrate 在任何 DDL 前以 R04_BASELINE_SCHEMA_CONFLICT 中止且零变更', async () => {
      await recreateOwnDb(DB_PARTIAL);
      let c = await connectTestDb(DB_PARTIAL);
      try {
        await createIdentityStubs(c);
        await c.query(`CREATE TABLE public.r04_grid_inspection_records (id bigint PRIMARY KEY, client_request_id varchar(64))`);
      } finally { await c.end(); }

      const pre = runPrecheckCli(DB_PARTIAL, [], 't04-precheck-partial');
      assertEq(pre.code, 1, '不完整桩表 precheck 应 exit 1');
      assertEq(pre.json.ok, false, 'precheck ok=false');
      const compatCheck = pre.json.checks.find((x) => x.id === 'R04-COMPAT');
      assertEq(compatCheck.ok, false, 'R04-COMPAT 检查失败');
      assertEq(compatCheck.detail.conflicts[0].table, 'public.r04_grid_inspection_records', '冲突表定位正确');
      assert(compatCheck.detail.conflicts[0].missingColumns.includes('township_code'), '缺失列列出 township_code');

      const exec = runMigrateCli(DB_PARTIAL, ['--with-base', '--with-r04-baseline'], 't04-exec-partial');
      assertEq(exec.code, 1, '不完整桩表 execute 应 exit 1');
      assertEq(exec.json.code, 'R04_BASELINE_SCHEMA_CONFLICT', '错误码 R04_BASELINE_SCHEMA_CONFLICT');
      assertEq(exec.json.appliedCount, 0, 'appliedCount=0');
      assertEq(exec.json.mutationPerformed, false, 'mutationPerformed=false');
      assert(exec.json.conflicts && exec.json.conflicts[0].table === 'public.r04_grid_inspection_records', '报告含冲突明细');

      c = await connectTestDb(DB_PARTIAL);
      try {
        assertEq(await publicTableNames(c), ['employee', 'r04_grid_inspection_records', 'users'], '库内表清单零变更');
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'schema_migrations 未创建');
        assertEq(await columnExists(c, 'r04_grid_inspection_records', 'review_status'), false, '061 未执行任何 ALTER');
      } finally { await c.end(); }
      return { precheckCode: pre.code, migrateCode: exec.json.code, zeroMutation: true };
    });

    await test('T05', '重复执行保护（账本篡改拒绝）+ 默认 rollback 不包含 059 自动 down', async () => {
      await recreateOwnDb(DB_GUARD);
      let c = await connectTestDb(DB_GUARD);
      try { await createIdentityStubs(c); } finally { await c.end(); }
      const up = runMigrateCli(DB_GUARD, ['--with-base', '--with-r04-baseline'], 't05-exec');
      assertEq(up.code, 0, `guard 库迁移应成功: ${up.stdout} ${up.stderr}`);
      assertEq(up.json.appliedCount, 4, 'guard 库 appliedCount=4');

      // 账本篡改 059 哈希后重跑必须拒绝（重复执行保护包含账本完整性校验）
      c = await connectTestDb(DB_GUARD);
      try {
        await c.query(`UPDATE public.schema_migrations SET sha256 = repeat('0', 64) WHERE version = '059'`);
      } finally { await c.end(); }
      const tampered = runMigrateCli(DB_GUARD, ['--with-base', '--with-r04-baseline'], 't05-tampered');
      assertEq(tampered.code, 1, '篡改账本后重跑应 exit 1');
      assertEq(tampered.json.ok, false, '篡改账本后重跑 ok=false');
      assertEq(tampered.json.code, 'MIGRATION_TAMPERED', '错误码 MIGRATION_TAMPERED');
      assert(tampered.json.error.includes('SHA256 与 schema_migrations 账本不一致'), '篡改错误说明含 SHA 不一致');

      // 恢复账本后，验证 db-rollback 默认计划仅 061/060，不含 059（绝不自动 DROP 基线表）
      c = await connectTestDb(DB_GUARD);
      try {
        await c.query(`UPDATE public.schema_migrations SET sha256 = $1 WHERE version = '059'`, [contract.migration.sha256]);
      } finally { await c.end(); }
      const { spawnSync } = require('child_process');
      const rbReport = path.join(ARTIFACT_DIR, 't05-rollback-dry-report.json');
      const rb = spawnSync(process.execPath, [path.join(ROOT, 'scripts/deploy/db-rollback.cjs'), '--db', DB_GUARD, '--dry-run', '--report', rbReport], {
        cwd: ROOT, env: childEnvFor(DB_GUARD), encoding: 'utf8', shell: false, windowsHide: true, timeout: 60000,
      });
      assertEq(rb.status, 0, `rollback dry-run exit 0: ${rb.stdout} ${rb.stderr}`);
      const rbJson = JSON.parse(String(rb.stdout || '{}').trim());
      assertEq(rbJson.plannedRollback.map((x) => x.version), ['061', '060'], '默认 rollback 计划仅 061/060');
      assert(!rbJson.plannedRollback.some((x) => x.version === '059'), '默认 rollback 计划绝不包含 059');
      const skipped = (rbJson.skippedNotApplied || []).map((x) => x.version);
      assert(!rbJson.plannedRollback.some((x) => x.version === '001'), '默认 rollback 计划不含 001');
      return { tamperCode: tampered.json.code, plannedRollback: rbJson.plannedRollback.map((x) => x.version), skippedNotApplied: skipped };
    });
  } finally {
    const cleanupErrors = [];
    for (const db of ALLOWED_DBS) {
      try { await dropOwnDb(db); } catch (e) { cleanupErrors.push(`${db}: ${e.message}`); }
    }
    const finalDbs = await listDbNames();
    const remainingOwn = [...ALLOWED_DBS].filter((d) => finalDbs.includes(d));
    if (remainingOwn.length) cleanupErrors.push(`自建库未删净: ${remainingOwn.join(',')}`);
    const finalSet = new Set(finalDbs);
    const lostPreExisting = [...sessionPreExistingDbs].filter((d) => !ALLOWED_DBS.has(d) && !finalSet.has(d));
    if (lostPreExisting.length) cleanupErrors.push(`预存数据库丢失（严重违规）: ${lostPreExisting.join(',')}`);

    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;
    const exitCode = failed > 0 || cleanupErrors.length > 0 ? 1 : 0;
    const summary = {
      ok: exitCode === 0,
      suite: 'test-r07-wpa-r04-baseline',
      branch: 'fix/r07-wpa-r04-baseline',
      passed,
      total: results.length,
      failed,
      exitCode,
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startedMs,
      postgres: { host: PG_HOST, port: Number(PG_PORT), user: PG_USER },
      ownedDatabases: [...ALLOWED_DBS],
      ownedDatabasesDropped: remainingOwn.length === 0,
      preExistingDatabasesPreserved: lostPreExisting.length === 0,
      preExistingDatabaseCount: [...sessionPreExistingDbs].filter((d) => !ALLOWED_DBS.has(d)).length,
      templateDbUsedReadOnly: clampTemplateAvailable ? TEMPLATE_DB : null,
      cleanupErrors,
      results,
    };
    fs.mkdirSync(path.dirname(RESULT_JSON_PATH), { recursive: true });
    fs.writeFileSync(RESULT_JSON_PATH, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`\nSummary: ${passed}/${results.length} passed, exitCode=${exitCode}, resultJson=${RESULT_JSON_PATH}`);
    console.log(`Cleanup errors: ${cleanupErrors.length ? JSON.stringify(cleanupErrors) : 'none'}`);
    process.exitCode = exitCode;
  }
}

async function cColumnSig(client, table) {
  safety.assertSafeDbNameOnly(table);
  const rows = (await client.query(
    `SELECT column_name, data_type, character_maximum_length, is_nullable
       FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [table]
  )).rows;
  return rows.map((r) => [r.column_name, r.data_type, r.character_maximum_length === null ? null : Number(r.character_maximum_length), r.is_nullable === 'YES']);
}

main().catch((e) => {
  console.error('FATAL:', e && e.stack ? e.stack : e);
  process.exit(2);
});
