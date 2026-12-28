#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 数据库恢复工具（pg_restore + SHA256 防篡改 + 非空目标保护 + 恢复后逐表/约束/索引/校验和核验）。
 *
 * 用法：
 *   DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=postgres DB_PASSWORD=... \
 *     node scripts/deploy/db-restore.cjs --db test_target --file backup.dump \
 *       [--allow-nonempty] [--replace] \
 *       [--verify-against-snapshot before.json | --source-db test_source] [--report report.json]
 *
 * 安全规则：
 *   - --replace 仅允许用于 test_ 前缀库（映射 pg_restore --clean --if-exists），绝不允许在生产库 --clean。
 *   - 目标库已有 public 表且未传 --allow-nonempty / --replace 时，在运行 pg_restore 之前直接拒绝。
 *   - 备份文件 SHA256 与 .meta.json 不一致时，在连接目标库和运行 pg_restore 之前直接拒绝。
 */

const fs = require('fs');
const path = require('path');
const {
  assertSafeTargetDatabase,
  DbSafetyError,
  resolvePgEnv,
  requirePg,
  assertConnectedDatabase,
  runTool,
  parseCliArgs,
  writeJsonFile,
  redactSecrets,
} = require('./lib/db-safety.cjs');
const { collectSnapshot, compareSnapshots } = require('./lib/db-snapshot.cjs');
const { sha256Stream, parseToc } = require('./db-backup.cjs');

async function runRestore(opts = {}, deps = {}) {
  const startedAll = Date.now();
  const env = opts.env || process.env;
  const dbName = opts.dbName || opts.db || env.DB_NAME;
  const gateOpts = {
    allowProduction: opts.allowProduction === true,
    confirmProdDbName: opts.confirmProdDbName,
    env,
  };

  // 1. 目标库名门禁（第一优先级，先于文件读取、DB 连接、子进程）
  assertSafeTargetDatabase(dbName, gateOpts);
  if (opts.replace && !dbName.startsWith('test_')) {
    throw new DbSafetyError(`--replace（含 --clean --if-exists）仅允许在 test_ 前缀演练库使用，拒绝用于 ${dbName}`);
  }

  if (opts.dryGateOnly) {
    const out = { ok: true, stage: 'safety-gate', dryGateOnly: true, dbName, message: '目标库名通过安全门禁（未连接数据库、未执行恢复）' };
    if (opts.report) writeJsonFile(opts.report, out);
    return out;
  }

  const dumpFile = opts.file || opts.dump || (Array.isArray(opts._) ? opts._[0] : undefined);
  if (!dumpFile) {
    const e = new Error('必须指定备份文件 --file <dump>');
    e.code = 'RESTORE_FILE_REQUIRED';
    throw e;
  }
  const absDump = path.resolve(dumpFile);
  const metaFile = opts.meta || `${absDump}.meta.json`;

  // 2. SHA256 校验（在任何目标库连接和 pg_restore 子进程之前）
  if (!fs.existsSync(absDump) || !fs.existsSync(metaFile)) {
    const e = new Error(`备份文件或元数据文件不存在: dump=${absDump} meta=${metaFile}`);
    e.code = 'BACKUP_OR_META_MISSING';
    throw e;
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch (err) {
    const e = new Error(`备份元数据 JSON 解析失败: ${err.message}`);
    e.code = 'BACKUP_META_INVALID';
    throw e;
  }
  const stat = fs.statSync(absDump);
  const actualSha = await sha256Stream(absDump);
  const expectedSha = String(meta.sha256 || '').toLowerCase();
  const bytesMismatch = meta.bytes !== undefined && Number(meta.bytes) !== stat.size;
  if (!expectedSha || actualSha.toLowerCase() !== expectedSha || bytesMismatch) {
    const e = new Error(
      `备份文件完整性校验失败（SHA256/字节数与 .meta.json 不匹配），拒绝执行 pg_restore：expectedSha256=${expectedSha} actualSha256=${actualSha}`
    );
    e.code = 'BACKUP_SHA256_MISMATCH';
    e.report = {
      ok: false,
      code: 'BACKUP_SHA256_MISMATCH',
      database: dbName,
      file: absDump,
      expectedSha256: expectedSha,
      actualSha256: actualSha,
      expectedBytes: meta.bytes,
      actualBytes: stat.size,
      pgRestoreExecuted: false,
      targetDbTouched: false,
      durationMs: Date.now() - startedAll,
    };
    if (opts.report) writeJsonFile(opts.report, e.report);
    throw e;
  }

  // 3. 如指定 --source-db 先做门禁（严禁与目标库同名造成自比较）
  if (opts.sourceDb) {
    assertSafeTargetDatabase(opts.sourceDb, gateOpts);
    if (opts.sourceDb === dbName) {
      const e = new Error('--source-db 不得与恢复目标库同名（禁止自比较）');
      e.code = 'RESTORE_SELF_COMPARE';
      throw e;
    }
  }

  const pgEnv = resolvePgEnv(env, { ...opts, ...gateOpts, database: dbName });
  const Client = deps.Client || requirePg().Client;
  const makeClient = (database) => new Client({
    host: pgEnv.host,
    port: pgEnv.port,
    database,
    user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: 'r05-db-restore-verify',
  });

  // 4. 目标库非空预检查（连接后关闭连接再运行 pg_restore）
  const preClient = makeClient(dbName);
  let tableCountBefore = 0;
  try {
    await preClient.connect();
    await assertConnectedDatabase(preClient, dbName, gateOpts);
    tableCountBefore = Number((await preClient.query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`)).rows[0].n);
  } finally {
    await preClient.end().catch(() => {});
  }

  if (tableCountBefore > 0 && !opts.allowNonempty && !opts.replace) {
    const e = new Error(
      `目标库 ${dbName} 已存在 ${tableCountBefore} 张 public 表，未指定 --allow-nonempty 或 --replace，拒绝盲目恢复覆盖`
    );
    e.code = 'TARGET_NOT_EMPTY';
    e.report = {
      ok: false,
      code: 'TARGET_NOT_EMPTY',
      database: dbName,
      tableCountBefore,
      pgRestoreExecuted: false,
      targetDbTouched: false,
      durationMs: Date.now() - startedAll,
    };
    if (opts.report) writeJsonFile(opts.report, e.report);
    throw e;
  }

  // 5. 执行 pg_restore（--replace 仅在 test_ 库映射 --clean --if-exists）
  const restoreArgs = ['--exit-on-error', '--no-owner', '--no-privileges'];
  if (opts.replace) restoreArgs.push('--clean', '--if-exists');
  restoreArgs.push(
    '--host', pgEnv.host,
    '--port', String(pgEnv.port),
    '--username', pgEnv.user,
    '--dbname', pgEnv.database,
    '--no-password',
    absDump
  );
  const restoreRes = runTool('pg_restore', restoreArgs, {
    env,
    password: pgEnv.password,
    timeoutMs: opts.timeoutMs || 600000,
    spawnSyncImpl: deps.spawnSyncImpl,
  });

  // 6. 恢复后核验
  let expectedSnapshot = null;
  let verificationMode = null;
  let liveSourceSnapshot = null;

  if (opts.verifyAgainstSnapshot) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(opts.verifyAgainstSnapshot), 'utf8'));
    expectedSnapshot = raw.snapshot || raw;
    verificationMode = 'snapshot-file';
  }

  if (opts.sourceDb) {
    const srcClient = makeClient(opts.sourceDb);
    try {
      await srcClient.connect();
      await assertConnectedDatabase(srcClient, opts.sourceDb, gateOpts);
      liveSourceSnapshot = await collectSnapshot(srcClient, { includeChecksums: true });
    } finally {
      await srcClient.end().catch(() => {});
    }
    expectedSnapshot = liveSourceSnapshot;
    verificationMode = 'live-source-db';
  }

  const postClient = makeClient(dbName);
  let actualSnapshot;
  let comparison;
  try {
    await postClient.connect();
    await assertConnectedDatabase(postClient, dbName, gateOpts);
    if (expectedSnapshot) {
      const needChecksums = Boolean(liveSourceSnapshot)
        || Object.values(expectedSnapshot.tables || {}).some((t) => t && t.sha256 !== undefined);
      actualSnapshot = await collectSnapshot(postClient, { includeChecksums: needChecksums });
      comparison = compareSnapshots(expectedSnapshot, actualSnapshot, { allowExtraTables: false });
    } else {
      // 未提供快照/源库时的兜底：对照 pg_restore --list 的 TABLE 清单核对表集合完整性
      verificationMode = 'toc-table-list-fallback';
      const listRes = runTool('pg_restore', ['--list', absDump], {
        env, password: pgEnv.password, spawnSyncImpl: deps.spawnSyncImpl,
      });
      const toc = parseToc(listRes.stdout);
      const expectedNames = [...new Set(toc.tableNames)].sort();
      const actualNames = Object.keys((await collectSnapshot(postClient, { includeChecksums: false })).tables);
      actualSnapshot = await collectSnapshot(postClient, { includeChecksums: false });
      const actualSet = new Set(actualNames);
      const missing = expectedNames.filter((t) => !actualSet.has(t));
      comparison = {
        ok: missing.length === 0 && actualSnapshot.tableCount === expectedNames.length,
        match: missing.length === 0 && actualSnapshot.tableCount === expectedNames.length,
        tablesExpected: expectedNames.length,
        tablesActual: actualNames.length,
        tablesCompared: actualNames.length,
        tablesMatched: actualNames.length - missing.length,
        rowsVerified: Object.values(actualSnapshot.tables).reduce((s, t) => s + t.rowCount, 0),
        checksumMismatches: 0,
        missingTables: missing,
        extraTables: [],
        mismatches: missing.map((t) => ({ table: t, kind: 'MISSING_TABLE' })),
      };
    }
  } finally {
    await postClient.end().catch(() => {});
  }

  const report = {
    ok: Boolean(comparison.ok),
    database: dbName,
    sourceDbName: (meta && meta.dbName) || opts.sourceDb || null,
    mode: opts.replace ? 'replace' : 'restore',
    verificationMode,
    file: absDump,
    dumpSha256: actualSha,
    dumpBytes: stat.size,
    pgDumpTableCount: meta.tableCount,
    tableCountBefore,
    tablesRestored: actualSnapshot.tableCount,
    tablesCompared: comparison.tablesCompared,
    tablesMatched: comparison.tablesMatched,
    rowsVerified: comparison.rowsVerified,
    totalForeignKeys: comparison.totalForeignKeys,
    totalIndexes: comparison.totalIndexes,
    totalConstraints: comparison.totalConstraints,
    checksumMismatches: comparison.checksumMismatches,
    missingTables: comparison.missingTables,
    extraTables: comparison.extraTables,
    mismatches: comparison.mismatches,
    pgRestoreDurationMs: restoreRes.durationMs,
    pgRestoreStderrTail: (restoreRes.stderr || '').trim().slice(-1000),
    createdAt: new Date().toISOString(),
    durationMs: Date.now() - startedAll,
  };

  if (opts.report || opts.reportPath) writeJsonFile(opts.report || opts.reportPath, report);
  if (!comparison.ok) {
    const e = new Error(`恢复后一致性核验未通过：发现 ${comparison.mismatches.length} 处不匹配`);
    e.code = 'RESTORE_VERIFICATION_FAILED';
    e.report = report;
    throw e;
  }
  return report;
}

function main() {
  const a = parseCliArgs();
  return runRestore({
    dbName: a.db,
    file: a.file || a.dump || a._[0],
    host: a.host,
    port: a.port,
    user: a.user,
    allowNonempty: Boolean(a['allow-nonempty']),
    replace: Boolean(a.replace),
    verifyAgainstSnapshot: a['verify-against-snapshot'],
    sourceDb: a['source-db'],
    dryGateOnly: Boolean(a['dry-gate-only']),
    allowProduction: Boolean(a['allow-production']),
    report: a.report,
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

module.exports = { runRestore };
