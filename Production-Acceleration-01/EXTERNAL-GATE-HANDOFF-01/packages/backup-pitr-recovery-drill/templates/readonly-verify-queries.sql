-- =============================================================================
-- HSE 隔离恢复实例 · 恢复后只读核对 SQL 模板（仅 SELECT，不写库）
--
-- 适用对象：授权后在【隔离恢复实例】上执行；使用只读账号 / 只读事务。
-- 安全约束：
--   * 本文件只包含 SELECT / 目录视图查询；不含 INSERT/UPDATE/DELETE/DDL；
--   * 不在生产实例执行；不读取业务明细，仅取版本、对象、账本、行数、序列、指纹；
--   * 表名/关键表清单为模板占位，授权窗口由 DBA 按实际库适配；
--   * 本 SQL 模板【未声明已执行】；本轮无任何数据库连接或实测结果。
--
-- 建议执行方式（授权后，由 DBA 在隔离实例上运行）：
--   psql "<readonly-dsn>" -X -v ON_ERROR_STOP=1 -f readonly-verify-queries.sql
-- 会话起始可先设置只读：
--   SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;
--   SET default_transaction_read_only = on;
-- =============================================================================

-- -----------------------------------------------------------------------------
-- V-1 PG 版本 / 版本号 / 是否处于恢复态
-- -----------------------------------------------------------------------------
SELECT
    current_setting('server_version')      AS server_version,
    current_setting('server_version_num')  AS server_version_num,
    current_database()                     AS current_database,
    current_user                           AS current_user,
    inet_server_addr()                     AS server_addr,
    inet_server_port()                     AS server_port,
    pg_is_in_recovery()                    AS pg_is_in_recovery;

-- -----------------------------------------------------------------------------
-- V-2 扩展安装状态（重点：pgcrypto 等，按实际基线增删）
-- -----------------------------------------------------------------------------
SELECT e.extname, e.extversion, n.nspname AS schema_name
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname;

SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name IN ('pgcrypto')   -- 按需补充基线要求的扩展
ORDER BY name;

-- -----------------------------------------------------------------------------
-- V-3 public Schema 对象清单（表 / 视图 / 函数 / 类型）
-- -----------------------------------------------------------------------------
SELECT table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

SELECT routine_name, data_type
FROM information_schema.routines
WHERE routine_schema = 'public'
ORDER BY routine_name;

SELECT t.typname
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname;

-- -----------------------------------------------------------------------------
-- V-4 迁移账本 public.schema_migrations
-- 若账本表名/列名不同，先只读查 information_schema.columns 确认后再适配。
-- -----------------------------------------------------------------------------
SELECT to_regclass('public.schema_migrations') AS ledger_table_exists;

SELECT version, name, sha256, execution_ms, applied_at
FROM public.schema_migrations
ORDER BY version;

-- 账本一致性辅助核对：版本是否重复、是否按序
SELECT version, count(*) AS cnt
FROM public.schema_migrations
GROUP BY version
HAVING count(*) > 1;

-- -----------------------------------------------------------------------------
-- V-5 关键表行数（逐表核对；表名占位需按基线替换）
-- 说明：此处仅统计行数，不读取业务明细；行数差异须结合备份时间点解释。
-- -----------------------------------------------------------------------------
-- 示例：将下列表替换为实际关键表（隐患/整改/三违/组织人员/培训/附件/审计日志等）
-- SELECT 'hazards'              AS table_name, count(*) AS row_count FROM public.hazards
-- UNION ALL
-- SELECT 'rectification_task'    AS table_name, count(*) AS row_count FROM public.rectification_task
-- UNION ALL
-- SELECT 'violation_records'     AS table_name, count(*) AS row_count FROM public.violation_records
-- UNION ALL
-- SELECT 'sys_operation_log'     AS table_name, count(*) AS row_count FROM public.sys_operation_log
-- ORDER BY table_name;

-- 通用规模估算（pg_stat 用户表，只读统计）
SELECT relname, n_live_tup, last_vacuum, last_analyze
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY relname;

-- -----------------------------------------------------------------------------
-- V-6 序列当前值 / 上限
-- -----------------------------------------------------------------------------
SELECT sequence_name, sequence_schema,
       start_value, minimum_value, maximum_value, increment
FROM information_schema.sequences
WHERE sequence_schema = 'public'
ORDER BY sequence_name;

-- 序列当前值（已使用序列；未使用序列 nextval 不在只读查询中调用）
SELECT c.relname AS sequence_name,
       s.seqtypid::regtype AS data_type,
       s.seqstart AS start_value,
       s.seqmax   AS max_value
FROM pg_sequence s
JOIN pg_class c ON c.oid = s.seqrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
ORDER BY c.relname;

-- -----------------------------------------------------------------------------
-- V-7 约束与索引指纹（主键 / 唯一 / 外键 / 检查约束 / 索引数量）
-- -----------------------------------------------------------------------------
SELECT conname, contype, relname AS table_name
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace n ON n.oid = rel.relnamespace
WHERE n.nspname = 'public'
ORDER BY relname, conname;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- -----------------------------------------------------------------------------
-- V-8 当前账号权限（核对演练账号为最小权限，不沿用生产高权限）
-- -----------------------------------------------------------------------------
SELECT current_user, session_user,
       rolsuper, rolcreatedb, rolcreaterole, rolcanlogin
FROM pg_roles
WHERE rolname = current_user;

-- -----------------------------------------------------------------------------
-- 备注：以上查询结果应脱敏归档，仅保留版本/对象/账本/行数/序列/指纹等核对信息；
-- 不在结果中输出密码、连接串、业务明细。基线未取得前，隔离实例结果不判 PASS。
-- =============================================================================
