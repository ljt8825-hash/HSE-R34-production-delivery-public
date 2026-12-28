#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 数据库备份工具（pg_dump custom 格式 + SHA256 + TOC 可读性验证 + .meta.json）。
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... \
 *     node scripts/deploy/db-backup.cjs --db test_xxx --out C:\...\backup.dump [--report report.json]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  assertSafeTargetDatabase,
  resolvePgEnv,
  runTool,
  parseCliArgs,
  writeJsonFile,
  redactSecrets,
} = require('./lib/db-safety.cjs');

async function sha256Stream(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(filePath);
    s.on('data', (chunk) => h.update(chunk));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

function parseToc(listOutput) {
  const lines = String(listOutput || '').split(/\r?\n/);
  const entries = lines.map((l) => l.trimEnd()).filter((l) => l.trim() && !l.trimStart().startsWith(';'));
  const tables = [];
  let tableDataCount = 0;
  for (const line of entries) {
    const m = line.match(/^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b)\S+\s+(\S+)/);
    if (m) tables.push(m[1].replace(/^"|"$/g, ''));
    if (/^\d+;\s+\d+\s+\d+\s+TABLE DATA\s+/.test(line)) tableDataCount++;
  }
  return { tocCount: entries.length, tableCount: tables.length, tableNames: tables, tableDataCount };
}

async function runBackup(opts = {}, deps = {}) {
  const startedAll = Date.now();
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db || env.DB_NAME;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName,
    env,
  };

  // 门禁必须在文件写入和 pg_dump 子进程之前完成
  assertSafeTargetDatabase(dbName, gateOpts);
  const outFile = opts.out || opts.outFile;
  if (!outFile || typeof outFile !== 'string') {
    const e = new Error('必须显式指定备份输出路径 --out <file.dump>');
    e.code = 'BACKUP_OUT_REQUIRED';
    throw e;
  }
  const absOut = path.resolve(outFile);
  const metaFile = opts.meta || `${absOut}.meta.json`;
  const pgEnv = resolvePgEnv(env, { ...opts, ...gateOpts, database: dbName });
  const toolOpts = { env, password: pgEnv.password, timeoutMs: opts.timeoutMs || 300000, spawnSyncImpl: deps.spawnSyncImpl };

  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  if (fs.existsSync(absOut)) fs.unlinkSync(absOut);
  if (fs.existsSync(metaFile)) fs.unlinkSync(metaFile);

  const verRes = runTool('pg_dump', ['--version'], toolOpts);
  const verMatch = verRes.stdout.match(/(\d+\.\d+(?:\.\d+)?)/);
  const pgDumpVersion = verMatch ? verMatch[1] : verRes.stdout.trim();

  const dumpArgs = [
    '--format=custom',
    '--no-owner',
    '--no-privileges',
    '--file', absOut,
    '--dbname', pgEnv.conninfo,
    '--no-password',
  ];
  const dumpRes = runTool('pg_dump', dumpArgs, toolOpts);

  if (!fs.existsSync(absOut)) {
    const e = new Error('pg_dump 返回成功但未生成备份文件');
    e.code = 'BACKUP_FILE_MISSING';
    throw e;
  }
  const bytes = fs.statSync(absOut).size;
  const sha256 = await sha256Stream(absOut);

  const listRes = runTool('pg_restore', ['--list', absOut], toolOpts);
  const toc = parseToc(listRes.stdout);
  if (listRes.status !== 0 || toc.tocCount === 0 || toc.tableCount === 0) {
    const e = new Error(`备份归档 TOC 校验失败（tocCount=${toc.tocCount}, tableCount=${toc.tableCount}）`);
    e.code = 'BACKUP_TOC_INVALID';
    throw e;
  }

  const meta = {
    dbName,
    createdAt: new Date().toISOString(),
    bytes,
    sha256,
    pgDumpVersion,
    tableCount: toc.tableCount,
    tocCount: toc.tocCount,
  };
  writeJsonFile(metaFile, meta);

  const result = {
    ok: true,
    ...meta,
    file: absOut,
    metaFile,
    tableDataCount: toc.tableDataCount,
    durationMs: Date.now() - startedAll,
    dumpDurationMs: dumpRes.durationMs,
    tocVerifyDurationMs: listRes.durationMs,
  };
  if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, result);
  return result;
}

function main() {
  const a = parseCliArgs();
  return runBackup({
    dbName: a.db,
    host: a.host,
    port: a.port,
    user: a.user,
    out: a.out,
    report: a.report,
    allowProduction: Boolean(a['allow-production']),
  }).then(
    (r) => { console.log(JSON.stringify(r, null, 2)); },
    (err) => {
      const out = err.report || {
        ok: false,
        code: err.code || 'ERROR',
        error: redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      };
      if (a.report && !err.report) {
        try { writeJsonFile(a.report, out); } catch (_) { /* ignore */ }
      }
      console.log(JSON.stringify(out, null, 2));
      process.exitCode = 1;
    }
  );
}

if (require.main === module) main();

module.exports = { runBackup, parseToc, sha256Stream };
