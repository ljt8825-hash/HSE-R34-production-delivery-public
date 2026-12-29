-- Sprint-12 WP-E 隔离库【测试期 schema 补齐】（仅作用于 test_hse_sprint12_iso，不回写代码/迁移）
-- 背景：候选 dump 早于当前服务端代码引用的部分 employee/menus 列；正式 DDL/迁移归 WP-B（见 HANDOFF.txt）。
-- 下列 ALTER 仅为本隔离库解锁只读/正向路径复测，生产库与其它隔离库不受影响。
\set ON_ERROR_STOP on

-- employee.department：服务端 resolveAssignee / 部门归集读取该列（prod schema 由迁移保证）
ALTER TABLE employee ADD COLUMN IF NOT EXISTS department varchar(100);

-- 回填：合成账号部门来自 users.department
UPDATE employee e SET department = u.department
FROM users u WHERE u.employee_id = e.id AND u.department IS NOT NULL;

-- 复核：列出 employee 现有列
SELECT column_name, data_type FROM information_schema.columns
WHERE table_name='employee' AND column_name IN ('department','employment_relation','leave_date','direct_supervisor')
ORDER BY column_name;
