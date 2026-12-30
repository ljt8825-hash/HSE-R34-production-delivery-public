-- FIX01 WP-B 隔离 E2E 夹具种子（仅本机隔离库 test_hse_fix01_assess，禁止入生产）
-- 口径：只补「考核配置/名册/规则/违规记录夹具」；扣分行必须由规则引擎事件驱动产生，
--       禁止手工 INSERT 扣分。幂等可重跑。
BEGIN;

-- 1) 合成员工
INSERT INTO employee (employee_code, name, person_type, person_category, phone, is_public_welfare)
VALUES
  ('FIX01-E001', 'Fix01 Worker',  'active', 'worker',  '13913100001', false),
  ('FIX01-E002', 'Fix01 NonTarget','active', 'worker',  '13913100002', false)
ON CONFLICT DO NOTHING;

-- 2) 在役月度考核周期（2026-12，窗口内含今天 2026-12-30）
INSERT INTO hse_assessment_cycle
  (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
   start_time, end_time, status, created_by, created_by_name)
VALUES
  ('FIX01-2026-12', 'Fix01 2026年12月考核周期', 'monthly', 2026, 12,
   '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress',
   (SELECT id FROM employee WHERE employee_code='FIX01-E001'), 'fix01')
ON CONFLICT (cycle_code) DO NOTHING;

-- 3) 考核对象名册：E001 保洁员（本人路径）；E002 不登记（负向：非考核对象跳过）
INSERT INTO hse_assessment_target ( cycle_id, employee_id, employee_code, employee_name, position, status)
SELECT c.id, e.id, e.employee_code, e.name, '保洁员', 'pending'
FROM hse_assessment_cycle c
CROSS JOIN employee e
WHERE c.cycle_code = 'FIX01-2026-12'
  AND e.employee_code = 'FIX01-E001'
ON CONFLICT DO NOTHING;

-- 4) 规则：VIOLATION003 / violation_record，本人路径（不启用岗位传递 transmission_config=NULL）
INSERT INTO hse_assessment_rule
  (rule_code, rule_name, category, metric_code, indicator_name, source_table,
   trigger_type, deduct_type, deduct_score, scope_config,
   valid_from, valid_to, status, adapter_key, integration_status, remark)
SELECT 'VIOLATION003', 'Fix01 三违自身行为', '三违管理', 'HSE-KPI-SAF-001',
   '三违行为管控', 'violation_records', 'auto', 'fixed', 1,
   '{"company_score": 1}', '2026-01-01', NULL, 'enabled', 'violation_record', 'manual',
   'FIX01 隔离夹具规则'
ON CONFLICT (rule_code) DO UPDATE SET status='enabled', is_deleted=FALSE;

-- 5) 类别上限夹具：三违管理 manager 套，初始宽松 100（配置，非扣分结果）
INSERT INTO hse_assessment_category_limit (category, max_deduct, target_role, deduct_target, remark)
VALUES ('三违管理', 100, 'manager', 'self', 'FIX01 夹具：三违管理经理套类别上限')
ON CONFLICT (category, target_role) DO UPDATE SET max_deduct = EXCLUDED.max_deduct;

-- 6) 违规记录夹具（violator_id 命中考核对象 E001；check_source=company 普通三违 1 分）
INSERT INTO violation_records
  (violation_type, violation_level, description, location, violation_date,
   violator_name, violator_id, check_source, violation_behavior, status,
   need_rectification, is_deleted, created_at, updated_at)
SELECT '三违', '一般', 'Fix01 夹具三违记录 V1', '城区道路', DATE '2026-12-30',
   e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
FROM employee e WHERE e.employee_code = 'FIX01-E001'
ON CONFLICT DO NOTHING;

COMMIT;

SELECT id, cycle_code, status, assessment_year, assessment_month FROM hse_assessment_cycle WHERE cycle_code='FIX01-2026-12';
SELECT id, cycle_id, employee_id, employee_code, employee_name, position FROM hse_assessment_target ORDER BY employee_id;
SELECT id, rule_code, adapter_key, status FROM hse_assessment_rule WHERE rule_code='VIOLATION003';
SELECT id, violator_id, violator_name, check_source, violation_date, status FROM violation_records WHERE is_deleted=FALSE ORDER BY id;
