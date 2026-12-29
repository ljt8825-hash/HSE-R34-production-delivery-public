# Sprint-12 WP-B 正式迁移链与 Schema 漂移集中修复 — 收口报告

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-12 WP-B「正式迁移链与 Schema 漂移集中修复」（DDL/迁移唯一 owner） |
| 分支 / 基线 | `sprint12/wp-b-migration`，基线 `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（= Sprint-11 tip，tree `aff69807edd39e8b39105a4085055752ff08d93f`） |
| 隔离 PG | `127.0.0.1:55432`，user `postgres`，trust；未连接 5432 / 腾讯云 / 生产 |
| 隔离库 | `test_hse_sprint12_mig_v2`（基线 dump 恢复 + 01/02 候选链，当前有效快照）、`test_hse_sprint12_mig_empty`（空库账本验证）；`test_hse_sprint12_mig` 为首轮 v1 历史库 |
| 报告时间 | 2026-12-29（UTC+8） |
| **总状态** | **PASS_WITH_GAPS** |

## 0. 状态口径与边界

- 本线只在自己 worktree 改代码/迁移；未 push、未合并到 integration、未触碰 main / PR #7 / 其他 worktree / `sprint12-mainline`。
- 候选迁移落在 `server/sql/pending-approval/`，沿用 Sprint-11 目录规范；**尚未纳入 `schema_migrations` 正式账本**，生产执行须独立审批 + 留痕 + 验收。
- 隔离库不是权威基线；本报告不把隔离库 Schema 称为「权威 Schema」，也未自行定义 BASE 表（`public.users` / `public.employee`）的权威 DDL。
- 证据化口径：所有结论来自隔离库实测或仓库静态核对；未忽略 SQL 错误继续执行（fail-closed）；未删除历史业务数据凑测试；未运行生产库/写飞书/写 WPS。
- Jest：本轮未跑定向 Jest（本轮为 Schema/迁移修复，无 JS 逻辑改动；Sprint-11 全量 Jest 已通过，按共享约束不重复）。状态记 **NOT_RUN**。

## 1. 根因分类定义

| 分类 | 定义 | 本线处理方式 |
| --- | --- | --- |
| **A** 权威底座缺失 | 不能由本项目自行定义的 BASE 表/身份底座（如 `public.users`、`public.employee` 的权威 DDL 未交付） | 不自行补造；列入外部依赖清单，等权威 DDL 冻结指纹 |
| **B** 主体代码错误 | SQL 与仓库内既有表定义不一致、列数/约束漂移、代码引用了仓库 DDL 未定义的列 | 可修：在候选迁移中补列/放宽约束，或修正 SQL；不降低权限语义 |
| **C** 历史迁移顺序/缺迁移 | 仓库已有定义但未随正式账本应用、历史碎片顺序依赖历史执行路径、MySQL 残留脚本 | 可在候选迁移中补齐已在仓库定义的部分；纯历史碎片链不重写，列入外部依赖 |

## 2. 根因分类总表

| # | 问题（Sprint-11 证据） | 仓库定位 | 分类 | 处置 |
| --- | --- | --- | --- | --- |
| a | 正式账本空库 `node db\migrations\run-migrations.cjs --up` 失败于 001（`public.users` 不存在） | `server/db/migrations/001_r03_core_tables.sql` 头部明确声明：前置依赖 `public.users(id)`、`public.employee(id)` 为 BASE 既有表，本脚本不创建/修改 | **A** | 不可由本线修复；记录空库阻断点与所需权威 BASE DDL 清单 |
| b | `/api/core/menus` 500：menus 缺 `is_deleted` | `server/routes/menus.js` 多处 `WHERE is_deleted = false` / `UPDATE ... is_deleted`；仓库 DDL `sql/migrate_rbac.sql` 的 `menus` 建表语句无该列；基线库亦无 | **B** | 01 补 `menus.is_deleted BOOLEAN NOT NULL DEFAULT FALSE`（不删软删除过滤、不改权限语义） |
| c | `/api/site-mgmt/grid-records` 报 `column e.employment_relation does not exist` | `siteMgmtService.buildAttDeptMap` / filter-options、`employeeService` 读取 `employee.employment_relation`、`employee.leave_date`；仓库 SQL 与基线库均无这两列（仅历史碎片 `alter_employee_relation_status.sql` 有不同名的 `employment_relationship_status`） | **B** | 01 补 `employee.employment_relation VARCHAR(50)`、`employee.leave_date DATE` |
| d1 | `hse_assessment_category_limit.target_role` 缺失 | `ruleEngine/categoryCap.js` 按 `category=$1 AND target_role=$2` 查询；仓库 DDL `sprint_category_limit_engine.sql` 仅有 `category/max_deduct/remark` | **B** | 01 补 `target_role`，唯一约束升级为复合唯一索引 `(category, target_role)` |
| d2 | `hse_assessment_score.metric_id` NOT NULL 拒绝 AUTO_TOTAL_SNAPSHOT 快照行 | `assessmentScoringEngine.js` 对聚合快照行 intentionally 写 `metric_id = NULL`；DDL `sprint10d2_assessment_init.sql` 为 NOT NULL；score 与 metric 之间无外键（已核验） | **B** | 01 `ALTER COLUMN metric_id DROP NOT NULL`；deduction.metric_id 保留 NOT NULL（适配器始终提供合法 metricId，已核对） |
| d3 | `hse_assessment_event_log` 事件幂等登记表缺失 | 仓库定义存在于 `server/sql/sprint_assessment_auto_init.sql`，基线库缺表 | **C** | 01 按仓库定义补齐表、索引、禁删触发器/函数 |
| d4 | `hse_assessment_metric_rule` 规则层脚手架缺失 | DDL 来源 `server/sql/_132_hse_assessment_metric_rule.sql`；基线库缺表 | **C** | 02 按 _132 定义补表、4 索引、updated_at 触发器 |
| d5 | `hse_sanwei_score_monthly` 月度台账脚手架缺失 | DDL 来源 `server/migrate-sanwei-analysis.js`；基线库缺表，`getPerEmployeeScores` 先 `SELECT DISTINCT town` 取候选镇即抛 42P01 | **C** | 02 按 migrate-sanwei-analysis.js 定义补空表（扣分行仍以 deduction 为权威） |
| d6 | category_limit 运行期列 deduct_target / sort_order / rule_count / rule_names / rule_items 缺失 | 路由 `hse-assessment-category.js` ensureSchema 与既有 `migrate-category-*.js` 口径；`target_role` 已在 01 | **B** | 02 补齐其余 5 列，不重复补 target_role |
| e1 | `file_records` 被 ALTER/外键引用但空库链内未建表 | `sql/unified_schema.sql:675-686`、`tools/import_schema.sql:13-25` 假定前置表存在；基线库 `file_records` 由 `routes/file-records.js` 运行时 `ensureTables` 引导 | **C** | 本线不重写历史碎片；记录顺序依赖；基线库实测表已存在 |
| e2 | `violation_records` 被 ALTER 引用但空库链内无建表 SQL | `sql/sprint10_violation_records_source_type.sql` 假定前置表存在；基线库表由 `violationService.js` 运行时 `ensureTables` 引导 | **C** | 同上；基线库实测表与 `source_type` 列已存在 |
| e3 | `migrate_rbac.sql` 种子列数不匹配（Sprint-09 记录） | 历史碎片 `sql/migrate_rbac.sql`，未入正式账本 | **B/C** | 当前 tip 在基线派生隔离库 `ON_ERROR_STOP=1` 实测 `exit=0`，未复现；不重写；保留为历史碎片，待权威账本整合 |
| e4 | 历史迁移顺序问题、MySQL 残留脚本 | `server/sql/*.sql=132`、`sql/*.sql=15`、pending-approval 历史 2、`server/db/migrations/*.sql=7`、`tools/ningjin_hse_schema.sql`（MySQL 方言） | **C** | 不在本线重写；列入外部依赖 |

## 3. 覆盖清单逐项结论

### a. 正式账本空库阻断（分类 A）

**命令**（在 `server/` 下）：
```
node db\migrations\run-migrations.cjs --up
DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint12_mig_empty NODE_ENV=test
```

**实测结果**：`exit_code=1`；PG 报错 `relation "public.users" does not exist`；001 事务整体回滚。
- 回滚后空库状态：`tables=1`（仅 `public.schema_migrations` 账本表），`ledger=0`（无版本登记）。
- 阻断点确切：`001_r03_core_tables.sql`，外键目标 `public.users(id)`、`public.employee(id)` 在空库不存在。
- 仓库 lookup：`sql/`、`server/sql/`、`server/db/migrations/` 内**没有** `public.users` / `public.employee` 的权威 `CREATE TABLE`；`sql/auth_schema.sql` 为早期本地草案，类型/约束与 001 外键口径未冻结，不能当权威 DDL。
- 005/006/007/008/009/010 在 001 阻断后未执行；静态核对其余账本版本未再直接 `REFERENCES public.users/employee`。

**结论：不可修（A 外部阻断）**。需要权威 BASE DDL 清单见 §7。

### b. menus.is_deleted（分类 B，01 已修）

- 代码侧：`routes/menus.js` GET 列表 `WHERE m.is_deleted = false`，DELETE 走软删除 `UPDATE ... is_deleted = true`。
- 选择「补列」而非「删过滤」：删除软删除过滤会改变删除语义与权限边界，违反「不降低权限语义」。
- 首轮 v1 验证：`GET /api/core/menus` 隔离 Express（15821）admin 登录后 **200 / code=0，32 条菜单**；无 `is_deleted` 报错（证据见 §6.4 历史 v1）。

### c. employment_relation（分类 B，01 已修）

- 代码侧：`siteMgmtService.buildAttDeptMap()` 与 filter-options、`employeeService` 读写 `employment_relation` / `leave_date`；`ruleEngine/violationTargetResolver` 以 `employment_relation='正式员工'` 判定在岗。
- 修复：补 `employment_relation VARCHAR(50)`、`leave_date DATE`；不加 NOT NULL（历史/未登记员工允许空）。
- 首轮 v1 验证：`grid-records`、`filter-options` 均 200，日志无 `does not exist / employment_relation`。

### d. WP-C 三违自动考核支撑表（01/02）

- **d1 target_role（01）**：补列 + 复合唯一索引；`categoryCap` 可按 `category + target_role` 命中；缺省 `manager`，既有类别行回填 `manager`。
- **d2 score.metric_id 可空（01）**：放宽 NOT NULL，`AUTO_TOTAL_SNAPSHOT` 快照行可落库；score 无指向 metric 的外键。
- **d3 event_log（01）**：按 `sprint_assessment_auto_init.sql` 补表、`uq_assessment_event(event_type, event_key)` 幂等键、索引、禁删触发器。
- **d4 metric_rule（02）**：按 `_132_hse_assessment_metric_rule.sql` 补规则层脚手架。索引名 `idx_rule_valid_time` 与基线既有表 `hse_assessment_rule` 的同名索引冲突（PG 索引名 schema 内全局唯一），02 改用不冲突名 `idx_metric_rule_valid_time`，列与口径同 _132（偏离点已记录）。
- **d5 sanwei_monthly（02）**：按 `migrate-sanwei-analysis.js` 补空表；`UNIQUE(month, town)`；不回填业务分数，权威扣分明细仍为 `hse_assessment_deduction`。
- **d6 category_limit 运行期列（02）**：补 `deduct_target/sort_order/rule_count/rule_names/rule_items`；`target_role` 由 01 提供，02 不重复。

## 4. 迁移账本 Manifest

### 4.1 正式账本（`server/db/migrations/`，runner `run-migrations.cjs`）

| 版本 | 文件 | SHA256（前 16 位） | 基线库状态 | 前置依赖 |
| --- | --- | --- | --- | --- |
| 001 | `001_r03_core_tables.sql` | `f983bad5ba1cba2` | applied（基线库）/ 空库阻断 | **BASE `public.users(id)`、`public.employee(id)`**（A，外部 DDL） |
| 005 | `005_r04_t0b_pkg4_attachment_gc.sql` | `5d3812e5655c5fa4` | applied | 001 R03 表 |
| 006 | `006_r04_dual_deploy_audit_table.sql` | `8855c74be3bb716876` | applied | 001 |
| 007 | `007_r04_legacy_migration_ledger.sql` | `a81289efdfab25062f` | applied | 001 |
| 008 | `008_r04_legacy_batch_partial_status.sql` | `ba7da4ea825056e7d` | applied | 007 |
| 009 | `009_r04_legacy_batch_status_width.sql` | `f8031813aefa5e8a9` | applied | 008 |
| 010 | `010_r04_mobile_v1_operations.sql` | `e081c317b0e6dbec` | applied | 001 |

- 账本表：`public.schema_migrations`；runner 逐版本事务、记录版本 + 文件 SHA256；基线库 `ledgerCount=7`。
- 空库：001 即阻断，`ledgerCount=0`。

### 4.2 本线候选链（pending-approval，未入正式账本，需审批）

**Up 顺序（先 01 后 02，各自单事务）：**

| 顺序 | 文件（绝对路径） | SHA256 | 幂等 |
| --- | --- | --- | --- |
| 01 up | `F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift.sql` | `ab848ca6beee454197fd2412ccdae790b59db8603bb7c0479f789251aa9aeb90` | 是（`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / DO 块存在性判断） |
| 02 up | `F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift_02_assessment_tables.sql` | `d929e7c5c9da051a262de6c9ad5ebf6045430ccd12171ee6beba3439ddffc05f` | 是 |

**Down 顺序（逆序：先 02 后 01）：**

| 顺序 | 文件（绝对路径） | SHA256 |
| --- | --- | --- |
| down 02 | `F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\rollback\20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql` | `14fbe108c3270a9d5dfee555e99bf174a1a824e873f85bae7c58843954847713` |
| down 01 | `F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\rollback\20261229_sprint12_schema_drift_rollback.sql` | `c661c87f99be7b49eb9707e453902763161e6562681648aa4fc395e534507bed` |

**核验脚本**：`F:\hse-sprint12\worktrees\wp-b-migration\deploy\tests\sprint12\wp-b-migration-roundtrip.cjs`，SHA256 `56cd6c22b786ea567e8d4ace1651f7b34f12a01b6319ca725511d3269fab153f`。

**前置条件**：基线库已由 `test_hse_sprint10_e2e.dump` 恢复；02 依赖 01 已应用；不触碰 BASE 身份表主键/唯一约束/权限/RLS；不回填业务评分/扣分数据。

**唯一约束一致性**：`hse_assessment_category_limit` 上 `(category, target_role)` 复合唯一索引仅 1 个（`hse_assessment_category_limit_cat_role_key`）；早期单列 `uq_category_limit` 在 01 中删除；不产生双唯一约束/重复 DDL。

### 4.3 与 WP-C 候选的合并说明（退役记录）

- WP-C 提交 `b2da76c521dc37c585e82b81eb4a582310004643` 两个候选：
  - `20261229_wpc_assessment_chain_candidate.sql`（event_log / target_role / score.metric_id / metric_rule / category_limit 运行期列）
  - `20261229_wpc_sanwei_ledger_candidate.sql`（sanwei_score_monthly）
- 合并收口：其结构已全部并入本链 01/02；其中 event_log、target_role、score.metric_id 与 01 重复段已去重，category_limit 唯一对象统一为 01 的复合索引。
- 退役处理：在本分支 `sprint12/wp-b-migration` 上上述两个 WP-C 候选文件不再保留（合并自 b2da76c，已并入 01/02，原文件退役）；它们不得再被独立应用，以免重复建表/重复加列/产生第二个唯一索引。WP-C 后续以本链 01/02 为准。
- DDL 来源核对：metric_rule ← `server/sql/_132_hse_assessment_metric_rule.sql`；sanwei_monthly ← `server/migrate-sanwei-analysis.js`；event_log ← `server/sql/sprint_assessment_auto_init.sql`；均为仓库既有定义，未自创结构。

### 4.4 历史碎片链（未入账本，本线不重写）

- `sql/*.sql`（15）、`server/sql/*.sql`（132）、`tools/import_schema.sql`、`tools/ningjin_hse_schema.sql`：彼此前后向引用，空库不可复现；待权威基线 DDL + 确定顺序纳入账本后整合。

## 5. up / down 数据影响与不可逆部分

**Up（01 → 02）**：
- 新增列均带默认值或允许空，不覆盖存量数据；`target_role` 既有行回填 `manager`。
- 新建 `hse_assessment_event_log`、`hse_assessment_metric_rule`、`hse_sanwei_score_monthly` 三张脚手架表（空表起步）；不写业务数据。
- `score.metric_id` 由 NOT NULL 放宽为可空：不修改存量行。

**Down（02 → 01）**：
- down 02：删除 category_limit 运行期缓存列（deduct_target/sort_order/rule_count/rule_names/rule_items）；删 `hse_sanwei_score_monthly`、`hse_assessment_metric_rule` 两张脚手架表（触发器/索引随表删除）。
- down 01：删 `event_log` 表/触发器/函数；恢复 `score.metric_id NOT NULL`；删复合唯一索引并恢复单列 `uq_category_limit`，删 `target_role`；删 `employment_relation`/`leave_date`/`is_deleted`。

**不可逆 / 失败条件**：
- 恢复 `score.metric_id NOT NULL`：**现存行若有 `metric_id IS NULL`（聚合快照行），该 ALTER 失败整体回滚**；须先人工归档/清除 NULL 行。
- 删列/删表为不可逆结构回退；脚手架表若在生产已写入规则/月度台账记录，删表前必须备份。
- `set_updated_at()` 为共享触发器函数，down 02 不删除。
- 隔离验证无业务数据；**生产环境回滚禁止在未备份前执行**。

## 6. 隔离验证结果

### 6.1 当前有效链：`test_hse_sprint12_mig_v2`（01/02 全链往返）

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| dump 恢复（`test_hse_sprint10_e2e.dump`，`--no-owner --no-privileges`） | `exit=0`，基线 173 表 | `mig_v2-post-fingerprint.txt`（恢复前） |
| 往返脚本 `roundtrip`：up01→up02→up01/02 幂等→down02→down01→up01→up02 | `ok=true`，8 步全部 applied，exit=0 | `roundtrip-v2-evidence.json`、`roundtrip-v2-run.log` |
| 结构核验（afterUp / 幂等 / 恢复一致） | menus.is_deleted、employee 两列、target_role、score 可空、event_log 表+触发器、metric_rule、sanwei_monthly、deduct_target/rule_items 全部就位；category_limit 复合唯一索引=1 | `roundtrip-v2-evidence.json` |
| 结构核验（afterDown） | 上述对象全部撤回；复合唯一索引=0 | 同上 |
| category_limit 唯一对象审计 | 仅 pkey(1 列) + `hse_assessment_category_limit_cat_role_key`(2 列)；无遗留 `uq_category_limit`、无第二个复合唯一 | 现场 SQL（见证据目录审计记录） |
| WP-C 就绪性探测（事务回滚） | category_limit 按 target_role 查询；score NULL metric_id 插入；event_log 插入；metric_rule 临时规则插入；sanwei 临时记录插入，均成功；回滚后探测行全 0 | `verify-assessment-readiness-v2.sql`、`verify-assessment-readiness-v2.log` |
| 修复后快照 | `pg_dump -Fc` 1,070,056 字节，176 表，三张脚手架表 0 行 | `test_hse_sprint12_mig_v2_after.dump`、`pgdump-v2-after.log`、`mig_v2-post-fingerprint.txt` |

### 6.2 空库 `test_hse_sprint12_mig_empty`

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| `run-migrations.cjs --up` | `exit=1`，`relation "public.users" does not exist`，001 回滚 | `empty-ledger-up.log` |
| 回滚后状态 | tables=1（账本表），ledger=0 | `empty-ledger-status.txt` |

### 6.3 历史 v1 库 `test_hse_sprint12_mig`（首轮证据，保留备查）

- 首轮单文件候选 `c4e222d` 已在该库验证 menus/grid API 200 与 01 段结构；v2 链 01 段语义未变，02 段为新增脚手架。
- v1 快照 `test_hse_sprint12_mig_after.dump`（1,060,378 字节）为历史产物；**C/D/E 复核以 v2 快照与 01/02 链为准**。

### 6.4 未执行 / 负向项

- 定向 Jest：NOT_RUN（无 JS 逻辑改动；Sprint-11 全量 Jest 已通过）。
- 空库由权威基线完整重建：NOT_RUN（A 阻断，无 BASE DDL）。
- 生产写入 / 飞书 / WPS / 5432：未触碰。

## 7. 剩余外部依赖（未闭环）

1. **BASE 身份表权威 DDL（A）**：需要交付冻结指纹的 `public.users`、`public.employee` 建表 DDL（id 类型、主键/唯一约束、非空/生成策略、权限、RLS），否则正式账本空库无法起链。
2. **权威完整 PG DDL 与确定顺序（C）**：覆盖全部业务表的权威 PG DDL、版本号 + 文件 SHA256 + 回滚，纳入 `schema_migrations` 账本；历史 132+15 碎片链在此之前不得作为重建基线。
3. **MySQL 脚本转换（C）**：`tools/ningjin_hse_schema.sql` 需转 PG17 方言或归档。
4. **历史碎片顺序修复（C）**：`file_records`、`violation_records` 的建表定义需纳入正式迁移顺序，或明确由运行时 `ensureTables` 引导并写进契约。
5. **候选链审批**：本链 01/02 通过独立审批后，再登记账本版本号、SHA256 并在生产/准生产复跑。

## 8. 证据索引

目录：`F:\hse-sprint12\evidence\wp-b-migration\`

| 文件 | 说明 |
| --- | --- |
| `HANDOFF.txt` | 交接给 WP-C/D/E：链顺序、文件路径、应用命令、验收要点、v2 dump 恢复方式 |
| `roundtrip-v2-evidence.json` / `roundtrip-v2-run.log` | v2 全链往返结构化证据（当前有效） |
| `verify-assessment-readiness-v2.sql` / `verify-assessment-readiness-v2.log` | v2 就绪性探测（事务回滚，5 项） |
| `mig_v2-post-fingerprint.txt` / `pgdump-v2-after.log` | v2 修复后指纹与 dump 日志 |
| `test_hse_sprint12_mig_v2_after.dump` | v2 修复后基线库 -Fc 快照（1,070,056 字节，当前有效） |
| `empty-ledger-up.log` / `empty-ledger-status.txt` / `baseline-ledger-status.txt` | 空库与基线账本状态 |
| `roundtrip-evidence.json` / `roundtrip-run.log` / `verify-after-apply.txt` / `verify-after-rollback.txt` | 首轮 v1 往返证据（历史） |
| `login-sprint12-admin.json` / `api-core-menus-final.json` / `api-grid-records-final.json` / `api-grid-filter-options-final.json` / `express-out-final.log` | v1 隔离 API 探测响应与日志（历史） |
| `test-fixture-seed-sprint12-admin.sql` / `seed-admin.log` | v1 隔离合成账号种子（非生产） |
| `rbac-probe-run.log` | migrate_rbac 基线派生库实测 exit=0 |
| `test_hse_sprint12_mig_after.dump` | v1 历史快照（备查，非当前有效） |

## 9. 改动清单与 Commit

- 01 up：`server/sql/pending-approval/20261229_sprint12_schema_drift.sql`（在 v1 基础上统一唯一索引命名、去重）
- 02 up：`server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql`
- down 02：`server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql`
- down 01：`server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_rollback.sql`（更新索引名与回滚语义）
- 核验脚本：`deploy/tests/sprint12/wp-b-migration-roundtrip.cjs`（扩展为 01/02 链 + 11 项结构核验）
- 退役：WP-C `b2da76c` 两个候选文件在本分支不再保留（见 §4.3）。
- 未修改：任何 JS 服务/路由、历史 SQL、BASE 表、main / PR #7 / integration / `sprint12-mainline`。
- Commit SHA：`ccc7659e9189471534a99886d7fa9ea1bcde7743`（分支 `sprint12/wp-b-migration`，未 push、未合并）；上一版 v1 commit `c4e222de3e3e52701d524f8cd7c5a726f3de96e3`。
