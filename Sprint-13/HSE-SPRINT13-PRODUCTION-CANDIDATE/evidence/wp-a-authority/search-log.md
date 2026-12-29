# 01-search-log.md — Sprint-13 WP-A 权威交付核对命令与位置记录

- 生成时间：2026-12-29 21:5x (+08:00, Asia/Shanghai)
- 执行人：Sprint-13 WP-A（只读审计 + 外部交付请求；不修代码、不设计/不创造 Schema、不 push、不上传）
- 基线坐标：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`）
- 本 WP worktree：`F:\hse-sprint13\worktrees\wp-a-authority`，分支 `sprint13/wp-a-authority`，`git status --porcelain` 为空（无改动、无 commit）
- 隔离环境：PG `127.0.0.1:55432`（PG17, trust, user postgres）；只读核对已有 test_ 库；未连接 5432 / 腾讯云 / 生产库；未触碰运行中的 `G:\hse-dashboard` 服务
- 时间窗口口径：Sprint-12 收尾 `2026-12-29 13:00Z`（= 21:00 +08:00）之后是否出现新权威交付；GitHub `since=2026-12-29T12:00:00Z`

## 1. 复用 Sprint-11/12 结论（不重复深扫已确认无交付的旧目录）

- Sprint-12 报告：`F:\hse-sprint12\deliverables\SPRINT12-DB-AUTHORITY-COMPATIBILITY.md`；证据 `F:\hse-sprint12\evidence\wp-a-authority\`（01/02/03）。
- 已扫且确认无权威交付、本轮不深扫：`F:\hse-r35*`、`F:\hse-sprint09/10/11/12` 交付/证据目录、公开仓库 Sprint-08..12 既有目录。
- 本轮新增核对：Sprint-12 收尾后 F 盘顶层 / G:\hse-dashboard / 用户 Downloads/Desktop/Documents / 会话工作区 / HSE 私有仓库新分支新提交 / 公开仓库新提交与新目录。

## 2. 本地位置核对（命令 → 结果摘要）

| # | 位置 | 动作 | 结果摘要 |
| --- | --- | --- | --- |
| L1 | `F:\` 顶层 | 按 `LastWriteTime > 2026-12-29 19:00` 列目录 | 近期目录仅 `hse-sprint10`(21:23)、`hse-sprint12`(21:32)、`hse-sprint13`(21:50)；前两者为 Sprint-12 收尾证据落盘，无新权威交付物 |
| L2 | `G:\hse-dashboard\` 根 | 同上时间过滤列根目录（仅 ls，未开服务/日志/server） | 19:00 后无新增项；属既有运行工作区，本轮不深入读取 |
| L3 | `C:\Users\honey\Downloads` | 递归 `LastWriteTime > 2026-12-29 13:00` | 命中 `HSE-SPRINT09-BUSINESS-ACCEPTANCE.zip`(186388B, 13:23，Sprint-09 旧线) 与 Clash 代理日志/配置（无关）；无 DDL/契约/账本/指纹 |
| L4 | `C:\Users\honey\Desktop` | 同上 | 无新增文件 |
| L5 | `C:\Users\honey\Documents` | 同上 | 仅 `安视界\video\...\*.h264` 监控视频（无关业务数据/交付物）；无 Schema/契约/账本文件 |
| L6 | 仓库 worktree `server/db/migrations/` | 递归列文件 | 正式迁移 7 个 SQL：`001_r03_core_tables.sql`、`005_r04_t0b_pkg4_attachment_gc.sql`、`006_r04_dual_deploy_audit_table.sql`、`007_r04_legacy_migration_ledger.sql`、`008_r04_legacy_batch_partial_status.sql`、`009_r04_legacy_batch_status_width.sql`、`010_r04_mobile_v1_operations.sql`；rollback/ 配对 7 个；`schema-contract.json`、`run-migrations.cjs`；`audit/` 为只读核验 SQL 与静态扫描 JSON |
| L7 | BASE 身份表 DDL 检索 | 全 worktree `*.sql` 正则 `CREATE TABLE ... public.(users|employee)` | **0 命中**。`sql/auth_schema.sql` 建的是无 schema 前缀 `users`（SERIAL id，早期本地草案，含默认 admin bcrypt 种子），仓库内**无** `employee` 建表语句，类型/约束/RLS 未冻结，不能作权威 DDL |
| L8 | 候选迁移 `pending-approval/` | 列文件 + 读 01/02 头部 | 6 SQL + 1 md；rollback/ 3 个。Sprint-12 WP-B 候选链：01 `20261229_sprint12_schema_drift.sql`、02 `20261229_sprint12_schema_drift_02_assessment_tables.sql`；均标 `EXTERNAL_APPROVAL_REQUIRED`，未入 `schema_migrations` 正式账本 |
| L9 | 候选 DDL 来源对照 | 校验候选引用的仓库来源文件存在性 | 命中：`sql/migrate_rbac.sql`、`server/sql/sprint_assessment_auto_init.sql`(event_log:20)、`server/sql/_132_hse_assessment_metric_rule.sql`(metric_rule:25)、`server/migrate-sanwei-analysis.js`(sanwei_monthly:16)、`server/sql/sprint10d2_assessment_init.sql`、`server/sql/sprint_category_limit_engine.sql` 均存在 |
| L10 | 数据访问层 | 检索 `mysql|mysql2|createPool|new Pool` | 运行期仅 `pg` `Pool`（`config/db.js:22`；Worker 自有 Pool）；无 MySQL 驱动接入；`miniprogram/` 内无 `DB_HOST/DB_PORT/5432/55432` 引用（小程序不直连 PG，走 Express） |
| L11 | 双底座代码/配置证据 | 读 `config/db.js`、`syncOutboxService.js`、`workers/feishuOutboxWorker.js`、`wpsGridSyncScheduler.js`、`feishuSyncClient.js`、`feishuBitableClient.js`、`outboxReconciliationService.js`、`attachmentStorage.js` | PG 为唯一业务连接池；Outbox 入队强制事务 client（拒绝 Pool）；Worker 注释声明 PG→飞书单向、不删飞书记录；feishu 客户端无 PG 写；WPS pull 调度器双闸 fail-closed；详见报告 §双底座证据 |

## 3. 隔离 PG 55432 只读记录（非权威基线，不作对照基准）

| 库名 | public 基表数 | schema_migrations 行数 | 说明 |
| --- | --- | --- | --- |
| `test_hse_sprint12_mig_v2` | 169 | 7 | 公开仓库已发布指纹 `schema-fingerprint-sprint12-candidate.json`（169 表 / 553 行）来源库；**隔离库快照，非权威 Schema** |
| `test_hse_sprint13_base` | 166 | 7 | 其他 WP 本轮隔离库，只读登记，未改动 |
| 其余 100+ `test_*` / `hse_fix*` 库 | — | — | 历史 WP 隔离/演练库；本轮未读、未 DROP、未复用 |

> 红线：未在隔离库按“权威 DDL”重建（权威 DDL 缺失，无可比基准）；未把任何隔离库表数/行数/哈希宣称为权威指纹；未 DROP 其他 WP 的库。

## 4. 判定依据（命中物为何不算权威交付）

1. **覆盖范围不足**：`schema-contract.json` 仅 6 张 R03/R04 表（training_activity_records / employee_induction_records / wechat_user_bindings / biz_attachments / pg_sync_outbox / external_record_map），不含全量基础表；`server/sql/*.sql` 132 个、`sql/*.sql` 15 个为历史碎片，前后向引用、空库不可复现。
2. **形态不合规**：契约、错误码、状态机、事务边界、存储签名落在代码枚举/服务/中间件内（`r03Contracts.js`、`attachmentStorage.js`、Worker），缺独立成文、可冻结、可复验的交付文档。
3. **基线不可用**：隔离库 169 表/553 行指纹由历史候选链与运行期 `ensureTables` 混合形成，非权威 DDL 重建结果；`sql/auth_schema.sql` 为早期草案，与 001 外键口径（`users.id integer`、`employee.id bigint`）未冻结对齐。
4. **外部自证缺口**：R35 收口材料中 BASE `users/employee` 核对全部 `NOT_CONFIRMED / EXTERNAL_APPROVAL_REQUIRED`；仓库未随附权威 BASE DDL。

## 5. 未执行项（边界）

- 未在隔离库做权威重建/逐表对照（缺基准）；未跑全量 Jest；未读 `G:\hse-dashboard` 运行日志与 server 源码；
- 未补造 `users/employee` 权威表；未把隔离 Schema 称为权威 Schema；未部署/切流/写飞书/写 WPS/连生产库；
- 未修改 main / PR#7 / Sprint-08..12 证据；未 push、未上传。
