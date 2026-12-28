#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 数据库迁移执行器（复用 public.schema_migrations 账本约定）。
 *
 * 账本约定（与 server/db/migrations/run-migrations.cjs 一致）：
 *   version = 文件名前 3 位数字（如 060），name = 文件名（如 060_r05_migration_run_log.sql），
 *   sha256 = SQL 文件 SHA256，execution_ms = 执行毫秒数，applied_at 默认 now()。
 *
 * 用法（密码仅经环境变量 DB_PASSWORD / PGPASSWORD 传入，绝不放在命令行）：
 *   环境：DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... DB_NAME=test_xxx
 *   node scripts/deploy/db-migrate.cjs --db test_xxx --dry-run
 *   node scripts/deploy/db-migrate.cjs --db test_xxx
 *   node scripts/deploy/db-migrate.cjs --db test_xxx --dir <dir> --files a.sql,b.sql --with-base \
 *     --snapshot-before before.json --snapshot-after after.json --report report.json
 *   R07 WP-A（受控 R04 基线，版本 059）：
 *   node scripts/deploy/db-migrate.cjs --db test_xxx --with-base --with-r04-baseline --dry-run|--report <file>
 *   说明：--with-r04-baseline 会把 server/db/migrations/r07/*.sql 并入待选迁移并按版本号排序（059 先于 060/061）；
 *         默认不带该参数时行为与 R05/R06 完全一致（空库仍被基线前置预检以 MIGRATION_BASELINE_PREREQUISITE_MISSING 拒绝）。
 */

const fs = require('fs');
const path = require('path');
const {
  assertSafeTargetDatabase,
  resolvePgEnv,
  requirePg,
  assertConnectedDatabase,
  sha256File,
  parseCliArgs,
  writeJsonFile,
  redactSecrets,
  MIGRATION_ADVISORY_LOCK_KEY,
} = require('./lib/db-safety.cjs');
const { collectSnapshot } = require('./lib/db-snapshot.cjs');

const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_R05_DIR = path.join(ROOT, 'server/db/migrations/r05');
const DEFAULT_R07_BASELINE_DIR = path.join(ROOT, 'server/db/migrations/r07');
const BASE_R03_FILE = path.join(ROOT, 'server/db/migrations/001_r03_core_tables.sql');

const LEDGER_DDL = `
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version      varchar(64) PRIMARY KEY,
  name         varchar(255) NOT NULL,
  sha256       char(64) NOT NULL,
  execution_ms integer NOT NULL DEFAULT 0,
  applied_at   timestamptz NOT NULL DEFAULT now()
)`;

/**
 * 轻量 SQL 语句分割（仅用于 dry-run statementCount 报告）：
 * 正确处理单引号、双引号、行注释、嵌套块注释、$tag$ 美元引号函数体；实际执行仍整文件交 pg 在事务中运行。
 */
function splitSqlStatements(sql) {
  const s = String(sql);
  const out = [];
  let buf = '';
  let hasToken = false;
  let i = 0;
  let state = 'normal';
  let dollarTag = '';
  let blockDepth = 0;

  const flush = () => {
    if (hasToken && buf.trim()) out.push(buf.trim());
    buf = '';
    hasToken = false;
  };

  while (i < s.length) {
    const ch = s[i];
    const next = s[i + 1];

    if (state === 'line_comment') {
      if (ch === '\n') { state = 'normal'; buf += '\n'; }
      i++;
      continue;
    }
    if (state === 'block_comment') {
      if (ch === '/' && next === '*') { blockDepth++; i += 2; continue; }
      if (ch === '*' && next === '/') {
        blockDepth--;
        i += 2;
        if (blockDepth <= 0) { state = 'normal'; blockDepth = 0; buf += ' '; }
        continue;
      }
      i++;
      continue;
    }
    if (state === 'single') {
      buf += ch;
      if (ch === '\\' && i + 1 < s.length) { buf += s[i + 1]; i += 2; continue; }
      if (ch === "'") {
        if (next === "'") { buf += next; i += 2; continue; }
        state = 'normal';
      }
      i++;
      continue;
    }
    if (state === 'double') {
      buf += ch;
      if (ch === '"') {
        if (next === '"') { buf += next; i += 2; continue; }
        state = 'normal';
      }
      i++;
      continue;
    }
    if (state === 'dollar') {
      if (ch === '$' && s.startsWith(dollarTag, i)) {
        buf += dollarTag;
        i += dollarTag.length;
        state = 'normal';
        continue;
      }
      buf += ch;
      i++;
      continue;
    }

    // normal
    if (ch === '-' && next === '-') { state = 'line_comment'; i += 2; continue; }
    if (ch === '/' && next === '*') { state = 'block_comment'; blockDepth = 1; i += 2; continue; }
    if (ch === "'") { state = 'single'; buf += ch; hasToken = true; i++; continue; }
    if (ch === '"') { state = 'double'; buf += ch; hasToken = true; i++; continue; }
    if (ch === '$') {
      const m = s.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (m) { state = 'dollar'; dollarTag = m[0]; buf += dollarTag; hasToken = true; i += dollarTag.length; continue; }
    }
    if (ch === ';') { flush(); i++; continue; }
    buf += ch;
    if (!/\s/.test(ch)) hasToken = true;
    i++;
  }
  flush();
  return out;
}

function toFileList(input) {
  if (!input) return null;
  const arr = Array.isArray(input) ? input : [input];
  return arr.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
}

function buildMigrationEntry(filePath) {
  const name = path.basename(filePath);
  if (!name.endsWith('.sql')) throw new Error(`迁移文件必须为 .sql: ${name}`);
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`迁移路径不是文件: ${filePath}`);
  const m = name.match(/^(\d{3})_/);
  const version = m ? m[1] : name.slice(0, -4);
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(version)) {
    throw new Error(`无法从文件名推导合法账本 version（<=64 字符）: ${name}`);
  }
  if (name.length > 255) throw new Error(`迁移文件名超过 255 字符（schema_migrations.name varchar(255)）: ${name}`);
  const sql = fs.readFileSync(filePath, 'utf8');
  return {
    version,
    name,
    filename: filePath,
    sql,
    sha256: sha256File(filePath),
    statementCount: splitSqlStatements(sql).length,
  };
}

function listMigrationFiles({ dir, files, withBase, includeR03Base, withR04Baseline } = {}) {
  const targetDir = dir ? path.resolve(dir) : DEFAULT_R05_DIR;
  const explicit = toFileList(files);
  let paths = [];
  let directoryExists = fs.existsSync(targetDir);

  if (explicit) {
    for (const f of explicit) {
      const candidates = [path.resolve(f), path.resolve(targetDir, f)];
      const found = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (!found) {
        const err = new Error(`未找到指定迁移文件: ${f}`);
        err.code = 'MIGRATION_FILE_NOT_FOUND';
        throw err;
      }
      paths.push(found);
    }
  } else if (directoryExists) {
    paths = fs.readdirSync(targetDir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.sql'))
      .map((d) => path.join(targetDir, d.name));
  }

  if (withBase || includeR03Base) {
    const localBase = path.join(targetDir, '001_r03_core_tables.sql');
    const basePath = fs.existsSync(localBase) ? localBase : BASE_R03_FILE;
    if (!fs.existsSync(basePath)) {
      const err = new Error(`--with-base 指定了基础迁移但未找到 001_r03_core_tables.sql: ${basePath}`);
      err.code = 'MIGRATION_FILE_NOT_FOUND';
      throw err;
    }
    if (!paths.some((p) => path.resolve(p) === path.resolve(basePath))) paths.push(basePath);
  }

  if (withR04Baseline) {
    if (!fs.existsSync(DEFAULT_R07_BASELINE_DIR)) {
      const err = new Error(`--with-r04-baseline 指定的 R04 基线迁移目录不存在: ${DEFAULT_R07_BASELINE_DIR}`);
      err.code = 'MIGRATION_R04_BASELINE_MISSING';
      throw err;
    }
    const baselinePaths = fs.readdirSync(DEFAULT_R07_BASELINE_DIR, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.sql'))
      .map((d) => path.join(DEFAULT_R07_BASELINE_DIR, d.name));
    if (baselinePaths.length === 0) {
      const err = new Error(`--with-r04-baseline 指定的 R04 基线迁移目录内没有 .sql 文件: ${DEFAULT_R07_BASELINE_DIR}`);
      err.code = 'MIGRATION_R04_BASELINE_MISSING';
      throw err;
    }
    for (const bp of baselinePaths) {
      if (!paths.some((p) => path.resolve(p) === path.resolve(bp))) paths.push(bp);
    }
  }

  paths.sort((a, b) => {
    const na = path.basename(a);
    const nb = path.basename(b);
    return na < nb ? -1 : na > nb ? 1 : 0;
  });

  const list = paths.map(buildMigrationEntry);
  const seen = new Map();
  for (const m of list) {
    if (seen.has(m.version)) {
      const err = new Error(`迁移版本号冲突: ${m.version} 同时出现在 ${seen.get(m.version)} 与 ${m.name}`);
      err.code = 'MIGRATION_DUPLICATE_VERSION';
      throw err;
    }
    seen.set(m.version, m.name);
  }
  return { dir: targetDir, directoryExists, migrations: list };
}

function checkLedgerTamper(appliedRows, migrations) {
  const byVersion = new Map();
  for (const r of appliedRows || []) {
    byVersion.set(String(r.version).trim(), {
      version: String(r.version).trim(),
      name: r.name,
      sha256: String(r.sha256 || '').trim().toLowerCase(),
    });
  }
  for (const m of migrations) {
    const row = byVersion.get(m.version);
    if (!row) continue;
    if (row.sha256 !== m.sha256.toLowerCase()) {
      const err = new Error(
        `已应用迁移 ${m.version} (${row.name}) 的文件 SHA256 与 schema_migrations 账本不一致（疑似篡改/文件被改写），拒绝执行`
      );
      err.code = 'MIGRATION_TAMPERED';
      err.migration = { version: m.version, name: m.name, ledgerSha256: row.sha256, fileSha256: m.sha256 };
      throw err;
    }
    if (row.name !== m.name) {
      const err = new Error(
        `账本版本 ${m.version} 记录的文件名为 ${row.name}，但当前同名版本文件名为 ${m.name}，拒绝静默替换`
      );
      err.code = 'MIGRATION_VERSION_CONFLICT';
      throw err;
    }
  }
  return byVersion;
}

async function readLedger(client) {
  const r = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
  const exists = Boolean(r.rows[0] && r.rows[0].reg);
  if (!exists) return { exists: false, rows: [] };
  const rows = (await client.query('SELECT version, name, sha256, execution_ms, applied_at FROM public.schema_migrations ORDER BY version')).rows;
  return { exists: true, rows };
}

async function runLogTableExists(client) {
  const r = await client.query(`SELECT to_regclass('public.r05_migration_run_log') AS reg`);
  return Boolean(r.rows[0] && r.rows[0].reg);
}

const R04_BASELINE_PREREQUISITE_ITEMS = [
  { key: 'public.r04_grid_inspection_records', label: '表 public.r04_grid_inspection_records' },
  { key: 'public.r04_three_violation_records', label: '表 public.r04_three_violation_records' },
  {
    key: 'public.r04_three_violation_records.review_status',
    label: '列 public.r04_three_violation_records.review_status',
    tableKey: 'public.r04_three_violation_records',
  },
  { key: 'public.users', label: '表 public.users' },
  { key: 'public.employee', label: '表 public.employee' },
];

function isR05BizWriteMigration(m) {
  if (!m) return false;
  if (String(m.version) === '061') return true;
  const base = m.name ? String(m.name) : (m.filename ? path.basename(String(m.filename)) : '');
  return base.startsWith('061_');
}

// R07 WP-A：受控 R04 基线迁移（版本 059）；当其处于 pending 时，r04 四表将由本迁移创建，
// 但仍必须要求 BASE 既有身份表 users/employee 先行存在（001/059/061 的 FK 依赖）。
const R04_BASELINE_IDENTITY_PREREQUISITE_ITEMS = [
  { key: 'public.users', label: '表 public.users' },
  { key: 'public.employee', label: '表 public.employee' },
];

// R04 基线四表的“061 之前”必需列（用于 059 pending 时对既有表做只读兼容性检查；全部为基线自身应创建的列）
const R04_BASELINE_TABLE_COLUMNS = {
  r04_grid_inspection_records: [
    'id', 'client_request_id', 'township_code', 'inspector_employee_id', 'inspected_at', 'content', 'created_at',
  ],
  r04_three_violation_records: [
    'id', 'client_request_id', 'township_code', 'occurred_at', 'driver_id', 'vehicle_id', 'violator_employee_id',
    'review_status', 'created_at',
  ],
  r04_hazard_transition_audit: [
    'id', 'hazard_id', 'seq', 'from_status', 'to_status', 'actor_employee_id', 'comment', 'source', 'at',
  ],
  r04_induction_records: [
    'id', 'biz_uuid', 'client_request_id', 'employee_id', 'user_id', 'township_code', 'hired_at',
    'approval_status', 'education_version', 'approved_by', 'approved_at', 'record_status', 'created_at', 'updated_at',
  ],
};

function isR04BaselineMigration(m) {
  if (!m) return false;
  const base = m.name ? String(m.name) : (m.filename ? path.basename(String(m.filename)) : '');
  return String(m.version) === '059' || base.startsWith('059_');
}

/**
 * 纯函数：根据待执行迁移与库内基线事实，判定 061/受控基线迁移的前置条件是否满足（不访问 DB）。
 * - 默认（未携带 R04 基线迁移执行计划）：沿用 R05/R06 口径，061 需要 r04 两表及 review_status 已存在。
 * - baselinePending=true（R07 受控基线 059 待执行）：r04 四表将由 059 建立，仅校验证实 BASE 身份表 users/employee。
 * @param {Array<object>} pendingAll 待执行迁移列表
 * @param {object} facts 基线存在性事实（key 为 'public.table' 或 'public.table.column'）
 * @param {{ baselinePending?: boolean }} [options]
 * @returns {{ required: boolean, ok: boolean, missingPrerequisites: string[], missingLabels: string[] }}
 */
function checkMigrationPrerequisites(pendingAll = [], facts = {}, options = {}) {
  const list = Array.isArray(pendingAll) ? pendingAll : [];
  const baselinePending = options.baselinePending === true;
  const required = list.some(isR05BizWriteMigration) || baselinePending;
  if (!required) return { required: false, ok: true, missingPrerequisites: [], missingLabels: [] };

  const items = baselinePending ? R04_BASELINE_IDENTITY_PREREQUISITE_ITEMS : R04_BASELINE_PREREQUISITE_ITEMS;
  const missingPrerequisites = [];
  const missingLabels = [];
  for (const item of items) {
    // 表本身缺失时其列缺失已由表缺失涵盖，避免重复报告
    if (item.tableKey && facts[item.tableKey] !== true) continue;
    if (facts[item.key] !== true) {
      missingPrerequisites.push(item.key);
      missingLabels.push(item.label);
    }
  }
  return { required: true, ok: missingPrerequisites.length === 0, missingPrerequisites, missingLabels };
}

/**
 * 纯函数：对“已存在的 r04 基线表”做列级兼容性检查（仅检查 059 自身应创建的基线列）。
 * 表不存在视为兼容（将由 059 新建）；表存在但缺列视为冲突，必须在任何 DDL 前中止。
 */
function checkExistingR04BaselineTableCompatibility(columnsByTable = {}) {
  const conflicts = [];
  for (const [table, requiredCols] of Object.entries(R04_BASELINE_TABLE_COLUMNS)) {
    const existing = columnsByTable[table];
    if (!existing) continue;
    const set = new Set(existing);
    const missing = requiredCols.filter((c) => !set.has(c));
    if (missing.length > 0) conflicts.push({ table: `public.${table}`, missingColumns: missing });
  }
  return { ok: conflicts.length === 0, conflicts };
}

async function queryExistingR04BaselineTableColumns(client) {
  const names = Object.keys(R04_BASELINE_TABLE_COLUMNS);
  const r = await client.query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1::text[])
      ORDER BY table_name, ordinal_position`,
    [names]
  );
  const byTable = {};
  for (const row of r.rows || []) {
    if (!byTable[row.table_name]) byTable[row.table_name] = [];
    byTable[row.table_name].push(row.column_name);
  }
  return byTable;
}

async function queryBaselinePrerequisiteFacts(client) {
  const r = await client.query(`
    SELECT
      (to_regclass('public.r04_grid_inspection_records') IS NOT NULL) AS gir_table,
      (to_regclass('public.r04_three_violation_records') IS NOT NULL) AS tv_table,
      EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = to_regclass('public.r04_three_violation_records')
          AND a.attname = 'review_status'
          AND a.attnum > 0
          AND NOT a.attisdropped
      ) AS tv_review_status,
      (to_regclass('public.users') IS NOT NULL) AS users_table,
      (to_regclass('public.employee') IS NOT NULL) AS employee_table
  `);
  const row = (r && r.rows && r.rows[0]) || {};
  return {
    'public.r04_grid_inspection_records': row.gir_table === true,
    'public.r04_three_violation_records': row.tv_table === true,
    'public.r04_three_violation_records.review_status': row.tv_review_status === true,
    'public.users': row.users_table === true,
    'public.employee': row.employee_table === true,
  };
}

async function runMigrations(opts = {}, deps = {}) {
  const startedAll = Date.now();
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db || opts.expectedDbName || env.MIGRATION_DB_NAME || env.DB_NAME;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName,
    env,
  };

  // 1. 先过门禁（任何连接、文件写入、DDL 之前）
  assertSafeTargetDatabase(dbName, gateOpts);
  const { dir, directoryExists, migrations } = listMigrationFiles(opts);
  const pgEnv = resolvePgEnv(env, { ...opts, ...gateOpts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const client = new Client({
    host: pgEnv.host,
    port: pgEnv.port,
    database: pgEnv.database,
    user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-db-migrate',
  });

  const dryRun = Boolean(opts.dryRun);
  let connectedUser = null;
  let beforeSnapshot = null;
  let afterSnapshot = null;
  const applied = [];
  const failed = [];

  try {
    await client.connect();
    const identity = await assertConnectedDatabase(client, dbName, gateOpts);
    connectedUser = identity.db_user;

    let ledger = await readLedger(client);
    let ledgerMap = checkLedgerTamper(ledger.rows, migrations);
    const pendingAll = migrations.filter((m) => !ledgerMap.has(m.version));
    const alreadyAll = migrations.filter((m) => ledgerMap.has(m.version));

    // 基线前置条件预检：必须在任何 DDL/DML（含 schema_migrations 建表）之前执行；仅使用只读 SELECT
    const baselinePending = pendingAll.some(isR04BaselineMigration);
    if (pendingAll.some(isR05BizWriteMigration) || baselinePending) {
      const facts = await queryBaselinePrerequisiteFacts(client);
      const precheck = checkMigrationPrerequisites(pendingAll, facts, { baselinePending });
      if (!precheck.ok) {
        const msg = baselinePending
          ? `迁移前置基础表缺失（缺少：${precheck.missingLabels.join('、')}）：001/059/061 依赖 BASE 既有身份表 public.users / public.employee；禁止在基础身份表缺失的库执行迁移`
          : `迁移基线前置条件缺失（缺少：${precheck.missingLabels.join('、')}）：061 依赖未经受控迁移提供的 r04 基线表/列；禁止在生产直接执行，须先取得经批准的 r04 基线 DDL 并预置后再跑`;
        const err = new Error(redactSecrets(msg, [pgEnv.password]));
        err.code = 'MIGRATION_BASELINE_PREREQUISITE_MISSING';
        err.missingPrerequisites = precheck.missingPrerequisites;
        err.report = {
          ok: false,
          mode: dryRun ? 'dry-run' : 'execute',
          database: dbName,
          user: connectedUser,
          code: err.code,
          error: err.message,
          missingPrerequisites: precheck.missingPrerequisites,
          remediation: baselinePending
            ? null
            : 'R07 已提供受控 R04 基线迁移 server/db/migrations/r07/059_r07_r04_baseline.sql；完成 DBA 审批后使用 --with-base --with-r04-baseline 一并执行（先跑 r07-r04-baseline-precheck.cjs）',
          dir,
          ledgerExists: ledger.exists,
          selectedCount: migrations.length,
          pendingCount: pendingAll.length,
          pending: pendingAll.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256 })),
          alreadyAppliedCount: alreadyAll.length,
          applied: [],
          appliedCount: 0,
          failed: [],
          failedMigrationLedgerMarked: false,
          mutationPerformed: false,
          durationMs: Date.now() - startedAll,
        };
        if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, err.report);
        throw err;
      }

      if (baselinePending) {
        const colsByTable = await queryExistingR04BaselineTableColumns(client);
        const compat = checkExistingR04BaselineTableCompatibility(colsByTable);
        if (!compat.ok) {
          const detail = compat.conflicts.map((c) => `${c.table} 缺少列 ${c.missingColumns.join(',')}`).join('；');
          const msg = `已存在的 R04 基线表结构不兼容（${detail}）：拒绝在不完整既有表上继续执行 059 基线迁移，请先人工核对修复`;
          const err = new Error(redactSecrets(msg, [pgEnv.password]));
          err.code = 'R04_BASELINE_SCHEMA_CONFLICT';
          err.conflicts = compat.conflicts;
          err.report = {
            ok: false,
            mode: dryRun ? 'dry-run' : 'execute',
            database: dbName,
            user: connectedUser,
            code: err.code,
            error: err.message,
            conflicts: compat.conflicts,
            dir,
            ledgerExists: ledger.exists,
            selectedCount: migrations.length,
            pendingCount: pendingAll.length,
            pending: pendingAll.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256 })),
            alreadyAppliedCount: alreadyAll.length,
            applied: [],
            appliedCount: 0,
            failed: [],
            failedMigrationLedgerMarked: false,
            mutationPerformed: false,
            durationMs: Date.now() - startedAll,
          };
          if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, err.report);
          throw err;
        }
      }
    }

    if (dryRun) {
      // 严格只读事务：绝不创建 schema_migrations、绝不加写锁、绝不执行任何 DDL/DML
      await client.query('BEGIN READ ONLY');
      try {
        await client.query('SELECT current_database(), current_user');
        if (opts.snapshotBefore) {
          beforeSnapshot = await collectSnapshot(client, { includeChecksums: true });
          writeJsonFile(opts.snapshotBefore, beforeSnapshot);
        }
        if (opts.snapshotAfter) {
          afterSnapshot = await collectSnapshot(client, { includeChecksums: true });
          writeJsonFile(opts.snapshotAfter, afterSnapshot);
        }
        await client.query('ROLLBACK');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      }
      const summary = {
        ok: true,
        mode: 'dry-run',
        database: dbName,
        user: connectedUser,
        dir,
        directoryExists,
        ledgerExists: ledger.exists,
        selectedCount: migrations.length,
        pendingCount: pendingAll.length,
        pending: pendingAll.map((m) => ({
          version: m.version,
          name: m.name,
          filename: m.filename,
          sha256: m.sha256,
          statementCount: m.statementCount,
        })),
        alreadyAppliedCount: alreadyAll.length,
        alreadyApplied: alreadyAll.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256 })),
        applied: [],
        appliedCount: 0,
        mutationPerformed: false,
        durationMs: Date.now() - startedAll,
      };
      if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, summary);
      return summary;
    }

    if (opts.snapshotBefore) {
      beforeSnapshot = await collectSnapshot(client, { includeChecksums: true });
      writeJsonFile(opts.snapshotBefore, beforeSnapshot);
    }

    if (pendingAll.length > 0) {
      await client.query('BEGIN');
      try {
        await client.query(LEDGER_DDL);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      }
      ledger = await readLedger(client);
      ledgerMap = checkLedgerTamper(ledger.rows, migrations);
    }

    for (const m of pendingAll) {
      const t0 = Date.now();
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
        const cur = await client.query('SELECT name, sha256 FROM public.schema_migrations WHERE version = $1', [m.version]);
        if (cur.rows.length > 0) {
          const existingSha = String(cur.rows[0].sha256).trim().toLowerCase();
          if (existingSha !== m.sha256.toLowerCase()) {
            const e = new Error(`并发/账本冲突：版本 ${m.version} 已被以不同 SHA256 应用`);
            e.code = 'MIGRATION_TAMPERED';
            throw e;
          }
          await client.query('ROLLBACK');
          continue;
        }

        await client.query(m.sql);
        const executionMs = Date.now() - t0;
        await client.query(
          'INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ($1, $2, $3, $4)',
          [m.version, m.name, m.sha256, executionMs]
        );
        if (await runLogTableExists(client)) {
          await client.query(
            `INSERT INTO public.r05_migration_run_log
              (version, name, sha256, direction, status, execution_ms, database_name, executed_by)
             VALUES ($1, $2, $3, 'up', 'applied', $4, current_database(), current_user)`,
            [m.version, m.name, m.sha256, executionMs]
          );
        }
        await client.query('COMMIT');
        applied.push({ version: m.version, name: m.name, sha256: m.sha256, executionMs, statementCount: m.statementCount, status: 'applied' });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        failed.push({ version: m.version, name: m.name, error: redactSecrets(err.message, [pgEnv.password]) });
        const errOut = new Error(`迁移 ${m.name} 执行失败并已 ROLLBACK，后续迁移已中止: ${redactSecrets(err.message, [pgEnv.password])}`);
        errOut.code = err.code || 'MIGRATION_EXEC_FAILED';
        errOut.report = {
          ok: false,
          mode: 'execute',
          database: dbName,
          user: connectedUser,
          dir,
          pendingCount: pendingAll.length,
          applied,
          appliedCount: applied.length,
          failed,
          abortedRemaining: pendingAll.slice(pendingAll.indexOf(m) + 1).map((x) => x.name),
          failedMigrationLedgerMarked: false,
          durationMs: Date.now() - startedAll,
        };
        if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, errOut.report);
        throw errOut;
      }
    }

    if (opts.snapshotAfter) {
      afterSnapshot = await collectSnapshot(client, { includeChecksums: true });
      writeJsonFile(opts.snapshotAfter, afterSnapshot);
    }

    const summary = {
      ok: true,
      mode: 'execute',
      database: dbName,
      user: connectedUser,
      dir,
      directoryExists,
      ledgerExists: true,
      selectedCount: migrations.length,
      pendingCount: pendingAll.length,
      pending: pendingAll.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256, statementCount: m.statementCount })),
      applied,
      appliedCount: applied.length,
      alreadyAppliedCount: alreadyAll.length,
      alreadyApplied: alreadyAll.map((m) => ({ version: m.version, name: m.name, sha256: m.sha256 })),
      failed,
      durationMs: Date.now() - startedAll,
    };
    if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, summary);
    return summary;
  } catch (err) {
    if (!err.report) {
      err.message = redactSecrets(err.message, [pgEnv.password]);
      err.report = {
        ok: false,
        mode: dryRun ? 'dry-run' : 'execute',
        database: dbName,
        code: err.code || 'ERROR',
        error: err.message,
        ...(err.migration ? { migration: err.migration } : {}),
        durationMs: Date.now() - startedAll,
      };
      if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, err.report);
    }
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

function main() {
  const a = parseCliArgs();
  const opts = {
    dbName: a.db || (typeof a.database === 'string' ? a.database : undefined),
    host: a.host,
    port: a.port,
    user: a.user,
    dir: a.dir,
    files: a.files,
    withBase: Boolean(a['with-base']),
    withR04Baseline: Boolean(a['with-r04-baseline']),
    dryRun: Boolean(a['dry-run']),
    allowProduction: Boolean(a['allow-production']),
    snapshotBefore: a['snapshot-before'],
    snapshotAfter: a['snapshot-after'],
    report: a.report,
  };
  return runMigrations(opts).then(
    (r) => { console.log(JSON.stringify(r, null, 2)); },
    (err) => {
      const out = err.report || {
        ok: false,
        code: err.code || 'ERROR',
        error: redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
        ...(err.migration ? { migration: err.migration } : {}),
      };
      console.log(JSON.stringify(out, null, 2));
      process.exitCode = 1;
    }
  );
}

if (require.main === module) main();

module.exports = {
  LEDGER_DDL,
  splitSqlStatements,
  listMigrationFiles,
  checkLedgerTamper,
  checkMigrationPrerequisites,
  checkExistingR04BaselineTableCompatibility,
  isR04BaselineMigration,
  R04_BASELINE_TABLE_COLUMNS,
  runMigrations,
  DEFAULT_R05_DIR,
  DEFAULT_R07_BASELINE_DIR,
};
