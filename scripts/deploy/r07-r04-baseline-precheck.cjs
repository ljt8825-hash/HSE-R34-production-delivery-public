#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-A：R04 基线迁移执行前只读检查脚本。
 *
 * 用途：DBA 在执行 `db-migrate.cjs --with-base --with-r04-baseline` 之前运行，确认：
 *   1. 目标库满足 db-safety 门禁（默认仅 test_ 前缀；生产需 --allow-production + CONFIRM_PROD_DB_NAME）；
 *   2. BASE 身份表 public.users(id) / public.employee(id) 已存在；
 *   3. 已存在的 r04 基线表（如有）结构可兼容，缺失必填基线列时 fail-closed；
 *   4. schema_migrations 账本现状与 059 账本哈希（如已入账）无篡改；
 *   5. 受控基线文件 059 存在且计划顺序为 059 先于 060/061。
 *
 * 只读约束：全程在 `BEGIN READ ONLY` 事务内只执行 SELECT，不创建/修改任何对象与账本，不灌入任何数据。
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... \
 *   node scripts/deploy/r07-r04-baseline-precheck.cjs --db test_r07_xxx --report precheck.json
 * 退出码：0 = 全部检查通过；1 = 存在阻断项或执行错误。
 */

const fs = require('fs');
const path = require('path');
const safety = require('./lib/db-safety.cjs');
const migrateMod = require('./db-migrate.cjs');

const ROOT = path.resolve(__dirname, '../..');
const CONTRACT_PATH = path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.contract.json');
const BASELINE_FILE = path.join(ROOT, 'server/db/migrations/r07/059_r07_r04_baseline.sql');

function loadContract() {
  return JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
}

function makeCheck(id, name, ok, detail) {
  return { id, name, ok: Boolean(ok), detail: detail === undefined ? null : detail };
}

async function runPrecheck(opts = {}) {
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
    application_name: 'r07-r04-baseline-precheck',
  });

  const contract = loadContract();
  const checks = [];
  let ledger = { exists: false, rows: [] };
  let existingTables = {};
  let plan = null;

  try {
    await client.connect();
    const identity = await safety.assertConnectedDatabase(client, dbName, gateOpts);
    await client.query('BEGIN READ ONLY');

    // 1. BASE 身份表前置
    const idRes = await client.query(
      `SELECT table_name, column_name, data_type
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
        { table: `public.${req.table}`, column: req.column, allowedTypes: req.allowedTypes, actualType: actualType || null }
      ));
    }

    // 2. 受控基线文件存在性
    const fileExists = fs.existsSync(BASELINE_FILE);
    const fileSha = fileExists ? safety.sha256File(BASELINE_FILE) : null;
    checks.push(makeCheck(
      'FILE-059',
      '受控 R04 基线迁移文件 059_r07_r04_baseline.sql 存在且哈希与契约一致',
      fileExists && fileSha === contract.migration.sha256,
      { file: path.relative(ROOT, BASELINE_FILE).replace(/\\/g, '/'), sha256: fileSha, expectedSha256: contract.migration.sha256 }
    ));

    // 3. 账本现状与 059 哈希校验（只读）
    const ledgerReg = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    if (ledgerReg.rows[0] && ledgerReg.rows[0].reg) {
      const rows = (await client.query(
        'SELECT version, name, sha256, execution_ms, applied_at FROM public.schema_migrations ORDER BY version'
      )).rows;
      ledger = { exists: true, rows };
    }
    const ledgerByVersion = new Map(ledger.rows.map((r) => [String(r.version).trim(), r]));
    const ledger059 = ledgerByVersion.get(contract.migration.version);
    const ledger059Ok = !ledger059 || String(ledger059.sha256).trim().toLowerCase() === String(contract.migration.sha256).toLowerCase();
    checks.push(makeCheck(
      'LEDGER-059',
      'schema_migrations 中 059（如已入账）哈希与当前基线文件一致（防篡改）',
      ledger059Ok,
      ledger059 ? { version: ledger059.version, name: ledger059.name, ledgerSha256: String(ledger059.sha256).trim(), fileSha256: fileSha } : { applied: false }
    ));
    // 060/061 如已入账且当前文件存在，同时核对其账本哈希（不改动它们）
    for (const [ver, meta] of Object.entries(contract.unchangedMigrations)) {
      const row = ledgerByVersion.get(ver);
      if (!row) continue;
      const ok = String(row.sha256).trim().toLowerCase() === meta.sha256.toLowerCase();
      checks.push(makeCheck(
        `LEDGER-${ver}`,
        `既有迁移 ${ver} 账本哈希与受保护文件哈希一致`,
        ok,
        { version: ver, ledgerSha256: String(row.sha256).trim(), protectedSha256: meta.sha256 }
      ));
    }

    // 4. 已存在的 r04 基线表兼容性（只读列检查 + 行数报告）
    const tableNames = Object.keys(migrateMod.R04_BASELINE_TABLE_COLUMNS);
    const colRes = await client.query(
      `SELECT table_name, column_name, data_type, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])
        ORDER BY table_name, ordinal_position`,
      [tableNames]
    );
    const colsByTable = {};
    for (const row of colRes.rows) {
      if (!colsByTable[row.table_name]) colsByTable[row.table_name] = [];
      colsByTable[row.table_name].push(row.column_name);
    }
    for (const table of tableNames) {
      if (!colsByTable[table]) {
        existingTables[table] = { exists: false, columns: [], rowCount: null };
        continue;
      }
      const rc = await client.query(`SELECT count(*)::bigint AS n FROM public.${safety.quoteIdent(table)}`);
      existingTables[table] = { exists: true, columns: colsByTable[table], rowCount: Number(rc.rows[0].n) };
    }
    const compat = migrateMod.checkExistingR04BaselineTableCompatibility(colsByTable);
    checks.push(makeCheck(
      'R04-COMPAT',
      '已存在的 r04 基线表列结构可兼容（缺失基线必需列则阻断）',
      compat.ok,
      { conflicts: compat.conflicts }
    ));

    // 5. 推荐执行计划与顺序（只读，不执行迁移）
    const listed = migrateMod.listMigrationFiles({ withBase: true, withR04Baseline: true });
    const selected = listed.migrations.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256 }));
    const pending = selected.filter((m) => !ledgerByVersion.has(m.version));
    const alreadyApplied = selected.filter((m) => ledgerByVersion.has(m.version));
    const idx059 = selected.findIndex((m) => m.version === '059');
    const idx060 = selected.findIndex((m) => m.version === '060');
    const idx061 = selected.findIndex((m) => m.version === '061');
    const orderOk = idx059 !== -1 && (idx060 === -1 || idx059 < idx060) && (idx061 === -1 || idx059 < idx061);
    checks.push(makeCheck('PLAN-ORDER', '受控计划包含 059 且顺序先于 060/061', orderOk, { selected: selected.map((m) => m.version) }));

    plan = {
      recommendedDryRunCommand: `node scripts/deploy/db-migrate.cjs --db ${dbName} --with-base --with-r04-baseline --dry-run`,
      recommendedExecuteCommand: `node scripts/deploy/db-migrate.cjs --db ${dbName} --with-base --with-r04-baseline --report <report.json>`,
      selectedCount: selected.length,
      selected,
      pending,
      pendingVersions: pending.map((m) => m.version),
      alreadyApplied: alreadyApplied.map((m) => m.version),
    };

    await client.query('ROLLBACK');
    const ok = checks.every((c) => c.ok);
    return {
      ok,
      mode: 'precheck',
      database: dbName,
      user: identity.db_user,
      baseIdentityOk: checks.filter((c) => c.id.startsWith('ID-')).every((c) => c.ok),
      checks,
      ledger: { exists: ledger.exists, rows: ledger.rows.map((r) => ({ version: r.version, name: r.name, sha256: String(r.sha256).trim(), execution_ms: r.execution_ms })) },
      existingR04Tables: existingTables,
      plan,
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
  };
  try {
    const result = await runPrecheck(opts);
    if (opts.report) safety.writeJsonFile(opts.report, result);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    const out = {
      ok: false,
      mode: 'precheck',
      database: opts.dbName || null,
      code: err.code || 'PRECHECK_ERROR',
      error: safety.redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      mutationPerformed: false,
    };
    if (opts.report) safety.writeJsonFile(opts.report, out);
    console.log(JSON.stringify(out, null, 2));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { runPrecheck, CONTRACT_PATH, BASELINE_FILE };
