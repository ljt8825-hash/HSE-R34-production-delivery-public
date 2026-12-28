#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 隔离环境真实部署与回滚演练脚本。
 * 运行方式：node scripts/r05/test-r05-wpe-deploy-drill.cjs
 *
 * 绝对边界：
 * - 只连接 127.0.0.1 PostgreSQL 的 test_ 业务库（postgres 仅用于 CREATE/DROP 本演练 test_ 库的维护语句）；
 * - 绝不请求/停止/重启 5876，绝不触碰 HSE-Backend 计划任务，绝不读 G:\hse-dashboard\server\.env；
 * - 不修改主工作区、其它 worktree、D 盘文件内容；WP-C db-backup.cjs 仅以只读外部路径作为 --pre-backup-cmd 调用；
 * - 所有子进程用 spawn / spawnSync 数组参数（shell:false）；所有服务在 finally 中统一关闭并核验。
 *
 * 产出：
 * - C:\Users\honey\AppData\Local\Temp\r05-logs\wpe-drill-result.json（完整演练证据 JSON）
 * - C:\Users\honey\AppData\Local\Temp\r05-logs\wpe-*.log（运行与 CLI 原始日志）
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert/strict');
const { spawn, spawnSync, execFileSync } = require('child_process');

const WORKTREE = path.resolve(__dirname, '..', '..');
const BASELINE_SHA = 'f23a305a6311b757541bef2568fd3ebda6b8dc05';
const STAGE_ROOT = 'C:/Users/honey/AppData/Local/Temp/r05-wpe-stage';
const BASE_DIR = 'C:/Users/honey/AppData/Local/Temp/r05-wpe-rehearsal';
const VITE_DIST = 'C:/Users/honey/AppData/Local/Temp/r05-wpe-vite-dist';
const LOG_DIR = 'C:/Users/honey/AppData/Local/Temp/r05-logs';
const DRILL_RESULT_PATH = path.join(LOG_DIR, 'wpe-drill-result.json');
const VITE_META_PATH = path.join(LOG_DIR, 'wpe-vite-build-meta.json');
const VITE_LOG_PATH = path.join(LOG_DIR, 'wpe-vite-build.log');
const DRILL_LOG_PATH = path.join(LOG_DIR, 'wpe-drill.log');

const DB_NAME = 'test_hse_r05_wpe_drill';
const TEMPLATE_DB = 'test_hse_r04_p06_ui';
const PG = { host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only' };
const PORT = 5951;
const CANDIDATE_PORT = 5952;
const STATIC_PORT = 5953;
const WEBHOOK_PORT = 5958;
const CLOSED_ALERT_PORT = 5959;
const TOWNSHIP_FILTER = 'TX-R05E';
const WPC_BACKUP_SCRIPT = 'G:/hse-worktrees/hse-r05-wpc-wt/scripts/deploy/db-backup.cjs';

const lib = require(path.join(WORKTREE, 'scripts', 'deploy', 'release-lib.cjs'));
const { buildRelease, verifyRelease } = require(path.join(WORKTREE, 'scripts', 'deploy', 'build-release.cjs'));
const deployCliModule = require(path.join(WORKTREE, 'scripts', 'deploy', 'deploy-release.cjs'));
const { Client } = require(require.resolve('pg', { paths: [path.join(WORKTREE, 'server')] }));

lib.assertSafePort(PORT);
lib.assertSafePort(CANDIDATE_PORT);
lib.assertSafePort(STATIC_PORT);
lib.assertSafePort(WEBHOOK_PORT);
lib.assertSafePort(CLOSED_ALERT_PORT);
lib.assertSafeDbName(DB_NAME);

const checkResults = [];
const stepResults = {};
let logStream = null;

function writeLog(line) {
  const text = `[${new Date().toISOString()}] ${line}\n`;
  if (logStream) logStream.write(text);
  process.stdout.write(text);
}

async function check(section, name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    checkResults.push({ section, name, pass: true, durationMs: Date.now() - started });
    writeLog(`PASS [${section}] ${name}`);
    return detail;
  } catch (err) {
    checkResults.push({
      section, name, pass: false, durationMs: Date.now() - started,
      error: err.message, code: err.code || null,
    });
    writeLog(`FAIL [${section}] ${name}: ${err.message}`);
    throw err;
  }
}

function runCliSync(scriptName, args, label, timeoutMs = 180000) {
  const scriptPath = path.join(WORKTREE, 'scripts', 'deploy', scriptName);
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  const logFile = path.join(LOG_DIR, `wpe-cli-${label}.log`);
  fs.writeFileSync(logFile, `cmd: ${process.execPath} ${scriptPath} ${args.join(' ')}\nexit=${res.status} signal=${res.signal}\n--- stdout ---\n${res.stdout || ''}\n--- stderr ---\n${res.stderr || ''}\n`, 'utf8');
  let json = null;
  try { json = JSON.parse(String(res.stdout || '').trim()); } catch (_) { /* leave null */ }
  return {
    exitCode: typeof res.status === 'number' ? res.status : -1,
    signal: res.signal || null,
    error: res.error ? String(res.error.message) : null,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    json,
    logFile,
  };
}

function runNodeAsync(scriptName, args, extraEnv = {}, timeoutMs = 30000) {
  const scriptPath = path.join(WORKTREE, 'scripts', 'deploy', scriptName);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      shell: false,
      windowsHide: true,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let errOut = '';
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        try { child.kill('SIGKILL'); } catch (_) { /* ignore */ }
      }
    }, timeoutMs);
    child.stdout.on('data', (c) => { out += c.toString('utf8').slice(0, 2 * 1024 * 1024); });
    child.stderr.on('data', (c) => { errOut += c.toString('utf8').slice(0, 2 * 1024 * 1024); });
    child.on('close', (code, signal) => {
      done = true;
      clearTimeout(timer);
      resolve({ exitCode: typeof code === 'number' ? code : -1, signal: signal || null, stdout: out, stderr: errOut });
    });
  });
}

async function httpGet(url, headers = {}) {
  return lib.httpRequestJson({ url, method: 'GET', headers, timeoutMs: 8000 });
}

async function pgConnect(database) {
  assert.ok(database.startsWith('test_') || database === 'postgres', `禁止连接非测试库: ${database}`);
  const client = new Client({ ...PG, database, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
  await client.connect();
  return client;
}

/** 直接从 Git blob 导出指定 commit 的 server/ 目录（避免 Windows tar/quotepath 中文文件名编码问题） */
function exportGitServerTree(gitSha, destDir) {
  const ls = execFileSync('git', [
    '-c', 'core.quotepath=false', 'ls-tree', '-r', '-z', gitSha, '--', 'server',
  ], { cwd: WORKTREE, encoding: 'utf8', shell: false, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const entries = ls.split('\0').filter(Boolean).map((rec) => {
    const tab = rec.indexOf('\t');
    const parts = rec.slice(0, tab).split(' ');
    return { mode: parts[0], type: parts[1], sha: parts[2], filePath: rec.slice(tab + 1) };
  }).filter((e) => e.type === 'blob' && e.filePath.startsWith('server/'));
  const input = Buffer.from(entries.map((e) => e.sha).join('\n') + '\n', 'utf8');
  const batch = spawnSync('git', ['cat-file', '--batch'], {
    cwd: WORKTREE, input, encoding: 'buffer', shell: false, windowsHide: true, maxBuffer: 512 * 1024 * 1024,
  });
  if (batch.status !== 0) throw new Error(`git cat-file --batch 失败: ${String(batch.stderr)}`);
  let off = 0;
  let bytesTotal = 0;
  for (const e of entries) {
    const nl = batch.stdout.indexOf(10, off);
    const header = batch.stdout.slice(off, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    const start = nl + 1;
    const buf = batch.stdout.slice(start, start + size);
    const dest = path.join(destDir, ...e.filePath.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    bytesTotal += size;
    off = start + size + 1;
  }
  return { exportedFiles: entries.length, bytesTotal, destDir, gitSha };
}

function copyDirNoLinks(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (name === 'node_modules' || name === '.env' || name === 'logs' || name === 'uploads') continue;
    const s = path.join(src, name);
    const d = path.join(dest, name);
    const st = fs.lstatSync(s);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) copyDirNoLinks(s, d);
    else if (st.isFile()) fs.copyFileSync(s, d);
  }
}

function runUnitChecks() {
  const unit = { checks: [] };
  const add = (name, ok) => {
    unit.checks.push({ name, pass: Boolean(ok) });
    assert.ok(ok, `unit check failed: ${name}`);
  };
  for (const bad of [5876, '5876', 80, 1023, 0, 65536, 'abc']) {
    let threw = false;
    try { lib.assertSafePort(bad); } catch (e) { threw = e.code === 'UNSAFE_PORT'; }
    add(`assertSafePort(${JSON.stringify(bad)}) rejects`, threw);
  }
  add('assertSafePort(5951) accepts', lib.assertSafePort(5951) === 5951);
  for (const badDb of ['safety_dashboard', 'test_safety_dashboard', 'hse_db', 'postgres', 'ningjin_hse']) {
    let threw = false;
    try { lib.assertSafeDbName(badDb); } catch (e) { threw = e.code === 'UNSAFE_DB_NAME'; }
    add(`assertSafeDbName(${badDb}) rejects`, threw);
  }
  const p = lib.parseArgs(['--pre-backup-arg', '--db', '--pre-backup-arg=x', '--keep-running', 'false'], { arrays: ['pre-backup-arg'], booleans: ['keep-running'] });
  add('parseArgs pre-backup-arg consumes flag-like values', p.preBackupArg.join(',') === '--db,x' && p.keepRunning === false);

  // manifest 防篡改 + 同版本防覆盖单测（独立临时 baseDir，不污染演练 releases）
  const mBase = path.join(STAGE_ROOT, 'manifest-unit-base');
  lib.safeRemoveTree(mBase);
  const fakeServer = path.join(mBase, 'fake-src', 'server');
  fs.mkdirSync(path.join(fakeServer, 'config'), { recursive: true });
  fs.mkdirSync(path.join(fakeServer, 'middleware'), { recursive: true });
  fs.writeFileSync(path.join(fakeServer, 'app.js'), 'module.exports = {};');
  fs.writeFileSync(path.join(fakeServer, 'package.json'), '{"name":"unit"}');
  fs.writeFileSync(path.join(fakeServer, 'config', 'db.js'), 'module.exports = {};');
  fs.writeFileSync(path.join(fakeServer, 'middleware', 'auth.js'), 'module.exports = {};');
  fs.writeFileSync(path.join(fakeServer, '.env'), 'SECRET=CHANGE_ME');
  const fakeFe = path.join(mBase, 'fe');
  fs.mkdirSync(fakeFe, { recursive: true });
  fs.writeFileSync(path.join(fakeFe, 'index.html'), '<html>unit</html>');
  const m = buildRelease({ baseDir: path.join(mBase, 'base'), sourceDir: fakeServer, version: '9.8.7', frontendDist: fakeFe });
  add('buildRelease excludes .env and creates junctions', !fs.existsSync(path.join(m.releaseDir, 'server', '.env')) &&
    fs.lstatSync(path.join(m.releaseDir, 'server', 'node_modules')).isSymbolicLink());
  add('verifyRelease passes on clean build', verifyRelease(m.releaseDir).ok === true);
  fs.appendFileSync(path.join(m.releaseDir, 'server', 'app.js'), '//tamper');
  add('verifyRelease detects sha256 tamper', verifyRelease(m.releaseDir).ok === false);
  fs.copyFileSync(path.join(fakeServer, 'app.js'), path.join(m.releaseDir, 'server', 'app.js'));
  fs.writeFileSync(path.join(fakeServer, 'extra.js'), 'module.exports=2;');
  let conflict = false;
  try { buildRelease({ baseDir: path.join(mBase, 'base'), sourceDir: fakeServer, version: '9.8.7', frontendDist: fakeFe }); } catch (e) { conflict = e.code === 'RELEASE_VERSION_CONFLICT'; }
  add('same version different content rejected (RELEASE_VERSION_CONFLICT)', conflict);
  add('existing release unchanged after conflict', verifyRelease(m.releaseDir).ok === true);
  lib.safeRemoveTree(mBase);

  unit.passed = unit.checks.filter((c) => c.pass).length;
  unit.total = unit.checks.length;
  unit.ok = unit.passed === unit.total;
  return unit;
}

function runViteBuildOnce() {
  const forceVite = process.argv.includes('--force-vite-build');
  if (!forceVite && fs.existsSync(VITE_META_PATH)) {
    const cached = JSON.parse(fs.readFileSync(VITE_META_PATH, 'utf8'));
    if (cached && cached.attempted) {
      cached.reusedPreviousSingleAttempt = true;
      return cached;
    }
  }
  const appDir = path.join(WORKTREE, '安全看板vben', 'apps', 'web-naive');
  const localBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
  const rootBin = path.join(WORKTREE, '安全看板vben', 'node_modules', 'vite', 'bin', 'vite.js');
  let viteBin = localBin;
  let resolutionNote = '使用 apps/web-naive/node_modules/vite/bin/vite.js';
  if (!fs.existsSync(localBin)) {
    viteBin = rootBin;
    resolutionNote = 'apps/web-naive/node_modules/vite 未直接提升（pnpm 工作区），同一 cwd 下解析到工作区真实二进制 ../../node_modules/vite/bin/vite.js 执行一次真实构建';
  }
  lib.assertSafePort(5951); // sanity gate before build
  lib.safeRemoveTree(VITE_DIST);
  const buildArgs = [viteBin, 'build', '--outDir', VITE_DIST, '--emptyOutDir'];
  const started = Date.now();
  writeLog(`Running single Vben vite build attempt (timeout 6min): node ${buildArgs.join(' ')} (cwd=${appDir})`);
  const res = spawnSync(process.execPath, buildArgs, {
    cwd: appDir,
    env: { ...process.env, NODE_ENV: 'production', NO_COLOR: '1', FORCE_COLOR: '0' },
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: 6 * 60 * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const combined = `$ node ${buildArgs.join(' ')}\nexit=${res.status} signal=${res.signal} durationMs=${durationMs}\n--- stdout ---\n${res.stdout || ''}\n--- stderr ---\n${res.stderr || ''}\n`;
  fs.writeFileSync(VITE_LOG_PATH, combined, 'utf8');
  const lines = combined.split(/\r?\n/).filter((l) => l.trim());
  const logTailSummary = lines.slice(-25).join('\n').slice(-6000);
  const indexExists = fs.existsSync(path.join(VITE_DIST, 'index.html'));
  const timedOut = Boolean(res.error && res.error.code === 'ETIMEDOUT');
  const meta = {
    attempted: true,
    attemptedOnlyOnce: true,
    command: [process.execPath, ...buildArgs],
    cwd: appDir,
    requestedRelativeVitePath: 'node_modules/vite/bin/vite.js',
    resolvedViteBin: viteBin,
    resolutionNote,
    exitCode: typeof res.status === 'number' ? res.status : null,
    signal: res.signal || null,
    timedOut,
    spawnError: res.error ? String(res.error.message) : null,
    success: res.status === 0 && !res.error && !timedOut && indexExists,
    durationMs,
    logPath: VITE_LOG_PATH,
    logTailSummary,
    distDir: VITE_DIST,
    indexHtmlSha256: indexExists ? lib.sha256File(path.join(VITE_DIST, 'index.html')) : null,
    ranAt: new Date().toISOString(),
  };
  fs.writeFileSync(VITE_META_PATH, JSON.stringify(meta, null, 2), 'utf8');
  writeLog(`Vite build finished: success=${meta.success} exitCode=${meta.exitCode} durationMs=${durationMs}`);
  return meta;
}

async function setupIsolatedDb() {
  const admin = await pgConnect('postgres');
  try {
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()', [DB_NAME]);
    await admin.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    let templateConns = -1;
    for (let i = 0; i < 20; i++) {
      const r = await admin.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1', [TEMPLATE_DB]);
      templateConns = r.rows[0].n;
      if (templateConns === 0) break;
      await lib.sleep(500);
    }
    assert.strictEqual(templateConns, 0, `模板库 ${TEMPLATE_DB} 仍有活动连接 (${templateConns})，拒绝克隆`);
    await admin.query(`CREATE DATABASE "${DB_NAME}" TEMPLATE "${TEMPLATE_DB}"`);
  } finally {
    await admin.end();
  }
  const c = await pgConnect(DB_NAME);
  try {
    const dbRow = await c.query('SELECT current_database() AS db');
    assert.strictEqual(dbRow.rows[0].db, DB_NAME);
    const tables = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
    const tableNames = tables.rows.map((r) => r.table_name);
    assert.strictEqual(tableNames.length, 19, `期望 19 张表，实际 ${tableNames.length}`);
    return { database: DB_NAME, tableCount: tableNames.length, tables: tableNames, templateDb: TEMPLATE_DB, templateConnectionsBeforeClone: 0 };
  } finally {
    await c.end();
  }
}

async function insertPatrolRow(clientRequestId, content, secondsAgo) {
  assert.ok(clientRequestId.startsWith('R05E-DRILL-'));
  const c = await pgConnect(DB_NAME);
  try {
    // 核对必填列（NOT NULL 且无默认值）后再插入
    const cols = await c.query(
      `SELECT column_name, is_nullable, column_default, data_type FROM information_schema.columns
       WHERE table_schema='public' AND table_name='r04_grid_inspection_records' ORDER BY ordinal_position`
    );
    const requiredNoDefault = cols.rows.filter((r) => r.is_nullable === 'NO' && r.column_default === null).map((r) => r.column_name);
    const insertCols = ['client_request_id', 'township_code', 'inspector_employee_id', 'inspected_at', 'content'];
    for (const reqCol of requiredNoDefault) assert.ok(insertCols.includes(reqCol), `必填列未覆盖: ${reqCol}`);
    const emp = await c.query('SELECT id FROM public.employee ORDER BY id LIMIT 1');
    assert.ok(emp.rows.length > 0, '测试库无可用 employee.id 作为 FK 夹具引用');
    const fkEmployeeId = emp.rows[0].id;
    const ins = await c.query(
      `INSERT INTO public.r04_grid_inspection_records
        (client_request_id, township_code, inspector_employee_id, inspected_at, content)
       VALUES ($1, $2, $3, NOW() - ($4 || ' seconds')::interval, $5)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING id, client_request_id`,
      [clientRequestId, TOWNSHIP_FILTER, fkEmployeeId, String(secondsAgo), content]
    );
    const verify = await c.query(
      'SELECT id, client_request_id, township_code, inspector_employee_id, content FROM public.r04_grid_inspection_records WHERE client_request_id=$1',
      [clientRequestId]
    );
    assert.strictEqual(verify.rows.length, 1);
    return { inserted: ins.rows.length === 1, requiredColumnsChecked: requiredNoDefault, insertColumns: insertCols, row: verify.rows[0] };
  } finally {
    await c.end();
  }
}

async function queryDrillRowsSql() {
  const c = await pgConnect(DB_NAME);
  try {
    const r = await c.query(
      'SELECT client_request_id, township_code, content FROM public.r04_grid_inspection_records WHERE township_code=$1 ORDER BY client_request_id',
      [TOWNSHIP_FILTER]
    );
    return r.rows;
  } finally {
    await c.end();
  }
}

async function queryDrillRowsViaApi(baseDir, port, versionHint) {
  const releaseDir = path.join(baseDir, 'releases', versionHint);
  const secrets = lib.getOrCreateRehearsalJwtSecrets(baseDir);
  const dbCfg = { host: PG.host, port: PG.port, user: PG.user, password: PG.password };
  const minted = await deployCliModule.mintSmokeToken(releaseDir, dbCfg, DB_NAME, secrets);
  assert.ok(minted && minted.token, '无法为真实 admin 用户签发测试 JWT');
  const url = `http://127.0.0.1:${port}/api/hse/v1/patrol/records?townshipCode=${TOWNSHIP_FILTER}&page=1&pageSize=100`;
  const res = await httpGet(url, { Authorization: `Bearer ${minted.token}` });
  assert.strictEqual(res.statusCode, 200, `业务只读 API 非 200: ${res.statusCode} ${res.text.slice(0, 200)}`);
  assert.ok(res.json && res.json.ok === true && Array.isArray(res.json.data.rows), `业务只读 API 响应结构异常: ${res.text.slice(0, 200)}`);
  return {
    httpStatus: res.statusCode,
    count: res.json.data.rows.length,
    clientRequestIds: res.json.data.rows.map((r) => r.client_request_id).sort(),
    source: res.json.data.source || null,
    url,
  };
}

function readHistory(baseDir) {
  const f = path.join(baseDir, 'deploy-history.jsonl');
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

function assertNoListenerOnPort(port) {
  const pids = lib.getListeningPids(port);
  assert.deepStrictEqual(pids, [], `端口 ${port} 仍有 LISTEN PID: ${pids.join(',')}`);
}

function startStaticWebServer(baseDir) {
  // 关键：每次请求都基于 <baseDir>/current/web-dist 动态解析，绝不缓存启动时的 realpath，否则切换 current 不生效
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      let relPath = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!relPath) relPath = 'index.html';
      const currentDir = path.join(baseDir, 'current');
      const webRoot = path.join(currentDir, 'web-dist');
      if (!fs.existsSync(webRoot) || !fs.realpathSync(webRoot).startsWith(fs.realpathSync(path.join(currentDir)))) {
        res.writeHead(500); res.end('invalid web-dist link'); return;
      }
      const realRoot = fs.realpathSync(webRoot);
      const target = path.resolve(webRoot, relPath);
      if (!target.startsWith(path.resolve(webRoot) + path.sep) && path.resolve(webRoot) !== target) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.writeHead(404); res.end('not found'); return;
      }
      const realFile = fs.realpathSync(target);
      if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep)) {
        res.writeHead(403); res.end('forbidden symlink'); return;
      }
      const ext = path.extname(realFile).toLowerCase();
      const mime = {
        '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
        '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
        '.png': 'image/png', '.woff2': 'font/woff2',
      }[ext] || 'application/octet-stream';
      const releaseName = path.basename(fs.realpathSync(currentDir));
      res.writeHead(200, { 'Content-Type': mime, 'X-Served-From-Release': releaseName, 'Cache-Control': 'no-store' });
      fs.createReadStream(realFile).pipe(res);
    } catch (e) {
      res.writeHead(500); res.end('static server error');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(STATIC_PORT, '127.0.0.1', () => resolve(server));
  });
}

async function closeServer(server) {
  if (!server) return;
  if (server.closeAllConnections) { try { server.closeAllConnections(); } catch (_) { /* ignore */ } }
  await new Promise((r) => { try { server.close(() => r()); } catch (_) { r(); } });
}

function deployArgsCommon(version) {
  return [
    '--base-dir', BASE_DIR,
    '--port', String(PORT),
    '--candidate-port', String(CANDIDATE_PORT),
    '--db-name', DB_NAME,
    '--db-host', PG.host,
    '--db-port', String(PG.port),
    '--db-user', PG.user,
    '--db-password', PG.password,
    '--health-timeout-ms', '9000',
    '--stability-ms', '900',
  ];
}

async function main() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  logStream = fs.createWriteStream(DRILL_LOG_PATH, { flags: 'w', encoding: 'utf8' });
  const startedAt = new Date().toISOString();
  let pids5876Before = null;
  let staticServer = null;
  let webhookServer = null;
  let cleanupDone = false;
  let fatalError = null;
  const result = {
    ok: false,
    startedAt,
    finishedAt: null,
    environment: {
      worktree: WORKTREE,
      stageRoot: STAGE_ROOT,
      baseDir: BASE_DIR,
      database: DB_NAME,
      targetPort: PORT,
      candidatePort: CANDIDATE_PORT,
      staticServerPort: STATIC_PORT,
      wpcBackupScriptReadOnly: WPC_BACKUP_SCRIPT,
    },
    steps: stepResults,
    checks: checkResults,
    port5876PidBeforeAfter: null,
  };

  try {
    pids5876Before = lib.getListeningPids(5876);
    writeLog(`5876 listeners at start: ${JSON.stringify(pids5876Before)}`);
    assert.ok(pids5876Before.includes(3208), `预期 5876 监听 PID 3208，实际 ${JSON.stringify(pids5876Before)}`);

    // 开始前确认演练端口未被占用
    for (const p of [PORT, CANDIDATE_PORT, STATIC_PORT, WEBHOOK_PORT, CLOSED_ALERT_PORT]) assertNoListenerOnPort(p);
    writeLog('All rehearsal ports (5951,5952,5953,5958,5959) confirmed free before drill.');

    // 若上一次中断残留了 baseDir 的 ledger 进程，先通过编排器 stop 安全清理，再清理目录
    if (fs.existsSync(path.join(BASE_DIR, 'process-ledger.json'))) {
      runCliSync('deploy-release.cjs', ['stop', '--base-dir', BASE_DIR], 'pre-clean-ledger');
    }
    lib.safeRemoveTree(BASE_DIR);
    lib.safeRemoveTree(STAGE_ROOT);
    fs.mkdirSync(STAGE_ROOT, { recursive: true });

    stepResults.unit = runUnitChecks();
    assert.ok(stepResults.unit.ok);

    // 前端真实 vite build 只尝试一次（若此前已有一次结果缓存则如实复用该次结果记录）
    const viteBuild = runViteBuildOnce();
    result.viteBuild = { ...viteBuild, artifactMode: viteBuild.success ? 'REAL_VITE_DIST' : 'STATIC_ARTIFACT_SMOKE_ONLY' };

    // 准备前端目录（真实 dist + 版本标识文件；或明确标注 STATIC_ARTIFACT_SMOKE_ONLY 的测试 HTML）
    const fe1 = path.join(STAGE_ROOT, 'web-1.0.0');
    const fe2 = path.join(STAGE_ROOT, 'web-2.0.0');
    const artifactTag = viteBuild.success ? 'REAL_VITE_DIST' : 'STATIC_ARTIFACT_SMOKE_ONLY';
    if (viteBuild.success) {
      copyDirNoLinks(VITE_DIST, fe1);
      copyDirNoLinks(VITE_DIST, fe2);
      fs.writeFileSync(path.join(fe1, 'release-version.txt'), 'releaseVersion=1.0.0\nartifact=REAL_VITE_DIST\n');
      fs.writeFileSync(path.join(fe2, 'release-version.txt'), 'releaseVersion=2.0.0\nartifact=REAL_VITE_DIST\n');
    } else {
      for (const [d, ver] of [[fe1, '1.0.0'], [fe2, '2.0.0']]) {
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, 'index.html'),
          `<!doctype html><html><head><meta charset="utf-8"><meta name="artifact-mode" content="STATIC_ARTIFACT_SMOKE_ONLY"><title>STATIC_ARTIFACT_SMOKE_ONLY ${ver}</title></head><body>STATIC_ARTIFACT_SMOKE_ONLY release ${ver}</body></html>\n`);
        fs.writeFileSync(path.join(d, 'release-version.txt'), `releaseVersion=${ver}\nartifact=STATIC_ARTIFACT_SMOKE_ONLY\n`);
      }
    }

    // 源码树：1.0.0 严格取 P06 基线 commit f23a305 的 server；2.0.0/3.0.0/4.0.0 为同源代码 + release marker
    const src100 = path.join(STAGE_ROOT, 'src-1.0.0');
    const exportInfo = exportGitServerTree(BASELINE_SHA, src100);
    assert.ok(fs.existsSync(path.join(src100, 'server', 'app.js')));
    const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: WORKTREE, encoding: 'utf8' }).trim();
    result.codeSources = {
      '1.0.0': { kind: 'GIT_BASELINE_SERVER_EXACT', gitSha: BASELINE_SHA, ...exportInfo },
      others: { kind: 'BASELINE_SERVER_PLUS_RELEASE_MARKER', note: '基于同一 server 源码增加 server/release-marker.json 区分内容哈希，隔离验证部署/回滚/数据兼容机制，业务代码一致' },
    };
    const srcDirs = { '1.0.0': src100 };
    for (const ver of ['2.0.0', '3.0.0', '4.0.0']) {
      const sDir = path.join(STAGE_ROOT, `src-${ver}`);
      copyDirNoLinks(path.join(src100, 'server'), path.join(sDir, 'server'));
      fs.writeFileSync(path.join(sDir, 'server', 'release-marker.json'), JSON.stringify({
        version: ver, releaseMarker: true, baseGitSha: BASELINE_SHA, drillHeadAtBuild: headSha, createdAt: new Date().toISOString(),
      }, null, 2));
      srcDirs[ver] = sDir;
    }

    // 克隆隔离测试库
    stepResults.dbSetup = await check('setup', '克隆 test_hse_r04_p06_ui 到 test_hse_r05_wpe_drill 并验证 19 张表', async () => setupIsolatedDb());

    // ==================== 步骤 1：Release 1.0.0 首次部署 ====================
    const step1 = {};
    await check('1-deploy-1.0.0', '部署 1.0.0 到 5951 并健康验证 version=1.0.0', async () => {
      const r = runCliSync('deploy-release.cjs', ['deploy', ...deployArgsCommon(), '--source-dir', srcDirs['1.0.0'], '--version', '1.0.0', '--frontend-dist', fe1, '--git-sha', BASELINE_SHA], 'step1-deploy-1.0.0');
      step1.cliExitCode = r.exitCode;
      step1.report = r.json;
      assert.strictEqual(r.exitCode, 0, `deploy 1.0.0 非 0: ${r.stdout}`);
      assert.strictEqual(r.json.ok, true);
      assert.strictEqual(r.json.backupStep, 'SKIPPED_NOT_CONFIGURED');
      const h = await httpGet(`http://127.0.0.1:${PORT}/healthz`);
      step1.healthz = { statusCode: h.statusCode, body: h.json };
      assert.strictEqual(h.statusCode, 200);
      assert.strictEqual(h.json.status, 'ok');
      assert.strictEqual(h.json.database, 'up');
      assert.strictEqual(h.json.version, '1.0.0');
      assert.strictEqual(r.json.currentVersionDir, '1.0.0');
      step1.backupStepDefault = r.json.backupStep;
      return true;
    });
    await check('1-insert-drill-001-and-sentinel', '插入 R05E-DRILL-001（先核对必填列）并写共享 uploads 哨兵 sentinel.txt', async () => {
      step1.insert001 = await insertPatrolRow('R05E-DRILL-001', 'WP-E R05 演练巡查记录 001（1.0.0 版本写入）', 3);
      const sharedFile = path.join(BASE_DIR, 'shared', 'uploads', 'sentinel.txt');
      const sentinelContent = `R05-WPE-SENTINEL-${crypto.randomBytes(6).toString('hex')}-1.0.0\n`;
      fs.writeFileSync(sharedFile, sentinelContent, 'utf8');
      step1.sentinelContent = sentinelContent;
      const linkPath = path.join(BASE_DIR, 'releases', '1.0.0', 'server', 'uploads');
      assert.ok(fs.lstatSync(linkPath).isSymbolicLink(), 'server/uploads 不是指向共享目录的 junction');
      assert.ok(fs.existsSync(path.join(linkPath, 'sentinel.txt')), '经 release server/uploads junction 读不到 sentinel.txt');
      const apiRows = await queryDrillRowsViaApi(BASE_DIR, PORT, '1.0.0');
      step1.businessApiAfterInsert001 = apiRows;
      assert.deepStrictEqual(apiRows.clientRequestIds, ['R05E-DRILL-001']);
      assert.deepStrictEqual(lib.getListeningPids(5876), pids5876Before);
      return true;
    });
    stepResults.step1Release100 = step1;

    // ==================== 步骤 2：正常升级 Release 2.0.0（带 WP-C 真实备份 hook） ====================
    const step2 = {};
    await check('2-pre-deploy-backup-with-wpc-db-backup', '传入 WP-C db-backup.cjs（只读跨 worktree 路径）做真实部署前备份并升级 2.0.0', async () => {
      const backupOut = path.join(BASE_DIR, 'backups', `pre-deploy-2.0.0-${Date.now()}.dump`);
      const backupReport = path.join(BASE_DIR, 'backups', `pre-deploy-2.0.0-${Date.now()}.report.json`);
      const wpcExists = fs.existsSync(WPC_BACKUP_SCRIPT);
      step2.wpcScriptFoundAtOriginalPath = wpcExists;
      assert.ok(wpcExists, `WP-C db-backup.cjs 不存在于只读原路径: ${WPC_BACKUP_SCRIPT}`);
      const extra = [
        '--pre-backup-cmd', WPC_BACKUP_SCRIPT,
        '--pre-backup-arg', '--db', '--pre-backup-arg', DB_NAME,
        '--pre-backup-arg', '--host', '--pre-backup-arg', PG.host,
        '--pre-backup-arg', '--port', '--pre-backup-arg', String(PG.port),
        '--pre-backup-arg', '--user', '--pre-backup-arg', PG.user,
        '--pre-backup-arg', '--out', '--pre-backup-arg', backupOut,
        '--pre-backup-arg', '--report', '--pre-backup-arg', backupReport,
      ];
      const r = runCliSync('deploy-release.cjs', ['deploy', ...deployArgsCommon(), '--source-dir', srcDirs['2.0.0'], '--version', '2.0.0', '--frontend-dist', fe2, ...extra], 'step2-deploy-2.0.0-with-backup', 300000);
      step2.cliExitCode = r.exitCode;
      step2.report = r.json;
      assert.strictEqual(r.exitCode, 0, `deploy 2.0.0 非 0: ${r.stdout} ${r.stderr}`);
      assert.strictEqual(r.json.backupStep, 'OK', `预部署备份未成功: ${JSON.stringify(r.json.preBackup)}`);
      assert.ok(fs.existsSync(backupOut), '备份 dump 文件未生成');
      const dumpSize = fs.statSync(backupOut).size;
      assert.ok(dumpSize > 0, '备份 dump 文件为空');
      const actualSha = lib.sha256File(backupOut);
      const metaFromHook = (r.json.preBackup && r.json.preBackup.result) || {};
      if (metaFromHook.sha256) assert.strictEqual(actualSha, metaFromHook.sha256, '备份文件 sha256 与 WP-C 报告不一致');
      assert.ok(!WPC_BACKUP_SCRIPT.startsWith(BASE_DIR) && !WPC_BACKUP_SCRIPT.startsWith(WORKTREE), 'WP-C 脚本必须直接引用只读外部原路径而非复制进仓库');

      step2.preBackupIntegration = {
        attempted: true,
        success: true,
        backupStep: r.json.backupStep,
        scriptCalled: WPC_BACKUP_SCRIPT,
        copiedIntoRepo: false,
        invocation: 'spawnSync(process.execPath, [script, ...--pre-backup-arg])，通过 DB_PASSWORD/PGPASSWORD 环境变量传口令',
        dumpFile: backupOut,
        dumpBytes: dumpSize,
        sha256: actualSha,
        sha256MatchesWpcResult: actualSha === metaFromHook.sha256,
        tableCountInBackupMeta: metaFromHook.tableCount || null,
        tocCount: metaFromHook.tocCount || null,
        hookReportFields: metaFromHook.file ? Object.keys(metaFromHook) : null,
        wpcMetaReportFile: fs.existsSync(backupReport) ? JSON.parse(fs.readFileSync(backupReport, 'utf8')) : null,
      };
      return true;
    });
    await check('2-assert-2.0.0-serving-sentinel-001-002-and-1.0.0-kept', '断言 5951 返回 2.0.0、哨兵仍在、002 插入成功、1.0.0 目录完整保留', async () => {
      const h = await httpGet(`http://127.0.0.1:${PORT}/healthz`);
      step2.healthz = { statusCode: h.statusCode, body: h.json };
      assert.strictEqual(h.statusCode, 200);
      assert.strictEqual(h.json.version, '2.0.0');
      const sharedCheck = await httpGet(`http://127.0.0.1:${PORT}/shared-file-check?name=sentinel.txt`);
      assert.strictEqual(sharedCheck.statusCode, 200);
      assert.strictEqual(sharedCheck.json.exists, true);
      assert.strictEqual(sharedCheck.json.content, step1.sentinelContent);
      step2.sentinelCheckHttp = { exists: sharedCheck.json.exists, contentMatches: sharedCheck.json.content === step1.sentinelContent };

      step2.insert002 = await insertPatrolRow('R05E-DRILL-002', 'WP-E R05 演练巡查记录 002（2.0.0 版本写入）', 1);
      const sqlRows = await queryDrillRowsSql();
      step2.sqlRowsAfterUpgrade = sqlRows;
      assert.deepStrictEqual(sqlRows.map((r) => r.client_request_id), ['R05E-DRILL-001', 'R05E-DRILL-002']);
      const apiRows = await queryDrillRowsViaApi(BASE_DIR, PORT, '2.0.0');
      step2.businessApiAfterUpgrade = apiRows;
      assert.deepStrictEqual(apiRows.clientRequestIds, ['R05E-DRILL-001', 'R05E-DRILL-002']);

      const rel100Dir = path.join(BASE_DIR, 'releases', '1.0.0');
      assert.ok(fs.existsSync(path.join(rel100Dir, 'release-manifest.json')), '1.0.0 release 目录未保留');
      const v100 = verifyRelease(rel100Dir);
      assert.strictEqual(v100.ok, true);
      step2.release100Kept = { exists: true, manifestStillVerified: v100.ok };
      assert.strictEqual(path.basename(lib.getCurrentReleaseDir(BASE_DIR)), '2.0.0');
      assert.deepStrictEqual(lib.getListeningPids(CANDIDATE_PORT), []);
      return true;
    });
    stepResults.step2Upgrade200 = step2;
    result.preBackupIntegration = step2.preBackupIntegration;

    // ==================== 步骤 3：坏版本 3.0.0 --fault-mode health503 自动恢复 ====================
    const step3 = {};
    await check('3-fault-health503-auto-recovery', '3.0.0 health503 部署退出码非 0，旧版 2.0.0 不间断健康、current 不变、数据完好、历史有失败记录', async () => {
      const histBefore = readHistory(BASE_DIR).length;
      const oldPidBefore = step2.report.pid;
      const r = runCliSync('deploy-release.cjs', ['deploy', ...deployArgsCommon(), '--source-dir', srcDirs['3.0.0'], '--version', '3.0.0', '--fault-mode', 'health503', '--health-timeout-ms', '4000'], 'step3-deploy-3.0.0-health503', 120000);
      step3.cliExitCode = r.exitCode;
      step3.report = r.json;
      assert.notStrictEqual(r.exitCode, 0, 'health503 部署退出码必须为 0 以外的非零值');
      assert.strictEqual(r.json.status, 'FAILED');
      assert.strictEqual(r.json.oldVersionStillHealthy, true);
      assert.strictEqual(r.json.currentUnchanged, true);
      assert.strictEqual(r.json.candidateCleanedUp, true);
      assert.strictEqual(r.json.backupStep, 'SKIPPED_NOT_CONFIGURED');

      const h = await httpGet(`http://127.0.0.1:${PORT}/healthz`);
      step3.healthz5951 = { statusCode: h.statusCode, body: h.json };
      assert.strictEqual(h.statusCode, 200);
      assert.strictEqual(h.json.version, '2.0.0');
      step3.sameOldPidKeptServing = lib.queryProcessInfo(oldPidBefore) !== null;
      assert.strictEqual(step3.sameOldPidKeptServing, true, '旧 2.0.0 进程 PID 应保持未变继续运行');

      assert.strictEqual(path.basename(lib.getCurrentReleaseDir(BASE_DIR)), '2.0.0');
      const state = lib.readState(BASE_DIR);
      step3.stateAfterFailure = { currentVersion: state.currentVersion, previousVersion: state.previousVersion, lastDeployStatus: state.lastDeployStatus };
      assert.strictEqual(state.currentVersion, '2.0.0');
      assert.strictEqual(state.previousVersion, '1.0.0');

      const sqlRows = await queryDrillRowsSql();
      assert.deepStrictEqual(sqlRows.map((x) => x.client_request_id), ['R05E-DRILL-001', 'R05E-DRILL-002']);
      step3.dbRowsIntact = sqlRows.map((x) => x.client_request_id);
      const hist = readHistory(BASE_DIR);
      assert.ok(hist.length > histBefore);
      const failRecs = hist.filter((h2) => h2.version === '3.0.0' && h2.ok === false);
      assert.ok(failRecs.length >= 1, 'deploy-history.jsonl 缺少 3.0.0 失败记录');
      step3.failureHistoryRecord = failRecs[failRecs.length - 1];
      assertNoListenerOnPort(CANDIDATE_PORT);
      return true;
    });
    stepResults.step3Health503Failure = step3;

    // ==================== 步骤 4：崩溃型失败 4.0.0 crash-on-start ====================
    const step4 = {};
    await check('4-fault-crash-on-start-auto-recovery', '4.0.0 crash-on-start 退出码非 0，2.0.0 自动保持健康，候选端口无残留', async () => {
      const r = runCliSync('deploy-release.cjs', ['deploy', ...deployArgsCommon(), '--source-dir', srcDirs['4.0.0'], '--version', '4.0.0', '--fault-mode', 'crash-on-start', '--health-timeout-ms', '6000'], 'step4-deploy-4.0.0-crash', 120000);
      step4.cliExitCode = r.exitCode;
      step4.report = r.json;
      assert.notStrictEqual(r.exitCode, 0, 'crash-on-start 部署必须退出非 0');
      assert.strictEqual(r.json.currentUnchanged, true);
      assert.strictEqual(r.json.oldVersionStillHealthy, true);
      assert.ok(['FAILED', 'ROLLED_BACK'].includes(r.json.status), `预期 FAILED 或 ROLLED_BACK，实际 ${r.json.status}`);
      step4.recoveryPath = r.json.status === 'ROLLED_BACK' ? 'POST_CUTOVER_AUTO_ROLLBACK' : 'CANDIDATE_GATE_REJECTED_OLD_UNTOUCHED';

      const h = await httpGet(`http://127.0.0.1:${PORT}/healthz`);
      step4.healthz5951 = { statusCode: h.statusCode, body: h.json };
      assert.strictEqual(h.statusCode, 200);
      assert.strictEqual(h.json.version, '2.0.0');
      assert.strictEqual(path.basename(lib.getCurrentReleaseDir(BASE_DIR)), '2.0.0');
      assertNoListenerOnPort(CANDIDATE_PORT);

      const sqlRows = await queryDrillRowsSql();
      assert.deepStrictEqual(sqlRows.map((x) => x.client_request_id), ['R05E-DRILL-001', 'R05E-DRILL-002']);
      const hist = readHistory(BASE_DIR).filter((x) => x.version === '4.0.0' && x.ok === false);
      assert.ok(hist.length >= 1, 'deploy-history.jsonl 缺少 4.0.0 失败记录');
      step4.failureHistoryRecord = hist[hist.length - 1];
      step4.dbRowsIntact = sqlRows.map((x) => x.client_request_id);
      return true;
    });
    stepResults.step4CrashOnStartFailure = step4;

    // ==================== 步骤 5：显式回滚到 1.0.0 ====================
    const step5 = {};
    await check('5-rollback-to-1.0.0-with-backward-compat-read', '显式回滚 1.0.0 成功，旧只读接口读到 001 与 002，共享哨兵仍在', async () => {
      const r = runCliSync('rollback-release.cjs', [
        '--base-dir', BASE_DIR, '--port', String(PORT), '--db-name', DB_NAME,
        '--db-host', PG.host, '--db-port', String(PG.port), '--db-user', PG.user, '--db-password', PG.password,
        '--to', '1.0.0',
      ], 'step5-rollback-to-1.0.0');
      step5.cliExitCode = r.exitCode;
      step5.report = r.json;
      assert.strictEqual(r.exitCode, 0, `rollback 非 0: ${r.stdout}`);
      assert.strictEqual(r.json.ok, true);
      assert.strictEqual(r.json.toVersion, '1.0.0');
      assert.ok(Array.isArray(r.json.dbCompatibility && r.json.dbCompatibility.requiredTables) &&
        r.json.dbCompatibility.requiredTables.every((t) => t.exists && t.readable), '数据库兼容性四表检查未全过');

      const h = await httpGet(`http://127.0.0.1:${PORT}/healthz`);
      step5.healthz = { statusCode: h.statusCode, body: h.json };
      assert.strictEqual(h.statusCode, 200);
      assert.strictEqual(h.json.version, '1.0.0');
      assert.strictEqual(path.basename(lib.getCurrentReleaseDir(BASE_DIR)), '1.0.0');

      const apiRows = await queryDrillRowsViaApi(BASE_DIR, PORT, '1.0.0');
      step5.oldApiReadsBothVersionsRows = apiRows;
      assert.ok(apiRows.clientRequestIds.includes('R05E-DRILL-001') && apiRows.clientRequestIds.includes('R05E-DRILL-002'),
        `1.0.0 旧接口未读到全部演练数据: ${JSON.stringify(apiRows)}`);
      step5.dbBackwardCompatibilityProvenByOldVersionApi = true;

      const sharedCheck = await httpGet(`http://127.0.0.1:${PORT}/shared-file-check?name=sentinel.txt`);
      assert.strictEqual(sharedCheck.json.exists, true);
      assert.strictEqual(sharedCheck.json.content, step1.sentinelContent);
      step5.sentinelStillReadable = true;
      return true;
    });
    stepResults.step5Rollback100 = step5;

    // ==================== 步骤 6：前端静态产物发布与回滚演练 ====================
    const step6 = { artifactMode: artifactTag, viteBuildSuccess: viteBuild.success };
    await check('6-frontend-static-dist-publish-switch-rollback', '以 <baseDir>/current/web-dist 为根的 HTTP server 验证 1.0.0 ↔ 2.0.0 静态切换与回滚', async () => {
      staticServer = await startStaticWebServer(BASE_DIR);
      const webRootPath = path.join(BASE_DIR, 'current', 'web-dist');
      const fetchStaticState = async (label) => {
        const idx = await httpGet(`http://127.0.0.1:${STATIC_PORT}/index.html`);
        const verFile = await httpGet(`http://127.0.0.1:${STATIC_PORT}/release-version.txt`);
        assert.strictEqual(idx.statusCode, 200);
        assert.strictEqual(verFile.statusCode, 200);
        const body = idx.text;
        const verMatch = verFile.text.match(/releaseVersion=([^\r\n]+)/);
        const state = {
          label,
          servedReleaseHeader: idx.headers['x-served-from-release'] || null,
          releaseVersionTxt: verMatch ? verMatch[1].trim() : null,
          indexSha256: crypto.createHash('sha256').update(body).digest('hex'),
          currentWebDistRealpath: fs.realpathSync(webRootPath),
          backendHealthVersion: (await httpGet(`http://127.0.0.1:${PORT}/healthz`)).json.version,
        };
        assert.strictEqual(state.releaseVersionTxt, label);
        assert.strictEqual(state.servedReleaseHeader, label);
        assert.strictEqual(state.backendHealthVersion, label, '前后端版本应一致（均经 current 发布/回滚）');
        assert.strictEqual(lib.sameFsPath(state.currentWebDistRealpath, path.join(BASE_DIR, 'releases', label, 'web-dist')), true);
        return state;
      };

      step6.at100Initial = await fetchStaticState('1.0.0');
      assert.strictEqual(step6.at100Initial.indexSha256, lib.sha256File(path.join(BASE_DIR, 'releases', '1.0.0', 'web-dist', 'index.html')));

      // 若真实 Vite 构建成功，验证 index.html 与真实 Vite 产物哈希一致，且真实 assets 静态资源可经 current 获取
      if (viteBuild.success) {
        assert.strictEqual(step6.at100Initial.indexSha256, viteBuild.indexHtmlSha256, 'release web-dist/index.html 与真实 vite build 产物不一致');
        const html = fs.readFileSync(path.join(BASE_DIR, 'releases', '1.0.0', 'web-dist', 'index.html'), 'utf8');
        const assetMatch = html.match(/(?:src|href)="(\/[^"]+\.(?:js|css))"/);
        assert.ok(assetMatch, '真实 index.html 未找到打包后的 /assets/*.js|css 引用');
        const assetUrlPath = assetMatch[1];
        const assetRes = await httpGet(`http://127.0.0.1:${STATIC_PORT}${assetUrlPath}`);
        assert.strictEqual(assetRes.statusCode, 200, `真实静态资源 ${assetUrlPath} HTTP 非 200`);
        assert.ok(assetRes.text.length > 100, '静态资源内容异常为空');
        step6.realViteAssetHttpVerified = { assetUrlPath, httpStatus: assetRes.statusCode, bytesApprox: assetRes.text.length };
      }

      // 发布到 2.0.0（走真实编排器回滚/切换命令，保持后端与 current 同步）
      const to200 = runCliSync('rollback-release.cjs', [
        '--base-dir', BASE_DIR, '--port', String(PORT), '--db-name', DB_NAME,
        '--db-password', PG.password, '--to', '2.0.0',
      ], 'step6-switch-web-to-2.0.0');
      assert.strictEqual(to200.exitCode, 0, `切到 2.0.0 失败: ${to200.stdout}`);
      step6.at200AfterSwitch = await fetchStaticState('2.0.0');

      // 回滚到 1.0.0
      const back100 = runCliSync('rollback-release.cjs', [
        '--base-dir', BASE_DIR, '--port', String(PORT), '--db-name', DB_NAME,
        '--db-password', PG.password, '--to', '1.0.0',
      ], 'step6-rollback-web-to-1.0.0');
      assert.strictEqual(back100.exitCode, 0, `回滚到 1.0.0 失败: ${back100.stdout}`);
      step6.at100AfterRollback = await fetchStaticState('1.0.0');

      // 最终后端与静态目录均回到 1.0.0 且与业务库一致
      step6.finalRowsSql = (await queryDrillRowsSql()).map((r) => r.client_request_id);
      assert.deepStrictEqual(step6.finalRowsSql, ['R05E-DRILL-001', 'R05E-DRILL-002']);
      step6.note = viteBuild.success
        ? '真实 PC Vben vite build 产物已打入 1.0.0/2.0.0 release 的 web-dist，经 current 静态根切换验证通过（index.html 与真实 vite 输出 sha256 完全一致，另附 release-version.txt 作版本判别标记）'
        : 'vite build 未成功（详见 viteBuild.logTailSummary），静态目录切换机制用明确标注 STATIC_ARTIFACT_SMOKE_ONLY 的 HTML 包验证通过，不冒充真实前端构建成功';
      await closeServer(staticServer);
      staticServer = null;
      assertNoListenerOnPort(STATIC_PORT);
      return true;
    });
    stepResults.step6FrontendStatic = step6;

    // ==================== 步骤 7：安全负向测试 ====================
    const step7 = {};
    await check('7-assertSafePort-throws-on-5876', 'assertSafePort(5876) 抛错', async () => {
      let threw = false;
      try { lib.assertSafePort(5876); } catch (e) { threw = e.code === 'UNSAFE_PORT'; }
      assert.strictEqual(threw, true);
      step7.assertSafePort5876Threw = true;
      return true;
    });
    await check('7-cli-port-5876-rejected-without-touching-5876', 'deploy-release.cjs --port 5876 退出非 0、拒绝于连接前、5876 PID 仍为 3208', async () => {
      const stateBefore = JSON.stringify(lib.readState(BASE_DIR));
      const histCountBefore = readHistory(BASE_DIR).length;
      const r = runCliSync('deploy-release.cjs', [
        '--port', '5876', '--candidate-port', String(CANDIDATE_PORT),
        '--base-dir', BASE_DIR, '--source-dir', srcDirs['2.0.0'], '--version', '9.9.9',
        '--db-name', DB_NAME, '--db-password', PG.password,
      ], 'step7-negative-port-5876');
      step7.port5876Cli = { exitCode: r.exitCode, report: r.json, logFile: r.logFile };
      assert.notStrictEqual(r.exitCode, 0);
      assert.strictEqual(r.json.code, 'UNSAFE_PORT');
      assert.strictEqual(r.json.status, 'REJECTED_BY_SAFETY_GATE');
      assert.strictEqual(r.json.dbConnectionAttempted, false);
      assert.deepStrictEqual(lib.getListeningPids(5876), pids5876Before);
      assert.strictEqual(JSON.stringify(lib.readState(BASE_DIR)), stateBefore, '负向端口测试不得改变 state.json');
      assert.strictEqual(readHistory(BASE_DIR).length, histCountBefore, '门禁拒绝不应产生部署记录');
      const ledger = lib.readLedger(BASE_DIR);
      assert.ok(!ledger.processes.some((p) => Number(p.pid) === 3208 || Number(p.port) === 5876), 'ledger 绝不能含 5876 进程');
      step7.port5876ListenersVerified = lib.getListeningPids(5876);
      step7.noWriteOrKillTo5876 = true;
      return true;
    });
    await check('7-db-name-safety_dashboard-rejected-before-connect', '--db-name safety_dashboard 在连接前被门禁拒绝', async () => {
      const histCountBefore = readHistory(BASE_DIR).length;
      const r = runCliSync('deploy-release.cjs', [
        'deploy', '--base-dir', BASE_DIR, '--source-dir', srcDirs['2.0.0'], '--version', '9.9.10',
        '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT),
        '--db-name', 'safety_dashboard',
      ], 'step7-negative-db-name');
      step7.prodDbNameCli = { exitCode: r.exitCode, report: r.json, logFile: r.logFile };
      assert.notStrictEqual(r.exitCode, 0);
      assert.strictEqual(r.json.code, 'UNSAFE_DB_NAME');
      assert.strictEqual(r.json.dbConnectionAttempted, false, '非 test_ 库名必须在 pg.Client 连接前拒绝');
      assert.strictEqual(readHistory(BASE_DIR).length, histCountBefore);
      return true;
    });
    await check('7-alert-on-failure-pass-fail-webhook-and-no-leak', 'alert-on-failure.cjs 对 5951 PASS、对关闭端口 FAIL 且不泄露敏感信息（含 webhook 实测）', async () => {
      const okAlert = runCliSync('alert-on-failure.cjs', ['--url', `http://127.0.0.1:${PORT}/healthz`], 'step7-alert-healthy');
      step7.alertHealthy = { exitCode: okAlert.exitCode, json: okAlert.json };
      assert.strictEqual(okAlert.exitCode, 0);
      assert.strictEqual(okAlert.json.ok, true);

      assertNoListenerOnPort(CLOSED_ALERT_PORT);
      const receivedWebhooks = [];
      webhookServer = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c.toString('utf8'); });
        req.on('end', () => {
          let parsed = null;
          try { parsed = JSON.parse(body); } catch (_) { /* ignore */ }
          receivedWebhooks.push({ method: req.method, url: req.url, json: parsed, rawLength: body.length });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ received: true }));
        });
      });
      await new Promise((resolve, reject) => {
        webhookServer.once('error', reject);
        webhookServer.listen(WEBHOOK_PORT, '127.0.0.1', resolve);
      });

      const secrets = lib.getOrCreateRehearsalJwtSecrets(BASE_DIR);
      const failAlert = await runNodeAsync('alert-on-failure.cjs', ['--url', `http://127.0.0.1:${CLOSED_ALERT_PORT}/healthz`], {
        ALERT_WEBHOOK_URL: `http://127.0.0.1:${WEBHOOK_PORT}/alert-hook`,
      }, 30000);
      const combinedOut = `${failAlert.stdout}\n${failAlert.stderr}`;
      step7.alertClosedPort = {
        exitCode: failAlert.exitCode,
        stdout: failAlert.stdout,
        stderrSanitizedCheckPassed: null,
        logPath: path.join(LOG_DIR, 'wpe-alert-fail.log'),
      };
      fs.writeFileSync(step7.alertClosedPort.logPath, combinedOut, 'utf8');
      assert.strictEqual(failAlert.exitCode, 1, '关闭端口健康检查失败必须退出码 1');
      assert.ok(combinedOut.includes('ALERT') && combinedOut.includes('健康检查失败'), '必须输出高亮告警错误');
      assert.ok(!combinedOut.includes(secrets.jwtSecret) && !combinedOut.includes(secrets.jwtRefreshSecret) && !combinedOut.includes('test-only') && !/password\s*[:=]/i.test(combinedOut),
        '告警输出泄露了密钥或口令！');
      assert.strictEqual(receivedWebhooks.length, 1, 'webhook 应收到且仅收到 1 次告警 POST');
      assert.strictEqual(receivedWebhooks[0].method, 'POST');
      assert.strictEqual(receivedWebhooks[0].json.severity, 'critical');
      assert.ok(!JSON.stringify(receivedWebhooks[0]).includes(secrets.jwtSecret) && !/password/i.test(JSON.stringify(receivedWebhooks[0])), 'webhook payload 含敏感字段');
      step7.alertClosedPort.stderrSanitizedCheckPassed = true;
      step7.alertClosedPort.webhookReceivedCount = receivedWebhooks.length;
      step7.alertClosedPort.webhookPayload = receivedWebhooks[0].json;

      await closeServer(webhookServer);
      webhookServer = null;
      assertNoListenerOnPort(WEBHOOK_PORT);

      // 额外验证告警器对 5876 端口 URL 的探测门禁（禁止探针触碰 5876）
      const probe5876 = runCliSync('alert-on-failure.cjs', ['--url', 'http://127.0.0.1:5876/api/health'], 'step7-alert-blocks-5876');
      assert.notStrictEqual(probe5876.exitCode, 0);
      assert.strictEqual(probe5876.json.code, 'UNSAFE_PORT');
      step7.alertBlocks5876Probe = true;
      return true;
    });
    stepResults.step7NegativeSafety = step7;

    // ==================== 步骤 8：清理与生产核验 ====================
    const step8 = {};
    await check('8-stop-all-and-verify-production-5876-untouched', 'deploy-release.cjs stop 清理全部演练进程，5951/5952 无 LISTEN，5876 PID 前后均 3208', async () => {
      const r = runCliSync('deploy-release.cjs', ['stop', '--base-dir', BASE_DIR], 'step8-stop-all');
      step8.stopExitCode = r.exitCode;
      step8.stopReport = r.json;
      assert.strictEqual(r.exitCode, 0, `stop 非 0: ${r.stdout}`);
      assert.strictEqual(r.json.ok, true);
      cleanupDone = true;

      assertNoListenerOnPort(PORT);
      assertNoListenerOnPort(CANDIDATE_PORT);
      assertNoListenerOnPort(STATIC_PORT);
      assertNoListenerOnPort(WEBHOOK_PORT);
      assertNoListenerOnPort(CLOSED_ALERT_PORT);

      // 逐一复核 ledger 里所有启动过的进程 PID（匹配原 CreationDate）均已不存在
      const ledger = lib.readLedger(BASE_DIR);
      const surviving = [];
      for (const rec of ledger.processes) {
        const info = lib.queryProcessInfo(rec.pid);
        if (info && (!rec.creationDate || String(info.creationDate) === String(rec.creationDate))) {
          surviving.push({ pid: rec.pid, role: rec.role, version: rec.version });
        }
      }
      step8.ledgerRecordsCount = ledger.processes.length;
      step8.survivingLedgerProcesses = surviving;
      assert.deepStrictEqual(surviving, [], '仍有演练子进程存活');

      const pids5876After = lib.getListeningPids(5876);
      result.port5876PidBeforeAfter = {
        before: pids5876Before,
        after: pids5876After,
        beforePid: pids5876Before[0] || null,
        afterPid: pids5876After[0] || null,
        expectedPid: 3208,
        unchanged: JSON.stringify(pids5876Before) === JSON.stringify(pids5876After),
      };
      assert.deepStrictEqual(pids5876After, pids5876Before);
      assert.strictEqual(result.port5876PidBeforeAfter.beforePid, 3208);
      assert.strictEqual(result.port5876PidBeforeAfter.afterPid, 3208);
      step8.ports5951And5952NoListen = true;
      step8.allLedgerProcessesStopped = true;

      // 收尾 manifest 完整性复核（演练全过程未改动不可变 release 内容）
      step8.finalManifestVerification = {
        '1.0.0': verifyRelease(path.join(BASE_DIR, 'releases', '1.0.0')).ok,
        '2.0.0': verifyRelease(path.join(BASE_DIR, 'releases', '2.0.0')).ok,
      };
      assert.strictEqual(step8.finalManifestVerification['1.0.0'], true);
      assert.strictEqual(step8.finalManifestVerification['2.0.0'], true);

      // 最终 SQL 数据完整性核对（停服后数据库中演练数据仍在隔离库中可审计）
      const finalSql = await queryDrillRowsSql();
      step8.finalDbRows = finalSql.map((r) => r.client_request_id);
      assert.deepStrictEqual(step8.finalDbRows, ['R05E-DRILL-001', 'R05E-DRILL-002']);
      return true;
    });
    stepResults.step8CleanupAndProdCheck = step8;

    result.finishedAt = new Date().toISOString();
    result.ok = checkResults.every((c) => c.pass);
    const passedCount = checkResults.filter((c) => c.pass).length;
    result.summary = { totalChecks: checkResults.length, passedChecks: passedCount, failedChecks: checkResults.length - passedCount, allPassed: result.ok };
  } catch (err) {
    fatalError = err;
    result.fatalError = { message: err.message, code: err.code || null, stack: String(err.stack || '').split('\n').slice(0, 12).join('\n') };
    result.ok = false;
  } finally {
    try { await closeServer(staticServer); } catch (_) { /* ignore */ }
    try { await closeServer(webhookServer); } catch (_) { /* ignore */ }
    if (!cleanupDone) {
      try {
        const cleanRes = runCliSync('deploy-release.cjs', ['stop', '--base-dir', BASE_DIR], 'final-failsafe-stop');
        result.failsafeStopResult = { exitCode: cleanRes.exitCode, report: cleanRes.json };
      } catch (e) {
        result.failsafeStopError = e.message;
      }
    }
    const pidsAfterFinal = lib.getListeningPids(5876);
    if (!result.port5876PidBeforeAfter && pids5876Before) {
      result.port5876PidBeforeAfter = {
        before: pids5876Before,
        after: pidsAfterFinal,
        beforePid: pids5876Before[0] || null,
        afterPid: pidsAfterFinal[0] || null,
        expectedPid: 3208,
        unchanged: JSON.stringify(pids5876Before) === JSON.stringify(pidsAfterFinal),
      };
    }
    result.finalPortCheck = {
      p5951: lib.getListeningPids(PORT),
      p5952: lib.getListeningPids(CANDIDATE_PORT),
      p5953: lib.getListeningPids(STATIC_PORT),
      p5958: lib.getListeningPids(WEBHOOK_PORT),
      p5876: pidsAfterFinal,
    };
    if (result.summary) {
      result.summary = {
        ...result.summary,
        totalChecks: checkResults.length,
        passedChecks: checkResults.filter((c) => c.pass).length,
        failedChecks: checkResults.filter((c) => !c.pass).length,
        allPassed: result.ok && checkResults.every((c) => c.pass) &&
          result.finalPortCheck.p5951.length === 0 && result.finalPortCheck.p5952.length === 0 &&
          result.port5876PidBeforeAfter && result.port5876PidBeforeAfter.unchanged === true,
      };
    } else {
      result.summary = {
        totalChecks: checkResults.length,
        passedChecks: checkResults.filter((c) => c.pass).length,
        failedChecks: checkResults.filter((c) => !c.pass).length,
        allPassed: false,
      };
    }
    result.ok = Boolean(result.summary.allPassed);
    fs.writeFileSync(DRILL_RESULT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
    writeLog(`Drill finished: ok=${result.ok}, checks=${result.summary.passedChecks}/${result.summary.totalChecks}, resultPath=${DRILL_RESULT_PATH}`);
    if (logStream) { logStream.end(); logStream = null; }
  }

  if (!result.ok) {
    process.exitCode = 1;
    if (fatalError) console.error(fatalError);
  }
}

main().catch((err) => {
  console.error('Drill unexpected fatal error:', err);
  process.exitCode = 1;
});
