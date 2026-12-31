-- HSE-RELEASE-GATE-02：013 迁移前历史结构夹具（部分 file_records + 旧精简 import_logs，保留历史行）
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
INSERT INTO public.file_records (id, filename, original_name, filepath, size, mime_type, user_id, uploaded_by)
VALUES (92001, 'legacy-import.xlsx', '历史导入台账.xlsx', 'F:/legacy/legacy-import.xlsx', 12345, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '1', 'legacy_admin');
SELECT setval(pg_get_serial_sequence('public.file_records', 'id'), GREATEST((SELECT MAX(id) FROM public.file_records), 1), true);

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
VALUES
  (93001, 92001, 'hazards', 12, 'completed', 'legacy_admin', TIMESTAMP '2025-12-03 12:15:00'),
  (93002, 92001, '  ', 0, NULL, NULL, TIMESTAMP '2025-12-04 09:30:00');
SELECT setval(pg_get_serial_sequence('public.import_logs', 'id'), GREATEST((SELECT MAX(id) FROM public.import_logs), 1), true);
