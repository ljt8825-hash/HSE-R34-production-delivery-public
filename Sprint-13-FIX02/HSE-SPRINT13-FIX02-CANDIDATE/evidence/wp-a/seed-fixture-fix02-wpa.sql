-- FIX02 WP-A 隔离 E2E 夹具种子（仅本机隔离库 test_hse_fix02_wpa，禁止入生产）
-- 由 probe-auto-gate.js 幂等播种；本文件为可复现参考。
-- 口径：只补「考核周期/名册/规则/指标/违规记录夹具」；扣分行只能由服务通路产生，
--       人工 MANUAL 行由 deductionService.createDeduction 产生，禁止手工 INSERT 自动/传导扣分。
BEGIN;

-- 1) 在役月度考核周期（2026-12，窗口含今天 2026-12-30）
INSERT INTO hse_assessment_cycle
  (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
   start_time, end_time, status, created_by, created_by_name)
VALUES
  ('FIX02-WPA-2026-12', 'Fix02 WP-A 2026年12月考核周期', 'monthly', 2026, 12,
   '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress',
   (SELECT id FROM employee WHERE employee_code='SP10-E002'), 'fix02-wp-a')
ON CONFLICT (cycle_code) DO NOTHING;

-- 2) 考核对象名册：SP10-E002 经理（本人路径）
INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
SELECT c.id, e.id, e.employee_code, e.name, '保洁员', 'pending'
FROM hse_assessment_cycle c CROSS JOIN employee e
WHERE c.cycle_code='FIX02-WPA-2026-12' AND e.employee_code='SP10-E002'
ON CONFLICT DO NOTHING;

-- 3) 三违夹具（violator 命中考核对象；适配器仅在 LIVE 自动通路被调用，开关关闭态不产生扣分）
INSERT INTO violation_records
  (violation_type, violation_level, description, location, violation_date,
   violator_name, violator_id, check_source, violation_behavior, status,
   need_rectification, is_deleted, created_at, updated_at)
SELECT '三违', '一般', 'Fix02 WP-A 夹具三违记录', '城区道路', DATE '2026-12-30',
       e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
FROM employee e WHERE e.employee_code='SP10-E002'
ON CONFLICT DO NOTHING;

COMMIT;
