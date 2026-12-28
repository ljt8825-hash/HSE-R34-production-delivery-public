#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 部署编排器（隔离演练安全模型）。
 * 子命令：deploy（默认） / stop / status
 *
 * 安全不变量：
 * - 所有业务/候选/健康检查端口经 assertSafePort（拒绝 5876 与 <1024）；dbName 必须 test_ 前缀且拒绝生产库别名；
 * - DB 仅允许本机 loopback（127.0.0.1 / localhost / ::1），连接前先做端口与库名门禁；
 * - release 内绝不含 .env；子进程环境强制覆盖 DB_NAME/PGDATABASE/JWT_SECRET 等；
 * - 只停止本 baseDir 的 process-ledger.json 中、CreationDate 与命令行均匹配、非 5876 监听者的进程；
 * - 候选端口失败不触碰目标端口旧服务；切流后失败自动回切 current 并在目标端口恢复旧版本；
 * - 仅 spawn / execFileSync / spawnSync 数组参数，shell:false。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const {
  PROD_PORT,
  makeError,
  assertSafePort,
  assertSafeDbName,
  assertSafeVersion,
  parseArgs,
  redactText,
  getListeningPids,
  queryProcessInfo,
  readLedger,
  addLedgerProcess,
  updateLedgerProcess,
  verifyLedgerProcessIdentity,
  stopLedgerProcess,
  getCurrentReleaseDir,
  switchCurrent,
  readState,
  writeState,
  appendHistory,
  ensureBaseDirs,
  getOrCreateRehearsalJwtSecrets,
  loadPg,
  sleep,
  sameFsPath,
} = require('./release-lib.cjs');
const { buildRelease, verifyRelease, resolveServerSourceDir } = require('./build-release.cjs');
const { waitForHealthyDetailed } = require('./healthcheck.cjs');
const { runSmoke } = require('./smoke-test.cjs');

const BOOLEAN_OPTS = ['keep-running', 'help'];
const ARRAY_OPTS = ['pre-backup-arg'];

function parseDbConfig(args = {}) {
  const host = args.dbHost || process.env.DB_HOST || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw makeError('UNSAFE_DB_HOST', `隔离演练编排器仅允许本机 loopback DB host，拒绝: ${host}`);
  }
  const dbPort = assertSafePort(args.dbPort !== undefined ? args.dbPort : (process.env.DB_PORT || 5432));
  const user = args.dbUser || process.env.DB_USER || 'postgres';
  const password = args.dbPassword !== undefined
    ? String(args.dbPassword)
    : (process.env.DB_PASSWORD !== undefined ? String(process.env.DB_PASSWORD) : 'test-only');
  return { host, port: dbPort, user, password };
}

async function withPgClient(dbCfg, dbName, fn) {
  const { Client } = loadPg();
  const client = new Client({
    host: dbCfg.host,
    port: dbCfg.port,
    user: dbCfg.user,
    password: dbCfg.password || undefined,
    database: dbName,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  await client.connect();
  try {
    const r = await client.query('SELECT current_database() AS db_name, 1 AS ok');
    if (!r.rows[0] || r.rows[0].db_name !== dbName || dbName !== assertSafeDbName(dbName)) {
      throw makeError('DB_IDENTITY_MISMATCH', `连接后 current_database() 与目标 test_ 库不一致: ${r.rows[0] && r.rows[0].db_name}`);
    }
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function checkDbConnectivity(dbCfg, dbName) {
  return withPgClient(dbCfg, dbName, async (client) => {
    const r = await client.query('SELECT 1 AS one, current_database() AS db');
    return { ok: r.rows[0].one === 1, database: r.rows[0].db };
  });
}

async function mintSmokeToken(releaseDir, dbCfg, dbName, secrets) {
  const userRow = await withPgClient(dbCfg, dbName, async (client) => {
    const r = await client.query(
      "SELECT id, username, real_name, role FROM public.users WHERE is_active = true AND role IN ('admin', 'hse_manager') ORDER BY id LIMIT 1"
    );
    return r.rows[0] || null;
  });
  if (!userRow) return { token: null, reason: 'NO_ACTIVE_ADMIN_USER_IN_DB' };
  const prevJwt = process.env.JWT_SECRET;
  const prevRefresh = process.env.JWT_REFRESH_SECRET;
  process.env.JWT_SECRET = secrets.jwtSecret;
  process.env.JWT_REFRESH_SECRET = secrets.jwtRefreshSecret;
  const authPath = path.join(path.resolve(releaseDir), 'server', 'middleware', 'auth.js');
  try {
    delete require.cache[require.resolve(authPath)];
    const authMod = require(authPath);
    const token = authMod.generateAccessToken({
      id: userRow.id, username: userRow.username, role: userRow.role, realName: userRow.real_name,
    });
    return { token, userId: userRow.id, role: userRow.role };
  } finally {
    if (prevJwt === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = prevJwt;
    if (prevRefresh === undefined) delete process.env.JWT_REFRESH_SECRET; else process.env.JWT_REFRESH_SECRET = prevRefresh;
    try {
      const dbModPath = require.resolve(path.join(path.resolve(releaseDir), 'server', 'config', 'db.js'));
      if (require.cache[dbModPath] && require.cache[dbModPath].exports && require.cache[dbModPath].exports.pool) {
        await require.cache[dbModPath].exports.pool.end().catch(() => {});
        delete require.cache[dbModPath];
      }
    } catch (_) { /* ignore */ }
  }
}

function publicLedgerView(r) {
  return {
    recordId: r.recordId, pid: r.pid, port: r.port, role: r.role, version: r.version,
    releaseId: r.releaseId, releaseDir: r.releaseDir, status: r.status, startedAt: r.startedAt,
    stoppedAt: r.stoppedAt || null, exitCode: r.exitCode === undefined ? null : r.exitCode,
  };
}

async function startReleaseChild({ baseDir, releaseDir, port, role, dbCfg, dbName, secrets, faultMode }) {
  assertSafePort(port);
  assertSafeDbName(dbName);
  const absBase = path.resolve(baseDir);
  const absRelease = path.resolve(releaseDir);
  const manifestPath = path.join(absRelease, 'release-manifest.json');
  if (!fs.existsSync(manifestPath)) throw makeError('RELEASE_MANIFEST_MISSING', `缺少 release-manifest.json: ${absRelease}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const serverDir = path.join(absRelease, 'server');
  if (fs.existsSync(path.join(serverDir, '.env'))) {
    throw makeError('RELEASE_CONTAINS_ENV', `安全红线：release 中不得包含 .env 文件 (${serverDir})`);
  }

  const listenersNow = getListeningPids(port);
  if (listenersNow.length > 0) {
    throw makeError('PORT_ALREADY_IN_USE', `端口 ${port} 已被进程 ${listenersNow.join(',')} 监听，拒绝直接启动/抢占`);
  }

  const sharedUploads = path.join(absBase, 'shared', 'uploads');
  fs.mkdirSync(sharedUploads, { recursive: true });
  const shutdownToken = crypto.randomBytes(24).toString('hex');
  const childEnv = { ...process.env };
  for (const k of ['PGSERVICE', 'PGSERVICEFILE', 'PGHOST', 'PGPORT', 'PGUSER', 'PGPASSFILE', 'PGOPTIONS']) {
    delete childEnv[k];
  }
  Object.assign(childEnv, {
    NODE_ENV: 'production',
    PORT: String(port),
    DB_HOST: dbCfg.host,
    DB_PORT: String(dbCfg.port),
    DB_USER: dbCfg.user,
    DB_PASSWORD: dbCfg.password || '',
    DB_NAME: dbName,
    PGDATABASE: dbName,
    PGPASSWORD: dbCfg.password || '',
    JWT_SECRET: secrets.jwtSecret,
    JWT_REFRESH_SECRET: secrets.jwtRefreshSecret,
    SHARED_UPLOADS_DIR: sharedUploads,
    UPLOAD_DIR: sharedUploads,
    RELEASE_VERSION: String(manifest.version),
    RELEASE_ID: String(manifest.releaseId),
    REHEARSAL_FAULT_MODE: faultMode || '',
    REHEARSAL_SHUTDOWN_TOKEN: shutdownToken,
  });

  const logDir = path.join(absBase, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logPath = path.join(logDir, `${role}-${port}-${manifest.version}-${Date.now()}-${process.pid}.log`);
  const outFd = fs.openSync(logPath, 'a');
  const scriptPath = path.join(__dirname, 'rehearsal-server.cjs');
  const childArgs = [
    scriptPath,
    '--port', String(port),
    '--host', '127.0.0.1',
    '--release-dir', absRelease,
  ];

  let child;
  try {
    child = spawn(process.execPath, childArgs, {
      cwd: serverDir,
      env: childEnv,
      shell: false,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', outFd, outFd],
    });
  } finally {
    try { fs.closeSync(outFd); } catch (_) { /* ignore */ }
  }

  let exited = false;
  let exitCode = null;
  const rec = addLedgerProcess(absBase, {
    pid: child.pid,
    childPid: child.pid,
    port: Number(port),
    role,
    version: manifest.version,
    releaseId: manifest.releaseId,
    releaseDir: absRelease,
    logPath,
    faultMode: faultMode || null,
    creationDate: '',
    command: process.execPath,
    argsSummary: ['--port', String(port), '--release-dir', absRelease],
    shutdownToken,
  });

  child.on('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    try {
      const cur = readLedger(absBase).processes.find((r) => r.recordId === rec.recordId);
      if (cur && cur.status === 'running') {
        updateLedgerProcess(absBase, rec.recordId, {
          status: 'exited', exitCode: code, exitSignal: signal || null, exitedAt: new Date().toISOString(),
        });
      }
    } catch (_) { /* parent shutting down */ }
  });
  child.on('error', () => { exited = true; });
  child.unref();

  let info = queryProcessInfo(child.pid);
  for (let i = 0; i < 5 && !info && !exited; i++) {
    await sleep(50);
    info = queryProcessInfo(child.pid);
  }
  updateLedgerProcess(absBase, rec.recordId, {
    creationDate: info ? info.creationDate : '',
    processStartConfirmed: Boolean(info),
  });
  rec.creationDate = info ? info.creationDate : '';

  return {
    child,
    record: rec,
    logPath,
    isExited: () => exited || Boolean(exitCode !== null),
  };
}

async function stopLedgerEntriesForPort(baseDir, port, opts = {}) {
  const ledger = readLedger(baseDir);
  const candidates = ledger.processes.filter((r) => Number(r.port) === Number(port) && r.status === 'running');
  const results = [];
  for (const r of candidates) {
    results.push(await stopLedgerProcess(baseDir, r.recordId, opts));
  }
  const refused = results.filter((r) => r.refused);
  const remainingPids = getListeningPids(port);
  if (refused.length > 0) {
    throw makeError('LEDGER_STOP_REFUSED', `停止端口 ${port} 的 ledger 进程被拒绝: ${refused.map((r) => r.reason).join(',')}`);
  }
  const ledgerPidsStillListening = ledger.processes
    .filter((r) => Number(r.port) === Number(port))
    .map((r) => r.pid)
    .filter((pid) => remainingPids.includes(pid));
  if (ledgerPidsStillListening.length > 0) {
    throw makeError('PORT_STILL_OCCUPIED', `端口 ${port} 仍被本 ledger PID 监听: ${ledgerPidsStillListening.join(',')}`);
  }
  return { results, portFree: remainingPids.length === 0, untrackedRemainingPids: remainingPids };
}

async function startAndVerifyOnPort(opts) {
  const {
    baseDir, releaseDir, port, role, dbCfg, dbName, secrets, faultMode = '',
    healthTimeoutMs = 15000, stabilityMs = 900,
  } = opts;
  const baseUrl = `http://127.0.0.1:${port}`;
  let proc;
  try {
    proc = await startReleaseChild({
      baseDir, releaseDir, port, role, dbCfg, dbName, secrets, faultMode,
    });
  } catch (err) {
    return { ok: false, stage: 'SPAWN', error: redactText(err.message, [dbCfg.password]), baseUrl };
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(releaseDir, 'release-manifest.json'), 'utf8'));
  const expectVersion = manifest.version;
  const health = await waitForHealthyDetailed({
    url: `${baseUrl}/healthz`,
    timeoutMs: healthTimeoutMs,
    intervalMs: 250,
    expectRelease: expectVersion,
    expectReleaseId: manifest.releaseId,
    stabilityMs,
    shouldAbort: () => proc.isExited(),
  });

  let smoke = null;
  if (health.ok && !proc.isExited()) {
    const minted = await mintSmokeToken(releaseDir, dbCfg, dbName, secrets);
    smoke = await runSmoke({ baseUrl, token: minted.token || '', expectRelease: expectVersion });
    smoke.tokenMinted = Boolean(minted.token);
    if (proc.isExited() && smoke.ok) smoke.ok = false;
  }

  if (!health.ok || !smoke || !smoke.ok || proc.isExited()) {
    try {
      await stopLedgerProcess(baseDir, proc.record.recordId);
    } catch (_) { /* 已退出或已清理 */ }
    const extraCleanup = await stopLedgerEntriesForPort(baseDir, port).catch(() => null);
    return {
      ok: false,
      stage: !health.ok ? 'HEALTHCHECK' : 'SMOKE',
      version: expectVersion,
      releaseId: manifest.releaseId,
      pid: proc.record.pid,
      childExited: proc.isExited(),
      baseUrl,
      health,
      smoke: smoke ? { ok: smoke.ok, passed: smoke.passed, failed: smoke.failed, checks: smoke.checks } : null,
      cleanupPortFree: extraCleanup ? extraCleanup.portFree : null,
    };
  }

  return {
    ok: true,
    version: expectVersion,
    releaseId: manifest.releaseId,
    pid: proc.record.pid,
    recordId: proc.record.recordId,
    baseUrl,
    health,
    smoke,
  };
}

function summarizeSmoke(smoke) {
  if (!smoke) return null;
  return {
    ok: smoke.ok,
    passed: smoke.passed,
    failed: smoke.failed,
    checks: (smoke.checks || []).map((c) => ({ name: c.name, pass: c.pass, statusCode: c.statusCode })),
  };
}

async function runPreBackupHook({ baseDir, scriptPath, extraArgs, dbCfg, dbName, version }) {
  if (!scriptPath) return { backupStep: 'SKIPPED_NOT_CONFIGURED', preBackup: null };
  const absScript = path.resolve(scriptPath);
  if (!fs.existsSync(absScript) || !fs.statSync(absScript).isFile()) {
    return { backupStep: 'FAILED', preBackup: { ok: false, error: `pre-backup 脚本不存在: ${absScript}` } };
  }
  const cleanEnv = { ...process.env };
  for (const k of ['PGSERVICE', 'PGSERVICEFILE', 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSFILE', 'PGOPTIONS']) {
    delete cleanEnv[k];
  }
  Object.assign(cleanEnv, {
    DB_HOST: dbCfg.host,
    DB_PORT: String(dbCfg.port),
    DB_USER: dbCfg.user,
    DB_NAME: dbName,
    DB_PASSWORD: dbCfg.password || '',
    PGPASSWORD: dbCfg.password || '',
  });
  const hookArgs = [...extraArgs];
  // 默认库名兜底（若调用方未在 pre-backup-arg 中指定 --db），绝不覆盖调用方显式参数
  if (!hookArgs.includes('--db') && !hookArgs.some((a) => a.startsWith('--db='))) {
    hookArgs.push('--db', dbName);
  }
  const started = Date.now();
  const res = spawnSync(process.execPath, [absScript, ...hookArgs], {
    env: cleanEnv,
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 32 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const redact = (s) => redactText(s || '', [dbCfg.password]);
  const stdout = redact(res.stdout);
  const stderr = redact(res.stderr);
  fs.mkdirSync(path.join(baseDir, 'logs'), { recursive: true });
  const logFile = path.join(baseDir, 'logs', `pre-backup-${version}-${Date.now()}.log`);
  fs.writeFileSync(logFile, `exit=${res.status} signal=${res.signal}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}\n`, 'utf8');

  let parsed = null;
  try { parsed = JSON.parse(stdout.trim()); } catch (_) { /* keep null */ }
  const exitCode = typeof res.status === 'number' ? res.status : -1;
  const ok = exitCode === 0 && !res.error;
  return {
    backupStep: ok ? 'OK' : 'FAILED',
    preBackup: {
      ok,
      script: absScript,
      argsCount: hookArgs.length,
      exitCode,
      signal: res.signal || null,
      error: res.error ? String(res.error.message) : null,
      durationMs,
      logFile,
      result: parsed || { stdoutTail: stdout.slice(-1000), stderrTail: stderr.slice(-1000) },
    },
  };
}

function findOldRuntime(baseDir, port) {
  const state = readState(baseDir);
  const currentLink = getCurrentReleaseDir(baseDir);
  const ledger = readLedger(baseDir);
  const runningTarget = ledger.processes.filter(
    (r) => Number(r.port) === Number(port) && r.status === 'running' && verifyLedgerProcessIdentity(r).matches
  );
  const active = runningTarget.length ? runningTarget[runningTarget.length - 1] : null;
  let oldVersion = (active && active.version) || state.currentVersion || null;
  let oldReleaseDir = (active && active.releaseDir) || currentLink || null;
  if (!oldVersion && oldReleaseDir) {
    const mPath = path.join(oldReleaseDir, 'release-manifest.json');
    if (fs.existsSync(mPath)) oldVersion = JSON.parse(fs.readFileSync(mPath, 'utf8')).version;
  }
  if (oldVersion) {
    const canonical = path.join(path.resolve(baseDir), 'releases', String(oldVersion));
    if (fs.existsSync(canonical)) oldReleaseDir = canonical;
  }
  return {
    oldVersion: oldVersion || null,
    oldReleaseDir: oldReleaseDir || null,
    currentLink,
    runningTarget: runningTarget.map(publicLedgerView),
    state,
  };
}

async function runDeploy(args) {
  const baseDir = path.resolve(args.baseDir || '');
  let dbConnectionAttempted = false;
  let failureStage = 'SAFETY_GATE';

  try {
    if (!args.baseDir) throw makeError('BASE_DIR_REQUIRED', '必须指定 --base-dir');
    // —— 门禁顺序：端口与库名先于任何文件写入、网络/DB 连接与进程操作 ——
    const port = assertSafePort(args.port);
    const candidatePort = assertSafePort(args.candidatePort !== undefined ? args.candidatePort : port + 1);
    if (port === candidatePort) throw makeError('PORT_CONFLICT', `--port 与 --candidate-port 不能相同: ${port}`);
    const dbName = assertSafeDbName(args.dbName || process.env.DB_NAME);
    const dbCfg = parseDbConfig(args);

    if (args.sourceDir) resolveServerSourceDir(args.sourceDir);
    else if (args.release) {
      if (!fs.existsSync(args.release) || !fs.existsSync(path.join(args.release, 'release-manifest.json'))) {
        throw makeError('RELEASE_NOT_FOUND', `--release 目录无效或缺 release-manifest.json: ${args.release}`);
      }
    } else {
      throw makeError('SOURCE_OR_RELEASE_REQUIRED', 'deploy 必须指定 --source-dir 或 --release');
    }

    failureStage = 'PRECHECK';
    ensureBaseDirs(baseDir);
    const secrets = getOrCreateRehearsalJwtSecrets(baseDir);
    const old = findOldRuntime(baseDir, port);

    // 目标端口若有监听者，必须全部是本 ledger 中身份核验通过的进程，绝不接管不明进程
    const targetListeners = getListeningPids(port);
    if (targetListeners.length > 0) {
      const trackedPids = old.runningTarget.map((r) => r.pid);
      const untracked = targetListeners.filter((pid) => !trackedPids.includes(pid));
      if (untracked.length > 0 || trackedPids.length === 0) {
        throw makeError('PORT_OCCUPIED_BY_UNTRACKED_PROCESS', `目标端口 ${port} 被非本 ledger 进程监听 (${untracked.join(',')})，拒绝部署`);
      }
    }

    // 源/release 完整性 + DB 连通性预检
    dbConnectionAttempted = true;
    await checkDbConnectivity(dbCfg, dbName);

    const candidateListeners = getListeningPids(candidatePort);
    if (candidateListeners.length > 0) {
      throw makeError('CANDIDATE_PORT_IN_USE', `候选端口 ${candidatePort} 已被占用（PID: ${candidateListeners.join(',')}），拒绝占用`);
    }

    // 部署前备份 hook（可选；未配置标注 SKIPPED_NOT_CONFIGURED）
    failureStage = 'PRE_BACKUP';
    const backup = await runPreBackupHook({
      baseDir,
      scriptPath: args.preBackupCmd,
      extraArgs: args.preBackupArg || [],
      dbCfg,
      dbName,
      version: args.version,
    });

    if (backup.backupStep === 'FAILED') {
      writeState(baseDir, {
        currentVersion: old.oldVersion, previousVersion: old.state.previousVersion || null,
        port, dbName, lastDeployStatus: 'FAILED_PRE_BACKUP', backupStep: backup.backupStep,
      });
      const failReport = {
        ok: false, status: 'FAILED', failureStage: 'PRE_BACKUP', backupStep: backup.backupStep,
        preBackup: backup.preBackup, currentVersion: old.oldVersion, previousVersion: old.oldVersion,
        version: args.version, oldVersionUntouched: true, dbConnectionAttempted,
      };
      appendHistory(baseDir, { action: 'deploy', ...failReport, port, candidatePort });
      return { exitCode: 1, report: failReport };
    }

    // 构建或定位 release（含同版本哈希防混叠与 manifest 哈希校验）
    failureStage = 'BUILD_RELEASE';
    let manifest;
    if (args.sourceDir) {
      manifest = buildRelease({
        baseDir,
        sourceDir: args.sourceDir,
        version: args.version,
        frontendDist: args.frontendDist,
        nodeModulesDir: args.nodeModulesDir,
        gitSha: args.gitSha,
      });
    } else {
      const srcDir = path.resolve(args.release);
      const srcManifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'release-manifest.json'), 'utf8'));
      const srcVerify = verifyRelease(srcDir);
      if (!srcVerify.ok) throw makeError('RELEASE_VERIFY_FAILED', '外部 --release manifest 哈希校验失败');
      if (args.version && args.version !== srcManifest.version) {
        throw makeError('VERSION_MISMATCH', `--version (${args.version}) 与 release manifest.version (${srcManifest.version}) 不一致`);
      }
      const canonical = path.join(baseDir, 'releases', srcManifest.version);
      if (sameFsPath(srcDir, canonical)) {
        manifest = { ...srcManifest, releaseDir: canonical };
      } else {
        const webDist = path.join(srcDir, 'web-dist');
        manifest = buildRelease({
          baseDir,
          sourceDir: path.join(srcDir, 'server'),
          version: srcManifest.version,
          frontendDist: fs.existsSync(webDist) ? webDist : undefined,
          nodeModulesDir: args.nodeModulesDir,
          gitSha: srcManifest.gitSha,
        });
      }
    }
    const relVerify = verifyRelease(manifest.releaseDir);
    if (!relVerify.ok) throw makeError('RELEASE_VERIFY_FAILED', 'release manifest 哈希校验失败');

    const version = manifest.version;
    const releaseDir = manifest.releaseDir;
    const startedAt = Date.now();
    const healthTimeoutMs = args.healthTimeoutMs !== undefined ? Number(args.healthTimeoutMs) : 15000;
    const stabilityMs = args.stabilityMs !== undefined ? Number(args.stabilityMs) : 900;
    const keepRunning = args.keepRunning !== false;

    // —— 阶段 1：候选端口验证（不影响目标端口旧版本） ——
    failureStage = 'CANDIDATE_VERIFY';
    const cand = await startAndVerifyOnPort({
      baseDir, releaseDir, port: candidatePort, role: 'candidate',
      dbCfg, dbName, secrets,
      faultMode: args.faultMode || '',
      healthTimeoutMs, stabilityMs,
    });
    let candPortAfter = getListeningPids(candidatePort);
    if (!cand.ok || candPortAfter.length > 0) {
      await stopLedgerEntriesForPort(baseDir, candidatePort).catch(() => null);
      candPortAfter = getListeningPids(candidatePort);
    }

    if (!cand.ok) {
      // 自动清理候选进程；原目标端口旧版本继续运行，current 不变
      const oldStillHealthy = old.oldVersion
        ? await require('./healthcheck.cjs').waitForHealthy({
          url: `http://127.0.0.1:${port}/healthz`,
          timeoutMs: 5000, intervalMs: 250, expectRelease: old.oldVersion,
        })
        : true;
      const currentAfter = getCurrentReleaseDir(baseDir);
      const currentUnchanged = old.oldReleaseDir ? sameFsPath(currentAfter, old.oldReleaseDir) : !currentAfter;
      writeState(baseDir, {
        currentVersion: old.oldVersion,
        previousVersion: old.state.previousVersion || null,
        port, candidatePort, dbName,
        lastDeployStatus: 'FAILED',
        lastFailedVersion: version,
        lastFailureStage: cand.stage,
        backupStep: backup.backupStep,
      });
      const failReport = {
        ok: false,
        status: 'FAILED',
        outcome: 'CANDIDATE_FAILED_OLD_VERSION_UNCHANGED',
        failureStage: cand.stage,
        version,
        attemptedVersion: version,
        currentVersion: old.oldVersion,
        previousVersion: old.oldVersion,
        port,
        candidatePort,
        backupStep: backup.backupStep,
        candidateHealthOk: Boolean(cand.health && cand.health.ok),
        candidateSmoke: cand.smoke ? { passed: cand.smoke.passed, failed: cand.smoke.failed } : null,
        candidateCleanedUp: candPortAfter.length === 0,
        oldVersionStillHealthy: oldStillHealthy,
        currentUnchanged,
        currentLink: currentAfter,
        dbConnectionAttempted,
        durationMs: Date.now() - startedAt,
      };
      appendHistory(baseDir, { action: 'deploy', ...failReport, logPath: cand.logPath || null });
      return { exitCode: 1, report: failReport };
    }

    // —— 阶段 2：切流（停旧 ledger → 切 current → 起新版 → 健康+冒烟） ——
    failureStage = 'CUTOVER';
    await stopLedgerEntriesForPort(baseDir, port);
    switchCurrent(baseDir, releaseDir);
    writeState(baseDir, {
      currentVersion: version,
      previousVersion: old.oldVersion || old.state.previousVersion || null,
      port, candidatePort, dbName,
      currentReleaseDir: releaseDir,
      lastDeployStatus: 'CUTOVER_IN_PROGRESS',
      backupStep: backup.backupStep,
    });

    const targetRes = await startAndVerifyOnPort({
      baseDir, releaseDir, port, role: 'target',
      dbCfg, dbName, secrets,
      faultMode: args.faultMode || '',
      healthTimeoutMs, stabilityMs,
    });

    if (targetRes.ok) {
      const currentAfter = getCurrentReleaseDir(baseDir);
      writeState(baseDir, {
        currentVersion: version,
        previousVersion: old.oldVersion || old.state.previousVersion || null,
        port, candidatePort, dbName,
        currentReleaseDir: releaseDir,
        lastDeployStatus: 'DEPLOYED',
        lastError: null,
        backupStep: backup.backupStep,
      });
      const report = {
        ok: true,
        status: 'DEPLOYED',
        version,
        currentVersion: version,
        previousVersion: old.oldVersion || null,
        releaseId: manifest.releaseId,
        pid: targetRes.pid,
        port,
        candidatePort,
        candidatePortFree: getListeningPids(candidatePort).length === 0,
        currentLink: currentAfter,
        currentVersionDir: currentAfter ? path.basename(currentAfter) : null,
        backupStep: backup.backupStep,
        preBackup: backup.preBackup,
        health: targetRes.health.last.body,
        smoke: summarizeSmoke(targetRes.smoke),
        manifestVerified: true,
        reusedRelease: Boolean(manifest.reused),
        keptRunning: keepRunning,
        durationMs: Date.now() - startedAt,
      };
      appendHistory(baseDir, { action: 'deploy', ...report, preBackup: undefined });
      if (!keepRunning) {
        await stopLedgerEntriesForPort(baseDir, port);
        writeState(baseDir, { lastDeployStatus: 'DEPLOYED_STOPPED' });
      }
      return { exitCode: 0, report };
    }

    // —— 切流后失败：立即回切 current 并在目标端口重启旧版本 ——
    failureStage = 'AUTO_ROLLBACK';
    await stopLedgerEntriesForPort(baseDir, port).catch(() => null);
    let restored = false;
    let restoreDetail = null;
    if (old.oldReleaseDir && old.oldVersion) {
      switchCurrent(baseDir, old.oldReleaseDir);
      restoreDetail = await startAndVerifyOnPort({
        baseDir, releaseDir: old.oldReleaseDir, port, role: 'target',
        dbCfg, dbName, secrets, faultMode: '',
        healthTimeoutMs, stabilityMs,
      });
      restored = Boolean(restoreDetail.ok);
    } else if (fs.existsSync(path.join(baseDir, 'current'))) {
      try { fs.unlinkSync(path.join(baseDir, 'current')); } catch (_) { /* ignore */ }
    }
    const status = restored ? 'ROLLED_BACK' : (old.oldVersion ? 'ROLLBACK_FAILED' : 'FAILED_NO_PREVIOUS_VERSION');
    writeState(baseDir, {
      currentVersion: restored ? old.oldVersion : null,
      previousVersion: old.oldVersion,
      port, candidatePort, dbName,
      lastDeployStatus: status,
      lastFailedVersion: version,
      lastFailureStage: targetRes.stage,
      backupStep: backup.backupStep,
    });
    const report = {
      ok: false,
      status,
      failureStage: targetRes.stage,
      attemptedVersion: version,
      currentVersion: restored ? old.oldVersion : null,
      rolledBackTo: restored ? old.oldVersion : null,
      restoredHealthy: restored,
      oldVersionExpectReleaseChecked: restored ? old.oldVersion : null,
      port,
      candidatePort,
      backupStep: backup.backupStep,
      failedTargetSmoke: targetRes.smoke ? summarizeSmoke(targetRes.smoke) : null,
      restoreSmoke: restoreDetail && restoreDetail.smoke ? summarizeSmoke(restoreDetail.smoke) : null,
      durationMs: Date.now() - startedAt,
    };
    appendHistory(baseDir, { action: 'deploy', ...report, targetSmoke: undefined });
    return { exitCode: 1, report };
  } catch (err) {
    const secrets = args.dbPassword ? [String(args.dbPassword)] : [];
    return {
      exitCode: 1,
      report: {
        ok: false,
        status: failureStage === 'SAFETY_GATE' ? 'REJECTED_BY_SAFETY_GATE' : 'FAILED',
        failureStage: err.stage || failureStage,
        code: err.code || 'ERROR',
        error: redactText(err.message || String(err), secrets),
        dbConnectionAttempted,
        baseDir: args.baseDir || null,
      },
    };
  }
}

async function runStop(args) {
  const baseDir = path.resolve(args.baseDir || '');
  if (!args.baseDir) throw makeError('BASE_DIR_REQUIRED', '必须指定 --base-dir');
  const portFilter = args.port !== undefined ? assertSafePort(args.port) : null;
  const ledger = readLedger(baseDir);
  const targets = ledger.processes.filter((r) =>
    r.status === 'running' && (portFilter === null || Number(r.port) === portFilter)
  );
  const stopped = [];
  const failedToStop = [];
  for (const r of targets) {
    try {
      const res = await stopLedgerProcess(baseDir, r.recordId);
      if (res.refused) failedToStop.push({ pid: r.pid, reason: res.reason });
      else stopped.push(res);
    } catch (err) {
      failedToStop.push({ pid: r.pid, reason: err.code || err.message });
    }
  }
  const ledgerPorts = [...new Set(ledger.processes.map((r) => Number(r.port)))].filter((p) => p !== PROD_PORT);
  const remainingLedgerListeners = [];
  for (const p of ledgerPorts) {
    for (const pid of getListeningPids(p)) {
      const owned = ledger.processes.some((r) => Number(r.port) === p && r.pid === pid);
      if (owned) remainingLedgerListeners.push({ port: p, pid });
    }
  }
  const stateExists = fs.existsSync(path.join(baseDir, 'state.json'));
  if (stateExists) writeState(baseDir, { lastStopAllAt: new Date().toISOString() });
  if (fs.existsSync(path.join(baseDir, 'deploy-history.jsonl'))) {
    appendHistory(baseDir, {
      action: 'stop', ok: failedToStop.length === 0 && remainingLedgerListeners.length === 0,
      stoppedPids: stopped.map((s) => s.pid), failedToStop, remainingLedgerListeners,
    });
  }
  return {
    ok: failedToStop.length === 0 && remainingLedgerListeners.length === 0,
    stoppedCount: stopped.length,
    stopped,
    failedToStop,
    remainingLedgerListeners,
    port5876Listeners: getListeningPids(PROD_PORT),
  };
}

function runStatus(args) {
  const baseDir = path.resolve(args.baseDir || '');
  if (!args.baseDir) throw makeError('BASE_DIR_REQUIRED', '必须指定 --base-dir');
  const state = readState(baseDir);
  const currentLink = getCurrentReleaseDir(baseDir);
  const relRoot = path.join(baseDir, 'releases');
  const releases = fs.existsSync(relRoot)
    ? fs.readdirSync(relRoot).filter((d) => !d.startsWith('.')).sort().map((d) => {
      const mPath = path.join(relRoot, d, 'release-manifest.json');
      if (!fs.existsSync(mPath)) return { dir: d, valid: false };
      const m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
      return { dir: d, version: m.version, releaseId: m.releaseId, contentHash: m.contentHash, frontendIncluded: Boolean(m.frontendIncluded), valid: true };
    })
    : [];
  const ledger = readLedger(baseDir);
  const processes = ledger.processes.map((r) => {
    const view = publicLedgerView(r);
    const alive = verifyLedgerProcessIdentity(r).alive;
    return { ...view, aliveNow: alive };
  });
  const historyFile = path.join(baseDir, 'deploy-history.jsonl');
  const historyLines = fs.existsSync(historyFile)
    ? fs.readFileSync(historyFile, 'utf8').trim().split(/\r?\n/).filter(Boolean)
    : [];
  return {
    ok: true,
    baseDir,
    currentVersion: state.currentVersion || null,
    previousVersion: state.previousVersion || null,
    lastDeployStatus: state.lastDeployStatus || null,
    currentLink,
    currentLinkDir: currentLink ? path.basename(currentLink) : null,
    port: state.port || null,
    candidatePort: state.candidatePort || null,
    dbName: state.dbName || null,
    releases,
    processes,
    historyCount: historyLines.length,
    lastHistory: historyLines.length ? JSON.parse(historyLines[historyLines.length - 1]) : null,
    port5876Listeners: getListeningPids(PROD_PORT),
  };
}

function printUsage() {
  console.log(`Usage:
  node deploy-release.cjs deploy --base-dir <dir> (--source-dir <dir> | --release <dir>) --version <ver>
      --port <port> --candidate-port <port> --db-name <test_*> [--db-host 127.0.0.1] [--db-port 5432]
      [--db-user postgres] [--db-password <pwd>] [--fault-mode health503|crash-on-start]
      [--frontend-dist <dir>] [--node-modules-dir <dir>] [--git-sha <sha>]
      [--pre-backup-cmd <script.cjs> [--pre-backup-arg <arg> ...]] [--keep-running true|false]
  node deploy-release.cjs stop --base-dir <dir> [--port <port>]   # 不加 --port 时停止本 baseDir ledger 内全部进程
  node deploy-release.cjs status --base-dir <dir>`);
}

async function main() {
  const argv = process.argv.slice(2);
  let sub = 'deploy';
  if (argv[0] && !argv[0].startsWith('--')) {
    sub = argv[0];
    argv.shift();
  }
  const args = parseArgs(argv, { booleans: BOOLEAN_OPTS, arrays: ARRAY_OPTS });
  if (args.help) { printUsage(); return; }

  if (sub === 'status') {
    const res = runStatus(args);
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (sub === 'stop') {
    try {
      const res = await runStop(args);
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exitCode = 1;
    } catch (err) {
      console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
      process.exitCode = 1;
    }
    return;
  }
  if (sub !== 'deploy') {
    console.log(JSON.stringify({ ok: false, code: 'UNKNOWN_SUBCOMMAND', error: `未知子命令: ${sub}` }));
    process.exitCode = 1;
    return;
  }
  const { exitCode, report } = await runDeploy(args);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = exitCode;
}

if (require.main === module) {
  main().catch((err) => {
    console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
    process.exitCode = 1;
  });
}

module.exports = {
  parseDbConfig,
  withPgClient,
  checkDbConnectivity,
  mintSmokeToken,
  startReleaseChild,
  stopLedgerEntriesForPort,
  startAndVerifyOnPort,
  runPreBackupHook,
  findOldRuntime,
  runDeploy,
  runStop,
  runStatus,
};
