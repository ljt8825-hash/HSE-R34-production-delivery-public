-- SPRINT11 WP-A 隔离 E2E 合成种子（仅本机隔离库 test_hse_sprint11_e2e，禁止入生产）
-- 合成账号：sprint11_admin / sprint11_manager；合成员工：管理员/经理/违章人/整改责任人。
-- 密码（全部合成，非生产）：Sprint11-Test-2026
-- bcrypt hash 由 node bcryptjs round 10 生成：
--   $2b$10$e5sz128ihUutpU7dj72DN.Y73YEO6H3FfvfuaXzocuVGjsbIPzgrW

-- 1) 合成员工（与 employee 主数据最小必要列对齐；其余列保持默认/空）
INSERT INTO employee (employee_code, name, phone, person_type)
VALUES
  ('SP11-E001', 'Sprint11 Admin',    '13811000001', 'active'),
  ('SP11-E002', 'Sprint11 Manager',   '13811000002', 'active'),
  ('SP11-E003', 'Sprint11 Violator',  '13811000003', 'active'),
  ('SP11-E004', 'Sprint11 Handler',   '13811000004', 'active')
ON CONFLICT DO NOTHING;

-- 2) 合成登录账号：admin / hse_manager
INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no, is_active, is_deleted, is_locked, failed_attempts)
SELECT 'sprint11_admin', '$2b$10$e5sz128ihUutpU7dj72DN.Y73YEO6H3FfvfuaXzocuVGjsbIPzgrW', 'Sprint11 Admin', 'admin', e.id, 'SP11-E001', true, false, false, 0
FROM employee e WHERE e.employee_code='SP11-E001'
ON CONFLICT (username) DO UPDATE SET password_hash=EXCLUDED.password_hash, is_active=true, is_locked=false, is_deleted=false, failed_attempts=0, employee_id=EXCLUDED.employee_id, employee_no=EXCLUDED.employee_no;

INSERT INTO users (username, password_hash, real_name, role, employee_id, employee_no, is_active, is_deleted, is_locked, failed_attempts)
SELECT 'sprint11_manager', '$2b$10$e5sz128ihUutpU7dj72DN.Y73YEO6H3FfvfuaXzocuVGjsbIPzgrW', 'Sprint11 Manager', 'hse_manager', e.id, 'SP11-E002', true, false, false, 0
FROM employee e WHERE e.employee_code='SP11-E002'
ON CONFLICT (username) DO UPDATE SET password_hash=EXCLUDED.password_hash, is_active=true, is_locked=false, is_deleted=false, failed_attempts=0, employee_id=EXCLUDED.employee_id, employee_no=EXCLUDED.employee_no;
