-- R05 WP-C: 迁移执行审计日志表（最小增量对象，复用既有 public.schema_migrations，不新建竞争性账本）。
-- 由 scripts/deploy/db-migrate.cjs 在每个迁移事务内执行，不含 BEGIN/COMMIT。

CREATE TABLE IF NOT EXISTS public.r05_migration_run_log (
  id            bigserial PRIMARY KEY,
  version       varchar(64) NOT NULL,
  name          varchar(255) NOT NULL,
  sha256        char(64) NOT NULL,
  direction     varchar(8) NOT NULL CHECK (direction IN ('up', 'down')),
  status        varchar(24) NOT NULL CHECK (status IN ('applied', 'rolled_back')),
  execution_ms  integer NOT NULL DEFAULT 0 CHECK (execution_ms >= 0),
  database_name varchar(63) NOT NULL,
  executed_by   varchar(63) NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_r05_migration_run_log_version_time
  ON public.r05_migration_run_log (version, created_at DESC);

COMMENT ON TABLE public.r05_migration_run_log IS 'R05 迁移/回滚执行审计日志；权威迁移账本仍为 public.schema_migrations';
