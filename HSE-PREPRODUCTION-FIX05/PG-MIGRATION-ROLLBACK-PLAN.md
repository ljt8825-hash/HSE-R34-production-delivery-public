# FIX05 PostgreSQL 迁移与回滚方案

状态：方案已形成；`PRODUCTION_MIGRATION_EXECUTION = NOT_RUN`（本轮禁止生产迁移）
基线：`304c544d41fdf8057723e3ab0966da65befb1cdf`

## 1. 迁移资产全量审查结论

### 1.1 核心执行器范围

`server/db/migrations/run-migrations.cjs` 的 `listMigrationFiles()` 仅匹配 `^\d{3}_[a-z0-9_]+\.sql$`，当前只识别以下 9 个核心迁移：

| 顺序 | 文件 | 作用摘要 | 可回滚 |
|---|---|---|---|
| 000 | `000_baseline_schema.sql`（691,921 bytes） | 基线 199 张业务表结构（由 fingerprint 校验） | 无 down 文件，不得原地回滚 |
| 001 | `001_r03_core_tables.sql` | `training_activity_records`、`employee_induction_records`、`wechat_user_bindings`、`biz_attachments`、`pg_sync_outbox`、`external_record_map` 及索引 | 有 down |
| 005 | `005_r04_t0b_pkg4_attachment_gc.sql` | `attachment_storage_gc_tasks` | 有 down |
| 006 | `006_r04_dual_deploy_audit_table.sql` | `sys_operation_log` | 有 down |
| 007 | `007_r04_legacy_migration_ledger.sql` | 历史迁移控制面 `legacy_migration_batches/records/failures` | 有 down |
| 008 | `008_r04_legacy_batch_partial_status.sql` | batch 状态增加 partial 等 | 有 down |
| 009 | `009_r04_legacy_batch_status_width.sql` | batch 状态字段加宽 | 有 down |
| 010 | `010_r04_mobile_v1_operations.sql` | `hazards`、`grid_inspection_records`、`mobile_dispatch_tasks` 及列/索引（含 DO/动态 SQL、来源账本 `migration_010_created_objects`） | 有 down，但遇业务数据会拒绝并转补偿 |
| 011 | `011_r04_hazard_versions_audit.sql` | `hazard_versions`、`migration_011_hazard_version_remap`、唯一索引与 FK | 有 down（仅撤销唯一索引/FK，不删表） |

### 1.2 审计与约束事实

- `run-migrations.cjs` 的 `assertSafeTestDatabaseName()` 只允许 `^test_.+|.+_test$` 且拒绝包含 `safety_dashboard` 的库名，因此**现有迁移执行器不能直接指向生产库名**；`--status` 为只读，可用于诊断。
- `schema-fingerprint.json` 记录 199 张业务表；完整指纹比较模式下，生产库若缺少任何期望表、存在未登记额外表、列定义/索引不一致，状态会落为 `PARTIAL_OR_INCOMPATIBLE` 或 `INCOMPATIBLE`，执行器 fail-closed。`COMPLETE_LEGACY_WITHOUT_LEDGER` 仅在完整结构匹配且无账本时成立，生产旧库大概率不满足。
- 008/009 的 down 与 010/011 的 down 存在顺序依赖：010 down 依赖 `migration_010_created_objects` 来源账本，并且当目标表已有业务数据时拒绝自动删除；011 down 仅移除唯一索引/外键，不删除 `hazard_versions` 与 remap 表。
- `server/db/migrations/000_baseline_audit.json`、`schema-contract.json`（版本 `R03-WP1-1.0.0`，baseCommit `33c820a2ccca0a1d738546cfc0ade9da475c7cf3`，ledger `schema_migrations`）与 `schema-compat-map.json`（仅排除 `schema_migrations`，无额外允许对象）是当前指纹口径。
- `server/sql/pending-approval/` 存在 8 个尚未纳入核心迁移链的 SQL（20261201/20261204/20261229/20261230，涉及事故闭环、隐患巡检关联、评估表漂移、评估事件补偿等）。它们**必须先单独走审批与兼容性评估**，不能随 000–011 混入本轮迁移。
- `deploy/fix04/dba-readonly-extract.sql` 历史模板并非纯 SELECT；本轮已用 `deploy/fix05/PRODUCTION-PG-READONLY-AUDIT.sql` 替代，作为生产只读盘点唯一入口。

### 1.3 全量迁移相关文件盘点

- 证据：`evidence/migration-inventory-static.json`（`deploy/fix04/inventory-migrations.cjs` 输出，exit 0）：共 194 个文件，`core_migration=23`（含 down 与执行器/JSON）、`legacy_sql_or_doc=157`、`pending_approval=13`、`other=1`。
- 结论：迁移目录不是“只跑 9 个文件”，任何生产动作必须先完成分类审批；本轮只生成审计与方案，不执行迁移。

## 2. 空库初始化顺序（未来经审批在隔离/新库执行）

1. 创建新库与新最小权限业务账号（业务账号不得为 superuser/owner，迁移使用独立 DBA 账号）。
2. 校验目标连接为**空库**（`public` 无用户表），并记录实例版本（要求 PostgreSQL 17.x，与本地 17.10 接近，由 DBA 确认）。
3. 开启 `schema_migrations` 账本并记录基线版本。
4. 按序执行：`000_baseline_schema.sql` → `001` → `005` → `006` → `007` → `008` → `009` → `010` → `011`（每一步单事务或按执行器事务规则，失败即停）。
5. 每步后执行 `--status`/只读核对，确认账本行、表数（199 业务表 + 账本）、核心列数、索引数。
6. 执行 `PRODUCTION-PG-READONLY-AUDIT.sql` 全量自检，要求 A7/A7B/A7C/A8/A8B/A9/A9B 差异为 0。
7. 空库初始化完成后再进入历史数据迁移；不得直接拷贝旧库物理文件替代逻辑初始化验证。

## 3. 现有生产库兼容性检查顺序

1. **只读账号连接**（禁止使用业务写账号或超级用户执行盘点）。
2. 在只读事务中执行 `PRODUCTION-PG-READONLY-AUDIT.sql`，保存完整结果。
3. 先看 A1/A2/A3：确认实例版本、库名、角色、schema、容量。
4. 看 A5/A6：确认是否存在 `schema_migrations` 及已登记版本/校验和；无账本时不得擅自补写账本，需 DBA 依据结构比对给出登记方案。
5. 看 A7/A7B/A7C：期望表是否存在、是否有多余表；任何差异先形成差异清单。
6. 看 A8/A8B/A9/A9B/A10：列、类型、默认值、可空、索引、约束逐项差异。
7. 看 D01–D26：重复键、孤儿、幂等键重复、序列落后、无效索引/约束等数据质量阻塞。
8. 由 DBA 与研发共同出具 `兼容性判定`：
   - `COMPATIBLE_FOR_CORE_MIGRATIONS`：全部核心结构完全匹配且无阻塞数据问题；
   - `PARTIAL_OR_INCOMPATIBLE`：存在表/列/索引差异 → 先编制前置兼容迁移（单独审批），不得直接运行核心执行器；
   - `DATA_BLOCKERS_PRESENT`：结构可但数据重复/孤儿/序列问题 → 先出只读核查与经审批的数据处置方案；
   - `AUDIT_BLOCKED`：无只读账号或查询失败。

## 4. 迁移依赖图

```
000_baseline_schema
  └─ 001_r03_core_tables
       ├─ 005_attachment_gc (依赖 biz_attachments/对象存储元数据约定)
       ├─ 006_sys_operation_log (审计)
       ├─ 007_legacy_migration_ledger
       │    ├─ 008_batch_partial_status
       │    │    └─ 009_batch_status_width
       │    └─ 010_mobile_v1_operations (依赖 users/employee 基线)
       │         └─ 011_hazard_versions_audit (依赖 hazards)
       └─ (001 中 pg_sync_outbox/wechat_user_bindings/biz_attachments/external_record_map)
```

- 业务运行依赖：`010` 的 `hazards/grid_inspection_records`、`001` 的 `pg_sync_outbox/biz_attachments`、`006` 的 `sys_operation_log`、`011` 的 `hazard_versions`。
- 前置审批 SQL（pending-approval）不纳入此图，需在核心迁移完成后按各自依赖另行评估。

## 5. 历史数据迁移前置条件

- 核心结构完成并通过只读审计（A 组差异为 0）。
- 历史数据来源完成只读导出与行数/哈希基线（飞书多维表格、旧 H5、旧 Cloudflare Worker 存储后端，详见 `HISTORICAL-DATA-MIGRATION-MAP.md`）。
- 迁移工具 `server/scripts/r04-legacy-migration.cjs` 当前仅允许 `test_*/*_test` 库；生产数据导入必须使用单独审批的迁移执行方案与受控账号，不得用测试门控工具直连生产。
- 迁移控制面表 `legacy_migration_batches/records/failures` 已建立且批次可追溯；必须先 dry-run、再小批量、再全量，且保留原始导出文件 SHA256。
- 微信/飞书/COS 测试资源到位前，历史数据只能完成“只读盘点+映射+干跑”，不得向正式 PG 写入。

## 6. 迁移后校验方法

1. **数据量**：来源条数 vs `legacy_migration_records` 计数 vs 目标 PG 表 `count(*)`，分类（成功/孤立/失败/重复）对账为 0 差异或逐项说明。
2. **关联关系**：随机/分层抽样（至少每类实体 30 条，关键高风险全量）检查 `employee_code`→员工 ID、`client_request_id`、`object_key`、`hazard_id` 外键链路。
3. **唯一性**：复查 D02/D03/D05/D06/D07/D09/D10/D11/D13/D15 查询均 0 行；唯一索引有效（`indisvalid=true`）。
4. **序列**：D26 无落后风险；对每张有序列的表核对 `nextval` 与 `max(id)`。
5. **业务一致性**：抽样通过 Express API 读取目标记录并与旧来源字段逐字段比对（状态映射、时间、组织/员工归属）；Outbox 事件数与业务写入事务对应。
6. **账本一致性**：`schema_migrations` 无未知版本；`legacy_migration_batches` 全部批次终态与错误数一致。

## 7. 失败回滚方案

### 7.1 可自动回滚的迁移

- `001/005/006/007/008/009` 有对应 down 文件；回滚前先确认无依赖业务数据，按逆序执行，并在测试库验证 down 后重新 up 幂等。
- `010` down 需要 `migration_010_created_objects` 来源账本；仅当相关对象仍为迁移创建且无业务数据时可执行；若已有业务数据，执行器会拒绝并进入补偿方案，禁止强删。
- `011` down 仅撤销唯一索引与 FK，**不会删除** `hazard_versions` 和 `migration_011_hazard_version_remap`；如需彻底回退必须走第 7.2 节补偿方案。

### 7.2 不可直接回滚的迁移（必须补偿）

| 场景 | 原因 | 补偿方案 |
|---|---|---|
| 000 基线 | 无 down，且包含大规模表结构 | 以迁移前备份/PITR 恢复恢复旧库；或在新库重建后切回旧库，不改旧库结构 |
| 010 已产生业务数据 | 新建表/列已有真实记录，删除会丢数据 | 停写 → 只读导出新增数据 → 修订 down/补偿脚本（重命名归档或保留列）→ 在隔离库演练 → DBA 审批执行；优先采用“前向修复”而非删列 |
| 011 已生成版本/审计 | down 不删表，且版本审计有留存要求 | 采用前向兼容脚本修正索引/FK，保留审计表并归档，不物理删除历史版本 |
| 数据回填/导入 | 业务数据已写入 `training_activity_records`、`biz_attachments` 等 | 按 `legacy_migration_batches`/批次 ID 与 `target_pg_id` 生成补偿删除或作废方案（仅作废不物理删），经业务审批后执行 |

### 7.3 回滚触发条件与操作顺序

1. 任一迁移步骤 SQL 错误、账本写入失败或校验差异非 0 → 立即停止后续步骤。
2. 停止新版本业务写入（若已接流）；旧系统保持只读/写隔离，避免双写。
3. 判断是否在事务内：事务内失败由 PostgreSQL 自动回滚；已提交步骤按逆序评估 down 或补偿。
4. 若结构或数据已不可安全 down → 使用迁移前备份/PITR 恢复至独立新实例，校验后再决定切回，严禁直接在原生产库上叠加重试破坏现场。
5. 记录事故时间线、最后成功迁移版本、账本状态、恢复点 LSN/时间点。

## 8. 备份恢复与 PITR 验证方案

- 迁移前：由 DBA 执行全量逻辑备份 `pg_dump`（自定义格式）+ 确认 WAL 归档/自动备份与 PITR 窗口；记录备份 SHA256、开始/结束时间、备份实例。
- 恢复演练：将备份恢复至**隔离实例**，核对表数/核心行数/账本/A 组审计；记录恢复耗时（RTO）与可恢复时间点（RPO）。
- PITR 演练：在隔离实例验证按时间点恢复，确认 WAL 连续、恢复目标时间点前后数据差异符合预期。
- 未完成备份与 PITR 实测演练前，不得批准生产迁移窗口。
- 本轮未连接生产，因此 `BACKUP_PITR_VERIFICATION = NOT_RUN`。

## 9. 本轮结论

- 迁移资产已完成全量静态审查与分类；核心执行器存在生产库门控（仅 test 库），不可直接用于生产。
- 生产只读审计、生产迁移执行、生产回滚演练均 **NOT_RUN / 禁止执行**；需按本方案完成外部审批、只读审计、隔离库演练和 DBA 窗口后才能进入生产上线审批。
