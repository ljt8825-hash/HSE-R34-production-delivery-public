# SPRINT13-DB-AUTHORITY-STATUS — 双底座权威交付物逐项状态

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13 WP-A「双底座权威交付攻坚」（只读审计 + 外部交付请求；预期无代码 commit） |
| 候选基线 | `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`；继承 Sprint-12 最终） |
| 本 WP worktree | `F:\hse-sprint13\worktrees\wp-a-authority`，分支 `sprint13/wp-a-authority`；`git status --porcelain` 为空，无改动、无 commit |
| 执行环境 | Windows + PowerShell 7；隔离 PG `127.0.0.1:55432`（PG17, trust）；未连接 5432 / 腾讯云 / 生产库；未触碰运行中 `G:\hse-dashboard` 服务 |
| **总体状态** | **EXTERNAL_BLOCKED**（不计 PASS） |
| 代码 / SQL 改动 | 无（仅产出本报告与 evidence；未 commit、未 push、未上传） |
| commit sha | 无（worktree 保持干净，无代码改动可提交） |

> 状态口径：`PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED`；`NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 均不计 PASS。本报告未把任何隔离库 Schema/指纹宣称为权威基线，未自行补造 BASE `users/employee` 表。

---

## 1. 结论摘要

1. **Sprint-13 窗口（Sprint-12 收尾 2026-12-29 13:00Z 之后）未发现新增权威交付物**。本地 F 盘顶层、`G:\hse-dashboard`、用户 Downloads/Desktop/Documents、会话工作区、HSE 私有仓库（main / 分支 / 标签）、公开证据仓库（新提交 / 新目录 / 全树名称匹配）均未出现覆盖全量基础表的权威 DDL、BASE 身份表定义、冻结指纹、权威迁移账本、权威表/字段/约束/索引清单，或独立成文的访问/Outbox/错误码事务/文件存储契约。
2. 仓库内命中物全部为 Sprint-11/12 已记录的**局部物**：代码内枚举与中间件、6 张 R03/R04 表的 `schema-contract.json`、历史碎片 SQL（`server/sql/*.sql` 132 个、`sql/*.sql` 15 个）、待审批候选迁移 01/02、以及历史隔离库指纹（169 表 / 553 行，非权威）。
3. 沿用 Sprint-11/12 阻断结论：正式账本在空库于 `001_r03_core_tables.sql` 阻断（外键目标 `public.users` / `public.employee` 不存在），fail-closed 回滚，`ledger=0`；在外部权威基线交付前，WP-B 迁移链、WP-F 备份/回滚缺少可对照基准，WP-C/D/E 涉及身份、权限、数据范围与事务一致性的验收不可闭环。
4. 本轮**未在隔离库做权威重建与逐表对照**（缺基准，不可比）；隔离库已存在的 `test_hse_sprint12_mig_v2`（169 表 / 7 账本行）、`test_hse_sprint13_base`（166 表 / 7 账本行）仅作只读登记，不作为对照基准。

## 2. 八类交付物逐项状态表

> 分类口径：第 1 类「权威完整 DDL」验收项内含 BASE `users/employee` 身份表定义（任务书第 2 项）；其余 7 类与任务书一一对应。

| # | 交付物 | 是否存在 | 来源路径 / 坐标 | SHA256 / 完整性 | 相互一致性 | 对上线影响 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **权威完整 PG DDL**（全量基础表可执行 DDL + 执行顺序；含列类型/默认值/约束/索引/注释/权限/RLS） | **缺失** | 仓库内无全量权威 DDL。正式迁移 `server/db/migrations/001…010` 仅覆盖 R03/R04 局部表；`sql/unified_schema.sql`(48410B)、`server/sql/*.sql` 为历史碎片；`tools/ningjin_hse_schema.sql` 为 MySQL 方言 | 001 文件 SHA256 `f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01`；`schema-contract.json` 内 `migrationFileSha256` 与 001 一致（仅覆盖该文件自洽，不等于全量基线） | 碎片 SQL 前后向引用、空库不可复现；与运行期 `ensureTables` 引导的表存在漂移（见 Sprint-12 收口） | 阻断 WP-B 迁移链主路径；阻断新环境可审计重建；WP-F 备份/回滚缺权威对照 | **EXTERNAL_BLOCKED** |
| 1b | **BASE `users` / `employee` 身份表定义**（`id` 类型、主键/唯一约束、非空/生成策略、权限、RLS） | **缺失** | 仓库 `*.sql` 正则 `CREATE TABLE public.(users|employee)` **0 命中**。`sql/auth_schema.sql`(3177B, SHA256 `33d3cbf2fe1ce119efd82abca7d1f54364d36394abb4cbaf6b8a7060dbb7da09`) 为早期本地草案：无 schema 前缀、`users.id SERIAL`、含默认 admin bcrypt 种子；**无 `employee` 建表语句** | 与 001 外键口径（`users.id integer`、`employee.id bigint`）未冻结对齐；草案含生产不宜的默认种子 | 001 共 10 处外键引用 `public.users(id)`/`public.employee(id)`；005–010 未再直接引用 BASE 表 | 空库账本起链阻断点；身份链/权限/数据范围验收无基准 | **EXTERNAL_BLOCKED** |
| 2 | **权威 Schema 指纹**（表/列/约束/索引规模哈希 + 关键对象冻结指纹，可隔离复算） | **缺失** | 公开仓库 `Sprint-12/.../schema-fingerprint-sprint12-candidate.json` 为隔离库 `test_hse_sprint12_mig_v2` 快照（169 表 / 553 行）；仓库内无权威冻结指纹文件 | 隔离库实测 169 基表、7 账本行；该行级指纹由历史候选链 + 运行期 ensureTables 混合形成，非权威 DDL 重建结果 | 与权威 DDL 未对照；不可作为回滚/备份门禁基准 | 阻断 WP-F 回滚后指纹门禁；阻断 WP-B 验收对照 | **EXTERNAL_BLOCKED** |
| 3 | **权威迁移版本账本**（版本号、文件 SHA256、依赖顺序、回滚语句、基线起点；明确 MySQL 残留脚本处置口径） | **缺失** | 执行器 `server/db/migrations/run-migrations.cjs`(7562B, SHA256 `3e3c9779959590c2c6922a13981c6b645722e4262afeff24d7bb28b2f6cc7718`) 自建 `schema_migrations` 账本表；正式链 7 文件（001,005–010）；候选 01/02 未入账本 | 账本表结构与文件哈希校验逻辑在代码内；但缺权威基线起点与全量版本登记；`server/sql/`、`sql/` 碎片未纳入有序账本 | 空库账本 001 即回滚、`ledger=0`；候选链 EXTERNAL_APPROVAL_REQUIRED 未登记 | 阻断迁移顺序/幂等/回滚验收；阻断备份预案 | **EXTERNAL_BLOCKED** |
| 4 | **表/字段/约束/索引权威清单**（独立成文对照基准，含废弃/保留/迁移判定） | **缺失** | 仅 `schema-contract.json`(15196B, SHA256 `8da5af846b5190f0a59565a557a5ece850102354f605659d12fd88c8fc63ba46`) 覆盖 6 张 R03/R04 表；`server/db/audit/t3-schema-compat-audit.json` 为源码静态扫描产物，非清单基准 | 清单覆盖不全；无逐表/列/约束/索引的权威对照文本 | 无法做差异判定（COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED） | 阻断 WP-B 逐表差异判定；阻断 WP-E 隔离范围核对 | **EXTERNAL_BLOCKED** |
| 5 | **数据访问接口契约**（Express 统一入口路由清单、入参/出参、权限与数据范围、错误码；小程序不得直连 PG、不得双写） | **缺失**（仅代码内路由/中间件，无成文契约） | 路由挂载见 `server/app.js`（`/api/mobile/v1`、`/api/auth`、`/api/wechat-auth`、`/api/site-mgmt` 等 100+ 路由文件，含历史 `.bak`）；`miniprogram/` 无 DB 连接配置（不直连 PG） | 路由清单散落在 app.use 与各 route 文件；无独立成文的入参/出参/权限/数据范围契约 | 小程序→Express→PG 链路在代码层可辨；但口径未落文档 | 阻断 WP-B 接口迁移核对；阻断 WP-C/D/E 权限与数据范围验收 | **EXTERNAL_BLOCKED** |
| 6 | **Outbox / Worker 契约**（同事务入队、幂等键、状态机、租约/重试/死信、`external_record_map` 回写边界；禁止飞书反向覆盖 PG） | **缺失**（仅代码内实现与注释） | `services/syncOutboxService.js`（事务 client 防呆）、`workers/feishuOutboxWorker.js`（PG→飞书单向、目标白名单）、`services/outboxMappingAssembly.js` / `outboxPublishers.js` / `outboxFieldMappingAdapter.js`、`services/externalRecordMapService.js` | 状态枚举 `r03Contracts.js`；同事务边界在 `assertTransactionClient` 强制；但缺成文契约与外部可验收的边界说明 | 代码层方向为 PG→飞书；`feishuSyncClient.js`/`feishuBitableClient.js` 无 PG 写语句；WPS pull 为另一方向且双闸 fail-closed | 阻断同步链验收；阻断异步落库一致性与反向写审计闭环 | **EXTERNAL_BLOCKED** |
| 7 | **错误码与事务边界规范**（错误码表、事务边界、失败回滚口径、跨表/跨服务一致性判定标准） | **缺失**（仅代码内枚举/中间件） | `constants/r03Contracts.js` 含 WECHAT_/BIND_/ATTACHMENT_/CONTRACT 错误码；业务事务在各 Service `BEGIN/COMMIT/ROLLBACK`；`schema-contract.json` 约定 business row + attachment + outbox 同提交/回滚 | 错误码表分散在常量与各 Service；无成文规范与一致性判定标准 | 与 Outbox 同事务约定在代码注释内；未形成可评审规范 | 阻断容错判定、扣分一致性、越权/回滚口径验收 | **EXTERNAL_BLOCKED** |
| 8 | **文件存储契约**（附件对象存 COS、PG 存元数据与业务关联；签名/大小/类型/生命周期/删除一致性口径） | **缺失**（仅代码内抽象） | `services/attachmentStorage.js`（put/get/delete/getSignedUrl，HMAC-SHA1 COS 签名，对象键防穿越）；`services/attachmentGcService.js`（两阶段孤儿 GC）；`biz_attachments` 元数据表在 001 | 签名/键校验在代码内；缺成文的桶/生命周期/删除一致性/元数据关联契约 | COS 对象 + PG 元数据关联口径未落文档 | 阻断附件迁移与备份/恢复一致性验收 | **EXTERNAL_BLOCKED** |

## 3. 双底座架构证据与反向写入风险（只读核对）

### 3.1 代码 / 配置层「PG 为权威业务数据底座、飞书为异步只读副本」证据

| 证据点 | 坐标 | 内容 |
| --- | --- | --- |
| 唯一业务连接池 | `server/config/db.js:22` `new Pool(pgConfig)`（`pg`）；全仓运行期无 `mysql`/`mysql2` 接入 | 业务数据仅经 PostgreSQL 连接池访问；未发现第二业务主库 |
| Outbox 同事务入队 | `server/services/syncOutboxService.js` `assertTransactionClient` | 入队必须传事务 client，拒绝 `pg.Pool`；业务行 + 附件绑定 + Outbox 事件同生共死，孤儿事件被防呆拦截 |
| Worker 单向同步 | `server/worktrees/.../server/workers/feishuOutboxWorker.js` 头部注释 + `OUTBOX_DONE/DEAD/RETRY_SQL`、`MAP_UPSERT_SQL` | 声明「PG → 飞书只读副本，单向同步，绝不删除飞书记录」；Worker 对 PG 的写仅限 outbox 状态与 `external_record_map` 映射；目标表/白名单经 `assertFeishuTargetAllowed` |
| 飞书客户端无回写 | `services/feishuSyncClient.js`、`services/feishuBitableClient.js` 检索 `INSERT/UPDATE/DELETE` | 0 命中 PG 业务写语句；未发现从飞书记录反向改写 PG 业务表的路径 |
| 小程序不直连库 | `miniprogram/` 检索 `DB_HOST/DB_PORT/5432/55432` | 0 命中；小程序经 Express 访问业务，无直连 PG 配置 |
| 历史 WPS 反向写入已隔离 | `docs/HSE网格巡查身份链_WPS-PG-SYNC-01_...单向同步安全改造报告_20260911.md`；`services/wpsGridSyncScheduler.js`、`services/wpsGridPullEngine.js` | 历史上 PG→WPS 反向推送已下线（410 fail-closed）；现存 WPS→PG 单向 pull，调度器双闸（`SCHEDULER_ENABLED==='true'` 且 `WPS_GRID_SYNC==='true'`）fail-closed，未显式开启即休眠 |

### 3.2 反向写入风险面（需在契约/门禁中固化，本轮未发现现存反向写业务路径）

| 风险面 | 现状 | 待闭环项 |
| --- | --- | --- |
| 飞书 → PG 业务表回写 | 代码层未发现；`feishu*` 客户端无 PG 写 | 需成文契约明确禁止任何飞书侧变更反向覆盖 PG 业务表；审计扫描纳入门禁 |
| WPS → PG pull 写库 | 单向、幂等、双闸关闭；引擎 `pullWpsToPg` 插入/更新 `grid_inspection_records` 与 `grid_record_sync_map` | 需在权威契约中界定 pull 允许写入的表/字段、幂等键与冲突处置；确认生产 `WPS_GRID_SYNC` / `SCHEDULER_ENABLED` 关闭口径 |
| 旧 `.bak` / 历史路由 | `server/routes/` 存在多个 `.bak-pre-*`；`wps-dbsheet.js` 管理端 `requireRole('system_admin','admin')` | 上线前确认 `.bak` 不被挂载、旧管理路由不留开放写口 |
| 文档口径陈旧 | `server/README.md` 仍写 MySQL / 3306 / 旧 vehicles 模块；架构权威表述散落在历史 WPS-PG-SYNC / PG-SOURCE-SWITCH 文档与代码注释 | 需一份现行、权威、可评审的双底座架构与边界文档（归入交付物第 5/6/7 类） |

## 4. 命中的局部物清单（非权威交付，仅坐标引用）

| 局部物 | 坐标 | 覆盖范围 | 局限 |
| --- | --- | --- | --- |
| Schema 契约 JSON | `server/db/migrations/schema-contract.json` | 6 张 R03/R04 表列定义 | 不含全量基础表；无冻结权威指纹 |
| 契约常量 / 错误码 | `server/constants/r03Contracts.js`；各 `r04-modules/contracts.ts` | R03/R04 域枚举、状态、错误码 | 代码内枚举，非独立交付契约 |
| Outbox 入队 / 发布 / 映射 | `services/syncOutboxService.js`、`outboxPublishers.js`、`outboxMappingAssembly.js`、`outboxFieldMappingAdapter.js` | 事务 client 校验、幂等入队、映射组装 | 事务边界在代码内，非成文契约 |
| Worker | `workers/feishuOutboxWorker.js`、`outboxWorkerRuntime.js` | 领取/处理/重试/死信/租约/回写 | 状态机与边界在代码内 |
| 附件存储抽象 | `services/attachmentStorage.js`、`attachmentGcService.js` | put/get/delete/签名 URL、HMAC-SHA1 COS、孤儿 GC | 代码内接口，非独立存储契约 |
| 历史碎片 SQL | `server/sql/*.sql`（132）、`sql/*.sql`（15）、`tools/ningjin_hse_schema.sql`（MySQL 方言） | 各历史阶段结构/补丁 | 空库不可复现、未入有序账本 |
| 待审批候选迁移 | `server/sql/pending-approval/20261229_sprint12_schema_drift.sql`(01)、`..._02_assessment_tables.sql`(02) 及 rollback | Sprint-12 WP-B 漂移补齐 | EXTERNAL_APPROVAL_REQUIRED，未入账本；以仓库既有脚本为来源，未自创 BASE 表 |
| 旧线复核材料 | 公开仓库 `R35-FINAL-CLOSURE-01/.../BASE-IDENTITY-DDL-REVIEW.md`、Sprint-10/11/12 指纹/账本证据 | 历史验收/残缺重建记录 | 自身结论为 BASE DDL 未提供、指纹非权威基线 |

## 5. 边界声明

- **未做**：未在隔离库重建/比对权威 Schema（缺基准）；未跑全量 Jest；未读 `G:\hse-dashboard` 运行日志与 server 源码；未连接生产/腾讯云/5432。
- **未执行**：未补造权威表；未把隔离 Schema/指纹称为权威；未部署、切流、写飞书、写 WPS；未改 main / PR#7 / Sprint-08..12 证据；未 push、未上传。
- **证据性质**：本报告结论基于本地目录时间/名称/大小/哈希清单、仓库静态核对与 GitHub 远端只读查询；命中旧线材料仅作坐标引用，不代表其为权威基线。

## 6. 证据索引（`F:\hse-sprint13\evidence\wp-a-authority\`）

| 文件 | 内容 |
| --- | --- |
| `search-log.md` | 核对位置、命令 → 结果矩阵、判定依据、未执行项 |
| `remote-check.txt` | GitHub HSE 与公开仓库元信息、main HEAD、窗口内提交、分支/标签、全树名称匹配原始结果 |
| `recent-files.txt` | F 盘顶层 / G:\hse-dashboard / Downloads / Desktop 近期文件清单（时间/大小/路径） |
