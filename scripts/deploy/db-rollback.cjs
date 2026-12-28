#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 数据库迁移回滚执行器。
 * - 默认扫描 server/db/migrations/r05/rollback/*.sql，按文件名逆序在单一事务内执行，并删除对应 schema_migrations 行。
 * - 也支持 --file <down.sql>（可多次传入或逗号分隔）和 --dir <dir>。
 * - 只回滚账本中已存在的版本；显式 --file 指定未入账版本时拒绝执行（防止盲目删表）。
 * - 库名严格经 db-safety 门禁（默认仅 test_；生产需 --allow-production + CONFIRM_PROD_DB_NAME）。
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

const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_DOWN_DIR = path.join(ROOT, 'server/db/migrations/r05/rollback');

function toFileList(input) {
  if (!input) return null;
  const arr = Array.isArray(input) ? input : [input];
  return arr.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
}

function buildDownEntry(filePath) {
  const name = path.basename(filePath);
  if (!name.endsWith('.sql')) throw new Error(`回滚文件必须为 .sql: ${name}`);
  const m = name.match(/^(\d{3})_/);
  if (!m) throw new Error(`回滚文件名须以 3 位版本号开头（如 060_..._down.sql）: ${name}`);
  const sql = fs.readFileSync(filePath, 'utf8');
  return { version: m[1], name, filename: filePath, sql, sha256: sha256File(filePath) };
}

function listDownFiles({ dir, files } = {}) {
  const targetDir = dir ? path.resolve(dir) : DEFAULT_DOWN_DIR;
  const explicit = toFileList(files);
  let paths = [];
  const directoryExists = fs.existsSync(targetDir);

  if (explicit) {
    for (const f of explicit) {
      const candidates = [path.resolve(f), path.resolve(targetDir, f), path.resolve(DEFAULT_DOWN_DIR, f)];
      const found = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (!found) {
        const err = new Error(`未找到指定回滚文件: ${f}`);
        err.code = 'DOWN_FILE_NOT_FOUND';
        throw err;
      }
      paths.push(found);
    }
  } else if (directoryExists) {
    paths = fs.readdirSync(targetDir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.sql'))
      .map((d) => path.join(targetDir, d.name));
  }

  paths.sort((a, b) => {
    const na = path.basename(a);
    const nb = path.basename(b);
    return na < nb ? 1 : na > nb ? -1 : 0; // 文件名逆序
  });

  const list = paths.map(buildDownEntry);
  const seen = new Set();
  for (const d of list) {
    if (seen.has(d.version)) throw new Error(`回滚脚本版本重复: ${d.version} (${d.name})`);
    seen.add(d.version);
  }
  return { dir: targetDir, directoryExists, downFiles: list, explicit: Boolean(explicit) };
}

async function runRollback(opts = {}, deps = {}) {
  const startedAll = Date.now();
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db || env.MIGRATION_DB_NAME || env.DB_NAME;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName,
    env,
  };
  assertSafeTargetDatabase(dbName, gateOpts);
  const { dir, directoryExists, downFiles, explicit } = listDownFiles(opts);
  const pgEnv = resolvePgEnv(env, { ...opts, ...gateOpts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const client = new Client({
    host: pgEnv.host,
    port: pgEnv.port,
    database: pgEnv.database,
    user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-db-rollback',
  });

  try {
    await client.connect();
    const identity = await assertConnectedDatabase(client, dbName, gateOpts);
    const ledgerReg = await client.query(`SELECT to_regclass('public.schema_migrations') AS reg`);
    if (!ledgerReg.rows[0].reg) {
      if (explicit) {
        const e = new Error('目标库不存在 schema_migrations 账本，拒绝显式回滚');
        e.code = 'LEDGER_MISSING';
        throw e;
      }
      const out = {
        ok: true, mode: opts.dryRun ? 'dry-run' : 'execute', database: dbName,
        dir, directoryExists, ledgerExists: false, rolledBack: [], rolledBackCount: 0, skippedNotApplied: [],
        durationMs: Date.now() - startedAll,
      };
      if (opts.report) writeJsonFile(opts.report, out);
      return out;
    }

    const readLedgerRows = async () =>
      (await client.query('SELECT version, name, sha256 FROM public.schema_migrations')).rows;
    const allLedgerRows = await readLedgerRows();
    const appliedByVersion = new Map(allLedgerRows.map((r) => [String(r.version).trim(), r]));

    if (explicit) {
      for (const d of downFiles) {
        if (!appliedByVersion.has(d.version)) {
          const e = new Error(`显式回滚文件 ${d.name} 对应版本 ${d.version} 不在 schema_migrations 账本中，拒绝盲目回滚`);
          e.code = 'ROLLBACK_VERSION_NOT_APPLIED';
          throw e;
        }
      }
    }

    const targets = downFiles.filter((d) => appliedByVersion.has(d.version));
    const skippedNotApplied = downFiles.filter((d) => !appliedByVersion.has(d.version)).map((d) => ({ version: d.version, name: d.name }));

    if (opts.dryRun) {
      await client.query('BEGIN READ ONLY');
      await client.query('ROLLBACK');
      const out = {
        ok: true, mode: 'dry-run', database: dbName, user: identity.db_user,
        dir, directoryExists, ledgerExists: true,
        plannedRollback: targets.map((d) => ({ version: d.version, name: d.name, downSha256: d.sha256 })),
        plannedCount: targets.length,
        skippedNotApplied,
        rolledBack: [], rolledBackCount: 0,
        mutationPerformed: false,
        durationMs: Date.now() - startedAll,
      };
      if (opts.report) writeJsonFile(opts.report, out);
      return out;
    }

    const rolledBack = [];
    if (targets.length > 0) {
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
        const lockedRows = await readLedgerRows();
        const lockedMap = new Map(lockedRows.map((r) => [String(r.version).trim(), r]));

        for (const d of targets) {
          const ledgerRow = lockedMap.get(d.version);
          if (!ledgerRow) {
            const e = new Error(`加锁后版本 ${d.version} 已不在账本中，中止回滚`);
            e.code = 'ROLLBACK_CONCURRENT_STATE_CHANGE';
            throw e;
          }
          const t0 = Date.now();
          // 先写审计行（若审计表存在；060 自身回滚会随表一并移除，符合预期）
          const runLogReg = await client.query(`SELECT to_regclass('public.r05_migration_run_log') AS reg`);
          if (runLogReg.rows[0].reg) {
            await client.query(
              `INSERT INTO public.r05_migration_run_log
                (version, name, sha256, direction, status, execution_ms, database_name, executed_by)
               VALUES ($1, $2, $3, 'down', 'rolled_back', $4, current_database(), current_user)`,
              [d.version, ledgerRow.name, String(ledgerRow.sha256).trim(), Date.now() - t0]
            );
          }
          await client.query(d.sql);
          await client.query('DELETE FROM public.schema_migrations WHERE version = $1', [d.version]);
          rolledBack.push({ version: d.version, name: ledgerRow.name, downFile: d.name, executionMs: Date.now() - t0, status: 'rolled_back' });
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        const errOut = new Error(`回滚失败，整批事务已 ROLLBACK（0 个版本被回滚）: ${redactSecrets(err.message, [pgEnv.password])}`);
        errOut.code = err.code || 'ROLLBACK_EXEC_FAILED';
        errOut.report = {
          ok: false, mode: 'execute', database: dbName, error: errOut.message,
          rolledBack: [], rolledBackCount: 0, attempted: targets.map((d) => d.name),
          durationMs: Date.now() - startedAll,
        };
        if (opts.report) writeJsonFile(opts.report, errOut.report);
        throw errOut;
      }
    }

    // 提交后复核账本行确已删除
    const remaining = (await client.query(
      'SELECT version FROM public.schema_migrations WHERE version = ANY($1::varchar[])',
      [rolledBack.map((r) => r.version)]
    )).rows;
    if (remaining.length > 0) {
      const e = new Error(`回滚提交后账本仍存在版本: ${remaining.map((r) => r.version).join(',')}`);
      e.code = 'ROLLBACK_LEDGER_VERIFY_FAILED';
      throw e;
    }

    const out = {
      ok: true, mode: 'execute', database: dbName, user: identity.db_user,
      dir, directoryExists, ledgerExists: true,
      rolledBack, rolledBackCount: rolledBack.length, skippedNotApplied,
      durationMs: Date.now() - startedAll,
    };
    if (opts.report) writeJsonFile(opts.report, out);
    return out;
  } catch (err) {
    if (!err.report) {
      err.message = redactSecrets(err.message, [pgEnv.password]);
      err.report = {
        ok: false, mode: opts.dryRun ? 'dry-run' : 'execute', database: dbName,
        code: err.code || 'ERROR', error: err.message, durationMs: Date.now() - startedAll,
      };
      if (opts.report) writeJsonFile(opts.report, err.report);
    }
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

function main() {
  const a = parseCliArgs();
  return runRollback({
    dbName: a.db,
    host: a.host,
    port: a.port,
    user: a.user,
    dir: a.dir,
    files: a.file,
    dryRun: Boolean(a['dry-run']),
    allowProduction: Boolean(a['allow-production']),
    report: a.report,
  }).then(
    (r) => { console.log(JSON.stringify(r, null, 2)); },
    (err) => {
      console.log(JSON.stringify(err.report || {
        ok: false, code: err.code || 'ERROR',
        error: redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      }, null, 2));
      process.exitCode = 1;
    }
  );
}

if (require.main === module) main();

module.exports = { listDownFiles, runRollback, DEFAULT_DOWN_DIR };
