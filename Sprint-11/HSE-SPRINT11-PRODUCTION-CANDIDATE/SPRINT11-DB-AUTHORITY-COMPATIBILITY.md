# SPRINT11-DB-AUTHORITY-COMPATIBILITY — 工作线 B：双底座权威 Schema/接口契约兼容核查

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-11 WP-B（双底座权威 Schema / 接口契约兼容） |
| 分支 / worktree | `sprint11/wp-b-db-authority` @ `F:\hse-sprint11\worktrees\wp-b-db-authority` |
| 基线 HEAD | `797b607cbdef6a12f4dba7f7d12eaeb241499e97`（Sprint-10 candidate 祖先基线，未改动） |
| 执行环境 | Windows + PowerShell 7；隔离 PG `127.0.0.1:55432`（PG17, trust）；未连接 5432 / 腾讯云 / 生产库 |
| **最终状态** | **EXTERNAL_BLOCKED** |
| 代码 / SQL 改动 | 无（仅产出报告与 evidence；未 commit） |
| commit sha | 无（worktree 保持干净，无代码改动可提交） |

> 状态口径：`EXTERNAL_BLOCKED` 不计为 PASS；本报告未把任何隔离库 Schema 宣称为权威 Schema，未自行补造权威表。

---

## 1. 结论摘要

1. **权威交付物不存在于已搜索范围**。未检索到覆盖 88 张基础表的权威 Schema 指纹、完整权威 DDL、权威迁移版本账本、表/字段/约束/索引权威清单，以及独立成文的数据访问契约、Outbox/Worker 契约、错误码与事务边界规范、文件存储接口契约。
2. **BASE 身份表权威 DDL 明确未随仓库提供**（R35 收口自证：`users/employee` 存在性、`id` 类型、主键/唯一约束、非空/生成策略、权限、RLS、备份覆盖全部 `NOT_CONFIRMED / EXTERNAL_APPROVAL_REQUIRED`）。
3. **隔离库无错误重建路径当前不可达**：正式账本在空库上于 `001_r03_core_tables.sql` 即阻断（缺 `public.users`），fail-closed 回滚，`ledger=0`；碎片 SQL 链另存在 `file_records`、`violation_records` 缺失引用、MySQL 残留脚本、RBAC 种子列数不匹配等问题。
4. **无法与 Sprint-10 的 88 表隔离 Schema 做权威逐表/列/约束/索引对照**：缺少权威基线作为对照基准；Sprint-10 清单本身是 `ON_ERROR_STOP=0` 忽略错误后的残缺重建结果（指纹 `4a8da9…`），不构成权威 Schema。

## 2. 权威交付物判定与坐标（未找到）

### 2.1 已搜索位置（只读，命令与结果见 `evidence/wp-b-db-authority/search-evidence.md`）

- 本地：`G:\hse-dashboard\HSE-DB-DUAL-DEPLOYMENT-SPRINT-01\`、`...PRODUCTION-CLOSURE-SPRINT-02\`、`...SP-03\`、`G:\hse-dashboard\docs`；`D:\hse-temp-cache\dual-sprint-upload-01`、`D:\hse-temp-cache\sprint02-upload`；`F:\hse-r34`、`F:\hse-r35` 及 `final-closure-01`/`fix01..fix06`；`F:\hse-sprint08/09/10` 交付与 evidence；`F:\hse-sprint07\repo.git` 全部分支与提交。
- 公开仓库：`ljt8825-hash/HSE-R34-production-delivery-public`（`gh api` 遍历根、`SPRINT10`、`Sprint-08/09/10`、`R35*`、`evidence`、`reports`、`server/db/migrations`、`sql`）。
- 关键词：`权威 Schema / schema fingerprint / 双底座 / authority / migration ledger / outbox / worker / 契约 / schema-contract / R34 / R35 DB closure`。

### 2.2 命中的均为局部、代码内嵌、R03/R04 口径（非权威全量基线）

| 现有局部物 | 坐标（本 worktree） | 覆盖范围 | 局限 |
| --- | --- | --- | --- |
| Schema 契约 JSON | `server/db/migrations/schema-contract.json`（SHA256 `8da5af846b5190f0a59565a557a5ece850102354f605659d12fd88c8fc63ba46`） | 7 张 R04 Outbox/附件表：`training_activity_records`、`employee_induction_records`、`wechat_user_bindings`、`biz_attachments`、`pg_sync_outbox`、`external_record_map` | 不含 88 张基础表；无权威冻结指纹 |
| 契约常量 / 错误码 | `server/constants/r03Contracts.js` | `TABLES`(6)、`OUTBOX_STATUS`、`SYNC_STATUS`、`AGGREGATE_TYPES`、`ATTACHMENT_*`、`ERRORS`、`ContractError` | 代码内枚举，非独立交付契约；仅覆盖 R03/R04 域 |
| Outbox 入队 / 发布 | `server/services/syncOutboxService.js`、`outboxPublishers.js`、`outboxMappingAssembly.js`、`outboxFieldMappingAdapter.js` | 事务 client 校验、幂等入队、映射组装 | 事务边界在代码内（`assertTransactionClient` 禁止传 Pool），非成文契约 |
| Worker | `server/workers/feishuOutboxWorker.js`、`outboxWorkerRuntime.js` | 领取 / 处理 / 重试 / 死信 / 租约续期 / 回写 outbox 与 map | 状态机与契约在代码内，非独立交付 |
| 附件存储抽象 | `server/services/attachmentStorage.js` | `put / get / delete / getSignedUrl`，HMAC-SHA1 COS 签名 | 代码内接口，非独立存储契约文档 |

### 2.3 明确记录“权威 DDL 未提供”的外部证据

- 公开仓库 `R35-FINAL-CLOSURE-01/HSE-R35-FINAL-CLOSURE-01/BASE-IDENTITY-DDL-REVIEW.md`：状态 `EXTERNAL_APPROVAL_REQUIRED`，BASE `users/employee` 九项核对全部 `NOT_CONFIRMED`；候选迁移不创建/不修改 BASE 身份表。
- `R35-DATABASE-READINESS.md`：“R17 治理结论记录 BASE 权威 DDL 未随仓库提供，需 DBA 提供/确认基线，不能假定空库可直接迁移。”
- `SPRINT09-BASELINE-AND-SCHEMA-REPORT.md`：“仓库与既有隔离实例均不能提供完整、权威、可复现业务 Schema……未自行编造第二套权威 Schema”，结论 `EXTERNAL_BLOCKED`。

## 3. 隔离 PG 实测（`test_hse_sprint11_authority`）

### 3.1 环境与库名合规
- 仅操作自建库 `test_hse_sprint11_authority`（test_ 前缀）；未创建其它业务库；未连接 5432 / 生产 / 腾讯云。

### 3.2 正式账本执行器（fail-closed，未忽略错误）
- 执行器：`server/db/migrations/run-migrations.cjs`；跟踪正则 `^\d{3}_[a-z0-9_]+\.sql`；逐版本单事务、`pg_advisory_xact_lock(781003001)`、账本 SHA256 校验、失败回滚该事务；账本表 `public.schema_migrations`。
- 命令：`node db\migrations\run-migrations.cjs --up`（`DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint11_authority NODE_ENV=test`）。
- 结果：**`exit_code=1`**；PG 报错 `relation "public.users" does not exist`；001 事务回滚。
- 回滚后库状态：`tables=1`（仅 `schema_migrations` 账本表），`ledger=0`（无版本登记）。
- 证据：`formal-ledger-run-empty-db.log`、`formal-ledger-status-empty-db.txt`。

### 3.3 正式账本版本与指纹（本 worktree 基线）

| 版本 | 文件 | SHA256 | 大小 |
| --- | --- | --- | --- |
| 001 | `001_r03_core_tables.sql` | `f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01` | 12392B |
| 005 | `005_r04_t0b_pkg4_attachment_gc.sql` | `5d3812e5655c5fa4e90478aab4b3e729de7c4120cf80e2a04e792917806daf63` | 2618B |
| 006 | `006_r04_dual_deploy_audit_table.sql` | `8855c74be3bb716876823cfa7a2512ab40dc0229757e696c05697bd60c718fb9` | 1348B |
| 007 | `007_r04_legacy_migration_ledger.sql` | `a81289efdfab25062fda9ac6b8ac630900998f789beb782ad283000fa4fe4431` | 2958B |
| 008 | `008_r04_legacy_batch_partial_status.sql` | `ba7da4ea825056e7d20608ac0abc1655b36d9a4d095943fe5dac563795f82f5f` | 407B |
| 009 | `009_r04_legacy_batch_status_width.sql` | `f8031813aefa5e8a9d15ffe93ca46cd43b9882bc688d5647b01c4f1b9e7eef04` | 219B |
| 010 | `010_r04_mobile_v1_operations.sql` | `e081c317b0e6dbec66dc86d8c57e917b1d50c1d306c30c10cc182e2c52218c4b` | 39843B |

> 缺口说明：R35 收口报告引用的 `r07/059`、`r05/060`、`r05/061` 迁移在本 Sprint-11 基线 worktree 中不存在（本基线为较早的 R04 正式账本集）。

## 4. 完整迁移链审计

### 4.1 分组清点（证据：`migration-chain-inventory.txt`）

| 分组 | 数量 | 是否入 `schema_migrations` 账本 | 说明 |
| --- | --- | --- | --- |
| `sql/*.sql` | 15 | 否 | 历史碎片 DDL / 迁移脚本，顺序未入账本 |
| `server/sql/*.sql` | 132 | 否 | 历史 ad-hoc 脚本 |
| `server/sql/pending-approval/*.sql` | 2 | 否 | 待审批事故结案 / 隐患联动，对应 `.md` 前置条件说明 |
| `server/db/migrations/*.sql` | 7 | **是** | 唯一被 `run-migrations.cjs` 跟踪的正式账本 |
| `tools/ningjin_hse_schema.sql` | 1 | 否 | **MySQL 语法**（反引号 / `CREATE DATABASE` / `USE` / `InnoDB` / `TINYINT` / `DATETIME`），PG17 不可执行 |
| `tools/import_schema.sql`、`scripts/import_schema.sql` | 2 | 否 | 依赖前置 `file_records` 的增强脚本 |

### 4.2 幂等性与顺序结论
- 正式账本：逐版本事务、IF NOT EXISTS/存在性判断 + 来源账本登记（010），回滚只撤销账本登记对象；设计上可重复执行。
- 碎片链：多使用 `CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS`，但对**空库不存在的表**执行 `ALTER TABLE` / 外键引用仍会失败；文件间前后向引用、补表顺序依赖历史执行路径，空库不可复现。

### 4.3 Sprint-10 忽略错误的失败文件与根因（证据：`migration-chain-root-cause.md`）

| 文件:行 | 问题 | 空库预期报错 |
| --- | --- | --- |
| `sql/unified_schema.sql:675-686` | `ALTER TABLE file_records` 加列 + 建索引，`file_records` 未在本文件建表 | `relation "file_records" does not exist` |
| `sql/unified_schema.sql:692` | `import_logs.file_record_id REFERENCES file_records(id)` | `relation "file_records" does not exist` |
| `sql/sprint10_violation_records_source_type.sql:8-12` | `ALTER TABLE public.violation_records`；全仓无其建表定义 | `relation "public.violation_records" does not exist` |
| `tools/import_schema.sql:13-25` | 同 `file_records` 缺失引用 | `relation "file_records" does not exist` |
| `tools/ningjin_hse_schema.sql` | MySQL 方言，PG17 不可执行 | 多处语法/类型报错 |
| `sql/migrate_rbac.sql`（Sprint-09 实测记录） | 种子 `VALUES` 列数不一致 | 插入列数不匹配 |

### 4.4 无错误重建路径：确切失败点与修复前置条件
- **第一道阻断（正式账本）**：`001_r03_core_tables.sql` 缺 BASE `users/employee`（实测 `exit_code=1`，`ledger=0`）。
- **第二道阻断（碎片链）**：`file_records`、`violation_records` 被 ALTER/外键引用但链内未建表；MySQL 脚本不可执行；RBAC 种子列数不匹配。
- **前置条件（本工作线不自行补造）**：
  1. DBA/双底座提供 BASE `users/employee` 权威 DDL（`id` 类型、主键/唯一约束、非空/生成策略、权限、RLS）并冻结指纹；
  2. 提供覆盖 88 张基础表的权威完整 PG DDL + 确定执行顺序，纳入 `schema_migrations`（版本号 + 文件 SHA256 + 回滚）；
  3. 转换/清理 MySQL 残留脚本，补齐被引用对象的建表定义或调整引用；
  4. 修复 `migrate_rbac.sql` 种子列数不匹配；
  5. 取得权威基线后，再在隔离库 fail-closed 重建并出指纹，与权威清单逐表/列/约束/索引对照。

## 5. 与 Sprint-10 88 表清单的对照说明

- Sprint-10 参考（只读）：`evidence/wp-b-db-authority/reference-sprint10-schema-fingerprint.txt`、`reference-sprint10-schema-inventory.txt`、`reference-sprint10-migration-ledger.txt`。
- 参考指纹：`4a8da9d271ba0ffecc410437c7013b74975cfe95ea87aed26fb6223ce360584d`；`base_tables=88, columns=1644, indexes=519, inventory_lines=3001, database=test_hse_sprint10, production_connected=false`。
- **无法做权威对照**：缺少权威基线作为基准；该清单为 `ON_ERROR_STOP=0` 忽略错误后的残缺重建结果，其账本自述“并非生产迁移版本表”。本报告不计算、不比对“权威差异”，以免把隔离 Schema 误当权威基线。

## 6. 飞书只读方向（代码级局部观察，非权威契约）

- `server/services/feishuSyncClient.js`：对外能力为 `searchRecords / createRecord / updateRecord`（向飞书多维表写入/查询），并对生产/测试目标表 ID 做 fail-closed 隔离（`PROD_TARGET_FORBIDDEN / TEST_TARGET_FORBIDDEN`）。
- `server/workers/feishuOutboxWorker.js`：对 PG 的写操作仅限于 `pg_sync_outbox`（状态/租约/重试）、`external_record_map`（外部记录映射）、`sys_operation_log`（审计日志）；**未见将飞书数据回写到业务 PG 表的反向路径**。
- 观察结论：代码方向符合“PG 业务库 → Outbox → Worker → 飞书只读展示副本”，未发现飞书反向覆盖 PG 的业务写；但该方向约束目前落在代码与注释中，**尚未形成独立成文的权威契约**。

## 7. 阻断项与边界声明

- **阻断**：权威 Schema 基线 / BASE 身份表 DDL / 权威迁移账本 / 权威接口契约均外部未提供；隔离库 fail-closed 重建不可达。
- **未做（边界内）**：未修改 `main`、`PR #7`、其它集成分支与旧工作区；未部署、未切流、未改配置；未连接生产/腾讯云/5432；未补造权威表；未把隔离 Schema 宣称为权威 Schema。
- **本工作线未执行**：全量 Jest（由 Organizer 统一运行）；未产出权威逐表差异（缺基准）。

## 8. 证据索引（`F:\hse-sprint11\evidence\wp-b-db-authority\`）

| 文件 | 内容 |
| --- | --- |
| `search-evidence.md` | 搜索位置/命令/结果矩阵、未找到交付物清单、局部契约坐标 |
| `migration-chain-inventory.txt` | 迁移分组计数、正式账本版本与 SHA256、执行器行为、BASE 依赖 |
| `migration-chain-root-cause.md` | 失败文件/行号、根因、无错误重建失败点与修复前置条件 |
| `formal-ledger-run-empty-db.log` | 正式账本空库实测：exit_code=1、PG 报错、回滚后库状态 |
| `formal-ledger-status-empty-db.txt` | 账本状态：7 文件 `applied=false`，`ledgerCount=0` |
| `reference-sprint10-schema-fingerprint.txt` | Sprint-10 隔离库指纹与规模（只读参考） |
| `reference-sprint10-schema-inventory.txt` | Sprint-10 88 表清单（只读参考，残缺重建结果） |
| `reference-sprint10-migration-ledger.txt` | Sprint-10 碎片链账本自述（非生产版本表） |
