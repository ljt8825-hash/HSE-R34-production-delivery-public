-- Sprint-12 WP-E DB 快照（基线 + 回读）。执行：psql -f 本文件
\echo '=== 账号 / 员工 / 组织绑定 ==='
SELECT u.id, u.username, u.role, u.employee_id, u.department,
       (SELECT org_unit_id FROM employee_assignment ea WHERE ea.employee_id=u.employee_id AND ea.is_current AND ea.status='active' LIMIT 1) AS org_id,
       (SELECT count(*) FROM wechat_user_bindings b WHERE b.user_id=u.id AND b.bind_status='active') AS wx_active
FROM users u ORDER BY u.id;

\echo '=== 隐患现状（id/status/归属/指派/复核）==='
SELECT id, status, responsible_dept_id, submitter_employee_id, assigned_to_employee_id,
       assigned_by_employee_id, reviewer_employee_id, review_result, fixer, verify_user, description
FROM hazards ORDER BY id;

\echo '=== 巡查记录 ==='
SELECT id, status, town, area_team, submitter_employee_id, violation_behavior FROM grid_inspection_records ORDER BY id;

\echo '=== 移动派发任务 ==='
SELECT id, record_type, record_id, assigner_employee_id, assignee_employee_id, assignee_name, status FROM mobile_dispatch_tasks ORDER BY id;
