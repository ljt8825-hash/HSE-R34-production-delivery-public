-- HSE-R07 WP-A: R04 基线表受控迁移（版本 059，执行顺序位于 060/061 之前）
-- 状态: CONTROLLED_BASELINE —— 需 DBA 审批后与 001/060/061 一并执行；严禁绕过前置检查直接执行。
-- 依据: R04 sql-drafts 035/036/037/038 与既有 R04 模板库（test_hse_r05_int）只读 schema 核对一致；
--       本文件只创建 R04 基线四表，不创建/修改任何 BASE 既有表（public.users / public.employee 为前置依赖）。
-- 幂等性: 全部使用 CREATE TABLE/INDEX IF NOT EXISTS；重复执行不会删除/重建既有表或覆盖既有数据。
-- 与 061 的关系: 本迁移只建立 061 之前的基线形态；061 会以 ADD COLUMN IF NOT EXISTS / 条件约束方式增量补齐
--               review_status / version 等审核列与索引，不修改本文件；060/061/001 文件内容保持原样（SHA256 不变）。
-- 数据边界: 本迁移不灌入任何业务初始化数据；四张表迁移后应为空表（兼容已有 R04 模板库时保留既有数据）。
-- 回滚边界: 本迁移不提供自动 down 脚本，严禁通过 db-rollback 自动 DROP 基线表；需要回退时仅允许应用回滚
--           （代码回退到兼容版本）或由 DBA 按备份恢复方案恢复数据库。
-- 事务: 本文件不含 BEGIN/COMMIT，由 scripts/deploy/db-migrate.cjs 在单事务内执行并写入 schema_migrations 账本。

-- 1. r04_grid_inspection_records（网格巡查记录；061 将增量补齐 review_status/version/updated_at 等）
CREATE TABLE IF NOT EXISTS public.r04_grid_inspection_records (
  id                    bigserial PRIMARY KEY,
  client_request_id     varchar(64) NOT NULL UNIQUE,
  township_code         varchar(64) NOT NULL,
  inspector_employee_id bigint NOT NULL REFERENCES public.employee(id),
  inspected_at          timestamptz NOT NULL,
  content               varchar(2000) NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);

-- 2. r04_three_violation_records（三违记录；review_status 属基线列，061 仅增量补齐审核人/版本等）
CREATE TABLE IF NOT EXISTS public.r04_three_violation_records (
  id                   bigserial PRIMARY KEY,
  client_request_id    varchar(64) NOT NULL UNIQUE,
  township_code        varchar(64) NOT NULL,
  occurred_at          timestamptz NOT NULL,
  driver_id            bigint REFERENCES public.employee(id),
  vehicle_id           bigint,
  violator_employee_id bigint REFERENCES public.employee(id),
  review_status        varchar(20) NOT NULL DEFAULT 'pending'
                       CHECK (review_status IN ('pending', 'approved', 'rejected')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT r04tv_subject_ck CHECK (driver_id IS NOT NULL OR vehicle_id IS NOT NULL OR violator_employee_id IS NOT NULL)
);

-- 3. r04_hazard_transition_audit（隐患流转审计；只追加留痕，061 另建 r04_biz_review_audit 等表）
CREATE TABLE IF NOT EXISTS public.r04_hazard_transition_audit (
  id                bigserial PRIMARY KEY,
  hazard_id         bigint NOT NULL,
  seq               integer NOT NULL,
  from_status       varchar(32) NOT NULL,
  to_status         varchar(32) NOT NULL,
  actor_employee_id bigint NOT NULL REFERENCES public.employee(id),
  comment           varchar(500),
  source            varchar(24) NOT NULL DEFAULT 'manual'
                    CHECK (source IN ('manual', 'ai_suggestion_confirm')),
  at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hazard_id, seq)
);

-- 4. r04_induction_records（新员工入职/三级教育过程记录；与 001 的 employee_induction_records 完成快照职责不同）
CREATE TABLE IF NOT EXISTS public.r04_induction_records (
  id                  bigserial PRIMARY KEY,
  biz_uuid            uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  client_request_id   varchar(64) NOT NULL UNIQUE,
  employee_id         bigint REFERENCES public.employee(id),
  user_id             integer REFERENCES public.users(id),
  township_code       varchar(64),
  hired_at            timestamptz NOT NULL,
  approval_status     varchar(20) NOT NULL DEFAULT 'pending'
                      CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  education_version   integer NOT NULL DEFAULT 0 CHECK (education_version >= 0),
  approved_by         integer REFERENCES public.users(id),
  approved_at         timestamptz,
  record_status       varchar(16) NOT NULL DEFAULT 'active'
                      CHECK (record_status IN ('active', 'voided')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_r04ind_emp ON public.r04_induction_records (employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_r04ind_status ON public.r04_induction_records (approval_status, record_status);
