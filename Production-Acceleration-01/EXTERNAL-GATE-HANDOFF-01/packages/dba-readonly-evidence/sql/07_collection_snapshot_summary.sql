-- =============================================================================
-- 文件：07_collection_snapshot_summary.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-01 / B-02（采集归档头与汇总计数，供证据交接与签字）
-- 只读性质：仅 SELECT；不执行 DDL/DML。
-- 用途：在每份采集任务开始/结束时输出快照元数据与对象汇总计数，作为证据包输出文件的归档头；
--       与 DBA-READONLY-COLLECTION-CHECKLIST.md 逐项对应。
-- 输出字段说明：
--   g1 snapshot_header : capture_time / db_name / session_user / server_version /
--                        in_recovery / server_timezone / server_addr_masked / server_port
--   g2 object_summary  : object_kind / object_count（表/视图/函数/触发器/扩展/账本版本数）
-- 脱敏要求：server_addr 已掩码；不输出账号口令、连接串、业务明细。
-- 注意：本模板只生成生产侧快照元数据；未取得授权前生产结果记 NOT_CONFIRMED / NOT_RUN。
-- =============================================================================

-- g1：快照归档头（只读；IP 掩码）
SELECT
    now()                                                           AS capture_time,
    current_database()                                              AS db_name,
    session_user                                                    AS session_user,
    current_setting('server_version')                               AS server_version,
    pg_is_in_recovery()                                             AS in_recovery,
    current_setting('TimeZone')                                     AS server_timezone,
    regexp_replace(COALESCE(inet_server_addr()::text, ''), '^(\d+\.\d+)\..*$', '\1.x.x.x')
                                                                    AS server_addr_masked,
    inet_server_port()                                              AS server_port
;

-- g2：对象汇总计数（只读；稳定输出，供清单核对）
SELECT 'table'                                                    AS object_kind,
       COUNT(*)                                                   AS object_count
FROM information_schema.tables
WHERE table_schema = 'public'
UNION ALL
SELECT 'view', COUNT(*)
FROM information_schema.views
WHERE table_schema = 'public'
UNION ALL
SELECT 'extension', COUNT(*)
FROM pg_extension
UNION ALL
SELECT 'function', COUNT(*)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
UNION ALL
SELECT 'trigger', COUNT(*)
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname = 'public'
UNION ALL
SELECT 'ledger_migration_version',
       CASE WHEN to_regclass('public.schema_migrations') IS NOT NULL
            THEN (SELECT COUNT(*) FROM public.schema_migrations)
            ELSE 0 END
ORDER BY object_kind
;
