#!/usr/bin/env node
'use strict';
/**
 * HSE-R23 WP-A：只读迁移资产盘点器。
 * 不连接数据库、不修改文件；输出确定性 JSON 依赖图，供 R23 报告与后续治理引用。
 * 用法：node scripts/validation/r23-migration-inventory.cjs [--out <file>]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outFile = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : null;

function sh(cmd, a) { return execFileSync(cmd, a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }

let tracked = [];
try { tracked = sh('git', ['ls-files']).split(/\r?\n/).filter(Boolean); } catch (e) { /* non-git export */ }
if (!tracked.length) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '.git' || e.name === 'node_modules') return [];
    const p = path.join(d, e.name);
    return e.isDirectory() ? walk(p) : [path.relative(ROOT, p).replace(/\\/g, '/')];
  });
  tracked = walk(ROOT);
}

const canonicalOrder = [
  { version: '059', name: '059_r07_r04_baseline.sql', category: 'canonical', requires: ['DBA-AUTH-0001 public.users (external authoritative DDL)'], produces: ['r04 baseline objects (see contract)'] },
  { version: '060', name: '060_r05_migration_run_log.sql', category: 'canonical', requires: ['059 baseline'], produces: ['public.migration_run_log'] },
  { version: '061', name: '061_r05_biz_write_support.sql', category: 'canonical', requires: ['060'], produces: ['business write support columns'] },
];
const canonicalPrefixes = ['server/db/migrations/r05/', 'server/db/migrations/r07/'];
const migrationAssets = [];
for (const f of tracked.filter((x) => x.endsWith('.sql')).sort()) {
  const abs = path.join(ROOT, f);
  if (!fs.existsSync(abs)) continue;
  const text = fs.readFileSync(abs, 'utf8');
  let category = 'legacy-unclassified';
  if (f === 'server/db/migrations/001_r03_core_tables.sql') category = 'conditional-base-001';
  else if (canonicalPrefixes.some((p) => f.startsWith(p)) && !f.includes('/rollback/')) category = 'canonical';
  else if (f.includes('/rollback/')) category = 'rollback';
  else if (f.startsWith('scripts/validation/')) category = 'test-fixture';
  else if (f.startsWith('sql/')) category = 'legacy-sql-dir';
  else if (!f.includes('/')) category = 'legacy-root-sql';
  const refsUsers = /\b(public\.)?users\b/i.test(text);
  const refsEmployee = /\b(public\.)?employee\b/i.test(text);
  const creates = (text.match(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:public\.)?["']?([A-Za-z0-9_]+)/gi) || []).length;
  const alters = (text.match(/ALTER\s+TABLE/gi) || []).length;
  migrationAssets.push({
    path: f, sha256: sha(abs), bytes: fs.statSync(abs).size, category,
    createsTables: creates, altersTables: alters, referencesUsers: refsUsers, referencesEmployee: refsEmployee,
  });
}

// JS/TS 中的动态建表（仅统计 DDL 字符串，不把普通注释当作已执行逻辑）
const dynamicDdl = [];
for (const f of tracked.filter((x) => /\.(js|cjs|mjs|ts)$/.test(x)).sort()) {
  if (f.includes('node_modules/') || f.startsWith('grid-mobile-cloudflare/frontend/') || f.endsWith('.test.mjs')) continue;
  const abs = path.join(ROOT, f);
  if (!fs.existsSync(abs)) continue;
  const text = fs.readFileSync(abs, 'utf8');
  const matches = [...text.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([A-Za-z0-9_."$]+)/gi)];
  if (matches.length) {
    dynamicDdl.push({
      path: f, occurrences: matches.length,
      tables: [...new Set(matches.map((m) => m[1].replace(/["']/g, '')))].sort(),
      classification: /scripts\/deploy\/|server\/db\//.test(f) ? 'runtime-or-tool-sql' : 'runtime-dynamic-ddl',
      ownerAction: 'R24 前逐项判定：可安全迁入统一迁移的迁移；带历史数据依赖的保留并登记退出计划',
    });
  }
}

// 重复版本号检测
const byVersion = {};
for (const a of migrationAssets.filter((x) => x.category === 'canonical')) {
  const m = path.basename(a.path).match(/^(\d{3})_/);
  const v = m ? m[1] : 'none';
  (byVersion[v] = byVersion[v] || []).push(a.path);
}

const report = {
  tool: 'r23-migration-inventory', generatedAt: new Date().toISOString(), productionConnected: false,
  summary: {
    sqlAssets: migrationAssets.length,
    byCategory: migrationAssets.reduce((m, a) => (m[a.category] = (m[a.category] || 0) + 1, m), {}),
    canonicalExecutable: canonicalOrder.map((c) => ({ version: c.version, name: c.name })),
    dynamicDdlFiles: dynamicDdl.length,
    duplicateCanonicalVersions: Object.entries(byVersion).filter(([, v]) => v.length > 1),
  },
  canonicalEntry: {
    executor: 'scripts/deploy/db-migrate.cjs',
    testLedgerExecutor: 'server/db/migrations/run-migrations.cjs (test-only, stricter DB name guard)',
    ledger: 'public.schema_migrations(version,name,sha256,execution_ms,applied_at)',
    lock: 'pg_advisory_xact_lock via MIGRATION_ADVISORY_LOCK_KEY in scripts/deploy/lib/db-safety.cjs',
    transaction: 'per-migration explicit BEGIN/COMMIT/ROLLBACK in db-migrate.cjs',
    failClosed: 'ON_ERROR_STOP set by caller / pg error causes ROLLBACK and non-zero exit; CI psql steps fixed in R23',
  },
  canonicalOrder,
  migrationAssets,
  dynamicDdl,
};
const text = JSON.stringify(report, null, 2) + '\n';
if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, text); }
process.stdout.write(JSON.stringify(report.summary, null, 2) + '\n');