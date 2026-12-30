-- WP-C FIX02 权限未决项收口 · 隔离库种子（test_hse_fix02_wpc @ 127.0.0.1:55434）
-- 全部合成数据，前缀 WPC02 / wpc02_；可重复执行（先按标记清理）。
-- 仅在本隔离库内造测试数据，不回写迁移/代码，不连生产/5432/腾讯云。
\set ON_ERROR_STOP on

-- 模板 dump（sprint10）早于 employment_relation 列；补齐以兼容既有身份/范围 SQL（仅本隔离库夹具适配，不构成代码改动）。
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS employment_relation varchar(32) DEFAULT '正式员工';

-- 0) 清理上一轮 WPC02 种子（按依赖逆序）
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpc02_%');
DELETE FROM mobile_dispatch_tasks WHERE assigner_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%')
   OR assignee_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM grid_inspection_records WHERE submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM grid_areas WHERE personnel_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM hazards WHERE responsible_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPC02-%')
   OR submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM violation_records WHERE violator_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%')
   OR inspector_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM accidents WHERE party_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPC02-%');
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPC02-%');
DELETE FROM employee WHERE employee_code LIKE 'WPC02-%';
DELETE FROM users WHERE username LIKE 'wpc02_%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPC02-%';
DELETE FROM position WHERE position_code LIKE 'WPC02-%';

-- 1) 合成岗位（assignment.position_id 占位；dept_id 留空，不绑定 department 表）
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPC02-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPC02-POS');

-- 2) 组织树：根公司 -> 乡镇A / 乡镇B，互不相交子树
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPC02 合成公司', 'company', 'WPC02-COMPANY', '/WPC02-COMPANY/', 1, 1, 'active'
WHERE NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPC02-COMPANY');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPC02 乡镇A', 'township', 'WPC02-TOWNA', '/WPC02-COMPANY/WPC02-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPC02-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPC02-TOWNA');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPC02 乡镇B', 'township', 'WPC02-TOWNB', '/WPC02-COMPANY/WPC02-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPC02-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPC02-TOWNB');

-- 3) 员工
INSERT INTO employee (employee_code, name, person_category, phone, is_deleted) VALUES
 ('WPC02-EMP01', 'WP02 管理员',      'admin',      '13913023101', false),
 ('WPC02-EMP02', 'WP02 安环经理',   'hse',        '13913023102', false),
 ('WPC02-EMP03', 'WP02 网格巡查',   'production', '13913023103', false),
 ('WPC02-EMP04', 'WP02 乡镇A负责人','production', '13913023104', false),
 ('WPC02-EMP05', 'WP02 乡镇A员工',  'production', '13913023105', false),
 ('WPC02-EMP06', 'WP02 乡镇B负责人','production', '13913023106', false),
 ('WPC02-EMP07', 'WP02 乡镇B员工',  'production', '13913023107', false),
 ('WPC02-EMP08', 'WP02 无组织员工', 'production', '13913023108', false),
 ('WPC02-EMP09', 'WP02 离职员工',  'production', '13913023109', false),
 ('WPC02-EMP10', 'WP02 禁用账号员工','production','13913023110', false);

-- 4) 账号（合成口令 IsoTest#2026；bcrypt 哈希与 FIX01 同值）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_admin',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 管理员',     'admin',          '安环管理部', e.id, '13913023101', true
FROM employee e WHERE e.employee_code='WPC02-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_manager',     '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 安环经理',   'hse_manager',    '安环管理部', e.id, '13913023102', true
FROM employee e WHERE e.employee_code='WPC02-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_inspector',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 网格巡查',   'grid_inspector', '乡镇A',      e.id, '13913023103', true
FROM employee e WHERE e.employee_code='WPC02-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_orgA_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 乡镇A负责人','township_manager','乡镇A',      e.id, '13913023104', true
FROM employee e WHERE e.employee_code='WPC02-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_orgA_emp',   '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 乡镇A员工',  'production',     '乡镇A',      e.id, '13913023105', true
FROM employee e WHERE e.employee_code='WPC02-EMP05';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_orgB_admin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 乡镇B负责人','township_manager','乡镇B',      e.id, '13913023106', true
FROM employee e WHERE e.employee_code='WPC02-EMP06';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_orgB_emp',    '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 乡镇B员工',  'production',     '乡镇B',      e.id, '13913023107', true
FROM employee e WHERE e.employee_code='WPC02-EMP07';
-- 未绑定员工档案：employee_id 为空（EMPLOYEE_NOT_BOUND 用例）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_nobind', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 未绑定账号', 'production', '乡镇A', NULL, '13913023108', true;
-- 无组织员工：绑定档案 EMP08，但无 active/current assignment
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_noorg', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 无组织账号', 'production', '乡镇A', e.id, '13913023108', true
FROM employee e WHERE e.employee_code='WPC02-EMP08';
-- 离职员工：绑定档案 EMP09，assignment 已终止（非 current / status=terminated）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_resigned', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 离职账号', 'production', '乡镇A', e.id, '13913023109', true
FROM employee e WHERE e.employee_code='WPC02-EMP09';
-- 失效/禁用账号：is_active=false（登录/受保护接口应 403）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpc02_disabled', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP02 禁用账号', 'production', '乡镇A', e.id, '13913023110', false
FROM employee e WHERE e.employee_code='WPC02-EMP10';

-- 5) 在职组织指派
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_inspector' AND o.org_code='WPC02-TOWNA' AND p.position_code='WPC02-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_orgA_admin' AND o.org_code='WPC02-TOWNA' AND p.position_code='WPC02-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_orgA_emp' AND o.org_code='WPC02-TOWNA' AND p.position_code='WPC02-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_orgB_admin' AND o.org_code='WPC02-TOWNB' AND p.position_code='WPC02-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_orgB_emp' AND o.org_code='WPC02-TOWNB' AND p.position_code='WPC02-POS';

-- 离职员工：assignment 已终止（非 current / status=terminated）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, false, false, 'terminated', CURRENT_DATE - INTERVAL '90 days', CURRENT_DATE - INTERVAL '1 day'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpc02_resigned' AND o.org_code='WPC02-TOWNA' AND p.position_code='WPC02-POS';

-- 6) 微信 active 绑定（在职特权/普通账号；nobind/noorg/disabled 故意不绑定）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-ADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-MGR', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_manager';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-AADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_orgA_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-AEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_orgA_emp';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-BADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_orgB_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-BEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_orgB_emp';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPC02-OPENID-RES', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpc02_resigned';

-- 7) 网格成员-记录归属 fixture（own_grid 行级收敛正向验证）
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPC02-GA', 'township', 'WPC02 网格A', e.id, '网格长', '乡镇A片区', '乡镇A', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPC02-EMP05';
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPC02-GB', 'township', 'WPC02 网格B', e.id, '网格长', '乡镇B片区', '乡镇B', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPC02-EMP07';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPC02-PATROL-0001', '乡镇A片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇A', '乡镇A', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPC02-EMP05';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPC02-PATROL-0002', '乡镇B片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇B', '乡镇B', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPC02-EMP07';

-- 8) 跨组织业务归属 fixture（隐患/三违/事故），用于只读范围探针
-- 隐患：一条归属乡镇A，一条归属乡镇B
INSERT INTO hazards (no, hazard_date, township, category, level, description, responsible_dept, responsible_dept_id,
  status, submitter_employee_id, submitter_name, submitter_dept, is_deleted)
SELECT 101, CURRENT_DATE, '乡镇A', '现场隐患', '一般', 'WPC02 乡镇A 隐患', '乡镇A', ou.id,
  'discovered', e.id, e.name, '乡镇A', false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPC02-EMP05' AND ou.org_code='WPC02-TOWNA';

INSERT INTO hazards (no, hazard_date, township, category, level, description, responsible_dept, responsible_dept_id,
  status, submitter_employee_id, submitter_name, submitter_dept, is_deleted)
SELECT 102, CURRENT_DATE, '乡镇B', '现场隐患', '一般', 'WPC02 乡镇B 隐患', '乡镇B', ou.id,
  'discovered', e.id, e.name, '乡镇B', false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPC02-EMP07' AND ou.org_code='WPC02-TOWNB';

-- 三违：被检查人为乡镇B 员工，检查人为 admin（既有模板行保留）
INSERT INTO violation_records (violation_type, violation_level, description, violation_date,
  violator_name, violator_id, inspector_name, inspector_id, status, is_deleted)
SELECT '未戴安全帽', '一般', 'WPC02 乡镇B 员工三违', CURRENT_DATE,
  e.name, e.id, 'WP02 管理员', (SELECT employee_id FROM users WHERE username='wpc02_admin'), '待处理', false
FROM employee e WHERE e.employee_code='WPC02-EMP07';

-- 事故：责任部门归属乡镇B
INSERT INTO accidents (accident_date, year, month, township, description, party_dept, party_dept_id,
  personnel_id, accident_type, status, reporter_id, is_deleted)
SELECT CURRENT_DATE, EXTRACT(YEAR FROM CURRENT_DATE), EXTRACT(MONTH FROM CURRENT_DATE), '乡镇B',
  'WPC02 乡镇B 事故', '乡镇B', ou.id, e.id, '轻伤', '处理中',
  (SELECT id FROM users WHERE username='wpc02_admin'), false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPC02-EMP07' AND ou.org_code='WPC02-TOWNB';

-- 离职员工关系口径（与 active assignment 双重一致）
UPDATE public.employee SET employment_relation = '辞职' WHERE employee_code = 'WPC02-EMP09';
