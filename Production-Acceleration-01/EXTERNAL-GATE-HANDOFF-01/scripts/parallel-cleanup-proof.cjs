'use strict';
/**
 * HANDOFF-01 并行清理隔离证明（仅本机隔离合成库 test_bif_02_browser_e2e）。
 * 写入一组“其他运行”的哨兵行（用户/隐患/审计/登录尝试），随后并发启动两轮 API E2E；
 * 两轮各自生成唯一 RUN_ID/运行专属账号，完成后断言：
 *  1) 两轮 E2E 均 PASS；
 *  2) 两轮自身数据全部清理为 0；
 *  3) 哨兵行（非本轮数据）全部原样保留，未被跨运行清理；
 * 最后由本脚本按精确主键/用户名清理哨兵测试夹具并确认移除。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SERVER_DIR = 'F:/hse-production-acceleration-01/worktrees/external-gate-handoff-01/server';
const { Client } = require(path.join(SERVER_DIR, 'node_modules', 'pg'));
const LOG_DIR = 'F:/hse-production-acceleration-01/deliveries/external-gate-handoff-01/logs';
const DB = { host: '127.0.0.1', port: 55437, database: 'test_bif_02_browser_e2e', user: 'postgres' };
const JEST_BIN = path.join(SERVER_DIR, 'node_modules', 'jest', 'bin', 'jest.js');
const DB_ENV = {
  ...process.env,
  NODE_ENV: 'test',
  DB_HOST: String(DB.host),
  DB_PORT: String(DB.port),
  DB_NAME: DB.database,
  DB_USER: DB.user,
  ALLOW_INTEGRATION_TESTS: 'true',
};
const STAMP = `${Date.now().toString(36)}-${process.pid.toString(36)}`;
const SENTINEL = {
  username: `qa_admin_FOREIGN_SENTINEL_${STAMP}`,
  clientRequestId: `BIF02-FOREIGN-SENTINEL-${STAMP}`,
  description: `SENTINEL-FOREIGN-BIF02-PARALLEL-${STAMP}`,
};

function runChild(label) {
  const logPath = path.join(LOG_DIR, `api-e2e-parallel-${label}.log`);
  const out = fs.openSync(logPath, 'w');
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [JEST_BIN, '--config', 'jest.integration.config.js', '__tests__/e2e/hazardBusinessLoop.e2e.test.js', '--runInBand', '--ci'],
      { cwd: SERVER_DIR, env: DB_ENV, stdio: ['ignore', out, out] },
    );
    child.on('close', (code, signal) => {
      fs.closeSync(out);
      resolve({ label, code, signal, logPath });
    });
    child.on('error', (err) => {
      fs.closeSync(out);
      resolve({ label, code: -1, signal: null, logPath, error: String(err) });
    });
  });
}

(async () => {
  const pg = new Client(DB);
  await pg.connect();
  let sentinelUser;
  let sentinelHazard;
  let sentinelAuditId;
  let sentinelLoginId;
  try {
    const dbName = (await pg.query('SELECT current_database() AS db')).rows[0].db;
    if (dbName !== DB.database) throw new Error(`unexpected database ${dbName}`);

    // Seed foreign-run sentinel fixture (all synthetic, exact labels).
    sentinelUser = (await pg.query(
      "INSERT INTO public.users (username, password_hash, role) VALUES ($1, 'sentinel-not-a-login-hash', 'admin') RETURNING id",
      [SENTINEL.username],
    )).rows[0].id;
    sentinelHazard = (await pg.query(
      'INSERT INTO public.hazards (description, client_request_id) VALUES ($1, $2) RETURNING id',
      [SENTINEL.description, SENTINEL.clientRequestId],
    )).rows[0].id;
    sentinelAuditId = (await pg.query(
      "INSERT INTO public.sys_operation_log (username, action, module, description) VALUES ($1, 'login', 'auth', $2) RETURNING id",
      [SENTINEL.username, `SENTINEL AUDIT ${STAMP}`],
    )).rows[0].id;
    sentinelLoginId = (await pg.query(
      "INSERT INTO public.login_attempts (username, ip_address, success) VALUES ($1, '127.0.0.1', true) RETURNING id",
      [SENTINEL.username],
    )).rows[0].id;

    const [a, b] = await Promise.all([runChild('A'), runChild('B')]);

    const sentinelAfter = {
      users: Number((await pg.query('SELECT count(*)::int AS c FROM public.users WHERE id = $1 AND username = $2', [sentinelUser, SENTINEL.username])).rows[0].c),
      hazards: Number((await pg.query('SELECT count(*)::int AS c FROM public.hazards WHERE id = $1 AND client_request_id = $2', [sentinelHazard, SENTINEL.clientRequestId])).rows[0].c),
      sys_operation_log: Number((await pg.query('SELECT count(*)::int AS c FROM public.sys_operation_log WHERE id = $1 AND username = $2', [sentinelAuditId, SENTINEL.username])).rows[0].c),
      login_attempts: Number((await pg.query('SELECT count(*)::int AS c FROM public.login_attempts WHERE id = $1 AND username = $2', [sentinelLoginId, SENTINEL.username])).rows[0].c),
    };
    const ownLeftovers = {
      runUsers: Number((await pg.query("SELECT count(*)::int AS c FROM public.users WHERE username ~ '^qa_(admin|hse|viewer)_BIF02E2E-'")).rows[0].c),
      runHazards: Number((await pg.query("SELECT count(*)::int AS c FROM public.hazards WHERE description LIKE 'BIF-E2E-BIF02E2E-%' OR client_request_id LIKE 'BIF02E2E-%'")).rows[0].c),
      runAudits: Number((await pg.query("SELECT count(*)::int AS c FROM public.sys_operation_log WHERE username ~ '^qa_(admin|hse|viewer)_BIF02E2E-'")).rows[0].c),
      runLoginAttempts: Number((await pg.query("SELECT count(*)::int AS c FROM public.login_attempts WHERE username ~ '^qa_(admin|hse|viewer)_BIF02E2E-'")).rows[0].c),
    };

    // Clean only the sentinel fixture created by this proof script (exact ids/username).
    await pg.query('BEGIN');
    await pg.query('DELETE FROM public.login_attempts WHERE id = $1 AND username = $2', [sentinelLoginId, SENTINEL.username]);
    await pg.query('DELETE FROM public.sys_operation_log WHERE id = $1 AND username = $2', [sentinelAuditId, SENTINEL.username]);
    await pg.query('DELETE FROM public.hazards WHERE id = $1 AND client_request_id = $2', [sentinelHazard, SENTINEL.clientRequestId]);
    await pg.query('DELETE FROM public.users WHERE id = $1 AND username = $2', [sentinelUser, SENTINEL.username]);
    await pg.query('COMMIT');

    const sentinelRemoved = {
      users: Number((await pg.query('SELECT count(*)::int AS c FROM public.users WHERE username = $1', [SENTINEL.username])).rows[0].c),
      hazards: Number((await pg.query('SELECT count(*)::int AS c FROM public.hazards WHERE client_request_id = $1', [SENTINEL.clientRequestId])).rows[0].c),
      sys_operation_log: Number((await pg.query('SELECT count(*)::int AS c FROM public.sys_operation_log WHERE id = $1', [sentinelAuditId])).rows[0].c),
      login_attempts: Number((await pg.query('SELECT count(*)::int AS c FROM public.login_attempts WHERE id = $1', [sentinelLoginId])).rows[0].c),
    };

    const childrenPass = a.code === 0 && b.code === 0;
    const sentinelIntact = Object.values(sentinelAfter).every((v) => v === 1);
    const noOwnLeftovers = Object.values(ownLeftovers).every((v) => v === 0);
    const sentinelClean = Object.values(sentinelRemoved).every((v) => v === 0);
    const result = {
      marker: 'BIF-02-PARALLEL-CLEANUP-PROOF',
      testedAt: new Date().toISOString(),
      mode: 'two concurrent full API E2E child processes against same isolated DB',
      database: DB.database,
      sentinel: { ...SENTINEL, userId: sentinelUser, hazardId: sentinelHazard, auditId: sentinelAuditId, loginAttemptId: sentinelLoginId },
      children: { A: a, B: b },
      checks: {
        childrenPass,
        sentinelIntactAfterParallelCleanup: sentinelIntact,
        ownRunLeftovers: ownLeftovers,
        noOwnLeftovers,
        sentinelFixtureRemoved: sentinelClean,
      },
      sentinelAfter,
      sentinelRemoved,
      result: childrenPass && sentinelIntact && noOwnLeftovers && sentinelClean ? 'PASS' : 'FAIL',
    };
    fs.writeFileSync(path.join(LOG_DIR, 'parallel-cleanup-proof.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ result: result.result, childrenPass, sentinelIntact, noOwnLeftovers, sentinelClean, sentinelAfter, ownLeftovers, sentinelRemoved }));
    process.exitCode = result.result === 'PASS' ? 0 : 2;
  } finally {
    await pg.end().catch(() => {});
  }
})().catch((err) => { console.error('PARALLEL PROOF FAILED', err); process.exit(1); });
