-- Sprint-11 WP-D 合成种子（隔离库 test_hse_sprint11_iso）
-- 仅使用合成数据；标记 WPD11。可重复执行（先按标记清理）。
\set ON_ERROR_STOP on

-- 0) 清理上一轮 WPD11 种子（绑定 -> 用户 -> 员工 -> 指派 -> 组织 -> 岗位）
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpd11_%');
DELETE FROM users WHERE username LIKE 'wpd11_%';
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD11-%');
DELETE FROM employee WHERE employee_code LIKE 'WPD11-%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPD11-%';
DELETE FROM position WHERE position_code LIKE 'WPD11-%';

-- 1) 合成岗位（指派 position_id NOT NULL 占位）
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPD11-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPD11-POS');

-- 2) 组织树：根公司 -> 乡镇A -> 乡镇B（不同乡镇，互不相交子树）
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPD11 合成公司', 'company', 'WPD11-COMPANY', '/WPD11-COMPANY/', 1, 1, 'active';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD11 乡镇A', 'township', 'WPD11-TOWNA', '/WPD11-COMPANY/WPD11-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPD11-COMPANY';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD11 乡镇B', 'township', 'WPD11-TOWNB', '/WPD11-COMPANY/WPD11-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPD11-COMPANY';

-- 3) 员工
INSERT INTO employee (employee_code, name, person_category, phone, is_deleted) VALUES
 ('WPD11-EMP01', 'WP D11 管理员',    'admin',     '13900000001', false),
 ('WPD11-EMP02', 'WP D11 安环经理', 'hse',       '13900000002', false),
 ('WPD11-EMP03', 'WP D11 网格巡查', 'production','13900000003', false),
 ('WPD11-EMP04', 'WP D11 乡镇A员工','production','13900000004', false),
 ('WPD11-EMP05', 'WP D11 乡镇B员工', 'production','13900000005', false);

-- 4) 账号（密码统一为合成口令 IsoTest#2026；bcrypt 哈希由本机 bcryptjs 生成）
-- 注意：哈希含 $ 字符，直接作为 SQL 字符串字面量，避免 psql \set 参数化把 $ 当占位符。
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_admin',    '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 管理员',    'admin',        '安全管理部', e.id, '13900000001', true
FROM employee e WHERE e.employee_code='WPD11-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_manager',  '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 安环经理',  'hse_manager',  '安全管理部', e.id, '13900000002', true
FROM employee e WHERE e.employee_code='WPD11-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_inspector','$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 网格巡查',  'grid_inspector','乡镇A',      e.id, '13900000003', true
FROM employee e WHERE e.employee_code='WPD11-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_orgA',      '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 乡镇A员工', 'production',   '乡镇A',      e.id, '13900000004', true
FROM employee e WHERE e.employee_code='WPD11-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_orgB',      '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 乡镇B员工', 'production',   '乡镇B',      e.id, '13900000005', true
FROM employee e WHERE e.employee_code='WPD11-EMP05';
-- 未绑定员工身份：employee_id 为空（用于 EMPLOYEE_NOT_BOUND 用例）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd11_nobind', '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D11 未绑定账号', 'production', '乡镇A', NULL, '13900000006', true;

-- 5) 在职组织指派（scope 身份链：users.employee_id -> employee_assignment active/current -> org_unit 子树）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, employee e, hse_org_unit o, position p
WHERE u.username='wpd11_inspector' AND e.id=u.employee_id AND o.org_code='WPD11-TOWNA' AND p.position_code='WPD11-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd11_orgA' AND o.org_code='WPD11-TOWNA' AND p.position_code='WPD11-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd11_orgB' AND o.org_code='WPD11-TOWNB' AND p.position_code='WPD11-POS';

-- 6) 微信绑定（供移动 v1 身份链；inspector/orgA/orgB 各 active 一条，nobind 故意不绑定）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD11-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd11_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD11-OPENID-A', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd11_orgA';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD11-OPENID-B', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd11_orgB';
