DROP TABLE IF EXISTS public.sys_operation_log CASCADE;
ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS department varchar(100);
CREATE TABLE IF NOT EXISTS public.hse_org_unit (
  id BIGSERIAL PRIMARY KEY,
  org_name VARCHAR(200),
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS public.employee_assignment (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES public.employee(id),
  org_unit_id BIGINT,
  position_id BIGINT,
  supervisor_id BIGINT,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) DEFAULT 'active',
  dept_name VARCHAR(200),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
