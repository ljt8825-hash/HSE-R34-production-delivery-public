-- Sprint-12 WP-E 统计聚合核对：DB 按组织/状态聚合，与 API stats 对照
\echo '=== 隐患按 responsible_dept_id 聚合 ==='
SELECT responsible_dept_id, count(*) AS total,
       count(*) FILTER (WHERE status IN ('discovered','待整改','未完成','processing')) AS open_cnt,
       count(*) FILTER (WHERE status IN ('已闭环','closed','pass')) AS closed_cnt
FROM hazards WHERE is_deleted = false
GROUP BY responsible_dept_id ORDER BY responsible_dept_id NULLS FIRST;

\echo '=== 隐患明细（归属/状态/指派）==='
SELECT id, status, responsible_dept_id, submitter_employee_id, assigned_to_employee_id, review_result, description
FROM hazards WHERE is_deleted = false ORDER BY id;

\echo '=== 账号-员工-组织-微信绑定关系 ==='
SELECT u.id, u.username, u.role, u.employee_id, e.name AS emp_name,
       ea.org_unit_id, ou.org_name,
       (SELECT count(*) FROM wechat_user_bindings b WHERE b.user_id=u.id AND b.bind_status='active') AS wx_active
FROM users u
LEFT JOIN employee e ON e.id = u.employee_id
LEFT JOIN employee_assignment ea ON ea.employee_id=u.employee_id AND ea.is_current AND ea.status='active'
LEFT JOIN hse_org_unit ou ON ou.id = ea.org_unit_id
ORDER BY u.id;
