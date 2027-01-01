# HSE-GO-LIVE-ACCELERATION-01 工作线 C：PostgreSQL 数据库就绪性报告

- 生成时间：2027-01-01 16:50（UTC+8）
- 工作线：HSE-GO-LIVE-ACCELERATION-01 / C（PostgreSQL 数据库准备）
- 结论先行：**本机隔离合成库空库初始化与幂等复跑已实测通过；这仅证明候选代码的 schema 装配、迁移账本、幂等与生产包装器 fail-closed 门禁在本机可工作，不等于生产就绪。** 生产版本/扩展/真实结构指纹/数据量/孤儿重复/权限与备份恢复均为未实测，必须由生产只读事实或生产操作条件补齐。

## 0. 边界与合规声明

- 只读源码：`F:\hse-production-acceleration-01\worktrees\go-live-acceleration-01`，分支 `integration/hse-go-live-acceleration-01`。
- git 观测：HEAD `edfbbcf847a766278a59b90e95be9c3955522c43`，Tree `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9`（与任务坐标一致）。
- 未修改源码、未提交、未推送、未访问任何生产/腾讯云数据库；未对既有共享/测试库（含 `test_bif_02_browser_e2e`）做任何读写。
- 本机隔离 PG：`127.0.0.1:55437`，user `postgres`（trust），PG 17.10，psql `D:\PostgreSQL\17\bin\psql.exe`。
- 本轮新建唯一合成库：`test_gl_accel_20270101_glc01`（RUN_ID `20270101-glc01`）。结束后库可保留以便复核；如需清理，仅 DROP 该库，勿动其它既有库。
- 本轮未引入 Docker/WSL/新依赖。

## 1. 实际执行命令与退出码（留证）

| # | 命令 / 动作 | 退出码 | 结果 | 原始日志 |
|---|---|---|---|---|
| 1 | `psql -h 127.0.0.1 -p 55437 -U postgres -d postgres -c "SELECT version();"` | 0 | PG 17.10 存活；`\l` 列出既有库（未触碰） | 会话记录 |
| 2 | `pwsh -File server\scripts\local-test-bootstrap.ps1 -DatabaseName test_gl_accel_20270101_glc01 -PgHost 127.0.0.1 -Port 55437 -User postgres -LogDirectory <TEST-LOGS>` | **0** | 70 步全过；`tables=199 views=13 elapsed_ms=43866` | `TEST-LOGS/db-bootstrap-run1.log` |
| 3 | runner 二次复跑：`DB_HOST=127.0.0.1 DB_PORT=55437 DB_USER=postgres DB_NAME=<合成库> MIGRATION_DB_NAME=<合成库> NODE_ENV=test node server/db/migrations/run-migrations.cjs --up` | **0** | stdout `[]`，新增 0 条；账本仍 11 条 | `TEST-LOGS/db-migration-run2-idempotent.log` |
| 4 | 生产包装器无参（fail-closed 负向）：`node server/db/migrations/run-production-migrations.cjs` | **2** | `REJECTED`，8 项 blockers | `TEST-LOGS/db-wrapper-noargs.log` |
| 5 | 包装器合成-only 复跑：`--synthetic-test-only --expected-db <合成库> --expected-host 127.0.0.1 --from 001 --to 014 --backup-verification-file <meta.json> --confirm "MIGRATE <db> ON 127.0.0.1 VERSIONS 001-014" --audit-file <jsonl>` | **0** | `SUCCESS`，applied=0，11 条已在范围，残留 advisory lock=0 | `TEST-LOGS/db-wrapper-synthetic-run.log`、`db-wrapper-synthetic-audit.jsonl` |
| 6 | 只读盘点：表/列/约束/索引/外键/扩展/角色/行数 | 0 | 见 `evidence/synthetic-*.csv`、`schema-migrations-ledger.txt` | evidence 目录 |

> 说明：步骤 2 中合成库由 bootstrap 脚本以 `CREATE DATABASE ... ENCODING 'UTF8' TEMPLATE template0` 新建；步骤 5 的备份夹具由 `pg_dump -F c` 从该合成库导出，`pg_restore --list` 复核 3292 条目录、SHA256 与大小一致，**仅用于本机验证包装器备份门禁，不是生产备份**。

## 2. 数据库迁移 / 初始化入口与账本机制盘点

### 2.1 入口分层（当前候选源码实际结构）

1. **空库编排脚本**：`server/scripts/local-test-bootstrap.ps1`（本机隔离测试初始化入口）。固定顺序：
   - 安全护栏：仅 `127.0.0.1`、非 5432、库名 `^test_[A-Za-z0-9_]+$`、禁止保留名；
   - 新建/重置库；`local_test_meta.bootstrap_ledger` 记录本编排层文件与 SHA256；
   - 53 个前置基础/业务 SQL（`sql/auth_schema.sql`、`sql/unified_schema.sql`、RBAC/工作流/通知/事故目标/文档、员工主数据 v59–v68、组织中心 v68、基础主数据 v69、任职模型、各业务模块、考核/培训/预警/交接站/车辆/制度等）；
   - 正式版本 runner `server/db/migrations/run-migrations.cjs --up`；
   - 培训表结构 CLI `server/migrate-training-schema.js --confirm-schema-ddl --target-db <库>`（带本地 DDL 授权令牌）；
   - 13 个后置候选 SQL（事故附属台账、检查隐患关联、考核 schema 漂移、扣减去重、事件补偿、风险画像、本地种子）。
2. **正式账本 runner**：`server/db/migrations/run-migrations.cjs`。账本表 `public.schema_migrations(version PK, name, sha256, execution_ms, applied_at)`。
   - 单迁移托管事务：`BEGIN` → advisory xact lock `781003001` → 执行 SQL → 写账本 → `COMMIT`；异常 `ROLLBACK`。
   - 账本 SHA256 与磁盘文件不一致时拒绝执行；支持 `--dry-run`（事务内执行后 ROLLBACK）、`--down <ver>`、`--status`、显式版本范围（禁止跳序）。
   - 迁移文件内禁止顶层 `BEGIN/COMMIT`（否则内层 COMMIT 破坏外层事务原子性）。
3. **生产包装器**：`server/db/migrations/run-production-migrations.cjs`。fail-closed 门禁：显式授权、期望库/主机、版本范围、备份核验文件、人工确认、连接环境、TLS 模式；连接后二次核对 `current_database()/current_user/地址/端口`；记录锁等待/语句超时、前后行数与账本快照、审计 jsonl。
4. **运行时**：`server/app.js` 启动仅 `testConnection()` 探活，**不在启动时自动跑迁移/建表**；`config/db.js` 在环境变量缺失时默认库 `safety_dashboard`、端口 5432，但 runner 与集成门控在连接前即拒绝这些默认值。

### 2.2 正式账本版本（11 条，磁盘 SHA 与账本一致）

| version | 文件 | SHA256（前 16 位） |
|---|---|---|
| 001 | 001_r03_core_tables.sql | f983bad5ba1cba249d4 |
| 005 | 005_r04_t0b_pkg4_attachment_gc.sql | 5d3812e5655c5fa4 |
| 006 | 006_r04_dual_deploy_audit_table.sql | c445f4cbfa697eac |
| 007 | 007_r04_legacy_migration_ledger.sql | a81289efdfab25062f |
| 008 | 008_r04_legacy_batch_partial_status.sql | ba7da4ea825056e7d2 |
| 009 | 009_r04_legacy_batch_status_width.sql | f8031813aefa5e8a |
| 010 | 010_r04_mobile_v1_operations.sql | e081c317b0e6dbec |
| 011 | 011_legacy_core_schema.sql | e741437ac271526f3 |
| 012 | 012_runtime_module_tables.sql | 286258ed1943a327ed |
| 013 | 013_legacy_schema_upgrade_compat.sql | 0829c7da36fa67e7d |
| 014 | 014_rule_engine_observability_columns.sql | 7243e9994dc2ddb59 |

- 目录中**没有 002/003/004**（版本号缺口为历史既有状态，非本轮删除）。
- 关键限制：**完整空库结构不等于由正式账本单独装配**。前置 53 个 SQL 与后置 13 个候选 SQL 不在 `public.schema_migrations` 账本内，仅记 `local_test_meta.bootstrap_ledger`。生产升级路径不能只跑 runner，必须有权威、版本化的全量装配定义（见第 5 节风险）。

### 2.3 历史 / 新旧结构关系（源码 + 合成库观测）

- `hazards`（统一/正式隐患，67 列，2 个 FK）：FK 仅 `checker_id → employee.id`、`fixer_id → employee.id`；`client_request_id` 部分唯一索引做并发防重；`hazard_record_id`、`inspection_record_id` 来自 W4 关联 SQL（pending-approval `20261204_hazard_inspection_link.sql`），仅有普通/部分唯一索引，**无外键约束**。
- `hazard_record`（检查隐患/历史隐患，42 列，**0 个 FK**）：定义于 `server/sql/hse_employee_master_v64_extension.sql`；`employee_id/responsible_id/reviewer_id/department_id/position_id/task_id/record_id` 均为松散引用。`hazards.hazard_record_id` 溯源到 `hazard_record.id`，但数据库层不强制参照完整性。
- 组织/权限：`department`（自引用 parent）、`position`（FK → department）、`hse_org_unit`、`hse_operation_unit`、`hse_employee_org`（8 个 FK：employee/department×6/position）、`hse_employee_relation`、`hse_responsibility`/`hse_responsibility_area`。
- 待审批/整改/事故/巡查：`rectification_task`、`rectification_action`、`review_record`、`inspection_record`、`accidents`（FK → employee）、`violation_records`（51 列，0 FK）、`hazard_versions`、`hazard_attachments`、`hse_events`、`sys_operation_log`。
- 双角色模型：`users.role`（文本：admin/hse_manager/production/group_admin/...）与 RBAC `roles/role_menu/user_role`（admin/manager/viewer）并存；种子中 `user_role` 仅 1 行，正式授权映射需生产只读核对。
- 合成库种子行数：users 10、employee 5、sys_operation_log 4；hazards/hazard_record/violation_records/accidents/Outbox/外部映射均 **0 行**。

## 3. 本机实测结果（已验证项）

### 3.1 空库初始化 — PASS_WITH_GAPS
- 候选代码在隔离 `test_*` 空库上由 bootstrap 编排完成装配，退出码 0，产出 199 基表 / 13 视图 / 979 索引 / 58 外键 / 53 唯一约束 / 1442 CHECK / 22 触发器 / 194 序列。
- 账本 11 条，SHA256 与磁盘文件逐一匹配（`evidence/schema-migrations-ledger.txt`）。
- 缺口：该路径验证的是“当前候选的全新空库装配”，**未验证从既有生产历史结构升级到当前候选**。

### 3.2 幂等 / 重复执行安全 — PASS（runner 与包装器）
- runner 二次 `--up`：退出 0，返回 `[]`，账本仍 11 条，无重复写入。
- 包装器合成-only 复跑：SUCCESS，`applied=[]`，前后 6 个关键表行数一致（sys_operation_log 4、其余 0），残留 advisory lock=0。
- 前置/后置 SQL 自身采用 `IF NOT EXISTS` / `DO` 存在性判断（010 另用 `migration_010_created_objects` 来源账本登记其创建对象），但这部分幂等性未在重复 bootstrap 下二次全量复跑验证（runner 账本路径已验）。

### 3.3 包装器 fail-closed — PASS（负向 + 合成正向）
- 无参：退出 2，阻断 `ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED / EXPECTED_DB_MISSING / EXPECTED_HOST_MISSING / VERSION_RANGE_MISSING / BACKUP_VERIFICATION_FILE_MISSING / MANUAL_CONFIRM_MISSING / DB_CONNECTION_ENV_MISSING / DB_TLS_MODE_REQUIRED`。
- TLS 策略：`disable` 仅允许 synthetic-only + 回环 + 非 5432 + `test_*` 库；生产/外部缺 TLS 即 fail-closed。
- 合成正向：身份核对全部 true，备份 dump 经 PGDMP 魔数、SHA256、大小、`pg_restore --list` 复核。

### 3.4 孤儿 / 重复 / 事务边界 — 本机 NOT_RUN（受限）
- 孤儿检测：合成业务表 0 行，无法在本机检出真实孤儿；松散引用列清单见 2.3 与 `evidence/synthetic-fk-list.csv`。
- 重复检测：种子 users.username、employee.employee_code 无重复；真实业务唯一约束下的重复需生产数据。
- 事务边界：代码层确认 runner 单迁移托管事务 + advisory lock + 异常 ROLLBACK；`--dry-run` 路径存在但本轮未对新迁移执行 dry-run 回滚演示。
- 回滚：`rollback/` 目录仅有 001、005、006、007、008、009、010 的 down 脚本；**011、012、013、014 无 down 文件**。010 down 脚本仅撤销来源账本登记、且不含业务数据的对象；含业务数据或来源缺失则拒绝破坏性回滚。真实数据回滚未在本机执行。

## 4. B-01 ~ B-13 数据库维度门禁归类与结论

> 分类口径：**代码可修复** / **本地测试可验证** / **必须生产只读事实** / **必须生产操作条件**。状态沿用：PASS（本机实测通过）、PASS_WITH_GAPS（本机通过但有缺口）、NOT_RUN、BLOCKED。

| 门禁 | 数据库相关内容 | 本机结论 | 当前证据 | 归类 / 下一步 |
|---|---|---|---|---|
| **B-01** 生产 PG 实际版本 / Schema / 表结构指纹 | 生产版本、扩展、角色、对象/列/约束/索引指纹与候选对照 | **NOT_RUN（生产未知）** | 本机仅知隔离 PG 17.10；候选空库指纹见 evidence。`pgcrypto` 已在合成库安装，`pg_trgm/btree_gin/btree_gist/unaccent/uuid-ossp` 可用未安装 | **必须生产只读事实**：授权只读会话后跑 dba-readonly-evidence 的 01/02/05/06/07 只读 SQL，产出生产版本、扩展、角色、Schema/列/约束/索引指纹，与候选对照；版本 <16 或扩展/结构存在未解释差异时，先在等价版本隔离环境编兼容补丁，禁止直改生产。 |
| **B-02** 生产迁移基线与迁移账本 | 生产起点、账本权威定义、001→014 全链在克隆库升级、幂等、锁等待/耗时、中断回滚 | **NOT_RUN（生产未知）**；本机 runner 账本机制与空库装配、二次复跑 PASS | 本机账本 11 条、SHA 一致、二次复跑 0 新增；但前置/后置 SQL 不在正式账本，生产升级起点与权威装配定义未确认 | **必须生产只读事实 + 生产操作条件**：先只读确认生产现有账本/版本与对象基线；从最近生产备份克隆隔离预发库，在克隆库跑全链升级并记录退出码/指纹/行数/锁等待，重复跑验幂等，演练中断与回滚；对历史样本行对账。**本机空库 PASS 不能替代克隆库升级证据。** |
| **B-03** 正式 DB 备份 / PITR / 恢复演练 | 自动备份策略、PITR、保留期、加密、隔离恢复演练、RPO/RTO | **NOT_RUN（生产未知）** | 本机 `pg_dump -F c` + `pg_restore --list` 仅为包装器门禁夹具；非生产备份 | **必须生产操作条件**：只读核对云备份/PITR/保留期/加密；隔离实例用最近生产备份完成恢复演练并核对版本/扩展/Schema/账本/行数/序列/约束索引/角色；签署 RPO/RTO 与 DBA 演练记录。 |
| **B-04** 生产 TLS 证书链与服务端身份 | DB 连接 TLS 模式/CA、主机名校验、证书续期责任 | **NOT_RUN（生产未知）** | 本机 TLS 策略代码已审：require/verify-full/disable，disable 限本机合成；fail-closed 负向通过 | **必须生产只读事实**：核对生产 DB TLS 模式、CA 与主机名校验、证书链/有效期/告警；本机策略代码可作为对照基线。 |
| **B-05** 新旧隐患数据关系及迁移审批 | hazards 与 hazard_record 职责边界、历史整改保留/关联、事故/人员关联、统计口径 | **NOT_RUN（生产未知）**；本机已盘清两表结构与松散引用 | hazards 67 列/2 FK；hazard_record 42 列/0 FK；关联仅索引无 FK；待审批关联 SQL 为 pending-approval（未获生产执行审批） | **必须生产只读事实 + 业务签字 + 生产操作条件**：先只读采生产两表行数/样例/关联完整性；业务负责人裁定权威表与边界并签字；DBA 按签字件编正式迁移 SQL 纳入账本，预发克隆库回填对账，补隐患/事故全链路 E2E，获批窗口执行。**禁止以 pending-approval 直连生产。** |
| **B-06** 旧 H5 直写飞书路径与切换 | 旧入口/Worker 写入目标盘点（数据库侧：Outbox/历史表残留） | **NOT_RUN** | 本机不涉及旧 H5/Worker 运行态 | 运维只读盘点为主；数据库侧仅在迁移对账阶段核对旧入口产生的历史行归属。 |
| **B-07** 小程序接口 / 认证 / 数据底座 | 移动端 v1 表与鉴权、数据权限、PG 持久化 | **NOT_RUN（生产未知）**；010 迁移已建移动端操作表（来源账本 31 列/11 索引/2 表） | 010 在合成库落地；真机/真账号与生产只读核对未做 | 业务签字是否纳入首发；纳入则逐页迁 Express `/api/mobile/v1/*`，补鉴权/权限/PG 持久化与集成测试；生产只读核对旧入口。 |
| **B-08** PG→Outbox→飞书 同步开关/幂等/重试/监控 | Outbox 表结构、幂等键、积压/重试/对账 | **NOT_RUN（运行态未知）**；表结构在合成库存在（15 列，0 行） | `pg_sync_outbox`、`external_record_map` 已建；真实写入/幂等/重试/死信/对账未实测 | 独立测试飞书应用与凭据；隔离环境真实 API 连通与幂等重试；补 Outbox 入队与只读对账/监控；业务接受副本定义后受控分批启用。 |
| **B-09** 正式用户 / 角色 / 权限与数据范围 | 账号域、角色映射、行级范围过滤、权限码 | **NOT_RUN（生产未知）** | 本机见双角色模型（users.role 文本 + RBAC 表），种子映射不完整；本轮未改运行时代码 | 业务裁定各端点角色/权限码与数据范围；后端补显式 `requireRole/requirePermission` 与行级过滤及 403 测试；生产只读核对正式账号/角色/数据范围；独立安全复核。 |
| **B-10** 生产部署 / 健康检查 / 回滚 / 运维责任 | DB 运行态、健康门禁、回滚责任 | **NOT_RUN** | 本机仅 DB 层；部署/进程/端口基线在运维线范围 | 预发主机基线、启停/拉起/探针、失败回滚演练、责任签字另归 B-10。 |
| **B-11** 生产前后端真实运行态验证 | 真实链路（Express/PG/前端/反代/健康门禁） | **NOT_RUN** | 本机无真实前后端链路 | 预发与获批生产窗口冒烟、错误率/Worker/Outbox 积压观测。 |
| **B-12** 用户验收 / 业务规则 / 正式发布审批 | 决策登记册、证据链复核、发布批准 | **NOT_RUN** | 不属数据库实测 | D-01~D-12 签字；外部证据关闭 B-01~B-11；独立复核；用户最终批准。 |
| **B-13** 既有测试债务与看板生产数据就绪性 | 测试债务、typecheck 债务、看板数据源空态/错误态语义 | **局部本机事实** | 本机合成库业务表 0 行，看板空态语义未对生产数据核对 | 债务批次治理；B-01/B-06 关闭后重新核对看板数据源与空态/错误态；后续清理旧库残留（如 `test_bif_01_hazard_e2e_v2`）。 |

### 对重点门禁的明确结论
- **B-01：BLOCKED / NOT_RUN。** 本机无法取得生产版本/扩展/角色/指纹；当前仅有候选空库本机指纹，不能作为生产对照结论。
- **B-02：BLOCKED / NOT_RUN。** 本机验证了 runner 账本与空库装配、幂等；生产迁移起点、既有账本一致性、克隆库升级与回滚演练均缺生产证据。
- **B-05：BLOCKED / NOT_RUN。** 两表职责边界与历史关联完整性必须以生产只读数据 + 业务签字为准；本机已盘清松散引用与无 FK 现状。
- **B-13：PASS_WITH_GAPS（局部）。** 本机结构与债务事实可归档；看板生产数据源就绪性待 B-01/B-06 事实后复核。

## 5. 发现的风险与缺口（需后续处置）

1. **权威全量装配定义缺失于正式账本**：前置 53 个 SQL 与后置 13 个候选 SQL 不入 `schema_migrations`，生产升级若只跑 runner 会缺表/缺列。建议：将生产全量 DDL 纳入版本化账本或提供明确的基线快照 + 增量迁移双轨定义，避免“空库可起、旧库不可升”。
2. **隐患关联无数据库外键**：`hazards↔hazard_record↔inspection_record` 及 `hazard_record` 各人员/组织列均为松散引用；孤儿只能靠应用层或只读对账 SQL 发现。B-05 裁决后应明确是否补 FK 或在对账层兜底。
3. **回滚覆盖不全**：011/012/013/014 无 down 脚本；包装器虽支持版本范围与账本快照，但这些版本在生产窗口若需回退缺少受控 down 路径。
4. **双角色模型**：`users.role` 文本与 RBAC `roles/user_role` 并存，授权来源不单一，B-09 需在生产只读核对后收敛。
5. **pending-approval SQL 未审批**：事故附属台账、检查隐患关联、考核漂移/补偿等仍为候选；本机可应用于合成库，**禁止据此认为可在生产执行**。
6. **非测试库名/端口门禁在 runner 代码层存在**（`assertSafeTestDatabaseName`、`resolveTestPort`、`assertLoopbackHost`），负向直连测试因环境 hang 被中止、未取得干净退出码；代码静态可确认门禁存在，运行态负向结论标记为 NOT_RUN，建议后续在受控环境补一条干净负向用例。

## 6. 证据与日志索引

- 报告：`F:\HSE-GO-LIVE-ACCELERATION-01\DATABASE-READINESS-REPORT.md`（本文件）
- 结构化证据：`F:\HSE-GO-LIVE-ACCELERATION-01\evidence\database-readiness.json`
- 表清单：`evidence/synthetic-table-list.txt`；表/列/PK/FK/唯一计数：`evidence/synthetic-table-inventory.csv`；外键明细：`evidence/synthetic-fk-list.csv`；账本：`evidence/schema-migrations-ledger.txt`
- 原始日志（`F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\`）：
  - `db-bootstrap-run1.log`（空库初始化，exit 0）
  - `db-migration-run2-idempotent.log`（runner 二次复跑，exit 0）
  - `db-wrapper-noargs.log`（包装器 fail-closed，exit 2）
  - `db-wrapper-synthetic-run.log`、`db-wrapper-synthetic-audit.jsonl`（包装器合成复跑，exit 0）

## 7. 未完成 / 未实测清单

- 既有生产历史库升级路径（缺克隆库与旧结构夹具）。
- 真实业务数据上的外键孤儿、重复、序列水位、统计口径对账。
- 生产版本/扩展/角色/权限/数据量只读事实。
- 生产备份/PITR/隔离恢复演练与 RPO/RTO。
- 011–014 down 回滚脚本补齐与真实数据回滚演练。
- Outbox 真实写入幂等/重试/死信/对账与飞书副本链路。

> 再次声明：本报告所有 PASS 均限于本机隔离合成库与代码静态核查；未获生产只读事实与生产操作条件前，任何数据库维度门禁均不得记为生产就绪。
