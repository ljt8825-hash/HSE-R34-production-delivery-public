-- HSE 本机隔离测试库最小合成夹具（HSE-LOCAL-TEST-ENVIRONMENT-02）
-- 用途：仅向 127.0.0.1 隔离 test_* 数据库提供确定性的本地 QA 账号/员工/网格合成数据，
-- 供既有集成测试登录与业务夹具使用。全部为虚构数据，不包含任何生产数据、真实个人信息或密钥；
-- 测试口令 Hse@2026Test 仅为本地测试账号合成口令（bcrypt cost=10 哈希）。
-- 幂等：ON CONFLICT 更新；不删除、不覆盖测试产生的其他业务数据。
-- 严禁在生产/正式库执行。

BEGIN;

-- 1. 本地 QA 账号（角色口径与 middleware/auth.js ROLE_PERMISSIONS_MAP 对齐）
INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted)
VALUES
  ('qa_admin',       '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试管理员', 'admin', '本地测试部', true, false),
  ('qa_hse',         '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试安环管理', 'hse_manager', '本地测试部', true, false),
  ('qa_prod',        '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试生产未绑定', 'production', '本地测试部', true, false),
  ('qa_group',       '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试集团只读', 'group_admin', '本地测试部', true, false),
  ('qa_town',        '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试乡镇管理', 'township_manager', '本地测试部', true, false),
  ('qa_grid',        '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试网格员', 'grid_inspector', '本地测试部', true, false),
  ('qa_viewer',      '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试只读', 'viewer', '本地测试部', true, false),
  ('qa_unknown',     '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi', '本地测试未知角色', 'unknown_role', '本地测试部', true, false)
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  real_name = EXCLUDED.real_name,
  role = EXCLUDED.role,
  is_active = true,
  is_deleted = false;

-- 2. 本地合成员工（显式 id 供既有测试引用：11759 生产执行人；6704 其他责任人；20001/20002 网格人员）
INSERT INTO public.employee (id, employee_code, name, gender, is_deleted)
VALUES
  (6704,  'LOCAL-QA-06704', '本地测试责任人乙', '男', false),
  (11759, 'LOCAL-QA-11759', '本地测试生产执行甲', '男', false),
  (20001, 'LOCAL-QA-20001', '本地测试网格人员甲', '男', false),
  (20002, 'LOCAL-QA-20002', '本地测试网格人员乙', '男', false),
  (20003, 'LOCAL-QA-20003', '本地测试乡镇负责人', '男', false)
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('public.employee', 'id'), GREATEST((SELECT MAX(id) FROM public.employee), 1), true);

-- 3b. 本地 hse_manager 账号绑定到合成组织内员工（监督角色组织归属守卫要求可解析在职组织）
UPDATE public.users SET employee_id = 6704 WHERE username = 'qa_hse';
UPDATE public.users SET employee_id = 20003 WHERE username = 'qa_town';

-- 3a. 本地合成遗留部门（department 表：供仍使用 department_id 的专项检查/隐患旧域接口在隔离库内闭环）
INSERT INTO public.department (dept_code, name, short_name, level, path, headcount, sort_order, status, is_deleted)
VALUES ('LOCAL-QA-DEPT-01', '本地测试部门', '本地测试', 1, '/本地测试部门', 0, 1, 'active', false)
ON CONFLICT (dept_code) WHERE is_deleted = false DO NOTHING;

-- 3. 本地合成组织单元与任职关系（正式新组织模型：employee_assignment + hse_org_unit + position）
INSERT INTO public.hse_org_unit (org_name, org_type, org_code, org_path, level, status, is_deleted)
VALUES ('本地测试生产作业中心', 'center', 'LOCAL-QA-ORG-01', '/本地测试/本地测试生产作业中心', 2, 'active', false)
ON CONFLICT (org_code) WHERE is_deleted = false DO NOTHING;

INSERT INTO public.employee_assignment (employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, remark, is_deleted)
SELECT e.id, u.id, p.id, true, true, 'active', DATE '2026-01-01', '本地合成测试任职', false
FROM public.employee e
JOIN public.hse_org_unit u ON u.org_code = 'LOCAL-QA-ORG-01' AND u.is_deleted = false
JOIN LATERAL (SELECT id FROM public.position WHERE is_deleted = false ORDER BY id LIMIT 1) p ON true
WHERE e.id IN (6704, 11759, 20001, 20002, 20003)
  AND NOT EXISTS (
    SELECT 1 FROM public.employee_assignment a
    WHERE a.employee_id = e.id AND a.is_current = true AND a.is_deleted = false
  );

-- 4. qa_prod_s 绑定到生产执行员工 11759；qa_prod 保持未绑定（fail-closed 用例）
INSERT INTO public.users (username, password_hash, real_name, role, department, is_active, is_deleted, employee_id)
VALUES (
  'qa_prod_s', '$2b$10$q6cc4zw2cm1SxNtAPVVnz.t5KlAlx6dfF6RVtB1gwo4FHocUmx.yi',
  '本地测试生产执行账号', 'production', '本地测试部', true, false, 11759
)
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  real_name = EXCLUDED.real_name,
  role = EXCLUDED.role,
  is_active = true,
  is_deleted = false,
  employee_id = 11759;

-- 5. 网格人员合成数据（供角色数据范围测试使用：两名未绑定账号的员工各负责 1 个有效网格）
INSERT INTO public.grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, completion_rate, risk_level, status)
SELECT 'LOCAL-QA-GRID-01', '三级', e.name, e.id, '本地测试岗位', '本地测试网格区域甲', '本地测试乡镇', '每日', 100.00, '一般', '在岗'
FROM public.employee e
WHERE e.id = 20001 AND NOT EXISTS (SELECT 1 FROM public.grid_areas g WHERE g.grid_code = 'LOCAL-QA-GRID-01');

INSERT INTO public.grid_areas (grid_code, grid_level, name, personnel_id, position, area, township, patrol_frequency, completion_rate, risk_level, status)
SELECT 'LOCAL-QA-GRID-02', '三级', e.name, e.id, '本地测试岗位', '本地测试网格区域乙', '本地测试乡镇', '每日', 100.00, '一般', '在岗'
FROM public.employee e
WHERE e.id = 20002 AND NOT EXISTS (SELECT 1 FROM public.grid_areas g WHERE g.grid_code = 'LOCAL-QA-GRID-02');

SELECT setval(pg_get_serial_sequence('public.grid_areas', 'id'), GREATEST((SELECT MAX(id) FROM public.grid_areas), 1), true);

-- 6. 合成检查计划（检查中心任务夹具依赖至少一条有效计划）
INSERT INTO public.inspection_plan
  (plan_name, plan_code, plan_type, frequency, start_date, responsible_id, is_active, approval_required, ai_analysis_enabled, is_deleted)
SELECT '本地合成检查计划', 'LOCAL-QA-PLAN-01', 'routine', 'monthly', DATE '2026-01-01', 11759, true, false, false, false
WHERE NOT EXISTS (SELECT 1 FROM public.inspection_plan WHERE plan_code = 'LOCAL-QA-PLAN-01');

COMMIT;
