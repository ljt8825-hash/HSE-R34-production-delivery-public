-- ============================================================================
-- Sprint-10 A4 主体系统迁移补齐：violation_records.source_type
-- 依据：violationService 的列表/状态推导/来源筛选直接引用该列，旧迁移链未定义。
-- 生产执行需独立审批；幂等、不覆盖既有数据。
-- ============================================================================
BEGIN;

ALTER TABLE public.violation_records
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_violation_records_source_type
  ON public.violation_records (source_type)
  WHERE source_type IS NOT NULL;

COMMIT;