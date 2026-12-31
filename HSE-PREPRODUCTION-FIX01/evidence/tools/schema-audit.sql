WITH key_tables(name) AS (VALUES
 ('users'),('employee'),('hazards'),('hazard_versions'),('hazard_attachments'),('hse_rectifications'),('hse_reviews'),
 ('pg_sync_outbox'),('biz_attachments'),('wechat_user_bindings'),('grid_inspection_records'),
 ('training_records'),('training_plans'),('sys_operation_log'),('file_records'),('hse_org_unit'),('employee_assignment')
), checks AS (SELECT name, to_regclass('public.'||name) IS NOT NULL AS exists FROM key_tables)
SELECT 'key_tables_present='||count(*) FILTER (WHERE exists)||'/'||count(*) FROM checks;
WITH key_tables(name) AS (VALUES ('users'),('employee'),('hazards'),('hazard_versions'),('hazard_attachments'),('hse_rectifications'),('hse_reviews'),('pg_sync_outbox'),('biz_attachments'),('wechat_user_bindings'),('grid_inspection_records'),('training_records'),('training_plans'),('sys_operation_log'),('file_records'),('hse_org_unit'),('employee_assignment')) SELECT name, to_regclass('public.'||name) IS NOT NULL AS exists FROM key_tables ORDER BY name;
SELECT 'public_tables='||count(*) FROM pg_tables WHERE schemaname='public';
SELECT 'foreign_keys='||count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='f';
SELECT 'indexes='||count(*) FROM pg_indexes WHERE schemaname='public';
SELECT 'unique_constraints='||count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='u';
SELECT 'check_constraints='||count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='c';
SELECT 'primary_keys='||count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND c.contype='p';
SELECT 'migration_ledger='||string_agg(version||':'||left(sha256,12),',' ORDER BY version) FROM schema_migrations;

