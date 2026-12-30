-- WP-B FIX03 监督角色权限与跨组织访问收口 · 隔离库种子（test_hse_fix03_wpb @ 127.0.0.1:55435）
-- 全部合成数据，前缀 WPB03 / wpb03_；可重复执行（先按标记清理）。
-- 仅在本隔离库内造测试数据，不回写迁移/代码，不连生产/5432/55432/55433/腾讯云。
\set ON_ERROR_STOP on

-- 模板 dump（sprint10）早于 employment_relation 列；补齐以兼容既有身份/范围 SQL（仅本隔离库夹具适配，不构成代码改动）。
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS employment_relation varchar(32) DEFAULT '正式员工';

-- 夹具 schema 漂移补列（仅本隔离库；生产 schema/迁移不动）：档案详情/列表引用的 roster_* 列与
-- 指派表 dept_name 在旧 dump 中缺失，补为可空以兼容既有 SELECT。
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS roster_department varchar(128);
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS roster_position varchar(128);
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS roster_work_area varchar(128);
ALTER TABLE public.employee_assignment ADD COLUMN IF NOT EXISTS dept_name varchar(128);

-- 0) 清理上一轮 WPB03 种子（按依赖逆序）
DELETE FROM wechat_user_bindings WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'wpb03_%');
DELETE FROM mobile_dispatch_tasks WHERE assigner_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%')
   OR assignee_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM grid_inspection_records WHERE submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM grid_areas WHERE personnel_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM hazards WHERE responsible_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPB03-%')
   OR submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM violation_records WHERE violator_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%')
   OR inspector_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM accidents WHERE party_dept_id IN (SELECT id FROM hse_org_unit WHERE org_code LIKE 'WPB03-%');
DELETE FROM hse_employee_relation WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM employee_assignment WHERE employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPB03-%');
DELETE FROM employee WHERE employee_code LIKE 'WPB03-%';
DELETE FROM users WHERE username LIKE 'wpb03_%';
DELETE FROM hse_org_unit WHERE org_code LIKE 'WPB03-%';
DELETE FROM position WHERE position_code LIKE 'WPB03-%';

-- 1) 合成岗位
INSERT INTO position (position_code, name, dept_id, job_category, status)
SELECT 'WPB03-POS', '隔离测试岗位', NULL, 'general', 'active'
WHERE NOT EXISTS (SELECT 1 FROM position WHERE position_code='WPB03-POS');

-- 2) 组织树：根公司 -> 乡镇A / 乡镇B，互不相交子树
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT NULL, 'WPB03 合成公司', 'company', 'WPB03-COMPANY', '/WPB03-COMPANY/', 1, 1, 'active'
WHERE NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPB03-COMPANY');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPB03 乡镇A', 'township', 'WPB03-TOWNA', '/WPB03-COMPANY/WPB03-TOWNA/', 2, 1, 'active'
FROM hse_org_unit WHERE org_code='WPB03-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPB03-TOWNA');

INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, status)
SELECT id, 'WPB03 乡镇B', 'township', 'WPB03-TOWNB', '/WPB03-COMPANY/WPB03-TOWNB/', 2, 2, 'active'
FROM hse_org_unit WHERE org_code='WPB03-COMPANY'
AND NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code='WPB03-TOWNB');

-- 3) 员工
INSERT INTO employee (employee_code, name, person_category, phone, is_deleted) VALUES
 ('WPB03-EMP01', 'WP03 管理员',       'admin',      '13913033101', false),
 ('WPB03-EMP02', 'WP03 系统管理员',  'admin',      '13913033102', false),
 ('WPB03-EMP03', 'WP03 安环经理绑定', 'hse',        '13913033103', false),
 ('WPB03-EMP04', 'WP03 安环经理未绑', 'hse',        '13913033104', false),
 ('WPB03-EMP05', 'WP03 网格巡查',    'production', '13913033105', false),
 ('WPB03-EMP06', 'WP03 乡镇A负责人', 'production', '13913033106', false),
 ('WPB03-EMP07', 'WPB03 乡镇A员工',  'production', '13913033107', false),
 ('WPB03-EMP08', 'WPB03 乡镇B负责人', 'production', '13913033108', false),
 ('WPB03-EMP09', 'WPB03 乡镇B员工',  'production', '13913033109', false),
 ('WPB03-EMP10', 'WPB03 无组织员工', 'production', '13913033110', false),
 ('WPB03-EMP11', 'WPB03 离职员工',  'production', '13913033111', false),
 ('WPB03-EMP12', 'WPB03 禁用账号',   'production', '13913033112', false);

-- 4) 账号（合成口令 [REDACTED_SYNTHETIC_TEST_VALUE]；bcrypt 哈希与 FIX01/FIX02 同值）
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_admin',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 管理员',      'admin',          '安环管理部', e.id, '13913033101', true
FROM employee e WHERE e.employee_code='WPB03-EMP01';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_sysadmin',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 系统管理员',  'system_admin',   '安环管理部', e.id, '13913033102', true
FROM employee e WHERE e.employee_code='WPB03-EMP02';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_mgr_bound',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 安环经理(绑定)', 'hse_manager', '安环管理部', e.id, '13913033103', true
FROM employee e WHERE e.employee_code='WPB03-EMP03';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_mgr_unbound','$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 安环经理(未绑)', 'hse_manager', '安环管理部', e.id, '13913033104', true
FROM employee e WHERE e.employee_code='WPB03-EMP04';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_inspector',  '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 网格巡查',    'grid_inspector', '乡镇A',      e.id, '13913033105', true
FROM employee e WHERE e.employee_code='WPB03-EMP05';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_townA',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 乡镇A负责人', 'township_manager','乡镇A',      e.id, '13913033106', true
FROM employee e WHERE e.employee_code='WPB03-EMP06';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_prodA',       '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 乡镇A员工',  'production',     '乡镇A',      e.id, '13913033107', true
FROM employee e WHERE e.employee_code='WPB03-EMP07';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_townB',      '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 乡镇B负责人', 'township_manager','乡镇B',      e.id, '13913033108', true
FROM employee e WHERE e.employee_code='WPB03-EMP08';
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_prodB',       '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 乡镇B员工',  'production',     '乡镇B',      e.id, '13913033109', true
FROM employee e WHERE e.employee_code='WPB03-EMP09';
-- 未绑定员工档案：employee_id 为空
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_nobind', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 未绑定账号', 'production', '乡镇A', NULL, '13913033110', true;
-- 无组织员工：绑定档案 EMP10，但无 active/current assignment
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_noorg', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 无组织账号', 'production', '乡镇A', e.id, '13913033110', true
FROM employee e WHERE e.employee_code='WPB03-EMP10';
-- 离职员工：绑定档案 EMP11，assignment 已终止
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_resigned', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WP03 离职账号', 'production', '乡镇A', e.id, '13913033111', true
FROM employee e WHERE e.employee_code='WPB03-EMP11';
-- 禁用账号：is_active=false
INSERT INTO users (username, password_hash, real_name, role, department, employee_id, phone, is_active)
SELECT 'wpb03_disabled', '$2b$10$ntqamqLb87u8lKnXIh0RZ.JmTch1bzUBXgdGuW3FfoY6dbGzZ/ItW', 'WPB03 禁用账号', 'production', '乡镇A', e.id, '13913033112', false
FROM employee e WHERE e.employee_code='WPB03-EMP12';

-- 5) 在职组织指派
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_mgr_bound' AND o.org_code='WPB03-TOWNA' AND p.position_code='WPB03-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_inspector' AND o.org_code='WPB03-TOWNA' AND p.position_code='WPB03-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_townA' AND o.org_code='WPB03-TOWNA' AND p.position_code='WPB03-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_prodA' AND o.org_code='WPB03-TOWNA' AND p.position_code='WPB03-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_townB' AND o.org_code='WPB03-TOWNB' AND p.position_code='WPB03-POS';

INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, true, true, 'active', CURRENT_DATE, NULL
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_prodB' AND o.org_code='WPB03-TOWNB' AND p.position_code='WPB03-POS';

-- 离职员工：assignment 已终止（非 current / status=terminated）
INSERT INTO employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, end_date)
SELECT u.employee_id, o.id, p.id, false, false, 'terminated', CURRENT_DATE - INTERVAL '90 days', CURRENT_DATE - INTERVAL '1 day'
FROM users u, hse_org_unit o, position p
WHERE u.username='wpb03_resigned' AND o.org_code='WPB03-TOWNA' AND p.position_code='WPB03-POS';

-- 5b) 夹具双表同步：隔离 dump 中 v_employee_org_full 视图读取 hse_employee_relation，
--     而身份链/其余服务读取 employee_assignment；两表并行存在属历史 schema 漂移。
--     为使视图组织归属可解析，把 employee_assignment 在职指派镜像到 hse_employee_relation。
--     （仅本隔离库夹具数据同步，不改动生产 schema / 迁移；不新增列、不删表。）
INSERT INTO hse_employee_relation (employee_id, org_unit_id, operation_unit_id, position_id,
  supervisor_id, is_current, status, start_date, end_date, is_primary, remark, is_deleted)
SELECT a.employee_id, a.org_unit_id, a.operation_unit_id, a.position_id, a.supervisor_id,
  a.is_current, a.status, a.start_date, a.end_date, a.is_primary, a.remark, a.is_deleted
FROM employee_assignment a
JOIN employee e ON e.id = a.employee_id
WHERE e.employee_code LIKE 'WPB03-%';

-- 6) 微信 active 绑定（在职特权/普通账号；nobind/noorg/disabled 故意不绑定）
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-ADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_admin';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-MGRB', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_mgr_bound';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-INS', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_inspector';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-AADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_townA';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-AEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_prodA';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-BADMIN', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_townB';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-BEMP', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_prodB';
INSERT INTO wechat_user_bindings (appid, openid, user_id, employee_id, bind_status, bind_method, bound_at, updated_at)
SELECT 'wx95fb0d2562b4e5a3', 'WPB03-OPENID-RES', u.id, u.employee_id, 'active', 'admin_manual', NOW(), NOW()
FROM users u WHERE u.username='wpb03_resigned';

-- 7) 网格成员-记录归属 fixture（own_grid 行级收敛正向验证）
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPB03-GA', 'township', 'WPB03 网格A', e.id, '网格长', '乡镇A片区', '乡镇A', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPB03-EMP07';
INSERT INTO grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, status, is_deleted)
SELECT 'WPB03-GB', 'township', 'WPB03 网格B', e.id, '网格长', '乡镇B片区', '乡镇B', '每日', '在岗', false
FROM employee e WHERE e.employee_code='WPB03-EMP09';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPB03-PATROL-0001', '乡镇A片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇A', '乡镇A', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPB03-EMP07';

INSERT INTO grid_inspection_records (client_request_id, area_team, inspection_date, personnel_name, grid_level, report_status,
  grid_id, submitter_user_id, submitter_employee_id, submitter_name, town, department, status, deleted_at)
SELECT 'WPB03-PATROL-0002', '乡镇B片区', CURRENT_DATE, e.name, 'township', 'submitted',
  ga.id, u.id, e.id, e.name, '乡镇B', '乡镇B', 'submitted', NULL
FROM employee e JOIN users u ON u.employee_id=e.id JOIN grid_areas ga ON ga.personnel_id=e.id
WHERE e.employee_code='WPB03-EMP09';

-- 8) 跨组织业务归属 fixture（隐患/三违/事故），用于只读范围探针
-- 隐患：一条归属乡镇A，一条归属乡镇B
INSERT INTO hazards (no, hazard_date, township, category, level, description, responsible_dept, responsible_dept_id,
  status, submitter_employee_id, submitter_name, submitter_dept, is_deleted)
SELECT 201, CURRENT_DATE, '乡镇A', '现场隐患', '一般', 'WPB03 乡镇A 隐患', '乡镇A', ou.id,
  'discovered', e.id, e.name, '乡镇A', false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPB03-EMP07' AND ou.org_code='WPB03-TOWNA';

INSERT INTO hazards (no, hazard_date, township, category, level, description, responsible_dept, responsible_dept_id,
  status, submitter_employee_id, submitter_name, submitter_dept, is_deleted)
SELECT 202, CURRENT_DATE, '乡镇B', '现场隐患', '一般', 'WPB03 乡镇B 隐患', '乡镇B', ou.id,
  'discovered', e.id, e.name, '乡镇B', false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPB03-EMP09' AND ou.org_code='WPB03-TOWNB';

-- 三违：被检查人为乡镇B 员工，检查人为 admin
INSERT INTO violation_records (violation_type, violation_level, description, violation_date,
  violator_name, violator_id, inspector_name, inspector_id, status, is_deleted)
SELECT '未戴安全帽', '一般', 'WPB03 乡镇B 员工三违', CURRENT_DATE,
  e.name, e.id, 'WP03 管理员', (SELECT employee_id FROM users WHERE username='wpb03_admin'), '待处理', false
FROM employee e WHERE e.employee_code='WPB03-EMP09';

-- 事故：责任部门归属乡镇B
INSERT INTO accidents (accident_date, year, month, township, description, party_dept, party_dept_id,
  personnel_id, accident_type, status, reporter_id, is_deleted)
SELECT CURRENT_DATE, EXTRACT(YEAR FROM CURRENT_DATE), EXTRACT(MONTH FROM CURRENT_DATE), '乡镇B',
  'WPB03 乡镇B 事故', '乡镇B', ou.id, e.id, '轻伤', '处理中',
  (SELECT id FROM users WHERE username='wpb03_admin'), false
FROM employee e, hse_org_unit ou WHERE e.employee_code='WPB03-EMP09' AND ou.org_code='WPB03-TOWNB';

UPDATE public.employee SET employment_relation = '辞职' WHERE employee_code = 'WPB03-EMP11';
