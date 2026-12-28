-- 038_r04_three_violation_records_DRAFT.sql
-- 状态: DRAFT_NOT_RUN —— C-03（审核权限）未批准；主体字段（driver/vehicle/internal）结构待业务核对。
-- 依据: T1 module createThreeViolation 记录形态（clientRequestId/township/occurredAt/subject/evidenceSlots/reviewStatus）。
CREATE TABLE IF NOT EXISTS public.r04_three_violation_records (
  id                bigserial PRIMARY KEY,
  client_request_id varchar(64) NOT NULL UNIQUE,
  township_code     varchar(64) NOT NULL,
  occurred_at       timestamptz NOT NULL,
  driver_id         bigint REFERENCES public.employee(id),
  vehicle_id        bigint,                   -- 待与 BASE 车辆主表核对后补 REFERENCES
  violator_employee_id bigint REFERENCES public.employee(id),
  review_status     varchar(20) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT r04tv_subject_ck CHECK (driver_id IS NOT NULL OR vehicle_id IS NOT NULL OR violator_employee_id IS NOT NULL)
);
-- C-03 BLOCKED: 审核人/审核权限矩阵字段待批准后补充；evidenceSlots 依赖 C-06。
