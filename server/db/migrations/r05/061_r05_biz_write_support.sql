-- HSE-R05 WP-B: 核心业务写闭环支撑结构（仅增量、IF NOT EXISTS 幂等）
-- 说明：本文件不含 BEGIN/COMMIT，由迁移 runner 或调用方在单事务内包裹执行。
-- 不改动任何既有业务列语义，不删除/重建既有业务表；client_request_id 全局唯一约束保持原样（跨用户同键冲突由服务层显式 409）。

-- 1. r04_grid_inspection_records：补充审核状态、审核人、乐观锁版本与更新时间
ALTER TABLE public.r04_grid_inspection_records
  ADD COLUMN IF NOT EXISTS review_status varchar(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS reviewer_employee_id bigint,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_comment varchar(500),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'r04gir_review_status_ck'
      AND conrelid = 'public.r04_grid_inspection_records'::regclass
  ) THEN
    ALTER TABLE public.r04_grid_inspection_records
      ADD CONSTRAINT r04gir_review_status_ck
      CHECK (review_status IN ('pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'r04gir_version_ck'
      AND conrelid = 'public.r04_grid_inspection_records'::regclass
  ) THEN
    ALTER TABLE public.r04_grid_inspection_records
      ADD CONSTRAINT r04gir_version_ck CHECK (version >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_r04gir_reviewer_employee'
      AND conrelid = 'public.r04_grid_inspection_records'::regclass
  ) THEN
    ALTER TABLE public.r04_grid_inspection_records
      ADD CONSTRAINT fk_r04gir_reviewer_employee
      FOREIGN KEY (reviewer_employee_id) REFERENCES public.employee(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_r04gir_review_status
  ON public.r04_grid_inspection_records (review_status);

-- 2. r04_three_violation_records：补充服务端填报人身份、说明、审核人与乐观锁版本（绝不存考核扣分）
ALTER TABLE public.r04_three_violation_records
  ADD COLUMN IF NOT EXISTS created_by_user_id integer,
  ADD COLUMN IF NOT EXISTS created_by_employee_id bigint,
  ADD COLUMN IF NOT EXISTS description varchar(500),
  ADD COLUMN IF NOT EXISTS reviewer_employee_id bigint,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_comment varchar(500),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'r04tv_version_ck'
      AND conrelid = 'public.r04_three_violation_records'::regclass
  ) THEN
    ALTER TABLE public.r04_three_violation_records
      ADD CONSTRAINT r04tv_version_ck CHECK (version >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_r04tv_created_by_user'
      AND conrelid = 'public.r04_three_violation_records'::regclass
  ) THEN
    ALTER TABLE public.r04_three_violation_records
      ADD CONSTRAINT fk_r04tv_created_by_user
      FOREIGN KEY (created_by_user_id) REFERENCES public.users(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_r04tv_created_by_employee'
      AND conrelid = 'public.r04_three_violation_records'::regclass
  ) THEN
    ALTER TABLE public.r04_three_violation_records
      ADD CONSTRAINT fk_r04tv_created_by_employee
      FOREIGN KEY (created_by_employee_id) REFERENCES public.employee(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_r04tv_reviewer_employee'
      AND conrelid = 'public.r04_three_violation_records'::regclass
  ) THEN
    ALTER TABLE public.r04_three_violation_records
      ADD CONSTRAINT fk_r04tv_reviewer_employee
      FOREIGN KEY (reviewer_employee_id) REFERENCES public.employee(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_r04tv_created_by_employee
  ON public.r04_three_violation_records (created_by_employee_id);
CREATE INDEX IF NOT EXISTS idx_r04tv_review_status
  ON public.r04_three_violation_records (review_status);

-- 3. r04_biz_review_audit：统一业务审核历史（append-only，禁 UPDATE/DELETE/TRUNCATE）
CREATE TABLE IF NOT EXISTS public.r04_biz_review_audit (
  id                 bigserial PRIMARY KEY,
  biz_type           varchar(32) NOT NULL
                     CHECK (biz_type IN ('patrol', 'training_activity', 'three_violation')),
  biz_id             bigint NOT NULL,
  from_status        varchar(32) NOT NULL,
  to_status          varchar(32) NOT NULL
                     CHECK (to_status IN ('approved', 'rejected')),
  actor_user_id      integer REFERENCES public.users(id),
  actor_employee_id  bigint REFERENCES public.employee(id),
  comment            varchar(1000),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_r04_biz_review_audit_biz
  ON public.r04_biz_review_audit (biz_type, biz_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_r04_biz_review_audit_actor
  ON public.r04_biz_review_audit (actor_employee_id);

CREATE OR REPLACE FUNCTION public.r05_reject_biz_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'r04_biz_review_audit is append-only (% is forbidden)', TG_OP
    USING ERRCODE = '55000';
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_r04_biz_review_audit_no_update_delete ON public.r04_biz_review_audit;
CREATE TRIGGER trg_r04_biz_review_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON public.r04_biz_review_audit
  FOR EACH ROW EXECUTE FUNCTION public.r05_reject_biz_audit_mutation();

DROP TRIGGER IF EXISTS trg_r04_biz_review_audit_no_truncate ON public.r04_biz_review_audit;
CREATE TRIGGER trg_r04_biz_review_audit_no_truncate
  BEFORE TRUNCATE ON public.r04_biz_review_audit
  FOR EACH STATEMENT EXECUTE FUNCTION public.r05_reject_biz_audit_mutation();

-- 4. r04_biz_hazard_workflow：隐患状态机精确状态与无歧义身份域旁表
--    用途：hazards 主表 status 维持 legacy 四态（discovered/processing/pending_review/closed）供既有只读接口兼容，
--          t2-hazard/stateMachine.js 七态精确状态与 reviewer_employee_id/user_id 分域保存于此，避免 reviewer_id 域污染。
CREATE TABLE IF NOT EXISTS public.r04_biz_hazard_workflow (
  master_table          varchar(63) NOT NULL,
  hazard_id             bigint NOT NULL,
  sm_status             varchar(32) NOT NULL,
  version               integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  reporter_user_id      integer REFERENCES public.users(id),
  reporter_employee_id  bigint REFERENCES public.employee(id),
  assignee_employee_id  bigint REFERENCES public.employee(id),
  reviewer_user_id      integer REFERENCES public.users(id),
  reviewer_employee_id  bigint REFERENCES public.employee(id),
  rectification         text,
  client_request_id     varchar(64),
  request_hash          varchar(64),
  source_label          varchar(64) NOT NULL DEFAULT 'legacy_hazards_pending_decision',
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (master_table, hazard_id)
);

CREATE INDEX IF NOT EXISTS idx_r04_biz_hazard_workflow_sm_status
  ON public.r04_biz_hazard_workflow (master_table, sm_status);
CREATE UNIQUE INDEX IF NOT EXISTS ux_r04_biz_hazard_workflow_client_req
  ON public.r04_biz_hazard_workflow (master_table, client_request_id)
  WHERE client_request_id IS NOT NULL;

-- 5. r05_biz_review_audit：WP-B 规范审计表（append-only，仅由服务层 INSERT；与 r04_biz_review_audit 同事务双写）
CREATE TABLE IF NOT EXISTS public.r05_biz_review_audit (
  id                bigserial PRIMARY KEY,
  biz_domain        text,
  biz_id            bigint,
  action            text,
  from_status       text,
  to_status         text,
  actor_user_id     integer,
  actor_employee_id bigint,
  comment           text,
  client_request_id text,
  created_at        timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_r05_biz_review_audit_biz
  ON public.r05_biz_review_audit (biz_domain, biz_id, id DESC);

-- 6. r05_idempotency_keys：通用幂等键登记表（业务无原生 client_request_id 列时可共用）
CREATE TABLE IF NOT EXISTS public.r05_idempotency_keys (
  id                bigserial PRIMARY KEY,
  scope             text NOT NULL,
  client_request_id varchar(80) NOT NULL,
  request_hash      varchar(64) NOT NULL,
  resource_type     text,
  resource_id       bigint,
  response_json     jsonb,
  created_at        timestamptz DEFAULT now(),
  CONSTRAINT uq_r05_idempotency_scope_key UNIQUE (scope, client_request_id)
);

-- 7. client_request_id 部分唯一索引（表上已有 UNIQUE 约束时幂等无害，防存量空值/部分键场景）
CREATE UNIQUE INDEX IF NOT EXISTS ux_r05_r04_gir_client_req
  ON public.r04_grid_inspection_records (client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_r05_r04_tv_client_req
  ON public.r04_three_violation_records (client_request_id)
  WHERE client_request_id IS NOT NULL;
