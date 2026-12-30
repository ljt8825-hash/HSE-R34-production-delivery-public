// FIX02 WP-A · 自动考核隔离 fail-closed 真实隔离库探针
// 仅连接隔离 PG 127.0.0.1:55434 / test_hse_fix02_wpa；禁止连 5432/55432/55433/腾讯云/生产。
// 验证口径：
//   场景 A 默认（env 未配置）/ 场景 B 配置缺失（空串）/ 场景 C 配置异常（'yes'）：
//     自动通路（事件发布/消费/补偿重放、规则引擎 LIVE 适配、网格缺巡同步、责任传导、
//     调度器每日校验/网格校验/超期扫描）全部 fail-closed 早退；
//     不产生任何自动扣分/自动撤销/自动传导/自动快照更新；
//     事件日志 0 行；考核对象快照（score_auto/score_total/score_version）不变。
//   人工业务：人工登记扣分（source=manual）正常落库；人工重算快照正常；不产生 auto/传导行。
// 本脚本不手工 INSERT 任何 auto/传导扣分行；人工 MANUAL 行由 deductionService.createDeduction 产生。
'use strict';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55434';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix02_wpa';
process.env.DB_DATABASE = 'test_hse_fix02_wpa';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
process.env.NODE_ENV = 'development';

const path = require('path');
const SERVER = 'F:/hse-sprint13-fix02-gate/worktrees/wp-a/server';
const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;
const gate = require(path.join(SERVER, 'config/autoAssessmentGate'));
const eventService = require(path.join(SERVER, 'services/assessmentEventService'));
const engine = require(path.join(SERVER, 'services/ruleEngine/engine'));
const gridUnchecked = require(path.join(SERVER, 'services/gridUncheckedDeductionService'));
const chainService = require(path.join(SERVER, 'services/assessmentMonthlyChainService'));
const scheduler = require(path.join(SERVER, 'services/assessmentScheduler'));
const deductionService = require(path.join(SERVER, 'services/assessmentMonthlyDeductionService'));
const scoringEngine = require(path.join(SERVER, 'services/assessmentScoringEngine'));

const ENV_KEY = gate.ENV_KEY;
const CYCLE_CODE = 'FIX02-WPA-2026-12';
const EMP_ID = 2; // Sprint10 Manager（夹具考核对象）

const results = { scenarios: [], manual: {}, assertions: [] };
function assert(cond, label) {
  results.assertions.push({ label, pass: !!cond });
  if (!cond) throw new Error(`ASSERT FAIL: ${label}`);
}

async function seed() {
  // 周期（2026-12，窗口含今天 2026-12-30）
  await pool.query(
    `INSERT INTO hse_assessment_cycle
       (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
        start_time, end_time, status, created_by, created_by_name)
     VALUES ($1, 'Fix02 WP-A 2026年12月考核周期', 'monthly', 2026, 12,
        '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress', $2, 'fix02-wp-a')
     ON CONFLICT (cycle_code) DO NOTHING`,
    [CYCLE_CODE, EMP_ID]
  );
  const cyc = (await pool.query(`SELECT id FROM hse_assessment_cycle WHERE cycle_code=$1`, [CYCLE_CODE])).rows[0];

  await pool.query(
    `INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
     SELECT $1, e.id, e.employee_code, e.name, '保洁员', 'pending'
       FROM employee e WHERE e.id=$2
     ON CONFLICT DO NOTHING`,
    [cyc.id, EMP_ID]
  );
  const tgt = (await pool.query(`SELECT * FROM hse_assessment_target WHERE cycle_id=$1 AND employee_id=$2`, [cyc.id, EMP_ID])).rows[0];

  // 三违夹具（violator 命中考核对象；适配器仅在 LIVE 自动通路被调用，本探针下被开关隔离）
  const vr = await pool.query(
    `INSERT INTO violation_records
       (violation_type, violation_level, description, location, violation_date,
        violator_name, violator_id, check_source, violation_behavior, status,
        need_rectification, is_deleted, created_at, updated_at)
     SELECT '三违', '一般', 'Fix02 WP-A 夹具三违记录', '城区道路', DATE '2026-12-30',
            e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
       FROM employee e WHERE e.id=$1
     ON CONFLICT DO NOTHING RETURNING id`,
    [EMP_ID]
  );
  const violationId = vr.rows.length ? vr.rows[0].id : null;
  return { cycleId: cyc.id, targetId: tgt.id, violationId };
}

async function snapshot() {
  const d = await pool.query(
    `SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE deduction_source='auto')::int AS auto_rows,
        count(*) FILTER (WHERE deduction_source='chain_transmission')::int AS transmission_rows,
        count(*) FILTER (WHERE is_transmission=TRUE)::int AS transmission_flagged
       FROM hse_assessment_deduction WHERE cycle_id=$1`,
    [FIXTURE.cycleId]
  );
  const ev = await pool.query(`SELECT count(*)::int AS n FROM hse_assessment_event_log`);
  const t = await pool.query(`SELECT score_auto, score_total, score_version, score_manual FROM hse_assessment_target WHERE id=$1`, [FIXTURE.targetId]);
  return {
    deductions: d.rows[0],
    events: ev.rows[0].n,
    target: t.rows[0],
  };
}

let FIXTURE;

async function runAutoProducers() {
  const out = {};
  // 1) 事件发布（入队被隔离）
  out.publish = eventService.publish('VIOLATION_CREATED', { violationId: FIXTURE.violationId });
  // 2) 事件直接消费（登记+分发被隔离）
  out.consume = await eventService.consume('VIOLATION_CREATED', { violationId: FIXTURE.violationId, eventDate: '2026-12-30', cycleId: FIXTURE.cycleId });
  // 3) 补偿重放（领取被隔离）
  out.retry = await eventService.retryPendingEvents({ limit: 100, maxRetries: 5 });
  // 4) 规则引擎 LIVE 自动适配
  out.engineLive = await engine.runCycleAdapters(FIXTURE.cycleId, { executionMode: 'live' });
  // 5) 网格缺巡同步
  out.grid = await gridUnchecked.syncGridUncheckedDeductions(FIXTURE.cycleId);
  // 6) 责任传导自动生成
  out.chain = await chainService.generateChain({ id: EMP_ID, name: 'Sprint10 Manager', role: 'admin', ip: '127.0.0.1' }, { cycle_id: FIXTURE.cycleId });
  // 7) 调度器三条自动扫描通路
  out.dailyCheck = await scheduler.runDailyCheck();
  out.gridCheck = await scheduler.runGridCheck();
  out.scanOverdue = await scheduler.scanOverdueDeductions();
  return out;
}

function describeDisabled(producer, key) {
  const r = producer[key];
  if (key === 'chain') return r.__t === 'error' && r.code === 409;
  if (key === 'publish') return r === false;
  if (key === 'retry') return r.skipped === 'auto-assessment-disabled';
  return r && (r.reason === 'auto-assessment-disabled' || r.skipped === 'auto-assessment-disabled');
}

async function scenario(label, envValue) {
  if (envValue === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = envValue;

  const gateState = gate.resolveAutoAssessmentGate();
  const before = await snapshot();
  const producers = await runAutoProducers();
  const after = await snapshot();

  const entry = {
    label,
    envValue: envValue === undefined ? '<unset>' : envValue,
    gate: gateState,
    producers: JSON.parse(JSON.stringify(producers)),
    before,
    after,
  };

  // 断言：所有自动通路被隔离早退
  for (const key of ['publish', 'consume', 'retry', 'engineLive', 'grid', 'chain', 'dailyCheck', 'gridCheck', 'scanOverdue']) {
    assert(describeDisabled(producers, key), `${label} · ${key} fail-closed 早退`);
  }
  // 断言：零自动扣分 / 零传导 / 零事件日志 / 快照不变
  assert(after.deductions.auto_rows === 0, `${label} · 自动扣分行=0`);
  assert(after.deductions.transmission_rows === 0 && after.deductions.transmission_flagged === 0, `${label} · 自动传导行=0`);
  assert(after.events === 0, `${label} · 事件日志 0 行`);
  assert(after.target.score_version === before.target.score_version, `${label} · 快照版本未变（无自动快照更新）`);
  assert(String(after.target.score_auto) === String(before.target.score_auto), `${label} · score_auto 未变`);
  assert(String(after.target.score_total) === String(before.target.score_total), `${label} · score_total 未变`);

  results.scenarios.push(entry);
  console.log(`\n=== ${label} (env=${entry.envValue}, gate=${gateState.reason}) ===`);
  console.log('before:', JSON.stringify(before));
  console.log('after :', JSON.stringify(after));
  console.log('producers:', JSON.stringify(producers, null, 2));
}

async function manualFlow() {
  // 开关保持关闭（场景 C 结束后仍为异常值 → 关闭），验证人工通路不受开关影响
  const before = await snapshot();
  const user = { id: EMP_ID, name: 'Sprint10 Manager', role: 'admin', ip: '127.0.0.1' };
  const body = {
    target_id: FIXTURE.targetId,
    cycle_id: FIXTURE.cycleId,
    metric_id: 1, // HSE-KPI-SAF-001 三违行为管控
    deduction_item: '人工登记三违（夹具）',
    deduction_type: 'manual',
    suggested_score: 2,
    violation_level: '一般',
    violation_date: '2026-12-30',
    violator_id: EMP_ID,
    violator_name: 'Sprint10 Manager',
    remark: 'FIX02 WP-A 人工业务不受开关隔离验证',
  };
  const res = await deductionService.createDeduction(user, body);
  assert(res.__t === 'raw', `人工登记扣分返回成功描述符（实际 __t=${res.__t}）`);

  const afterInsert = await snapshot();
  assert(afterInsert.deductions.total === before.deductions.total + 1, '人工扣分行已落库（总数+1）');
  const manual = (await pool.query(
    `SELECT id, deduction_source, review_status, suggested_score, is_transmission
       FROM hse_assessment_deduction WHERE cycle_id=$1 AND target_id=$2 ORDER BY id DESC LIMIT 1`,
    [FIXTURE.cycleId, FIXTURE.targetId]
  )).rows[0];
  assert(manual.deduction_source === 'manual', '人工行 source=manual');
  assert(manual.is_transmission === false, '人工行非传导行');

  // 人工重算快照（人工评分闭环的一部分）
  const recalc = await scoringEngine.recalculateTarget(FIXTURE.cycleId, FIXTURE.targetId);
  assert(recalc && recalc.ok, '人工重算快照成功');

  const afterRecalc = await snapshot();
  assert(afterRecalc.deductions.auto_rows === 0, '人工流程后自动扣分行仍为 0');
  assert(afterRecalc.deductions.transmission_rows === 0, '人工流程后传导行仍为 0');

  results.manual = {
    createDeduction: JSON.parse(JSON.stringify(res)),
    manualRow: manual,
    recalc: { ok: recalc.ok, scoreAuto: recalc.scoreAuto, scoreTotal: recalc.scoreTotal, grade: recalc.grade },
    after: afterRecalc,
  };
  console.log('\n=== 人工业务（开关关闭态）===');
  console.log('manual row:', JSON.stringify(manual));
  console.log('recalc:', JSON.stringify(recalc));
  console.log('after:', JSON.stringify(afterRecalc));
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');
  FIXTURE = await seed();
  console.log('fixture:', JSON.stringify(FIXTURE));

  await scenario('场景 A · 默认（env 未配置）', undefined);
  await scenario('场景 B · 配置缺失（空串）', '');
  await scenario('场景 C · 配置异常（yes）', 'yes');

  await manualFlow();

  const allPass = results.assertions.every((a) => a.pass);
  results.summary = { assertions: results.assertions.length, passed: results.assertions.filter((a) => a.pass).length, allPass };
  console.log('\n=== 断言汇总 ===', JSON.stringify(results.summary));
  const fs = require('fs');
  fs.writeFileSync(path.join(__dirname, 'probe-auto-gate-result.json'), JSON.stringify(results, null, 2));
  if (!allPass) process.exit(1);
}

main().catch((e) => {
  console.error('PROBE ERROR:', e);
  process.exit(1);
});
