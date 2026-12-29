// Sprint-13 WP-C 补偿/幂等探针：重复事件去重、pending 残留补偿重放、failed 重试收敛、补偿入口可观测回读。
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_sprint13_assess';
process.env.DB_DATABASE = 'test_hse_sprint13_assess';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
process.env.NODE_ENV = 'development';

const path = require('path');
const server = 'F:/hse-sprint13/worktrees/wp-c-assessment/server';
const db = require(path.join(server, 'config/db'));
const { pool } = db;
const eventService = require(path.join(server, 'services/assessmentEventService'));

const CYCLE_ID = 1;

async function activeDeductions() {
  const r = await pool.query(
    `SELECT source_id, source_detail->>'employeeId' AS emp, review_status, is_deleted
       FROM hse_assessment_deduction WHERE cycle_id=$1 AND is_deleted=FALSE ORDER BY id`, [CYCLE_ID]);
  return r.rows;
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  console.log('== 1) 重复事件幂等：同一 VIOLATION_CREATED:2 连投两次 ==');
  const r1 = await eventService.consume('VIOLATION_CREATED', { violationId: 2, eventDate: '2026-12-29', cycleId: CYCLE_ID });
  console.log('first consume:', JSON.stringify(r1));
  const r2 = await eventService.consume('VIOLATION_CREATED', { violationId: 2, eventDate: '2026-12-29', cycleId: CYCLE_ID });
  console.log('second consume:', JSON.stringify(r2));
  console.log('second is duplicate-event:', r2.reason === 'duplicate-event');
  const afterDup = await activeDeductions();
  console.log('active deductions after duplicate:', afterDup.length);

  console.log('\n== 2) 残留 pending 事件补偿重放（模拟进程中断卡在处理中）==');
  // 直接插入一条 pending 残留行（同一已处理业务键不应重复扣分；不同键 999999 无记录也不应造分）
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, related_cycle_id, retry_count)
     VALUES ('VIOLATION_CREATED', 'VIOLATION_CREATED:2', $1, 'pending', $2, 0)
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 2, eventDate: '2026-12-29' }, CYCLE_ID]);
  await pool.query(
    `INSERT INTO hse_assessment_event_log (event_type, event_key, payload, status, related_cycle_id, retry_count)
     VALUES ('VIOLATION_CREATED', 'VIOLATION_CREATED:999999', $1, 'pending', $2, 0)
     ON CONFLICT (event_type, event_key) DO NOTHING`,
    [{ violationId: 999999, eventDate: '2026-12-29' }, CYCLE_ID]);

  const before = await activeDeductions();
  const comp = await eventService.retryPendingEvents({ maxRetries: 5 });
  console.log('retryPendingEvents:', JSON.stringify(comp));
  const after = await activeDeductions();
  console.log('active deductions before/after compensation:', before.length, '/', after.length);

  const ev = await pool.query(`SELECT id, event_type, event_key, status, retry_count, error_message FROM hse_assessment_event_log ORDER BY id`);
  console.log('\nevent_log after compensation:');
  console.log(JSON.stringify(ev.rows, null, 2));

  const applied = await eventService.listEvents({ status: 'applied' });
  console.log('listEvents(applied) count:', applied.length);

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
