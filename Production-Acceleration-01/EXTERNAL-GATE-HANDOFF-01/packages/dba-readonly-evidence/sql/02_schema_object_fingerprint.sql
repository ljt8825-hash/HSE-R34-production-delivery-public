-- =============================================================================
-- 文件：02_schema_object_fingerprint.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-01（Schema / 表 / 约束 / 索引 / 视图 / 函数 / 触发器指纹基线）；
--          PA01 DBA-3 / DBA-5；矩阵 P1-1；任务 E-3 / E-4
-- 只读性质：仅 SELECT（information_schema / pg_catalog）；不建表、不写对象、不执行 DDL/DML。
-- 用途：采集 public（及其余非系统 schema）下的表、列、主键、外键、唯一约束、索引、视图、
--       函数、触发器的稳定排序清单，作为可复算的结构指纹基线；供与候选结构逐项对照。
-- 输出字段说明：
--   s1 schemas            : schema_name / schema_owner
--   s2 tables            : schema_name / table_name / table_type / estimated_rows
--   s3 columns           : schema_name / table_name / column_name / ordinal_position /
--                          data_type / udt_name / character_maximum_length / is_nullable /
--                          column_default
--   s4 primary keys      : schema_name / table_name / constraint_name / column_names
--   s5 foreign keys      : schema_name / table_name / constraint_name / column_names /
--                          foreign_table / foreign_columns / delete_rule
--   s6 unique constraints: schema_name / table_name / constraint_name / column_names
--   s7 indexes           : schema_name / table_name / index_name / is_unique / is_primary /
--                          index_definition
--   s8 views             : schema_name / view_name / definition
--   s9 functions         : schema_name / function_name / arguments / returns / security_type
--   s10 triggers         : schema_name / table_name / trigger_name / event_manipulation /
--                          action_timing / trigger_function
-- 指纹复算口径：所有结果集均按稳定键排序；DBA 将每份输出按固定列顺序导出为 CSV/文本后，
--              对文件计算 SHA256 即可复算对象清单指纹；本文件不在库内生成哈希（不依赖 pgcrypto）。
-- 脱敏要求：不输出业务明细；函数/触发器定义中若含主机名、IP、账号、连接串，归档前掩码。
-- 注意：本文件不假设生产一定存在任何业务表；对象不存在时对应结果集为空，属可读结果。
--       本机隔离合成库语法验证通过不等于生产证据取得。
-- =============================================================================

-- s1：Schema 清单（排除系统 schema；稳定排序）
SELECT
    n.nspname                                                       AS schema_name,
    pg_get_userbyid(n.nspowner)                                      AS schema_owner
FROM pg_namespace n
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
ORDER BY n.nspname
;

-- s2：表清单（含视图；n_live_tup 为统计估算，不做全表 count）
SELECT
    c.table_schema                                                  AS schema_name,
    c.table_name                                                   AS table_name,
    c.table_type                                                    AS table_type,
    COALESCE(s.n_live_tup, 0)                                       AS estimated_rows
FROM information_schema.tables c
LEFT JOIN pg_stat_user_tables s
       ON s.schemaname = c.table_schema AND s.relname = c.table_name
WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
  AND c.table_schema NOT LIKE 'pg_toast%'
ORDER BY c.table_schema, c.table_name
;

-- s3：列清单（稳定排序；不含业务数据）
SELECT
    c.table_schema                                                  AS schema_name,
    c.table_name                                                    AS table_name,
    c.column_name                                                   AS column_name,
    c.ordinal_position                                              AS ordinal_position,
    c.data_type                                                     AS data_type,
    c.udt_name                                                      AS udt_name,
    c.character_maximum_length                                      AS character_maximum_length,
    c.is_nullable                                                   AS is_nullable,
    c.column_default                                                AS column_default
FROM information_schema.columns c
WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
  AND c.table_schema NOT LIKE 'pg_toast%'
ORDER BY c.table_schema, c.table_name, c.ordinal_position
;

-- s4：主键约束（列名数组按序拼接）
SELECT
    tc.table_schema                                                 AS schema_name,
    tc.table_name                                                   AS table_name,
    tc.constraint_name                                              AS constraint_name,
    string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS column_names
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_name = tc.constraint_name
 AND kcu.table_schema = tc.table_schema
 AND kcu.table_name   = tc.table_name
WHERE tc.constraint_type = 'PRIMARY KEY'
  AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
GROUP BY tc.table_schema, tc.table_name, tc.constraint_name
ORDER BY tc.table_schema, tc.table_name, tc.constraint_name
;

-- s5：外键约束（含引用目标与删除规则；无 FK 的表不出现在结果集）
SELECT
    tc.table_schema                                                 AS schema_name,
    tc.table_name                                                   AS table_name,
    tc.constraint_name                                              AS constraint_name,
    string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS column_names,
    ccu.table_name                                                  AS foreign_table,
    string_agg(ccu.column_name, ', ' ORDER BY ccu.column_name)     AS foreign_columns,
    rc.delete_rule                                                  AS delete_rule
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_name = tc.constraint_name
 AND kcu.table_schema = tc.table_schema
 AND kcu.table_name   = tc.table_name
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
 AND ccu.table_schema = tc.table_schema
JOIN information_schema.referential_constraints rc
  ON rc.constraint_name = tc.constraint_name
 AND rc.constraint_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
GROUP BY tc.table_schema, tc.table_name, tc.constraint_name, ccu.table_name, rc.delete_rule
ORDER BY tc.table_schema, tc.table_name, tc.constraint_name
;

-- s6：唯一约束
SELECT
    tc.table_schema                                                 AS schema_name,
    tc.table_name                                                   AS table_name,
    tc.constraint_name                                              AS constraint_name,
    string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS column_names
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON kcu.constraint_name = tc.constraint_name
 AND kcu.table_schema = tc.table_schema
 AND kcu.table_name   = tc.table_name
WHERE tc.constraint_type = 'UNIQUE'
  AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
GROUP BY tc.table_schema, tc.table_name, tc.constraint_name
ORDER BY tc.table_schema, tc.table_name, tc.constraint_name
;

-- s7：索引清单（含唯一索引、部分索引；定义文本来自 pg_get_indexdef）
SELECT
    n.nspname                                                       AS schema_name,
    c.relname                                                       AS table_name,
    i.relname                                                       AS index_name,
    ix.indisunique                                                  AS is_unique,
    ix.indisprimary                                                 AS is_primary,
    pg_get_indexdef(ix.indexrelid)                                  AS index_definition
FROM pg_index ix
JOIN pg_class i  ON i.oid = ix.indexrelid
JOIN pg_class c  ON c.oid = ix.indrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
ORDER BY n.nspname, c.relname, i.relname
;

-- s8：视图清单（定义文本归档前做敏感信息掩码）
SELECT
    n.nspname                                                       AS schema_name,
    c.relname                                                       AS view_name,
    pg_get_viewdef(c.oid, true)                                     AS definition
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'v'
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY n.nspname, c.relname
;

-- s9：用户自定义函数（排除系统函数）
SELECT
    n.nspname                                                       AS schema_name,
    p.proname                                                       AS function_name,
    pg_get_function_identity_arguments(p.oid)                       AS arguments,
    pg_get_function_result(p.oid)                                    AS returns,
    p.prosecdef                                                     AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)
;

-- s10：触发器清单
SELECT
    n.nspname                                                       AS schema_name,
    c.relname                                                       AS table_name,
    t.tgname                                                        AS trigger_name,
    pg_get_triggerdef(t.oid)                                         AS trigger_definition
FROM pg_trigger t
JOIN pg_class c  ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY n.nspname, c.relname, t.tgname
;
