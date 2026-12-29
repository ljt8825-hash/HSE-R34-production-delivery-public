-- Sprint-12 WP-E 跨组织权限与员工关联 · 隔离库种子（test_hse_sprint12_iso）
-- 全部为合成数据，标记 WPD12；可重复执行（先按标记清理）。
-- 说明：employee 表的 employment_relation 等列为当前服务端代码引用、但旧 dump 尚未包含的列；
--   本脚本仅在【本隔离库】内做最小 ALTER 以解锁只读/正向路径复测。正式 DDL/迁移归 WP-B（见 HANDOFF.txt），
--   本脚本不修改任何服务端代码，也不提交任何 DDL 到代码分支。
\set ON_ERROR_STOP on

-- 0) 清理上一轮 WPD12 种子
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpd12_%');
DELETE FROM users WHERE username LIKE 'wpd12_%';
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD12-%');
DELETE FROM employee WHERE employee_code LIKE 'WPD12-%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPD12-%';
DELETE FROM position WHERE position_code LIKE 'WPD12-%';

-- 0.1) 本隔离库最小 schema 补齐（列归属见文件头说明；不回写代码/迁移）
ALTER TABLE employee ADD COLUMN IF NOT EXISTS employment_relation varchar(40);
ALTER TABLE employee ADD COLUMN IF NOT EXISTS leave_date date;
ALTER TABLE employee ADD COLUMN IF NOT EXISTS direct_supervisor varchar(64);

-- 1) 合成岗位（employee_assignment.position_id NOT NULL 占位）
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPD12-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPD12-POS');

-- 2) 组织树：根公司 -> 乡镇A / 乡镇B（互不相交子树）
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPD12 合成公司', 'company', 'WPD12-COMPANY', '/WPD12-COMPANY/', 1, 1, 'active';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD12 乡镇A', 'township', 'WPD12-TOWNA', '/WPD12-COMPANY/WPD12-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPD12-COMPANY';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD12 乡镇B', 'township', 'WPD12-TOWNB', '/WPD12-COMPANY/WPD12-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPD12-COMPANY';

-- 3) 员工（employment_relation 置 正式员工，与服务端在职口径一致）
INSERT INTO employee (employee_code, name, person_category, phone, employment_relation, is_deleted) VALUES
 ('WPD12-EMP01', 'WP D12 管理员',     'admin',      '13900001201', '正式员工', false),
 ('WPD12-EMP02', 'WP D12 安环经理',   'hse',        '13900001202', '正式员工', false),
 ('WPD12-EMP03', 'WP D12 网格巡查',   'production', '13900001203', '正式员工', false),
 ('WPD12-EMP04', 'WP D12 乡镇A负责人','production', '13900001204', '正式员工', false),
 ('WPD12-EMP05', 'WP D12 乡镇A员工',  'production', '13900001205', '正式员工', false),
 ('WPD12-EMP06', 'WP D12 乡镇B负责人','production', '13900001206', '正式员工', false),
 ('WPD12-EMP07', 'WP D12 乡镇B员工',  'production', '13900001207', '正式员工', false),
 ('WPD12-EMP08', 'WP D12 无微信绑定', 'production', '13900001208', '正式员工', false);

-- 4) 账号（合成口令 IsoTest#2026；bcrypt 哈希沿用 Sprint-11 本机生成值）
--    角色：admin / hse_manager / grid_inspector / township_manager(乡镇负责人) / production(员工)
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_admin',       '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 管理员',     'admin',          '安环管理部', e.id, '13900001201', true
FROM employee e WHERE e.employee_code='WPD12-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_manager',      '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 安环经理',   'hse_manager',    '安环管理部', e.id, '13900001202', true
FROM employee e WHERE e.employee_code='WPD12-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_inspector',   '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 网格巡查',   'grid_inspector', '乡镇A',      e.id, '13900001203', true
FROM employee e WHERE e.employee_code='WPD12-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_orgA_admin',  '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 乡镇A负责人','township_manager','乡镇A',      e.id, '13900001204', true
FROM employee e WHERE e.employee_code='WPD12-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_orgA_emp',    '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 乡镇A员工',  'production',     '乡镇A',      e.id, '13900001205', true
FROM employee e WHERE e.employee_code='WPD12-EMP05';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_orgB_admin',  '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 乡镇B负责人','township_manager','乡镇B',      e.id, '13900001206', true
FROM employee e WHERE e.employee_code='WPD12-EMP06';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_orgB_emp',    '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 乡镇B员工',  'production',     '乡镇B',      e.id, '13900001207', true
FROM employee e WHERE e.employee_code='WPD12-EMP07';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_nobind_wx',    '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 无微信绑定', 'production',     '乡镇B',      e.id, '13900001208', true
FROM employee e WHERE e.employee_code='WPD12-EMP08';
-- 未绑定员工身份：employee_id 为空（EMPLOYEE_NOT_BOUND 用例）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd12_nobind', '$2b$10$V/T/EpsRW5NsqrCG0W53OuQHaSPmOqBUa7lsE5JI92ehUKig1XPv6', 'WP D12 未绑定账号', 'production', '乡镇A', NULL, '13900001209', true;

-- 5) 在职组织指派（身份链：users.employee_id -> employee_assignment active/current -> org_unit 子树）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_inspector' AND o.org_code='WPD12-TOWNA' AND p.position_code='WPD12-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_orgA_admin' AND o.org_code='WPD12-TOWNA' AND p.position_code='WPD12-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_orgA_emp' AND o.org_code='WPD12-TOWNA' AND p.position_code='WPD12-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_orgB_admin' AND o.org_code='WPD12-TOWNB' AND p.position_code='WPD12-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_orgB_emp' AND o.org_code='WPD12-TOWNB' AND p.position_code='WPD12-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status)
SELECT u.employee_id, o.id, p.id, true, true, 'active'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd12_nobind_wx' AND o.org_code='WPD12-TOWNB' AND p.position_code='WPD12-POS';

-- 6) 微信 active 绑定（inspector/各 orgA/orgB 账号；nobind、nobind_wx 故意不绑定）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-ADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-MGR', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_manager';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-AADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_orgA_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-AEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_orgA_emp';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-BADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_orgB_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD12-OPENID-BEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd12_orgB_emp';
