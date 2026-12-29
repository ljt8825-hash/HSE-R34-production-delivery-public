// Sprint-13 WP-C 并发探针：N=10 并行消费同一周期 violation_record 扫描，校验仅落 2 条生效扣分、无重复。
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

async function countActive() {
  const r = await pool.query(
    `SELECT source_id, source_detail->>'employeeId' AS emp, count(*)::int n
       FROM hse_assessment_deduction
      WHERE cycle_id=$1 AND is_deleted=FALSE GROUP BY 1,2 ORDER BY 1`, [CYCLE_ID]);
  return r.rows;
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  const N = 10;
  console.log(`== 并发 N=${N} 并行 runCycleAdapters(violation_record) ==`);
  const results = await Promise.all(
    Array.from({ length: N }, () => ruleEngine.runCycleAdapters(CYCLE_ID, { adapterKeys: ['violation_record'] }))
  );
  const summary = results.map((r, i) => ({ i, ok: r.ok, affected: r.affected, assessed: r.assessed }));
  console.log('parallel results:', JSON.stringify(summary));

  const active = await countActive();
  console.log('active deductions after parallel:', JSON.stringify(active));
  const total = active.reduce((s, x) => s + x.n, 0);
  console.log('TOTAL active rows:', total, '| expected 2 | no-duplicate:', total === 2);

  // 每个业务键是否唯一（重复 n>1 即违反唯一索引预期）
  const dup = active.filter(x => x.n > 1);
  console.log('duplicate bizkeys:', JSON.stringify(dup));
  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
