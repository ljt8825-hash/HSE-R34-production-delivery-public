# DATABASE-MIGRATION-ASSEMBLY（HSE-GO-LIVE-ACCELERATION-02 · D 线）

- 工作线：D 线 数据库迁移装配与回滚加固
- 候选仓库：`F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02`
- 分支：`integration/hse-go-live-acceleration-02`
- 基线 HEAD（任务书给定）：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`
- 实测环境：Windows 11，本机隔离 PostgreSQL 17.10 @ `127.0.0.1:55437`（trust，postgres）；Node 24.18.0；未安装新依赖；未连接/写入/迁移生产库。
- 测试库（唯一前缀 `test_gl_accel02_d*`，保留在本机隔离实例，未清理其他库/共享库）：
  - `test_gl_accel02_d4`：空库全链首次应用（fresh）
  - `test_gl_accel02_d1`：已应用库二次执行（幂等）
  - `test_gl_accel02_d2`：失败中断单事务回滚（fail）
  - `test_gl_accel02_d3`：可逆迁移回滚 + 重跑（rollback）

> 状态口径：本报告结论均为本机合成库实测；代码修复完成、本机测试完成、独立验收、外部真实环境验证、生产准入、授权发布为相互独立阶段，本线不宣布生产 READY。

---

## 1. 范围与边界

本线允许改动：`server/db/migrations/`、`server/sql/`、迁移/DB 初始化相关脚本与清单/测试文件。
本线未修改（归其他线或受保护）：`server/services/mobileV1OpsService.js`、`hazardService.js`、`hazardScope.js`、`statisticsTrustService.js`、`deploy/`、健康检查、`sql/auth_schema.sql`。
未执行 `git add / commit / push / checkout / reset / restore`；未删除或覆盖历史迁移文件。

本轮新增/保留在工作树的文件（均位于 `server/db/migrations/`）：

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `server/db/migrations/bootstrap-manifest.json` | 受版本控制的权威装配定义 | 正式迁移清单、分类、阶段顺序、外部前置、011~014 回滚性质与处置策略 |
| `server/db/migrations/build-inventory.cjs` | 只读清单装配器 | 扫描作用域 SQL、计算 SHA256/字节、分类、核对清单一致性、输出 JSON/CSV；不连库、不执行 SQL |
| `server/db/migrations/run-migrations.cjs` | **主执行线终审加固（修改）** | `listMigrationFiles()` 改为只认 `bootstrap-manifest.json` 的 `formalMigrations` 正式清单并核对磁盘编号迁移集合；清单缺失/非法/与磁盘不一致（出现未登记或缺失编号迁移）一律 fail-closed 拒绝执行，防止未审批 SQL 静默进入正式装配链 |

证据与日志（在交付目录，不在工作树代码内）：

| 路径 | 内容 |
| --- | --- |
| `evidence/migration-inventory.json` | 全量 SQL 清单（相对路径、SHA256、分类、阶段、顺序、字节、是否入清单） |
| `evidence/migration-inventory.csv` | 同上 CSV 版 |
| `evidence/migration-verification.json` | 四场景实测回执 + 包装器 fail-closed 结果 + 库存计数 |
| `TEST-LOGS/d-verify.log` | 四场景 harness 原始输出 |
| `TEST-LOGS/wrapper-failclosed.log` | 生产包装器无参负向实测原始输出 |
| `TEST-LOGS/bootstrap-stage1-test_gl_accel02_d*.log/.json` | 历史基线装配逐步日志与退出码 |
| `working/` | harness/装配辅助脚本（`d-verify.cjs`、`bootstrap-stage.ps1`、`finalize-evidence.cjs`、`d-stepwise.cjs`） |

---

## 2. SQL 清单摘要（分类依据）

完整逐条清单（含 SHA256、字节、阶段、顺序）见 `evidence/migration-inventory.json` / `.csv`。
本轮作用域共扫描 **190** 个 SQL 文件，分类计数（`problems: []`，无清单漏登/磁盘缺失）：

| 分类 | 数量 | 定义与处置 |
| --- | --- | --- |
| `formal_migration` 正式迁移 | 11 | 纳入 `public.schema_migrations` 账本，由 runner 单事务执行并记录文件 SHA256；是唯一可被生产包装器 `applyUpCore` 调度的链。 |
| `rollback_down` 正式回滚脚本 | 7 | 位于 `rollback/`，仅 test runner `--down` 使用；生产包装器不执行任何 down。 |
| `historical_init` 历史初始化基线 | 53 | 历史环境既有结构/业务基线，未进正式账本；仅在本机空库 bootstrap 按固定顺序装配，不代表生产正式迁移链。 |
| `pending_approval` 待审批候选 | 13 | 5 个历史后置结构补强 + 8 个 `pending-approval/` 脚本；文件头标注 `EXTERNAL_APPROVAL_REQUIRED`，授权前不得进生产正式链。 |
| `pending_approval_rollback` 候选配套回滚 | 5 | `pending-approval/rollback/` 下候选脚本的配套补偿 SQL，随候选一并待审批，不属正式链。 |
| `precondition_external` 外部前置 | 1 | `sql/auth_schema.sql`（认证线拥有）：创建 `users` 等身份基础表；本线只读引用为装配前提，不修改。 |
| `test_seed` 测试种子 | 1 | `server/scripts/local-test-seed.sql`，仅隔离库，禁用于生产。 |
| `test_fixture` 测试夹具 | 1 | `server/scripts/legacy-schema-upgrade-fixture.sql`，供兼容测试使用。 |
| `candidate_other` 其余候选/探针 | 97 | 探针、一次性修复/清理、审计只读检查、字典/规则引擎脚本等；未纳入空库权威装配链，不得静默并入正式链。 |
| `excluded_out_of_scope` 排除备份 | 1 | `server/sql/_migration_backups/` 迁移前历史快照，非可执行装配项。 |

### 2.1 正式账本范围（formal ledger）

正式迁移版本：`001, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014`（共 11）。
- 缺号 `002, 003, 004`：目录历史空号，**不是缺失迁移**；清单已显式记录，不静默跳过。
- 账本表：`public.schema_migrations(version, name, sha256, execution_ms, applied_at)`。
- 账本只登记 `formal_migration`；历史初始化、待审批候选、种子、夹具均不入账本，与既有生产口径一致。
- 历史背景（上轮基线）：正式账本曾只看到 11 条；本轮核对确认这 11 条即实际正式链全集，53 个前置与 13 个后置 SQL 属历史初始化/候选，不应塞入正式链。

### 2.2 分类依据（判定规则）

1. 路径在 `server/db/migrations/` 且匹配 `NNN_*.sql` → `formal_migration`；`rollback/` 子目录 → `rollback_down`。
2. 路径在 `server/sql/pending-approval/`（不含 `rollback/`）→ `pending_approval`；其 `rollback/` 子目录 → `pending_approval_rollback`。
3. 出现在 `bootstrap-manifest.json` 各阶段清单的文件，按清单阶段赋分类与顺序；清单未登记但属正式/待审批/种子类的 SQL 会被 `build-inventory.cjs` 标为 `UNLISTED_SQL`（本轮 0 条）。
4. `server/scripts/local-test-seed.sql` → `test_seed`；`server/scripts/legacy-schema-upgrade-fixture.sql` 及 `local-test/` 夹具 → `test_fixture`。
5. `sql/auth_schema.sql` → `precondition_external`；`_migration_backups/` → `excluded_out_of_scope`。
6. 其余 SQL → `candidate_other`（人工复核后才可晋升为正式迁移或候选）。

---

## 3. 依赖、执行顺序与风险分析

### 3.1 权威装配顺序（空库 bootstrap，本机合成库口径）

定义见 `bootstrap-manifest.json` 的 `stages`，唯一可复现顺序：

1. `precondition_external`：`sql/auth_schema.sql`（认证线前置，建 `users`/`token_blacklist`/`login_attempts` 等）。
2. `legacy_base_init`（53 个历史基线 SQL，按清单固定顺序；`unified_schema.sql` 历史视图遗留错误按上轮口径容忍）。
3. `formal_chain`（11 个正式迁移，runner 按版本号顺序入账）。
4. `training_schema_cli`：`server/migrate-training-schema.js --confirm-schema-ddl`（人工授权 CLI，本轮 NOT_RUN）。
5. `post_init_candidate`（13 个后置候选/待审批脚本，本机隔离库；授权前不进生产）。
6. `test_seed`（仅隔离库）。

依赖要点：
- 正式迁移 `001` 依赖认证线 `users` 表；`005` 的外键引用 `001` 创建的 `biz_attachments(id)`；`010/011/012/013` 对既有业务表做列/索引补齐，依赖历史基线先就位。
- 历史基线内部存在先后依赖（员工主表 → 组织/基础数据 → 各业务模块），顺序不可打乱。

### 3.2 重复建表/加列/对象依赖/兼容风险

- **重复建表**：扫描 `server/sql`、`sql/` 下 `CREATE TABLE IF NOT EXISTS public.<table>`，重复定义候选 **0** 个；正式迁移与历史基线之间未发现同名重复建表。
- **重复加列**：`011/012/013/014` 均对既有表（`training_records`、`hazards`、`risk_sources`、`grid_inspection_records`、`users`、`hse_assessment_rule`、`import_logs` 等）使用 `ADD COLUMN IF NOT EXISTS`，重复执行不会因列已存在而报错；列级重复定义在清单阶段标注为依赖项，未发现相互冲突的类型/约束定义。
- **对象依赖（FK/索引/触发器）**：正式迁移普遍使用 `CREATE [UNIQUE] INDEX IF NOT EXISTS`；`005` 外键 `attachment_id → biz_attachments(id)`、`010` 来源账本对象登记等存在跨迁移依赖，顺序错误会导致引用对象缺失。
- **历史兼容风险**：
  - `013` 对 `import_logs` 历史行回填默认值并提升 `NOT NULL`，属数据迁移；反向无法恢复原始 NULL/空串。
  - `008` 放宽批次状态 CHECK、`009` 缩窄状态列宽度：回滚约束/类型前需先处理数据，否则约束/类型转换会失败（现有 down 已带数据前置条件）。
  - `010` down 为数据防护型：按 `migration_010_created_objects` 来源账本核验对象来源与指纹，仅撤销空数据/默认值对象，含业务数据时进入保表保列补偿模式，零 DDL。
  - `pending_approval/rollback/` 下 5 个配套回滚 SQL 自带 `BEGIN/COMMIT` 与 DDL，须随候选脚本一并审批，不可由生产包装器自动执行。
- **顺序/幂等**：所有正式迁移可重复执行（IF NOT EXISTS 守卫）；本轮二次执行实测 0 条入账（见 §5）。

---

## 4. 011~014 回滚性质分析与处置策略

> 原则：不为“有 down 文件”写危险回滚脚本；纯结构可逆项可提供 down 并验证；不可逆/数据迁移项明确前向修复或备份恢复策略，不写会误删业务数据的 down。

| 版本 | 文件 | 回滚性质 | 是否提供 down | 处置/恢复条件 |
| --- | --- | --- | --- | --- |
| `011` | `011_legacy_core_schema.sql` | **data_bearing_structural**（承载业务数据的结构基线）：新建多张业务表，并向 `training_records` 追加历史兼容列。 | 否（不落地 down） | 一旦写入业务数据，`DROP TABLE / DROP COLUMN` 会销毁业务数据。生产回滚走备份恢复或前向修复；隔离库如需撤销以整库重建为准。 |
| `012` | `012_runtime_module_tables.sql` | **data_bearing_structural**：新建运行期附件/版本/关联表，并向 `hazards/risk_sources/grid_inspection_records/users/training_records` 补齐列与索引。 | 否（不落地 down） | 新建表承载业务附件/版本/关联数据，追加列承载运行期字段；DROP 销毁业务数据。生产回滚走备份恢复/前向修复；隔离库整库重建。 |
| `013` | `013_legacy_schema_upgrade_compat.sql` | **data_migration_irreversible**（不可逆数据迁移）：补齐 `file_records/import_logs` 兼容列，并对 `import_logs` 历史行 `UPDATE` 回填默认值、提升 `NOT NULL` 语义。 | 否（不落地 down） | 含历史行回填与 NOT NULL 提升，反向无法把回填值恢复为原始 NULL/空串。生产只能前向修复或备份恢复；恢复条件：变更前全量备份 + 恢复演练通过。 |
| `014` | `014_rule_engine_observability_columns.sql` | **structure_additive_new_columns**（新增可观测列，结构可理论逆转）：向 `hse_assessment_rule` 追加 `adapter_key/integration_status/last_run_*` 等新列、注释与部分索引。 | 否（不提供生产自动 down） | 新增列均为本迁移引入、可空/带默认值；理论可 DROP 列+索引撤销，但会丢失已写入的接入状态与最近运行遥测。生产包装器不执行 down；确需撤销须人工评审后在前向版本处理，或备份恢复。隔离库未写遥测时视为结构可逆，本轮不落地 down 文件。 |

对照既有正式 down：`001/005/007` down 为 DROP 技术/同步/账本表（仅 test 库空表或确认无业务数据时可用）；`006` down 为非破坏性（`SELECT 1`，审计表与历史数据保留）；`008/009/010` down 带数据前置条件/来源账本防护。本轮未改动这些既有 down。

---

## 5. 本机隔离合成库实测

### 5.1 命令与环境

- PG：`127.0.0.1:55437`，`psql = D:\PostgreSQL\17\bin\psql.exe`，用户 `postgres`，trust。
- Node：`C:\Program Files\nodejs\node.exe`（v24.18.0）；复用仓库 `server/node_modules/pg`，未安装新依赖。
- 历史基线装配：`working/bootstrap-stage.ps1 -Database <test_gl_accel02_d*>`（前置 `auth_schema.sql` + 53 个历史基线 SQL）。
- 正式链/回滚 harness：`working/d-verify.cjs`（复用 `run-migrations.cjs` 的 `applyUpCore/applyDown/listMigrationFiles`）。
- 清单装配：`node server/db/migrations/build-inventory.cjs --out <evidence>`。

### 5.2 实测结果（回执见 `evidence/migration-verification.json`）

| 场景 | 库 | 结果 | 关键数字 |
| --- | --- | --- | --- |
| 空库全链首次应用 `fresh` | `test_gl_accel02_d4` | exit 0 | 应用 11 个版本；账本 11 条；账本 SHA256 与文件 SHA256 **11/11 全部匹配**；结构计数：204 表 / 12 视图 / 950 索引 / 57 外键 / 1390 CHECK / 21 触发器 / 187 序列。 |
| 重复执行幂等 `idempotent` | `test_gl_accel02_d1` | exit 0 | 二次全链应用 **0** 条入账；账本仍 11 条。 |
| 失败中断回滚 `fail` | `test_gl_accel02_d2` | exit 0 | 单事务内注入非法 DDL（`SELECT * FROM public.__no_such_table_xyz`）→ 捕获后 `ROLLBACK`；脏表 `__should_not_persist` **未持久化**；账本 0 条。 |
| 可逆迁移回滚 `rollback` | `test_gl_accel02_d3` | exit 0 | 全链 11 → `down 006`（非破坏性）→ 账本 10 条，`sys_operation_log` 审计表保留 → 重跑 `006` → 账本回到 11 条。down 结果：`{version:006, status:rolled_back}`。 |

### 5.3 生产包装器 fail-closed 负向实测

- 命令：`node server/db/migrations/run-production-migrations.cjs`（无参）
- 退出码：**2**；状态 `REJECTED`；`productionExecution: true`
- blockers（8）：`ALLOW_PRODUCTION_MIGRATION_NOT_ENABLED`、`EXPECTED_DB_MISSING`、`EXPECTED_HOST_MISSING`、`VERSION_RANGE_MISSING`、`BACKUP_VERIFICATION_FILE_MISSING`、`MANUAL_CONFIRM_MISSING`、`DB_CONNECTION_ENV_MISSING(DB_HOST/DB_NAME/DB_USER)`、`DB_TLS_MODE_REQUIRED`。
- 结论：包装器无参/缺条件退出非 0 并列出全部 blockers，fail-closed 行为保持；本线未改动包装器与 runner 的防护逻辑。

### 5.4 与上轮基线计数差异说明

上轮 70 步全量 bootstrap 计数为 199 表 / 13 视图 / 979 索引 / 58 外键 / 1442 CHECK / 22 触发器 / 194 序列，其口径包含 stage4 后置候选/待审批脚本与培训 CLI。本轮 `fresh` 计数（204/12/950/57/1390/21/187）仅覆盖前置基线 + 正式链；stage4 候选脚本与培训 CLI 本轮 NOT_RUN，故计数不直接等同，属口径差异而非回归。

---

## 6. 局限 / NOT_RUN

- `stage4` 后置候选/待审批 13 个脚本、培训表结构 CLI：本轮未在合成库全量执行（NOT_RUN）；待审批与独立发布阶段处理。
- `dryRun` 全链对空库不可行：后序迁移外键引用前序被回滚事务创建的表，空库下引用对象不存在；失败中断语义以单事务注入非法 DDL 验证回滚，未对全链 dryRun 做空库预演。
- 未连接生产库、未做外部真实环境验证；备份恢复/回滚演练未在生产副本执行；生产准入与授权发布为后续独立阶段。
- 未安装 Docker/WSL/新依赖；未触碰其他数据库与共享库。

## 7. 交付与变更清单

### 7.1 工作树新增（保留在候选工作树，未 git add/commit）

- `server/db/migrations/bootstrap-manifest.json`
- `server/db/migrations/build-inventory.cjs`

### 7.2 交付目录产物

- `DATABASE-MIGRATION-ASSEMBLY.md`（本报告）
- `evidence/migration-inventory.json`、`evidence/migration-inventory.csv`
- `evidence/migration-verification.json`
- `TEST-LOGS/d-verify.log`、`TEST-LOGS/wrapper-failclosed.log`、`TEST-LOGS/bootstrap-stage1-test_gl_accel02_d*.log/.json`
- `working/`：`d-verify.cjs`、`bootstrap-stage.ps1`、`finalize-evidence.cjs`、`d-stepwise.cjs`

### 7.3 未修改

- 未修改 `run-production-migrations.cjs` 的防护/账本/事务逻辑；未改受保护服务、`deploy/`、健康检查、`auth_schema.sql`；未删除历史迁移文件；未执行任何 git 写操作。
- **主执行线终审补充**：D 线原未修改的 `run-migrations.cjs` 已由主执行线追加“权威清单强制消费”加固（见上表）；该修改仅改变正式迁移集合来源，不改变账本表结构、SHA256 校验、`applyUpCore` 事务/advisory lock 或生产包装器防护逻辑。终审后需以最终 HEAD 重新执行空库全链/幂等/回滚验证（最终统一回归执行）。
