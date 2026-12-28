-- R16 隔离 PostgreSQL 故障注入专用最小结构（仅测试库使用，不代表生产 DDL）
DROP TABLE IF EXISTS r16_test_marker;
DROP TABLE IF EXISTS accidents CASCADE;
DROP TABLE IF EXISTS accident_attachments CASCADE;
DROP TABLE IF EXISTS accident_versions CASCADE;
DROP TABLE IF EXISTS accident_rectifications CASCADE;
DROP TABLE IF EXISTS emergency_plans CASCADE;
DROP TABLE IF EXISTS violation_records CASCADE;
DROP TABLE IF EXISTS hazard_versions CASCADE;
DROP TABLE IF EXISTS hazard_attachments CASCADE;
DROP TABLE IF EXISTS hazards CASCADE;
DROP TABLE IF EXISTS sys_operation_log CASCADE;
DROP TABLE IF EXISTS employee_assignment CASCADE;
DROP TABLE IF EXISTS employee CASCADE;
DROP TABLE IF EXISTS hse_org_unit CASCADE;
DROP TABLE IF EXISTS token_blacklist CASCADE;
DROP TABLE IF EXISTS users CASCADE;

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  real_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  employee_id BIGINT
);
CREATE TABLE employee (
  id BIGINT PRIMARY KEY,
  name TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  employee_code TEXT
);
CREATE TABLE employee_assignment (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT,
  supervisor_id BIGINT,
  is_primary BOOLEAN DEFAULT TRUE,
  is_current BOOLEAN DEFAULT TRUE,
  is_deleted BOOLEAN DEFAULT FALSE
);
CREATE TABLE token_blacklist (
  token_jti TEXT PRIMARY KEY,
  user_id INTEGER,
  expires_at TIMESTAMPTZ
);
CREATE TABLE hse_org_unit (
  id BIGSERIAL PRIMARY KEY,
  org_name TEXT,
  parent_id BIGINT,
  org_type TEXT,
  is_deleted BOOLEAN DEFAULT FALSE
);
CREATE TABLE hazards (
  id BIGSERIAL PRIMARY KEY,
  no TEXT,
  hazard_date DATE,
  description TEXT,
  measure TEXT,
  checker TEXT,
  fixer TEXT,
  fix_date DATE,
  status TEXT DEFAULT 'discovered',
  remark TEXT,
  related_risk_id BIGINT,
  risk_level TEXT,
  finder_id BIGINT,
  responsible_id BIGINT,
  corrector_id BIGINT,
  checker_id BIGINT,
  fixer_id BIGINT,
  hazard_type TEXT,
  location TEXT,
  grid_id BIGINT,
  deadline_days INTEGER DEFAULT 30,
  responsible_dept_id BIGINT,
  hazard_source TEXT,
  rectification TEXT,
  rectify_date DATE,
  reviewer_id BIGINT,
  review_date DATE,
  review_result TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE hazard_attachments (
  id BIGSERIAL PRIMARY KEY,
  hazard_id BIGINT,
  filename TEXT,
  original_name TEXT,
  file_type TEXT,
  file_size BIGINT,
  file_url TEXT,
  version TEXT,
  uploaded_by TEXT,
  is_latest BOOLEAN DEFAULT TRUE,
  is_deleted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE hazard_versions (
  id BIGSERIAL PRIMARY KEY,
  hazard_id BIGINT,
  version TEXT NOT NULL,
  change_type TEXT,
  change_summary TEXT,
  changed_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE sys_operation_log (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER,
  username TEXT,
  action TEXT,
  module TEXT,
  description TEXT,
  ip_address TEXT,
  status_code INTEGER,
  detail JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT r16_block_submit_review CHECK (action <> 'submit_review')
);
CREATE TABLE emergency_plans (
  id BIGSERIAL PRIMARY KEY,
  name TEXT,
  type TEXT,
  level TEXT,
  status TEXT,
  description TEXT,
  location TEXT,
  responsible_dept TEXT,
  responsible_person TEXT,
  contact_phone TEXT,
  plan_content TEXT,
  attachment_url TEXT,
  effective_date DATE,
  expiry_date DATE,
  last_drill_date DATE,
  remark TEXT,
  responsible_person_id BIGINT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE violation_records (
  id BIGSERIAL PRIMARY KEY,
  area_team TEXT,
  grid_level TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE accidents (
  id BIGSERIAL PRIMARY KEY,
  accident_no TEXT,
  accident_date DATE,
  description TEXT,
  location TEXT,
  involved_person TEXT,
  involved_person_role TEXT,
  involved_vehicle TEXT,
  vehicle_id BIGINT,
  township TEXT,
  accident_type TEXT,
  level TEXT,
  status TEXT,
  responsibility_team TEXT,
  responsibility_team_id BIGINT,
  accident_category TEXT,
  accident_nature TEXT,
  accident_nature_level3 TEXT,
  party_dept TEXT,
  party_dept_id BIGINT,
  party_supervisor TEXT,
  party_supervisor_id BIGINT,
  report_group TEXT,
  investigator TEXT,
  investigation_process TEXT,
  rectification_deadline_days INTEGER,
  related_hazard_id BIGINT,
  related_emergency_id BIGINT,
  casualties INTEGER DEFAULT 0,
  injuries INTEGER DEFAULT 0,
  loss_amount NUMERIC DEFAULT 0,
  compensation NUMERIC DEFAULT 0,
  handler_id BIGINT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE accident_attachments (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT,
  is_deleted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE accident_versions (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT,
  version TEXT,
  is_deleted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE accident_rectifications (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT,
  implement_note TEXT,
  submitted_at TIMESTAMPTZ,
  verified_by INTEGER,
  verify_note TEXT,
  verified_at TIMESTAMPTZ,
  is_deleted BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE r16_test_marker (id INTEGER PRIMARY KEY);

INSERT INTO users(id, username, role, real_name, is_active, employee_id)
VALUES (1, 'r16_admin', 'admin', 'R16 Admin', TRUE, 1001);
INSERT INTO employee(id, name, is_deleted, employee_code)
VALUES (1001, 'R16 Admin', FALSE, 'R16-001');
INSERT INTO hazards(no, hazard_date, description, measure, checker, fixer, status, is_deleted)
VALUES ('R16-SEED-1', CURRENT_DATE, 'R16 正常种子隐患', '整改', '检查员', '整改员', 'discovered', FALSE);
INSERT INTO hazards(no, hazard_date, description, measure, checker, fixer, status, is_deleted)
VALUES ('R16-SEED-PROCESSING', CURRENT_DATE, 'R16 事务回滚种子隐患', '整改', '检查员', '整改员', 'processing', FALSE);
INSERT INTO emergency_plans(name, type, level, status, is_deleted)
VALUES ('R16 预案种子', '综合', '一般', 'active', FALSE);
INSERT INTO violation_records(area_team, grid_level, is_deleted)
VALUES ('R16 测试片区', '一级', FALSE);
INSERT INTO accidents(accident_no, accident_date, description, status, level, accident_type, township, is_deleted)
VALUES ('R16-ACC-1', CURRENT_DATE, 'R16 事故种子', '已结案', '一般', '其他', '城区', FALSE);