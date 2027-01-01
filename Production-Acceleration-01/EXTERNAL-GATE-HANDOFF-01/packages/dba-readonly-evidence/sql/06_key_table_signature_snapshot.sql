-- =============================================================================
-- 文件：06_key_table_signature_snapshot.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-01（关键表结构指纹）；B-05（新旧隐患三代表结构对照）；O-1/O-2/O-3
-- 只读性质：仅 SELECT；不执行 DDL/DML/回填/加列。
-- 用途：针对首发与隐患/事故/账号/日志相关关键表，输出列签名（类型/可空/默认值）与索引、
--       外键存在标记，作为与候选结构（CANDIDATE-SCHEMA-COMPARISON-TEMPLATE.md）逐项对照的
--       生产侧快照。
-- 输出字段说明：
--   t1 key_table_columns : table_name / column_name / ordinal_position / data_type / udt_name /
--                          char_length / is_nullable / column_default
--   t2 key_table_indexes : table_name / index_name / is_unique / is_primary / index_definition
--   t3 key_table_fks     : table_name / constraint_name / foreign_table / column_names
-- 缺失表处理：表不存在时 t1 不返回该行；列探测基于 information_schema，安全不报错。
-- 脱敏要求：仅结构元数据，不输出业务行；默认值/定义中如有账号、主机、连接串，归档前掩码。
-- 注意：本文件不假设生产已落地 pending-approval 关联列；列是否存在以 t1 实测为准。
--       本机隔离合成库语法验证通过不等于生产证据取得。
-- =============================================================================

-- t1：关键表列签名（只读；稳定排序）
SELECT
    c.table_name                                                    AS table_name,
    c.column_name                                                   AS column_name,
    c.ordinal_position                                              AS ordinal_position,
    c.data_type                                                     AS data_type,
    c.udt_name                                                      AS udt_name,
    c.character_maximum_length                                       AS char_length,
    c.is_nullable                                                   AS is_nullable,
    c.column_default                                                AS column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
        'hazards', 'hazard_versions', 'hazard_attachments',
        'hazard_record', 'rectification_task', 'rectification_action', 'review_record',
        'inspection_record', 'hse_events', 'users', 'employee', 'sys_operation_log'
  )
ORDER BY c.table_name, c.ordinal_position
;

-- t2：关键表索引清单（只读）
SELECT
    c.relname                                                       AS table_name,
    i.relname                                                       AS index_name,
    ix.indisunique                                                  AS is_unique,
    ix.indisprimary                                                 AS is_primary,
    pg_get_indexdef(ix.indexrelid)                                  AS index_definition
FROM pg_index ix
JOIN pg_class i  ON i.oid = ix.indexrelid
JOIN pg_class c  ON c.oid = ix.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
        'hazards', 'hazard_versions', 'hazard_attachments',
        'hazard_record', 'rectification_task', 'rectification_action', 'review_record',
        'inspection_record', 'hse_events', 'users', 'employee', 'sys_operation_log'
  )
ORDER BY c.relname, i.relname
;

-- t3：关键表外键清单（只读；B 代隐患表通常无 FK，缺失即结果集为空）
SELECT
    tc.table_name                                                   AS table_name,
    tc.constraint_name                                              AS constraint_name,
    ccu.table_name                                                  AS foreign_table,
    string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS column_names
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_name = tc.constraint_name
 AND kcu.table_schema = tc.table_schema
 AND kcu.table_name   = tc.table_name
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
 AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
  AND tc.table_name IN (
        'hazards', 'hazard_versions', 'hazard_attachments',
        'hazard_record', 'rectification_task', 'rectification_action', 'review_record',
        'inspection_record', 'hse_events', 'users', 'employee', 'sys_operation_log'
  )
GROUP BY tc.table_name, tc.constraint_name, ccu.table_name
ORDER BY tc.table_name, tc.constraint_name
;
