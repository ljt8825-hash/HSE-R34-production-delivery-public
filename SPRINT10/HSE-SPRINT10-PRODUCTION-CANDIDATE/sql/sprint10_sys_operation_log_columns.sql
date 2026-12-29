-- ============================================================================
-- Sprint-10 A2/A3 主体系统迁移补齐：sys_operation_log 业务写入依赖但旧库缺失的列
-- 依据：server/db/migrations/006_r04_dual_deploy_audit_table.sql 与 hazardService 审计写入。
-- 生产执行需独立审批；不删除、不覆盖既有列和数据。
-- ============================================================================
BEGIN;

ALTER TABLE public.sys_operation_log
  ADD COLUMN IF NOT EXISTS user_id INTEGER,
  ADD COLUMN IF NOT EXISTS username VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS ip_address VARCHAR(50),
  ADD COLUMN IF NOT EXISTS user_agent VARCHAR(500),
  ADD COLUMN IF NOT EXISTS status_code INTEGER DEFAULT 200;

UPDATE public.sys_operation_log
   SET username = operator
 WHERE (username IS NULL OR username = '')
   AND operator IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_operation_log_user_id ON public.sys_operation_log(user_id);
CREATE INDEX IF NOT EXISTS idx_operation_log_created_at ON public.sys_operation_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_log_user_action ON public.sys_operation_log(user_id, action);

COMMIT;