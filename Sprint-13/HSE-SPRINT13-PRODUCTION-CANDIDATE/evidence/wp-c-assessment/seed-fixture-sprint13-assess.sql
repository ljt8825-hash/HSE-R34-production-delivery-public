-- ============================================================
-- Sprint-13 WP-C 隔离 E2E 夹具种子（仅本机隔离库 test_hse_sprint13_assess，禁止入生产）
-- 口径：只补「考核配置/名册/登录账号/违规记录夹具」；扣分行必须由规则引擎事件驱动产生，
--       禁止手工 INSERT 扣分。密码合成，非生产。幂等可重跑。
-- ============================================================
BEGIN;

-- 1) 合成员工
INSERT INTO employee (employee_code, name, person_type, person_category, phone, is_public_welfare)
VALUES
  ('SP13-E001', 'Sprint13 Worker',  'active', 'worker',  '13913000001', false),
  ('SP13-E002', 'Sprint13 NonTarget','active', 'worker',  '13913000002', false),
  ('SP13-E003', 'Sprint13 Manager',  'active', 'manager', '13913000003', false)
ON CONFLICT DO NOTHING;

-- 2) 登录账号（合成口令 Sprint13-Test-2026，bcrypt round 10，同 Sprint12 夹具哈希）
INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no,
                   is_active, is_deleted, is_locked, failed_attempts, must_change_password)
SELECT 'sprint13_admin',
       '$2b$10$hwtX0044dUqd1.BzEzPut.S84ufbI2VHu5Mp7OQP/4GUCmWKSOzd2',
       'Sprint13 Admin', 'admin', e.id, 'SP13-E001', true, false, false, 0, false
FROM employee e WHERE e.employee_code = 'SP13-E001'
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash, is_active = true, is_locked = false,
  is_deleted = false, failed_attempts = 0, employee_id = EXCLUDED.employee_id,
  employee_no = EXCLUDED.employee_no;

-- 3) 在役月度考核周期（2026-12，窗口内含今天 2026-12-29）
INSERT INTO hse_assessment_cycle
  (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
   start_time, end_time, status, created_by, created_by_name)
VALUES
  ('SP13-2026-12', 'Sprint13 2026年12月考核周期', 'monthly', 2026, 12,
   '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress',
   (SELECT id FROM employee WHERE employee_code='SP13-E001'), 'sprint13_admin')
ON CONFLICT (cycle_code) DO NOTHING;

-- 4) 考核对象名册：E001 保洁员（本人路径）、E003 乡镇作业中心经理；E002 不登记（负向：非考核对象跳过）
INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
SELECT c.id, e.id, e.employee_code, e.name,
       CASE e.employee_code WHEN 'SP13-E003' THEN '乡镇作业中心经理' ELSE '保洁员' END,
       'pending'
FROM hse_assessment_cycle c
CROSS JOIN employee e
WHERE c.cycle_code = 'SP13-2026-12'
  AND e.employee_code IN ('SP13-E001','SP13-E003')
ON CONFLICT DO NOTHING;

-- 5) 类别上限夹具：三违管理 manager 套（岗位解析：保洁员/经理均归 manager 套），初始宽松 100；
--    钳制阶段由探针下调到 2 再验证。属考核配置，非扣分结果。
INSERT INTO hse_assessment_category_limit (category, max_deduct, target_role, deduct_target, remark)
VALUES ('三违管理', 100, 'manager', 'self', 'Sprint13 夹具：三违管理经理套类别上限')
ON CONFLICT (category, target_role) DO UPDATE SET max_deduct = EXCLUDED.max_deduct;

-- 6) 违规记录夹具（violator_id 必须命中考核对象 employee_id）。
--    V1/V2 命中 E001 本人；V3 命中 E002（非考核对象，负向跳过）；check_source=company 普通三违 1 分。
INSERT INTO violation_records
  (violation_type, violation_level, description, location, violation_date,
   violator_name, violator_id, check_source, violation_behavior, status,
   need_rectification, is_deleted, created_at, updated_at)
SELECT '三违', '一般', 'Sprint13 夹具三违记录 V1', '城区道路', DATE '2026-12-29',
       e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
FROM employee e WHERE e.employee_code = 'SP13-E001'
ON CONFLICT DO NOTHING;

INSERT INTO violation_records
  (violation_type, violation_level, description, location, violation_date,
   violator_name, violator_id, check_source, violation_behavior, status,
   need_rectification, is_deleted, created_at, updated_at)
SELECT '三违', '一般', 'Sprint13 夹具三违记录 V2', '城区道路', DATE '2026-12-29',
       e.name, e.id, 'company', '作业现场未戴安全绳', '待处理', '是', FALSE, NOW(), NOW()
FROM employee e WHERE e.employee_code = 'SP13-E001'
ON CONFLICT DO NOTHING;

INSERT INTO violation_records
  (violation_type, violation_level, description, location, violation_date,
   violator_name, violator_id, check_source, violation_behavior, status,
   need_rectification, is_deleted, created_at, updated_at)
SELECT '三违', '一般', 'Sprint13 夹具三违记录 V3（非考核对象）', '城区道路', DATE '2026-12-29',
       e.name, e.id, 'company', '未按规定穿戴劳保用品', '待处理', '是', FALSE, NOW(), NOW()
FROM employee e WHERE e.employee_code = 'SP13-E002'
ON CONFLICT DO NOTHING;

COMMIT;

-- 回读核对
SELECT id, cycle_code, status, assessment_year, assessment_month FROM hse_assessment_cycle WHERE cycle_code='SP13-2026-12';
SELECT id, cycle_id, employee_id, employee_code, employee_name, position FROM hse_assessment_target ORDER BY employee_id;
SELECT id, violator_id, violator_name, check_source, violation_date, status FROM violation_records WHERE is_deleted=FALSE ORDER BY id;
