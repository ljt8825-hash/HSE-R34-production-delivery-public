# 数据库迁移修复报告（DATABASE-MIGRATION-FIX-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02 Task B2/B3/B4、Task D
- 日期：2026-12-30
- 候选分支/提交：`integration/hse-production-acceleration-01` @ `4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`（父 `ebb41f820c97d1fa55fe2941b102eeca90850fc9`）
- 隔离数据库：`127.0.0.1:55436`；空白验证库 `test_hse_final_blank_02`；模板库 `test_hse_template_r2_01`

## 1. 修复范围与原则

本任务只修复经真实空白库和正式迁移链验证的初始化/迁移缺陷，不修改 `main`、不合并 PR #7、不修改腾讯云正式库、不执行生产 DDL、不使用 `DROP TABLE ... CASCADE` 作为正式修复、不以 shim SQL 替代正式数据库结构。

## 2. B2：`sys_operation_log` 与迁移 006 统一

- 事实：旧 `sql/unified_schema.sql` 的 `sys_operation_log` 使用旧结构（无 `user_id`、`username`、`description`、`ip_address`、`user_agent`、`status_code`、`detail JSONB`、`created_at TIMESTAMPTZ`），而运行时审计写入/查询依赖新版规范列；迁移 006 直接按新版结构操作导致空库/旧结构冲突。
- 修复：
  1. `sql/unified_schema.sql` 将 `sys_operation_log` 更新为规范结构，同时保留旧兼容列 `target_id/target_type/operator/ip`。
  2. `server/db/migrations/006_r04_dual_deploy_audit_table.sql` 重写为幂等升级：
     - `CREATE TABLE IF NOT EXISTS` 创建规范表；
     - `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 仅补齐缺失列，不覆盖已有列值；
     - 对旧 `action/module` 宽度、`detail` 类型、`created_at` 时区做条件安全转换，历史文本包装不丢失；
     - 旧 `operator/ip` 对规范列做空值回填；
     - 全部步骤可重复执行；无 `DROP TABLE ... CASCADE`。
- 验证：空白库初始化成功；重复运行 `run-migrations.cjs --up` 不破坏已有数据、结构指纹一致。

## 3. B3：`file_records` / `import_logs` 缺失

- 事实：旧 `sql/unified_schema.sql` 先执行 `ALTER TABLE file_records` 且后续视图依赖 `file_records`/`import_logs`，但空白库中基础表并不存在；旧初始化脚本可能静默忽略 SQL 错误继续 exit 0。
- 修复：
  1. 在 `sql/unified_schema.sql` 中正式创建 `file_records`（基础字段 + 后续 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 扩展字段）与 `import_logs`（完整导入日志字段）。
  2. 在 `server/db/migrations/011_legacy_core_schema.sql` 中补充兼容建表/补列（幂等），保证旧库升级和空白库初始化两条路径均可创建视图依赖。
  3. `server/scripts/local-test-bootstrap.ps1` 对所有 SQL 执行强制检查失败（`$LASTEXITCODE`/psql 错误即抛错并 `exit 1`），并记录失败步骤/文件/语句；绝不将 SQL 报错忽略后 exit 0。
- 验证：空白库初始化后 `file_records`、`import_logs`、13 个视图均存在。

## 4. B4：`hse_org_unit` / `employee_assignment` 补齐

- 事实：业务代码按新组织模型查询员工当前/历史归属、岗位关系与组织数据范围，但旧基础迁移未完整覆盖两表。
- 修复：在正式迁移 `011`/`012` 中补齐：
  - `hse_org_unit`：主键 `id`、自关联 `parent_id`、`org_name/org_type/org_code/org_path/level/sort_order/headcount/status/description/manager_id`、审计时间与 `is_deleted`；`org_code` 唯一约束/索引、组织过滤索引。
  - `employee_assignment`：主键 `id`、`employee_id`/`org_unit_id`/`operation_unit_id`/`position_id`/`supervisor_id` 外键或引用约束、`is_primary/is_current/status/start_date/end_date/dept_name` 历史归属字段、唯一/普通索引（按员工当前任职、组织、岗位等查询）。
  - 同时补齐 `hazards`、`grid_inspection_records` 的 `sync_revision BIGINT NOT NULL DEFAULT 1`，以及 `users.must_change_password`、`ux_users_employee_id` 等正式运行时字段。
- 验证：员工组织归属、岗位、历史任职、数据范围过滤在 R03 PG 与业务集成测试中通过；未仅建最小字段凑测试。

## 5. 可重复初始化入口（Task D）

脚本：`server/scripts/local-test-bootstrap.ps1`（新增，pinned 在候选分支）。

- 安全护栏：仅允许 `127.0.0.1`；拒绝 5432/非法端口；仅允许 `^test_[A-Za-z0-9_]+$` 测试库；拒绝 `safety_dashboard`、`test_prod`、`postgres`、`template0/1` 等保留名。
- 行为：`-DatabaseName <test_*> -Reset -Port 55436 -LogDirectory <dir>` 先校验目标，再 `DROP DATABASE`（仅显式 `-Reset` 的隔离测试库）并重建空白库，按固定顺序执行正式基础 SQL、正式迁移链、培训结构迁移、已审查幂等候选结构、模块迁移与 `local-test-seed.sql`；任一步失败非零退出并输出失败文件/语句。
- 重复运行：已对 `test_hse_final_blank_02` 执行完整初始化（70 steps，exit 0），随后重复执行 `run-migrations.cjs --up`（exit 0），前后结构规范化 SHA256 相同：
  - before：`1444009D55AF67AEFA21C73C953219EAAC07CF5005E4F71E964E6EF4BDCF1BCB`
  - after：`1444009D55AF67AEFA21C73C953219EAAC07CF5005E4F71E964E6EF4BDCF1BCB`
  - 结论：`identical=True`
- 说明：`pg_dump` 生成的 `\restrict/\unrestrict` 随机标记行已排除后比较；不计为结构差异。

## 6. 迁移链与 Schema 指纹

- 正式迁移文件：`001_r03_core_tables.sql`、`005`、`006`、`007`、`008`、`009`、`010`、`011_legacy_core_schema.sql`、`012_runtime_module_tables.sql`。
- 空白库实测：199 tables / 13 views / 978 indexes / 22 triggers。
- 历史数据保护：006 仅 `ADD COLUMN IF NOT EXISTS`、条件类型转换与空值回填；无 DROP CASCADE；未触碰生产库。
- 原始日志：`F:\hse-local-test\logs\r2-blank-init.out`、`r2-migration-repeat.out`、`r2-migration-repeat-fingerprint.txt`、`r2-schema-before-mig-repeat.sql`、`r2-schema-after-mig-repeat.sql`。

## 7. 风险与边界

- 未在腾讯云生产库验证生产实际 Schema；本报告仅证明隔离空白库、正式 SQL/迁移链和重复迁移在本机真实 PostgreSQL 17.10 可用。
- 迁移 011/012 中历史遗留兼容表/列较多，正式发布前仍需按发布流程评估生产目标库已有数据兼容性；本任务未执行生产 DDL。
- 结论：**B2/B3/B4 与 Task D 初始化闭环已完成真实证据验证。**
