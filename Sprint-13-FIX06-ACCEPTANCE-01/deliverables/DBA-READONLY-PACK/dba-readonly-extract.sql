-- HSE-Sprint-13-FIX06-ACCEPTANCE-01 正式数据库一次性只读核验 SQL
-- 重点新增：public.hazard_versions 结构、PK/FK/唯一约束、重复版本与孤儿行核验，以及迁移账本/Outbox/权限盘点。
-- 使用：psql -h <host> -p <port> -U <readonly_user> -d <db> -X -v ON_ERROR_STOP=1 -f dba-readonly-extract.sql > dba-readonly-extract.txt
-- 说明：
--   1) 本文件只执行只读目录查询、SELECT 与只读匿名块，不包含任何生产 DDL/DML/写操作；
--   2) 连接后强制 default_transaction_read_only=on 并开启只读事务；
--   3) 输出仅含 Schema 元数据、迁移账本内容、行数与聚合预检，不含业务行明细；
--   4) 可选业务表不假定存在；每张表逐表输出状态：
--        TABLE_STATUS|<table>|MISSING                              （表不存在）
--        TABLE_STATUS|<table>|EXISTS_EMPTY|<0>                     （表存在但为空）
--        TABLE_STATUS|<table>|EXISTS_NONEMPTY|<count>              （表存在且非空）
--        TABLE_STATUS|<table>|QUERY_FAILED|<SQLSTATE>|<message>    （表存在但查询失败，如权限/列不兼容）
--      单表缺失/失败不会中断整个盘点；
--   5) 不在脚本中硬编码或打印任何口令/角色口令哈希。

\set ON_ERROR_STOP on
\pset pager off
\pset footer off
SET default_transaction_read_only = on;
BEGIN READ ONLY;

\echo '=== SECTION 00: IDENTITY ==='
SELECT current_database() AS database_name, current_user AS db_user, version() AS server_version,
       current_setting('default_transaction_read_only') AS default_read_only;

\echo '=== SECTION 01: TABLES (public) ==='
\copy (SELECT table_name, table_type FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 02: COLUMNS (public) ==='
\copy (SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default, character_maximum_length, numeric_precision, numeric_scale, is_identity, is_generated, generation_expression FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 03: CONSTRAINTS (public) ==='
\copy (SELECT conname, contype, conrelid::regclass::text AS table_name, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY table_name, conname) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 04: INDEXES (public) ==='
\copy (SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename, indexname) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 05A: SEQUENCES ==='
\copy (SELECT sequencename AS object_name, data_type AS detail FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 05B: VIEWS ==='
\copy (SELECT table_name AS object_name FROM information_schema.views WHERE table_schema='public' ORDER BY table_name) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 05C: ROUTINES ==='
\copy (SELECT p.proname AS object_name, pg_get_function_identity_arguments(p.oid) AS detail FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' ORDER BY p.proname, detail) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 05D: TRIGGERS ==='
\copy (SELECT c.relname || '.' || t.tgname AS object_name, pg_get_triggerdef(t.oid) AS detail FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname, t.tgname) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 06: ROLE TABLE PRIVILEGES (public) ==='
\copy (SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' ORDER BY table_name, grantee, privilege_type) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 07: ROLE MEMBERSHIPS (sanitized, no password hashes) ==='
\copy (SELECT r.rolname AS role_name, m.rolname AS member_name, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin FROM pg_roles r LEFT JOIN pg_auth_members am ON am.roleid=r.oid LEFT JOIN pg_roles m ON m.oid=am.member ORDER BY r.rolname, m.rolname) TO STDOUT WITH CSV HEADER

\echo '=== SECTION 08: MIGRATION LEDGER TABLES (optional, per-table status) ==='
DO $fix05_ledger$
DECLARE
  t text;
  c bigint;
  r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['schema_migrations','migration_ledger','r04_legacy_migration_ledger','dual_deploy_audit'] LOOP
    BEGIN
      IF to_regclass(format('public.%I', t)) IS NULL THEN
        RAISE NOTICE 'LEDGER|%|MISSING', t;
        CONTINUE;
      END IF;
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO c;
      IF c = 0 THEN
        RAISE NOTICE 'LEDGER|%|EXISTS_EMPTY|0', t;
      ELSE
        RAISE NOTICE 'LEDGER|%|EXISTS_NONEMPTY|%', t, c;
        FOR r IN EXECUTE format('SELECT row_to_json(x)::text AS j FROM public.%I x', t) LOOP
          RAISE NOTICE 'LEDGER_ROW|%|%', t, r.j;
        END LOOP;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'LEDGER|%|QUERY_FAILED|%|%', t, SQLSTATE, SQLERRM;
    END;
  END LOOP;
END
$fix05_ledger$;

\echo '=== SECTION 09: BASELINE / RISK OBJECT EXISTENCE ==='
SELECT t.obj, to_regclass('public.' || t.obj) IS NOT NULL AS exists
FROM (VALUES ('users'),('employee'),('employee_assignment'),('hse_org_unit'),('hazards'),('accidents'),('violation_records'),
             ('pg_sync_outbox'),('external_record_map'),('biz_attachments'),('sys_operation_log'),('schema_migrations'),
             ('hazard_versions'),('hazard_attachments'),('migration_011_hazard_version_remap')) AS t(obj)
ORDER BY t.obj;

\echo '=== SECTION 09B: TABLE STATUS (optional tables: MISSING / EXISTS_EMPTY / EXISTS_NONEMPTY / QUERY_FAILED) ==='
DO $fix05_tables$
DECLARE
  t text;
  c bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','employee','employee_assignment','hse_org_unit','hse_org_unit_member','hazards','hazard_versions','hazard_attachments','migration_011_hazard_version_remap','accidents','accident_investigations','accident_rectifications','violation_records','pg_sync_outbox','external_record_map','biz_attachments','sys_operation_log','schema_migrations','migration_ledger','r04_legacy_migration_ledger','dual_deploy_audit'] LOOP
    BEGIN
      IF to_regclass(format('public.%I', t)) IS NULL THEN
        RAISE NOTICE 'TABLE_STATUS|%|MISSING', t;
        CONTINUE;
      END IF;
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO c;
      IF c = 0 THEN
        RAISE NOTICE 'TABLE_STATUS|%|EXISTS_EMPTY|0', t;
      ELSE
        RAISE NOTICE 'TABLE_STATUS|%|EXISTS_NONEMPTY|%', t, c;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'TABLE_STATUS|%|QUERY_FAILED|%|%', t, SQLSTATE, SQLERRM;
    END;
  END LOOP;
END
$fix05_tables$;

\echo '=== SECTION 10: DUPLICATE / NULL PRECHECK (read-only aggregates, optional) ==='
DO $fix05_precheck$
DECLARE
  tbl text;
  total_count bigint;
  non_null_count bigint;
  distinct_count bigint;
  label text;
  status text;
BEGIN
  -- hazards(client_request_id)
  BEGIN
    IF to_regclass('public.hazards') IS NULL THEN
      RAISE NOTICE 'PRECHECK|hazards(client_request_id)|MISSING';
    ELSE
      EXECUTE 'SELECT count(*) FROM public.hazards' INTO total_count;
      IF total_count = 0 THEN
        RAISE NOTICE 'PRECHECK|hazards(client_request_id)|EXISTS_EMPTY|total=0';
      ELSE
        EXECUTE 'SELECT count(client_request_id), count(DISTINCT client_request_id) FROM public.hazards' INTO non_null_count, distinct_count;
        RAISE NOTICE 'PRECHECK|hazards(client_request_id)|OK|total=%|non_null=%|duplicate_non_null=%', total_count, non_null_count, non_null_count - distinct_count;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PRECHECK|hazards(client_request_id)|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
  END;

  -- pg_sync_outbox(aggregate_type, aggregate_id, sync_revision)
  BEGIN
    IF to_regclass('public.pg_sync_outbox') IS NULL THEN
      RAISE NOTICE 'PRECHECK|pg_sync_outbox(aggregate_type,aggregate_id,sync_revision)|MISSING';
    ELSE
      EXECUTE 'SELECT count(*) FROM public.pg_sync_outbox' INTO total_count;
      IF total_count = 0 THEN
        RAISE NOTICE 'PRECHECK|pg_sync_outbox(aggregate_type,aggregate_id,sync_revision)|EXISTS_EMPTY|total=0';
      ELSE
        EXECUTE 'SELECT count(*), count(DISTINCT (aggregate_type, aggregate_id, sync_revision)) FROM public.pg_sync_outbox' INTO non_null_count, distinct_count;
        RAISE NOTICE 'PRECHECK|pg_sync_outbox(aggregate_type,aggregate_id,sync_revision)|OK|total=%|distinct=%|duplicate=%', total_count, distinct_count, total_count - distinct_count;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PRECHECK|pg_sync_outbox(aggregate_type,aggregate_id,sync_revision)|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
  END;

  -- hazard_versions(hazard_id, version) 重复与孤儿行前置检查（FIX06-ACCEPTANCE-01）
  BEGIN
    IF to_regclass('public.hazard_versions') IS NULL THEN
      RAISE NOTICE 'PRECHECK|hazard_versions(hazard_id,version)|MISSING';
    ELSE
      EXECUTE 'SELECT count(*) FROM public.hazard_versions' INTO total_count;
      IF total_count = 0 THEN
        RAISE NOTICE 'PRECHECK|hazard_versions(hazard_id,version)|EXISTS_EMPTY|total=0';
      ELSE
        EXECUTE 'SELECT count(*) FROM (SELECT hazard_id, version FROM public.hazard_versions GROUP BY hazard_id, version HAVING count(*) > 1) d' INTO non_null_count;
        RAISE NOTICE 'PRECHECK|hazard_versions(hazard_id,version)|OK|total=%|duplicate_groups=%', total_count, non_null_count;
      END IF;
      IF to_regclass('public.hazards') IS NULL THEN
        RAISE NOTICE 'PRECHECK|hazard_versions(orphan hazard_id)|HAZARDS_TABLE_MISSING';
      ELSE
        EXECUTE 'SELECT count(*) FROM public.hazard_versions v LEFT JOIN public.hazards h ON h.id = v.hazard_id WHERE h.id IS NULL' INTO distinct_count;
        RAISE NOTICE 'PRECHECK|hazard_versions(orphan hazard_id)|total=%|orphan=%', total_count, distinct_count;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PRECHECK|hazard_versions(hazard_id,version)|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
  END;

  -- users(phone non-null duplicates)
  BEGIN
    IF to_regclass('public.users') IS NULL THEN
      RAISE NOTICE 'PRECHECK|users(phone non-null duplicates)|MISSING';
    ELSE
      EXECUTE 'SELECT count(*) FROM public.users' INTO total_count;
      IF total_count = 0 THEN
        RAISE NOTICE 'PRECHECK|users(phone non-null duplicates)|EXISTS_EMPTY|total=0';
      ELSE
        EXECUTE 'SELECT count(phone), count(DISTINCT phone) FROM public.users' INTO non_null_count, distinct_count;
        RAISE NOTICE 'PRECHECK|users(phone non-null duplicates)|OK|total=%|non_null=%|duplicate_non_null=%', total_count, non_null_count, non_null_count - distinct_count;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PRECHECK|users(phone non-null duplicates)|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
  END;
END
$fix05_precheck$;

\echo '=== SECTION 11: ROW COUNTS (selected core tables, optional, per-table status) ==='
DO $fix05_counts$
DECLARE
  t text;
  c bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','employee','hazards','hazard_versions','hazard_attachments','migration_011_hazard_version_remap','accidents','violation_records','pg_sync_outbox','external_record_map'] LOOP
    BEGIN
      IF to_regclass(format('public.%I', t)) IS NULL THEN
        RAISE NOTICE 'ROW_COUNT|%|MISSING', t;
        CONTINUE;
      END IF;
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO c;
      IF c = 0 THEN
        RAISE NOTICE 'ROW_COUNT|%|EXISTS_EMPTY|0', t;
      ELSE
        RAISE NOTICE 'ROW_COUNT|%|EXISTS_NONEMPTY|%', t, c;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'ROW_COUNT|%|QUERY_FAILED|%|%', t, SQLSTATE, SQLERRM;
    END;
  END LOOP;
END
$fix05_counts$;

\echo '=== SECTION 12: OUTBOX / EXTERNAL MAP STATUS BREAKDOWN (optional, per-table status) ==='
DO $fix06_outbox_status$
DECLARE
  r record;
  has_col boolean;
BEGIN
  IF to_regclass('public.pg_sync_outbox') IS NULL THEN
    RAISE NOTICE 'OUTBOX_STATUS|pg_sync_outbox|MISSING';
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='pg_sync_outbox' AND column_name='status'
    ) INTO has_col;
    IF NOT has_col THEN
      RAISE NOTICE 'OUTBOX_STATUS|pg_sync_outbox|COLUMN_MISSING|status';
    ELSE
      BEGIN
        FOR r IN EXECUTE 'SELECT coalesce(status,''<NULL>'') AS status, count(*) AS cnt FROM public.pg_sync_outbox GROUP BY coalesce(status,''<NULL>'') ORDER BY status' LOOP
          RAISE NOTICE 'OUTBOX_STATUS|pg_sync_outbox|%|%', r.status, r.cnt;
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'OUTBOX_STATUS|pg_sync_outbox|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
      END;
    END IF;
  END IF;

  IF to_regclass('public.external_record_map') IS NULL THEN
    RAISE NOTICE 'MAP_STATUS|external_record_map|MISSING';
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='external_record_map' AND column_name='sync_status'
    ) INTO has_col;
    IF NOT has_col THEN
      RAISE NOTICE 'MAP_STATUS|external_record_map|COLUMN_MISSING|sync_status';
    ELSE
      BEGIN
        FOR r IN EXECUTE 'SELECT coalesce(sync_status,''<NULL>'') AS status, count(*) AS cnt FROM public.external_record_map GROUP BY coalesce(sync_status,''<NULL>'') ORDER BY status' LOOP
          RAISE NOTICE 'MAP_STATUS|external_record_map|%|%', r.status, r.cnt;
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'MAP_STATUS|external_record_map|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
      END;
    END IF;
  END IF;
END
$fix06_outbox_status$;

\echo '=== SECTION 13: HAZARD_VERSIONS AUDIT STRUCTURE & COMPATIBILITY ==='
DO $fix06_acc01_hazard_versions$
DECLARE
  col record;
  missing text;
  has_pk boolean;
  has_fk boolean;
  has_uniq boolean;
  has_idx boolean;
  dup_groups bigint;
  dup_rows bigint;
  orphan_rows bigint;
  total_rows bigint;
  bad_version_rows bigint;
  remap_rows bigint;
BEGIN
  IF to_regclass('public.hazard_versions') IS NULL THEN
    RAISE NOTICE 'HAZARD_VERSIONS|MISSING';
    RAISE NOTICE 'HAZARD_VERSIONS|NEEDS_MIGRATION|011_r04_hazard_versions_audit.sql';
    RETURN;
  END IF;

  RAISE NOTICE 'HAZARD_VERSIONS|PRESENT';
  FOR col IN
    SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='hazard_versions'
    ORDER BY ordinal_position
  LOOP
    RAISE NOTICE 'HV_COLUMN|%|%|len=%|nullable=%|default=%', col.column_name, col.data_type,
      coalesce(col.character_maximum_length::text, ''), col.is_nullable, coalesce(col.column_default, '');
  END LOOP;

  SELECT string_agg(e.col || ':' || e.typ, ', ' ORDER BY e.col) INTO missing
  FROM (VALUES
    ('id','bigint'), ('hazard_id','bigint'), ('version','character varying'),
    ('change_type','character varying'), ('change_summary','text'),
    ('changed_by','character varying'), ('created_at','timestamp with time zone')
  ) AS e(col, typ)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public' AND c.table_name='hazard_versions'
      AND c.column_name=e.col AND c.data_type=e.typ
  );
  IF missing IS NULL THEN
    RAISE NOTICE 'HV_SCHEMA_COMPAT|OK';
  ELSE
    RAISE NOTICE 'HV_SCHEMA_COMPAT|INCOMPATIBLE|missing_or_type_mismatch=%', missing;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname='hazard_versions' AND c.contype='p'
  ) INTO has_pk;
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='public' AND t.relname='hazard_versions' AND c.contype='f'
      AND c.confrelid='public.hazards'::regclass
      AND array_length(c.conkey,1)=1
      AND (SELECT a.attname FROM pg_attribute a WHERE a.attrelid=c.conrelid AND a.attnum=c.conkey[1])='hazard_id'
  ) INTO has_fk;
  SELECT EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND i.indrelid='public.hazard_versions'::regclass AND i.indisunique AND i.indisvalid
      AND pg_get_indexdef(i.indexrelid) LIKE '%(hazard_id, version)%'
  ) INTO has_uniq;
  SELECT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='hazard_versions' AND indexname='idx_hazard_versions_hazard'
  ) INTO has_idx;
  RAISE NOTICE 'HV_CONSTRAINTS|primary_key=%|fk_hazard_id=%|unique_hazard_version=%|idx_hazard_id=%', has_pk, has_fk, has_uniq, has_idx;

  BEGIN
    SELECT count(*) INTO total_rows FROM public.hazard_versions;
    SELECT count(*) INTO dup_groups FROM (
      SELECT hazard_id, version FROM public.hazard_versions GROUP BY hazard_id, version HAVING count(*) > 1
    ) d;
    SELECT coalesce(sum(cnt), 0) INTO dup_rows FROM (
      SELECT count(*) AS cnt FROM public.hazard_versions GROUP BY hazard_id, version HAVING count(*) > 1
    ) d;
    SELECT count(*) INTO bad_version_rows FROM public.hazard_versions WHERE version !~ '^[0-9]+\.[0-9]+$';
    RAISE NOTICE 'HV_DATA|total_rows=%|duplicate_groups=%|duplicate_rows=%|non_numeric_version_rows=%', total_rows, dup_groups, dup_rows, bad_version_rows;

    IF to_regclass('public.hazards') IS NULL THEN
      RAISE NOTICE 'HV_ORPHAN|HAZARDS_TABLE_MISSING';
    ELSE
      SELECT count(*) INTO orphan_rows FROM public.hazard_versions v LEFT JOIN public.hazards h ON h.id=v.hazard_id WHERE h.id IS NULL;
      RAISE NOTICE 'HV_ORPHAN|orphan_rows=%', orphan_rows;
    END IF;

    IF to_regclass('public.migration_011_hazard_version_remap') IS NULL THEN
      RAISE NOTICE 'HV_REMAP|MISSING';
    ELSE
      SELECT count(*) INTO remap_rows FROM public.migration_011_hazard_version_remap;
      RAISE NOTICE 'HV_REMAP|EXISTS|remapped_rows=%', remap_rows;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'HV_DATA|QUERY_FAILED|%|%', SQLSTATE, SQLERRM;
  END;
END
$fix06_acc01_hazard_versions$;
COMMIT;
\echo '=== DONE (READ-ONLY) ==='
