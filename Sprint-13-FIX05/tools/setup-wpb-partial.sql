-- FIX05 WP-B 隔离 Schema 测试夹具（仅用于 test_hse_fix05_partial；不是生产迁移）
CREATE TABLE public.users (id integer PRIMARY KEY, phone text);
CREATE TABLE public.employee (id integer PRIMARY KEY, name text);
CREATE TABLE public.employee_assignment (id integer PRIMARY KEY);
CREATE TABLE public.hse_org_unit (id integer PRIMARY KEY);
CREATE TABLE public.hazards (id integer PRIMARY KEY, client_request_id text);
CREATE TABLE public.accidents (id integer PRIMARY KEY);
INSERT INTO public.users (id, phone) VALUES (1, NULL), (2, NULL);
INSERT INTO public.accidents (id) VALUES (1);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fix05_ro') THEN
    CREATE ROLE fix05_ro LOGIN;
  END IF;
END $$;
GRANT CONNECT ON DATABASE test_hse_fix05_partial TO fix05_ro;
GRANT USAGE ON SCHEMA public TO fix05_ro;
GRANT SELECT ON public.users, public.hazards, public.accidents TO fix05_ro;
