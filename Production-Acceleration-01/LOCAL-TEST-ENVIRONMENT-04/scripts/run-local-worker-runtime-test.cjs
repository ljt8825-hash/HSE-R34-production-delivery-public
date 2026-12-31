'use strict';

/**
 * HSE-LOCAL-TEST-ENVIRONMENT-04 可重复本机 Outbox Worker 真实运行验证脚本（当前候选复验）。
 *
 * 安全边界：
 * - 仅连接 127.0.0.1 且端口非 5432 的本机隔离 PostgreSQL；
 * - 数据库名强制 ^test_[A-Za-z0-9_]+$，每次从正式 bootstrap 模板全新克隆，不触碰正式库；
 * - 飞书客户端与字段映射全部为本地文件 Mock，零外部网络调用；不读取生产 .env/密码/Token。
 *
 * 覆盖场景：
 * 1) Worker 真实常驻进程启动、心跳持续更新、runsCompleted>=1、lastRunAt 新鲜、健康检查 exit 0；
 * 2) 实际消费 Outbox -> done 且 external_record_map 绑定 synced；
 * 3) 同一业务对象新版本事件 -> Search-Before-Create 命中已有记录走 update，不重复 create；
 * 4) 模拟飞书 5xx -> retry_wait/attempts>=1，故障恢复后重试成功 done；
 * 5) 真实数据库连接被 pg_terminate_backend 断开 -> Worker 进程存活并重连，后续新任务继续消费 done；
 * 6) 强制杀 Worker -> 健康检查识别 stale/not running 返回非 0；重启新 Worker 消费待处理任务并恢复健康；
 * 7) 数据库连接异常时健康检查返回非 0。
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { Client, Pool } = require('pg');

const SERVER_DIR = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
function detectCandidateHead() {
  if (process.env.CANDIDATE_HEAD && process.env.CANDIDATE_HEAD.trim()) return process.env.CANDIDATE_HEAD.trim();
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(SERVER_DIR, '..'), encoding: 'utf8', timeout: 5000 }).trim();
  } catch (_) { return 'unknown'; }
}

function parseArgs(argv) {
  const out = {
    dbName: 'test_r4_worker_runtime_01',
    template: 'test_r4_worker_template_01',
    port: Number(process.env.DB_PORT || 55437),
    outputDir: path.resolve(SERVER_DIR, '..', '..', 'hse-local-test', 'logs', 'r4-worker'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--db-name') out.dbName = argv[++i];
    else if (a === '--template') out.template = argv[++i];
    else if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--output-dir') out.outputDir = path.resolve(argv[++i]);
  }
  return out;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT_FAILED: ${msg}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert(/^test_[A-Za-z0-9_]+$/.test(opts.dbName), `DB 名必须为 test_*：${opts.dbName}`);
  assert(/^test_[A-Za-z0-9_]+$/.test(opts.template), `模板库必须为 test_*：${opts.template}`);
  assert(opts.port !== 5432 && opts.port > 0, `禁止使用 5432 默认端口：${opts.port}`);
  fs.mkdirSync(opts.outputDir, { recursive: true });

  const result = {
    task: 'HSE-LOCAL-TEST-ENVIRONMENT-04',
    candidateHead: detectCandidateHead(),
    dbName: opts.dbName,
    template: opts.template,
    host: HOST,
    port: opts.port,
    startedAt: new Date().toISOString(),
    steps: [],
    pass: false,
  };
  const step = (name, details) => {
    result.steps.push({ name, at: new Date().toISOString(), ...details });
    console.log(`[worker-runtime-test] OK ${name} ${details && details.summary ? details.summary : ''}`);
  };

  const admin = new Client({ host: HOST, port: opts.port, user: 'postgres', database: 'postgres', connectionTimeoutMillis: 5000 });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${opts.dbName}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${opts.dbName}" TEMPLATE "${opts.template}"`);
  } finally {
    await admin.end();
  }
  step('clone_fresh_database', { summary: `${opts.dbName} <- ${opts.template}` });

  const pool = new Pool({ host: HOST, port: opts.port, user: 'postgres', database: opts.dbName, max: 4 });
  // 断连恢复用例会主动终止本库连接；测试自身 Pool 也需监听 error，避免未捕获 idle 错误中断脚本。
  pool.on('error', () => {});
  const stateFile = path.join(opts.outputDir, 'mock-feishu-state.json');
  const controlFile = path.join(opts.outputDir, 'mock-feishu-control.json');
  const heartbeatFile = path.join(opts.outputDir, 'worker-heartbeat.json');
  const emptyEnvFile = path.join(opts.outputDir, 'empty.env');
  fs.writeFileSync(stateFile, JSON.stringify({ nextSeq: 1, records: [], calls: { searchRecords: 0, createRecord: 0, updateRecord: 0, failures: 0 } }, null, 2));
  fs.writeFileSync(controlFile, JSON.stringify({ failNext: 0 }, null, 2));
  fs.writeFileSync(emptyEnvFile, '# intentionally empty local test dotenv\n');
  try { fs.unlinkSync(heartbeatFile); } catch (_) {}

  const baseEnv = {};
  for (const k of ['PATH', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'PATHEXT', 'COMSPEC']) {
    if (process.env[k] !== undefined) baseEnv[k] = process.env[k];
  }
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
    DB_HOST: HOST,
    DB_PORT: String(opts.port),
    DB_USER: 'postgres',
    DB_NAME: opts.dbName,
    OUTBOX_POLL_MS: '500',
    OUTBOX_BATCH_SIZE: '5',
    OUTBOX_HEARTBEAT_INTERVAL_MS: '1000',
    OUTBOX_HEARTBEAT_FILE: heartbeatFile,
    OUTBOX_MAX_ATTEMPTS: '3',
    LOCAL_MOCK_FEISHU_STATE: stateFile,
    LOCAL_MOCK_FEISHU_CONTROL: controlFile,
  };
  delete workerEnv.DB_PASSWORD;
  delete workerEnv.PGPASSWORD;

  const logs = [];
  let child = null;
  let childIndex = 0;
  function startWorker(tag) {
    childIndex += 1;
    const outPath = path.join(opts.outputDir, `worker-${childIndex}-${tag}.out.log`);
    const errPath = path.join(opts.outputDir, `worker-${childIndex}-${tag}.err.log`);
    const outStream = fs.createWriteStream(outPath, { flags: 'a' });
    const errStream = fs.createWriteStream(errPath, { flags: 'a' });
    const proc = spawn(process.execPath, ['scripts/run-outbox-worker.cjs'], {
      cwd: SERVER_DIR,
      env: workerEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stdout.on('data', (d) => { outStream.write(d); });
    proc.stderr.on('data', (d) => { errStream.write(d); });
    proc.on('exit', (code, signal) => logs.push({ tag, pid: proc.pid, code, signal }));
    return { proc, outPath, errPath };
  }

  async function readHeartbeat() {
    try { return JSON.parse(fs.readFileSync(heartbeatFile, 'utf8')); } catch (_) { return null; }
  }

  async function waitFor(label, fn, timeoutMs = 20000, intervalMs = 250) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const v = await fn();
        if (v) return v;
      } catch (e) { lastErr = e; }
      await sleep(intervalMs);
    }
    throw new Error(`WAIT_TIMEOUT ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
  }

  async function seedActivityAndOutbox(marker, syncRevision = 1, eventType = 'upsert') {
    const emp = (await pool.query(
      'SELECT id FROM public.employee WHERE is_deleted = false ORDER BY id LIMIT 1',
    )).rows[0];
    assert(emp, '模板库缺少合成 employee');
    const uniq = `${marker}${Date.now().toString().slice(-8)}`.slice(0, 24);
    const clientRequestId = `local-worker-${marker}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const act = await pool.query(
      `INSERT INTO public.training_activity_records
         (record_no, batch_no, activity_kind, state_code, submitter_employee_id, submitter_dept, town, month, client_request_id, sync_revision)
       VALUES ($1, 'LOCAL-WORKER', 'daily_training', 'uploaded', $2, '本地测试部门', '青山镇', '2026-12', $3, $4)
       RETURNING id`,
      [uniq, emp.id, clientRequestId, syncRevision],
    );
    const activityId = Number(act.rows[0].id);
    const ob = await pool.query(
      `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, event_type, payload, status, attempts)
       VALUES ('activity', $1, $2, $3, jsonb_build_object('localWorkerTest', $4::text), 'pending', 0)
       RETURNING id`,
      [activityId, syncRevision, eventType, marker],
    );
    return { activityId, outboxId: Number(ob.rows[0].id) };
  }

  async function getOutbox(id) {
    return (await pool.query('SELECT id, status, attempts, next_retry_at, last_error FROM public.pg_sync_outbox WHERE id=$1', [id])).rows[0];
  }

  function runHealthcheck(extraEnv = {}) {
    const env = { ...workerEnv, ...extraEnv };
    const r = spawnSync(process.execPath, ['scripts/outbox-worker-healthcheck.cjs'], {
      cwd: SERVER_DIR,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
    let parsed = null;
    try { parsed = JSON.parse(String(r.stdout || '').trim()); } catch (_) {}
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, json: parsed };
  }

  async function writeMockState(mutator) {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    mutator(s);
    fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
  }

  try {
    // 1. 启动常驻 Worker，等待心跳与 runsCompleted>=1
    let handle = startWorker('initial');
    child = handle.proc;
    const hb1 = await waitFor('initial heartbeat runsCompleted>=1', async () => {
      const hb = await readHeartbeat();
      return hb && hb.status === 'running' && Number(hb.runsCompleted) >= 1 ? hb : null;
    }, 15000);
    const freshAge = Date.now() - Number(hb1.lastRunAt);
    assert(freshAge >= 0 && freshAge < 5000, `initial lastRunAt stale: ${freshAge}ms`);
    step('worker_start_heartbeat_and_loop_proven', { heartbeat: hb1, freshAgeMs: freshAge, log: handle.outPath });

    // 2. 首次真实消费
    const t1 = await seedActivityAndOutbox('T1');
    await waitFor('T1 done', async () => (await getOutbox(t1.outboxId)).status === 'done', 15000);
    const map1 = (await pool.query(
      "SELECT * FROM public.external_record_map WHERE biz_type='activity' AND pg_table='training_activity_records' AND pg_id=$1 AND feishu_app_token='localApp' AND feishu_table_id='localTbl'",
      [t1.activityId],
    )).rows[0];
    assert(map1 && map1.sync_status === 'synced' && map1.feishu_record_id === 'local_rec_1', 'map1 not synced/local_rec_1');
    let st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert(st.records.length === 1 && st.calls.createRecord === 1, 'mock first create not exactly 1');
    const hc1 = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
    assert(hc1.status === 0 && hc1.json && hc1.json.healthy === true, `healthcheck healthy failed: ${hc1.stdout}`);
    assert(hc1.json.worker.runsCompleted >= 1 && hc1.json.checks.loopProven === true, 'healthcheck loop not proven');
    step('worker_real_consume_and_healthcheck', { outboxId: t1.outboxId, recordId: map1.feishu_record_id, healthcheck: hc1.json, log: handle.outPath });

    // 3. 同一业务对象新版本 -> 命中已有远端记录 update，不重复 create
    const t2 = await seedActivityAndOutbox('T2', 2, 'upsert');
    // 用同一 aggregate activityId 的第二版本 outbox 容易与业务表 sync_revision 冲突：
    // 直接将同一 activity 更新到 sync_revision=2 后再插入对应 outbox。
    await pool.query('UPDATE public.training_activity_records SET sync_revision=2 WHERE id=$1', [t1.activityId]);
    await pool.query('DELETE FROM public.pg_sync_outbox WHERE id=$1', [t2.outboxId]);
    await pool.query('DELETE FROM public.training_activity_records WHERE id=$1', [t2.activityId]);
    const ob2 = await pool.query(
      `INSERT INTO public.pg_sync_outbox (aggregate_type, aggregate_id, sync_revision, event_type, payload, status, attempts)
       VALUES ('activity', $1, 2, 'upsert', '{"localWorkerTest":"T2-revision"}'::jsonb, 'pending', 0) RETURNING id`,
      [t1.activityId],
    );
    const ob2Id = Number(ob2.rows[0].id);
    await waitFor('T2 revision done', async () => (await getOutbox(ob2Id)).status === 'done', 15000);
    st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert(st.records.length === 1 && st.calls.createRecord === 1, 'revision replay created duplicate remote record');
    assert(st.calls.updateRecord >= 1, 'revision replay did not update existing record');
    const map2 = (await pool.query(
      "SELECT * FROM public.external_record_map WHERE biz_type='activity' AND pg_id=$1 AND feishu_app_token='localApp' AND feishu_table_id='localTbl'",
      [t1.activityId],
    )).rows[0];
    assert(map2.feishu_record_id === 'local_rec_1' && map2.last_synced_sync_revision >= 2, 'map pointer changed or revision not updated');
    step('worker_idempotent_replay_no_duplicate_business_effect', { outboxId: ob2Id, createRecordCalls: st.calls.createRecord, updateRecordCalls: st.calls.updateRecord, recordId: map2.feishu_record_id });

    // 4. 5xx 失败 -> retry_wait attempts=1 -> 恢复后重试 done
    fs.writeFileSync(controlFile, JSON.stringify({ failNext: 1 }, null, 2));
    const t3 = await seedActivityAndOutbox('T3');
    const failed = await waitFor('T3 retry_wait', async () => {
      const row = await getOutbox(t3.outboxId);
      return row && row.status === 'retry_wait' && Number(row.attempts) >= 1 ? row : null;
    }, 15000);
    assert(String(failed.last_error || '').includes('MOCK_FEISHU_HTTP_500'), 'retry error not recorded');
    await pool.query('UPDATE public.pg_sync_outbox SET next_retry_at = now() WHERE id=$1', [t3.outboxId]);
    await waitFor('T3 done after retry', async () => (await getOutbox(t3.outboxId)).status === 'done', 15000);
    st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert(st.calls.failures >= 1 && st.records.length === 2, 'retry result mock mismatch');
    step('worker_failure_retry_recovers', { outboxId: t3.outboxId, attempts: Number(failed.attempts), failureCount: st.calls.failures, recordCount: st.records.length });

    // 5. 真实 DB 连接断开（terminate backend）后进程存活、自动重连继续消费
    const admin2 = new Client({ host: HOST, port: opts.port, user: 'postgres', database: 'postgres' });
    await admin2.connect();
    const terminated = await admin2.query(
      `SELECT count(*)::int AS n FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()) t`,
      [opts.dbName],
    );
    await admin2.end();
    await sleep(1200);
    assert(child.exitCode === null, `worker exited after DB connection termination: ${child.exitCode}`);
    const t4 = await seedActivityAndOutbox('T4');
    await waitFor('T4 done after DB disconnect recovery', async () => (await getOutbox(t4.outboxId)).status === 'done', 20000);
    assert(child.exitCode === null, 'worker exited during recovery');
    const hc2 = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
    assert(hc2.status === 0 && hc2.json && hc2.json.healthy === true, `healthcheck after reconnect failed: ${hc2.stdout}`);
    step('worker_db_disconnect_and_reconnect_recovery', { terminatedBackends: terminated.rows[0].n, outboxId: t4.outboxId, healthcheck: hc2.json, log: handle.errPath });

    // 6. 强制杀 Worker -> 健康检查识别真实故障；重启后恢复消费
    process.kill(handle.proc.pid);
    await sleep(2500);
    const hbStale = await readHeartbeat();
    const hcStale = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '1500' });
    assert(hcStale.status !== 0 && hcStale.json && hcStale.json.healthy === false, `healthcheck did not detect dead worker: ${hcStale.stdout}`);
    assert(Array.isArray(hcStale.json.reasons) && hcStale.json.reasons.length > 0, 'stale healthcheck reasons empty');
    const t5 = await seedActivityAndOutbox('T5');
    handle = startWorker('restarted');
    child = handle.proc;
    await waitFor('T5 done after worker restart', async () => (await getOutbox(t5.outboxId)).status === 'done', 20000);
    const hbNew = await waitFor('restarted heartbeat', async () => {
      const hb = await readHeartbeat();
      return hb && hb.status === 'running' && hb.workerId !== hbStale.workerId && Number(hb.runsCompleted) >= 1 ? hb : null;
    }, 15000);
    const hcAfterRestart = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000' });
    assert(hcAfterRestart.status === 0 && hcAfterRestart.json && hcAfterRestart.json.healthy === true, `healthcheck after restart failed: ${hcAfterRestart.stdout}`);
    step('worker_abnormal_exit_healthcheck_detection_and_restart_recovery', { staleHealthcheck: hcStale.json, newWorkerId: hbNew.workerId, outboxId: t5.outboxId, healthcheckAfterRestart: hcAfterRestart.json, log: handle.outPath });

    // 7. 健康检查数据库不可达真实故障识别
    const hcDbDown = runHealthcheck({ OUTBOX_HEARTBEAT_MAX_AGE_MS: '5000', DB_PORT: String(opts.port + 1000) });
    assert(hcDbDown.status !== 0 && hcDbDown.json && hcDbDown.json.healthy === false && hcDbDown.json.checks.dbReachable === false, `healthcheck did not detect DB down: ${hcDbDown.stdout}`);
    step('healthcheck_detects_database_unavailable', { healthcheck: hcDbDown.json });

    const finalState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    result.finalMockState = { records: finalState.records.length, calls: finalState.calls };
    result.finalHeartbeat = await readHeartbeat();
    result.pass = true;
  } catch (err) {
    result.error = String(err && err.stack ? err.stack : err);
    console.error(`[worker-runtime-test] FAIL ${result.error}`);
  } finally {
    if (child && child.exitCode === null) {
      try { process.kill(child.pid); } catch (_) {}
      await sleep(500);
    }
    await pool.end().catch(() => {});
    result.endedAt = new Date().toISOString();
    fs.writeFileSync(path.join(opts.outputDir, 'worker-runtime-result.json'), JSON.stringify(result, null, 2));
  }
  if (!result.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
