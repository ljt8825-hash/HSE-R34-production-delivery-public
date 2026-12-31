#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-03 任务 D：Worker 真实子进程 + 近同时并发启动单实例竞态验证。
 * 范围：仅本机隔离 PG 127.0.0.1:55437 的合成测试库 test_rg3_worker_single_01；
 * 本地文件 Mock 飞书，零外部网络；不读取生产配置/密码/Token。
 * 覆盖：
 * - 近同时启动 2/3 个 Worker：任意时刻至多 1 个存活，其余 OUTBOX_WORKER_ALREADY_RUNNING；
 * - 锁文件原子性、获胜者锁不被失败者删除、心跳 workerId 与存活进程一致；
 * - 异常强杀后健康检查识别 WORKER_LOCK_OWNER_NOT_ALIVE；重启回收陈旧锁；
 * - PID 不存在 / PID 已退出 / 锁文件损坏 / 陈旧 reclaim 守卫 边界；
 * - 文件锁 + DB advisory lock 配合（持 DB 聚合 advisory lock 时 Worker 走 aggregate_lock_busy 不重复消费；释放后消费成功）；
 * - --once 正常退出释放锁；新候选代码绑定 candidateHead。
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { Client } = require('F:/hse-production-acceleration-01/worktrees/candidate/server/node_modules/pg');

const CAND_ROOT = 'F:/hse-production-acceleration-01/worktrees/candidate';
const SERVER_DIR = path.join(CAND_ROOT, 'server');
const TEMPLATE = 'test_r4_worker_template_01';
const DB_NAME = 'test_rg3_worker_single_01';
const OUT_DIR = 'F:/hse-local-test/logs/release-gate-03/rg3-worker-single';
const HOST = '127.0.0.1';
const PORT = 55437;
fs.mkdirSync(OUT_DIR, { recursive: true });
const lockFile = path.join(OUT_DIR, 'worker-single.lock');
const heartbeatFile = path.join(OUT_DIR, 'worker-single-heartbeat.json');
const stateFile = path.join(OUT_DIR, 'mock-feishu-state.json');
const controlFile = path.join(OUT_DIR, 'mock-feishu-control.json');
const emptyEnvFile = path.join(OUT_DIR, 'empty.env');
function rm(p) { try { fs.unlinkSync(p); } catch (_) {} }
for (const f of [lockFile, heartbeatFile, `${lockFile}.reclaim`, stateFile]) rm(f);
fs.writeFileSync(stateFile, JSON.stringify({ nextSeq: 1, records: [], calls: { searchRecords: 0, createRecord: 0, updateRecord: 0, failures: 0 } }, null, 2));
fs.writeFileSync(controlFile, JSON.stringify({ failNext: 0 }, null, 2));
fs.writeFileSync(emptyEnvFile, '# intentionally empty local test dotenv\n');

function detectCandidateHead() {
  if (process.env.CANDIDATE_HEAD && process.env.CANDIDATE_HEAD.trim()) return process.env.CANDIDATE_HEAD.trim();
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: CAND_ROOT, encoding: 'utf8', timeout: 5000 }).trim(); } catch (_) { return 'unknown'; }
}
const candidateHead = detectCandidateHead();

const baseEnv = {};
for (const k of ['PATH', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'PATHEXT', 'COMSPEC']) if (process.env[k] !== undefined) baseEnv[k] = process.env[k];
const workerEnvBase = {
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
delete workerEnvBase.DB_PASSWORD; delete workerEnvBase.PGPASSWORD;

const results = [];
const startedAt = new Date().toISOString();
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function record(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), timestamp: new Date().toISOString(), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${JSON.stringify(detail).slice(0, 600)}`);
}
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } }
function runHealthcheck(extraEnv = {}) {
  const env = { ...workerEnvBase, ...extraEnv };
  if (extraEnv.OUTBOX_HEARTBEAT_MAX_AGE_MS === null) delete env.OUTBOX_HEARTBEAT_MAX_AGE_MS;
  const r = spawnSync(process.execPath, ['scripts/outbox-worker-healthcheck.cjs'], { cwd: SERVER_DIR, env, encoding: 'utf8', timeout: 20000 });
  let json = null; try { json = JSON.parse(String(r.stdout || '').trim()); } catch (_) {}
  return { exitCode: r.status, json, stderr: (r.stderr || '').slice(0, 300) };
}
let childIndex = 0;
const children = [];
function spawnWorker(tag, envOverrides = {}, args = []) {
  childIndex += 1;
  const outPath = path.join(OUT_DIR, `worker-${childIndex}-${tag}.out.log`);
  const errPath = path.join(OUT_DIR, `worker-${childIndex}-${tag}.err.log`);
  const outStream = fs.createWriteStream(outPath, { flags: 'a' });
  const errStream = fs.createWriteStream(errPath, { flags: 'a' });
  const proc = spawn(process.execPath, ['scripts/run-outbox-worker.cjs', ...args], { cwd: SERVER_DIR, env: { ...workerEnvBase, ...envOverrides }, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => outStream.write(d));
  proc.stderr.on('data', (d) => errStream.write(d));
  const state = { proc, tag, outPath, errPath, exit: null, exitAt: null, spawnAt: Date.now() };
  proc.on('exit', (code, signal) => { state.exit = { code, signal }; state.exitAt = Date.now(); });
  children.push(state);
  return state;
}
async function waitFor(label, fn, timeoutMs = 20000, intervalMs = 150) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastErr = e; }
    await sleep(intervalMs);
  }
  throw new Error(`WAIT_TIMEOUT ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}
async function killAndWait(state) {
  if (state && state.proc.exitCode === null) {
    try { process.kill(state.proc.pid, 'SIGKILL'); } catch (_) {}
    await waitFor(`kill ${state.tag}`, () => state.exit, 8000);
  }
}

(async () => {
  let pool = null;
  const roundSummaries = [];
  try {
    const admin = new Client({ host: HOST, port: PORT, user: 'postgres', database: 'postgres' });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB_NAME} TEMPLATE ${TEMPLATE}`);
    await admin.end();
    pool = new Client({ host: HOST, port: PORT, user: 'postgres', database: DB_NAME });
    await pool.connect();

    // 1) 3 轮近同时 2 Worker 启动竞态（每轮先强杀获胜者生成陈旧锁，下一轮在陈旧锁上竞态回收）
    for (let round = 1; round <= 3; round += 1) {
      rm(heartbeatFile); rm(`${lockFile}.reclaim`);
      // 上一轮强杀后锁文件仍在（真实 PID 已退出）；第 1 轮无锁
      const a = spawnWorker(`r${round}-a`);
      const b = spawnWorker(`r${round}-b`);
      const spawnDeltaMs = Math.abs(a.spawnAt - b.spawnAt);
      await sleep(5000);
      const alive = [a, b].filter((w) => w.proc.exitCode === null && !w.exit);
      const dead = [a, b].filter((w) => w.exit);
      const survivor = alive.length === 1 ? alive[0] : null;
      const loser = dead.length === 1 ? dead[0] : null;
      const lock = readJson(lockFile);
      const hb = readJson(heartbeatFile);
      const hc = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '10000' });
      const loserErr = loser ? fs.readFileSync(loser.errPath, 'utf8') : '';
      const pass = Boolean(
        alive.length === 1 && dead.length === 1 && survivor && loser &&
        loser.exit && loser.exit.code === 1 && loserErr.includes('OUTBOX_WORKER_ALREADY_RUNNING') &&
        lock && Number(lock.pid) === survivor.proc.pid &&
        hb && hb.status === 'running' && String(hb.workerId || '').includes(String(survivor.proc.pid)) &&
        hc.exitCode === 0 && hc.json && hc.json.healthy === true &&
        hc.json.singleInstanceLock && hc.json.singleInstanceLock.ownerAlive === true && Number(hc.json.singleInstanceLock.ownerPid) === survivor.proc.pid
      );
      roundSummaries.push({ round, spawnDeltaMs, alive: alive.map((w) => w.proc.pid), rejected: dead.map((w) => ({ pid: w.proc.pid, exit: w.exit })), survivorPid: survivor ? survivor.proc.pid : null, lockPid: lock && lock.pid, heartbeatWorkerId: hb && hb.workerId, healthcheck: hc.json });
      record(`concurrent-start-round-${round}:near-simultaneous-two-workers-exactly-one-owns-lock`, pass, { spawnDeltaMs, alivePids: alive.map((w) => w.proc.pid), dead: dead.map((w) => ({ pid: w.proc.pid, exit: w.exit })), loserErrTail: loserErr.slice(-260), lock, hbWorkerId: hb && hb.workerId, hcExit: hc.exitCode, hcReasons: hc.json && hc.json.reasons, lockCheck: hc.json && hc.json.singleInstanceLock });

      if (survivor) {
        await killAndWait(survivor);
        const hcDead = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '60000' });
        const reasons = (hcDead.json && hcDead.json.reasons) || [];
        record(`concurrent-start-round-${round}:killed-owner-detected-by-healthcheck-and-lock-retained-for-reclaim`, hcDead.exitCode === 1 && hcDead.json && hcDead.json.healthy === false && reasons.includes('WORKER_LOCK_OWNER_NOT_ALIVE') && Boolean(readJson(lockFile)) && Number(readJson(lockFile).pid) === survivor.proc.pid, { reasons, lock: readJson(lockFile), hc: hcDead.json && { healthy: hcDead.json.healthy, lock: hcDead.json.singleInstanceLock } });
      }
    }

    // 2) 3 个 Worker 近同时启动（陈旧锁背景）
    rm(heartbeatFile); rm(`${lockFile}.reclaim`);
    const tri = [spawnWorker('tri-a'), spawnWorker('tri-b'), spawnWorker('tri-c')];
    const triDelta = Math.max(...tri.map((w) => w.spawnAt)) - Math.min(...tri.map((w) => w.spawnAt));
    await sleep(5000);
    const triAlive = tri.filter((w) => w.proc.exitCode === null && !w.exit);
    const triDead = tri.filter((w) => w.exit);
    const triLock = readJson(lockFile);
    const triWinner = triAlive.length === 1 ? triAlive[0] : null;
    const triAllRejected = triDead.every((w) => w.exit && w.exit.code === 1 && fs.readFileSync(w.errPath, 'utf8').includes('OUTBOX_WORKER_ALREADY_RUNNING'));
    record('concurrent-start-three-workers-exactly-one-survives-two-rejected', triAlive.length === 1 && triDead.length === 2 && triAllRejected && triWinner && triLock && Number(triLock.pid) === triWinner.proc.pid, { spawnDeltaMs: triDelta, alivePids: triAlive.map((w) => w.proc.pid), deadCount: triDead.length, allRejected: triAllRejected, lockPid: triLock && triLock.pid });
    if (triWinner) await killAndWait(triWinner);

    // 3) 锁文件边界：PID 不存在、PID 已退出、锁文件损坏、陈旧 reclaim 守卫
    {
      // PID 不存在
      fs.writeFileSync(lockFile, JSON.stringify({ pid: 999999, startedAt: new Date().toISOString() }));
      rm(heartbeatFile);
      const w = spawnWorker('nonexistent-pid');
      const hb = await waitFor('nonexistent-pid heartbeat', async () => { const h = readJson(heartbeatFile); return h && h.status === 'running' && String(h.workerId || '').includes(String(w.proc.pid)) && Number(h.runsCompleted) >= 1 ? h : null; }, 20000);
      const lk = readJson(lockFile);
      const hc = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
      record('stale-lock-nonexistent-pid-reclaimed-by-new-worker', w.proc.exitCode === null && lk && Number(lk.pid) === w.proc.pid && hc.exitCode === 0 && hc.json && hc.json.healthy === true, { newPid: w.proc.pid, lock: lk, heartbeatWorkerId: hb.workerId, hcExit: hc.exitCode });
      await killAndWait(w);
    }
    {
      // PID 已退出（真实子进程退出后的 PID）
      const shortLived = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8', timeout: 10000 });
      const pid = shortLived.pid || 888888;
      try { process.kill(pid, 0); } catch (_) {}
      fs.writeFileSync(lockFile, JSON.stringify({ pid, startedAt: new Date().toISOString() }));
      rm(heartbeatFile);
      const w = spawnWorker('exited-pid');
      const hb = await waitFor('exited-pid heartbeat', async () => { const h = readJson(heartbeatFile); return h && h.status === 'running' && String(h.workerId || '').includes(String(w.proc.pid)) && Number(h.runsCompleted) >= 1 ? h : null; }, 20000);
      const lk = readJson(lockFile);
      record('stale-lock-exited-pid-reclaimed-by-new-worker', w.proc.exitCode === null && lk && Number(lk.pid) === w.proc.pid && hb && String(hb.workerId).includes(String(w.proc.pid)), { stalePid: pid, newPid: w.proc.pid, lock: lk });
      await killAndWait(w);
    }
    {
      // 锁文件损坏（非 JSON） + 陈旧 reclaim 守卫（坏 JSON）
      fs.writeFileSync(lockFile, '{not-a-json-lock');
      fs.writeFileSync(`${lockFile}.reclaim`, '{corrupt-guard');
      rm(heartbeatFile);
      const w = spawnWorker('corrupt-lock-and-guard');
      const hb = await waitFor('corrupt-lock heartbeat', async () => { const h = readJson(heartbeatFile); return h && h.status === 'running' && String(h.workerId || '').includes(String(w.proc.pid)) && Number(h.runsCompleted) >= 1 ? h : null; }, 20000);
      const lk = readJson(lockFile);
      const guardStillExists = fs.existsSync(`${lockFile}.reclaim`);
      record('corrupt-lock-and-stale-reclaim-guard-recovered', w.proc.exitCode === null && lk && Number(lk.pid) === w.proc.pid && !guardStillExists, { newPid: w.proc.pid, lock: lk, guardStillExists, heartbeatWorkerId: hb.workerId });
      await killAndWait(w);
    }

    // 4) 文件锁 + DB 聚合 advisory lock 配合：外部会话持有 sync:activity:<id> 时 --once 退回 retry_wait，不登记 map；释放后 done
    rm(heartbeatFile); rm(lockFile); rm(`${lockFile}.reclaim`);
    const emp = (await pool.query('SELECT id FROM public.employee WHERE is_deleted = false ORDER BY id LIMIT 1')).rows[0];
    if (!emp) throw new Error('template lacks synthetic employee');
    const uniq = `RG3CONC${Date.now().toString().slice(-8)}`;
    const act = await pool.query(
      `INSERT INTO public.training_activity_records
         (record_no, batch_no, activity_kind, state_code, submitter_employee_id, submitter_dept, town, month, client_request_id, sync_revision)
       VALUES ($1, 'RG3-CONC', 'daily_training', 'uploaded', $2, '本地测试部门', '青山镇', '2026-12', $3, 1) RETURNING id`,
      [uniq, emp.id, `rg3-conc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`],
    );
    const activityId = Number(act.rows[0].id);
    const outboxId = Number((await pool.query(
      `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, event_type, payload, status, attempts)
       VALUES ('activity', $1, 1, 'upsert', jsonb_build_object('rg3ConcurrencyTest', $2::text), 'pending', 0) RETURNING id`,
      [activityId, uniq],
    )).rows[0].id);
    const lockClient = new Client({ host: HOST, port: PORT, user: 'postgres', database: DB_NAME });
    await lockClient.connect();
    const lockKey = `sync:activity:${activityId}`;
    await lockClient.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [lockKey]);
    const onceLocked = spawnSync(process.execPath, ['scripts/run-outbox-worker.cjs', '--once'], { cwd: SERVER_DIR, env: workerEnvBase, encoding: 'utf8', timeout: 30000 });
    const obAfterLocked = (await pool.query('SELECT id, status, attempts, last_error, locked_by FROM public.pg_sync_outbox WHERE id=$1', [outboxId])).rows[0];
    const mapLockedCount = Number((await pool.query("SELECT count(*)::int AS n FROM public.external_record_map WHERE biz_type='activity' AND pg_id=$1", [activityId])).rows[0].n);
    record('db-advisory-lock-held-worker-defers-without-duplicate-map', onceLocked.status === 0 && obAfterLocked && obAfterLocked.status === 'retry_wait' && String(obAfterLocked.last_error || '').includes('aggregate_lock_busy') && mapLockedCount === 0 && !fs.existsSync(lockFile), { outbox: obAfterLocked, mapLockedCount, lockExistsAfterOnce: fs.existsSync(lockFile), stdoutTail: String(onceLocked.stdout || '').slice(-220), stderrTail: String(onceLocked.stderr || '').slice(-160) });
    await lockClient.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockKey]);
    await lockClient.end();
    await pool.query('UPDATE public.pg_sync_outbox SET next_retry_at = now() WHERE id=$1', [outboxId]);
    const onceFree = spawnSync(process.execPath, ['scripts/run-outbox-worker.cjs', '--once'], { cwd: SERVER_DIR, env: workerEnvBase, encoding: 'utf8', timeout: 30000 });
    const obAfterFree = (await pool.query('SELECT id, status, attempts, last_error FROM public.pg_sync_outbox WHERE id=$1', [outboxId])).rows[0];
    const mapAfterFree = (await pool.query("SELECT * FROM public.external_record_map WHERE biz_type='activity' AND pg_id=$1 AND feishu_app_token='localApp' AND feishu_table_id='localTbl'", [activityId])).rows[0];
    record('db-advisory-lock-released-worker-consumes-once-and-releases-file-lock', onceFree.status === 0 && obAfterFree && obAfterFree.status === 'done' && mapAfterFree && mapAfterFree.sync_status === 'synced' && !fs.existsSync(lockFile), { outbox: obAfterFree, mapStatus: mapAfterFree && mapAfterFree.sync_status, lockExistsAfterOnce: fs.existsSync(lockFile), stdoutTail: String(onceFree.stdout || '').slice(-180) });

    // 5) 正常 --once 退出释放锁，且旧锁不存在时再次 once 可运行
    rm(lockFile); rm(heartbeatFile);
    const onceClean = spawnSync(process.execPath, ['scripts/run-outbox-worker.cjs', '--once'], { cwd: SERVER_DIR, env: workerEnvBase, encoding: 'utf8', timeout: 30000 });
    record('once-mode-normal-exit-releases-single-instance-lock', onceClean.status === 0 && !fs.existsSync(lockFile) && String(onceClean.stdout || '').includes('ONCE_SUMMARY') && String(onceClean.stdout || '').includes('单实例锁已获取'), { exitCode: onceClean.status, lockExists: fs.existsSync(lockFile), stdoutTail: String(onceClean.stdout || '').slice(-220) });

    const summary = {
      task: 'HSE-RELEASE-GATE-03-WORKER-CONCURRENCY',
      candidateHead,
      startedAt, endedAt: new Date().toISOString(),
      template: TEMPLATE, dbName: DB_NAME, host: HOST, port: PORT,
      lockFile, heartbeatFile,
      rounds: roundSummaries,
      total: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length,
      results,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'worker-concurrency-result.json'), JSON.stringify(summary, null, 2));
    console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed} candidateHead=${candidateHead}`);
    process.exit(summary.failed ? 1 : 0);
  } catch (e) {
    console.error('RUNNER_ERROR', e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT_DIR, 'worker-concurrency-result.json'), JSON.stringify({ task: 'HSE-RELEASE-GATE-03-WORKER-CONCURRENCY', candidateHead, startedAt, endedAt: new Date().toISOString(), error: String(e && e.stack ? e.stack : e), total: results.length, passed: results.filter((r) => r.pass).length, failed: results.filter((r) => !r.pass).length, results }, null, 2));
    process.exit(1);
  } finally {
    for (const c of children) { if (c && c.proc.exitCode === null) { try { process.kill(c.proc.pid, 'SIGKILL'); } catch (_) {} } }
    if (pool) await pool.end().catch(() => {});
  }
})();
