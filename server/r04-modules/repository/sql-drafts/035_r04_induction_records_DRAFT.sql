-- 035_r04_induction_records_DRAFT.sql
-- 状态: DRAFT_NOT_RUN —— 绝不自动执行；仅满足 C-05 批准后进入正式迁移账本审查。
-- 依据: T0 inductionLedgerService / T4 module 引用的 induction_records 形态（clientRequestId 幂等、education_version 递增）。
-- 注意: 与既有 employee_induction_records（001 已建，三级教育完成快照，一人一行）职责不同，不得合并。
CREATE TABLE IF NOT EXISTS public.r04_induction_records (
  id                   bigserial PRIMARY KEY,
  biz_uuid             uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  client_request_id    varchar(64) NOT NULL UNIQUE,          -- 幂等键（T0/T4 实测契约）
  employee_id          bigint REFERENCES public.employee(id), -- 人员主数据关联（BASE 既有表）
  user_id              integer REFERENCES public.users(id),
  township_code        varchar(64),
  hired_at             timestamptz NOT NULL,
  approval_status      varchar(20) NOT NULL DEFAULT 'pending'
                       CHECK (approval_status IN ('pending','approved','rejected')),
  education_version    integer NOT NULL DEFAULT 0 CHECK (education_version >= 0),
  approved_by          integer REFERENCES public.users(id),
  approved_at          timestamptz,
  -- C-05 BLOCKED 字段（未批准前不得冻结/执行）：
  --   duplicate_policy        —— 重复入职策略（独立记录/去重提醒/覆盖），候选 INDEPENDENT_RECORD_CANDIDATE
  --   education_levels        —— 三级教育逐级留存量与结构，候选 ['company','department','team']
  record_status        varchar(16) NOT NULL DEFAULT 'active' CHECK (record_status IN ('active','voided')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_r04ind_emp ON public.r04_induction_records (employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_r04ind_status ON public.r04_induction_records (approval_status, record_status);
