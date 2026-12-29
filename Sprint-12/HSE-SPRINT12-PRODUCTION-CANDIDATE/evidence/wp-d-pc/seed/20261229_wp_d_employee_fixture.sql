-- =============================================================================
-- Sprint-12 WP-D-PC 隔离库合成夹具（FIXTURE，非代码、非迁移改动）
-- 适用库：test_hse_sprint12_pc @ 127.0.0.1:55432（仅本隔离库，禁止入生产 / 其他库）
-- 目的：隔离 dump 中员工 1/2 无当前组织分配，导致
--   ① /api/hse/employee/employees/selector 过滤 is_current=true 返回空；
--   ② verifyExplicitEmployeeId（v_employee_current）核验不到员工。
-- 本夹具补齐最小组织单元 + 岗位 + 两份员工当前组织分配（hse_employee_relation /
-- employee_assignment 两个视图分别依赖的表），使三违整改可选择处理人员并通过身份核验。
-- 幂等：按 org_code / position_code 先查后插；重复执行不产生重复行。
-- 说明：不回填业务评分/扣分；不改动 BASE 身份表主键/唯一约束/权限/RLS。
-- =============================================================================

BEGIN;

-- 1) 最小组织单元（部门级）
INSERT INTO hse_org_unit (parent_id, org_name, org_type, org_code, org_path, level, sort_order, headcount, status, description, manager_id)
SELECT NULL, 'WP-D 测试部门', 'department', 'WP-D-FIX-ORG', '/WP-D-FIX-ORG', 1, 0, 2, 'active', 'Sprint-12 WP-D 隔离 E2E 合成夹具', NULL
WHERE NOT EXISTS (SELECT 1 FROM hse_org_unit WHERE org_code = 'WP-D-FIX-ORG' AND is_deleted = false);

-- 2) 最小岗位（dept_id 留空：department 隔离库为空，避免引入无关部门行）
INSERT INTO "position" (position_code, name, dept_id, job_category, is_special_post, is_safety_critical, safety_duties, sort_order, status, risk_level)
SELECT 'WP-D-FIX-POS', '管理人员', NULL, 'management', false, false, 'WP-D 夹具岗位', 0, 'active', 'medium'
WHERE NOT EXISTS (SELECT 1 FROM "position" WHERE position_code = 'WP-D-FIX-POS' AND is_deleted = false);

-- 3) hse_employee_relation（v_employee_org_full 依赖；员工公共选择器来源）
INSERT INTO hse_employee_relation (employee_id, org_unit_id, operation_unit_id, position_id, supervisor_id, is_current, status, start_date, end_date, is_primary, remark, created_by, created_at, updated_at, is_deleted)
SELECT e.id, ou.id, NULL, p.id, NULL, true, 'active', CURRENT_DATE, NULL, true, 'WP-D 隔离夹具：当前主组织分配', 'wp-d-fixture', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, false
FROM employee e
CROSS JOIN hse_org_unit ou
CROSS JOIN "position" p
WHERE ou.org_code = 'WP-D-FIX-ORG' AND p.position_code = 'WP-D-FIX-POS'
  AND e.id IN (1, 2) AND e.is_deleted = false
  AND NOT EXISTS (
    SELECT 1 FROM hse_employee_relation er
    WHERE er.employee_id = e.id AND er.is_current = true AND er.is_primary = true AND er.is_deleted = false
  );

-- 4) employee_assignment（v_employee_current 依赖；显式员工身份核验来源）
INSERT INTO employee_assignment (employee_id, org_unit_id, operation_unit_id, position_id, supervisor_id, is_primary, is_current, status, start_date, end_date, remark, created_by, updated_by, created_at, updated_at, is_deleted)
SELECT e.id, ou.id, NULL, p.id, NULL, true, true, 'active', CURRENT_DATE, NULL, 'WP-D 隔离夹具：当前主组织分配', 'wp-d-fixture', 'wp-d-fixture', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, false
FROM employee e
CROSS JOIN hse_org_unit ou
CROSS JOIN "position" p
WHERE ou.org_code = 'WP-D-FIX-ORG' AND p.position_code = 'WP-D-FIX-POS'
  AND e.id IN (1, 2) AND e.is_deleted = false
  AND NOT EXISTS (
    SELECT 1 FROM employee_assignment a
    WHERE a.employee_id = e.id AND a.is_current = true AND a.is_primary = true AND a.is_deleted = false
  );

COMMIT;

-- 核验（人工/脚本可复跑）：
-- SELECT employee_id, name, org_name, position_name, is_current FROM v_employee_org_full WHERE employee_id IN (1,2);
-- SELECT employee_id, name, org_name, position_name FROM v_employee_current WHERE employee_id IN (1,2);
