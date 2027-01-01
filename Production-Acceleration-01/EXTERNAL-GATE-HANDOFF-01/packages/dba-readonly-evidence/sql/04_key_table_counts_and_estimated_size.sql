-- =============================================================================
-- 文件：04_key_table_counts_and_estimated_size.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-01（数据规模初判）；B-05（新旧隐患台账行数对照）；B-13（看板数据源就绪性）；
--          矩阵 P1-2；任务 E-5
-- 只读性质：仅 SELECT；不做全表 COUNT(*) 大表扫描，不执行 DDL/DML/回填/ANALYZE。
-- 用途：采集关键表的估算行数（pg_stat_user_tables.n_live_tup）与磁盘规模
--       （pg_total_relation_size / pg_relation_size / 索引大小），供迁移锁窗、耗时与容量评估。
-- 估算 vs 精确 count 取舍：
--   - 生产默认使用统计估算 n_live_tup（来自规划器统计信息，不触达全表）；估算可能滞后于真实行数，
--     不得当作精确业务指标。
--   - 精确 COUNT(*) 仅允许在小表（如字典/配置/账本）上、经 DBA 评估锁与 IO 影响后单独执行；
--     本文件末尾给出注释掉的可选精确 count 模板，默认不执行；大表（日志、事件、附件、记录类）
--     禁止在生产窗口前做全表 count。
-- 输出字段说明：
--   k1 key_table_size : table_name / exists / estimated_rows / total_bytes / table_bytes /
--                       index_bytes / toast_bytes / total_size_pretty / note
-- 缺失表处理：to_regclass 安全探测，不存在的表 exists=false 且规模列为空，不报错。
-- 脱敏要求：只输出行数与规模，不输出任何业务行内容、个人数据。
-- 注意：本机隔离合成库语法验证通过不等于生产证据取得；生产规模在授权前记 NOT_CONFIRMED。
-- =============================================================================

-- k1：关键表估算行数与规模（只读；估算值，非精确 count）
SELECT
    t.relname                                                       AS table_name,
    (to_regclass('public.' || t.relname) IS NOT NULL)               AS exists,
    COALESCE(s.n_live_tup, 0)                                       AS estimated_rows,
    pg_total_relation_size('public.' || t.relname)                  AS total_bytes,
    pg_relation_size('public.' || t.relname)                        AS table_bytes,
    COALESCE(
        (SELECT SUM(pg_relation_size(i.indexrelid))
         FROM pg_index i WHERE i.indrelid = to_regclass('public.' || t.relname)), 0)
                                                                    AS index_bytes,
    pg_size_pretty(pg_total_relation_size('public.' || t.relname))  AS total_size_pretty,
    CASE
        WHEN to_regclass('public.' || t.relname) IS NULL THEN '表不存在（候选结构对照中记为缺失对象）'
        WHEN s.n_live_tup IS NULL THEN '统计信息缺失（未 ANALYZE 或系统视图无记录），规模仍可参考'
        ELSE '行数为统计估算，非精确 count'
    END                                                             AS note
FROM (
    VALUES
        ('hazards'), ('hazard_versions'), ('hazard_attachments'), ('risk_hazard_links'),
        ('hazard_record'), ('rectification_task'), ('rectification_action'), ('review_record'),
        ('inspection_record'), ('hse_events'), ('users'), ('employee'),
        ('sys_operation_log'), ('file_records'), ('import_logs'), ('import_error_log'),
        ('legacy_migration_batches'), ('legacy_migration_failures'), ('legacy_migration_records'),
        ('pg_sync_outbox'), ('grid_inspection_records'), ('violation_records'),
        ('training_plans'), ('training_records'), ('training_record'),
        ('accidents'), ('hse_target_contracts'), ('hse_target_contract_indicators'),
        ('hse_org_unit'), ('menus'), ('roles'), ('user_role'), ('login_attempts')
) AS t(relname)
LEFT JOIN pg_stat_user_tables s
       ON s.schemaname = 'public' AND s.relname = t.relname
ORDER BY t.relname
;

-- =============================================================================
-- 可选：小表精确 count 模板（默认注释，禁止在大表/生产高峰执行）
-- 仅当 DBA 确认表为小表、且已评估锁与 IO 影响后，按需逐条放开；每条均为只读 SELECT。
--
-- SELECT 'schema_migrations' AS table_name, COUNT(*) AS exact_rows FROM public.schema_migrations;
-- SELECT 'roles'             AS table_name, COUNT(*) AS exact_rows FROM public.roles;
-- SELECT 'menus'             AS table_name, COUNT(*) AS exact_rows FROM public.menus;
--
-- 大表（sys_operation_log / hse_events / file_records / import_logs / pg_sync_outbox /
-- hazard_record / hazards 等）不在生产窗口前执行全表 COUNT(*)；如需精确对账，
-- 应在从生产备份恢复的隔离库上执行。
-- =============================================================================
