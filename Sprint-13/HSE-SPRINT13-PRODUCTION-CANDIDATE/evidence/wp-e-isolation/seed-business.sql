-- Sprint-13 WP-E 业务记录种子（隐患/事故/三违），按组织隔离 + 混合状态词表
-- 关联：orgA=23, orgB=24；EMP15 inspector(A) 16 orgA_admin 17 orgA_emp 18 orgB_admin 19 orgB_emp
\set ON_ERROR_STOP on

-- 清理 WPD13 业务记录
DELETE FROM hazards WHERE client_request_id LIKE 'WPD13-HAZ-%' OR submitter_employee_id IN (SELECT id FROM employee WHERE employee_code LIKE 'WPD13-%');
DELETE FROM accidents WHERE accident_no LIKE 'WPD13-AC-%';
DELETE FROM violation_records WHERE id IN (SELECT id FROM violation_records WHERE remark LIKE 'WPD13-%');

-- 隐患：组织 A（规范状态 discovered / pending_review）
INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '乡镇A', '未佩戴劳保', '一般隐患', 'WPD13 乡镇A 隐患 A1（discovered 规范态）', '乡镇A 点位1', 'discovered',
  23, 16, 17, 'WP13 乡镇A员工', '乡镇A', 'WP13 乡镇A员工', '小程序上报', 'WPD13-HAZ-A1', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-A1');

INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '乡镇A', '违规作业', '一般隐患', 'WPD13 乡镇A 隐患 A2（pending_review 规范态）', '乡镇A 点位2', 'pending_review',
  23, 16, 17, 'WP13 乡镇A员工', '乡镇A', 'WP13 乡镇A员工', 'PC 登记', 'WPD13-HAZ-A2', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-A2');

-- 隐患：组织 B（规范 discovered + 移动 legacy 待整改/待验收）
INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '乡镇B', '未佩戴劳保', '一般隐患', 'WPD13 乡镇B 隐患 B1（discovered 规范态）', '乡镇B 点位1', 'discovered',
  24, 18, 19, 'WP13 乡镇B员工', '乡镇B', 'WP13 乡镇B员工', 'PC 登记', 'WPD13-HAZ-B1', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-B1');

INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '乡镇B', '违规作业', '一般隐患', 'WPD13 乡镇B 隐患 B2（legacy 待整改）', '乡镇B 点位2', '待整改',
  24, 18, 19, 'WP13 乡镇B员工', '乡镇B', 'WP13 乡镇B员工', '小程序上报', 'WPD13-HAZ-B2', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-B2');

INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '乡镇B', '违章指挥', '一般隐患', 'WPD13 乡镇B 隐患 B3（legacy 待验收）', '乡镇B 点位3', '待验收',
  24, 18, 19, 'WP13 乡镇B员工', '乡镇B', 'WP13 乡镇B员工', '小程序上报', 'WPD13-HAZ-B3', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-B3');

-- 隐患：归属为空（不可归属，production fail-closed 不可见）
INSERT INTO hazards (hazard_date, township, category, level, description, location, status,
  responsible_dept_id, submitter_employee_id, submitter_name, submitter_dept,
  checker, source, client_request_id, risk_level, ai_fill, rectify_photos, is_deleted)
SELECT CURRENT_DATE, '', '其他', '一般隐患', 'WPD13 无归属隐患 X（responsible_dept_id 为空）', '未知点位', 'discovered',
  NULL, NULL, 'Sprint10 Admin', '', 'Sprint10 Admin', 'PC 登记', 'WPD13-HAZ-X', '一般', '{}', '[]', false
WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE client_request_id='WPD13-HAZ-X');

-- 事故：组织 A / B
INSERT INTO accidents (accident_no, accident_date, township, location, description, level, status,
  party_dept_id, party_dept, reporter_id, is_deleted, casualties, injuries)
SELECT 'WPD13-AC-A', CURRENT_DATE, '乡镇A', '乡镇A 点位', 'WPD13 乡镇A 事故 A1', '一般', '处理中',
  23, '乡镇A', 16, false, 0, 0
WHERE NOT EXISTS (SELECT 1 FROM accidents WHERE accident_no='WPD13-AC-A');

INSERT INTO accidents (accident_no, accident_date, township, location, description, level, status,
  party_dept_id, party_dept, reporter_id, is_deleted, casualties, injuries)
SELECT 'WPD13-AC-B', CURRENT_DATE, '乡镇B', '乡镇B 点位', 'WPD13 乡镇B 事故 B1', '一般', '处理中',
  24, '乡镇B', 18, false, 0, 0
WHERE NOT EXISTS (SELECT 1 FROM accidents WHERE accident_no='WPD13-AC-B');

-- 三违：组织 A / B
INSERT INTO violation_records (violation_type, violation_level, description, violation_date, area_team,
  violator_name, violator_id, inspector_name, inspector_id, status, need_rectification, remark, is_deleted)
SELECT '违章作业', '一般', 'WPD13 乡镇A 三违 V-A', CURRENT_DATE, '乡镇A', 'WP13 乡镇A员工', 17, 'WP13 乡镇A员工', 17, '待整改', '是', 'WPD13-V-A', false
WHERE NOT EXISTS (SELECT 1 FROM violation_records WHERE remark='WPD13-V-A');

INSERT INTO violation_records (violation_type, violation_level, description, violation_date, area_team,
  violator_name, violator_id, inspector_name, inspector_id, status, need_rectification, remark, is_deleted)
SELECT '违章指挥', '一般', 'WPD13 乡镇B 三违 V-B', CURRENT_DATE, '乡镇B', 'WP13 乡镇B员工', 19, 'WP13 乡镇B员工', 19, '待整改', '是', 'WPD13-V-B', false
WHERE NOT EXISTS (SELECT 1 FROM violation_records WHERE remark='WPD13-V-B');
