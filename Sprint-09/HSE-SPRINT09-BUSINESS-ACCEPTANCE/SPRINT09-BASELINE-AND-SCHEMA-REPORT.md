# SPRINT09-BASELINE-AND-SCHEMA-REPORT

## 1. 执行前核验

- Sprint-08 工作树：`F:\hse-sprint08\worktrees\sprint08-mainline`，分支 `integration/hse-sprint08-production-closure`，HEAD `ffc18173aedfd73a5518cda8969eae74e06e4185`，Tree `2700d163310d00408e10dc0f117333106d7b5e35`，Parent `69d1bfc10a0234c0df5f4021c9e970f543839fd4`，工作树 clean。
- 公开证据仓库 `ljt8825-hash/HSE-R34-production-delivery-public` 补充提交 `9d70866d66eb89e4083ae3b82c14f16af3c02f80` 经 `gh api` 核验存在，Tree 可读。
- 新建独立候选：`F:\hse-sprint09\worktrees\sprint09-mainline`，分支 `integration/hse-sprint09-business-acceptance`，起始 HEAD 同 `ffc18173...`。
- 未改 `main`，未修改/合并 PR #7；历史 FIX07/FIX08 工作树只读未覆盖。

## 2. Schema 来源盘点（工作线 A1）

| 来源 | 版本/位置 | 完整性与适用性 |
|---|---|---|
| 统一初始化 SQL | `sql/unified_schema.sql` | 基础表旧版本；执行到 `personnel_insurance.employee_id` 时失败 |
| 导入 Schema | `scripts/import_schema.sql` | 依赖未在仓库创建的 `file_records`，失败；随后由其他文件补出同名表 |
| 认证 Schema | `sql/auth_schema.sql` | 可执行，创建 users/token_blacklist/login_attempts |
| 文档表 Schema | `sql/v2_document_tables.sql` | 可执行，创建 6 张文档表 |
| 事故待审批迁移 | `server/sql/pending-approval/20261201_accident_closure_schema.sql` | 只建 `accident_rectifications`；未覆盖 `accident_attachments`、`accident_versions`、`accident_investigations` |
| RBAC | `sql/migrate_rbac.sql` | 建表 4 张，种子数据 `VALUES` 列数不一致失败 |
| 工作流/通知 | `sql/migrate_workflow.sql`、`migrate_notifications.sql` | 可执行 |
| 既有隔离库 | 55432 上 21 个测试库 | 最大 `test_hse_fix07` 仅 32 表；均为局部 Schema，无库覆盖完整业务 |

**结论：** 仓库与既有隔离实例均不能提供完整、权威、可复现业务 Schema。未自行编造第二套权威 Schema，未用临时手工补表冒充完整基线。

## 3. 本轮隔离库实测

- 实例：`127.0.0.1:55432`，PostgreSQL 17.10，数据目录 `F:/hse-fix08-preview/pgdata`，非生产实例。
- 新建库：`test_hse_sprint09`。
- 实际文件执行顺序：`scripts/import_schema.sql`（第651行失败）→ `sql/unified_schema.sql`（第217行失败）→ `sql/auth_schema.sql` → `sql/v2_document_tables.sql` → 事故待审批迁移 → `sql/migrate_rbac.sql`（种子失败）→ `migrate_workflow.sql` → `migrate_notifications.sql`。
- 结果：**39 张 public 基表、559 列、183 索引**；已覆盖 hazards、accidents、accident_persons、accident_rectifications、personnel、departments、training_records、training_roster、users、roles 等；仍缺关键业务表/列（见下）。
- 测试后已 `DROP DATABASE test_hse_sprint09`；端口 15809 释放。

## 4. 缺失对象清单（已实测）

- 表：`accident_attachments`、`accident_versions`、`accident_investigations`、`hse_assessment_rule`、`hse_org_unit`、`hse_events`、`hse_event_links`、`hse_event_timeline` 等。
- 列：
  - `hazards.checker_id`（`POST /api/hazards` 实测报错）
  - `users.employee_id`、`users.is_deleted`、`users.is_locked`（角色管理与移动端身份解析使用）
  - `roles.is_deleted`
  - `sys_operation_log.user_id`、`username`、`action`、`description`、`ip_address`、`user_agent`、`status_code`、`detail` 等审计列（统一 Schema 旧列为 module/action/target_id/operator/detail）
  - 其他模块列未逐一穷举，需以权威 Schema 指纹比对。

## 5. 隔离保护结果

- 新增/复用 `server/scripts/integration-gate.js`：`resolveTestPort` 要求显式 `R03_TEST_PG_PORT` 或 `DB_PORT`，二者同时存在必须一致；拒绝缺失、非数字、越界和默认 5432；`assertTestPort` 可直接用于连接前校验。
- `r03PgSetup.js`、`run-migrations.cjs`、`run-r03-pg-suite.cjs`、`pg-schema-inventory.cjs`、`r04-legacy-migration.cjs`、测试夹具 8 个文件已改为不回退 5432。
- 连接前验证：`DB_PORT=55432` 放行；`DB_PORT=5432`、缺失、非法、冲突均失败关闭；迁移 CLI 在连接前退出非 0。
- 测试库名仍必须匹配 `^test_[a-zA-Z0-9_]+$` 且回环主机；仅靠库名不构成隔离，端口/主机/库名三重校验。

## 6. 完整性验证

- 未连接腾讯云正式数据库；未读取/输出真实生产秘密；未执行生产 DDL；临时库已清理。
- 完整性结论：**EXTERNAL_BLOCKED**，等待双底座/DBA 提供权威完整 Schema 与迁移顺序后再进行核心业务 E2E。