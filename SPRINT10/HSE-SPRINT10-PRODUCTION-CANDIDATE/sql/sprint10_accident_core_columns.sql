-- ============================================================================
-- Sprint-10 A2 主体系统迁移补齐：accidents 主体代码依赖但正式迁移链缺失的列
-- 依据：server/services/accidentService.js 创建/列表/更新 SQL、server/schemas/accidents.js、
--       server/routes/accidents.js.bak-pre-v68 的历史运行时补列语句。
-- 生产执行需独立审批；本文件仅用于受控迁移链和隔离环境验证。
-- ============================================================================
BEGIN;

ALTER TABLE public.accidents
  ADD COLUMN IF NOT EXISTS handler_id INTEGER,
  ADD COLUMN IF NOT EXISTS accident_no VARCHAR(64),
  ADD COLUMN IF NOT EXISTS involved_person_role VARCHAR(32),
  ADD COLUMN IF NOT EXISTS responsibility_team_id BIGINT,
  ADD COLUMN IF NOT EXISTS responsibility_team VARCHAR(100),
  ADD COLUMN IF NOT EXISTS accident_category VARCHAR(32),
  ADD COLUMN IF NOT EXISTS accident_nature VARCHAR(100),
  ADD COLUMN IF NOT EXISTS accident_nature_level3 VARCHAR(100),
  ADD COLUMN IF NOT EXISTS party_dept VARCHAR(100),
  ADD COLUMN IF NOT EXISTS party_dept_id BIGINT,
  ADD COLUMN IF NOT EXISTS party_supervisor VARCHAR(200),
  ADD COLUMN IF NOT EXISTS party_supervisor_id BIGINT,
  ADD COLUMN IF NOT EXISTS report_group BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rectification_deadline_days INT DEFAULT 30,
  ADD COLUMN IF NOT EXISTS related_hazard_id BIGINT,
  ADD COLUMN IF NOT EXISTS related_emergency_id BIGINT,
  ADD COLUMN IF NOT EXISTS casualties INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS injuries INT DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_accidents_handler_id
  ON public.accidents (handler_id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_accidents_accident_no
  ON public.accidents (accident_no)
  WHERE accident_no IS NOT NULL AND is_deleted = false;

COMMIT;