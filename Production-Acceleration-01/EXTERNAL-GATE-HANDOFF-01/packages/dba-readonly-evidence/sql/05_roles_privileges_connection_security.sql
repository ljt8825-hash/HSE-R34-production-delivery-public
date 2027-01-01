-- =============================================================================
-- 文件：05_roles_privileges_connection_security.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-09（正式用户 / 角色 / 权限与数据范围）；B-01（角色权限基线）；
--          矩阵 P1-1；任务 E-4
-- 只读性质：仅 SELECT；不授权、不改角色、不执行 DDL/DML。
-- 用途：采集角色属性、成员关系、对象权限、public schema 授权、连接数 / 长事务 / 空闲事务 /
--       TLS 连接统计，供最小权限与越权风险复核。
-- 输出字段说明：
--   r1 session_role        : current_user / session_user / rolsuper / rolbypassrls / ...
--   r2 roles               : rolname / rolsuper / rolbypassrls / rolcreatedb / rolcreaterole /
--                            rolcanlogin / rolreplication / rolvaliduntil
--   r3 role_membership     : role_name / member_name / admin_option
--   r4 table_grants        : grantee / table_schema / table_name / privilege_type / is_grantable
--   r5 schema_grants       : grantee / schema_name / privilege_type
--   r6 connection_summary  : state / ssl / connection_count
--   r7 long_idle_activity  : state / longest_idle_seconds / oldest_activity_seconds / session_count
--   r8 limits              : name / setting / unit（max_connections 等）
-- 脱敏要求：
--   - 本文件连接级统计不输出 usename / client_addr 明文；角色清单中的账号名在对外公开副本中
--     须按 DBA 策略掩码；证据包内不得留存口令、连接串、个人数据。
-- 注意：权限是否符合最小权限须由业务负责人 / 安全复核裁定；本文件只采集事实，不做授权变更。
--       本机隔离合成库语法验证通过不等于生产证据取得。
-- =============================================================================

-- r1：当前会话角色属性（只读）
SELECT
    current_user                                                    AS current_user,
    session_user                                                    AS session_user,
    r.rolsuper                                                      AS rolsuper,
    r.rolbypassrls                                                  AS rolbypassrls,
    r.rolcreatedb                                                   AS rolcreatedb,
    r.rolcreaterole                                                 AS rolcreaterole,
    r.rolcanlogin                                                   AS rolcanlogin,
    r.rolreplication                                                AS rolreplication
FROM pg_roles r
WHERE r.rolname = session_user
;

-- r2：数据库角色清单与关键属性（稳定排序）
SELECT
    r.rolname                                                       AS rolname,
    r.rolsuper                                                      AS rolsuper,
    r.rolbypassrls                                                  AS rolbypassrls,
    r.rolcreatedb                                                   AS rolcreatedb,
    r.rolcreaterole                                                 AS rolcreaterole,
    r.rolcanlogin                                                   AS rolcanlogin,
    r.rolreplication                                                AS rolreplication,
    r.rolvaliduntil                                                 AS rolvaliduntil
FROM pg_roles r
ORDER BY r.rolname
;

-- r3：角色成员关系（只读；某角色被授予的成员角色）
SELECT
    pg_get_userbyid(m.roleid)                                       AS role_name,
    pg_get_userbyid(m.member)                                       AS member_name,
    m.admin_option                                                  AS admin_option
FROM pg_auth_members m
ORDER BY role_name, member_name
;

-- r4：表级授权清单（只读；重点关注 PUBLIC 与应用角色的过宽授权）
SELECT
    grantee                                                         AS grantee,
    table_schema                                                    AS table_schema,
    table_name                                                      AS table_name,
    privilege_type                                                  AS privilege_type,
    is_grantable                                                    AS is_grantable
FROM information_schema.role_table_grants
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY grantee, table_schema, table_name, privilege_type
;

-- r5：Schema 级授权（只读；重点核对 public schema 的 CREATE/USAGE 授予范围）
SELECT
    grantee                                                         AS grantee,
    object_name                                                    AS schema_name,
    privilege_type                                                  AS privilege_type
FROM information_schema.usage_privileges
WHERE object_type = 'SCHEMA'
  AND object_name NOT IN ('pg_catalog', 'information_schema')
ORDER BY grantee, object_name, privilege_type
;

-- r6：连接汇总（按状态 / TLS 聚合；不输出账号与 IP 明文；TLS 状态取自 pg_stat_ssl 视图）
SELECT
    a.state                                                         AS state,
    COALESCE(s.ssl, false)                                          AS ssl,
    COUNT(*)                                                        AS connection_count
FROM pg_stat_activity a
LEFT JOIN pg_stat_ssl s ON s.pid = a.pid
GROUP BY a.state, s.ssl
ORDER BY a.state, s.ssl
;

-- r7：长事务 / 空闲事务时长汇总（只读；不输出账号与 IP；仅统计阈值以上会话）
SELECT
    state                                                           AS state,
    COUNT(*)                                                        AS session_count,
    FLOOR(EXTRACT(EPOCH FROM (now() - MIN(state_change))))::integer AS oldest_activity_seconds,
    FLOOR(EXTRACT(EPOCH FROM (now() - MIN(backend_start))))::integer AS oldest_session_seconds
FROM pg_stat_activity
WHERE state IN ('idle in transaction', 'active', 'idle')
GROUP BY state
ORDER BY state
;

-- r8：连接与事务相关参数（只读）
SELECT
    name                                                            AS name,
    setting                                                         AS setting,
    unit                                                            AS unit
FROM pg_settings
WHERE name IN ('max_connections', 'max_prepared_transactions', 'shared_buffers',
               'statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout',
               'password_encryption', 'ssl', 'ssl_ca_file')
ORDER BY name
;
