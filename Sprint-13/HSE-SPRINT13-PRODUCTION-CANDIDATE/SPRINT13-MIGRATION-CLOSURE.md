# Sprint-13 WP-B 迁移链与回滚缺陷集中修复 — 收口报告

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13 WP-B「迁移链与回滚缺陷集中修复」（DDL/迁移唯一 owner） |
| 分支 / 基线 | `sprint13/wp-b-migration`，基线 `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d8…`） |
| 隔离 PG | `127.0.0.1:55432`（PG17），user `postgres`，trust；未连接 5432 / 腾讯云 / 生产 |
| 实测库 | `test_hse_sprint13_mig`（主往返）、`test_hse_sprint13_base`（基线参照）、`test_hse_sprint13_inject_null`、`test_hse_sprint13_inject_txn`、`test_hse_sprint13_empty` |
| 报告时间 | 2026-12-29（UTC+8） |
| **总状态** | **PASS_WITH_GAPS**（迁移链在隔离库结构断言 + 往返 + 失败注入通过；空库正式 bootstrap 记 **EXTERNAL_BLOCKED**；commit 与文件指纹已补录，见 §4 / §8） |

## 0. 状态口径与边界

- 本线只在自己 worktree 改代码/迁移；未 push、未合并到 integration、未触碰 main / PR #7 / 其他 worktree / Sprint-08..12 证据。
- 候选迁移仍落在 `server/sql/pending-approval/`，**尚未纳入 `schema_migrations` 正式账本**；状态为 PENDING APPROVAL，未擅自标注为正式审批通过。
- 隔离库不是权威基线；本报告不把隔离库 Schema 称为权威 Schema，也未自行定义 BASE 表（`public.users` / `public.employee`）权威 DDL。
- 证据口径：所有结论来自隔离库实测或仓库静态核对；未忽略 SQL 错误（一律 `ON_ERROR_STOP=1` / `-v ON_ERROR_STOP=1`）；未删除历史业务数据凑测试；未运行生产库/写飞书/写 WPS。
- Jest：本轮为 Schema/迁移与断言脚本，无 JS 业务逻辑改动；定向 Jest 状态 **NOT_RUN**。

## 1. 本轮任务与处置总览

| # | 任务项 | 处置 | 结果 |
| --- | --- | --- | --- |
| 1 | 逐项审计 01/02 与 rollback 一致性（列/类型/default/非空/主键/唯一/外键/索引/触发器/函数；唯一索引核验列名、列顺序、谓词、约束类型，不靠计数） | 在基线参照库与主往返库逐对象比对 up/down 与基线、与仓库源 DDL | 见 §2、§3 |
| 2 | 编写结构断言脚本 `deploy/tests/sprint13/wp-b-structure-assert.cjs` | 已交付：up 后逐对象断言；down 后全 schema 与基线比对；幂等重跑比对；重连复查 | PASS |
| 3 | 隔离 PG 55432 新库实测往返（up01→up02→幂等→down02→down01→结构对比→up01→up02→重连复查）；失败注入回滚；导出 after dump 与证据 JSON/日志 | 已在 `test_hse_sprint13_mig` 完成；两类失败注入完成；after dump 已导出 | PASS（隔离库） |
| 4 | 不可逆删列/删表的数据保护与回滚说明 | 写入 rollback audit 报告（见第三份交付物）与 HANDOFF | 完成 |
| 5 | 提交到 `sprint13/wp-b-migration`（不 push）；落盘 HANDOFF-S13.txt | HANDOFF 已落盘；commit `9bef145`（不 push），文件指纹已回填 | 完成 |

## 2. 审计结论：是否存在需要修复的基线不一致

在权威基线 dump（`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`，166 表/553 行数据）恢复的隔离库上：

- 应用 up01→up02 后的结构，与 Sprint-12 已接受的 v2 快照（`test_hse_sprint12_mig_v2_after.dump`）目标对象指纹 **0 差异**。
- 应用 down02→down01 后，**全 schema**（表/列/约束/索引/触发器/函数/序列）与基线快照逐对象比对：**missing=0，added=0，modified=0**。
- 因此：**在该基线语义下，四个候选迁移/回滚文件不存在需要改动基线结构才能闭环的不一致**。Sprint-13 未对 01/02/rollback 做语义改写；新增交付为真实结构断言脚本与证据链。

> 说明：本结论仅覆盖由基线 dump 可复现的结构。历史碎片链、MySQL 残留脚本、其他 WP 的 pending-approval 文件不在本线范围（见 §7 外部依赖）。

### 2.1 已核验的一致性要点

| 对象 | up 后口径 | down 后恢复 | 核验方式 |
| --- | --- | --- | --- |
| `menus.is_deleted` | `BOOLEAN NOT NULL DEFAULT FALSE` | 列删除，回到基线（基线无该列） | 列 udt/非空/default 比对 |
| `employee.employment_relation` | `VARCHAR(50)` 可空 | 列删除 | 列 udt/可空比对 |
| `employee.leave_date` | `DATE` 可空 | 列删除 | 列 udt/可空比对 |
| `category_limit.target_role` | `VARCHAR(20) NOT NULL DEFAULT 'manager'` | 列删除；恢复基线单列唯一约束 `uq_category_limit UNIQUE (category)` | 列定义 + 约束名/类型/定义比对 |
| `category_limit` 复合唯一 | `hse_assessment_category_limit_cat_role_key UNIQUE (category, target_role)`，无部分谓词 | 复合索引删除；恢复 `uq_category_limit` | 索引名/唯一标志/列顺序/谓词/pg_get_indexdef 比对 |
| `score.metric_id` | 可空（YES） | 恢复 NOT NULL（基线为 BIGINT NOT NULL，无默认值） | 列可空/default 比对 |
| `hse_assessment_event_log` | 表 + `uq_assessment_event(event_type, event_key)` + 3 索引 + `trg_prevent_event_delete` + `prevent_assessment_event_delete()` | 触发器/表/函数一并删除，基线无此对象 | 表/约束/索引/触发器/函数全比对 |
| `hse_assessment_metric_rule` | 表 + 4 索引（含重命名 `idx_metric_rule_valid_time`）+ `trg_metric_rule_updated_at` | 触发器/表删除，基线无此对象 | 全比对 |
| `hse_sanwei_score_monthly` | 表 + `uq_sanwei_monthly_month_town(month, town)` | 表删除，基线无此对象 | 全比对 |
| `category_limit` 运行期列 | `deduct_target/sort_order/rule_count/rule_names/rule_items` | 5 列删除 | 列定义比对 |

### 2.2 已记录的有意偏离（非缺陷，来自 Sprint-12 并经本轮复核）

- `idx_rule_valid_time` 在基线已被 `hse_assessment_rule` 占用（PG 索引名 schema 内全局唯一），02 改名为 `idx_metric_rule_valid_time`，列与口径同源 `_132_hse_assessment_metric_rule.sql`。已核验基线确有该占用名。
- 复合唯一以**唯一索引**实现（非约束），与路由 `ON CONFLICT (category, target_role)` 口径一致；PG 对唯一索引与唯一约束上的 ON CONFLICT 均可命中。

## 3. 隔离库往返实测结果

### 3.1 主往返（`test_hse_sprint13_mig`）

证据：`F:\hse-sprint13\evidence\wp-b-migration\roundtrip-evidence.json`、`F:\hse-sprint13\logs\roundtrip-run.log`

| 步骤 | 结果 |
| --- | --- |
| 基线 dump 恢复（`--no-owner --no-privileges`） | exit=0，166 表 |
| up01 → up02 | exit=0 |
| afterUp 结构断言 | problems=0 |
| 再次 up01 → up02（幂等） | exit=0；幂等后结构与首次 up **完全一致**，无重复表/约束/索引/触发器/函数/序列 |
| down02 → down01 | exit=0；与基线全 schema 比对 identical（0/0/0） |
| 关闭旧 Pool、新建连接重连，up01 → up02 | exit=0；重连后 up 断言 problems=0 |

基线指纹：166 表 / 3035 列 / 331 约束 / 866 索引 / 16 触发器 / 159 函数 / 160 序列。

### 3.2 失败注入（可靠回滚，无半套结构）

| 场景 | 库 | 预期 | 实测 | 证据 |
| --- | --- | --- | --- | --- |
| down01 遇 `metric_id IS NULL` 行 | `test_hse_sprint13_inject_null` | `SET NOT NULL` 失败，事务整体回滚 | exit=3，`ERROR: column "metric_id" of relation "hse_assessment_score" contains null values`；失败后状态与 down02 结束时比对 **0 差异**（event_log 仍在、metric_id 仍可空、target_role 仍在） | `inject-null-down01-fail.log`、`inject-null-S1-after-down02.json`、`inject-null-S2-after-down01-failed.json`、`inject-null-rollback-compare.json` |
| 事务内 RAISE 注入错误 | `test_hse_sprint13_inject_txn` | 事务回滚，探测列无残留 | exit=3；探测列 `wp_b_probe_count`=0 | `inject-txn-fail.log`、`_broken_inject.sql` |

### 3.3 修复后快照

- Dump：`F:\hse-sprint13\evidence\wp-b-migration\test_hse_sprint13_mig_after.dump`（`pg_dump -Fc`，169 表；`hse_assessment_event_log` / `hse_assessment_metric_rule` / `hse_sanwei_score_monthly` 均 0 行）。
- 日志：`F:\hse-sprint13\logs\pgdump-after.log`。

### 3.4 空库正式 bootstrap —— **EXTERNAL_BLOCKED**

- 库：`test_hse_sprint13_empty`（template0 全新空库）。
- 命令：`node server/db/migrations/run-migrations.cjs --up`（`ON_ERROR_STOP` 等价 fail-closed）。
- 实测：exit=1，`relation "public.users" does not exist`；001 事务整体回滚；回滚后仅 1 张账本表 `schema_migrations`，ledger=0。
- 结论：**分类 A 外部阻断**——`public.users` / `public.employee` 权威 DDL 未交付，本线不能自行补造；**不得宣称空库正式 bootstrap 已解决**。证据：`empty-bootstrap-run.log`。

## 4. 候选链 Manifest

| 顺序 | 文件（worktree 内绝对路径） | 幂等 | 备注 |
| --- | --- | --- | --- |
| 顺序 | 文件（worktree 内绝对路径） | 字节数 | SHA256 | 备注 |
| --- | --- | --- | --- | --- |
| up 01 | `F:\hse-sprint13\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift.sql` | 8504 | `AB848CA6BEEE454197FD2412CCDAE790B59DB8603BB7C0479F789251AA9AEB90` | 01 段，幂等 |
| up 02 | `F:\hse-sprint13\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift_02_assessment_tables.sql` | 6937 | `D929E7C5C9DA051A262DE6C9AD5EBF6045430CCD12171EE6BEBA3439DDFFC05F` | 02 段，幂等 |
| down 02 | `F:\hse-sprint13\worktrees\wp-b-migration\server\sql\pending-approval\rollback\20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql` | 2126 | `14FBE108C3270A9D5DFEE555E99BF174A1A824E873F85BAE7C58843954847713` | 逆序 |
| down 01 | `F:\hse-sprint13\worktrees\wp-b-migration\server\sql\pending-approval\rollback\20261229_sprint12_schema_drift_rollback.sql` | 3464 | `C661C87F99BE7B49EB9707E453902763161E6562681648AA4FC395E534507BED` | 逆序 |
| 断言脚本 | `F:\hse-sprint13\worktrees\wp-b-migration\deploy\tests\sprint13\wp-b-structure-assert.cjs` | 20766 | `E4003291F3B716B9A93BC3737836045048C971BC18DD1844451554101A3CB553` | Sprint-13 新增 |

Commit：分支 `sprint13/wp-b-migration`，SHA `9bef1450ab607f140bbe1e525b06bfca901eb770`，parent `eca87301414c00f6e30d76e86b2df281ac950972`；1 file changed, 477 insertions；**未 push、未合并**。更新时间 2026-12-29（UTC+8）。

## 5. 未执行 / 负向项

- 定向 Jest：NOT_RUN（无 JS 业务逻辑改动）。
- 空库由权威基线完整重建：NOT_RUN（A 阻断，无 BASE DDL）。
- 生产写入 / 飞书 / WPS / 5432 / 腾讯云：未触碰。
- Express 隔离实例：本轮未启动 API 探测（结构断言以 SQL 直查为准，不复用 Sprint-12 的 v1 API 证据）。

## 6. 改动清单

- 新增：`deploy/tests/sprint13/wp-b-structure-assert.cjs`（结构快照 / 全 schema 比对 / up 断言 / roundtrip）。
- 未改动：四个候选迁移与回滚 SQL（基线语义核验一致，无语义改写）；任何 JS 服务/路由；历史 SQL；BASE 表；main / PR #7 / integration / 其他 worktree。

## 7. 剩余外部依赖（EXTERNAL_BLOCKED / GAPS）

1. **BASE 身份表权威 DDL（A）**：需要交付冻结指纹的 `public.users`、`public.employee` 建表 DDL（id 类型、主键/唯一、非空/生成策略、权限、RLS），否则正式账本空库无法起链。
2. **权威完整 PG DDL 与确定顺序（C）**：覆盖全部业务表的权威 PG DDL、版本号 + 文件 SHA256 + 回滚，纳入 `schema_migrations` 账本；历史碎片链在此之前不得作为重建基线。
3. **MySQL 脚本转换（C）**：`tools/ningjin_hse_schema.sql` 需转 PG17 方言或归档。
4. **历史碎片顺序契约（C）**：`file_records`、`violation_records` 建表定义纳入正式迁移顺序，或明确由运行时 `ensureTables` 引导并写入契约。
5. **候选链审批**：01/02 通过独立审批后，再登记账本版本号、SHA256 并在生产/准生产复跑。

## 8. Commit 与文件指纹（已补录，2026-12-29 UTC+8）

- **Commit SHA**：`9bef1450ab607f140bbe1e525b06bfca901eb770`
- **分支**：`sprint13/wp-b-migration`；**parent**：`eca87301414c00f6e30d76e86b2df281ac950972`；未 push、未合并。
- **`git show --stat`**：1 file changed, 477 insertions(+)；新增 `deploy/tests/sprint13/wp-b-structure-assert.cjs`；四个候选 SQL/rollback 与基线相比无改动（`git diff` 为空）。
- **文件字节数 / SHA256**：见 §4 表。
- 收尾阶段 C: 盘曾短暂占满（0 MB）导致首轮 shell 不可用；空间恢复后已完成 commit、哈希回填与 scratch 库清理。
- 本报告未将 NOT_RUN / EXTERNAL_BLOCKED 项计为 PASS；未降低上线门禁。

## 9. 证据索引

目录：`F:\hse-sprint13\evidence\wp-b-migration\`

| 文件 | 说明 |
| --- | --- |
| `roundtrip-evidence.json` | 主往返结构化证据（基线/afterUp/幂等/down/重连恢复快照与比对结果） |
| `baseline-snapshot.json` | 基线参照库独立结构快照 |
| `test_hse_sprint13_mig_after.dump` | 修复后 `-Fc` 快照（169 表，三脚手架表 0 行） |
| `inject-null-*` | NULL 行失败注入：S1/S2 快照与回滚比对、失败日志 |
| `inject-txn-fail.log` / `_broken_inject.sql` | 事务内错误注入证据 |
| `empty-bootstrap-run.log` | 空库账本 A 类阻断复现日志 |
| `HANDOFF-S13.txt` | 交接给 WP-C/D/E |
