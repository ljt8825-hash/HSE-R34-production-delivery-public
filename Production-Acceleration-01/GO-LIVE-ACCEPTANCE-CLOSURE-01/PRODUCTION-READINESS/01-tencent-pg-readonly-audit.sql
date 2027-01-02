-- =============================================================================
-- 01-tencent-pg-readonly-audit.sql
-- 用途：腾讯云 PostgreSQL 生产库只读结构/运行状态核查脚本（HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 F）
-- 基线：Round 03 最终候选 a622f43a5c79b543365ce56ffa913827f7ab2fd4
--       （worktree wt-f，分支 fix/ac-01-f-readiness，Tree 86ac4ce9fc7daa02ba92c77740d551c8db274f39）
-- 状态：NOT_RUN / NOT_VERIFIED —— 本脚本尚未在任何生产库上执行；未连接生产网络。
--
-- 只读安全声明（READ-ONLY CONTRACT）
--   1. 仅 SELECT / SHOW / 只读系统视图（pg_catalog / information_schema / pg_settings /
--      pg_roles / pg_stat_ssl / pg_stat_activity 等）查询。
--   2. 禁止：INSERT/UPDATE/DELETE/TRUNCATE/CREATE/ALTER/DROP/GRANT/REVOKE/COMMENT/
--      SET ROLE/RESET/COPY/\copy/\password/SELECT ... FOR UPDATE/
--      pg_read_server_files/pg_read_binary_file 等写操作或管理写命令。
--   3. 不 SELECT 业务行内容；关键表仅返回「是否存在 + 目录视图估算行数」，不输出
--      姓名、手机号、身份证、账号、密码、Token、密钥等个人或敏感字段。
--   4. 不输出角色密码哈希（不查询 rolpassword）。
--   5. 示例域名一律使用 example.example 占位；脚本内不含真实凭据、连接串、内网地址。
--
-- 执行建议（由具备只读账号的授权人员在只读会话执行）
--   - 优先使用只读实例或被授予 pg_read_all_data 的只读账号；
--   - 会话开始后可先执行只读事务建议（脚本不自动切换）：
--       BEGIN TRANSACTION READ ONLY;  -- 执行本脚本全部查询 -- ROLLBACK;
--   - 托管实例部分系统视图受云平台管控；不可见时记录 NOT_VERIFIED，不提权。
--
-- 账本结构（与基线 server/db/migrations/run-migrations.cjs LEDGER_DDL 对齐）：
--   public.schema_migrations(version varchar(64) PK, name varchar(255),
--     sha256 char(64), execution_ms integer, applied_at timestamptz)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. 会话基本信息（只读）
-- -----------------------------------------------------------------------------
SELECT
    current_database()                    AS current_database,
    current_user                          AS current_user,
    session_user                          AS session_user,
    current_setting('server_version')      AS server_version,
    current_setting('server_version_num') AS server_version_num,
    current_setting('application_name')    AS application_name,
    current_setting('TimeZone')           AS timezone,
    current_setting('server_encoding')     AS server_encoding,
    current_setting('client_encoding')    AS client_encoding,
    now()                                 AS query_time;

-- -----------------------------------------------------------------------------
-- 1. 数据库编码 / 排序规则
-- -----------------------------------------------------------------------------
SELECT
    d.datname                          AS database_name,
    pg_encoding_to_char(d.encoding)   AS server_encoding,
    d.datcollate                       AS collation,
    d.datctype                         AS ctype,
    d.datistemplate                    AS is_template,
    d.datallowconn                     AS allow_connections,
    pg_size_pretty(pg_database_size(d.datname)) AS size_pretty
FROM pg_database d
WHERE d.datname = current_database()
ORDER BY d.datname;

-- -----------------------------------------------------------------------------
-- 2. 已安装扩展清单（仅扩展名/版本/归属）
-- -----------------------------------------------------------------------------
SELECT
    e.extname              AS extension_name,
    e.extversion           AS extension_version,
    n.nspname              AS schema_name,
    r.rolname              AS extension_owner
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
LEFT JOIN pg_roles r ON r.oid = e.extowner
ORDER BY e.extname;

-- -----------------------------------------------------------------------------
-- 3. Schema 清单
-- -----------------------------------------------------------------------------
SELECT DISTINCT schemaname, schema_owner
FROM pg_catalog.pg_tables
ORDER BY schemaname;

-- -----------------------------------------------------------------------------
-- 4. 对象计数：按 schema 统计 表/视图/物化视图/索引/序列（仅计数）
-- -----------------------------------------------------------------------------
SELECT
    n.nspname AS schema_name,
    COUNT(*) FILTER (WHERE c.relkind IN ('r', 'p')) AS tables,
    COUNT(*) FILTER (WHERE c.relkind = 'v')        AS views,
    COUNT(*) FILTER (WHERE c.relkind = 'm')        AS materialized_views,
    COUNT(*) FILTER (WHERE c.relkind = 'i')        AS indexes,
    COUNT(*) FILTER (WHERE c.relkind = 'S')        AS sequences
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
GROUP BY n.nspname
ORDER BY n.nspname;

-- 约束数量（按 schema 汇总）
SELECT
    n.nspname AS schema_name,
    COUNT(*) FILTER (WHERE con.contype = 'p') AS primary_key_constraints,
    COUNT(*) FILTER (WHERE con.contype = 'f') AS foreign_key_constraints,
    COUNT(*) FILTER (WHERE con.contype = 'u') AS unique_constraints,
    COUNT(*) FILTER (WHERE con.contype = 'c') AS check_constraints,
    COUNT(*) FILTER (WHERE con.contype = 'x') AS exclusion_constraints
FROM pg_constraint con
JOIN pg_class c  ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
GROUP BY n.nspname
ORDER BY n.nspname;

-- 触发器数量（按 schema 汇总）
SELECT
    n.nspname AS schema_name,
    COUNT(*)  AS triggers
FROM pg_trigger t
JOIN pg_class c  ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND NOT t.tgisinternal
GROUP BY n.nspname
ORDER BY n.nspname;

-- -----------------------------------------------------------------------------
-- 5. 对象清单：业务表/视图/序列名称与归属（仅元数据）
-- -----------------------------------------------------------------------------
SELECT
    n.nspname AS schema_name,
    c.relname AS object_name,
    CASE c.relkind
        WHEN 'r' THEN 'table'
        WHEN 'p' THEN 'partitioned_table'
        WHEN 'v' THEN 'view'
        WHEN 'm' THEN 'materialized_view'
        WHEN 'S' THEN 'sequence'
        ELSE c.relkind::text
    END AS object_type,
    pg_size_pretty(pg_total_relation_size(c.oid)) AS size_pretty,
    c.reltuples::bigint AS estimated_rows
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
ORDER BY n.nspname, c.relkind, c.relname;

-- -----------------------------------------------------------------------------
-- 6. 迁移账本 public.schema_migrations 存在性与结构核查
-- -----------------------------------------------------------------------------
-- 6.1 账本表是否存在
SELECT t.table_schema, t.table_name, t.table_type
FROM information_schema.tables t
WHERE t.table_schema = 'public'
  AND t.table_name = 'schema_migrations';

-- 6.2 账本列清单（基线 DDL：version/name/sha256/execution_ms/applied_at）
SELECT
    c.table_schema, c.table_name, c.column_name, c.data_type,
    c.is_nullable, c.ordinal_position
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name  = 'schema_migrations'
ORDER BY c.ordinal_position;

-- 6.3 账本条目清单（防御式：表存在且列名匹配时放行；不 SELECT 其他业务列）
--     若 6.1 返回 0 行或列名与基线不符，跳过本查询并记录 NOT_VERIFIED。
SELECT
    version, name, sha256, execution_ms, applied_at
FROM public.schema_migrations
WHERE to_regclass('public.schema_migrations') IS NOT NULL
ORDER BY version, name;

-- 6.4 账本兼容快照：最新版本 / 已应用条数（聚合，不含明细哈希全文比对）
SELECT
    MAX(version)        AS latest_version,
    COUNT(*)           AS applied_count,
    MIN(applied_at)    AS first_applied_at,
    MAX(applied_at)    AS last_applied_at
FROM public.schema_migrations
WHERE to_regclass('public.schema_migrations') IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 7. 当前连接 SSL/TLS 状态（pg_stat_ssl；仅 TLS 元数据，不返回查询文本）
-- -----------------------------------------------------------------------------
SELECT
    a.pid, a.usename, a.application_name,
    ssl.ssl, ssl.version AS tls_version, ssl.cipher, ssl.bits
FROM pg_stat_activity a
LEFT JOIN pg_stat_ssl ssl ON ssl.pid = a.pid
WHERE a.datname = current_database()
ORDER BY ssl.ssl DESC NULLS LAST, a.pid;

-- 7.1 服务端 SSL 参数（只读 pg_settings）
SELECT name, setting, unit, source, pending_restart
FROM pg_settings
WHERE name IN ('ssl', 'ssl_cert_file', 'ssl_key_file', 'ssl_ca_file',
               'ssl_crl_file', 'ssl_min_protocol_version',
               'ssl_max_protocol_version', 'password_encryption')
ORDER BY name;

-- -----------------------------------------------------------------------------
-- 8. 角色属性 / 权限概览（不输出密码哈希，不查询 rolpassword）
-- -----------------------------------------------------------------------------
SELECT
    r.rolname        AS role_name,
    r.rolsuper       AS is_superuser,
    r.rolcreatedb    AS can_create_db,
    r.rolcreaterole  AS can_create_role,
    r.rolcanlogin    AS can_login,
    r.rolreplication AS replication_role,
    r.rolbypassrls   AS bypass_rls,
    r.rolvaliduntil  AS password_valid_until
FROM pg_roles r
ORDER BY r.rolname;

-- 8.1 角色成员关系
SELECT r1.rolname AS member_role, r2.rolname AS granted_role
FROM pg_auth_members m
JOIN pg_roles r1 ON r1.oid = m.member
JOIN pg_roles r2 ON r2.oid = m.roleid
ORDER BY r1.rolname, r2.rolname;

-- -----------------------------------------------------------------------------
-- 9. 复制 / 归档 / PITR 相关只读参数
-- -----------------------------------------------------------------------------
SELECT name, setting, unit, source, pending_restart
FROM pg_settings
WHERE name IN (
    'wal_level', 'archive_mode', 'archive_command',
    'max_wal_senders', 'max_replication_slots', 'wal_keep_size',
    'wal_keep_segments', 'hot_standby', 'hot_standby_feedback',
    'wal_buffers', 'commit_delay', 'track_commit_timestamp',
    'log_connections', 'log_disconnections',
    'log_min_duration_statement', 'statement_timeout',
    'idle_in_transaction_session_timeout'
)
ORDER BY name;

-- 9.1 复制槽清单（视图/权限可见时）
SELECT slot_name, plugin, slot_type, active, database, active_pid, xmin, restart_lsn
FROM pg_replication_slots
ORDER BY slot_name;

-- 9.2 WAL 归档统计（视图可见时；仅计数与时间戳）
SELECT archived_count, last_archived_wal, last_archived_time,
       failed_count, last_failed_wal, last_failed_time
FROM pg_stat_archiver;

-- -----------------------------------------------------------------------------
-- 10. 关键表存在性与行数估算（仅目录视图聚合；不 SELECT 业务行内容）
--     基线核心域：隐患主表 hazards / 隐患记录 hazard_record / 隐患版本 hazard_versions /
--     用户 users / 员工任职 employee_assignment / 组织单元 hse_org_unit / 网格区域 grid_areas
-- -----------------------------------------------------------------------------
WITH target_tables(schema_name, table_name) AS (
    VALUES
        ('public', 'hazards'),
        ('public', 'hazard_record'),
        ('public', 'hazard_versions'),
        ('public', 'users'),
        ('public', 'employee_assignment'),
        ('public', 'hse_org_unit'),
        ('public', 'grid_areas'),
        ('public', 'pg_sync_outbox'),
        ('public', 'biz_attachments')
)
SELECT
    t.schema_name, t.table_name,
    CASE WHEN c.oid IS NOT NULL THEN true ELSE false END AS exists_in_database,
    c.relkind,
    COALESCE(c.reltuples::bigint, 0) AS estimated_rows,
    pg_size_pretty(pg_total_relation_size(c.oid)) AS size_pretty
FROM target_tables t
LEFT JOIN pg_class c
       ON c.relname = t.table_name
      AND c.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = t.schema_name)
ORDER BY t.schema_name, t.table_name;

-- 10.1 关键表结构清单（列名/类型/可空；不含业务数据与敏感列取值）
SELECT c.table_name, c.column_name, c.data_type,
       c.character_maximum_length, c.is_nullable, c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
      'hazards', 'hazard_record', 'hazard_versions', 'users',
      'employee_assignment', 'hse_org_unit', 'grid_areas',
      'pg_sync_outbox', 'biz_attachments'
  )
ORDER BY c.table_name, c.ordinal_position;

-- 10.2 精确行数（人工按需执行；表确认存在后再放开单表只读 COUNT 聚合，不输出行内容）
-- SELECT COUNT(*) FROM public.hazards;
-- SELECT COUNT(*) FROM public.hazard_record;
-- SELECT COUNT(*) FROM public.hazard_versions;
-- SELECT COUNT(*) FROM public.users;
-- SELECT COUNT(*) FROM public.employee_assignment;
-- SELECT COUNT(*) FROM public.hse_org_unit;
-- SELECT COUNT(*) FROM public.grid_areas;
-- SELECT COUNT(*) FROM public.pg_sync_outbox;

-- -----------------------------------------------------------------------------
-- 11. 活动连接 / 会话概览（按状态聚合；不返回 query 文本）
-- -----------------------------------------------------------------------------
SELECT a.state, a.usename, COUNT(*) AS session_count, MAX(a.query_start) AS last_query_start
FROM pg_stat_activity a
WHERE a.datname = current_database()
GROUP BY a.state, a.usename
ORDER BY session_count DESC;

-- 11.1 连接上限
SELECT name, setting, unit FROM pg_settings
WHERE name IN ('max_connections', 'superuser_reserved_connections')
ORDER BY name;

-- =============================================================================
-- 脚本结束。以下项目不在本脚本范围（需控制台/授权只读 API/隔离演练）：
--   备份策略/WAL 保留期/异地副本/加密 -> 03-BACKUP-PITR-CHECKLIST.md
--   TLS 证书链/CA/主机名校验        -> 02-TLS-CONFIG-CHECKLIST.md
--   隔离恢复演练/RPO/RTO            -> 04-RESTORE-DRILL-CHECKLIST.md
-- 上述项目当前状态：NOT_RUN / NOT_VERIFIED。
-- =============================================================================
