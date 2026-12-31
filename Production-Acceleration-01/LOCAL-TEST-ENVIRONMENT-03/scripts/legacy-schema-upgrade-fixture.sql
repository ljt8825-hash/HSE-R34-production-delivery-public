-- HSE-LOCAL-TEST-ENVIRONMENT-03 / Task D
-- 代表性“历史结构”隔离夹具（仅用于 127.0.0.1 test_* 数据库升级兼容测试，不含真实生产数据）。
-- 目的：模拟旧版 sys_operation_log、旧版 employee/employee_assignment、部分 file_records/import_logs、
--       旧 hazards/grid_inspection_records 及已有业务数据；随后由候选初始化链迁移并逐项比对。

BEGIN;

-- 1. 旧版 sys_operation_log（来自 Task02 之前的 sql/unified_schema.sql 定义：32 位长度、TEXT detail、无 user_id）
CREATE TABLE public.sys_operation_log (
  id           BIGSERIAL    PRIMARY KEY,
  module       VARCHAR(32)  NOT NULL,
  action       VARCHAR(32)  NOT NULL,
  target_id    BIGINT,
  target_type  VARCHAR(32),
  operator     VARCHAR(32),
  ip           VARCHAR(64),
  detail       TEXT,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_log_module ON public.sys_operation_log (module);
CREATE INDEX idx_log_time ON public.sys_operation_log (created_at);
CREATE INDEX idx_log_operator ON public.sys_operation_log (operator);

INSERT INTO public.sys_operation_log (module, action, target_id, target_type, operator, ip, detail, created_at) VALUES
  ('hazards', '新增', 94001, 'hazard', 'legacy_admin', '10.0.0.11', '历史审计纯文本：新增隐患', TIMESTAMP '2025-12-01 10:00:00'),
  ('accidents', '修改', 9001, 'accident', 'legacy_user', '10.0.0.12', '{"oldField":"保留JSON"}', TIMESTAMP '2025-12-02 11:30:00'),
  ('import', '导入', 93001, 'import', NULL, NULL, NULL, TIMESTAMP '2025-12-03 12:15:00');

-- 2. 旧版 employee（v59 初版字段，未含 v60+ 扩展列；无 department 物理列）
CREATE TABLE public.employee (
  id                BIGSERIAL PRIMARY KEY,
  employee_code     VARCHAR(50),
  id_card           VARCHAR(128),
  name              VARCHAR(100) NOT NULL,
  gender            VARCHAR(10),
  birth_date        DATE,
  phone             VARCHAR(64),
  person_category   VARCHAR(20),
  person_type       VARCHAR(20),
  is_public_welfare BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMP NOT NULL DEFAULT NOW(),
  is_deleted        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX uk_employee_code ON public.employee (employee_code) WHERE employee_code IS NOT NULL AND is_deleted = false;
INSERT INTO public.employee (id, employee_code, name, gender, birth_date, person_category, person_type, is_deleted)
VALUES (90001, 'LEGACY-EMP-90001', '历史员工甲', '男', DATE '1980-05-06', '适龄人员', '生产人员', false);
SELECT setval(pg_get_serial_sequence('public.employee', 'id'), GREATEST((SELECT MAX(id) FROM public.employee), 1), true);

-- 3. 旧组织表（v68 结构；保留一条历史乡镇组织）
CREATE TABLE public.hse_org_unit (
  id           BIGSERIAL PRIMARY KEY,
  parent_id    BIGINT,
  org_name     VARCHAR(128) NOT NULL,
  org_type     VARCHAR(32) NOT NULL,
  org_code     VARCHAR(64) NOT NULL,
  org_path     VARCHAR(512),
  level        INTEGER,
  sort_order   INTEGER DEFAULT 0,
  headcount    INTEGER DEFAULT 0,
  status       VARCHAR(20) NOT NULL DEFAULT 'active',
  description  VARCHAR(256),
  manager_id   BIGINT,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_deleted   BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX uk_hse_org_unit_code ON public.hse_org_unit (org_code) WHERE is_deleted = false;
INSERT INTO public.hse_org_unit (id, org_name, org_type, org_code, org_path, level, status, is_deleted)
VALUES (91001, '历史乡镇作业中心', 'town_center', 'LEGACY-ORG-91001', '/历史乡镇作业中心', 3, 'active', false);
SELECT setval(pg_get_serial_sequence('public.hse_org_unit', 'id'), GREATEST((SELECT MAX(id) FROM public.hse_org_unit), 1), true);

-- 4. 旧版 employee_assignment（无 dept_name 列；保留一名历史员工任职及当前/历史归属）
CREATE TABLE public.employee_assignment (
  id                BIGSERIAL PRIMARY KEY,
  employee_id       BIGINT NOT NULL,
  org_unit_id       BIGINT NOT NULL,
  operation_unit_id BIGINT,
  position_id       BIGINT NOT NULL,
  supervisor_id     BIGINT,
  is_primary        BOOLEAN NOT NULL DEFAULT true,
  is_current        BOOLEAN NOT NULL DEFAULT true,
  status            VARCHAR(20) NOT NULL DEFAULT 'active',
  start_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date          DATE,
  remark            VARCHAR(256),
  created_by        VARCHAR(64),
  updated_by        VARCHAR(64),
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_deleted        BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO public.employee_assignment (id, employee_id, org_unit_id, position_id, is_primary, is_current, status, start_date, remark, is_deleted)
VALUES
  (91501, 90001, 91001, 1, true, true, 'active', DATE '2024-01-01', '历史当前任职', false),
  (91502, 90001, 91001, 1, false, false, 'inactive', DATE '2023-01-01', '历史调岗记录', true);
SELECT setval(pg_get_serial_sequence('public.employee_assignment', 'id'), GREATEST((SELECT MAX(id) FROM public.employee_assignment), 1), true);

-- 5. 部分 file_records（旧 route 初版表：无 file_type/module_type/data_period/file_hash/status/import_job_id/metadata）
CREATE TABLE public.file_records (
  id            SERIAL PRIMARY KEY,
  filename      VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  filepath      TEXT NOT NULL,
  size          BIGINT NOT NULL DEFAULT 0,
  mime_type     VARCHAR(128),
  user_id       VARCHAR(64),
  uploaded_by   VARCHAR(64),
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO public.file_records (id, filename, original_name, filepath, size, mime_type, user_id, uploaded_by, created_at)
VALUES (92001, 'legacy-import.xlsx', '历史导入台账.xlsx', 'F:/legacy/legacy-import.xlsx', 12345, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '1', 'legacy_admin', TIMESTAMP WITH TIME ZONE '2025-12-03 12:00:00+08');
SELECT setval(pg_get_serial_sequence('public.file_records', 'id'), GREATEST((SELECT MAX(id) FROM public.file_records), 1), true);

-- 6. 部分 import_logs（旧精简结构：缺少 job_id/data_period/target_table/inserted_rows/updated_rows/skipped_rows/error_count/started_at/finished_at/error_details）
CREATE TABLE public.import_logs (
  id             SERIAL PRIMARY KEY,
  file_record_id INTEGER,
  module_type    VARCHAR(50) NOT NULL,
  total_rows     INTEGER DEFAULT 0,
  status         VARCHAR(20) DEFAULT 'pending',
  operator       VARCHAR(100) DEFAULT '',
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO public.import_logs (id, file_record_id, module_type, total_rows, status, operator, created_at)
VALUES (93001, 92001, 'hazards', 12, 'completed', 'legacy_admin', TIMESTAMP '2025-12-03 12:15:00');
SELECT setval(pg_get_serial_sequence('public.import_logs', 'id'), GREATEST((SELECT MAX(id) FROM public.import_logs), 1), true);

-- 7. 旧 hazards（来自 Task02 之前的 sql/unified_schema.sql：无 sync_revision/risk_level/hazard_type/整改闭环新列）
CREATE TABLE public.hazards (
  id               BIGSERIAL PRIMARY KEY,
  no               INTEGER,
  hazard_date      DATE,
  township         VARCHAR(32),
  category         VARCHAR(32),
  level            VARCHAR(16) DEFAULT '一般',
  description      TEXT NOT NULL,
  location         VARCHAR(128),
  measure          TEXT,
  deadline         DATE,
  checker          VARCHAR(128),
  responsible_dept VARCHAR(64),
  fixer            VARCHAR(64),
  fix_date         DATE,
  status           VARCHAR(16) DEFAULT '未完成',
  verify_user      VARCHAR(32),
  verify_date      DATE,
  remark           VARCHAR(512),
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_deleted       BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO public.hazards (id, no, hazard_date, township, category, level, description, location, measure, deadline, checker, status, remark, is_deleted)
VALUES (94001, 101, DATE '2025-11-20', '宁津镇', '环境卫生', '一般', '历史隐患：垃圾清运不及时', '历史路段A', '立即清运', DATE '2025-12-05', '历史检查员', '未完成', '升级夹具历史行', false);
SELECT setval(pg_get_serial_sequence('public.hazards', 'id'), GREATEST((SELECT MAX(id) FROM public.hazards), 1), true);

-- 8. 旧 grid_inspection_records（旧版 17 列导入表：无 sync_revision 及移动端扩展列）
CREATE TABLE public.grid_inspection_records (
  id                    SERIAL PRIMARY KEY,
  area_team             VARCHAR(100),
  upload_time           VARCHAR(50),
  inspection_date       DATE,
  personnel_name        VARCHAR(100),
  grid_level            VARCHAR(50),
  position              VARCHAR(100),
  violator_name         VARCHAR(100),
  violator_gender       VARCHAR(10),
  violator_age          VARCHAR(20),
  vehicle_type          VARCHAR(100),
  report_status         VARCHAR(50),
  image_content         VARCHAR(255),
  violation_behavior    TEXT,
  violation_type_result VARCHAR(255),
  need_rectification    VARCHAR(50),
  rectifier             VARCHAR(100),
  rectified_photo       VARCHAR(255),
  schematic             VARCHAR(255),
  grid_id               INTEGER,
  created_at            TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMP NOT NULL DEFAULT NOW()
);
INSERT INTO public.grid_inspection_records (id, area_team, upload_time, inspection_date, personnel_name, grid_level, violator_name, violation_behavior, report_status)
VALUES (95001, '历史一队', '2025-12-01 08:00:00', DATE '2025-12-01', '历史检查员甲', '二级', '历史违章人乙', '历史三违行为', '已上报');
SELECT setval(pg_get_serial_sequence('public.grid_inspection_records', 'id'), GREATEST((SELECT MAX(id) FROM public.grid_inspection_records), 1), true);

COMMIT;
