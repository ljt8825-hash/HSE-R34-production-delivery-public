-- SPRINT12 WP-B 隔离 E2E 合成种子（仅本机隔离库 test_hse_sprint12_mig，禁止入生产）
-- 合成账号：sprint12_admin（role=admin），挂接新建合成员工 SP12-E001。
-- 密码（合成，非生产）：Sprint11-Test-2026
-- bcrypt hash 由 node bcryptjs round 10 生成（与 Sprint-11 WP-A 同一合成哈希）：
--   $2b$10$e5sz128ihUutpU7dj72DN.Y73YEO6H3FfvfuaXzocuVGjsbIPzgrW

-- 1) 合成员工（最小必要列；其余列保持默认/空）
INSERT INTO employee (employee_code, name, phone, person_type, employment_relation)
VALUES ('SP12-E001', 'Sprint12 Admin', '13812000001', 'active', '正式员工')
ON CONFLICT DO NOTHING;

-- 2) 合成登录账号 admin
INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no, is_active, is_deleted, is_locked, failed_attempts)
SELECT 'sprint12_admin',
       '$2b$10$e5sz128ihUutpU7dj72DN.Y73YEO6H3FfvfuaXzocuVGjsbIPzgrW',
       'Sprint12 Admin', 'admin', e.id, e.employee_code, true, false, false, 0
FROM employee e WHERE e.employee_code = 'SP12-E001'
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  is_active = true, is_locked = false, is_deleted = false, failed_attempts = 0,
  employee_id = EXCLUDED.employee_id, employee_no = EXCLUDED.employee_no;
