-- HSE-RELEASE-GATE-02：009 迁移前历史状态夹具（按 007/008 实际结构：status varchar(16) CHECK 已含 completed_with_errors，
-- 但宽度 16 放不下 completed_with_errors，故历史行仅用 running/completed/failed；009 扩宽到 24 后应可写入 completed_with_errors）
CREATE TABLE public.legacy_migration_batches (
  batch_id         varchar(64) PRIMARY KEY,
  source_file      text NOT NULL,
  source_sha256    char(64) NOT NULL,
  dry_run          boolean NOT NULL DEFAULT false,
  status           varchar(16) NOT NULL DEFAULT 'running'
                   CHECK (status IN ('running', 'completed', 'completed_with_errors', 'failed')),
  total_lines      integer NOT NULL DEFAULT 0,
  processed_lines  integer NOT NULL DEFAULT 0,
  staged_count     integer NOT NULL DEFAULT 0,
  orphan_count     integer NOT NULL DEFAULT 0,
  failed_count     integer NOT NULL DEFAULT 0,
  checkpoint_line  integer NOT NULL DEFAULT 0,
  last_error       text,
  started_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz
);
INSERT INTO public.legacy_migration_batches (batch_id, source_file, source_sha256, status, total_lines, processed_lines, failed_count)
VALUES
  ('RG2-009-BATCH-A', 'synthetic_a.xlsx', repeat('a', 64), 'completed', 10, 10, 0),
  ('RG2-009-BATCH-B', 'synthetic_b.xlsx', repeat('b', 64), 'failed', 10, 8, 2),
  ('RG2-009-BATCH-C', 'synthetic_c.xlsx', repeat('c', 64), 'running', 5, 0, 0);
