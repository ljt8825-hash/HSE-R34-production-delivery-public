-- 037_r04_hazard_transition_audit_DRAFT.sql
-- 状态: DRAFT_NOT_RUN —— C-03 未批准（流转权限矩阵）。
-- 依据: T2 stateMachine 审计留痕形态（seq 单调/hazardId/from/to/actor/comment/source）。
-- 隐患主表沿用 BASE 既有隐患表（不重建）；本草案仅新增流转审计表。
CREATE TABLE IF NOT EXISTS public.r04_hazard_transition_audit (
  id                bigserial PRIMARY KEY,
  hazard_id         bigint NOT NULL,          -- BASE 既有隐患主表 FK：待与主表实际表名核对后补 REFERENCES
  seq               integer NOT NULL,
  from_status       varchar(32) NOT NULL,
  to_status         varchar(32) NOT NULL,
  actor_employee_id bigint NOT NULL REFERENCES public.employee(id),
  comment           varchar(500),
  source            varchar(24) NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai_suggestion_confirm')),
  at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hazard_id, seq)
);
-- source='ai_suggestion_confirm' 仅表示"人工确认了 AI 建议"——AI 建议本身绝不直接写正式状态（T2 隔离契约）。
