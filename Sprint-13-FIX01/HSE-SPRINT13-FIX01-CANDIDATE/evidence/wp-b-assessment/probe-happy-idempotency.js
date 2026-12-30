// FIX01 WP-B 真实隔离库探针：幂等去重 / 并发领取 / 补偿收敛 / 状态一致性。
// 仅连接 test_hse_fix01_assess（隔离 PG 127.0.0.1:55432）；禁止连 5432/生产。
// 扣分行必须由事件/引擎驱动产生；本脚本只做读取统计，不手工 INSERT 扣分。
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

const CYCLE_ID = 1;

async function activeDeductions() {
  const r = await pool.query(
    `SELECT id, target_id, source_id, source_detail->>'kind' AS kind,
            suggested_score, review_status, is_deleted
       FROM hse_assessment_deduction
      WHERE cycle_id=$1 ORDER BY id`, [CYCLE_ID]);
  return r.rows;
}

async function eventRows() {
  const r = await pool.query(
    `SELECT id, event_type, event_key, status, retry_count,
            error_message, next_retry_at, claimed_at
       FROM hse_assessment_event_log ORDER BY id`);
  return r.rows;
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  console.log('=== A) 首扫：consume VIOLATION_CREATED:2（事件驱动产生扣分） ===');
  const r1 = await eventService.consume('VIOLATION_CREATED',
    { violationId: 2, eventDate: '2026-12-30', cycleId: CYCLE_ID });
  console.log('consume#1:', JSON.stringify(r1));
  const after1 = await activeDeductions();
  console.log('active deductions after#1:', after1.length);
  console.log(JSON.stringify(after1, null, 2));

  console.log('\n=== B) 重复事件：再次 consume 同一业务键，应 duplicate-event，不重复扣分 ===');
  const r2 = await eventService.consume('VIOLATION_CREATED',
    { violationId: 2, eventDate: '2026-12-30', cycleId: CYCLE_ID });
  console.log('consume#2:', JSON.stringify(r2));
  const after2 = await activeDeductions();
  console.log('active deductions after#2:', after2.length, '| duplicate:', r2.reason === 'duplicate-event');

  console.log('\n=== C) 并发领取：4 路并行 retryPendingEvents，验证事件只被消费一次 ===');
  // 追加 fresh pending 事件键（指向不存在的违规记录，引擎扫描为 no-op，用于验证领取与不重复）
  const extras = [31, 32, 33, 34];
  for (const v of extras) {
    await pool.query(
      `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, related_cycle_id, retry_count)
       VALUES ('VIOLATION_CREATED', $1, $2, 'pending', $3, 0)
       ON CONFLICT (event_type, event_key) DO NOTHING`,
      [`VIOLATION_CREATED:${v}`, { violationId: v, eventDate: '2026-12-30' }, CYCLE_ID]);
  }
  const parallel = await Promise.all(
    Array.from({ length: 4 }, () => eventService.retryPendingEvents({ limit: 100, maxRetries: 5 }))
  );
  const totalReplayed = parallel.reduce((s, x) => s + x.replayed, 0);
  const totalFailures = parallel.reduce((s, x) => s + x.failures, 0);
  console.log('parallel replay results:', JSON.stringify(parallel.map(p => ({ replayed: p.replayed, failures: p.failures }))));
  console.log('total replayed:', totalReplayed, 'total failures:', totalFailures);

  console.log('\n=== D) 事件日志回读 ===');
  const evs = await eventRows();
  console.log(JSON.stringify(evs, null, 2));

  const afterComp = await activeDeductions();
  console.log('active deductions after compensation:', afterComp.length);

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e); process.exit(1); });
