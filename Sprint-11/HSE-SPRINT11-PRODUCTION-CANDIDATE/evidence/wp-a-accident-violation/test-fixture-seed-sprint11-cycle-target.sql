-- Sprint-11 WP-A 三违考核链路种子（基础考核周期 + 考核对象名册）
-- 说明：隔离库 dump 不含在役考核周期与 hse_assessment_target，规则引擎适配器无目标可扣。
-- 本脚本仅补齐考核配置/名册类基础数据；扣分行由规则引擎适配器按规则库 VIOLATION003 自动落库，
-- 非手工 INSERT 业务扣分。可重复执行（幂等）。
BEGIN;

-- 1) 在役月度考核周期（2026-12）
INSERT INTO hse_assessment_cycle
  (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
   start_time, end_time, status, created_by, created_by_name)
VALUES
  ('SP11-2026-12', 'Sprint11 2026年12月考核周期', 'monthly', 2026, 12,
   '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress', 5, 'sprint11_admin')
ON CONFLICT (cycle_code) DO NOTHING;

-- 2) 考核对象名册：违规者 SP11-E003（employee_id=5）
INSERT INTO hse_assessment_target
  (cycle_id, employee_id, employee_code, employee_name, position, status)
SELECT c.id, 5, 'SP11-E003', 'Sprint11 Violator', '保洁员', 'pending'
FROM hse_assessment_cycle c WHERE c.cycle_code = 'SP11-2026-12'
ON CONFLICT DO NOTHING;

COMMIT;

SELECT id, cycle_code, cycle_name, status, assessment_year, assessment_month
FROM hse_assessment_cycle WHERE cycle_code = 'SP11-2026-12';
SELECT id, cycle_id, employee_id, employee_code, employee_name, position, status
FROM hse_assessment_target WHERE employee_id = 5;
