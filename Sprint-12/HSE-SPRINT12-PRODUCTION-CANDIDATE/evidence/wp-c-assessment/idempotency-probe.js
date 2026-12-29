// Sprint-12 WP-C 幂等探针：直接消费 assessmentEventService.consume（不经过 HTTP），
// 验证同一 VIOLATION_CREATED 事件重复触发被事件日志唯一键去重，且不产生第二条扣分。
// 仅连接本机隔离库 test_hse_sprint12_assess。
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55432';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_sprint12_assess';
process.env.DB_DATABASE = 'test_hse_sprint12_assess';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
process.env.NODE_ENV = 'development';

const path = require('path');
const server = 'F:/hse-sprint12/worktrees/wp-c-assessment/server';
const { pool } = require(path.join(server, 'config/db'));
const svc = require(path.join(server, 'services/assessmentEventService'));

async function countDeductions() {
  const r = await pool.query(
    `SELECT source_id, count(*)::int AS n FROM hse_assessment_deduction
      WHERE is_deleted = FALSE GROUP BY source_id ORDER BY source_id`
  );
  return r.rows;
}

async function main() {
  const before = await countDeductions();
  console.log('BEFORE deductions by source_id:', JSON.stringify(before));

  // 第一次：重复触发已处理过的 violationId=2（应被唯一键去重）
  const c1 = await svc.consume('VIOLATION_CREATED', { violationId: 2, eventDate: '2026-12-29' });
  console.log('CONSUME #1 (repeat violation 2):', JSON.stringify(c1));

  // 第二次：再触发一次（应仍为 duplicate-event）
  const c2 = await svc.consume('VIOLATION_CREATED', { violationId: 2, eventDate: '2026-12-29' });
  console.log('CONSUME #2 (repeat violation 2):', JSON.stringify(c2));

  const after = await countDeductions();
  console.log('AFTER deductions by source_id:', JSON.stringify(after));

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
