-- WPD11 snapshot evidence (isolated DB test_hse_sprint11_iso)
SELECT id, parent_id, org_name, org_type, org_code, level, status FROM hse_org_unit ORDER BY id;
SELECT id, username, role, employee_id, department, is_active FROM users ORDER BY id;
SELECT a.id, a.employee_id, e.name AS employee_name, a.org_unit_id, o.org_code, a.is_current, a.status
FROM employee_assignment a LEFT JOIN employee e ON e.id=a.employee_id LEFT JOIN hse_org_unit o ON o.id=a.org_unit_id ORDER BY a.id;
SELECT id, user_id, employee_id, appid, bind_status, bind_method FROM wechat_user_bindings ORDER BY id;
SELECT id, description, status, responsible_dept_id, assigned_to_employee_id, submitter_user_id, submitter_employee_id FROM hazards ORDER BY id;
