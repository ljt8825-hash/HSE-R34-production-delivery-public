-- Sprint-13 WP-E 组织隔离/RBAC 审计 · 隔离库种子（test_hse_sprint13_iso）
-- 全部合成数据，前缀 WPD13；可重复执行（先按标记清理）。
-- 基线：WP-B mig_v2_after dump（176 表），本脚本仅在本隔离库内造测试数据，不回写迁移/代码。
\set ON_ERROR_STOP on

-- 0) 清理上一轮 WPD13 种子（按依赖逆序）
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpd13_%');
DELETE FROM mobile_dispatch_tasks WHERE assigner_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%')
   OR assignee_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM grid_inspection_records WHERE submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM grid_areas WHERE personnel_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM hazards WHERE responsible_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPD13-%')
   OR submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM violation_records WHERE violator_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%')
   OR inspector_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM accidents WHERE party_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPD13-%');
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM employee WHERE employee_code LIKE 'WPD13-%';
DELETE FROM users WHERE username LIKE 'wpd13_%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPD13-%';
DELETE FROM position WHERE position_code LIKE 'WPD13-%';

-- 1) 合成岗位（assignment.position_id 占位）
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPD13-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPD13-POS');

-- 2) 组织树：根公司 -> 乡镇A(20) / 乡镇B(21)，互不相交子树
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPD13 合成公司', 'company', 'WPD13-COMPANY', '/WPD13-COMPANY/', 1, 1, 'active';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD13 乡镇A', 'township', 'WPD13-TOWNA', '/WPD13-COMPANY/WPD13-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPD13-COMPANY';

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPD13 乡镇B', 'township', 'WPD13-TOWNB', '/WPD13-COMPANY/WPD13-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPD13-COMPANY';

-- 3) 员工
-- 在职：EMP01 admin(安环), EMP02 manager(安环), EMP03 inspector(A), EMP04 orgA负责人(A), EMP05 orgA员工(A), EMP06 orgB负责人(B), EMP07 orgB员工(B)
-- 特殊：EMP08 无组织归属（绑定档案但无 active assignment）；EMP09 离职（assignment 终止/employment_relation=离职）；EMP10 禁用账号绑定员工
INSERT INTO employee (employee_code, name, person_category, phone, employment_relation, leave_date, is_deleted) VALUES
 ('WPD13-EMP01', 'WP13 管理员',     'admin',      '13913013001', '正式员工', NULL, false),
 ('WPD13-EMP02', 'WP13 安环经理',   'hse',        '13913013002', '正式员工', NULL, false),
 ('WPD13-EMP03', 'WP13 网格巡查',   'production', '13913013003', '正式员工', NULL, false),
 ('WPD13-EMP04', 'WP13 乡镇A负责人','production', '13913013004', '正式员工', NULL, false),
 ('WPD13-EMP05', 'WP13 乡镇A员工',  'production', '13913013005', '正式员工', NULL, false),
 ('WPD13-EMP06', 'WP13 乡镇B负责人','production', '13913013006', '正式员工', NULL, false),
 ('WPD13-EMP07', 'WP13 乡镇B员工',  'production', '13913013007', '正式员工', NULL, false),
 ('WPD13-EMP08', 'WP13 无组织员工', 'production', '13913013008', '正式员工', NULL, false),
 ('WPD13-EMP09', 'WP13 离职员工',   'production', '13913013009', '离职',     CURRENT_DATE, false),
 ('WPD13-EMP10', 'WP13 禁用账号员工','production', '13913013010', '正式员工', NULL, false);

-- 4) 账号（合成口令 IsoTest#2026；bcrypt 哈希）
-- 角色：admin / hse_manager / grid_inspector / township_manager / production
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_admin',       '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 管理员',     'admin',          '安环管理部', e.id, '13913013001', true
FROM employee e WHERE e.employee_code='WPD13-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_manager',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 安环经理',   'hse_manager',    '安环管理部', e.id, '13913013002', true
FROM employee e WHERE e.employee_code='WPD13-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_inspector',    '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 网格巡查',   'grid_inspector', '乡镇A',      e.id, '13913013003', true
FROM employee e WHERE e.employee_code='WPD13-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_orgA_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 乡镇A负责人','township_manager','乡镇A',      e.id, '13913013004', true
FROM employee e WHERE e.employee_code='WPD13-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_orgA_emp',    '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 乡镇A员工',  'production',     '乡镇A',      e.id, '13913013005', true
FROM employee e WHERE e.employee_code='WPD13-EMP05';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_orgB_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 乡镇B负责人','township_manager','乡镇B',      e.id, '13913013006', true
FROM employee e WHERE e.employee_code='WPD13-EMP06';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_orgB_emp',    '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 乡镇B员工',  'production',     '乡镇B',      e.id, '13913013007', true
FROM employee e WHERE e.employee_code='WPD13-EMP07';
-- 未绑定员工档案：employee_id 为空（EMPLOYEE_NOT_BOUND 用例）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_nobind', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 未绑定账号', 'production', '乡镇A', NULL, '13913013008', true;
-- 无组织员工：绑定档案 EMP08，但无 active/current assignment
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_noorg', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 无组织账号', 'production', '乡镇A', e.id, '13913013008', true
FROM employee e WHERE e.employee_code='WPD13-EMP08';
-- 离职员工：绑定档案 EMP09，assignment 终止（is_current=false / status=terminated）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_resigned', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 离职账号', 'production', '乡镇A', e.id, '13913013009', true
FROM employee e WHERE e.employee_code='WPD13-EMP09';
-- 失效/禁用账号：is_active=false（登录/受保护接口应 403）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpd13_disabled', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP13 禁用账号', 'production', '乡镇A', e.id, '13913013010', false
FROM employee e WHERE e.employee_code='WPD13-EMP10';

-- 5) 在职组织指派（身份链 users.employee_id -> employee_assignment active/current -> org_unit）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_inspector' AND o.org_code='WPD13-TOWNA' AND p.position_code='WPD13-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_orgA_admin' AND o.org_code='WPD13-TOWNA' AND p.position_code='WPD13-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_orgA_emp' AND o.org_code='WPD13-TOWNA' AND p.position_code='WPD13-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_orgB_admin' AND o.org_code='WPD13-TOWNB' AND p.position_code='WPD13-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_orgB_emp' AND o.org_code='WPD13-TOWNB' AND p.position_code='WPD13-POS';

-- 离职员工：assignment 已终止（非 current / status=terminated，结束日已过）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, false, false, 'terminated', CURRENT_DATE - INTERVAL '90 days', CURRENT_DATE - INTERVAL '1 day'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpd13_resigned' AND o.org_code='WPD13-TOWNA' AND p.position_code='WPD13-POS';

-- 6) 微信 active 绑定（在职特权/普通账号；nobind/noorg/resigned 按用例区分）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-ADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-MGR', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_manager';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-AADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_orgA_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-AEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_orgA_emp';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-BADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_orgB_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-BEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_orgB_emp';
-- 离职员工也绑定微信（用于区分「身份链通过但组织范围被拒」与「未绑定」两类边界）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPD13-OPENID-RES', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpd13_resigned';
-- 注意：wpd13_nobind（员工档案未绑）、wpd13_noorg（无组织）、wpd13_disabled 故意不绑定微信。

-- 7) 网格成员-记录归属 fixture（own_grid 行级收敛正向验证）
-- 网格 A：负责人 EMP05(orgA_emp)；网格 B：负责人 EMP07(orgB_emp)
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPD13-GA', 'township', 'WPD13 网格A', e.id, '网格长', '乡镇A片区', '乡镇A', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPD13-EMP05';
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPD13-GB', 'township', 'WPD13 网格B', e.id, '网格长', '乡镇B片区', '乡镇B', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPD13-EMP07';

-- 巡查记录：g1 归属网格A（orgA_emp 提交），g2 归属网格B（orgB_emp 提交）
INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPD13-PATROL-0001', '乡镇A片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇A', '乡镇A', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPD13-EMP05';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPD13-PATROL-0002', '乡镇B片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇B', '乡镇B', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPD13-EMP07';
