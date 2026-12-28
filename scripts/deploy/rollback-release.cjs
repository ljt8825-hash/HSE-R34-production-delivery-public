#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 显式回滚编排器。
 * 用法：node rollback-release.cjs [--to <version>] --port <port> --base-dir <dir> --db-name <test_*>
 * 流程：
 *   门禁（非 5876 / 非 <1024 端口、test_ 库名、loopback DB）→ 目标 release 与 manifest 哈希校验
 *   → 数据库向后兼容检查（users / employee / training_activity_records / r04_grid_inspection_records）
 *   → 停止目标端口 ledger 进程 → 切 current → 启动目标版本 → healthcheck(expectRelease=toVersion) + 冒烟
 *   → 失败立即恢复原版本并退出非零。
 * 默认 --to 取 state.json.previousVersion。
 */

const fs = require('fs');
const path = require('path');
const {
  makeError,
  assertSafePort,
  assertSafeDbName,
  assertSafeVersion,
  parseArgs,
  switchCurrent,
  getCurrentReleaseDir,
  readState,
  writeState,
  appendHistory,
  ensureBaseDirs,
  getOrCreateRehearsalJwtSecrets,
  getListeningPids,
  sameFsPath,
  redactText,
} = require('./release-lib.cjs');
const { verifyRelease } = require('./build-release.cjs');
const { waitForHealthy } = require('./healthcheck.cjs');
const {
  parseDbConfig,
  withPgClient,
  checkDbConnectivity,
  stopLedgerEntriesForPort,
  startAndVerifyOnPort,
  findOldRuntime,
  runStop,
} = require('./deploy-release.cjs');

const REQUIRED_COMPAT_TABLES = ['users', 'employee', 'training_activity_records', 'r04_grid_inspection_records'];

async function checkDatabaseBackwardCompatibility(dbCfg, dbName) {
  return withPgClient(dbCfg, dbName, async (client) => {
    const tables = [];
    for (const t of REQUIRED_COMPAT_TABLES) {
      const reg = await client.query('SELECT to_regclass($1) AS reg', [`public.${t}`]);
      const exists = Boolean(reg.rows[0] && reg.rows[0].reg);
      let readable = false;
      if (exists) {
        await client.query(`SELECT 1 FROM public.${t} LIMIT 1`);
        readable = true;
      }
      tables.push({ table: t, exists, readable });
    }
    return {
      ok: tables.every((t) => t.exists && t.readable),
      checkedDatabase: dbName,
      requiredTables: tables,
    };
  });
}

function slimSmoke(s) {
  if (!s) return null;
  return {
    ok: s.ok, passed: s.passed, failed: s.failed,
    checks: (s.checks || []).map((c) => ({ name: c.name, pass: c.pass, statusCode: c.statusCode })),
  };
}

async function runRollback(args) {
  let dbConnectionAttempted = false;
  let stage = 'SAFETY_GATE';
  const secretsForRedact = args.dbPassword ? [String(args.dbPassword)] : [];

  try {
    if (!args.baseDir) throw makeError('BASE_DIR_REQUIRED', '必须指定 --base-dir');
    const baseDir = path.resolve(args.baseDir);
    const port = assertSafePort(args.port);
    const stateBefore = readState(baseDir);
    const dbName = assertSafeDbName(args.dbName || process.env.DB_NAME || stateBefore.dbName);
    const dbCfg = parseDbConfig(args);

    stage = 'TARGET_RELEASE_VERIFY';
    ensureBaseDirs(baseDir);
    const toVersion = assertSafeVersion(args.to || stateBefore.previousVersion || '');
    const targetReleaseDir = path.join(baseDir, 'releases', toVersion);
    if (!fs.existsSync(targetReleaseDir)) {
      throw makeError('TARGET_RELEASE_MISSING', `目标回滚 release 不存在: ${targetReleaseDir}`);
    }
    const verify = verifyRelease(targetReleaseDir);
    if (!verify.ok || verify.version !== toVersion) {
      throw makeError('TARGET_RELEASE_VERIFY_FAILED', `目标 release manifest 校验未通过 (version=${verify.version})`, { verify });
    }

    stage = 'DB_PRECHECK';
    const secrets = getOrCreateRehearsalJwtSecrets(baseDir);
    dbConnectionAttempted = true;
    await checkDbConnectivity(dbCfg, dbName);

    stage = 'DB_COMPAT_CHECK';
    const dbCompatibility = await checkDatabaseBackwardCompatibility(dbCfg, dbName);
    if (!dbCompatibility.ok) {
      const fail = {
        ok: false, status: 'FAILED', failureStage: 'DB_COMPAT_CHECK',
        error: '数据库向后兼容检查未通过，未停止现有服务',
        toVersion, dbCompatibility, currentVersionUnchanged: stateBefore.currentVersion || null,
      };
      appendHistory(baseDir, { action: 'rollback', ...fail });
      return { exitCode: 1, report: fail };
    }

    const old = findOldRuntime(baseDir, port);
    const fromVersion = old.oldVersion || stateBefore.currentVersion || null;
    const fromReleaseDir = fromVersion && fs.existsSync(path.join(baseDir, 'releases', fromVersion))
      ? path.join(baseDir, 'releases', fromVersion) : old.oldReleaseDir;
    const keepRunning = args.keepRunning !== false;
    const healthTimeoutMs = args.healthTimeoutMs !== undefined ? Number(args.healthTimeoutMs) : 15000;
    const stabilityMs = args.stabilityMs !== undefined ? Number(args.stabilityMs) : 600;

    stage = 'SWITCH_AND_START_TARGET';
    await stopLedgerEntriesForPort(baseDir, port);
    switchCurrent(baseDir, targetReleaseDir);
    writeState(baseDir, {
      currentVersion: toVersion,
      previousVersion: fromVersion,
      port,
      dbName,
      currentReleaseDir: targetReleaseDir,
      lastDeployStatus: 'ROLLBACK_IN_PROGRESS',
    });

    const startedAt = Date.now();
    const targetRes = await startAndVerifyOnPort({
      baseDir, releaseDir: targetReleaseDir, port, role: 'target',
      dbCfg, dbName, secrets, faultMode: args.faultMode || '',
      healthTimeoutMs, stabilityMs,
    });

    if (targetRes.ok) {
      // 复核一次显式 expectRelease 健康检查（与版本号精确匹配）
      const extraHealthOk = await waitForHealthy({
        url: `http://127.0.0.1:${port}/healthz`,
        timeoutMs: 5000, intervalMs: 250, expectRelease: toVersion,
      });
      if (!extraHealthOk) {
        targetRes.ok = false;
        targetRes.stage = 'EXPECT_RELEASE_RECHECK';
      }
    }

    if (targetRes.ok) {
      const currentLink = getCurrentReleaseDir(baseDir);
      writeState(baseDir, {
        currentVersion: toVersion,
        previousVersion: fromVersion,
        port, dbName,
        currentReleaseDir: targetReleaseDir,
        lastDeployStatus: 'ROLLBACK_OK',
        lastRollbackAt: new Date().toISOString(),
      });
      if (!keepRunning) await stopLedgerEntriesForPort(baseDir, port);
      const report = {
        ok: true,
        status: 'ROLLBACK_OK',
        action: 'rollback',
        fromVersion,
        toVersion,
        currentVersion: toVersion,
        releaseId: verify.releaseId,
        port,
        pid: targetRes.pid,
        currentLink,
        currentLinkDir: currentLink ? path.basename(currentLink) : null,
        keptRunning: keepRunning,
        manifestVerified: true,
        dbCompatibility,
        health: targetRes.health.last.body,
        smoke: slimSmoke(targetRes.smoke),
        dbConnectionAttempted,
        durationMs: Date.now() - startedAt,
      };
      appendHistory(baseDir, { action: 'rollback', ...report, smoke: undefined, health: undefined });
      return { exitCode: 0, report };
    }

    // 回滚目标启动/健康/冒烟失败：恢复原版本
    stage = 'RESTORE_PREVIOUS_ON_ROLLBACK_FAILURE';
    await stopLedgerEntriesForPort(baseDir, port).catch(() => null);
    let restored = false;
    let restoreRes = null;
    if (fromReleaseDir && fromVersion) {
      switchCurrent(baseDir, fromReleaseDir);
      restoreRes = await startAndVerifyOnPort({
        baseDir, releaseDir: fromReleaseDir, port, role: 'target',
        dbCfg, dbName, secrets, faultMode: '',
        healthTimeoutMs, stabilityMs,
      });
      restored = Boolean(restoreRes.ok);
    }
    writeState(baseDir, {
      currentVersion: restored ? fromVersion : null,
      previousVersion: fromVersion,
      port, dbName,
      lastDeployStatus: restored ? 'ROLLBACK_FAILED_RESTORED_PREVIOUS' : 'ROLLBACK_FAILED',
      lastFailedRollbackTo: toVersion,
    });
    const report = {
      ok: false,
      status: restored ? 'FAILED_RESTORED_PREVIOUS' : 'ROLLBACK_FAILED',
      failureStage: targetRes.stage,
      fromVersion,
      attemptedToVersion: toVersion,
      currentVersion: restored ? fromVersion : null,
      previousHealthyRestored: restored,
      restoreHealthOk: restoreRes ? Boolean(restoreRes.health && restoreRes.health.ok) : false,
      targetFailureSmoke: targetRes.smoke ? slimSmoke(targetRes.smoke) : null,
      port,
      dbCompatibility,
    };
    appendHistory(baseDir, { action: 'rollback', ...report });
    return { exitCode: 1, report };
  } catch (err) {
    const baseDir = args.baseDir ? path.resolve(args.baseDir) : null;
    const report = {
      ok: false,
      status: stage === 'SAFETY_GATE' ? 'REJECTED_BY_SAFETY_GATE' : 'FAILED',
      failureStage: stage,
      code: err.code || 'ERROR',
      error: redactText(err.message || String(err), secretsForRedact),
      dbConnectionAttempted,
    };
    if (baseDir && stage !== 'SAFETY_GATE' && fs.existsSync(path.join(baseDir, 'deploy-history.jsonl'))) {
      try { appendHistory(baseDir, { action: 'rollback', ...report }); } catch (_) { /* ignore */ }
    }
    return { exitCode: 1, report };
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === 'rollback' || argv[0] === 'run') argv.shift();
  const args = parseArgs(argv, { booleans: ['keep-running', 'help'] });
  if (args.help || args.sub === 'help') {
    console.log('Usage: node rollback-release.cjs --base-dir <dir> --port <port> --db-name <test_*> [--to <version>] [--keep-running true|false]\n' +
      '       node rollback-release.cjs stop --base-dir <dir>   # 清理 ledger 内全部进程');
    return;
  }
  if (args._ && args._[0] === 'stop') {
    const res = await runStop(args);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }
  const { exitCode, report } = await runRollback(args);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = exitCode;
}

if (require.main === module) {
  main().catch((err) => {
    console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
    process.exitCode = 1;
  });
}

module.exports = { runRollback, checkDatabaseBackwardCompatibility, REQUIRED_COMPAT_TABLES };
