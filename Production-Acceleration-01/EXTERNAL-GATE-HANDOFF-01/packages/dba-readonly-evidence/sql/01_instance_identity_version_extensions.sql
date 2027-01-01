-- =============================================================================
-- 文件：01_instance_identity_version_extensions.sql
-- 任务：HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B · 生产 PostgreSQL 只读证据采集包
-- 阻断对应：B-01（生产 PG 版本 / 扩展 / 只读基线）；矩阵 P1-1；任务 E-1 / E-2 / E-4
-- 只读性质：仅 SELECT；不执行 BEGIN/COMMIT/DDL/DML；建议在只读账号会话中执行，
--           会话级设置：SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;
--           （本文件不含任何账号、密码、连接串、主机名明文；连接参数由 DBA 经受保护凭据注入。）
-- 用途：采集生产实例身份、PG 版本、是否处于恢复（备库）状态、时区、内置扩展与已安装扩展清单，
--       重点核对 pgcrypto 与 PG16+ 函数 pg_input_is_valid 可用性。
-- 输出字段说明：
--   q1 实例身份：db_name / session_user / server_addr_masked / server_port / in_recovery /
--                current_time / server_timezone / server_version / server_version_num /
--                integer_datetimes / standard_conforming_strings
--   q2 已安装扩展：extname / extversion / nspname / extrelocatable
--   q3 可用扩展（关注 pgcrypto）：name / default_version / installed_version / comment
--   q4 关键函数可用性：proname / exists（pg_input_is_valid 为 006 迁移使用，要求 PG16+）
-- 脱敏要求：
--   - 输出归档前对主机名、IP、账号、连接串、个人数据做掩码；server_addr 在本文件已按 /24 掩码。
--   - 不得在证据包中留存生产账号名、口令、连接串、私钥或业务明细。
-- 注意：本文件仅为只读模板；在生产实例执行前必须取得书面授权。本机隔离合成库语法验证通过
--       不等于生产证据取得，生产结果状态在取得前一律记 NOT_CONFIRMED / NOT_RUN。
-- =============================================================================

-- q1：实例身份与版本（只读 SELECT；IP 已掩码，不输出完整地址）
SELECT
    current_database()                                              AS db_name,
    session_user                                                    AS session_user,
    regexp_replace(COALESCE(inet_server_addr()::text, ''), '^(\d+\.\d+)\..*$', '\1.x.x.x')
                                                                    AS server_addr_masked,
    inet_server_port()                                              AS server_port,
    pg_is_in_recovery()                                             AS in_recovery,
    now()                                                           AS capture_time,
    current_setting('TimeZone')                                     AS server_timezone,
    current_setting('server_version')                               AS server_version,
    current_setting('server_version_num')::integer                   AS server_version_num,
    current_setting('integer_datetimes')                             AS integer_datetimes,
    current_setting('standard_conforming_strings')                   AS standard_conforming_strings
;

-- q2：当前数据库已安装扩展（只读；稳定排序）
SELECT
    e.extname                                                       AS extname,
    e.extversion                                                    AS extversion,
    n.nspname                                                       AS nspname,
    e.extrelocatable                                                AS extrelocatable
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname
;

-- q3：可用扩展清单（重点关注 pgcrypto 是否在可用列表中）
SELECT
    name                                                            AS name,
    default_version                                                 AS default_version,
    installed_version                                               AS installed_version,
    comment                                                         AS comment
FROM pg_available_extensions
ORDER BY name
;

-- q4：关键函数可用性（只读；pg_input_is_valid 由 006 迁移使用，需要 PostgreSQL 16+）
SELECT
    p.proname                                                       AS proname,
    n.nspname                                                       AS nspname,
    count(*) > 0                                                    AS exists
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname IN ('pg_input_is_valid', 'gen_random_uuid')
GROUP BY p.proname, n.nspname
ORDER BY p.proname
;
