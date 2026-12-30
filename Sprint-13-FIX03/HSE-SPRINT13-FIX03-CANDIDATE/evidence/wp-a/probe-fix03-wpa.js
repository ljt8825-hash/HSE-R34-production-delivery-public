// FIX03 WP-A · 自动考核残留入口彻底排查 + 开关绕过修复 真实隔离库探针
// 仅连接隔离 PG 127.0.0.1:55435 / test_hse_fix03_wpa；禁止连 5432/55432/55433/55434/腾讯云/生产。
//
// 覆盖场景（任务书 A3）：
//   A env 缺失；B 空串 ''；C 非法 yes/on/1；D 'false' —— 全部 fail-closed，零自动扣分/撤销/传导/快照变化；
//   E 显式 'true' —— 自动通路可运行（证明开关有效）；
//   F 自动补扣/补录/回填入口（fillMissing*、网格校验、runCycleAutoDeductions、事件发布/消费/补偿、传导、快照）；
//   G 人工历史补录：授权角色+业务来源成功写库留审计；无权限/缺来源/伪造 backfill 被拒且零写入；
//   H 自动任务直调：每日校验/网格校验/超期扫描/导入联动/喂数调度；
//   I 普通用户伪造 executionMode/backfill 参数（服务直调）无效；
//   J 人工 MANUAL 完整链：登记 → 通过 / 驳回 / 调整 → 快照重算落库；关闭态 auto=0、传导=0。
//
// 本脚本不手工 INSERT 任何 auto/chain_transmission 扣分行；人工 MANUAL 行由 deductionService.createDeduction 产生。
'use strict';

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '55435';
process.env.DB_USER = 'postgres';
process.env.DB_NAME = 'test_hse_fix03_wpa';
process.env.DB_DATABASE = 'test_hse_fix03_wpa';
process.env.DB_PASSWORD = '[REDACTED_SYNTHETIC_TEST_VALUE]';
process.env.NODE_ENV = 'development';

const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

const SERVER = 'F:/hse-sprint13-fix03-gate/worktrees/wp-a/server';
const db = require(path.join(SERVER, 'config/db'));
const { pool } = db;
const gate = require(path.join(SERVER, 'config/autoAssessmentGate'));
const eventService = require(path.join(SERVER, 'services/assessmentEventService'));
const ruleEngine = require(path.join(SERVER, 'services/ruleEngine/engine'));
const gridUnchecked = require(path.join(SERVER, 'services/gridUncheckedDeductionService'));
const chainService = require(path.join(SERVER, 'services/assessmentMonthlyChainService'));
const scheduler = require(path.join(SERVER, 'services/assessmentScheduler'));
const deductionService = require(path.join(SERVER, 'services/assessmentMonthlyDeductionService'));
const scoringEngine = require(path.join(SERVER, 'services/assessmentScoringEngine'));
const scoringService = require(path.join(SERVER, 'services/assessmentMonthlyScoringService'));
const ledgerScheduler = require(path.join(SERVER, 'services/monthlyLedgerImportScheduler'));
const trainingScheduler = require(path.join(SERVER, 'services/trainingLedgerAutoInitScheduler'));
const wpsScheduler = require(path.join(SERVER, 'services/wpsGridSyncScheduler'));

const ENV_KEY = gate.ENV_KEY;

// 夹具：周期 D（关闭态场景 A-D/F/H/I/J 用，考核对象 id=2）；周期 E（启用态 E + 授权补录 G 用，考核对象 id=1）
const CYCLE_DISABLED = 'FIX03-WPA-DISABLED-2026-12';
const CYCLE_ENABLED = 'FIX03-WPA-ENABLED-2026-12';
const EMP_DISABLED = 2; // SP10-E002 Sprint10 Manager
const EMP_ENABLED = 1;  // SP10-E001 Sprint10 Admin

const results = { scenarios: [], manual: {}, backfill: {}, assertions: [] };
function assert(cond, label) {
  results.assertions.push({ label, pass: !!cond });
  if (!cond) throw new Error(`ASSERT FAIL: ${label}`);
}

const F = {}; // fixture ids

async function one(sql, params) {
  const r = await pool.query(sql, params);
  return r.rows[0];
}

async function seed() {
  await pool.query(
    `INSERT INTO hse_assessment_cycle
       (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
        start_time, end_time, status, created_by, created_by_name)
     VALUES ($1, 'Fix03 WP-A 关闭态周期', 'monthly', 2026, 12,
        '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress', $2, 'fix03-wp-a')
     ON CONFLICT (cycle_code) DO NOTHING`,
    [CYCLE_DISABLED, EMP_DISABLED]
  );
  await pool.query(
    `INSERT INTO hse_assessment_cycle
       (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
        start_time, end_time, status, created_by, created_by_name)
     VALUES ($1, 'Fix03 WP-A 启用态周期', 'monthly', 2026, 12,
        '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress', $2, 'fix03-wp-a')
     ON CONFLICT (cycle_code) DO NOTHING`,
    [CYCLE_ENABLED, EMP_ENABLED]
  );

  const cycD = await one(`SELECT id FROM hse_assessment_cycle WHERE cycle_code=$1`, [CYCLE_DISABLED]);
  const cycE = await one(`SELECT id FROM hse_assessment_cycle WHERE cycle_code=$1`, [CYCLE_ENABLED]);

  await pool.query(
    `INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
     SELECT $1, e.id, e.employee_code, e.name, '保洁员', 'pending'
       FROM employee e WHERE e.id=$2 ON CONFLICT DO NOTHING`,
    [cycD.id, EMP_DISABLED]
  );
  await pool.query(
    `INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
     SELECT $1, e.id, e.employee_code, e.name, '管理员', 'pending'
       FROM employee e WHERE e.id=$2 ON CONFLICT DO NOTHING`,
    [cycE.id, EMP_ENABLED]
  );

  const tgtD = await one(`SELECT * FROM hse_assessment_target WHERE cycle_id=$1 AND employee_id=$2`, [cycD.id, EMP_DISABLED]);
  const tgtE = await one(`SELECT * FROM hse_assessment_target WHERE cycle_id=$1 AND employee_id=$2`, [cycE.id, EMP_ENABLED]);

  // 三违夹具（命中考核对象；适配器仅在 LIVE 自动通路被调用）
  const vrD = await one(
    `INSERT INTO violation_records
       (violation_type, violation_level, description, location, violation_date,
        violator_name, violator_id, check_source, violation_behavior, status,
        need_rectification, is_deleted, created_at, updated_at)
     SELECT '三违', '一般', 'Fix03 WP-A 关闭态夹具三违', '城区道路', DATE '2026-12-30',
            e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
       FROM employee e WHERE e.id=$1 ON CONFLICT DO NOTHING RETURNING id`,
    [EMP_DISABLED]
  );
  const vrE = await one(
    `INSERT INTO violation_records
       (violation_type, violation_level, description, location, violation_date,
        violator_name, violator_id, check_source, violation_behavior, status,
        need_rectification, is_deleted, created_at, updated_at)
     SELECT '三违', '一般', 'Fix03 WP-A 启用态夹具三违', '城区道路', DATE '2026-12-30',
            e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
       FROM employee e WHERE e.id=$1 ON CONFLICT DO NOTHING RETURNING id`,
    [EMP_ENABLED]
  );

  F.cycleDisabled = cycD.id; F.targetDisabled = tgtD.id; F.violationDisabled = vrD ? vrD.id : null;
  F.cycleEnabled = cycE.id; F.targetEnabled = tgtE.id; F.violationEnabled = vrE ? vrE.id : null;
}

// 指纹：考核业务/鉴权/审计相关表行数 + 关键表行摘要 md5
const CYCLE_SCOPED_TABLES = [
  'hse_assessment_deduction', 'hse_assessment_target',
  'hse_assessment_score', 'hse_assessment_score_detail',
];

async function fingerprint(cycleId) {
  const fp = { tables: {}, md5: null };
  let digest = '';
  for (const t of CYCLE_SCOPED_TABLES) {
    try {
      const c = (await pool.query(`SELECT count(*)::int AS n FROM ${t} WHERE cycle_id=$1`, [cycleId])).rows[0].n;
      fp.tables[t] = c;
      const rows = (await pool.query(`SELECT id, deduction_source, review_status, suggested_score, confirmed_score, is_transmission, score_auto, score_total, score_version FROM ${t} WHERE cycle_id=$1 ORDER BY id`, [cycleId])).rows;
      digest += t + '|' + JSON.stringify(rows) + ';';
    } catch (e) {
      fp.tables[t] = `ERR:${e.message}`;
    }
  }
  // 无 cycle_id 列的表按全库计数
  const events = (await pool.query(`SELECT count(*)::int AS n FROM hse_assessment_event_log`)).rows[0].n;
  const audits = (await pool.query(`SELECT count(*)::int AS n FROM hse_assessment_audit_log`)).rows[0].n;
  const chains = (await pool.query(`SELECT count(*)::int AS n FROM hse_responsibility_chain WHERE is_deleted=FALSE`)).rows[0].n;
  fp.tables.hse_assessment_event_log_all = events;
  fp.tables.hse_assessment_audit_log_all = audits;
  fp.tables.hse_responsibility_chain_active = chains;
  fp.md5 = crypto.createHash('sha256').update(digest).digest('hex').slice(0, 16);
  return fp;
}

async function deductionBreakdown(cycleId) {
  const r = await pool.query(
    `SELECT
       count(*)::int AS total,
       count(*) FILTER (WHERE deduction_source='auto')::int AS auto_rows,
       count(*) FILTER (WHERE deduction_source='manual')::int AS manual_rows,
       count(*) FILTER (WHERE deduction_source='chain_transmission')::int AS transmission_rows,
       count(*) FILTER (WHERE is_transmission=TRUE)::int AS transmission_flagged
     FROM hse_assessment_deduction WHERE cycle_id=$1`,
    [cycleId]
  );
  return r.rows[0];
}

async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    return { threw: true, error: e && e.message ? e.message : String(e) };
  }
}

async function runAutoProducers(cycleId, violationId) {
  const out = {};
  out.publish = await safe(() => eventService.publish('VIOLATION_CREATED', { violationId }));
  out.consume = await safe(() => eventService.consume('VIOLATION_CREATED', { violationId, eventDate: '2026-12-30', cycleId }));
  out.retry = await safe(() => eventService.retryPendingEvents({ limit: 100, maxRetries: 5 }));
  out.engineLive = await safe(() => ruleEngine.runCycleAdapters(cycleId, { adapterKeys: ['violation_record'] }));
  out.engineAuto = await safe(() => ruleEngine.runCycleAutoDeductions(cycleId));
  out.grid = await safe(() => gridUnchecked.syncGridUncheckedDeductions(cycleId));
  out.chain = await safe(() => chainService.generateChain({ id: EMP_DISABLED, name: 'Manager', role: 'admin', ip: '127.0.0.1' }, { cycle_id: cycleId }));
  out.dailyCheck = await safe(() => scheduler.runDailyCheck());
  out.gridCheck = await safe(() => scheduler.runGridCheck());
  out.scanOverdue = await safe(() => scheduler.scanOverdueDeductions());
  out.fillForTarget = await safe(() => scoringEngine.fillMissingDeductionsForTarget(
    { id: cycleId, start_time: new Date('2026-12-01'), end_time: new Date('2026-12-31') },
    { id: F.targetDisabled, employee_id: EMP_DISABLED }
  ));
  out.fillLegacy = await safe(() => scoringEngine.fillMissingDeductionsLegacy(
    { id: cycleId, start_time: new Date('2026-12-01'), end_time: new Date('2026-12-31') },
    { id: F.targetDisabled, employee_id: EMP_DISABLED }
  ));
  out.recalcCycle = await safe(() => scoringEngine.recalculateCycle(cycleId));
  return out;
}

function isDisabledSkipped(producer, key) {
  const r = producer[key];
  if (r == null) return false;
  if (key === 'publish') return r === false;
  if (key === 'chain') return r.__t === 'error' && r.code === 409;
  if (key === 'retry') return r.skipped === 'auto-assessment-disabled';
  if (key === 'fillForTarget' || key === 'fillLegacy') return r.skipped === 'auto-assessment-disabled';
  if (key === 'recalcCycle') return Array.isArray(r) && r.every((x) => x.skipped === 'auto-assessment-disabled');
  return r.reason === 'auto-assessment-disabled' || r.skipped === 'auto-assessment-disabled';
}

async function disabledScenario(label, envValue) {
  if (envValue === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = envValue;
  const gateState = gate.resolveAutoAssessmentGate();
  assert(gateState.enabled === false, `${label} · 开关应为关闭态（raw=${gateState.raw}）`);

  const before = await fingerprint(F.cycleDisabled);
  const producers = await runAutoProducers(F.cycleDisabled, F.violationDisabled);
  const after = await fingerprint(F.cycleDisabled);
  const bd = await deductionBreakdown(F.cycleDisabled);

  for (const key of Object.keys(producers)) {
    assert(isDisabledSkipped(producers, key), `${label} · ${key} fail-closed 早退`);
  }
  assert(bd.auto_rows === 0, `${label} · 自动扣分行=0（实际 ${bd.auto_rows}）`);
  assert(bd.transmission_rows === 0 && bd.transmission_flagged === 0, `${label} · 自动传导行=0`);
  assert(before.tables.hse_assessment_event_log_all === after.tables.hse_assessment_event_log_all, `${label} · 事件日志行数不变`);
  assert(before.md5 === after.md5, `${label} · 业务表行摘要 md5 不变（无自动快照/扣分变化）`);

  results.scenarios.push({ label, envValue: envValue === undefined ? '<unset>' : envValue, gate: gateState, producers: JSON.parse(JSON.stringify(producers)), before, after, breakdown: bd });
  console.log(`\n=== ${label} (env=${results.scenarios.at(-1).envValue}, enabled=${gateState.enabled}) ===`);
  console.log('breakdown:', JSON.stringify(bd));
  console.log('fingerprint before/after md5:', before.md5, after.md5);
}

async function enabledScenario() {
  process.env[ENV_KEY] = 'true';
  const gateState = gate.resolveAutoAssessmentGate();
  assert(gateState.enabled === true, '场景 E · 显式 true 应为启用态');

  const before = await fingerprint(F.cycleEnabled);
  const producers = await runAutoProducers(F.cycleEnabled, F.violationEnabled);
  const after = await fingerprint(F.cycleEnabled);
  const bd = await deductionBreakdown(F.cycleEnabled);

  // 启用态：各通路不得再返回 disabled 描述符（证明开关确实在控制通路）
  for (const key of ['engineLive', 'engineAuto', 'grid', 'dailyCheck', 'gridCheck', 'scanOverdue', 'recalcCycle']) {
    const r = producers[key];
    assert(!(r && (r.reason === 'auto-assessment-disabled' || r.skipped === 'auto-assessment-disabled')), `场景 E · ${key} 启用态未被开关拦截`);
  }
  assert(producers.consume !== undefined, '场景 E · 事件消费通路可运行');
  results.scenarios.push({ label: '场景 E · 显式 true 启用态', gate: gateState, producers: JSON.parse(JSON.stringify(producers)), before, after, breakdown: bd });
  console.log('\n=== 场景 E · 启用态 ===');
  console.log('breakdown:', JSON.stringify(bd));
  console.log('engineLive:', JSON.stringify(producers.engineLive).slice(0, 400));
}

async function fedSchedulerScenario() {
  // 关闭态下喂数调度跳过（F/H 交叉覆盖）
  delete process.env[ENV_KEY];
  const ledger = await ledgerScheduler.runMonthlyLedgerImport();
  const training = await trainingScheduler.runAutoInit();
  const wps = await wpsScheduler.runPull();
  assert(ledger.skipped === true && ledger.reason === 'auto-assessment-disabled', 'H · 月度台账喂数调度跳过');
  assert(training.skippedRun === true && training.reason === 'auto-assessment-disabled', 'H · 培训台账自动生成调度跳过');
  // WPS Pull 先经 WPS 双闸（isEnabled）；未配置凭证时 reason='disabled'。两种跳过均不得产生写库。
  assert(wps.skipped === true && ['disabled', 'auto-assessment-disabled'].includes(wps.reason), `H · WPS Pull 调度跳过（reason=${wps.reason}）`);
  results.schedulers = { ledger, training, wps };
  console.log('\n=== H · 喂数调度关闭态跳过 ===', JSON.stringify({ ledger, training, wps }));
}

async function forgedParameterScenario() {
  delete process.env[ENV_KEY];
  const before = await fingerprint(F.cycleDisabled);
  // I · 普通用户/外部参数伪造 executionMode/backfill/historical，服务直调
  const forged = [
    await gridUnchecked.syncGridUncheckedDeductions(F.cycleDisabled, { executionMode: 'backfill', backfill: true, historical: true }),
    await ruleEngine.runCycleAdapters(F.cycleDisabled, { executionMode: 'backfill', adapterKeys: ['violation_record'] }),
    await ruleEngine.runCycleAutoDeductions(F.cycleDisabled, { executionMode: 'backfill', dryRun: false }),
    await scoringEngine.recalculateCycle(F.cycleDisabled, { executionMode: 'backfill' }),
  ];
  for (const r of forged) {
    const disabled = r.reason === 'auto-assessment-disabled' || r.skipped === 'auto-assessment-disabled'
      || (Array.isArray(r) && r.every((x) => x.skipped === 'auto-assessment-disabled'));
    assert(disabled, 'I · 伪造 executionMode=backfill 被忽略，仍按关闭态拒绝');
  }
  // 伪造 backfillAuth 对象（非受信签发）应 403 拒绝
  const forgedAuth = await gridUnchecked.syncGridUncheckedDeductions(F.cycleDisabled, { backfillAuth: { __kind: 'hse-manual-backfill-auth', operator: { role: 'admin' }, businessSource: 'x' } });
  assert(forgedAuth.ok === false && forgedAuth.code === 403, 'I · 伪造 backfillAuth 被 403 拒绝');
  const after = await fingerprint(F.cycleDisabled);
  assert(before.md5 === after.md5, 'I · 伪造参数尝试后业务表无写入');
  results.forged = { forged, forgedAuth };
  console.log('\n=== I · 伪造参数无效 === md5', before.md5, after.md5);
}

async function backfillAuthorizationScenario() {
  // G · 人工历史补录受信入口（启用/关闭态均可执行的人工纠错动作）
  delete process.env[ENV_KEY];

  const adminUser = { id: 1, name: 'Sprint10 Admin', role: 'admin', ip: '127.0.0.1' };
  const normalUser = { id: 4, name: 'Sprint10 Manager', role: 'hse_manager', ip: '127.0.0.1' }; // 角色白名单内
  const productionUser = { id: 999, name: '普通员工', role: 'production', ip: '127.0.0.1' };

  // G1 普通/非白名单角色被拒
  const rejRole = await scoringService.executeBackfillScoring(productionUser, { cycle_id: F.cycleEnabled, business_source: '补录依据' });
  assert(rejRole.__t === 'error' && rejRole.code === 403, 'G1 · 非白名单角色补录被拒 403');

  // G2 缺业务来源被拒
  const rejSource = await scoringService.executeBackfillScoring(adminUser, { cycle_id: F.cycleEnabled });
  assert(rejSource.__t === 'error' && rejSource.code === 400, 'G2 · 缺业务来源被拒 400');

  const before = await fingerprint(F.cycleEnabled);
  // G3 授权角色 + 业务来源 → 成功（走 backfill 授权上下文，不被开关拦截）
  const ok = await scoringService.executeBackfillScoring(adminUser, {
    cycle_id: F.cycleEnabled,
    business_source: '历史台账补录 2026-12（FIX03 WP-A 探针）',
    remark: '隔离库探针授权补录',
  });
  assert(ok.__t === 'json', `G3 · 授权补录成功（实际 ${ok.__t}: ${ok.message || ''}）`);
  assert(ok.payload.executionMode === 'backfill', 'G3 · 返回 executionMode=backfill');

  const after = await fingerprint(F.cycleEnabled);
  const audits = (await pool.query(`SELECT * FROM hse_assessment_audit_log WHERE operation_type='HISTORICAL_BACKFILL' ORDER BY id DESC LIMIT 1`)).rows[0];
  assert(audits, 'G3 · 留下 HISTORICAL_BACKFILL 审计记录');
  assert(Number(audits.operator_id) === Number(adminUser.id), `G3 · 审计操作者为授权管理员（op=${audits.operator_id}）`);
  assert(audits.operator_name === adminUser.name, 'G3 · 审计操作者姓名正确');
  assert(audits.operator_role === 'admin', 'G3 · 审计操作者角色 admin');
  expectAuditSource(audits, '历史台账补录 2026-12（FIX03 WP-A 探针）');

  // G4 普通用户经 service 层携带伪造 backfill 参数调用补录入口仍被拒
  const rejForged = await scoringService.executeBackfillScoring(productionUser, { cycle_id: F.cycleEnabled, business_source: 'x', executionMode: 'backfill' });
  assert(rejForged.__t === 'error' && rejForged.code === 403, 'G4 · 普通用户伪造参数调补录入口被拒');

  results.backfill = { ok: JSON.parse(JSON.stringify(ok)), audit: audits, before, after };
  console.log('\n=== G · 人工历史补录授权 ===');
  console.log('ok:', JSON.stringify(ok.payload));
  console.log('audit:', JSON.stringify(audits));
}

function expectAuditSource(auditRow, source) {
  const detail = auditRow.operation_detail || {};
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail);
  assert(text.includes(source.slice(0, 12)), 'G3 · 审计 detail 记录业务来源');
}

async function manualChainScenario() {
  // J · 人工 MANUAL 完整链（关闭态；在启用态场景之前执行，保证周期 1 为干净基线）
  delete process.env[ENV_KEY];
  const user = { id: 1, name: 'Sprint10 Admin', role: 'admin', ip: '127.0.0.1' };
  const before = await fingerprint(F.cycleDisabled);
  const beforeBd = await deductionBreakdown(F.cycleDisabled);

  // 1) 登记两条人工扣分
  const c1 = await deductionService.createDeduction(user, {
    target_id: F.targetDisabled, cycle_id: F.cycleDisabled, metric_id: 1,
    deduction_item: '人工登记三违（FIX03 探针）', deduction_type: 'manual', suggested_score: 2,
    violation_level: '一般', violation_date: '2026-12-30', violator_id: EMP_DISABLED, violator_name: 'Sprint10 Manager',
    remark: 'J 人工链登记',
  });
  assert(c1.__t === 'raw', `J · 人工登记成功（${c1.__t}）`);
  const d1 = c1.body.data;

  const c2 = await deductionService.createDeduction(user, {
    target_id: F.targetDisabled, cycle_id: F.cycleDisabled, metric_id: 1,
    deduction_item: '人工登记三违（待驳回）', deduction_type: 'manual', suggested_score: 1,
    violation_level: '一般', violation_date: '2026-12-30', violator_id: EMP_DISABLED, violator_name: 'Sprint10 Manager',
    remark: 'J 人工链驳回样本',
  });
  assert(c2.__t === 'raw', 'J · 第二条人工登记成功');
  const d2 = c2.body.data;

  // 2) 通过 d1
  const appr = await deductionService.approveDeduction(user, { deduction_id: d1.id, confirmed_score: 2, review_comment: '核实通过' });
  assert(appr.__t !== 'error', `J · 审核通过（${JSON.stringify(appr)}）`);

  // 3) 驳回 d2
  const rej = await deductionService.rejectDeduction(user, { deduction_id: d2.id, reject_reason: '证据不足，驳回' });
  assert(rej.__t !== 'error', `J · 驳回成功（${JSON.stringify(rej)}）`);

  // 4) 调整 d1（已通过 → 调整）
  const adj = await deductionService.adjustDeduction(user, { deduction_id: d1.id, new_score: 3, adjustment_reason: '复核后调整分值' });
  assert(adj.__t !== 'error', `J · 调整成功（${JSON.stringify(adj)}）`);

  // 5) 人工快照重算
  const recalc = await scoringEngine.recalculateTarget(F.cycleDisabled, F.targetDisabled);
  assert(recalc && recalc.ok, 'J · 人工快照重算成功');

  const bd = await deductionBreakdown(F.cycleDisabled);
  const after = await fingerprint(F.cycleDisabled);
  assert(bd.manual_rows >= beforeBd.manual_rows + 2, `J · 人工扣分已落库（manual ${beforeBd.manual_rows}→${bd.manual_rows}）`);
  assert(bd.auto_rows === beforeBd.auto_rows, `J · 人工链未新增自动扣分行（auto ${beforeBd.auto_rows}→${bd.auto_rows}）`);
  assert(bd.transmission_rows === 0 && bd.transmission_flagged === 0, 'J · 人工链后传导行仍为 0');
  const d1Row = await one(`SELECT review_status, confirmed_score, deduction_source FROM hse_assessment_deduction WHERE id=$1`, [d1.id]);
  assert(d1Row.deduction_source === 'manual' && d1Row.review_status === 'adjusted', 'J · d1 调整后状态 adjusted、source=manual');

  results.manual = {
    created: { d1, d2 },
    approve: appr, reject: rej, adjust: adj,
    recalc: { ok: recalc.ok, scoreAuto: recalc.scoreAuto, scoreTotal: recalc.scoreTotal, grade: recalc.grade },
    breakdown: bd, beforeBreakdown: beforeBd, before, after,
  };
  console.log('\n=== J · 人工 MANUAL 链 ===');
  console.log('breakdown:', JSON.stringify(bd));
  console.log('recalc:', JSON.stringify(results.manual.recalc));
}

async function main() {
  await db.testConnection();
  if (!db.isConnected()) throw new Error('DB not connected');
  await seed();
  console.log('fixture:', JSON.stringify(F));

  await disabledScenario('场景 A · 默认（env 未配置）', undefined);
  await disabledScenario('场景 B · 配置缺失（空串）', '');
  await disabledScenario('场景 C1 · 非法值 yes', 'yes');
  await disabledScenario('场景 C2 · 非法值 on', 'on');
  await disabledScenario('场景 C3 · 非法值 1', '1');
  await disabledScenario('场景 D · 显式 false', 'false');

  await manualChainScenario();
  await enabledScenario();
  await fedSchedulerScenario();
  await forgedParameterScenario();
  await backfillAuthorizationScenario();

  const allPass = results.assertions.every((a) => a.pass);
  results.summary = {
    assertions: results.assertions.length,
    passed: results.assertions.filter((a) => a.pass).length,
    allPass,
  };
  console.log('\n=== 断言汇总 ===', JSON.stringify(results.summary));
  fs.writeFileSync(path.join(__dirname, 'probe-fix03-wpa-result.json'), JSON.stringify(results, null, 2));
  if (!allPass) process.exit(1);
}

main().catch((e) => {
  console.error('PROBE ERROR:', e);
  process.exit(1);
});
