-- 036_r04_grid_inspection_records_DRAFT.sql
-- 状态: DRAFT_NOT_RUN —— C-07 未批准（主表结构冻结 BLOCKED + 关联边方案二选一未决）。
-- 依据: T1 module createInspection 记录形态（clientRequestId/township/inspector/inspectedAt/content/slots）。
CREATE TABLE IF NOT EXISTS public.r04_grid_inspection_records (
  id                   bigserial PRIMARY KEY,
  client_request_id    varchar(64) NOT NULL UNIQUE,
  township_code        varchar(64) NOT NULL,
  inspector_employee_id bigint NOT NULL REFERENCES public.employee(id),
  inspected_at         timestamptz NOT NULL,
  content              varchar(2000) NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);
-- C-07 BLOCKED（二选一，未批准前不得定稿）：
--   方案A: CREATE TABLE r04_inspection_hazard_edges (inspection_id, hazard_id, linked_by, linked_at)
--   方案B: hazard 侧外键 source_inspection_id REFERENCES 本表(id)
-- 附件槽位: 依赖 C-06 白名单裁决，slot 结构 NOT FREEZED。
