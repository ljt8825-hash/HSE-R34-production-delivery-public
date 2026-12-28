#!/usr/bin/env node
'use strict';

/**
 * HSE-R05 集成联合演练：WP-C（迁移/备份/恢复/门禁）+ WP-E（构建/蓝绿发布/自动回滚/显式回滚）+ WP-A（真实 app.js /healthz 与 H5 路由）
 * 全部在隔离 test_ 库与 5966/5967/临时随机 loopback 端口执行；绝不触碰 5876、生产库或生产环境。
 * 用法：node scripts/r05/test-r05-int-deploy-rehearsal.cjs
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert/strict');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const P06_BASE = 'f23a305a6311b757541bef2568fd3ebda6b8dc05';
const STAGE_P06 = 'C:/Users/honey/AppData/Local/Temp/r05-int-rehearsal-stage-p06';
const BASE_DIR = 'C:/Users/honey/AppData/Local/Temp/r05-int-rehearsal';
const BACKUP_DIR = path.join(BASE_DIR, 'backups');
const LOG_DIR = 'C:/Users/honey/AppData/Local/Temp/r05-logs';
const RESULT_PATH = path.join(LOG_DIR, 'int-deploy-rehearsal-result.json');

const DB_NAME = 'test_hse_r05_int_deploy';
const RESTORE_DB = 'test_hse_r05_int_deploy_restored';
const TEMPLATE_DB = 'test_hse_r04_p06_ui';
const PG = { host: '127.0.0.1', port: 5432, user: 'postgres', password: 'test-only' };
const PORT = 5966;
const CANDIDATE_PORT = 5967;
const TOWNSHIP = 'TX-R05INT';

const lib = require(path.join(ROOT, 'scripts/deploy/release-lib.cjs'));
const deployMod = require(path.join(ROOT, 'scripts/deploy/deploy-release.cjs'));
const { Client } = require(require.resolve('pg', { paths: [path.join(ROOT, 'server')] }));
const { collectSnapshot } = require(path.join(ROOT, 'scripts/deploy/lib/db-snapshot.cjs'));

let pass = 0;
let fail = 0;
const checks = [];
function check(name, cond, detail) {
  const ok = Boolean(cond);
  if (ok) pass += 1; else fail += 1;
  checks.push({ name, ok, detail: detail === undefined ? undefined : detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' :: ' + JSON.stringify(detail || '').slice(0, 300)}`);
}

function pgEnv() {
  return { ...process.env, DB_HOST: PG.host, DB_PORT: String(PG.port), DB_USER: PG.user, DB_PASSWORD: PG.password, PGPASSWORD: PG.password, PGHOST: PG.host, PGPORT: String(PG.port), PGUSER: PG.user };
}

function runCli(scriptRel, args, { expectFail = false, timeout = 180000 } = {}) {
  const r = spawnSync(process.execPath, [path.join(ROOT, scriptRel), ...args], {
    cwd: ROOT, env: pgEnv(), encoding: 'utf8', timeout, shell: false,
  });
  let j = null;
  try { j = JSON.parse(String(r.stdout || '').trim()); } catch (_) { /* keep raw */ }
  return { exitCode: r.status, json: j, stdout: String(r.stdout || '').slice(-3000), stderr: String(r.stderr || '').slice(-2000) };
}

async function adminQuery(sql, params = []) {
  const c = new Client({ ...PG, database: 'postgres' });
  await c.connect();
  try { return await c.query(sql, params); } finally { await c.end(); }
}
async function dbQuery(dbName, sql, params = []) {
  const c = new Client({ ...PG, database: dbName });
  await c.connect();
  try { return await c.query(sql, params); } finally { await c.end(); }
}

async function recreateDb(dbName) {
  lib.assertSafeDbName(dbName);
  await adminQuery(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  if (dbName === TEMPLATE_DB) throw new Error('never drop template');
  await adminQuery(`CREATE DATABASE "${dbName}" TEMPLATE "${TEMPLATE_DB}"`);
}
async function createEmptyDb(dbName) {
  lib.assertSafeDbName(dbName);
  await adminQuery(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await adminQuery(`CREATE DATABASE "${dbName}"`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function httpGetRetry(url, headers = {}, tries = 8) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await httpGet(url, headers);
      if (r.statusCode === 200) return r;
      lastErr = new Error('HTTP ' + r.statusCode);
    } catch (e) { lastErr = e; }
    await sleep(700);
  }
  throw lastErr || new Error('httpGetRetry failed: ' + url);
}

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers, timeout: 8000 }, (res) => {
      let s = '';
      res.on('data', (c) => s += c);
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(s); } catch (_) {}
        resolve({ statusCode: res.statusCode, json: j, text: s });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function httpPost(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body || {}));
    const u = new URL(url);
    const req = require('http').request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length, ...headers }, timeout: 8000,
    }, (res) => {
      let s = ''; res.on('data', (c) => s += c); res.on('end', () => resolve({ statusCode: res.statusCode, text: s }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(payload); req.end();
  });
}

async function insertDrillRow(crid, content, secAgo = 0) {
  const emp = await dbQuery(DB_NAME, 'SELECT id FROM public.employee ORDER BY id LIMIT 1');
  const empId = emp.rows[0].id;
  await dbQuery(DB_NAME,
    `INSERT INTO public.r04_grid_inspection_records (client_request_id, township_code, inspector_employee_id, inspected_at, content)
     VALUES ($1,$2,$3,NOW()-($4||' seconds')::interval,$5) ON CONFLICT (client_request_id) DO NOTHING`,
    [crid, TOWNSHIP, empId, String(secAgo), content]);
}

async function apiPatrolIds(port, versionHint) {
  const releaseDir = path.join(BASE_DIR, 'releases', versionHint);
  const secrets = lib.getOrCreateRehearsalJwtSecrets(BASE_DIR);
  const minted = await deployMod.mintSmokeToken(releaseDir, PG, DB_NAME, secrets);
  const res = await httpGetRetry(`http://127.0.0.1:${PORT}/api/hse/v1/patrol/records?townshipCode=${TOWNSHIP}&page=1&pageSize=100`, { Authorization: `Bearer ${minted.token}` });
  assert.equal(res.statusCode, 200, `patrol api status=${res.statusCode} ${res.text.slice(0, 200)}`);
  return (res.json.data.rows || []).map((r) => r.client_request_id).sort();
}

function extractTarBuffer(buf, destDir) {
  let off = 0;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    let name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    if (prefix) name = prefix + '/' + name;
    const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim(), 8) || 0;
    const type = String.fromCharCode(header[156]);
    const body = buf.subarray(off + 512, off + 512 + size);
    const target = path.resolve(destDir, name);
    if (!target.startsWith(path.resolve(destDir))) throw new Error('tar path traversal: ' + name);
    if (type === '5') fs.mkdirSync(target, { recursive: true });
    else if (type === '0' || type === '\0') {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, body);
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
}

function getPid5876() {
  return lib.getListeningPids(5876).slice().sort();
}

function snapshotForDb(filePath) {
  return (async () => {
    const c = new Client({ ...PG, database: DB_NAME });
    await c.connect();
    try {
      const snap = await collectSnapshot(c, { includeChecksums: true });
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(snap, null, 2));
    } finally { await c.end(); }
  })();
}

(async () => {
  const p5876Before = getPid5876();
  check('PRE-01 5876 生产端口监听 PID 保持 [3208]', JSON.stringify(p5876Before) === JSON.stringify([3208]), p5876Before);
  assert.equal(lib.getListeningPids(PORT).length, 0, '5966 occupied');
  assert.equal(lib.getListeningPids(CANDIDATE_PORT).length, 0, '5967 occupied');

  for (const d of [STAGE_P06, BASE_DIR]) fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(STAGE_P06, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  let realChild = null;
  try {
    // 1. 数据库迁移 + 幂等
    await recreateDb(DB_NAME);
    const dry = runCli('scripts/deploy/db-migrate.cjs', ['--db', DB_NAME, '--dry-run']);
    check('MIG-01 dry-run 默认只读返回 pending=2（060/061）', dry.exitCode === 0 && dry.json && dry.json.pendingCount === 2, dry.json);
    const apply1 = runCli('scripts/deploy/db-migrate.cjs', ['--db', DB_NAME]);
    check('MIG-02 正式应用 060/061 成功', apply1.exitCode === 0 && apply1.json && apply1.json.appliedCount === 2, apply1.json || apply1.stdout);
    const apply2 = runCli('scripts/deploy/db-migrate.cjs', ['--db', DB_NAME]);
    check('MIG-03 重复执行幂等 appliedCount=0', apply2.exitCode === 0 && apply2.json && apply2.json.appliedCount === 0);
    const nonTestGate = runCli('scripts/deploy/db-migrate.cjs', ['--db', 'safety_dashboard'], { expectFail: true });
    check('MIG-04 非 test_ 库迁移门禁在连接前拒绝（非零退出）', nonTestGate.exitCode !== 0 && nonTestGate.json && nonTestGate.json.dbConnectionAttempted !== true, nonTestGate.json);

    // 2. 备份（基线行 000 之后）
    await insertDrillRow('R05-INT-BASE-000', '演练基线巡查记录', 300);
    const baseDump = path.join(BACKUP_DIR, 'manual-base-000.dump');
    const baseBk = runCli('scripts/deploy/db-backup.cjs', ['--db', DB_NAME, '--out', baseDump, '--report', path.join(BACKUP_DIR, 'manual-base-000.report.json')]);
    check('BAK-01 WP-C db-backup.cjs 真实 pg_dump 备份成功且产出 SHA256/TOC 报告', baseBk.exitCode === 0 && baseBk.json && baseBk.json.ok && baseBk.json.bytes > 0, baseBk.json || baseBk.stderr);
    const baseSnapPath = path.join(BACKUP_DIR, 'snap-base-000.json');
    await snapshotForDb(baseSnapPath);

    // 3. 导出 P06 基线 server 作为旧版本 1.0.0
    const tarBuf = execFileSync('git', ['archive', '--format=tar', P06_BASE, 'server', 'package.json'], { cwd: ROOT, maxBuffer: 120 * 1024 * 1024 });
    extractTarBuffer(tarBuf, STAGE_P06);
    check('REL-01 P06 f23a305a 基线导出成功且不含 h5Auth.js（作为旧版本对照）', fs.existsSync(path.join(STAGE_P06, 'server/routes/hseV1AdminRead.js')) && !fs.existsSync(path.join(STAGE_P06, 'server/routes/h5Auth.js')));

    // 4. 部署 1.0.0
    const d1 = runCli('scripts/deploy/deploy-release.cjs', ['deploy', '--base-dir', BASE_DIR, '--source-dir', STAGE_P06, '--version', '1.0.0', '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT), '--db-name', DB_NAME, '--git-sha', P06_BASE, '--health-timeout-ms', '30000']);
    check('DEP-01 Release 1.0.0（P06 基线代码）蓝绿部署成功', d1.exitCode === 0 && d1.json && d1.json.status === 'DEPLOYED', d1.json || d1.stdout.slice(-400));
    await insertDrillRow('R05-INT-DRILL-001', '001 在 1.0.0 上线期间写入', 200);
    let ids = await apiPatrolIds(PORT, '1.0.0');
    check('DEP-02 1.0.0 业务 API 读到基线 000 与新写入 001', ids.includes('R05-INT-BASE-000') && ids.includes('R05-INT-DRILL-001'), ids);

    // 5. 带 WP-C 前置备份钩子升级到 R05 集成 2.0.0
    const pre200Dump = path.join(BACKUP_DIR, 'pre-deploy-2.0.0.dump');
    const pre200Rep = path.join(BACKUP_DIR, 'pre-deploy-2.0.0.report.json');
    const d2 = runCli('scripts/deploy/deploy-release.cjs', [
      'deploy', '--base-dir', BASE_DIR, '--source-dir', ROOT, '--version', '2.0.0',
      '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT), '--db-name', DB_NAME,
      '--git-sha', execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
      '--health-timeout-ms', '30000',
      '--pre-backup-cmd', path.join(ROOT, 'scripts/deploy/db-backup.cjs'),
      '--pre-backup-arg', '--out', '--pre-backup-arg', pre200Dump,
      '--pre-backup-arg', '--report', '--pre-backup-arg', pre200Rep,
    ]);
    check('DEP-03 升级到 R05 集成 2.0.0 且前置 WP-C 备份钩子 backupStep=OK、备份文件落盘', d2.exitCode === 0 && d2.json && d2.json.status === 'DEPLOYED' && d2.json.backupStep === 'OK' && fs.existsSync(pre200Dump) && fs.statSync(pre200Dump).size > 0, { status: d2.json && d2.json.status, backupStep: d2.json && d2.json.backupStep, exit: d2.exitCode, out: d2.stdout.slice(-300) });
    check('DEP-04 2.0.0 release 包含 WP-A h5Auth.js 与 WP-B 迁移 061', fs.existsSync(path.join(BASE_DIR, 'releases/2.0.0/server/routes/h5Auth.js')) && fs.existsSync(path.join(BASE_DIR, 'releases/2.0.0/server/db/migrations/r05/061_r05_biz_write_support.sql')));
    await insertDrillRow('R05-INT-DRILL-002', '002 在 2.0.0 升级后写入', 100);
    ids = await apiPatrolIds(PORT, '2.0.0');
    check('DEP-05 2.0.0 业务 API 同时读到 001 与 002（跨版本数据连续）', ids.includes('R05-INT-DRILL-001') && ids.includes('R05-INT-DRILL-002'), ids);

    // 6. 前置备份失败阻断部署（不触碰旧服务）
    const dPreFail = runCli('scripts/deploy/deploy-release.cjs', [
      'deploy', '--base-dir', BASE_DIR, '--source-dir', ROOT, '--version', '9.0.0',
      '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT), '--db-name', DB_NAME,
      '--pre-backup-cmd', 'C:/Users/honey/AppData/Local/Temp/nonexistent-backup-script-r05.cjs', '--health-timeout-ms', '30000',
    ], { expectFail: true });
    ids = await apiPatrolIds(PORT, '2.0.0');
    check('SAFE-01 前置备份脚本失败即中止部署（非零退出），2.0.0 旧服务与数据不受影响', dPreFail.exitCode !== 0 && dPreFail.json && dPreFail.json.status !== 'DEPLOYED' && fs.realpathSync(path.join(BASE_DIR, 'current')).includes('2.0.0') && ids.length >= 2, { exit: dPreFail.exitCode, status: dPreFail.json && dPreFail.json.status, backupStep: dPreFail.json && dPreFail.json.backupStep });

    // 7. health503 与 crash-on-start 自动回滚保护
    const f503 = runCli('scripts/deploy/deploy-release.cjs', ['deploy', '--base-dir', BASE_DIR, '--source-dir', ROOT, '--version', '3.0.0', '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT), '--db-name', DB_NAME, '--fault-mode', 'health503', '--health-timeout-ms', '12000', '--stability-ms', '300'], { expectFail: true });
    const hzAfter503 = await httpGetRetry(`http://127.0.0.1:${PORT}/healthz`);
    check('RB-01 3.0.0 health503 健康检查失败自动拒绝/回滚（非零退出，2.0.0 保持在线）', f503.exitCode !== 0 && fs.realpathSync(path.join(BASE_DIR, 'current')).includes('2.0.0') && hzAfter503.json.version === '2.0.0', { exit: f503.exitCode, status: f503.json && f503.json.status });
    const fCrash = runCli('scripts/deploy/deploy-release.cjs', ['deploy', '--base-dir', BASE_DIR, '--source-dir', ROOT, '--version', '4.0.0', '--port', String(PORT), '--candidate-port', String(CANDIDATE_PORT), '--db-name', DB_NAME, '--fault-mode', 'crash-on-start', '--health-timeout-ms', '12000'], { expectFail: true });
    check('RB-02 4.0.0 启动崩溃自动回滚（非零退出，2.0.0 保持在线，候选端口释放）', fCrash.exitCode !== 0 && fs.realpathSync(path.join(BASE_DIR, 'current')).includes('2.0.0') && lib.getListeningPids(CANDIDATE_PORT).length === 0, { exit: fCrash.exitCode, status: fCrash.json && fCrash.json.status });

    // 8. 在打包后的 2.0.0 release 目录直接启动真实 server/app.js（非 rehearsal-server）
    const relServerDir = path.join(BASE_DIR, 'releases', '2.0.0', 'server');
    const probe = require('net').createServer();
    await new Promise((r) => probe.listen(0, '127.0.0.1', r));
    const realPort = probe.address().port;
    await new Promise((r) => probe.close(r));
    lib.assertSafePort(realPort);
    const secrets = lib.getOrCreateRehearsalJwtSecrets(BASE_DIR);
    const childLog = fs.createWriteStream(path.join(LOG_DIR, 'int-real-app-release.log'));
    realChild = spawn(process.execPath, [path.join(relServerDir, 'app.js')], {
      cwd: relServerDir, shell: false,
      env: {
        ...pgEnv(), NODE_ENV: 'development', DB_DISABLE_MEMORY_FALLBACK: 'true', PORT: String(realPort), DB_NAME,
        JWT_SECRET: TEST_ONLY_Aa1!90cfa872313ba783 || secrets.JWT_SECRET || 'TEST_ONLY_Aa1!dc7d612d7de8843370dab05263e59',
        JWT_REFRESH_SECRET: TEST_ONLY_Aa1!dc0b49cc581cb075 || secrets.JWT_REFRESH_SECRET || 'TEST_ONLY_Aa1!4291fd4c805270865ab8582557eeabfac',
        RELEASE_VERSION: '2.0.0', RELEASE_ID: 'int-rel-2.0.0', SERVE_DIST: '0',
        ATTACHMENT_STORAGE_DRIVER: 'local', ATTACHMENT_LOCAL_DIR: path.join(BASE_DIR, 'shared', 'uploads'),
        HSE_WRITE_PATROL_ENABLED: 'false', HSE_HAZARD_WRITE_ENABLED: 'false',
      },
    });
    realChild.stdout.pipe(childLog);
    realChild.stderr.pipe(childLog);
    const { waitForHealthy } = require(path.join(ROOT, 'scripts/deploy/healthcheck.cjs'));
    const healthyReal = await waitForHealthy({ url: `http://127.0.0.1:${realPort}/healthz`, timeoutMs: 45000, intervalMs: 400, expectRelease: '2.0.0' });
    check('APP-01 打包 2.0.0 内真实 server/app.js 启动成功，/healthz 通过 healthcheck.cjs 版本断言', healthyReal === true);
    const hzRes = await httpPost(`http://127.0.0.1:${realPort}/api/h5/auth/login`, { username: 'no_such_user', password: 'bad' });
    check('APP-02 真实 app.js 已挂载 WP-A /api/h5/auth/login（非 404，非法用户返回 401）', hzRes.statusCode === 401, hzRes.statusCode);
    realChild.kill('SIGTERM');
    const exited = await new Promise((resolve) => {
      const t = setTimeout(() => { try { spawnSync('taskkill', ['/PID', String(realChild.pid), '/T', '/F']); } catch (_) {} resolve('forced'); }, 6000);
      realChild.once('exit', () => { clearTimeout(t); resolve('clean'); });
    });
    check('APP-03 真实 app.js 子进程关闭完成（释放临时端口）', (exited === 'clean' || exited === 'forced') && lib.getListeningPids(realPort).length === 0, exited);
    realChild = null;

    // 9. 生产配置门禁：真实 app.js 在 NODE_ENV=production 指向 test_ 库时拒绝启动（fail-fast）
    const prodTry = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(relServerDir, 'app.js'))})`], {
      cwd: relServerDir, encoding: 'utf8', timeout: 20000,
      env: {
        ...pgEnv(), NODE_ENV: 'production', PORT: String(realPort), DB_NAME,
        JWT_SECRET: 'TEST_ONLY_Aa1!52edc3f4086e948bea601069c10e37caa06f03',
        JWT_REFRESH_SECRET: 'TEST_ONLY_Aa1!b1c27ee7c77e2767fb07ea57ab977200736bed',
        CORS_ORIGINS: 'https://hse.example.test', SERVE_DIST: '0',
      },
    });
    check('APP-04 生产安全门禁：NODE_ENV=production 配 test_ 库名时真实 app.js 显式 exit 1 拒绝启动（非超时强杀）', prodTry.status === 1 && prodTry.signal === null && lib.getListeningPids(realPort).length === 0, { exit: prodTry.status, signal: prodTry.signal });

    // 10. 显式回滚到 1.0.0（验证 expand-only 迁移后的数据向后兼容）
    const rb = runCli('scripts/deploy/rollback-release.cjs', ['--base-dir', BASE_DIR, '--port', String(PORT), '--db-name', DB_NAME, '--db-password', PG.password, '--to', '1.0.0'], { timeout: 120000 });
    ids = await apiPatrolIds(PORT, '1.0.0');
    check('RB-03 显式 rollback-release.cjs 回滚至 1.0.0 成功且旧代码仍读回 001/002（数据兼容）', rb.exitCode === 0 && rb.json && rb.json.status === 'ROLLBACK_OK' && ids.includes('R05-INT-DRILL-001') && ids.includes('R05-INT-DRILL-002'), { exit: rb.exitCode, status: rb.json && rb.json.status, ids });

    // 11. 时间点灾难恢复：post-001 备份 + 后续 002/003 写入 → 恢复至全新空库并逐表校验
    // 先备份含 001 的快照用于精确恢复核对（此刻 2.0.0/1.0.0 均无影响，直接停库外进程无写并发）
    const post001Dump = path.join(BACKUP_DIR, 'post-001-snapshot.dump');
    const b2 = runCli('scripts/deploy/db-backup.cjs', ['--db', DB_NAME, '--out', post001Dump]);
    check('RST-01 二次真实 pg_dump 备份成功（当前含 000/001/002）', b2.exitCode === 0 && b2.json && b2.json.ok);
    const snap2Path = path.join(BACKUP_DIR, 'snap-current.json');
    await snapshotForDb(snap2Path);
    await insertDrillRow('R05-INT-DRILL-003', '003 备份之后的写入', 0);
    await createEmptyDb(RESTORE_DB);
    const rs = runCli('scripts/deploy/db-restore.cjs', ['--db', RESTORE_DB, '--file', post001Dump, '--verify-against-snapshot', snap2Path, '--report', path.join(BACKUP_DIR, 'restore-report.json')], { timeout: 180000 });
    const restoredRows = await dbQuery(RESTORE_DB, 'SELECT client_request_id FROM r04_grid_inspection_records WHERE township_code=$1 ORDER BY client_request_id', [TOWNSHIP]).then((r) => r.rows.map((x) => x.client_request_id));
    check('RST-02 灾难恢复至全新库经快照逐表/约束/哈希校验通过', rs.exitCode === 0 && rs.json && rs.json.ok === true, { exit: rs.exitCode, code: rs.json && rs.json.code });
    check('RST-03 恢复库精确还原备份时点 000/001/002，且不含备份后写入的 003（时间点恢复语义明确）', restoredRows.includes('R05-INT-BASE-000') && restoredRows.includes('R05-INT-DRILL-001') && restoredRows.includes('R05-INT-DRILL-002') && !restoredRows.includes('R05-INT-DRILL-003'), restoredRows);
  } catch (e) {
    check('REHEARSAL-UNCAUGHT-EXCEPTION', false, e.stack || String(e));
  } finally {
    if (realChild) {
      try { spawnSync('taskkill', ['/PID', String(realChild.pid), '/T', '/F']); } catch (_) {}
    }
    const stopRes = runCli('scripts/deploy/deploy-release.cjs', ['stop', '--base-dir', BASE_DIR], { timeout: 60000 });
    check('CLEAN-01 deploy-release.cjs stop 停止全部 ledger 子进程且 5966/5967 无残留监听', stopRes.exitCode === 0 && lib.getListeningPids(PORT).length === 0 && lib.getListeningPids(CANDIDATE_PORT).length === 0, { exit: stopRes.exitCode, p5966: lib.getListeningPids(PORT), p5967: lib.getListeningPids(CANDIDATE_PORT) });
    const p5876After = getPid5876();
    check('CLEAN-02 演练结束后 5876 监听 PID 仍为 [3208]', JSON.stringify(p5876After) === JSON.stringify([3208]), p5876After);
  }

  const result = { ok: fail === 0, pass, fail, total: pass + fail, checks, baseDir: BASE_DIR, db: DB_NAME, restoreDb: RESTORE_DB, port5876Before: [3208], port5876After: getPid5876() };
  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2));
  console.log(`SUMMARY: total=${result.total} pass=${result.pass} fail=${result.fail}`);
  process.exit(result.ok ? 0 : 1);
})();
