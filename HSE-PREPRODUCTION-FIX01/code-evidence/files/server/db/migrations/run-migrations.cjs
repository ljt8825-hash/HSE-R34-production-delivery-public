#!/usr/bin/env node
/**
 * R03 WP1 测试环境迁移账本执行器（可审查、可回滚、带 SHA256 校验）。
 *
 * 安全红线（fail-closed）：
 *   - 绝不读取 server/.env 默认生产库；
 *   - 必须显式提供目标库名 MIGRATION_DB_NAME（或参数 expectedDbName）；
 *   - 库名必须匹配 ^test_.* 或 .*_test$ 且不等于 safety_dashboard；
 *   - 连接后先 SELECT current_database() 二次核对与期望库名完全一致，不一致立即中止（未执行任何业务 SQL）。
 *
 * CLI（测试环境）：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_r03_impl_01 \
 *     node server/db/migrations/run-migrations.cjs --up
 *   端口必须显式指定且不得为默认 5432（缺失即失败关闭，不回落默认端口）
 *   可选：--dry-run（事务内执行后回滚验证） / --down 001（回滚指定版本） / --status
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIGRATION_DIR = __dirname;
const LEDGER_DDL = `
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version      varchar(64) PRIMARY KEY,
  name         varchar(255) NOT NULL,
  sha256       char(64) NOT NULL,
  execution_ms integer NOT NULL DEFAULT 0,
  applied_at   timestamptz NOT NULL DEFAULT now()
)`;
const MIGRATION_LOCK_KEY = 781003001;
const BASELINE_VERSION = '000';
const LEGACY_BASELINE_TABLES = Object.freeze([
  'public.users',
  'public.employee',
  'public.hazards',
  'public.hse_org_unit',
  'public.employee_assignment',
]);

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function assertSafeTestDatabaseName(dbName) {
  if (!dbName || typeof dbName !== 'string') {
    throw new Error('[migration] 未显式指定目标数据库名，拒绝执行');
  }
  if (!/^(test_.+|.+_test)$/.test(dbName) || dbName === 'safety_dashboard') {
    throw new Error(`[migration] 拒绝在非专用测试库执行 DDL: ${dbName}`);
  }
}

async function assertConnectedDatabase(client, expectedDbName) {
  assertSafeTestDatabaseName(expectedDbName);
  const r = await client.query('SELECT current_database() AS db_name, current_user AS db_user, inet_server_addr()::text AS server_addr, inet_server_port() AS server_port');
  const actual = r.rows[0].db_name;
  if (actual !== expectedDbName) {
    throw new Error(`[migration] 连接库名(${actual})与期望测试库(${expectedDbName})不一致，已中止`);
  }
  return r.rows[0];
}

function listMigrationFiles() {
  return fs.readdirSync(MIGRATION_DIR)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((name) => {
      const version = name.slice(0, 3);
      const sql = fs.readFileSync(path.join(MIGRATION_DIR, name), 'utf8');
      return { version, name, sql, sha256: sha256(sql) };
    });
}

function findDownFile(version) {
  const dir = path.join(MIGRATION_DIR, 'rollback');
  const prefix = `${version}_`;
  const hit = fs.readdirSync(dir).find((f) => f.startsWith(prefix) && f.endsWith('_down.sql'));
  return hit ? { name: hit, sql: fs.readFileSync(path.join(dir, hit), 'utf8') } : null;
}

async function applyUp(client, { expectedDbName, onlyVersions, dryRun = false } = {}) {
  await assertConnectedDatabase(client, expectedDbName);
  await client.query(LEDGER_DDL);
  const appliedRows = (await client.query('SELECT version, sha256 FROM public.schema_migrations')).rows;
  const appliedMap = new Map(appliedRows.map((r) => [r.version, r.sha256]));
  const all = listMigrationFiles();
  for (const m of all) {
    if (appliedMap.has(m.version) && appliedMap.get(m.version) !== m.sha256) {
      throw new Error(`[migration] 已应用迁移 ${m.version} 内容 SHA256 与账本不一致，拒绝执行`);
    }
  }

  const results = [];
  const baseline = all.find((m) => m.version === BASELINE_VERSION);
  if (
    baseline &&
    !appliedMap.has(BASELINE_VERSION) &&
    (!onlyVersions || onlyVersions.includes(BASELINE_VERSION))
  ) {
    const regs = await Promise.all(
      LEGACY_BASELINE_TABLES.map((t) => client.query('SELECT to_regclass($1)::text AS reg', [t]))
    );
    const allExist = regs.every((r) => r.rows[0] && r.rows[0].reg);
    if (allExist) {
      await client.query('BEGIN');
      try {
        await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
        await client.query(
          'INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ($1, $2, $3, $4)',
          [baseline.version, `${baseline.name} [adopted-legacy]`, baseline.sha256, 0]
        );
        if (dryRun) {
          await client.query('ROLLBACK');
          results.push({ version: baseline.version, name: baseline.name, status: 'baseline_adopted_dry_run_rolled_back', sha256: baseline.sha256 });
        } else {
          await client.query('COMMIT');
          results.push({ version: baseline.version, name: baseline.name, status: 'baseline_adopted_existing_schema', sha256: baseline.sha256 });
        }
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
      appliedMap.set(BASELINE_VERSION, baseline.sha256);
    }
  }
  const targets = all.filter((m) => !appliedMap.has(m.version) && (!onlyVersions || onlyVersions.includes(m.version)));
  for (const m of targets) {
    const started = Date.now();
    await client.query('BEGIN');
    try {
      await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
      await client.query(m.sql);
      await client.query(
        'INSERT INTO public.schema_migrations (version, name, sha256, execution_ms) VALUES ($1, $2, $3, $4)',
        [m.version, m.name, m.sha256, Date.now() - started]
      );
      if (dryRun) {
        await client.query('ROLLBACK');
        results.push({ version: m.version, name: m.name, status: 'dry_run_rolled_back' });
      } else {
        await client.query('COMMIT');
        results.push({ version: m.version, name: m.name, status: 'applied', sha256: m.sha256 });
      }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
  }
  return results;
}

async function applyDown(client, { version, expectedDbName, dryRun = false } = {}) {
  await assertConnectedDatabase(client, expectedDbName);
  if (!version) throw new Error('[migration] --down 必须指定版本号（如 001）');
  const down = findDownFile(version);
  if (!down) throw new Error(`[migration] 未找到版本 ${version} 的回滚脚本`);
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
    await client.query(down.sql);
    await client.query('DELETE FROM public.schema_migrations WHERE version = $1', [version]);
    if (dryRun) {
      await client.query('ROLLBACK');
      return { version, status: 'down_dry_run_rolled_back' };
    }
    await client.query('COMMIT');
    return { version, status: 'rolled_back' };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

async function getStatus(client, { expectedDbName } = {}) {
  await assertConnectedDatabase(client, expectedDbName);
  await client.query(LEDGER_DDL);
  const rows = (await client.query('SELECT version, name, sha256, execution_ms, applied_at FROM public.schema_migrations ORDER BY version')).rows;
  const files = listMigrationFiles().map(({ version, name, sha256: h }) => ({
    version,
    kind: version === BASELINE_VERSION ? 'baseline' : 'migration',
    name,
    sha256: h,
    applied: rows.some((r) => r.version === version),
  }));
  return {
    baseline: files.find((f) => f.version === BASELINE_VERSION) || null,
    files,
    ledger: rows,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const expectedDbName = process.env.MIGRATION_DB_NAME || process.env.DB_NAME;
  assertSafeTestDatabaseName(expectedDbName);
  const { Pool } = require('pg');
  const { resolveTestPort } = require('../../scripts/integration-gate');
  const testPort = resolveTestPort(process.env);
  const pool = new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: testPort,
    user: process.env.DB_USER || 'postgres',
    database: expectedDbName,
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  if (process.env.DB_PASSWORD) pool.options.password = process.env.DB_PASSWORD;
  const client = await pool.connect();
  try {
    if (args.includes('--down')) {
      const idx = args.indexOf('--down');
      const r = await applyDown(client, { version: args[idx + 1], expectedDbName, dryRun: args.includes('--dry-run') });
      console.log(JSON.stringify(r, null, 2));
    } else if (args.includes('--status')) {
      const s = await getStatus(client, { expectedDbName });
      console.log(JSON.stringify({ baseline: s.baseline, files: s.files, ledgerCount: s.ledger.length }, null, 2));
    } else {
      const r = await applyUp(client, { expectedDbName, dryRun: args.includes('--dry-run') });
      console.log(JSON.stringify(r, null, 2));
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { applyUp, applyDown, getStatus, assertSafeTestDatabaseName, assertConnectedDatabase, listMigrationFiles };
