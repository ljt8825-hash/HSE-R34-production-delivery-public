// Sprint-13 WP-C 类别上限钳制探针：cap=1 下连续两条 pending 违规，第二条应被钳为 0（capped-out）。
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
const ruleEngine = require(path.join(server, 'services/ruleEngine/engine'));

const CYCLE_ID = 1;

async function readback(label) {
  const r = await pool.query(
    `SELECT id, source_id, source_detail->>'employeeId' AS emp, suggested_score,
            source_detail->>'cappedScore' AS capped, source_detail->>'cappedOut' AS capped_out,
            review_status, is_deleted
       FROM hse_assessment_deduction ORDER BY id`);
  console.log(`\n[${label}] rows=${r.rows.length}\n` + JSON.stringify(r.rows, null, 2));
  return r.rows;
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  // 下调 manager 套上限到 1
  await pool.query(`UPDATE hse_assessment_category_limit SET max_deduct=1 WHERE category='三违管理' AND target_role='manager'`);

  // 追加两条新违规（emp3）
  for (const code of ['V7', 'V8']) {
    await pool.query(
      `INSERT INTO violation_records
         (violation_type, violation_level, description, violation_date, violator_name, violator_id,
          check_source, violation_behavior, status, need_rectification, is_deleted, created_at, updated_at)
       SELECT '三违','一般', $1, DATE '2026-12-29', e.name, e.id,
              'company','未按规定穿戴劳保用品','待处理','是', FALSE, NOW(), NOW()
       FROM employee e WHERE e.employee_code='SP13-E001'`, [code]);
  }

  await ruleEngine.runCycleAdapters(CYCLE_ID, { adapterKeys: ['violation_record'] });
  const rows = await readback('after-cap-1');

  const active = rows.filter(x => !x.is_deleted);
  const pending = active.filter(x => x.review_status === 'pending');
  console.log('\nactive pending:', pending.length);
  const capped = pending.filter(x => Number(x.suggested_score) <= 0 || x.capped_out === 'true');
  console.log('capped-out rows:', JSON.stringify(capped));
  console.log('clamp-verified (at least one capped-out):', capped.length >= 1);

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
