-- =============================================================================
-- HSE-R07 生产最小权限角色应用脚本（迁移后重跑入口）
--
-- 用途：
--   1. 在完成 R07 受控迁移（001 → 059 → 060 → 061）后，重新应用 R05 最小权限矩阵，
--      使新增的 r04_* 基线四表、061 审核/审计/幂等表与对应序列自动纳入精确授权；
--   2. 幂等：底层脚本 r05_least_privilege.sql 每次先 REVOKE 旧权限再按矩阵重新 GRANT；
--   3. 审计/账本/令牌黑名单表保持仅 SELECT/INSERT（append-only，无 UPDATE/DELETE）。
--
-- 使用方式（psql，需由 DBA 使用具备角色/授权权限的账号执行）：
--   psql -X -v ON_ERROR_STOP=1 -f deploy/production-r07/apply-r07-db-roles.sql
-- 可选：通过 psql 变量自定义角色前缀（默认 hse_ → hse_app_runtime / hse_backup_reader / hse_migrator）：
--   psql -X -v ON_ERROR_STOP=1 -v role_prefix=hse_ -f deploy/production-r07/apply-r07-db-roles.sql
--
-- 安全约束：
--   - 默认 allow_delete_tables 为空：运行角色不获得任何 DELETE 权限；
--   - 严禁把 r05.allow_delete_tables 配置为 schema_migrations / token_blacklist / 审计表（底层脚本会异常拒绝）；
--   - 本脚本不创建 LOGIN 账号、不设置密码；生产 LOGIN 角色由运维单独创建并 GRANT 对应组角色；
--   - 脚本执行前请确认当前连接库为经审批的生产库（DBA 双人复核）。
-- =============================================================================

\set ON_ERROR_STOP on
SET r05.role_prefix = 'hse_';
SET r05.allow_delete_tables = '';
\ir ../db-roles/r05_least_privilege.sql
