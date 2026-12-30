-- FIX05 WP-B 隔离 Schema 测试夹具（仅用于 test_hse_fix05_base；空基础表 + 无业务表）
CREATE TABLE public.users (id integer PRIMARY KEY, phone text);
CREATE TABLE public.employee (id integer PRIMARY KEY, name text);
CREATE TABLE public.employee_assignment (id integer PRIMARY KEY);
CREATE TABLE public.hse_org_unit (id integer PRIMARY KEY);
