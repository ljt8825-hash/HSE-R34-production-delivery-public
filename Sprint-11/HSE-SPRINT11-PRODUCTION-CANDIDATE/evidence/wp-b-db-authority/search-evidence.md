# WP-B 权威 Schema 交付物搜索证据（只读）

- 执行时间：2026-12-29（Asia/Shanghai）
- 执行环境：Windows + PowerShell 7，隔离 PG 127.0.0.1:55432（PG17，trust）；未连接 5432 / 腾讯云 / 任何生产库。
- 工作分支：`sprint11/wp-b-db-authority`，基线 HEAD `797b607cbdef6a12f4dba7f7d12eaeb241499e97`。
- 判定口径：所谓“权威交付物”需同时具备——权威 Schema 指纹、完整 DDL、迁移版本账本、表/字段/约束/索引清单、数据访问接口契约、Outbox/Worker 契约、错误码与事务边界、文件存储接口契约，且覆盖 88 张基础表（Sprint-10 隔离 Schema 口径）。

## 1. 搜索位置与命令（均为只读）

| # | 位置 | 命令 / 方式 | 结果 |
| --- | --- | --- | --- |
| 1 | `G:\hse-dashboard\HSE-DB-DUAL-DEPLOYMENT-SPRINT-01\` | 递归列文件 + 读 `acceptance-summary.json`、`02-PG结构迁移与预生产隔离验证.md` | 状态 `PASS_WITH_GAPS`；隔离库仅 20 表（含控制面/启动配置表），指纹 `329ec011eede2bb3dfe6300a4bab4bac7cc503ddc4f43445467dc2b4307eeaa3`；明文声明 `employee/users 等生产基础表仍依赖生产既有基座，本轮不重建`。**非 88 表权威基线**。 |
| 2 | `G:\hse-dashboard\HSE-DB-PRODUCTION-CLOSURE-SPRINT-02\` | 递归列文件 + 读 acceptance-summary.json / evidence | 生产收口报告包，无独立权威 Schema DDL/指纹；Outbox/Worker 为 Mock 飞书验证。 |
| 3 | `G:\hse-dashboard\HSE-DB-PRODUCTION-CLOSURE-SPRINT-03\` | 递归列文件 + 读 acceptance-summary.json / evidence | 同上；迁移为历史数据迁移对账，无权威 Schema 基线交付。 |
| 4 | `G:\hse-dashboard\docs` | 关键词 `fingerprint / 权威 Schema / schema-contract / migration ledger / outbox / worker 契约 / contract` 递归 Select-String | 命中均为业务设计/验收报告或代码内嵌契约（r03Contracts、SERVICE-CONTRACT.md），**无独立打包的权威全量 Schema 指纹/DDL/账本**。 |
| 5 | `D:\hse-temp-cache\dual-sprint-upload-01\`、`D:\hse-temp-cache\sprint02-upload\` | 递归列文件 + 读 extracted 报告与 upload-manifest/verification | 与 #1/#2 同源上传包，无新增权威 Schema 交付。 |
| 6 | `F:\hse-r34\`（含 `public-delivery\fix01-public`、`HSE-R34-production-delivery-public`、`fix01-zip-extract`、`remote-archive-fix01`） | 文件名过滤 `fingerprint/schema/contract/ledger/authority/ddl/inventory`；读 `server/db/migrations/schema-contract.json` | 仅 7 张 R04 Outbox/附件表契约；无 88 表权威清单/指纹。 |
| 7 | `F:\hse-r35` 及 `F:\hse-r35-final-closure-01`、`fix01..fix06` | 递归列 `release/evidence` 下 md/json/txt/sql | 生产就绪收口报告；`R35-DATABASE-READINESS.md`、`BASE-IDENTITY-DDL-REVIEW.md` 明确：**BASE 身份表权威 DDL 未随仓库提供**，全部条目 `NOT_CONFIRMED / EXTERNAL_APPROVAL_REQUIRED`。 |
| 8 | `F:\hse-sprint08\release`、`F:\hse-sprint09\release`、`F:\hse-sprint10\release` | 文件名过滤 `fingerprint/authority/contract/ledger/schema` | Sprint-10 仅有隔离库测试 Schema 指纹（`4a8da9…`，88 表/1644 列/519 索引/3001 行清单）；Sprint-09 报告自述“仓库与既有隔离实例均不能提供完整、权威、可复现业务 Schema……完整性结论 EXTERNAL_BLOCKED”。 |
| 9 | 公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public` | `gh api .../contents/<dir>` 遍历根、`SPRINT10`、`Sprint-08/09/10`、`R35*`、`evidence`、`reports`、`server/db/migrations`、`sql` | 各 Sprint 包内无权威全量 Schema 指纹/DDL；`server/db/migrations/schema-contract.json` 仅覆盖 7 张 R04 Outbox/附件表；`r07/059`、`r05/060/061` 为 R04 基线/运行日志/业务写支撑，非 88 表基线。 |
| 10 | 裸仓库 `F:\hse-sprint07\repo.git` | `git branch -a`、`git log --all --grep='authority|权威|schema fingerprint|frozen schema|baseline DDL'`、`git ls-tree -r integration/hse-sprint10-production-candidate` | 命中的 “authority” 均为“授权/权限对齐”，与 Schema 权威无关；跟踪文件中契约类仅 `server/db/migrations/schema-contract.json`、`tools/import_schema.sql`、`tools/ningjin_hse_schema.sql`（MySQL 语法）。 |

## 2. 关键结论证据

### 2.1 BASE 权威 DDL 未随仓库提供（R35 收口自证）
- 文件：`R35-FINAL-CLOSURE-01/HSE-R35-FINAL-CLOSURE-01/BASE-IDENTITY-DDL-REVIEW.md`（公开仓库）
- 状态：`EXTERNAL_APPROVAL_REQUIRED`；`public.users` / `public.employee` 的存在性、`id` 类型、主键/唯一约束、非空/生成策略、权限、RLS、备份覆盖全部 `NOT_CONFIRMED`。
- 原文要点：候选迁移脚本（001/059/060/061）**不创建、不修改** BASE 身份表；precheck 仅检查列存在与类型，**不验证主键/唯一约束、数据完整性、权限或扩展**；这些必须由 DBA 用权威 DDL 与只读查询确认。
- `R35-DATABASE-READINESS.md` 第 23 行：“R17 治理结论记录 BASE 权威 DDL 未随仓库提供，需 DBA 提供/确认基线，不能假定空库可直接迁移。”

### 2.2 现有“契约”均为代码内嵌、R03/R04 局部口径，非权威全量 Schema
- `server/db/migrations/schema-contract.json`（本 worktree，SHA256 `8da5af846b5190f0a59565a557a5ece850102354f605659d12fd88c8fc63ba46`）：`tables` 仅 7 张——`training_activity_records`、`employee_induction_records`、`wechat_user_bindings`、`biz_attachments`、`pg_sync_outbox`、`external_record_map`（外加常量表），**不含 88 张基础表**。
- `server/constants/r03Contracts.js`：`TABLES` 仅 6 张 Outbox/附件表；`OUTBOX_STATUS / SYNC_STATUS / AGGREGATE_TYPES / ERRORS / ContractError` 为代码内枚举与错误码，未打包为独立权威接口契约。
- `server/services/attachmentStorage.js`：附件对象存储抽象接口 `put / get / delete / getSignedUrl`；属代码内接口，非独立交付的存储契约文档。
- `server/services/syncOutboxService.js`、`outboxPublishers.js`、`workers/feishuOutboxWorker.js`：Outbox 入队/Worker 领取与回写逻辑在代码内；事务边界由 `assertTransactionClient`（禁止传入 Pool）保证。

### 2.3 Sprint-10 隔离 Schema 属“测试库重建”，非权威生产基线
- 证据：`reference-sprint10-schema-fingerprint.txt`、`reference-sprint10-migration-ledger.txt`、`reference-sprint10-schema-inventory.txt`。
- 指纹算法：对排序后的 `information_schema / pg_indexes` 清单（UTF-8）取 SHA256；`base_tables=88, columns=1644, indexes=519, schema_inventory_lines=3001, database=test_hse_sprint10, production_connected=false`。
- 账本自述（`reference-sprint10-migration-ledger.txt` 头部）：“该账本记录本次隔离库按现行 SQL 文件重建时实际应用的迁移；**并非生产迁移版本表**”。
- Sprint-10 系按 `psql ON_ERROR_STOP=0` 顺序应用碎片 SQL 构造测试库，报错被忽略（见迁移链审计报告）。

## 3. 未发现的交付物（缺口清单）

- [ ] 覆盖 88 张基础表的权威 Schema 指纹（冻结值）。
- [ ] 覆盖 88 张基础表的完整权威 DDL（PG 可执行、幂等、顺序确定）。
- [ ] 与生产 `schema_migrations` 对齐的权威迁移版本账本（版本号 / 文件 SHA256 / 顺序 / 回滚）。
- [ ] 表/字段/约束/索引权威清单（与隔离库测试清单区分）。
- [ ] 独立成文的数据访问接口契约（路由/入参/出参/权限/错误码）。
- [ ] 独立成文的 Outbox/Worker 契约（聚合类型、状态机、重试/死信、租约、幂等键）。
- [ ] 独立成文的错误码与事务边界规范。
- [ ] 独立成文的文件存储接口契约（provider/元数据/哈希/大小/有效期/私有读写）。
