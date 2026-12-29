-- ============================================================================
-- Sprint-10 A2/A3 主体系统迁移补齐：hazards 主体代码依赖但正式迁移链缺失的列
-- 说明：仅补齐主体系统代码和既有 W4 迁移已经引用的列，不新建权威 Schema/表。
-- 生产执行需独立审批；本文件仅用于受控迁移链和隔离环境验证。
-- ============================================================================
BEGIN;

ALTER TABLE public.hazards
  ADD COLUMN IF NOT EXISTS responsible_dept_id BIGINT,
  ADD COLUMN IF NOT EXISTS hazard_source VARCHAR(64),
  ADD COLUMN IF NOT EXISTS hazard_record_id BIGINT,
  ADD COLUMN IF NOT EXISTS inspection_record_id BIGINT,
  ADD COLUMN IF NOT EXISTS checker_id BIGINT,
  ADD COLUMN IF NOT EXISTS fixer_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_hazards_responsible_dept_id
  ON public.hazards (responsible_dept_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_hazards_hazard_record_id
  ON public.hazards (hazard_record_id)
  WHERE hazard_record_id IS NOT NULL AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_hazards_inspection_record_id
  ON public.hazards (inspection_record_id)
  WHERE inspection_record_id IS NOT NULL AND is_deleted = false;

COMMIT;