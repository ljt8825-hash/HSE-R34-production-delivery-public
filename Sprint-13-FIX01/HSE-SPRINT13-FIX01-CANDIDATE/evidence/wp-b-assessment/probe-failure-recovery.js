// FIX01 WP-B 真实隔离库探针：失败回写 SQL 合法性 / failed 持久化 / stale processing 收敛 / 未来退避不被领取。
// 仅连接 test_hse_fix01_assess（隔离 PG 127.0.0.1:55432）。
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix01_assess';
process.env.DB_DATABASE = 'test_hse_fix01_assess';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
process.env.NODE_ENV = 'development';

const path = require('path');
const SERVER = 'F:/hse-sprint13-fix01/worktrees/wp-b-assessment/server';
const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;
const eventService = require(path.join(SERVER, 'services/assessmentEventService'));

async function show(label) {
  const r = await pool.query(
    `SELECT id, event_key, status, retry_count, error_message,
            next_retry_at, claimed_at FROM hse_assessment_event_log
      WHERE event_key LIKE $1 ORDER BY id`, [label + '%']);
  console.log(`\n[${label}]`);
  console.log(JSON.stringify(r.rows, null, 2));
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  // 1) 复刻旧失败回写表达式（bound 参数为文本 "INTERVAL '60 seconds'"），验证在真实 PG 报算子错误
  console.log('=== 1) 旧表达式：NOW() + ($4 || INTERVAL ...)，期望报错 ===');
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, retry_count)
     VALUES ('VIOLATION_CREATED', 'OLD-EXPR', $1, 'pending', 0)
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 901 }]);
  let oldErr = null;
  try {
    await pool.query(
      `UPDATE hse_assessment_event_log
          SET status='failed', next_retry_at=NOW() + ($1 || INTERVAL '1 minute')
        WHERE event_key='OLD-EXPR'`,
      [`INTERVAL '60 seconds'`]);
  } catch (e) {
    oldErr = e.message;
    console.log('旧表达式报错（复现基线缺陷）:', e.code, '|', e.message);
  }
  if (!oldErr) throw new Error('基线旧表达式应当报错，未复现');

  // 2) 新固定表达式：make_interval(secs => $n)，验证 next_retry_at 正确落库
  console.log('\n=== 2) 新表达式：make_interval(secs => $n)，期望成功并落退避时间 ===');
  await pool.query(
    `UPDATE hse_assessment_event_log
        SET status='failed', error_message=$1, retry_count=$2, last_retry_at=NOW(),
            next_retry_at=NOW() + make_interval(secs => $3)
      WHERE event_key='OLD-EXPR'`,
    ['adapter boom (fixed SQL)', 1, 60]);
  await show('OLD-EXPR');

  // 3) failed 且 next_retry_at 已过期 → 补偿领取可收敛为 applied（fresh no-op 事件）
  console.log('\n=== 3) 过期 failed 事件被补偿重放收敛 ===');
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, retry_count, next_retry_at)
     VALUES ('VIOLATION_CREATED', 'FAIL-RECOVER', $1, 'failed', 1, NOW() - INTERVAL '1 minute')
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 902 }]);
  const comp = await eventService.retryPendingEvents({ maxRetries: 5 });
  console.log('retryPendingEvents:', JSON.stringify(comp));
  await show('FAIL-RECOVER');

  // 4) failed 但 next_retry_at 在未来 → 不被领取
  console.log('\n=== 4) 未来退避窗口内的 failed 事件不被领取 ===');
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, retry_count, next_retry_at)
     VALUES ('VIOLATION_CREATED', 'FAIL-FUTURE', $1, 'failed', 1, NOW() + INTERVAL '30 minutes')
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 903 }]);
  const comp2 = await eventService.retryPendingEvents({ maxRetries: 5 });
  console.log('retryPendingEvents:', JSON.stringify(comp2));
  await show('FAIL-FUTURE');

  // 5) stale processing 残留：claimed_at 很早 → 被重新领取收敛
  console.log('\n=== 5) processing 残留（claimed_at 过期）被重新领取 ===');
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, retry_count, claimed_at)
     VALUES ('VIOLATION_CREATED', 'PROC-STALE', $1, 'processing', 0, NOW() - INTERVAL '1 hour')
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 904 }]);
  const comp3 = await eventService.retryPendingEvents({ maxRetries: 5, processingStaleMs: 5 * 60 * 1000 });
  console.log('retryPendingEvents:', JSON.stringify(comp3));
  await show('PROC-STALE');

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e); process.exit(1); });
