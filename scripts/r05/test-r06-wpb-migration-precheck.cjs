#!/usr/bin/env node
'use strict';

/**
 * R06 WP-B 迁移基线前置条件预检专项实测（真实 PostgreSQL，非 mock）。
 *
 * 安全边界：
 * - 只允许在本机 127.0.0.1:5432 上操作两个精确库名：test_r06_wpb_precheck、test_r06_wpb_full。
 * - 维护连接 postgres 仅用于 CREATE/DROP 上述两个自建库与读取 pg_database 清单。
 * - 绝不连接 5876，绝不读取 server/.env 或 dotenv，绝不触碰 safety_dashboard 及任何预存 test_hse_* 库。
 * - 所有报告 JSON 写入 D:\hse-r06-deliverables\evidence（或 WPB_EVIDENCE_DIR 指定的非 G 盘目录）。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const PG = require(path.join(ROOT, 'server/node_modules/pg'));
const safety = require(path.join(ROOT, 'scripts/deploy/lib/db-safety.cjs'));
const migrateMod = require(path.join(ROOT, 'scripts/deploy/db-migrate.cjs'));

const PG_HOST = process.env.WPB_TEST_PG_HOST || '127.0.0.1';
const PG_PORT = String(process.env.WPB_TEST_PG_PORT || '5432');
const PG_USER = process.env.WPB_TEST_PG_USER || 'postgres';
const PG_PASSWORD = process.env.WPB_TEST_PG_PASSWORD || 'test-only';

if (PG_PORT === '5876') {
  throw new Error('安全门禁：严禁连接 5876 生产端口');
}

const DB_PRECHECK = 'test_r06_wpb_precheck';
const DB_FULL = 'test_r06_wpb_full';
const ALLOWED_DBS = new Set([DB_PRECHECK, DB_FULL]);

const EVIDENCE_DIR = process.env.WPB_EVIDENCE_DIR || 'D:\\hse-r06-deliverables\\evidence';
if (/^g:/i.test(path.resolve(EVIDENCE_DIR))) {
  throw new Error('安全门禁：证据目录不得写入 G 盘');
}
const ARTIFACT_DIR = path.join(EVIDENCE_DIR, 'wpb-test-artifacts');
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
const RESULT_JSON_PATH = path.join(EVIDENCE_DIR, 'wpb-precheck-test-result.json');

const EXPECTED_REASON_PHRASE = '061 依赖未经受控迁移提供的 r04 基线表/列；禁止在生产直接执行，须先取得经批准的 r04 基线 DDL 并预置后再跑';

const results = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();
let sessionPreExistingDbs = new Set();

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
  for (const k of [
    'CONFIRM_PROD_DB_NAME', 'PGSERVICE', 'PGSERVICEFILE', 'PGHOST', 'PGPORT',
    'PGUSER', 'PGDATABASE', 'PGOPTIONS', 'PGPASSFILE', 'MIGRATION_DB_NAME',
  ]) {
    delete env[k];
  }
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

function runMigrateCli(dbName, cliArgs, tag, extraEnv) {
  const reportPath = path.join(ARTIFACT_DIR, `${tag}-report.json`);
  if (fs.existsSync(reportPath)) fs.rmSync(reportPath, { force: true });
  const args = [path.join(ROOT, 'scripts/deploy/db-migrate.cjs'), '--db', dbName, '--report', reportPath, ...cliArgs];
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: childEnvFor(dbName, extraEnv),
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120000,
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
  return {
    code: typeof r.status === 'number' ? r.status : -1,
    stdout,
    stderr,
    json,
    fileReport,
    reportPath,
  };
}

async function connectMaintenance() {
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: 'postgres',
    connectionTimeoutMillis: 10000, application_name: 'r06-wpb-maint-only',
  });
  await c.connect();
  return c;
}

async function connectTestDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `拒绝连接非本脚本自建库: ${dbName}`);
  safety.assertSafeTargetDatabase(dbName, { env: { ...process.env, CONFIRM_PROD_DB_NAME: '' } });
  const c = new PG.Client({
    host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: dbName,
    connectionTimeoutMillis: 10000, application_name: 'r06-wpb-test-client',
  });
  await c.connect();
  const cur = (await c.query('SELECT current_database() AS db')).rows[0].db;
  if (cur !== dbName) {
    await c.end().catch(() => {});
    throw new Error(`连接的库 ${cur} 与期望 ${dbName} 不符`);
  }
  return c;
}

async function listDbNames() {
  const m = await connectMaintenance();
  try {
    return (await m.query('SELECT datname FROM pg_database ORDER BY datname')).rows.map((r) => r.datname);
  } finally {
    await m.end();
  }
}

async function dropOwnDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `DROP 门禁：仅允许 DROP 两个指定自建库，拒绝: ${dbName}`);
  const m = await connectMaintenance();
  try {
    await m.query(`DROP DATABASE IF EXISTS ${safety.quoteIdent(dbName)} WITH (FORCE)`);
  } finally {
    await m.end();
  }
}

async function recreateOwnDb(dbName) {
  assert(ALLOWED_DBS.has(dbName), `CREATE 门禁：仅允许创建两个指定自建库，拒绝: ${dbName}`);
  await dropOwnDb(dbName);
  const m = await connectMaintenance();
  try {
    await m.query(`CREATE DATABASE ${safety.quoteIdent(dbName)}`);
  } finally {
    await m.end();
  }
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

async function createIdentityStubs(client) {
  await client.query('CREATE TABLE public.users (id integer PRIMARY KEY)');
  await client.query('CREATE TABLE public.employee (id bigint PRIMARY KEY)');
}

async function createGirStub(client) {
  await client.query(`CREATE TABLE public.r04_grid_inspection_records (
    id bigint PRIMARY KEY,
    client_request_id varchar(64)
  )`);
}

async function createTvStub(client, { withReviewStatus = true } = {}) {
  await client.query(`CREATE TABLE public.r04_three_violation_records (
    id bigint PRIMARY KEY,
    client_request_id varchar(64)${withReviewStatus ? ',\n    review_status varchar(20)' : ''}
  )`);
}

function assertBaselinePrereqReport(run, { expectedMode, expectedMissing, expectExactMissing = false }) {
  assert(run.code !== 0, `预期非零退出码，实际 code=${run.code}, stdout=${run.stdout}, stderr=${run.stderr}`);
  assert(run.code === 1, `预期退出码为 1，实际 ${run.code}`);
  assert(run.json && typeof run.json === 'object', `stdout 应为 JSON: ${run.stdout} ${run.stderr}`);
  assertEq(run.json.ok, false, 'report.ok === false');
  assertEq(run.json.code, 'MIGRATION_BASELINE_PREREQUISITE_MISSING', 'report.code');
  assertEq(run.json.mode, expectedMode, 'report.mode');
  assertEq(run.json.appliedCount, 0, 'report.appliedCount === 0');
  assertEq(run.json.applied, [], 'report.applied === []');
  assertEq(run.json.mutationPerformed, false, 'report.mutationPerformed === false');
  assert(typeof run.json.error === 'string' && run.json.error.includes(EXPECTED_REASON_PHRASE), `错误消息须说明基线风险口径: ${run.json.error}`);
  assert(Array.isArray(run.json.missingPrerequisites) && run.json.missingPrerequisites.length > 0, 'missingPrerequisites 非空数组');
  for (const m of expectedMissing) {
    assert(run.json.missingPrerequisites.includes(m), `missingPrerequisites 应包含 ${m}，实际 ${JSON.stringify(run.json.missingPrerequisites)}`);
  }
  if (expectExactMissing) {
    assertEq(run.json.missingPrerequisites, expectedMissing, 'missingPrerequisites 精确匹配');
  }
  assert(run.fileReport && typeof run.fileReport === 'object', '--report 文件已写入');
  assertEq(run.fileReport.code, 'MIGRATION_BASELINE_PREREQUISITE_MISSING', '--report 文件 code');
  assertEq(run.fileReport.appliedCount, 0, '--report 文件 appliedCount');
  assertEq(run.fileReport.missingPrerequisites, run.json.missingPrerequisites, '--report 文件与 stdout missingPrerequisites 一致');
}

async function test(id, name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const durationMs = Date.now() - t0;
    results.push({ id, name, pass: true, durationMs, detail: detail === undefined ? null : detail });
    const short = detail && typeof detail === 'object' ? JSON.stringify(detail).slice(0, 260) : '';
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
  for (const db of ALLOWED_DBS) await recreateOwnDb(db);

  try {
    await test('U00', '导出纯函数 checkMigrationPrerequisites 且不破坏既有导出、061 未改', () => {
      for (const k of ['LEDGER_DDL', 'splitSqlStatements', 'listMigrationFiles', 'checkLedgerTamper', 'runMigrations', 'DEFAULT_R05_DIR']) {
        assert(migrateMod[k] !== undefined, `既有导出 ${k} 保持存在`);
      }
      assert(typeof migrateMod.checkMigrationPrerequisites === 'function', '导出纯函数 checkMigrationPrerequisites');

      const p061 = [{ version: '061', name: '061_r05_biz_write_support.sql' }];
      assertEq(migrateMod.checkMigrationPrerequisites([], {}), {
        required: false, ok: true, missingPrerequisites: [], missingLabels: [],
      }, 'pendingAll 为空时不做 061 前置要求');

      const not061 = migrateMod.checkMigrationPrerequisites([{ version: '060', name: '060_r05_migration_run_log.sql' }], {});
      assertEq(not061.ok, true, '仅 060 待执行时不要求 r04 基线');
      assertEq(not061.required, false, '仅 060 时 required=false');

      const byNameOnly = migrateMod.checkMigrationPrerequisites([{ version: 'x', name: '061_custom.sql' }], {});
      assertEq(byNameOnly.required, true, '文件名 061_ 开头也识别');

      const allMissing = migrateMod.checkMigrationPrerequisites(p061, {});
      assertEq(allMissing.ok, false, '空事实下不满足');
      assertEq(allMissing.missingPrerequisites, [
        'public.r04_grid_inspection_records',
        'public.r04_three_violation_records',
        'public.users',
        'public.employee',
      ], '表缺失时不重复报告列缺失');

      const fullFacts = {
        'public.r04_grid_inspection_records': true,
        'public.r04_three_violation_records': true,
        'public.r04_three_violation_records.review_status': true,
        'public.users': true,
        'public.employee': true,
      };
      assertEq(migrateMod.checkMigrationPrerequisites(p061, fullFacts).ok, true, '事实齐全时 ok=true');

      const onlyColMissing = migrateMod.checkMigrationPrerequisites(p061, {
        ...fullFacts,
        'public.r04_three_violation_records.review_status': false,
      });
      assertEq(onlyColMissing.missingPrerequisites, ['public.r04_three_violation_records.review_status'], '仅缺列时精确返回该列');
      return { exportedOk: true };
    });

    await test('C01', '用例1A：完全空库 execute --with-base 拒绝且无半迁移写入', async () => {
      await recreateOwnDb(DB_PRECHECK);
      const run = runMigrateCli(DB_PRECHECK, ['--with-base'], 'c01a-empty-exec');
      assertBaselinePrereqReport(run, {
        expectedMode: 'execute',
        expectedMissing: ['public.r04_grid_inspection_records', 'public.r04_three_violation_records'],
      });
      const c = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'schema_migrations 未创建');
        assertEq(await regclassOrNull(c, 'public.training_activity_records'), null, 'training_activity_records（001）未创建');
        assertEq(await regclassOrNull(c, 'public.r05_migration_run_log'), null, 'r05_migration_run_log（060）未创建');
        assertEq(await regclassOrNull(c, 'public.r04_biz_review_audit'), null, 'r04_biz_review_audit（061）未创建');
        assertEq(await publicTableNames(c), [], 'public 下仍然零表');
      } finally { await c.end(); }
      return { exitCode: run.code, code: run.json.code, publicTables: [], schemaMigrationsCreated: false };
    });

    await test('C01b', '用例1B：仅 users/employee 最小桩表空库 execute --with-base 拒绝且无半迁移写入', async () => {
      await recreateOwnDb(DB_PRECHECK);
      const c = await connectTestDb(DB_PRECHECK);
      try {
        await createIdentityStubs(c);
      } finally { await c.end(); }
      const run = runMigrateCli(DB_PRECHECK, ['--with-base'], 'c01b-identity-only-exec');
      assertBaselinePrereqReport(run, {
        expectedMode: 'execute',
        expectedMissing: ['public.r04_grid_inspection_records', 'public.r04_three_violation_records'],
        expectExactMissing: true,
      });
      const c2 = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await regclassOrNull(c2, 'public.schema_migrations'), null, 'schema_migrations 未创建');
        assertEq(await regclassOrNull(c2, 'public.training_activity_records'), null, 'training_activity_records 未创建');
        assertEq(await publicTableNames(c2), ['employee', 'users'], '库内仅保留桩表，零新增');
      } finally { await c2.end(); }
      return { exitCode: run.code, code: run.json.code, tables: ['employee', 'users'] };
    });

    await test('C02', '用例2：dry-run 同样检出缺失并 exit 1 且库内零表新增', async () => {
      await recreateOwnDb(DB_PRECHECK);
      const run1 = runMigrateCli(DB_PRECHECK, ['--with-base', '--dry-run'], 'c02a-empty-dry');
      assertBaselinePrereqReport(run1, {
        expectedMode: 'dry-run',
        expectedMissing: ['public.r04_grid_inspection_records', 'public.r04_three_violation_records'],
      });

      const c = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await publicTableNames(c), [], 'dry-run 后 public 仍零表');
        await createIdentityStubs(c);
      } finally { await c.end(); }

      const run2 = runMigrateCli(DB_PRECHECK, ['--with-base', '--dry-run'], 'c02b-identity-dry');
      assertBaselinePrereqReport(run2, {
        expectedMode: 'dry-run',
        expectedMissing: ['public.r04_grid_inspection_records', 'public.r04_three_violation_records'],
        expectExactMissing: true,
      });
      const c2 = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await publicTableNames(c2), ['employee', 'users'], 'dry-run 后仍只有桩表');
        assertEq(await regclassOrNull(c2, 'public.schema_migrations'), null, 'schema_migrations 未创建');
      } finally { await c2.end(); }
      return { emptyDryExit: run1.code, stubDryExit: run2.code, zeroTablesAdded: true };
    });

    await test('C03', '用例3：部分 r04 基线缺失时精确报告缺失表/列且不执行任何迁移', async () => {
      // 3a：缺 r04_three_violation_records 整表
      await recreateOwnDb(DB_PRECHECK);
      let c = await connectTestDb(DB_PRECHECK);
      try {
        await createIdentityStubs(c);
        await createGirStub(c);
      } finally { await c.end(); }

      const runA = runMigrateCli(DB_PRECHECK, ['--with-base'], 'c03a-missing-tv-table');
      assertBaselinePrereqReport(runA, {
        expectedMode: 'execute',
        expectedMissing: ['public.r04_three_violation_records'],
        expectExactMissing: true,
      });
      assert(runA.json.error.includes('public.r04_three_violation_records'), '中文消息列出缺失表名');

      c = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await publicTableNames(c), ['employee', 'r04_grid_inspection_records', 'users'], '未执行 001/060/061 或建账本');
        assertEq(await columnExists(c, 'r04_grid_inspection_records', 'review_status'), false, '061 未给 gir 添加 review_status 列');
      } finally { await c.end(); }

      // 3b：r04_three_violation_records 存在但缺 review_status 列
      await recreateOwnDb(DB_PRECHECK);
      c = await connectTestDb(DB_PRECHECK);
      try {
        await createIdentityStubs(c);
        await createGirStub(c);
        await createTvStub(c, { withReviewStatus: false });
      } finally { await c.end(); }

      const runB = runMigrateCli(DB_PRECHECK, ['--with-base'], 'c03b-missing-review-status');
      assertBaselinePrereqReport(runB, {
        expectedMode: 'execute',
        expectedMissing: ['public.r04_three_violation_records.review_status'],
        expectExactMissing: true,
      });
      assert(runB.json.error.includes('review_status'), '中文消息列出缺失列名');

      const runBDry = runMigrateCli(DB_PRECHECK, ['--with-base', '--dry-run'], 'c03b-missing-review-status-dry');
      assertBaselinePrereqReport(runBDry, {
        expectedMode: 'dry-run',
        expectedMissing: ['public.r04_three_violation_records.review_status'],
        expectExactMissing: true,
      });

      c = await connectTestDb(DB_PRECHECK);
      try {
        assertEq(await publicTableNames(c), ['employee', 'r04_grid_inspection_records', 'r04_three_violation_records', 'users'], '库内零新表');
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'schema_migrations 未创建');
        assertEq(await columnExists(c, 'r04_three_violation_records', 'review_status'), false, 'review_status 仍未添加');
        assertEq(await columnExists(c, 'r04_three_violation_records', 'created_by_user_id'), false, '061 未添加任何列');
      } finally { await c.end(); }

      return {
        missingTableExact: runA.json.missingPrerequisites,
        missingColumnExact: runB.json.missingPrerequisites,
        zeroMutation: true,
      };
    });

    await test('C04', '用例4（正向对照）：基线齐全时 001/060/061 真实执行、幂等重跑、append-only trigger 生效', async () => {
      await recreateOwnDb(DB_FULL);
      let c = await connectTestDb(DB_FULL);
      try {
        await createIdentityStubs(c);
        await createGirStub(c);
        await createTvStub(c, { withReviewStatus: true });
      } finally { await c.end(); }

      // 正向 dry-run：前置满足，允许 dry-run 成功且不写入
      const dryOk = runMigrateCli(DB_FULL, ['--with-base', '--dry-run'], 'c04-dry-before');
      assertEq(dryOk.code, 0, `正向 dry-run 应 exit 0: ${dryOk.stdout} ${dryOk.stderr}`);
      assertEq(dryOk.json.ok, true, '正向 dry-run ok');
      assertEq(dryOk.json.pendingCount, 3, '正向 dry-run pendingCount=3');
      assertEq(dryOk.json.mutationPerformed, false, 'dry-run mutationPerformed=false');
      c = await connectTestDb(DB_FULL);
      try {
        assertEq(await regclassOrNull(c, 'public.schema_migrations'), null, 'dry-run 未建 schema_migrations');
      } finally { await c.end(); }

      // 首次 execute
      const up1 = runMigrateCli(DB_FULL, ['--with-base'], 'c04-exec-1');
      assertEq(up1.code, 0, `首次 execute 应成功: ${up1.stdout} ${up1.stderr}`);
      assertEq(up1.json.ok, true, '首次 execute ok=true');
      assertEq(up1.json.appliedCount, 3, '首次 execute appliedCount=3');
      assertEq(up1.json.applied.map((x) => x.version), ['001', '060', '061'], '按 001/060/061 顺序应用');
      assertEq(up1.json.alreadyAppliedCount, 0, '首次 alreadyAppliedCount=0');
      assert(up1.fileReport && up1.fileReport.ok === true && up1.fileReport.appliedCount === 3, '--report 写入成功报告');

      c = await connectTestDb(DB_FULL);
      const ledgerRows1 = (await c.query('SELECT version, name, sha256, applied_at FROM public.schema_migrations ORDER BY version')).rows;
      let updateErr = null;
      let deleteErr = null;
      try {
        assertEq(ledgerRows1.map((r) => r.version), ['001', '060', '061'], '账本记录 001/060/061');
        assert((await regclassOrNull(c, 'public.training_activity_records')) !== null, '001 建 training_activity_records');
        assert((await regclassOrNull(c, 'public.r05_migration_run_log')) !== null, '060 建 r05_migration_run_log');
        assert((await regclassOrNull(c, 'public.r04_biz_review_audit')) !== null, '061 建 r04_biz_review_audit');
        assert((await regclassOrNull(c, 'public.r04_biz_hazard_workflow')) !== null, '061 建 r04_biz_hazard_workflow');
        assert(await columnExists(c, 'r04_grid_inspection_records', 'review_status'), 'gir 已添加 review_status');
        assert(await columnExists(c, 'r04_three_violation_records', 'created_by_user_id'), 'tv 已添加 created_by_user_id');
        assert(await columnExists(c, 'r04_three_violation_records', 'review_status'), 'tv 保留原 review_status');

        // append-only trigger 拒绝 UPDATE（及 DELETE）
        await c.query(`INSERT INTO public.r04_biz_review_audit (biz_type, biz_id, from_status, to_status, comment)
          VALUES ('patrol', 9001, 'pending', 'approved', 'wpb-precheck-test')`);
        try {
          await c.query(`UPDATE public.r04_biz_review_audit SET comment='mutated' WHERE biz_id=9001`);
        } catch (e) { updateErr = e; }
        assert(updateErr !== null, 'UPDATE r04_biz_review_audit 必须被拒绝');
        assert(String(updateErr.message).includes('append-only'), `报错含 append-only: ${updateErr.message}`);

        try {
          await c.query(`DELETE FROM public.r04_biz_review_audit WHERE biz_id=9001`);
        } catch (e) { deleteErr = e; }
        assert(deleteErr !== null, 'DELETE r04_biz_review_audit 必须被拒绝');
        const auditRow = (await c.query('SELECT comment FROM public.r04_biz_review_audit WHERE biz_id=9001')).rows[0];
        assertEq(auditRow.comment, 'wpb-precheck-test', '审计行未被篡改');
      } finally { await c.end(); }

      // 幂等 execute 重跑：pendingAll 为空，不做 061 基线预检
      const observedQueries = [];
      const RealClient = require(path.join(ROOT, 'server/node_modules/pg')).Client;
      class SpyClient extends RealClient {
        query(text, values, cb) {
          observedQueries.push(typeof text === 'string' ? text : (text && text.text) || '');
          return super.query(text, values, cb);
        }
      }
      const env = childEnvFor(DB_FULL);
      const rerunApi = await migrateMod.runMigrations(
        { dbName: DB_FULL, withBase: true, env },
        { Client: SpyClient }
      );
      assertEq(rerunApi.ok, true, 'API 幂等重跑 ok');
      assertEq(rerunApi.appliedCount, 0, 'API 幂等重跑 appliedCount=0');
      assertEq(rerunApi.alreadyAppliedCount, 3, 'API 幂等重跑 alreadyAppliedCount=3');
      const precheckQueries = observedQueries.filter((q) => q.includes('AS gir_table') && q.includes('AS tv_table'));
      assertEq(precheckQueries.length, 0, 'pendingAll 为空（061 已应用）时不执行基线预检查询');

      const up2 = runMigrateCli(DB_FULL, ['--with-base'], 'c04-exec-2-idempotent');
      assertEq(up2.code, 0, `CLI 幂等重跑 exit 0: ${up2.stdout} ${up2.stderr}`);
      assertEq(up2.json.appliedCount, 0, 'CLI 幂等重跑 appliedCount===0');
      assertEq(up2.json.alreadyAppliedCount, 3, 'CLI 幂等重跑 alreadyAppliedCount===3');
      assertEq(up2.json.applied, [], 'CLI 幂等重跑 applied=[]');

      c = await connectTestDb(DB_FULL);
      try {
        const ledgerRows2 = (await c.query('SELECT version, name, sha256, applied_at FROM public.schema_migrations ORDER BY version')).rows;
        assertEq(ledgerRows2.map((r) => [r.version, r.name, r.sha256, String(r.applied_at)]),
          ledgerRows1.map((r) => [r.version, r.name, r.sha256, String(r.applied_at)]), '账本 3 行及 applied_at 完全未变');
      } finally { await c.end(); }

      const dryAfter = runMigrateCli(DB_FULL, ['--with-base', '--dry-run'], 'c04-dry-after');
      assertEq(dryAfter.code, 0, '061 已应用后 dry-run 幂等通过');
      assertEq(dryAfter.json.pendingCount, 0, '061 已应用后 dry-run pendingCount=0');
      assertEq(dryAfter.json.alreadyAppliedCount, 3, '061 已应用后 dry-run alreadyAppliedCount=3');

      return {
        firstApplied: ['001', '060', '061'],
        idempotentAppliedCount: up2.json.appliedCount,
        idempotentAlreadyAppliedCount: up2.json.alreadyAppliedCount,
        precheckSkippedWhenPendingEmpty: true,
        appendOnlyUpdateRejected: updateErr.message,
        appendOnlyDeleteRejected: deleteErr.message,
      };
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
      suite: 'test-r06-wpb-migration-precheck',
      branch: 'fix/r06-wpb',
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

main().catch((e) => {
  console.error('FATAL:', e && e.stack ? e.stack : e);
  process.exit(2);
});
