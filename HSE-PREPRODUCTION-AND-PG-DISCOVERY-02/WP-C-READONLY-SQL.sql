-- HSE-UNIFIED-PRODUCTION-READINESS-01 WP-C
-- 生产 PostgreSQL 严格只读 Schema / 迁移兼容性核查脚本
-- 安全声明：
--   * 仅允许 SET / SHOW / SELECT / BEGIN READ ONLY / ROLLBACK；不创建临时表、视图、函数；
--   * 不执行任何 DDL / DML / TRUNCATE / VACUUM / ANALYZE / CALL / COPY TO 文件；
--   * 仅由项目所有者授权的只读账号，在 psql 中执行；执行前确认 default_transaction_read_only=on。
--
-- 用法（禁止把密码写入脚本、报告或 shell 历史）：
--   PGPASSWORD='<只读账号密码>' psql \
--     "host=<生产只读地址> port=5432 dbname=<生产库> user=<只读账号> sslmode=require" \
--     -v ON_ERROR_STOP=1 -P pager=off \
--     -f WP-C-READONLY-SQL.sql > WP-C-PRODUCTION-PG-SCHEMA-AUDIT-RAW.out 2>&1
--
-- 退出码与原始 *.out 必须一并归档；本文档不得以本地隔离 PG17 结果替代生产输出。

\set ON_ERROR_STOP on
SET default_transaction_read_only = on;
SET statement_timeout = '60s';
SET lock_timeout = '5s';
SET idle_in_transaction_session_timeout = '120s';
BEGIN TRANSACTION READ ONLY;

SELECT '00_environment' AS section, current_database() AS database, current_user AS current_user_name,
       session_user AS session_user_name, inet_server_addr() AS server_addr, inet_server_port() AS server_port,
       current_setting('server_version') AS server_version, current_setting('server_version_num') AS server_version_num,
       current_setting('transaction_read_only') AS transaction_read_only, now() AS checked_at;

SELECT '01_settings' AS section, name, setting, unit, source FROM pg_settings
WHERE name IN ('data_directory','config_file','hba_file','listen_addresses','port','max_connections','shared_buffers',
               'work_mem','maintenance_work_mem','wal_level','archive_mode','archive_command','log_timezone','TimeZone',
               'default_transaction_read_only','password_encryption','ssl','max_wal_size','checkpoint_timeout','statement_timeout')
ORDER BY name;

SELECT '02_roles_privileges' AS section, current_user AS role,
       has_database_privilege(current_database(), 'CONNECT') AS db_connect,
       has_schema_privilege('public','USAGE') AS public_usage,
       has_schema_privilege('public','CREATE') AS public_create,
       has_database_privilege(current_database(), 'CREATE') AS db_create,
       has_database_privilege(current_database(), 'TEMP') AS db_temp,
       current_setting('is_superuser') AS is_superuser;

SELECT '03_extensions' AS section, extname, extversion, n.nspname AS schema_name
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY extname;

SELECT '04_schemas' AS section, nspname, pg_get_userbyid(nspowner) AS owner
FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema' ORDER BY nspname;

SELECT '05_tables' AS section, n.nspname AS schema_name, c.relname AS table_name, c.relkind,
       pg_get_userbyid(c.relowner) AS owner, c.reltuples::bigint AS approx_rows,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3;

SELECT '06_columns' AS section, n.nspname AS schema_name, c.relname AS table_name, a.attnum, a.attname,
       format_type(a.atttypid, a.atttypmod) AS data_type, a.attnotnull,
       pg_get_expr(ad.adbin, ad.adrelid) AS default_expr, co.collname AS collation
FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum
LEFT JOIN pg_collation co ON co.oid=a.attcollation
WHERE c.relkind IN ('r','p') AND a.attnum > 0 AND NOT a.attisdropped
  AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3,4;

SELECT '07_indexes' AS section, n.nspname AS schema_name, c.relname AS table_name, ic.relname AS index_name,
       am.amname AS access_method, i.indisunique, i.indisprimary, i.indisexclusion, i.indisvalid, i.indisready, i.indislive,
       pg_get_indexdef(i.indexrelid) AS index_def, pg_get_expr(i.indpred, i.indrelid) AS predicate,
       (SELECT string_agg(pg_get_indexdef(i.indexrelid, k, true), ',' ORDER BY k) FROM generate_series(1, i.indnkeyatts) k) AS key_exprs,
       (SELECT string_agg(a.attname, ',' ORDER BY ord) FROM unnest(i.indkey::int2[]) WITH ORDINALITY u(attnum, ord)
         LEFT JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=u.attnum WHERE u.ord > i.indnkeyatts) AS include_columns,
       c.reloptions AS reloptions
FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class ic ON ic.oid=i.indexrelid
JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_am am ON am.oid=ic.relam
WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3,4;

SELECT '08_constraints' AS section, n.nspname AS schema_name, c.relname AS table_name, con.conname, con.contype,
       pg_get_constraintdef(con.oid) AS constraint_def
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3,4;

SELECT '09_triggers' AS section, n.nspname AS schema_name, c.relname AS table_name, t.tgname,
       pg_get_triggerdef(t.oid) AS trigger_def, t.tgenabled
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3,4;

SELECT '10_migration_history_objects' AS section, n.nspname AS schema_name, c.relname, c.relkind
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relname ILIKE '%migration%' OR c.relname ILIKE '%schema_migration%' OR c.relname ILIKE '%010_r04%' OR c.relname ILIKE '%011_r04%'
ORDER BY 2,3;

-- 010 迁移预期对象存在性（仅目录读取，不访问/修改业务表）
WITH expected_indexes(name) AS (VALUES
 ('ux_hazards_client_request_id'),('idx_hazards_township'),('idx_hazards_submitter'),('idx_hazards_assignee'),
 ('ux_gir_client_request_id'),('idx_gir_submitter'),('idx_gir_town'),
 ('ux_mobile_dispatch_client_request_id'),('idx_mobile_dispatch_assignee'),('idx_mobile_dispatch_assigner'),('idx_mobile_dispatch_record')
)
SELECT '11_expected_010_indexes' AS section, e.name AS expected_index, ic.relname AS found_index,
       n.nspname AS schema_name, c.relname AS table_name, pg_get_indexdef(i.indexrelid) AS actual_def
FROM expected_indexes e
LEFT JOIN pg_class ic ON ic.relname=e.name AND ic.relkind='i'
LEFT JOIN pg_namespace n ON n.oid=ic.relnamespace
LEFT JOIN pg_index i ON i.indexrelid=ic.oid
LEFT JOIN pg_class c ON c.oid=i.indrelid
ORDER BY e.name;

SELECT '12_named_index_conflicts' AS section, ic.relname AS index_name, count(*) OVER (PARTITION BY ic.relname) AS name_count,
       n.nspname AS schema_name, c.relname AS table_name, pg_get_indexdef(i.indexrelid) AS index_def
FROM pg_class ic JOIN pg_namespace n ON n.oid=ic.relnamespace JOIN pg_index i ON i.indexrelid=ic.oid
JOIN pg_class c ON c.oid=i.indrelid
WHERE ic.relkind='i' AND ic.relname IN ('ux_hazards_client_request_id','idx_hazards_township','idx_hazards_submitter','idx_hazards_assignee',
 'ux_gir_client_request_id','idx_gir_submitter','idx_gir_town',
 'ux_mobile_dispatch_client_request_id','idx_mobile_dispatch_assignee','idx_mobile_dispatch_assigner','idx_mobile_dispatch_record')
ORDER BY 1,2,3;

WITH expected_cols(table_name, column_name) AS (VALUES
 ('hazards','township'),('hazards','category'),('hazards','status'),('hazards','assigned_to_employee_id'),('hazards','created_at'),
 ('hazards','client_request_id'),('hazards','source'),('hazards','submitter_user_id'),('hazards','submitter_employee_id'),
 ('hazards','submitter_name'),('hazards','submitter_dept'),('hazards','assigned_by_employee_id'),('hazards','assign_note'),
 ('hazards','assigned_at'),('hazards','rectify_note'),('hazards','rectify_photos'),('hazards','rectified_at'),('hazards','review_note'),
 ('hazards','review_result'),('hazards','reviewer_employee_id'),('hazards','reviewed_at'),('hazards','patrol_record_id'),
 ('hazards','ai_fill'),('hazards','deleted_at'),
 ('mobile_dispatch_tasks','client_request_id'),('mobile_dispatch_tasks','assigner_employee_id'),('mobile_dispatch_tasks','assignee_employee_id'),
 ('mobile_dispatch_tasks','record_type'),('mobile_dispatch_tasks','record_id'),('mobile_dispatch_tasks','status'),('mobile_dispatch_tasks','created_at'),
 ('grid_inspection_records','submitter_employee_id'),('grid_inspection_records','created_at'),('grid_inspection_records','client_request_id'),
 ('grid_inspection_records','submitter_user_id'),('grid_inspection_records','submitter_name'),('grid_inspection_records','town'),
 ('grid_inspection_records','department'),('grid_inspection_records','status'),('grid_inspection_records','hazard_id'),
 ('grid_inspection_records','photos'),('grid_inspection_records','payload'),('grid_inspection_records','deleted_at'),
 ('training_activity_records','submitter_employee_id'),('training_activity_records','review_status'),
 ('training_activity_records','month'),('training_activity_records','record_status')
)
SELECT '13_expected_010_columns' AS section, ec.table_name, ec.column_name,
       a.attname IS NOT NULL AS column_exists, format_type(a.atttypid, a.atttypmod) AS data_type
FROM expected_cols ec
LEFT JOIN pg_class c ON c.relname=ec.table_name AND c.relkind IN ('r','p')
LEFT JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public'
LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=ec.column_name AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY ec.table_name, ec.column_name;

-- 011 迁移预期对象：public.hazard_versions / migration_011_hazard_version_remap
SELECT '14_011_expected_table' AS section, to_regclass('public.hazard_versions') AS hazard_versions_regclass,
       to_regclass('public.migration_011_hazard_version_remap') AS remap_regclass,
       CASE WHEN to_regclass('public.hazard_versions') IS NULL THEN 'MISSING' ELSE 'PRESENT' END AS hazard_versions_state;

WITH expected_columns(ord, column_name, data_type) AS (VALUES
 (1,'id','bigint'),(2,'hazard_id','bigint'),(3,'version','character varying'),(4,'change_type','character varying'),
 (5,'change_summary','text'),(6,'changed_by','character varying'),(7,'created_at','timestamp with time zone')
)
SELECT '14_011_expected_columns' AS section, e.ord, e.column_name, e.data_type AS expected_type,
       c.data_type AS actual_type, c.is_nullable, c.column_default,
       CASE WHEN c.column_name IS NULL THEN 'MISSING'
            WHEN c.data_type <> e.data_type THEN 'TYPE_CONFLICT'
            ELSE 'MATCH' END AS verdict
FROM expected_columns e
LEFT JOIN information_schema.columns c
  ON c.table_schema='public' AND c.table_name='hazard_versions' AND c.column_name=e.column_name
ORDER BY e.ord;

WITH expected_indexes(name) AS (VALUES
 ('idx_hazard_versions_hazard'),('ux_hazard_versions_hazard_version')
)
SELECT '14_011_expected_indexes' AS section, e.name AS expected_index, ic.relname AS found_index,
       n.nspname AS schema_name, c.relname AS table_name, i.indisunique, i.indisvalid,
       pg_get_indexdef(i.indexrelid) AS actual_def
FROM expected_indexes e
LEFT JOIN pg_class ic ON ic.relname=e.name AND ic.relkind='i'
LEFT JOIN pg_namespace n ON n.oid=ic.relnamespace
LEFT JOIN pg_index i ON i.indexrelid=ic.oid
LEFT JOIN pg_class c ON c.oid=i.indrelid
ORDER BY e.name;

SELECT '14_011_expected_constraints' AS section, con.conname, con.contype,
       pg_get_constraintdef(con.oid) AS constraint_def
FROM pg_constraint con JOIN pg_class t ON t.oid=con.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
WHERE n.nspname='public' AND t.relname='hazard_versions'
ORDER BY con.contype, con.conname;

SELECT '14_011_primary_key_check' AS section,
       EXISTS (
         SELECT 1
         FROM pg_constraint c
         JOIN pg_class t ON t.oid=c.conrelid
         JOIN pg_namespace n ON n.oid=t.relnamespace
         WHERE n.nspname='public' AND t.relname='hazard_versions' AND c.contype='p'
           AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=t.oid AND attname='id')]::smallint[]
       ) AS primary_key_on_id_present;

SELECT '14_011_fk_check' AS section,
       EXISTS (
         SELECT 1
         FROM pg_constraint c
         JOIN pg_class t ON t.oid=c.conrelid
         JOIN pg_namespace n ON n.oid=t.relnamespace
         WHERE n.nspname='public' AND t.relname='hazard_versions' AND c.contype='f'
           AND c.confrelid='public.hazards'::regclass AND array_length(c.conkey,1)=1
           AND (SELECT a.attname FROM pg_attribute a WHERE a.attrelid=c.conrelid AND a.attnum=c.conkey[1]) = 'hazard_id'
       ) AS fk_hazard_id_to_hazards_present;

-- 011 历史数据兼容性检查：仅在表存在时执行只读 SELECT；不修改任何行。
SELECT to_regclass('public.hazard_versions') IS NOT NULL AS has_hv,
       to_regclass('public.hazards') IS NOT NULL AS has_hazards \gset

\if :has_hv
SELECT '15_011_data_summary' AS section,
       (SELECT count(*) FROM public.hazard_versions) AS hazard_versions_rows,
       (SELECT count(DISTINCT hazard_id) FROM public.hazard_versions) AS distinct_hazard_ids,
       (SELECT count(*) FROM (
           SELECT hazard_id, version FROM public.hazard_versions GROUP BY hazard_id, version HAVING count(*) > 1
        ) d) AS duplicate_version_groups,
       (SELECT count(*) FROM public.hazard_versions WHERE version !~ '^[0-9]+\.[0-9]+$') AS non_numeric_version_rows,
       (SELECT count(*) FROM public.hazard_versions WHERE changed_by IN ('admin','unknown','system')) AS placeholder_actor_rows;
\if :has_hazards
SELECT '15_011_orphan_rows' AS section, count(*) AS orphan_count
FROM public.hazard_versions v LEFT JOIN public.hazards h ON h.id=v.hazard_id WHERE h.id IS NULL;
SELECT '15_011_duplicate_samples' AS section, hazard_id, version, count(*) AS dup_count,
       min(created_at) AS first_created_at, max(created_at) AS last_created_at, array_agg(id ORDER BY created_at, id) AS row_ids
FROM public.hazard_versions GROUP BY hazard_id, version HAVING count(*) > 1
ORDER BY dup_count DESC, hazard_id LIMIT 20;
SELECT '15_011_orphan_samples' AS section, v.id, v.hazard_id, v.version, v.created_at
FROM public.hazard_versions v LEFT JOIN public.hazards h ON h.id=v.hazard_id WHERE h.id IS NULL
ORDER BY v.hazard_id, v.created_at, v.id LIMIT 20;
\else
SELECT '15_011_orphan_rows' AS section, 'HAZARDS_TABLE_MISSING' AS note;
\endif
\else
SELECT '15_011_data_summary' AS section, 'HAZARD_VERSIONS_TABLE_ABSENT' AS note;
\endif

-- 16: 现有隐患、附件、审计、Outbox 结构定位（只读目录查询）
SELECT '16_key_tables_presence' AS section, t.name AS table_name,
       to_regclass('public.' || t.name) IS NOT NULL AS present
FROM (VALUES ('hazards'),('hazard_versions'),('biz_attachments'),('pg_sync_outbox'),
             ('mobile_dispatch_tasks'),('grid_inspection_records'),('wechat_user_bindings'),
             ('training_activity_records'),('employee_induction_records'),('external_record_map')) AS t(name)
ORDER BY t.name;

SELECT '16_audit_like_tables' AS section, n.nspname AS schema_name, c.relname AS table_name,
       c.reltuples::bigint AS approx_rows, c.relkind
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind IN ('r','p') AND (c.relname ILIKE '%audit%' OR c.relname ILIKE '%operation_log%' OR c.relname ILIKE '%outbox%')
  AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3;

SELECT '17_table_privileges_for_current_role' AS section, n.nspname AS schema_name, c.relname AS table_name,
       has_table_privilege(c.oid,'SELECT') AS can_select, has_table_privilege(c.oid,'INSERT') AS can_insert,
       has_table_privilege(c.oid,'UPDATE') AS can_update, has_table_privilege(c.oid,'DELETE') AS can_delete,
       has_table_privilege(c.oid,'TRUNCATE') AS can_truncate, has_table_privilege(c.oid,'REFERENCES') AS can_references,
       has_table_privilege(c.oid,'TRIGGER') AS can_trigger
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind IN ('r','p','v','m') AND n.nspname NOT IN ('pg_catalog','information_schema','pg_toast')
ORDER BY 2,3;

SELECT '18_sequences' AS section, n.nspname AS schema_name, c.relname AS sequence_name,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S'
ORDER BY 2,3;

SELECT '19_functions_triggers_required' AS section, n.nspname AS schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND (p.proname ILIKE '%migration%' OR p.proname ILIKE '%fingerprint%' OR p.proname ILIKE '%opclass%')
ORDER BY 2,3;

SELECT '20_readonly_transaction_guard' AS section, current_setting('transaction_read_only') AS transaction_read_only,
       current_setting('default_transaction_read_only') AS default_transaction_read_only;

ROLLBACK;
SELECT '21_readonly_session_end' AS section, current_setting('transaction_read_only') AS transaction_read_only_after_rollback;
