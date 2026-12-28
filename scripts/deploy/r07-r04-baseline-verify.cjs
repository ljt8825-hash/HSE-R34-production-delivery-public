#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-A：R04 基线迁移执行后只读校验脚本。
 *
 * 校验内容（全部在 `BEGIN READ ONLY` 事务内只执行只读查询）：
 *   1. 迁移文件与契约：059 基线文件、001/060/061 受保护文件 SHA256 未被改动，契约哈希一致；
 *   2. schema_migrations 账本：期望版本（默认 001,059,060,061）均已入账，且账本 sha256 与当前文件一致；
 *   3. 身份前置表 public.users(id)/public.employee(id) 存在且类型合法；
 *   4. 契约中的 r04 基线四表：存在、列清单/类型/长度/可空性逐列匹配、约束与索引名集合匹配；
 *   5. 060/061 配套对象：r05_migration_run_log、r04_biz_review_audit、r04_biz_hazard_workflow、
 *      r05_biz_review_audit、r05_idempotency_keys、append-only 触发器函数与触发器、001 六张核心表存在；
 *   6. 记录数：输出 r04 基线四表及全库 public 表行数快照；携带 --require-empty-baseline 时要求四表必须为空。
 *
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... \
 *   node scripts/deploy/r07-r04-baseline-verify.cjs --db test_r07_xxx --report verify.json [--require-empty-baseline]
 * 退出码：0 = 全部通过；1 = 校验失败或执行错误。
 */

const fs = require('fs');
const path = require('path');
const safety = require('./lib/db-safety.cjs');

const ROOT = path.resolve(__dirname, '../..');
const CONTRACT_PATH = path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.contract.json');
const MIGRATION_FILES = {
  '001': path.join(ROOT, 'server/db/migrations/001_r03_core_tables.sql'),
  '059': path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.sql'),
  '060': path.join(ROOT, 'server/db/migrations/r05/060_r05_migration_run_log.sql'),
  '061': path.join(ROOT, 'server/db/migrations/r05/061_r05_biz_write_support.sql'),
};

const EXPECTED_061_TABLES = [
  'r04_biz_review_audit',
  'r04_biz_hazard_workflow',
  'r05_biz_review_audit',
  'r05_idempotency_keys',
];
const EXPECTED_060_TABLES = ['r05_migration_run_log'];
const EXPECTED_001_TABLES = [
  'training_activity_records',
  'employee_induction_records',
  'wechat_user_bindings',
  'biz_attachments',
  'pg_sync_outbox',
  'external_record_map',
];
const EXPECTED_061_TRIGGERS = [
  { table: 'r04_biz_review_audit', trigger: 'trg_r04_biz_review_audit_no_update_delete' },
  { table: 'r04_biz_review_audit', trigger: 'trg_r04_biz_review_audit_no_truncate' },
];

function loadContract() {
  return JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
}

function makeCheck(id, name, ok, detail) {
  return { id, name, ok: Boolean(ok), detail: detail === undefined ? null : detail };
}

function normalizeColumns(rows) {
  return rows.map((r) => ({
    name: r.column_name,
    dataType: r.data_type,
    maxLength: r.character_maximum_length === null ? null : Number(r.character_maximum_length),
    nullable: r.is_nullable === 'YES',
  }));
}

async function runVerify(opts = {}) {
  const started = Date.now();
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db || env.DB_NAME || env.MIGRATION_DB_NAME;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName !== undefined ? opts.confirmProdDbName : env.CONFIRM_PROD_DB_NAME,
    env,
  };
  safety.assertSafeTargetDatabase(dbName, gateOpts);
  const pgEnv = safety.resolvePgEnv(env, { ...opts, ...gateOpts, database: dbName });
  const Client = safety.requirePg().Client;
  const client = new Client({
    host: pgEnv.host,
    port: pgEnv.port,
    database: pgEnv.database,
    user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r07-r04-baseline-verify',
  });

  const contract = loadContract();
  const expectedVersions = opts.expectedVersions || contract.expectedLedgerVersions;
  const checks = [];
  const tableSnapshots = {};
  let ledgerRows = [];
  let identity = null;

  try {
    await client.connect();
    identity = await safety.assertConnectedDatabase(client, dbName, gateOpts);
    await client.query('BEGIN READ ONLY');

    // 1. 迁移文件与契约哈希
    const fileHashes = {};
    for (const [ver, p] of Object.entries(MIGRATION_FILES)) {
      fileHashes[ver] = fs.existsSync(p) ? safety.sha256File(p) : null;
    }
    checks.push(makeCheck(
      'FILE-059',
      '059 基线文件存在且哈希与契约一致',
      fileHashes['059'] === contract.migration.sha256,
      { actual: fileHashes['059'], expected: contract.migration.sha256 }
    ));
    for (const [ver, meta] of Object.entries(contract.unchangedMigrations)) {
      checks.push(makeCheck(
        `FILE-${ver}-UNCHANGED`,
        `受保护既有迁移 ${ver} 文件未被改动（SHA256 与 R06 基线一致）`,
        fileHashes[ver] === meta.sha256,
        { actual: fileHashes[ver], expected: meta.sha256 }
      ));
    }

    // 2. 账本
    const ledgerReg = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    const ledgerExists = Boolean(ledgerReg.rows[0] && ledgerReg.rows[0].reg);
    if (ledgerExists) {
      ledgerRows = (await client.query(
        'SELECT version, name, sha256, execution_ms, applied_at FROM public.schema_migrations ORDER BY version'
      )).rows;
    }
    const ledgerByVersion = new Map(ledgerRows.map((r) => [String(r.version).trim(), r]));
    for (const ver of expectedVersions) {
      const row = ledgerByVersion.get(ver);
      const expectedSha = ver === '059' ? contract.migration.sha256 : contract.unchangedMigrations[ver] && contract.unchangedMigrations[ver].sha256;
      const ok = Boolean(row) && (!expectedSha || String(row.sha256).trim().toLowerCase() === expectedSha.toLowerCase());
      checks.push(makeCheck(
        `LEDGER-${ver}`,
        `账本 schema_migrations 已入账 ${ver} 且哈希与文件一致`,
        ok,
        row ? { name: row.name, ledgerSha256: String(row.sha256).trim(), expectedSha256: expectedSha || null } : { applied: false }
      ));
    }

    // 3. 身份前置表
    const idRes = await client.query(
      `SELECT table_name, data_type
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('users', 'employee') AND column_name = 'id'`
    );
    const idMap = new Map(idRes.rows.map((r) => [r.table_name, r.data_type]));
    for (const req of contract.identityPrerequisites) {
      const actualType = idMap.get(req.table);
      const ok = typeof actualType === 'string' && req.allowedTypes.includes(actualType);
      checks.push(makeCheck(
        `ID-${req.table}`,
        `BASE 身份表 public.${req.table}(${req.column}) 存在且类型合法`,
        ok,
        { actualType: actualType || null, allowedTypes: req.allowedTypes }
      ));
    }

    // 4. r04 基线四表契约（列/约束/索引/行数）
    for (const [table, spec] of Object.entries(contract.tables)) {
      const regRes = await client.query(`SELECT to_regclass($1) AS reg`, [`public.${table}`]);
      const exists = Boolean(regRes.rows[0] && regRes.rows[0].reg);
      if (!exists) {
        checks.push(makeCheck(`TABLE-${table}`, `${table} 存在`, false, { exists: false }));
        tableSnapshots[table] = { exists: false };
        continue;
      }
      checks.push(makeCheck(`TABLE-${table}`, `${table} 存在`, true, { exists: true }));

      const colsRes = await client.query(
        `SELECT column_name, data_type, character_maximum_length, is_nullable
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table]
      );
      const actualCols = normalizeColumns(colsRes.rows);
      const expectedCols = spec.columns.map((c) => ({ name: c.name, dataType: c.dataType, maxLength: c.maxLength, nullable: c.nullable }));
      const colsOk = JSON.stringify(actualCols) === JSON.stringify(expectedCols);
      checks.push(makeCheck(
        `COLUMNS-${table}`,
        `${table} 列清单/类型/长度/可空性与契约逐列一致`,
        colsOk,
        colsOk ? { columnCount: actualCols.length } : { actual: actualCols, expected: expectedCols }
      ));

      const conRes = await client.query(
        `SELECT conname, contype FROM pg_constraint WHERE conrelid = $1::regclass ORDER BY conname`,
        [`public.${table}`]
      );
      const actualCons = conRes.rows.map((r) => ({ name: r.conname, type: r.contype }));
      const expectedCons = spec.constraints.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const consOk = JSON.stringify(actualCons) === JSON.stringify(expectedCons);
      checks.push(makeCheck(
        `CONSTRAINTS-${table}`,
        `${table} 约束名与类型集合与契约一致`,
        consOk,
        consOk ? { constraintCount: actualCons.length } : { actual: actualCons, expected: expectedCons }
      ));

      const idxRes = await client.query(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1 ORDER BY indexname`,
        [table]
      );
      const actualIdx = idxRes.rows.map((r) => r.indexname);
      const expectedIdx = spec.indexes.slice().sort();
      const idxOk = JSON.stringify(actualIdx) === JSON.stringify(expectedIdx);
      checks.push(makeCheck(
        `INDEXES-${table}`,
        `${table} 索引名集合与契约一致`,
        idxOk,
        idxOk ? { indexCount: actualIdx.length } : { actual: actualIdx, expected: expectedIdx }
      ));

      const rc = await client.query(`SELECT count(*)::bigint AS n FROM public.${safety.quoteIdent(table)}`);
      const rowCount = Number(rc.rows[0].n);
      tableSnapshots[table] = {
        exists: true,
        rowCount,
        columns: actualCols,
        constraints: actualCons,
        indexes: actualIdx,
      };
      if (opts.requireEmptyBaseline) {
        checks.push(makeCheck(
          `EMPTY-${table}`,
          `${table} 为新建空表（0 行业务数据，未自行补造数据）`,
          rowCount === 0,
          { rowCount }
        ));
      }
    }

    // 5. 060/061/001 配套对象存在性（证明 001→059→060→061 全链可落地）
    const tablesRes = await client.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`);
    const allTables = tablesRes.rows.map((r) => r.tablename);
    const checkTables = [...EXPECTED_001_TABLES, ...EXPECTED_060_TABLES, ...EXPECTED_061_TABLES];
    const missingTables = checkTables.filter((t) => !allTables.includes(t));
    checks.push(makeCheck(
      'SUPPORT-TABLES',
      '001/060/061 配套表全部存在',
      missingTables.length === 0,
      { expected: checkTables, missing: missingTables }
    ));

    const fnRes = await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'r05_reject_biz_audit_mutation'
       ) AS ok`
    );
    checks.push(makeCheck('SUPPORT-FUNCTION', '061 append-only 触发器函数 r05_reject_biz_audit_mutation 存在', fnRes.rows[0].ok === true, null));

    const trgRes = await client.query(
      `SELECT c.relname AS tablename, t.tgname AS trgname
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal`
    );
    for (const exp of EXPECTED_061_TRIGGERS) {
      const ok = trgRes.rows.some((r) => r.tablename === exp.table && r.trgname === exp.trigger);
      checks.push(makeCheck(`TRIGGER-${exp.trigger}`, `触发器 ${exp.trigger} 存在于 ${exp.table}`, ok, null));
    }

    await client.query('ROLLBACK');
    const ok = checks.every((c) => c.ok);
    const baselineRowCounts = {};
    for (const t of Object.keys(contract.tables)) {
      baselineRowCounts[t] = tableSnapshots[t] && tableSnapshots[t].exists ? tableSnapshots[t].rowCount : null;
    }
    return {
      ok,
      mode: 'verify',
      database: dbName,
      user: identity.db_user,
      expectedLedgerVersions: expectedVersions,
      ledger: {
        exists: ledgerExists,
        rows: ledgerRows.map((r) => ({ version: r.version, name: r.name, sha256: String(r.sha256).trim(), execution_ms: r.execution_ms })),
      },
      fileHashes,
      checks,
      baselineRowCounts,
      publicTableCount: allTables.length,
      publicTables: allTables,
      tables: tableSnapshots,
      requireEmptyBaseline: Boolean(opts.requireEmptyBaseline),
      contractVersion: contract.contractVersion,
      mutationPerformed: false,
      startedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started,
    };
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const a = safety.parseCliArgs();
  const opts = {
    dbName: a.db || (typeof a.database === 'string' ? a.database : undefined),
    host: a.host,
    port: a.port,
    user: a.user,
    allowProduction: Boolean(a['allow-production']),
    confirmProdDbName: a['confirm-prod-db-name'] || process.env.CONFIRM_PROD_DB_NAME,
    report: a.report,
    requireEmptyBaseline: Boolean(a['require-empty-baseline']),
    expectedVersions: a['expected-versions'] ? String(a['expected-versions']).split(',').map((s) => s.trim()).filter(Boolean) : undefined,
  };
  try {
    const result = await runVerify(opts);
    if (opts.report) safety.writeJsonFile(opts.report, result);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    const out = {
      ok: false,
      mode: 'verify',
      database: opts.dbName || null,
      code: err.code || 'VERIFY_ERROR',
      error: safety.redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      mutationPerformed: false,
    };
    if (opts.report) safety.writeJsonFile(opts.report, out);
    console.log(JSON.stringify(out, null, 2));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { runVerify, CONTRACT_PATH };
