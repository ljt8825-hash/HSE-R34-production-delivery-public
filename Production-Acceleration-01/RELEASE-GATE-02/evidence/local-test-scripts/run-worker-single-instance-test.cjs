#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-02：Worker 单实例锁 + 健康门禁真实子进程验证。
 * 仅使用本机隔离 PG 55437 的合成测试模板库克隆 test_rg2_worker_single_01；不连接生产/飞书真实 API。
 */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { Client } = require('F:/hse-production-acceleration-01/worktrees/candidate/server/node_modules/pg');

const SERVER_DIR = 'F:/hse-production-acceleration-01/worktrees/candidate/server';
const TEMPLATE = 'test_r4_worker_template_01';
const DB_NAME = 'test_rg2_worker_single_01';
const OUT_DIR = 'F:/hse-local-test/logs/release-gate-02/rg2-worker-single';
const HOST = '127.0.0.1';
const PORT = 55437;
fs.mkdirSync(OUT_DIR, { recursive: true });
const lockFile = path.join(OUT_DIR, 'worker-single.lock');
const heartbeatFile = path.join(OUT_DIR, 'worker-single-heartbeat.json');
const stateFile = path.join(OUT_DIR, 'mock-feishu-state.json');
const controlFile = path.join(OUT_DIR, 'mock-feishu-control.json');
const emptyEnvFile = path.join(OUT_DIR, 'empty.env');
for (const f of [lockFile, heartbeatFile]) { try { fs.unlinkSync(f); } catch (_) {} }
fs.writeFileSync(stateFile, JSON.stringify({ nextSeq: 1, records: [], calls: { searchRecords: 0, createRecord: 0, updateRecord: 0, failures: 0 } }, null, 2));
fs.writeFileSync(controlFile, JSON.stringify({ failNext: 0 }, null, 2));
fs.writeFileSync(emptyEnvFile, '# intentionally empty local test dotenv\n');

const baseEnv = {};
for (const k of ['PATH', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'PATHEXT', 'COMSPEC']) if (process.env[k] !== undefined) baseEnv[k] = process.env[k];
const workerEnv = {
  ...baseEnv,
  NODE_ENV: 'test',
  DOTENV_CONFIG_PATH: emptyEnvFile,
  FEISHU_SYNC_ENABLED: 'true',
  FEISHU_SYNC_ENV: 'test',
  FEISHU_SYNC_ALLOWED_TARGETS: JSON.stringify(['localApp:localTbl']),
  FEISHU_OUTBOX_TARGET_MAP: JSON.stringify({ activity: { appToken: 'localApp', tableId: 'localTbl', searchField: '幂等键' } }),
  FEISHU_CLIENT_MODULE: path.join(SERVER_DIR, 'test', 'local-worker', 'mockFeishuClient.cjs'),
  OUTBOX_FIELD_RESOLVER_MODULE: path.join(SERVER_DIR, 'test', 'local-worker', 'mockFieldResolver.cjs'),
  DB_HOST: HOST, DB_PORT: String(PORT), DB_USER: 'postgres', DB_NAME,
  OUTBOX_POLL_MS: '500', OUTBOX_BATCH_SIZE: '5', OUTBOX_HEARTBEAT_INTERVAL_MS: '1000',
  OUTBOX_HEARTBEAT_FILE: heartbeatFile, OUTBOX_SINGLE_INSTANCE_LOCK_FILE: lockFile, OUTBOX_MAX_ATTEMPTS: '3',
  LOCAL_MOCK_FEISHU_STATE: stateFile, LOCAL_MOCK_FEISHU_CONTROL: controlFile,
};
delete workerEnv.DB_PASSWORD; delete workerEnv.PGPASSWORD;

const results = [];
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function record(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), timestamp: new Date().toISOString(), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${JSON.stringify(detail).slice(0, 700)}`);
}
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }
function runHealthcheck(extraEnv = {}) {
  const env = { ...workerEnv, ...extraEnv };
  if (extraEnv.OUTBOX_HEARTBEAT_MAX_AGE_MS === null) delete env.OUTBOX_HEARTBEAT_MAX_AGE_MS;
  const r = spawnSync(process.execPath, ['scripts/outbox-worker-healthcheck.cjs'], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 20000 });
  let json = null; try { json = JSON.parse(String(r.stdout || '').trim()); } catch (_) {}
  return { exitCode: r.status, json, stderr: (r.stderr || '').slice(0, 300) };
}
let childIndex = 0;
function startWorker(tag) {
  childIndex += 1;
  const outPath = path.join(OUT_DIR, `worker-${childIndex}-${tag}.out.log`);
  const errPath = path.join(OUT_DIR, `worker-${childIndex}-${tag}.err.log`);
  const outStream = fs.createWriteStream(outPath, { flags: 'a' });
  const errStream = fs.createWriteStream(errPath, { flags: 'a' });
  const proc = spawn(process.execPath, ['scripts/run-outbox-worker.cjs'], { cwd: SERVER_DIR, env: workerEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => outStream.write(d));
  proc.stderr.on('data', (d) => errStream.write(d));
  const state = { proc, tag, outPath, errPath, exit: null, exitAt: null };
  proc.on('exit', (code, signal) => { state.exit = { code, signal }; state.exitAt = new Date().toISOString(); });
  return state;
}
async function waitFor(label, fn, timeoutMs = 20000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
    await sleep(intervalMs);
  }
  throw new Error(`WAIT_TIMEOUT ${label}`);
}

(async () => {
  let A = null; let B = null; let C = null;
  try {
    const admin = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB_NAME} TEMPLATE ${TEMPLATE}`);
    await admin.end();

    A = startWorker('primary');
    const hbA = await waitFor('A heartbeat running runsCompleted>=1', async () => { const hb = readJson(heartbeatFile); return hb && hb.status === 'running' && Number(hb.runsCompleted) >= 1 ? hb : null; }, 20000);
    const lockA = readJson(lockFile);
    record('primary-worker-started-with-lock', Boolean(hbA) && lockA && Number(lockA.pid) === A.proc.pid, { pid: A.proc.pid, lock: lockA, heartbeatStatus: hbA.status, runsCompleted: hbA.runsCompleted });

    const hcHealthy = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
    record('healthcheck-healthy-with-live-lock-owner', hcHealthy.exitCode === 0 && hcHealthy.json && hcHealthy.json.healthy === true && hcHealthy.json.singleInstanceLock && hcHealthy.json.singleInstanceLock.ownerAlive === true && Number(hcHealthy.json.singleInstanceLock.ownerPid) === A.proc.pid, { exitCode: hcHealthy.exitCode, healthy: hcHealthy.json && hcHealthy.json.healthy, reasons: hcHealthy.json && hcHealthy.json.reasons, lock: hcHealthy.json && hcHealthy.json.singleInstanceLock });

    B = startWorker('duplicate');
    await waitFor('B exits', () => B.exit, 10000);
    const errLogB = fs.readFileSync(B.errPath, 'utf8');
    const lockAfterB = readJson(lockFile);
    record('second-worker-rejected-by-single-instance-lock', B.exit && B.exit.code === 1 && errLogB.includes('OUTBOX_WORKER_ALREADY_RUNNING') && A.exit === null && lockAfterB && Number(lockAfterB.pid) === A.proc.pid, { bExit: B.exit, bErrTail: errLogB.slice(-300), aAlive: A.exit === null, lockPid: lockAfterB && lockAfterB.pid });

    // 模拟异常退出：SIGKILL 主 Worker（systemd 场景下 Restart=always 会拉起；此处验证健康门禁立即识别锁属主死亡）
    A.proc.kill('SIGKILL');
    await waitFor('A killed', () => A.exit, 8000);
    fs.writeFileSync(heartbeatFile, JSON.stringify({ ...readJson(heartbeatFile), lastRunAt: Date.now(), status: 'running', runsCompleted: 999, consecutiveErrors: 0 }), 'utf8');
    const hcDeadOwner = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '60000' });
    const reasonsDead = (hcDeadOwner.json && hcDeadOwner.json.reasons) || [];
    record('healthcheck-detects-abnormal-exit-even-with-fresh-heartbeat', hcDeadOwner.exitCode === 1 && hcDeadOwner.json && hcDeadOwner.json.healthy === false && reasonsDead.includes('WORKER_LOCK_OWNER_NOT_ALIVE') && hcDeadOwner.json.singleInstanceLock && hcDeadOwner.json.singleInstanceLock.ownerAlive === false, { exitCode: hcDeadOwner.exitCode, reasons: reasonsDead, lock: hcDeadOwner.json && hcDeadOwner.json.singleInstanceLock, heartbeat: hcDeadOwner.json && hcDeadOwner.json.worker });

    // 重启：陈旧锁被回收；新 Worker 接管并恢复健康
    try { fs.unlinkSync(heartbeatFile); } catch (_) {}
    C = startWorker('restarted');
    const hbC = await waitFor('C heartbeat running', async () => {
      const hb = readJson(heartbeatFile);
      return hb && hb.status === 'running' && String(hb.workerId || '').includes(String(C.proc.pid)) && Number(hb.runsCompleted) >= 1 && C.exit === null ? hb : null;
    }, 20000);
    const lockC = readJson(lockFile);
    const hcRecovered = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
    record('restart-reclaims-stale-lock-and-recovers-health', C.exit === null && lockC && Number(lockC.pid) === C.proc.pid && hcRecovered.exitCode === 0 && hcRecovered.json && hcRecovered.json.healthy === true && hcRecovered.json.singleInstanceLock && hcRecovered.json.singleInstanceLock.ownerAlive === true, { cPid: C.proc.pid, workerId: hbC.workerId, lock: lockC, hcExit: hcRecovered.exitCode, healthy: hcRecovered.json && hcRecovered.json.healthy, reasons: hcRecovered.json && hcRecovered.json.reasons, lockCheck: hcRecovered.json && hcRecovered.json.singleInstanceLock });

    // 健康门禁：数据库不可达
    const hcDbDown = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000', DB_PORT: String(PORT + 1000) });
    record('healthcheck-detects-database-unreachable', hcDbDown.exitCode === 1 && hcDbDown.json && hcDbDown.json.healthy === false && hcDbDown.json.dbConnected === false, { exitCode: hcDbDown.exitCode, healthy: hcDbDown.json && hcDbDown.json.healthy, dbConnected: hcDbDown.json && hcDbDown.json.dbConnected, reasons: hcDbDown.json && hcDbDown.json.reasons });

    // Windows 上 child.kill('SIGTERM') 为 TerminateProcess 语义（不会投递优雅停机 handler），
    // 因此此处强制终止 C 后验证健康门禁识别锁属主死亡；优雅退出/锁释放用独立 --once 真实进程验证。
    C.proc.kill('SIGKILL');
    await waitFor('C killed', () => C.exit, 8000);
    const hcAfterKill = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '60000' });
    const reasonsKilled = (hcAfterKill.json && hcAfterKill.json.reasons) || [];
    record('healthcheck-unhealthy-after-worker-forced-kill', hcAfterKill.exitCode === 1 && hcAfterKill.json && hcAfterKill.json.healthy === false && reasonsKilled.includes('WORKER_LOCK_OWNER_NOT_ALIVE'), { cExit: C.exit, hcExit: hcAfterKill.exitCode, reasons: reasonsKilled, lockCheck: hcAfterKill.json && hcAfterKill.json.singleInstanceLock });

    const lockOnce = path.join(OUT_DIR, 'worker-once.lock');
    try { fs.unlinkSync(lockOnce); } catch (_) {}
    const onceRes = spawnSync(process.execPath, ['scripts/run-outbox-worker.cjs', '--once'], {
      cwd: SERVER_DIR,
      env: { ...workerEnv, OUTBOX_SINGLE_INSTANCE_LOCK_FILE: lockOnce, OUTBOX_HEARTBEAT_FILE: path.join(OUT_DIR, 'worker-once-heartbeat.json') },
      encoding: 'utf8', timeout: 30000,
    });
    const lockOnceExists = fs.existsSync(lockOnce);
    record('once-mode-acquires-and-releases-lock-on-normal-exit', onceRes.status === 0 && !lockOnceExists && String(onceRes.stdout || '').includes('单实例锁已获取') && String(onceRes.stdout || '').includes('ONCE_SUMMARY'), { exitCode: onceRes.status, lockExistsAfterExit: lockOnceExists, stdoutTail: String(onceRes.stdout || '').slice(-300), stderrTail: String(onceRes.stderr || '').slice(-200) });

    const summary = {
      tool: 'rg2-worker-single-instance-test',
      startedAt: new Date().toISOString(),
      candidateHead: process.env.CANDIDATE_HEAD || null,
      template: TEMPLATE, dbName: DB_NAME, lockFile, heartbeatFile,
      total: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length,
      results,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'worker-single-instance-result.json'), JSON.stringify(summary, null, 2));
    console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed}`);
    process.exit(summary.failed ? 1 : 0);
  } catch (e) {
    console.error('RUNNER_ERROR', e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT_DIR, 'worker-single-instance-result.json'), JSON.stringify({ tool: 'rg2-worker-single-instance-test', error: String(e && e.stack ? e.stack : e), results }, null, 2));
    process.exit(1);
  } finally {
    for (const w of [A, B, C]) { if (w && w.proc.exitCode === null) { try { w.proc.kill('SIGKILL'); } catch (_) {} } }
  }
})();
