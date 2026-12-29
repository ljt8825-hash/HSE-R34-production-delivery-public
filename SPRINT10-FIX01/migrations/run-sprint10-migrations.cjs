#!/usr/bin/env node
/**
 * Sprint-10 FIX01 显式有序迁移执行器（测试库专用，fail-closed）。
 *
 * 设计目标：
 *   1. 只按 sprint10-migration-manifest.json 的 order 执行，禁止 readdir 字典序遍历；
 *   2. 每个条目固定 SHA256，账本内容不一致立即中止；
 *   3. 先校验 schema_migrations 的 001/005-010 已应用，再校验清单依赖关系；
 *   4. 单文件失败立即 ROLLBACK 并停止后续条目，不写账本；
 *   5. 仅允许 test_* / *_test 库且端口必须显式非 5432，绝不读取 server/.env。
 *
 * CLI（仅隔离测试环境）：
 *   DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_fix01 \
 *     node server/db/migrations/run-sprint10-migrations.cjs --up
 *   可选：--dry-run（全链事务内执行后回滚） / --status / --verify-manifest
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const DEFAULT_MANIFEST = path.join(__dirname, 'sprint10-migration-manifest.json');
const LEDGER_TABLE = 'public.sprint10_migration_ledger';
const LEDGER_DDL = `
CREATE TABLE IF NOT EXISTS public.sprint10_migration_ledger (
  id               varchar(128) PRIMARY KEY,
  order_no         integer NOT NULL UNIQUE,
  file             varchar(255) NOT NULL,
  sha256           char(64) NOT NULL,
  authority_source text NOT NULL,
  execution_ms     integer NOT NULL DEFAULT 0,
  applied_at       timestamptz NOT NULL DEFAULT now()
)`;
const MIGRATION_LOCK_KEY = 781003002;

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function assertSafeTestDatabaseName(dbName) {
  if (!dbName || typeof dbName !== 'string') {
    throw new Error('[sprint10-migration] 未显式指定目标数据库名，拒绝执行');
  }
  if (!/^(test_.+|.+_test)$/.test(dbName) || dbName === 'safety_dashboard') {
    throw new Error(`[sprint10-migration] 拒绝在非专用测试库执行 DDL: ${dbName}`);
  }
}

function stripOuterTransaction(sql) {
  const original = String(sql || '').replace(/^\uFEFF/, '');
  const lines = original.split(/\r?\n/);
  let beginIdx = -1;
  let commitIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t.startsWith('--') || t === '') continue;
    if (/^BEGIN\s*;\s*$/i.test(t)) { beginIdx = i; break; }
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const t = lines[i].trim();
    if (t.startsWith('--') || t === '') continue;
    if (/^COMMIT\s*;\s*$/i.test(t)) commitIdx = i;
    break;
  }
  if (beginIdx === -1 && commitIdx === -1) {
    if (/\b(?:BEGIN|COMMIT|ROLLBACK)\s*;/i.test(original)) {
      throw new Error('[sprint10-migration] SQL 外层事务控制不成对或未按独立行书写，拒绝执行');
    }
    return { body: original, hadOuterTransaction: false };
  }
  if (beginIdx === -1 || commitIdx === -1 || commitIdx <= beginIdx) {
    throw new Error('[sprint10-migration] SQL 外层事务控制不成对，拒绝执行');
  }
  const body = lines.filter((_, idx) => idx !== beginIdx && idx !== commitIdx).join('\n');
  if (/\b(?:BEGIN|COMMIT|ROLLBACK)\s*;/i.test(body.replace(/--[^\n]*/g, ''))) {
    throw new Error('[sprint10-migration] SQL 存在嵌套事务控制语句，拒绝执行');
  }
  return { body, hadOuterTransaction: true };
}

function validateManifestObject(manifest, { readFile = (rel) => fs.readFileSync(path.resolve(REPO_ROOT, rel), 'utf8') } = {}) {
  if (!manifest || typeof manifest !== 'object') throw new Error('[sprint10-migration] manifest 不是对象');
  if (manifest.ledgerTable !== LEDGER_TABLE) {
    throw new Error(`[sprint10-migration] manifest ledgerTable 必须为 ${LEDGER_TABLE}`);
  }
  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    throw new Error('[sprint10-migration] manifest entries 为空');
  }
  const prereqVersions = new Set((manifest.prerequisiteLedger && manifest.prerequisiteLedger.requiredVersions) || []);
  const ids = new Set();
  const files = new Set();
  let previousOrder = 0;
  for (const e of manifest.entries) {
    if (!Number.isInteger(e.order) || e.order !== previousOrder + 1) {
      throw new Error(`[sprint10-migration] 条目顺序必须从 1 连续递增，异常 order=${e.order}`);
    }
    previousOrder = e.order;
    if (!e.id || ids.has(e.id)) throw new Error(`[sprint10-migration] 条目 id 缺失或重复: ${e.id}`);
    if (!e.file || files.has(e.file)) throw new Error(`[sprint10-migration] 条目 file 缺失或重复: ${e.file}`);
    if (path.isAbsolute(e.file) || e.file.split(/[\\/]/).includes('..')) {
      throw new Error(`[sprint10-migration] 条目 file 必须为仓库内相对路径: ${e.file}`);
    }
    if (!/^[a-f0-9]{64}$/.test(e.sha256 || '')) {
      throw new Error(`[sprint10-migration] 条目 ${e.id} 缺少合法 sha256`);
    }
    for (const dep of e.dependsOn || []) {
      if (dep.startsWith('r03:')) {
        if (!prereqVersions.has(dep.slice(4))) {
          throw new Error(`[sprint10-migration] 条目 ${e.id} 依赖未知基础迁移 ${dep}`);
        }
      } else if (!ids.has(dep)) {
        throw new Error(`[sprint10-migration] 条目 ${e.id} 依赖 ${dep} 不在其之前或不存在`);
      }
    }
    for (const field of ['idempotency', 'rollbackPolicy', 'authoritySource', 'authorityStatus']) {
      if (!e[field] || typeof e[field] !== 'string') {
        throw new Error(`[sprint10-migration] 条目 ${e.id} 缺少字段 ${field}`);
      }
    }
    const sql = readFile(e.file);
    const actual = sha256(sql);
    if (actual !== e.sha256) {
      throw new Error(`[sprint10-migration] 条目 ${e.id} 文件 SHA256(${actual}) 与清单(${e.sha256})不一致，拒绝执行`);
    }
    ids.add(e.id);
    files.add(e.file);
  }
  return manifest;
}

function loadManifest(manifestPath = DEFAULT_MANIFEST, repoRoot = REPO_ROOT) {
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const root = path.resolve(repoRoot);
  return validateManifestObject(raw, {
    readFile: (rel) => {
      const abs = path.resolve(root, rel);
      if (!abs.startsWith(root + path.sep)) throw new Error(`[sprint10-migration] 文件越界: ${rel}`);
      return fs.readFileSync(abs, 'utf8');
    },
  });
}

async function assertConnectedTestDatabase(client, expectedDbName) {
  assertSafeTestDatabaseName(expectedDbName);
  const r = await client.query(
    'SELECT current_database() AS db_name, current_user AS db_user, inet_server_addr()::text AS server_addr, inet_server_port() AS server_port'
  );
  const row = r.rows[0];
  if (row.db_name !== expectedDbName) {
    throw new Error(`[sprint10-migration] 连接库名(${row.db_name})与期望测试库(${expectedDbName})不一致，已中止`);
  }
  if (Number(row.server_port) === 5432) {
    throw new Error('[sprint10-migration] 连接端口为默认 5432，拒绝执行');
  }
  return row;
}

async function checkPrerequisiteLedger(client, manifest) {
  const required = (manifest.prerequisiteLedger && manifest.prerequisiteLedger.requiredVersions) || [];
  if (required.length === 0) return;
  const exists = await client.query("SELECT to_regclass('public.schema_migrations') AS reg");
  if (!exists.rows[0].reg) {
    throw new Error('[sprint10-migration] 缺少 public.schema_migrations 账本，请先执行 run-migrations.cjs --up');
  }
  const rows = (await client.query('SELECT version FROM public.schema_migrations')).rows;
  const applied = new Set(rows.map((r) => r.version));
  const missing = required.filter((v) => !applied.has(v));
  if (missing.length > 0) {
    throw new Error(`[sprint10-migration] schema_migrations 缺少前置版本: ${missing.join(',')}`);
  }
}

async function applyManifest(client, { expectedDbName, manifestPath = DEFAULT_MANIFEST, repoRoot = REPO_ROOT, dryRun = false } = {}) {
  await assertConnectedTestDatabase(client, expectedDbName);
  const manifest = loadManifest(manifestPath, repoRoot);
  await checkPrerequisiteLedger(client, manifest);
  await client.query(LEDGER_DDL);

  const manifestById = new Map(manifest.entries.map((e) => [e.id, e]));
  const ledgerRows = (await client.query(
    `SELECT id, order_no, file, sha256 FROM ${LEDGER_TABLE} ORDER BY order_no`
  )).rows;
  for (let i = 0; i < ledgerRows.length; i += 1) {
    const row = ledgerRows[i];
    const entry = manifestById.get(row.id);
    if (!entry) throw new Error(`[sprint10-migration] 账本存在清单外条目 ${row.id}，拒绝继续`);
    if (row.order_no !== entry.order || row.file !== entry.file || row.sha256 !== entry.sha256) {
      throw new Error(`[sprint10-migration] 账本条目 ${row.id} 与清单不一致，拒绝继续`);
    }
    if (row.order_no !== i + 1) {
      throw new Error(`[sprint10-migration] 账本顺序不连续，异常 order_no=${row.order_no}`);
    }
  }
  const applied = new Set(ledgerRows.map((r) => r.id));
  const pending = manifest.entries.filter((e) => !applied.has(e.id));
  const available = new Set(applied);

  let pendingFiles = [];
  for (const entry of pending) {
    const missingDep = (entry.dependsOn || []).find((dep) => !dep.startsWith('r03:') && !available.has(dep));
    if (missingDep) throw new Error(`[sprint10-migration] 条目 ${entry.id} 依赖 ${missingDep} 尚未应用，拒绝执行`);
    const sql = fs.readFileSync(path.resolve(repoRoot, entry.file), 'utf8');
    pendingFiles.push({ ...entry, sqlBody: stripOuterTransaction(sql).body });
    available.add(entry.id);
  }

  const results = [];
  if (dryRun) {
    await client.query('BEGIN');
    try {
      await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
      for (const m of pendingFiles) {
        const started = Date.now();
        await client.query(m.sqlBody);
        await client.query(
          `INSERT INTO ${LEDGER_TABLE} (id, order_no, file, sha256, authority_source, execution_ms) VALUES ($1,$2,$3,$4,$5,$6)`,
          [m.id, m.order, m.file, m.sha256, m.authoritySource, Date.now() - started]
        );
        results.push({ order: m.order, id: m.id, status: 'dry_run_rolled_back' });
      }
      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
    return { manifest: manifest.schemaVersion, appliedCount: ledgerRows.length, results };
  }

  for (const m of pendingFiles) {
    const started = Date.now();
    await client.query('BEGIN');
    try {
      await client.query(`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
      await client.query(m.sqlBody);
      await client.query(
        `INSERT INTO ${LEDGER_TABLE} (id, order_no, file, sha256, authority_source, execution_ms) VALUES ($1,$2,$3,$4,$5,$6)`,
        [m.id, m.order, m.file, m.sha256, m.authoritySource, Date.now() - started]
      );
      await client.query('COMMIT');
      results.push({ order: m.order, id: m.id, status: 'applied', sha256: m.sha256, executionMs: Date.now() - started });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`[sprint10-migration] order=${m.order} id=${m.id} 执行失败并已回滚，停止后续迁移: ${err.message}`);
    }
  }
  return { manifest: manifest.schemaVersion, appliedCount: ledgerRows.length, results };
}

async function getStatus(client, { expectedDbName, manifestPath = DEFAULT_MANIFEST, repoRoot = REPO_ROOT } = {}) {
  await assertConnectedTestDatabase(client, expectedDbName);
  const manifest = loadManifest(manifestPath, repoRoot);
  await client.query(LEDGER_DDL);
  const ledger = (await client.query(
    `SELECT id, order_no, file, sha256, authority_source, execution_ms, applied_at FROM ${LEDGER_TABLE} ORDER BY order_no`
  )).rows;
  const ledgerById = new Map(ledger.map((r) => [r.id, r]));
  return {
    manifest: manifest.schemaVersion,
    entries: manifest.entries.map((e) => ({
      order: e.order,
      id: e.id,
      file: e.file,
      sha256: e.sha256,
      authorityStatus: e.authorityStatus,
      applied: ledgerById.has(e.id) && ledgerById.get(e.id).sha256 === e.sha256,
    })),
    ledger,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const manifestPath = process.env.SPRINT10_MANIFEST_PATH || DEFAULT_MANIFEST;
  if (args.includes('--verify-manifest')) {
    const m = loadManifest(manifestPath);
    console.log(JSON.stringify({ manifest: m.schemaVersion, entries: m.entries.length, verified: true }, null, 2));
    return;
  }
  const expectedDbName = process.env.MIGRATION_DB_NAME || process.env.DB_NAME;
  assertSafeTestDatabaseName(expectedDbName);
  const { Pool } = require('pg');
  const { resolveTestPort } = require('../../scripts/integration-gate');
  const pool = new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: resolveTestPort(process.env),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    database: expectedDbName,
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  const client = await pool.connect();
  try {
    if (args.includes('--status')) {
      const s = await getStatus(client, { expectedDbName, manifestPath });
      console.log(JSON.stringify(s, null, 2));
    } else {
      const r = await applyManifest(client, { expectedDbName, manifestPath, dryRun: args.includes('--dry-run') });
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

module.exports = {
  DEFAULT_MANIFEST,
  LEDGER_TABLE,
  assertSafeTestDatabaseName,
  stripOuterTransaction,
  validateManifestObject,
  loadManifest,
  checkPrerequisiteLedger,
  applyManifest,
  getStatus,
};