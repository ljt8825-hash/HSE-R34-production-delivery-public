// FIX01 WP-B 真实隔离探针：DB 断连 fail-closed 行为（指向不可用端口，不连 5432/生产）。
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55999'; // 不可用端口，模拟隔离库短暂断连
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

async function main() {
  let connErr = null;
  try { await db.testConnection(); } catch (e) { connErr = e.message; }
  console.log('initial connect error (expected):', connErr);

  // consume：登记阶段 DB 不可用 → fail-closed 抛错，不得静默放行形成半套扣分
  let consumeErr = null;
  try {
    await eventService.consume('VIOLATION_CREATED', { violationId: 999, eventDate: '2026-12-30' });
  } catch (e) {
    consumeErr = { code: e.code, message: e.message };
  }
  console.log('consume fail-closed:', JSON.stringify(consumeErr));
  if (!consumeErr) throw new Error('DB 断连时 consume 应当 fail-closed 抛错');

  // retryPendingEvents：DB 不可用应当抛错，不返回静默空结果
  let retryErr = null;
  try {
    await eventService.retryPendingEvents({ maxRetries: 5 });
  } catch (e) {
    retryErr = { code: e.code, message: e.message };
  }
  console.log('retryPendingEvents fail-closed:', JSON.stringify(retryErr));
  if (!retryErr) throw new Error('DB 断连时补偿入口应当抛错');

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e); process.exit(1); });
