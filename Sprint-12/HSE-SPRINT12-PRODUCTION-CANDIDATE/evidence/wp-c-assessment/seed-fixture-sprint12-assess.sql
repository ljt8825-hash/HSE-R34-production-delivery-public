-- ============================================================
-- Sprint-12 WP-C 隔离 E2E 夹具种子（仅本机隔离库 test_hse_sprint12_assess，禁止入生产）
-- 口径：本脚本只补「考核配置/名册/登录账号」类基础数据（fixture）；
--   扣分行（hse_assessment_deduction）必须由规则引擎事件驱动产生，禁止手工 INSERT。
-- 密码（合成，非生产）：Sprint12-Test-2026；bcrypt round 10。
-- 幂等可重跑（ON CONFLICT DO NOTHING / UPDATE）。
-- ============================================================
BEGIN;

-- 1) 合成员工
INSERT INTO employee (employee_code, name, person_type, person_category, phone, is_public_welfare)
VALUES
  ('SP12-E001', 'Sprint12 Violator',  'active', 'worker', '13912000001', false),
  ('SP12-E002', 'Sprint12 NonTarget', 'active', 'worker', '13912000002', false),
  ('SP12-E003', 'Sprint12 Manager',   'active', 'manager','13912000003', false),
  ('SP12-E004', 'Sprint12 Admin',    'active', 'admin',  '13912000004', false)
ON CONFLICT DO NOTHING;

-- 2) 登录账号（admin / hse_manager）
INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no,
                   is_active, is_deleted, is_locked, failed_attempts, must_change_password)
SELECT 'sprint12_admin',
       '$2b$10$BNhLF3hpRO/6cdlVs.dDTugsMorVSdPmr3Ddbr7LRDUtK3NFKfOsG',
       'Sprint12 Admin', 'admin', e.id, 'SP12-E004', true, false, false, 0, false
FROM employee e WHERE e.employee_code = 'SP12-E004'
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash, is_active = true, is_locked = false,
  is_deleted = false, failed_attempts = 0, employee_id = EXCLUDED.employee_id,
  employee_no = EXCLUDED.employee_no;

INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no,
                   is_active, is_deleted, is_locked, failed_attempts, must_change_password)
SELECT 'sprint12_manager',
       '$2b$10$BNhLF3hpRO/6cdlVs.dDTugsMorVSdPmr3Ddbr7LRDUtK3NFKfOsG',
       'Sprint12 Manager', 'hse_manager', e.id, 'SP12-E003', true, false, false, 0, false
FROM employee e WHERE e.employee_code = 'SP12-E003'
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash, is_active = true, is_locked = false,
  is_deleted = false, failed_attempts = 0, employee_id = EXCLUDED.employee_id,
  employee_no = EXCLUDED.employee_no;

-- 3) 在役月度考核周期（2026-12）
INSERT INTO hse_assessment_cycle
  (cycle_code, cycle_name, cycle_type, assessment_year, assessment_month,
   start_time, end_time, status, created_by, created_by_name)
VALUES
  ('SP12-2026-12', 'Sprint12 2026年12月考核周期', 'monthly', 2026, 12,
   '2026-12-01 00:00:00+08', '2026-12-31 23:59:59+08', 'in_progress',
   (SELECT id FROM employee WHERE employee_code='SP12-E004'), 'sprint12_admin')
ON CONFLICT (cycle_code) DO NOTHING;

-- 4) 考核对象名册：E001（保洁员，违规者本人路径）、E003（乡镇作业中心经理）
--    E002 故意不登记为考核对象（负向用例：违规者非考核对象 → 不扣分）。
INSERT INTO hse_assessment_target (cycle_id, employee_id, employee_code, employee_name, position, status)
SELECT c.id, e.id, e.employee_code, e.name,
       CASE e.employee_code WHEN 'SP12-E003' THEN '乡镇作业中心经理' ELSE '保洁员' END,
       'pending'
FROM hse_assessment_cycle c
CROSS JOIN employee e
WHERE c.cycle_code = 'SP12-2026-12'
  AND e.employee_code IN ('SP12-E001','SP12-E003')
ON CONFLICT DO NOTHING;

-- 5) 类别上限夹具（三违管理，manager 套；max 40，与规则库默认口径一致；属考核配置，非扣分结果）
INSERT INTO hse_assessment_category_limit (category, max_deduct, target_role, deduct_target, remark)
VALUES ('三违管理', 40, 'manager', 'self', 'Sprint12 夹具：三违管理经理套类别上限')
ON CONFLICT (category, target_role) DO UPDATE SET max_deduct = EXCLUDED.max_deduct;

COMMIT;

-- 回读核对
SELECT id, cycle_code, cycle_name, status, assessment_year, assessment_month
FROM hse_assessment_cycle WHERE cycle_code = 'SP12-2026-12';
SELECT id, cycle_id, employee_id, employee_code, employee_name, position, status
FROM hse_assessment_target ORDER BY employee_id;
SELECT id, username, role, employee_id, employee_no, is_active
FROM users WHERE username IN ('sprint12_admin','sprint12_manager');
