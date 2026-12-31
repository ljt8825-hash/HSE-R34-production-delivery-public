-- HSE-RELEASE-GATE-02：本机合成数据（仅用于 native-pg-backup / native-pg-restore-verify 验证）
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version VARCHAR(10) PRIMARY KEY,
  name TEXT NOT NULL,
  sha256 VARCHAR(64) NOT NULL,
  execution_ms INTEGER NOT NULL DEFAULT 0,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.schema_migrations (version, name, sha256, execution_ms)
VALUES ('001', 'rg2_synthetic_001', repeat('a', 64), 12)
ON CONFLICT (version) DO NOTHING;
INSERT INTO public.schema_migrations (version, name, sha256, execution_ms)
VALUES ('014', 'rg2_synthetic_014', repeat('b', 64), 7)
ON CONFLICT (version) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.sys_operation_log (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(100),
  action VARCHAR(100),
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
DELETE FROM public.sys_operation_log WHERE id <= 3;
INSERT INTO public.sys_operation_log (username, action, detail, created_at)
VALUES
  ('rg2_synthetic_admin', 'synthetic_backup', '{"legacy_text":"合成历史文本"}'::jsonb, TIMESTAMPTZ '2026-12-31 08:00:00+08'),
  ('rg2_synthetic_admin', 'synthetic_backup', '{"legacy_text":"{not-json"}'::jsonb, TIMESTAMPTZ '2026-12-31 08:01:00+08'),
  ('rg2_synthetic_admin', 'synthetic_backup', '{"legacy_text":"[not-json"}'::jsonb, TIMESTAMPTZ '2026-12-31 08:02:00+08');

CREATE TABLE IF NOT EXISTS public.rg2_backup_fixture_rows (
  id INTEGER PRIMARY KEY,
  note TEXT NOT NULL
);
DELETE FROM public.rg2_backup_fixture_rows;
INSERT INTO public.rg2_backup_fixture_rows (id, note)
VALUES (1, 'synthetic row one'), (2, '{"legacy_text":"{broken json"');
