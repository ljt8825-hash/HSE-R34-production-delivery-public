// Sprint-13 WP-C 一致性/并发/恢复探针（直接调规则引擎 + 事件服务，隔离库 test_hse_sprint13_assess）
// 不经过 HTTP；扣分行必须由规则引擎产生，探针不手工 INSERT 扣分。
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
const engine = require(path.join(server, 'services/assessmentScoringEngine'));

const CYCLE_ID = 1;

async function initDb() { await db.testConnection(); if (!db.isConnected()) throw new Error('DB not connected'); }

function dumpDeductions(label) {
  return pool.query(
    `SELECT id, target_id, violator_id, metric_code, source_table, source_id,
            source_detail->>'kind' AS kind, source_detail->>'deductKey' AS deduct_key,
            source_detail->>'employeeId' AS employee_id,
            suggested_score, review_status, is_deleted, is_transmission
       FROM hse_assessment_deduction ORDER BY id`
  ).then(r => { console.log(`\n[${label}] deductions=${r.rows.length}\n` + JSON.stringify(r.rows, null, 2)); return r.rows; });
}

async function main() {
  await initDb();
  console.log('== Stage 0 baseline ==');
  await dumpDeductions('baseline');

  console.log('\n== Stage A 首次扫描 violation_record 适配器 ==');
  const a = await ruleEngine.runCycleAdapters(CYCLE_ID, { adapterKeys: ['violation_record'] });
  console.log('runCycleAdapters A:', JSON.stringify({ ok: a.ok, scanned: a.scanned, assessed: a.assessed, affected: a.affected, adapters: a.adapters }));
  const afterA = await dumpDeductions('after-first-scan');

  console.log('\n== Stage B 幂等：再跑一次 ==');
  const b = await ruleEngine.runCycleAdapters(CYCLE_ID, { adapterKeys: ['violation_record'] });
  console.log('runCycleAdapters B:', JSON.stringify({ ok: b.ok, scanned: b.scanned, assessed: b.assessed, affected: b.affected }));
  const afterB = await dumpDeductions('after-second-scan');
  console.log('idempotent-no-new-row:', afterB.length === afterA.length);

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
