# 数据库迁移装配 / 账本 / 兼容性 / 健康检查只读审计（HSE-GO-LIVE-ACCELERATION-03）

- 审计对象工作树：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`
- HEAD：`3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`（Tree `08baef8bf2644ca02e237fa1b21f5485a71d834a`，Parent `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`）
- 分支：`integration/hse-go-live-acceleration-03`
- 审计日期：2027-01-02（Asia/Shanghai）
- 配套证据：`evidence/migration-health-audit.json`、`evidence/migration-inventory.json`、`evidence/migration-inventory.csv`

> **结论口径**：本报告为**只读静态审计**，未连接生产库、未运行真实 PG 迁移、未执行 DDL/DML、未安装新依赖、未做任何 git 写操作。空库初始化、幂等、回滚、健康联动等运行态验证均属 **NOT_RUN_THIS_ROUND**；上一轮合成库结果仅作 **PRIOR_ROUND_EVIDENCE** 引用，待第三轮最终 HEAD 重跑。本报告**不构成生产 READY**。

## 0. 审计边界与状态标记

### 0.1 执行边界（已遵守）

- 未修改工作树源码、测试、配置；未 `git add/commit/push/checkout/reset/restore`。
- 未连接或操作生产数据库；未执行生产 DDL/DML/迁移；未安装新依赖。
- 唯一在工作树外产生的写入：`build-inventory.cjs` 只读清单脚本输出到本交付目录 `evidence/`，以及本审计报告 / JSON。
- 公开材料中未写入真实密码、生产主机或业务数据。

### 0.2 证据分类标记

| 标记 | 含义 |
| --- | --- |
| `STATIC_INVENTORY_AUDIT` | 基于磁盘文件、清单、脚本源码的静态复核与只读清单计算 |
| `PRIOR_ROUND_EVIDENCE` | 上一轮（GO-LIVE-ACCELERATION-02）本机合成库实测结果，仅供历史参考，**本轮未重跑** |
| `NOT_RUN_THIS_ROUND` | 第三轮尚未在最终 HEAD 上真实执行，不得标记为通过 |

### 0.3 工作树 Git 状态（只读核对）

`git status --porcelain` 显示工作树**非干净**，存在第三轮 P0 TLS 线的既有改动（**非本审计产生**，审计未触碰、未暂存、未提交）：

| 状态 | 路径 | 说明 |
| --- | --- | --- |
| M | `server/config/db.js` | 委托 `dbTls` 解析并把 ssl 传入 Pool（治理测试已改为对应断言） |
| M | `server/__tests__/test-governance-config.unit.test.js` | 同步调整保护清单与 db.js 断言 |
| ?? | `server/config/dbTls.js` | 未跟踪的 DB TLS 配置模块 |

> 提示：`bootstrap-manifest.json` 的 `candidateHeadReported` 仍登记为上一轮 `b4422d8f`，属上一轮口径；建议第三轮最终 HEAD 收口时更新到实际 commit（见 §9 缺口）。

---

## 1. 唯一权威 manifest 与脚本消费关系 `STATIC_INVENTORY_AUDIT`

### 1.1 权威清单

- 文件：`server/db/migrations/bootstrap-manifest.json`，`manifestVersion = gl-accel02-d-1.0.0`，账本表 `public.schema_migrations`。
- 账本列：`version, name, sha256, execution_ms, applied_at`（manifest 第 7–11 行）。
- 正式链：`001, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014`（11 条）；`002/003/004` 为历史空号，磁盘无对应编号 SQL。

### 1.2 消费 / 校验关系

| 消费方 | 位置 | 对 manifest 的使用 |
| --- | --- | --- |
| `run-migrations.cjs` | `listMigrationFiles()` 第 68–125 行 | 正式迁移集合**只认** `manifest.formalMigrations`；清单缺失/非法/为空/文件名重复/磁盘编号集合与清单不一致，一律 fail-closed（错误码 `MIGRATION_MANIFEST_MISSING / _INVALID / _EMPTY / _DUPLICATE_OR_MISSING_FILE / _DISK_MISMATCH / _BAD_ENTRY`） |
| `build-inventory.cjs` | 第 55–67、98–104、150–171 行 | 按 `manifest.stages` 赋分类/阶段/顺序；补充 `formalMigrations`；核对清单文件磁盘存在、正式版本连续性、未登记 SQL 漏登 |
| `run-production-migrations.cjs` | 第 32–37、346–349、587–596 行 | 复用 `applyUpCore` / `listMigrationFiles`；版本范围必须落在正式清单内；不复制改写迁移 SQL；不执行任何 down |

辅助文件 `server/db/migrations/schema-contract.json` 为参考契约，**未被 runner 代码 require/读取**，仅在测试注释中引用，不参与装配决策。

### 1.3 清单装配器运行结果 `STATIC_INVENTORY_AUDIT`

命令（只读，输出到交付证据目录，不写工作树）：

```
node server/db/migrations/build-inventory.cjs --out F:\HSE-GO-LIVE-ACCELERATION-03\evidence --repo F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03
```

- Node：`v22.23.2`
- 扫描 SQL 总数：**190**，`problems: []`（无清单漏登、无磁盘缺失、无正式版本错位）。

| 输出文件 | 字节 | SHA256 |
| --- | --- | --- |
| `evidence/migration-inventory.json` | 68165 | `c8eac8c7b82bb18192298ed3d9fbd56ae28977ceafeb92fcbb4809580417aa58` |
| `evidence/migration-inventory.csv` | 31764 | `374025727d0043df8284d2597dfcd52bf1b51a93a4626f2bbc463cfdeaba905e` |

### 1.4 分类计数（本轮 vs 上一轮）

| 分类 | 本轮 | 上一轮 | 口径 |
| --- | ---: | ---: | --- |
| `formal_migration` 正式迁移 | 11 | 11 | 入 `schema_migrations` 账本，唯一可被生产包装器调度 |
| `rollback_down` 正式回滚脚本 | 7 | 7 | `rollback/`，仅 test runner `--down` 使用 |
| `historical_init` 历史基线 | 53 | 53 | 既有结构基线，不入正式账本 |
| `pending_approval` 待审批候选 | 13 | 13 | 授权前不得进生产正式链 |
| `pending_approval_rollback` 候选回滚 | 5 | 5 | 随候选一并待审批 |
| `precondition_external` 外部前置 | 1 | 1 | `sql/auth_schema.sql`（认证线），本线只读引用 |
| `test_seed` 测试种子 | 1 | 1 | 禁用于生产 |
| `test_fixture` 测试夹具 | 1 | 1 | 兼容测试夹具 |
| `candidate_other` 其余候选/探针 | 97 | 97 | 不得静默并入正式链 |
| `excluded_out_of_scope` 排除备份 | 1 | 1 | 迁移前历史快照 |
| **合计** | **190** | **190** | 分类与上一轮完全一致，problems 均为空 |

### 1.5 漏登 / 重复建表 / 磁盘一致性 `STATIC_INVENTORY_AUDIT`

- **漏登**：`build-inventory` 对作用域内 `formal_migration / pending_approval / test_seed` 未登记项会输出 `UNLISTED_SQL`；本轮 0 条。
- **磁盘一致性**：清单登记文件均在磁盘（无 `MANIFEST_MISSING_ON_DISK`）；磁盘编号 SQL 集合与清单双向一致。
- **重复建表静态比对**：抽取正式迁移与历史基线 `CREATE TABLE` 表名比对，重叠仅 `hazards`、`sys_operation_log`（`sql/unified_schema.sql:374`、`:648` 亦有同名定义）：
  - `hazards`：010 用 `to_regclass('public.hazards')` 判存，不存在才建（`010_r04_mobile_v1_operations.sql:28-54`），历史库已存在时原样保留并跳过登记。
  - `sys_operation_log`：006 用 `CREATE TABLE IF NOT EXISTS` + `ALTER ADD COLUMN IF NOT EXISTS`（`006_r04_dual_deploy_audit_table.sql:10,30-43`）。
  - 静态比对**不能**替代生产旧库真实字段类型/约束/索引冲突核验。
- **顶层事务控制**：11 个正式 SQL 未检出顶层 `BEGIN/COMMIT`；`run-migrations.validateMigrationFileContent` 拒绝此类语句（`run-migrations.cjs:134-142`），避免内层 COMMIT 提前提交外层事务破坏原子性。

---

## 2. 正式迁移账本、SHA256 与入账逻辑 `STATIC_INVENTORY_AUDIT`

### 2.1 正式迁移文件 SHA256（本轮静态计算 vs 上一轮记录）

| 版本 | 文件 | 字节 | 本轮 SHA256 | 上一轮 fileSha | 一致性 |
| --- | --- | ---: | --- | --- | --- |
| 001 | `001_r03_core_tables.sql` | 12392 | `f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01` | 同左 | 匹配 |
| 005 | `005_r04_t0b_pkg4_attachment_gc.sql` | 2618 | `5d3812e5655c5fa4e90478aab4b3e729de7c4120cf80e2a04e792917806daf63` | 同左 | 匹配 |
| 006 | `006_r04_dual_deploy_audit_table.sql` | 6936 | `c445f4cbfa697eace58190bdf75f6873380a88819fa3de35e40a043050bfeb90` | 同左 | 匹配 |
| 007 | `007_r04_legacy_migration_ledger.sql` | 2958 | `a81289efdfab25062fda9ac6b8ac630900998f789beb782ad283000fa4fe4431` | 同左 | 匹配 |
| 008 | `008_r04_legacy_batch_partial_status.sql` | 407 | `ba7da4ea825056e7d20608ac0abc1655b36d9a4d095943fe5dac563795f82f5f` | 同左 | 匹配 |
| 009 | `009_r04_legacy_batch_status_width.sql` | 219 | `f8031813aefa5e8a9d15ffe93ca46cd43b9882bc688d5647b01c4f1b9e7eef04` | 同左 | 匹配 |
| 010 | `010_r04_mobile_v1_operations.sql` | 39843 | `e081c317b0e6dbec66dc86d8c57e917b1d50c1d306c30c10cc182e2c52218c4b` | 同左 | 匹配 |
| 011 | `011_legacy_core_schema.sql` | 18168 | `e741437ac271526f3ba857928a3c2726e519b997f6ee4f6eb1cb29714cf011fa` | 同左 | 匹配 |
| 012 | `012_runtime_module_tables.sql` | 22702 | `286258ed1943a327ed669981fcef8a6b2b43db70826551e4b3661fe74a7ffcc6` | 同左 | 匹配 |
| 013 | `013_legacy_schema_upgrade_compat.sql` | 5412 | `0829c7da36fa67e7daed275cbdc284a02bdba8e6660f944d37d4a33a99d29131` | 同左 | 匹配 |
| 014 | `014_rule_engine_observability_columns.sql` | 3116 | `7243e9994dc2ddb5925de223a0442c5ea7ed306ba88d49c6294e5e3ece62dae5` | 同左 | 匹配 |

> 11/11 文件 SHA256 与上一轮记录一致。账本内 SHA 与文件 SHA 的逐条一致性复核属于运行态，**NOT_RUN_THIS_ROUND**。

### 2.2 入账逻辑、重复执行保护、事务与失败处理

来源：`run-migrations.cjs` / `applyUpCore`（第 151–239 行）。

- **账本读取与 SHA 校验**：连接后先 `SELECT version, sha256 FROM public.schema_migrations`（第 163 行）；已入账版本若文件 SHA256 与账本不一致，抛错拒绝（第 168–170 行）。
- **重复执行保护**：目标集合按 `appliedMap` 跳过已入账版本；二次执行不会重复入账（第 204 行）。
- **事务行为**：每个迁移独立事务——`BEGIN` → `SET LOCAL lock_timeout/statement_timeout` → `pg_advisory_xact_lock(781003001)` → 执行 SQL → 写入账本 → `COMMIT`；SQL 与账本写入同事务（第 208–229 行）。
- **失败处理**：catch 后 `ROLLBACK`，错误携带 `migrationVersion / migrationName / migrationElapsedMs` 后重新抛出（第 230–236 行），不留脏表 / 脏账本。
- **版本范围门禁**：`from/to` 必须成对出现、在正式清单内、不倒置；范围内置版本之前的正式迁移须均已入账，禁止跳序（第 174–201 行）。
- **test runner 门禁**：主入口强制 `test_*` 库名、非默认端口、连接后二次核对 `current_database()`（第 38–66、283–296 行）。生产路径只允许走 `run-production-migrations.cjs`。

### 2.3 正式迁移核心对象 / 风险一览

| 版本 | 核心对象 | 主要风险 |
| --- | --- | --- |
| 001 | training_activity_records、employee_induction_records、wechat_user_bindings、biz_attachments、pg_sync_outbox、external_record_map | 外键引用 `employee(id)`/`users(id)`，前置缺失会失败；IF NOT EXISTS 不改既有表结构 |
| 005 | attachment_storage_gc_tasks + updated_at 触发器 | 纯技术表；回滚删除补偿任务记录，仅 test 库 |
| 006 | sys_operation_log（IF NOT EXISTS + 补列、列宽扩容、5 组审计回填 UPDATE、5 索引） | 含一次性 UPDATE；列宽扩容遇超长值可能失败 |
| 007 | legacy_migration_batches / records / failures | DROP 账本表会删除迁移台账，仅 test 库 |
| 008 | 放宽批次状态 CHECK，加入 `completed_with_errors` | 回滚收紧 CHECK 遇新状态行会失败 |
| 009 | 批次状态列 varchar(16)→(24) | 缩回宽度遇超长值类型转换失败 |
| 010 | migration_010_created_objects、hazards、grid_inspection_records、mobile_dispatch_tasks + 列/索引 | 既有表缺列或类型不符时不修正；回滚按来源账本+指纹核验，含业务数据零 DDL；hazards/grid 本体永不 DROP |
| 011 | violation_records、training_plans/attachments/versions/requirements、assessment_records、certificates、personnel_assessment_summary、risk_score/level 系列、hse_grid_inspection_records、license_demerit_records、vehicle_inspection_records、hse_sanwei_score_monthly、hse_safety_culture_monthly；training_records 约 21 个兼容列 | 新建业务表 + 补列；DROP 销毁业务数据 |
| 012 | hazard/risk/emergency/目标责任/驾驶员检查等附件、版本、关联表；risk_sources/hazards/grid/users/training_records 补列（含 hazards/grid `sync_revision` NOT NULL DEFAULT 1） | NOT NULL DEFAULT 由默认值填充；既有列类型冲突不修正；DROP 销毁附件/版本/关联数据 |
| 013 | file_records/import_logs 兼容列与索引；7 条 UPDATE 回填；4 列 SET NOT NULL | **不可逆数据迁移**；NOT NULL 提升在存在无法回填 NULL 行时失败（单事务回滚） |
| 014 | hse_assessment_rule 可观测列 + 注释 + 部分索引 idx_rule_integration | 新增 NOT NULL DEFAULT 列由默认值填充；不改权限/扣分行为 |

---

## 3. 已有数据库升级兼容性分析 `STATIC_INVENTORY_AUDIT`

> 本节为静态推演，**未在生产旧库实测**；不声称已验证生产旧库可升级。

### 3.1 可能冲突

1. **同表存在但列类型/长度/默认值不一致**：正式迁移普遍 `IF NOT EXISTS` / 判存跳过，不改写既有列定义；静态无法识别既有定义偏差，须生产只读比对 `information_schema.columns`。
2. **同名表重叠**：`hazards`、`sys_operation_log` 在历史基线与正式链重复出现，已有存在性守卫；结构差异仍需只读核对。
3. **008/009 状态语义**：前向方向为放宽 CHECK、加宽列宽，风险较低；回滚方向有约束/类型风险。需核对现有 `status` 值集合与最大长度。
4. **014 NOT NULL DEFAULT**：`integration_status NOT NULL DEFAULT 'manual'` 由默认值填充既有行；若既有列已存在但非 NOT NULL 语义，ADD COLUMN IF NOT EXISTS 不提升约束。
5. **012 NOT NULL DEFAULT**：hazards/grid `sync_revision` 由默认值填充；需确认既有列未携带冲突语义。

### 3.2 不可逆步骤

- **013**：对 `import_logs` 历史行 UPDATE 回填并 SET NOT NULL，回填后原始 NULL/空串不可逆向恢复。
- **011 / 012**：新建业务表与业务承载列，DROP 会销毁业务数据。
- **010**：来源账本登记对象在含业务数据时不可破坏性回滚。

### 3.3 前置条件

- 认证线 `users / token_blacklist / login_attempts` 等身份基础表就位（外部前置 `sql/auth_schema.sql`）。
- 53 个历史基线 SQL 已按固定顺序装配，员工主表/组织/基础数据/业务模块表存在。
- 001 外键目标 `employee(id)`、`users(id)` 存在且类型匹配。
- 生产 PG 支持 `gen_random_uuid()`（PG13+ 内置；本机 PG17 满足，生产版本需只读确认）。
- 迁移前完成全量备份并通过 `pg_restore --list`、SHA256、大小、PGDMP 魔数复验。
- 待审批 13 个候选脚本在明确授权前不并入正式链。

### 3.4 生产只读采集事实清单（仅 SELECT / 目录视图，禁止写操作）

- PG 版本与恢复态：`version()`、`server_version_num`、`pg_is_in_recovery()`、`pg_control_system()` 的 `system_identifier`。
- `public.schema_migrations` 现有 version/name/sha256 清单与条目数，与当前文件 SHA256 逐条比对。
- 关键表存在性：`users, employee, biz_attachments, hazards, grid_inspection_records, sys_operation_log, legacy_migration_batches, file_records, import_logs, hse_assessment_rule, risk_sources, training_records`。
- 上述正式迁移涉及列的存在性、类型/长度/可空性/默认值（`information_schema.columns`）。
- `import_logs` 行数及 `job_id/module_type/data_period/target_table/status/operator/error_details` 的 NULL/空串计数，评估 NOT NULL 提升是否阻断。
- `legacy_migration_batches.status` 现有值集合与最大字符长度。
- 既有索引/约束名称与定义，识别与正式迁移重名或冲突。
- `hse_assessment_rule` 行数与可观测列现状。
- DB TLS/加密方式与证书校验模式（只读，不采集凭据）。
- 业务低峰窗口、锁等待预算、现有长事务/锁阻塞。

### 3.5 待审批候选（不属正式链）

- 13 个待审批脚本：5 个历史后置补强（`sql/sprint10_*`、`hse_accidents_reporter_id`）+ 8 个 `server/sql/pending-approval/`；文件头标注 `EXTERNAL_APPROVAL_REQUIRED / PENDING APPROVAL`。
- 5 个配套回滚在 `server/sql/pending-approval/rollback/`，随候选一并待审批，不被生产包装器调度。
- 本轮**未在任何环境执行**这些候选（`NOT_RUN_THIS_ROUND`）。

---

## 4. 不可逆迁移恢复条件（011 / 012 / 013 / 014）`STATIC_INVENTORY_AUDIT`

原则：**不为“有 down 文件”写危险自动回滚；生产包装器不执行任何 down**。

| 版本 | 回滚性质 | 自动 down | 恢复条件 / 处置 |
| --- | --- | --- | --- |
| 011 | `data_bearing_structural` | 否 | 新建业务表并追加业务承载列；写入数据后 DROP 会销毁业务数据。生产只能备份恢复或前向修复；隔离库以整库重建为准。 |
| 012 | `data_bearing_structural` | 否 | 同上；新建表承载附件/版本/关联数据，追加列承载运行期字段。 |
| 013 | `data_migration_irreversible` | 否 | **不可逆**。历史行回填 + NOT NULL 提升，反向无法恢复原始 NULL/空串，DROP COLUMN 也丢失兼容语义。生产只能前向修复或备份恢复；恢复条件：变更前全量备份 + 恢复演练通过。 |
| 014 | `structure_additive_new_columns` | 否（不提供生产自动 down） | 新增可空/带默认值列，理论可 DROP 列+索引撤销，但丢失已写入接入状态与遥测；确需撤销须人工评审在前向版本处理或备份恢复；隔离库不写遥测时可视为结构可逆，本轮不落地 down。 |

既有 down 脚本（`001/005/007` DROP 技术/同步/账本表；`006` 非破坏性；`008/009` 带数据前置条件；`010` 数据防护型）**仅 test runner `--down` 使用**。

> **合成库局限**：本机合成库的空库/回滚演练**不能替代生产克隆库演练**；生产升级前必须在生产克隆/隔离副本上完成备份恢复演练与升级链路重放，本轮未执行。

---

## 5. 健康检查与迁移版本兼容性审计 `STATIC_INVENTORY_AUDIT`

### 5.1 相关文件

- 服务：`server/services/healthLedgerService.js`
- 端点：`server/app.js:332-397`（`/api/health/ready`）、`server/app.js:402-479`（`/api/health`）
- 版本：`server/utils/appVersion.js`
- 认证白名单：`server/middleware/auth.js:107-108`
- TLS：`server/config/dbTls.js`、`server/config/db.js`

### 5.2 观察结论

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 最低兼容版本 | `MIN_DB_MIGRATION_VERSION = '014'`；可被 `HSE_MIN_DB_MIGRATION_VERSION` 覆盖，注释要求生产不得调低 | `healthLedgerService.js:17, 20-23` |
| strict 生产 fail-closed | `NODE_ENV=production` 默认 strict，`HEALTH_STRICT_LEDGER` 可显式覆盖；strict 下 unknown/incompatible → unhealthy/503 | `healthLedgerService.js:123-128, 138-153`；`app.js:375-386` |
| 匿名信息最小化 | `/api/health` 匿名仅返回 status/timestamp/uptime/environment/app 版本；database/memory/ai 仅认证后返回；不含 DB 主机/库名/账号/原始错误 | `app.js:417-473` |
| 只读查询 | 账本仅 `SELECT version, name, applied_at FROM public.schema_migrations`；端点不对账本写库 | `healthLedgerService.js:55` |
| 真实可达性 | ready 端点真实 `SELECT 1`（2s 超时）；health 端点 `SELECT NOW()` | `app.js:340, 425` |
| 版本可追溯 | 优先 `server/package.json`，其次根 `package.json`，`APP_VERSION/BUILD_VERSION/GIT_COMMIT` 可覆盖并标注来源；缺失返回 unknown | `appVersion.js:41-74` |

### 5.3 健康检查缺口

1. **DB TLS 健康可见性不足**：`db.js` 已冻结 `dbTlsSummary`（`db.js:103`），但两个健康端点响应均未透出 TLS 模式、证书链/主机名校验结果或是否加密；运行态真实握手成功在健康响应中不可见。
2. **Linux 运行态未验证**：本轮在 Windows 本机静态完成；健康端点、探针超时、TLS、原生进程/systemd 下行为未在 Linux 目标运行态验证。
3. **dbTls 专项测试在当前树缺失**：`dbTls.js` 注释与治理测试均引用 `goLive03DbTls.*` 专门测试；`server/__tests__/fixtures/goLive03Tls/` 已存在 good/bad CA、wronghost 等夹具，但全 `__tests__` 仅治理测试引用 `dbTls`，未见引用这些夹具的 TLS 行为测试用例落盘；CA 缺失/非法、verify-full 主机名校验等单元覆盖仍缺。
4. **账本哈希与端点联动未在真实库复核**：健康判定依赖账本 latestVersion 与账本 SHA，本轮未连真实 PG 复核。

---

## 6. 生产数据库只读核查边界

- 本审计**未提供任何写操作**；既有脚本中的写路径（迁移 DDL/DML、账本写入、Outbox 等）仅在源码层描述，未在生产执行。
- 如后续核查发现脚本存在越界写，仅作记录、不修改（本轮静态未发现 runner/健康端点对生产库的非预期写）。
- 生产允许的只读动作：`SELECT`、`information_schema`、`pg_catalog`、目录视图；**禁止** DDL、DML、迁移写入、配置变更。
- 生产门禁由 `run-production-migrations.cjs` 承担：`ALLOW_PRODUCTION_MIGRATION=1`、期望库/主机、版本范围、备份校验文件、精确人工确认令牌；禁止 `--force/--skip-sha/--down` 等绕过参数；备份文件重算 SHA256/大小/PGDMP 魔数并 `pg_restore --list` 复验；连接身份核对（库/用户/主机/端口/恢复态）。该 fail-closed 负向门禁本轮未重跑（见 §7）。

---

## 7. 上一轮证据（PRIOR_ROUND_EVIDENCE，待第三轮重跑）

> 以下来自 `F:\HSE-GO-LIVE-ACCELERATION-02` 上一轮本机隔离 PG 17.10 @127.0.0.1:55437；本轮**未连接该实例、未连接生产库**，下列结果**不得计为第三轮通过**。

| 证据 | 上一轮结果 | 本轮状态 |
| --- | --- | --- |
| `evidence/migration-verification-final.json` | fresh 空库全链 11 版本入账、账本 SHA 11/11 匹配；idempotent 二次执行 0 入账；fail 单事务回滚不留脏表；rollback 006 down+重跑回到 11 条 | NOT_RUN_THIS_ROUND，待最终 HEAD 重跑 |
| 结构计数（fresh 口径：前置基线+正式链） | 204 表 / 12 视图 / 950 索引 / 57 外键 / 1390 CHECK / 21 触发器 / 187 序列 | 口径仅供参考，第三轮重跑后再核对 |
| `TEST-LOGS/goLive02Health.unit.test.js` | 上一轮健康/版本/账本兼容单测通过 | NOT_RUN_THIS_ROUND |
| `TEST-LOGS/wrapper-failclosed.log` | 上一轮包装器无参负向 exit 2、REJECTED、8 项 blockers | NOT_RUN_THIS_ROUND |

---

## 8. 建议在第三轮最终 HEAD 重跑的命令（NOT_RUN_THIS_ROUND，不得标为通过）

### 8.1 只读清单

```
node server/db/migrations/build-inventory.cjs --out <evidence-dir> --repo <worktree>
```

### 8.2 单元测试

```
cd server
npm run test:unit -- --runTestsByPath __tests__/goLive02Health.unit.test.js
npm run test:governance
# 补充并运行 goLive03DbTls 专项单测：dbTls 解析 / CA 缺失非法 / verify-full 主机名校验 / disable 仅本机
```

### 8.3 本机合成库重放（test_* 前缀、非默认端口）

1. 前置：`auth_schema.sql` + 53 历史基线按固定顺序装配。
2. `node server/db/migrations/run-migrations.cjs --up`（空库全链）。
3. 再次 `--up`（幂等二次执行，应 0 入账）。
4. `node server/db/migrations/run-migrations.cjs --status`（账本版本与 SHA 核对）。
5. 单事务失败回滚注入用例；可逆版本 down + 重跑用例。

### 8.4 生产包装器负向门禁（不得连生产执行）

- 不设置 `ALLOW_PRODUCTION_MIGRATION`、缺期望库/主机/版本范围/备份校验/人工确认时，`run-production-migrations.cjs` 应 exit 2 `REJECTED` 并列 blockers。

### 8.5 健康 / 探针

- `GET /api/health`（匿名最小化）、`GET /api/health/ready`（SELECT 1 + 账本 014 兼容 → 200 ready；账本缺失/过低 → 503）。
- `node server/scripts/api-readiness-probe.cjs --url <ready-url> --require-db`。

### 8.6 生产只读

- 仅执行 §3.4 所列 SELECT / 目录视图采集；禁止 DDL/DML/迁移写入。

---

## 9. 总体结论与剩余阻断

- **静态结论**：清单装配（190 分类、漏登/重复建表/磁盘一致性）、manifest 消费与校验、账本/事务/重复执行/失败处理的静态复核 **PASS_STATIC**；健康检查静态逻辑 **PASS_STATIC_WITH_GAPS**；升级兼容性 **ANALYZED_STATIC_ONLY**；不可逆恢复条件 **DOCUMENTED**。
- **总体状态**：`STATIC_AUDIT_PASS_WITH_GAPS`。
- **NOT_RUN / 阻断项**：
  1. 第三轮最终 HEAD 的空库初始化、幂等、失败回滚、可逆 down+重跑、健康联动真实重跑尚未执行。
  2. `dbTls` 专项测试在本树缺失，TLS 解析与证书校验未在本树落盘覆盖。
  3. 生产旧库只读结构比对与克隆库升级/恢复演练尚未执行。
- **生产就绪**：否（`productionReady = false`）。代码静态通过、上一轮合成库证据或单测通过，均不等于生产 READY；最终准入须在真实重跑、外部审批与生产发布授权后由独立验收判定。
