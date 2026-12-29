// Sprint-13 WP-C 恢复探针：首次落库 / 关闭-恢复 / 撤销 / 复核拒绝 / 类别上限钳制 / 经理本人路径阻断。
// 扣分一律由规则引擎适配器重扫产生；探针只改违规记录状态/复核状态/上限夹具，不手工 INSERT 扣分。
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
const eventService = require(path.join(server, 'services/assessmentEventService'));

const CYCLE_ID = 1;

async function readback(label) {
  const d = await pool.query(
    `SELECT id, target_id, source_id, source_detail->>'employeeId' AS emp,
            suggested_score, source_detail->>'cappedScore' AS capped,
            review_status, is_deleted, is_transmission
       FROM hse_assessment_deduction ORDER BY id`);
  const t = await pool.query(
    `SELECT id, employee_id, employee_name, position, score_auto, score_total, grade, status
       FROM hse_assessment_target ORDER BY id`);
  console.log(`\n[${label}] deductions=${d.rows.length}`);
  console.log(JSON.stringify(d.rows, null, 2));
  console.log('targets:', JSON.stringify(t.rows, null, 2));
  return { deductions: d.rows, targets: t.rows };
}

async function rescan() {
  const r = await ruleEngine.runCycleAdapters(CYCLE_ID, { adapterKeys: ['violation_record'] });
  console.log('rescan:', JSON.stringify({ ok: r.ok, scanned: r.scanned, assessed: r.assessed, affected: r.affected }));
  return r;
}

async function addViolation(code, empCode) {
  await pool.query(
    `INSERT INTO violation_records
       (violation_type, violation_level, description, violation_date, violator_name, violator_id,
        check_source, violation_behavior, status, need_rectification, is_deleted, created_at, updated_at)
     SELECT '三违','一般', $1, DATE '2026-12-29', e.name, e.id,
            'company','未按规定穿戴劳保用品','待处理','是', FALSE, NOW(), NOW()
     FROM employee e WHERE e.employee_code=$2`, [code, empCode]);
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');

  console.log('== A 首次扫描 ==');
  await rescan();
  const a = await readback('A-after-first-scan');
  console.log('active after first scan:', a.deductions.filter(x => !x.is_deleted).length);

  console.log('\n== B 关闭/恢复：id=3 关闭 -> 重开 ==');
  await pool.query(`UPDATE violation_records SET status='已关闭', review_result='合格', review_time=NOW(), updated_at=NOW() WHERE id=3`);
  const closed = await eventService.consume('VIOLATION_CLOSED', { violationId: 3, eventDate: '2026-12-29' });
  console.log('consume CLOSED:', JSON.stringify(closed));
  await pool.query(`UPDATE violation_records SET status='待处理', review_result=NULL, review_time=NULL, updated_at=NOW() WHERE id=3`);
  const reopened = await eventService.consume('VIOLATION_CREATED', { violationId: 3, eventDate: '2026-12-29' });
  console.log('consume CREATED(reopen):', JSON.stringify(reopened));
  await rescan();
  const b = await readback('B-after-reopen');
  const b3 = b.deductions.find(x => String(x.source_id) === '3');
  console.log('source3 still active after reopen:', !!b3 && !b3.is_deleted);

  console.log('\n== C 撤销：软删 violation id=2 ==');
  await pool.query(`UPDATE violation_records SET is_deleted=TRUE, updated_at=NOW() WHERE id=2`);
  await rescan();
  const c = await readback('C-after-revoke');
  const revoked2 = c.deductions.find(x => String(x.source_id) === '2' && x.is_deleted === true);
  console.log('revoked source2:', !!revoked2, '| active:', c.deductions.filter(x => !x.is_deleted).length);

  console.log('\n== D 复核拒绝：source=3 -> rejected ==');
  await pool.query(`UPDATE hse_assessment_deduction SET review_status='rejected', updated_at=NOW() WHERE source_id='3' AND cycle_id=$1`, [CYCLE_ID]);
  await engine.recalculateTarget(CYCLE_ID, 1);
  const d = await readback('D-after-rejected');
  const t1 = d.targets.find(x => String(x.id) === '1');
  console.log('target1 score_auto after rejected:', t1 && t1.score_auto, '(rejected 不计入有效分)');

  console.log('\n== E 类别上限钳制：cap=1，新增 V4 第二条应被钳为 0（不落生效行）==');
  await pool.query(`UPDATE hse_assessment_category_limit SET max_deduct=1 WHERE category='三违管理' AND target_role='manager'`);
  // 解除 source3 的 rejected，使其作为占用上限的既有生效行
  await pool.query(`UPDATE hse_assessment_deduction SET review_status='pending', updated_at=NOW() WHERE source_id='3' AND cycle_id=$1`, [CYCLE_ID]);
  await addViolation('V4-cap', 'SP13-E001');
  await rescan();
  const e = await readback('E-after-cap');
  const activeE = e.deductions.filter(x => !x.is_deleted);
  const v4 = e.deductions.find(x => String(x.source_id) === '5');
  console.log('active pending after cap:', activeE.filter(x => x.review_status === 'pending').length);
  console.log('V4(source5) capped-out / no active row:', !v4 || v4.is_deleted === true);

  console.log('\n== F 经理本人路径：违规挂 E003(emp5) ==');
  await addViolation('V6-manager', 'SP13-E003');
  let fErr = null;
  try { await rescan(); } catch (e) { fErr = e.message; }
  const f = await readback('F-manager');
  const mgr = f.targets.find(x => String(x.employee_id) === '5');
  console.log('manager target score:', JSON.stringify(mgr));
  console.log('manager recalc error:', fErr);

  const ev = await pool.query(`SELECT id, event_type, event_key, status, retry_count, error_message FROM hse_assessment_event_log ORDER BY id`);
  console.log('\nevent_log:', JSON.stringify(ev.rows, null, 2));

  await pool.end();
}

main().catch((e) => { console.error('PROBE_ERR', e.message); process.exit(1); });
