-- WP-D FIX01 权限缺口收口 · 隔离库种子（test_hse_fix01_perm @ 127.0.0.1:55432）
-- 全部合成数据，前缀 WPD01 / wpd01_；可重复执行（先按标记清理）。
-- 仅在本隔离库内造测试数据，不回写迁移/代码，不连生产/5432/腾讯云。
\set ON_ERROR_STOP on

-- 模板 dump（sprint10）早于 employment_relation 列；补齐以兼容现有 SQL（仅本隔离库，测试夹具适配）。
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS employment_relation varchar(32) DEFAULT '正式员工';

-- 0) 清理上一轮 WPD01 种子（按依赖逆序）
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpd01_%');
DELETE FROM mobile_dispatch_tasks WHERE assigner_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%')
   OR assignee_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM grid_inspection_records WHERE submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM grid_areas WHERE personnel_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM hazards WHERE responsible_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPD01-%')
   OR submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM violation_records WHERE violator_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%')
   OR inspector_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM accidents WHERE party_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPD01-%');
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD01-%');
DELETE FROM employee WHERE employee_code LIKE 'WPD01-%';
DELETE FROM users WHERE username LIKE 'wpd01_%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPD01-%';
DELETE FROM position WHERE position_code LIKE 'WPD01-%';

-- 1) 合成岗位（assignment.position_id 占位）
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPD01-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPD01-POS');

-- 2) 组织树：根公司 -> 乡镇A / 乡镇B，互不相交子树
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPD01 合成公司', 'company', 'WPD01-COMPANY', '/WPD01-COMPANY/', 1, 1, 'active'
WHERE NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPD01-COMPANY');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD01 乡镇A', 'township', 'WPD01-TOWNA', '/WPD01-COMPANY/WPD01-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPD01-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPD01-TOWNA');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD01 乡镇B', 'township', 'WPD01-TOWNB', '/WPD01-COMPANY/WPD01-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPD01-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPD01-TOWNB');

-- 3) 员工（在职：EMP01 admin, EMP02 manager, EMP03 inspector(A), EMP04 orgA负责人, EMP05 orgA员工,
--    EMP06 orgB负责人, EMP07 orgB员工；EMP08 无组织；EMP09 离职；EMP10 禁用账号绑定员工）
INSERT INTO employee (employee_code, name, person_category, phone, is_deleted) VALUES
 ('WPD01-EMP01', 'WP01 管理员',     'admin',      '13913013101', false),
 ('WPD01-EMP02', 'WP01 安环经理',   'hse',        '13913013102', false),
 ('WPD01-EMP03', 'WP01 网格巡查',   'production', '13913013103', false),
 ('WPD01-EMP04', 'WP01 乡镇A负责人','production', '13913013104', false),
 ('WPD01-EMP05', 'WP01 乡镇A员工',  'production', '13913013105', false),
 ('WPD01-EMP06', 'WP01 乡镇B负责人','production', '13913013106', false),
 ('WPD01-EMP07', 'WP01 乡镇B员工',  'production', '13913013107', false),
 ('WPD01-EMP08', 'WP01 无组织员工', 'production', '13913013108', false),
 ('WPD01-EMP09', 'WP01 离职员工',   'production', '13913013109', false),
 ('WPD01-EMP10', 'WP01 禁用账号员工','production', '13913013110', false);

-- 4) 账号（合成口令 IsoTest#2026；bcrypt 哈希与 WP-E 同值）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_admin',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 管理员',     'admin',          '安环管理部', e.id, '13913013101', true
FROM employee e WHERE e.employee_code='WPD01-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_manager',     '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 安环经理',   'hse_manager',    '安环管理部', e.id, '13913013102', true
FROM employee e WHERE e.employee_code='WPD01-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_inspector',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 网格巡查',   'grid_inspector', '乡镇A',      e.id, '13913013103', true
FROM employee e WHERE e.employee_code='WPD01-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_orgA_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 乡镇A负责人','township_manager','乡镇A',      e.id, '13913013104', true
FROM employee e WHERE e.employee_code='WPD01-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_orgA_emp',   '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 乡镇A员工',  'production',     '乡镇A',      e.id, '13913013105', true
FROM employee e WHERE e.employee_code='WPD01-EMP05';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_orgB_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 乡镇B负责人','township_manager','乡镇B',      e.id, '13913013106', true
FROM employee e WHERE e.employee_code='WPD01-EMP06';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_orgB_emp',    '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 乡镇B员工',  'production',     '乡镇B',      e.id, '13913013107', true
FROM employee e WHERE e.employee_code='WPD01-EMP07';
-- 未绑定员工档案：employee_id 为空（EMPLOYEE_NOT_BOUND 用例）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_nobind', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 未绑定账号', 'production', '乡镇A', NULL, '13913013108', true;
-- 无组织员工：绑定档案 EMP08，但无 active/current assignment
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_noorg', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 无组织账号', 'production', '乡镇A', e.id, '13913013108', true
FROM employee e WHERE e.employee_code='WPD01-EMP08';
-- 离职员工：绑定档案 EMP09，assignment 已终止（非 current / status=terminated）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_resigned', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 离职账号', 'production', '乡镇A', e.id, '13913013109', true
FROM employee e WHERE e.employee_code='WPD01-EMP09';
-- 失效/禁用账号：is_active=false（登录/受保护接口应 403）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd01_disabled', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP01 禁用账号', 'production', '乡镇A', e.id, '13913013110', false
FROM employee e WHERE e.employee_code='WPD01-EMP10';

-- 5) 在职组织指派
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_inspector' AND o.org_code='WPD01-TOWNA' AND p.position_code='WPD01-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_orgA_admin' AND o.org_code='WPD01-TOWNA' AND p.position_code='WPD01-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_orgA_emp' AND o.org_code='WPD01-TOWNA' AND p.position_code='WPD01-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_orgB_admin' AND o.org_code='WPD01-TOWNB' AND p.position_code='WPD01-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_orgB_emp' AND o.org_code='WPD01-TOWNB' AND p.position_code='WPD01-POS';

-- 离职员工：assignment 已终止（非 current / status=terminated）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, false, false, 'terminated', CURRENT_DATE - INTERVAL '90 days', CURRENT_DATE - INTERVAL '1 day'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd01_resigned' AND o.org_code='WPD01-TOWNA' AND p.position_code='WPD01-POS';

-- 6) 微信 active 绑定（在职特权/普通账号；nobind/noorg/disabled 故意不绑定）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-ADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-MGR', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_manager';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-AADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_orgA_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-AEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_orgA_emp';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-BADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_orgB_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-BEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_orgB_emp';
-- 离职员工也绑定微信（区分「身份链通过但组织范围被拒」与「未绑定」两类边界）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD01-OPENID-RES', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd01_resigned';

-- 7) 网格成员-记录归属 fixture（own_grid 行级收敛正向验证）
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPD01-GA', 'township', 'WPD01 网格A', e.id, '网格长', '乡镇A片区', '乡镇A', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPD01-EMP05';
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPD01-GB', 'township', 'WPD01 网格B', e.id, '网格长', '乡镇B片区', '乡镇B', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPD01-EMP07';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPD01-PATROL-0001', '乡镇A片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇A', '乡镇A', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPD01-EMP05';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPD01-PATROL-0002', '乡镇B片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇B', '乡镇B', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPD01-EMP07';

-- 离职员工关系口径（与 active assignment 双重一致）
UPDATE public.employee SET employment_relation = '辞职' WHERE employee_code = 'WPD01-EMP09';
