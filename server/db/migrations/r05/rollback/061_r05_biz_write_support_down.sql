-- HSE-R05 WP-B: 061_r05_biz_write_support 回滚脚本
-- 说明：本文件不含 BEGIN/COMMIT，由迁移 runner 或调用方在单事务内包裹执行。
-- 仅删除本迁移新建的对象（两张新表、审计防改触发器函数、新索引、新列及其附属约束），绝不 DROP 既有业务表或原有列。
-- 注意：回滚会丢弃本迁移新增列中的审核/版本数据（回滚前请先备份）；若需保留数据，请只回滚代码挂载并保留增量列。

-- 0. r05_* 支撑表与部分唯一索引
DROP TABLE IF EXISTS public.r05_idempotency_keys;
DROP TABLE IF EXISTS public.r05_biz_review_audit;
DROP INDEX IF EXISTS public.ux_r05_r04_gir_client_req;
DROP INDEX IF EXISTS public.ux_r05_r04_tv_client_req;

-- 1. 新建表（DROP TABLE 自动级联删除其触发器与内部索引）与触发器函数
DROP TABLE IF EXISTS public.r04_biz_review_audit;
DROP TABLE IF EXISTS public.r04_biz_hazard_workflow;
DROP FUNCTION IF EXISTS public.r05_reject_biz_audit_mutation();

-- 2. r04_three_violation_records 新增列与索引（DROP COLUMN 自动删除依赖该列的 CHECK/FK 约束）
DROP INDEX IF EXISTS public.idx_r04tv_created_by_employee;
DROP INDEX IF EXISTS public.idx_r04tv_review_status;
ALTER TABLE public.r04_three_violation_records
  DROP COLUMN IF EXISTS created_by_user_id,
  DROP COLUMN IF EXISTS created_by_employee_id,
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS reviewer_employee_id,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS review_comment,
  DROP COLUMN IF EXISTS version,
  DROP COLUMN IF EXISTS updated_at;

-- 3. r04_grid_inspection_records 新增列与索引
DROP INDEX IF EXISTS public.idx_r04gir_review_status;
ALTER TABLE public.r04_grid_inspection_records
  DROP COLUMN IF EXISTS review_status,
  DROP COLUMN IF EXISTS reviewer_employee_id,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS review_comment,
  DROP COLUMN IF EXISTS version,
  DROP COLUMN IF EXISTS updated_at;
