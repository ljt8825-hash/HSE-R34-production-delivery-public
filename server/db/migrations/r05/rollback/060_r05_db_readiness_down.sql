-- R05 WP-C: 060_r05_migration_run_log.sql 回滚脚本（回滚 060 版本对应对象）。
-- 由 scripts/deploy/db-rollback.cjs 在单事务内执行并删除 schema_migrations 对应账本行。
-- 注意：仅删除本工作包自建审计表，绝不触碰既有 public.schema_migrations 或其他工作包对象。

DROP TABLE IF EXISTS public.r05_migration_run_log;
