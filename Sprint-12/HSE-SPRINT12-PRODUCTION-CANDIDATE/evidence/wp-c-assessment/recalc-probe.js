// Sprint-12 WP-C 重算探针：直接触发规则引擎周期重扫 + 逐目标重算，
// 校验考核快照扣分合计是否由 hse_assessment_deduction 刷新。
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
const ruleEngine = require(path.join(server, 'services/ruleEngine/engine'));
const engine = require(path.join(server, 'services/assessmentScoringEngine'));

async function main() {
  const res = await ruleEngine.runCycleAdapters(1, { adapterKeys: ['violation_record'] });
  console.log('runCycleAdapters:', JSON.stringify(res));

  const tg = await pool.query('SELECT id, employee_id, employee_name, position FROM hse_assessment_target WHERE cycle_id=1 AND is_deleted=FALSE ORDER BY id');
  for (const t of tg.rows) {
    try {
      await engine.recalculateTarget(1, t.id);
      console.log(`recalc target ${t.id} (emp ${t.employee_id} ${t.employee_name} ${t.position}) OK`);
    } catch (e) {
      console.log(`recalc target ${t.id} FAILED: ${e.message}`);
    }
  }

  const snap = await pool.query('SELECT id, target_id, metric_code, deduction_total, original_score, final_score FROM hse_assessment_score ORDER BY id');
  console.log('snapshot:', JSON.stringify(snap.rows));
  const tgt = await pool.query('SELECT id, employee_id, employee_name, score_auto, score_manual, score_total, grade FROM hse_assessment_target ORDER BY id');
  console.log('target:', JSON.stringify(tgt.rows));
  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
