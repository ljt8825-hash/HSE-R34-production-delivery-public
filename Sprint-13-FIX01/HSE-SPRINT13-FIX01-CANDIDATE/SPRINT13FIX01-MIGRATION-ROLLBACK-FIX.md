# SPRINT13FIX01 WP-C 回滚可恢复性审计与修复结论

| 项 | 内容 |
| --- | --- |
| 任务 | HSE-SPRINT13-FIX01-WP-C-MIGRATION |
| 基线 | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| 分支 | `fix01/wp-c-migration`（worktree `F:\hse-sprint13-fix01\worktrees\wp-c-migration`） |
| 隔离库 | 127.0.0.1:55432（PG17，trust）；模板 dump `test_hse_sprint10_e2e.dump` |
| 总状态 | **PASS_WITH_GAPS**：核心链回滚在隔离基线库可逐对象完整还原，未发现需改写 rollback 的结构缺陷；本轮未改动任何 rollback SQL。 |

## 1. 结论摘要

- 对 01 / 02 / 13 三段候选链及其配对 rollback 做了逐对象 down 审计：列（类型/长度/可空/默认值）、约束（名称/类型/定义）、索引（唯一/主键/列序/部分谓词）、触发器、函数、序列。
- 隔离库实测往返：up → 幂等 up → down13 → 与 01/02 后状态逐对象 **0 差异**；二次 down13 仍 0 差异；全链 down02 → down01 后与基线 **0 差异**；重连后再次 up 全链结构可重建。
- **未发现 rollback 丢失原约束/索引定义、或删列连带丢失默认值/谓词的缺陷**；因此本轮**未改写**核心链 rollback SQL（与 REVIEW §5 S1 静态建议区分：S1 是前置缺表的 fail-closed 加固建议，非回滚缺陷）。
- WP-B 补偿候选 rollback 只读引用其 worktree 文件，独立验证 up/down 可还原（见 §5）；未在本分支复制其文件。

## 2. 逐对象 up / down 审计

| 对象 | up 行为 | down 行为 | 结构可逆 | 数据影响 / 不可逆点 |
| --- | --- | --- | --- | --- |
| `menus.is_deleted` | `BOOLEAN NOT NULL DEFAULT FALSE` | 删列 | 可逆（结构） | 列内软删标志丢失；隔离库无历史值 |
| `employee.employment_relation` | `VARCHAR(50)` 可空 | 删列 | 可逆（结构） | 用工关系值丢失 |
| `employee.leave_date` | `DATE` 可空 | 删列 | 可逆（结构） | 离职日期丢失 |
| `category_limit.target_role` | `VARCHAR(20) NOT NULL DEFAULT 'manager'`，回填历史行 | 删列 | 可逆（结构） | 回填的 manager 值不可由 down 复原 |
| `category_limit` 唯一约束 | 删旧 `uq_category_limit`（及历史名 `..._category_key` 防御性判断），建复合唯一索引 `(category, target_role)` | 删复合索引；若旧约束缺失则 `ADD CONSTRAINT uq_category_limit UNIQUE (category)`；再删 target_role | 可逆（结构，名称与定义还原，实测一致） | 无业务数据变更 |
| `score.metric_id` | `DROP NOT NULL` | `SET NOT NULL` | 条件可逆 | 存在 NULL 快照行时 down 失败并整体回滚（见 §4.1） |
| `hse_assessment_event_log` | 建表 + `uq_assessment_event` + 3 索引 + 禁删触发器 + 函数 | 触发器 → 表 → 函数删除 | 可逆（结构） | 事件幂等登记记录随之丢失 |
| `hse_assessment_metric_rule` | 建表 + 4 索引 + updated_at 触发器 | 触发器 → 表删除（索引随表删除） | 可逆（结构） | 规则层记录丢失；脚手架起步为空表 |
| `hse_sanwei_score_monthly` | 建表 + `uq_sanwei_monthly_month_town` | 表删除（约束/索引随表删除） | 可逆（结构） | 月度台账分数丢失；权威扣分明细仍在 deduction |
| `category_limit` 运行期列 | `deduct_target VARCHAR(64) DEFAULT 'self'`、`sort_order/rule_count INT`、`rule_names VARCHAR(500)`、`rule_items JSONB` | down02 删 5 列 | 可逆（结构） | 展示/排序缓存值丢失，回到缺省口径 |
| `set_updated_at()` | 缺失时补建；存在则保留 | down02 不删除（共享函数） | 共享对象，不随链回退 | 无 |
| 13: `event_log.retry_count` | `INTEGER NOT NULL DEFAULT 0` | down13 `DROP COLUMN IF EXISTS` | 可逆（结构） | 重试计数丢失；隔离库无历史事件行 |
| 13: `event_log.next_retry_at` | `TIMESTAMPTZ` 可空，无默认值 | down13 `DROP COLUMN IF EXISTS` | 可逆（结构） | 退避时间丢失 |
| 13: `event_log.last_retry_at` | `TIMESTAMPTZ` 可空，无默认值 | down13 `DROP COLUMN IF EXISTS` | 可逆（结构） | 最近重试时间丢失 |
| 13: `uq_deduction_event_bizkey` | 事件模式部分唯一索引 | down13 `DROP INDEX IF EXISTS` | 可逆（结构） | DB 唯一兜底回到引擎预检口径 |
| 13: `uq_deduction_monthly_bizkey` | 月度模式部分唯一索引 | down13 `DROP INDEX IF EXISTS` | 可逆（结构） | 同上 |

核验要点：
- 13 down 仅删两个新建唯一索引与三个新建列，未触碰 deduction 基线的 7 个普通索引（实测 down13 后 `idx_deduction_*` 全部保留）。
- 13 down 的列删除挂在 `to_regclass(event_log)` 守卫内，不会误删其他表同名列（基线 `attachment_storage_gc_tasks.next_retry_at`、`hse_batch_import_items.retry_count`、`pg_sync_outbox.next_retry_at` 为无关表列，已核验不受影响）。
- 索引列序、表达式、部分谓词在 up 后经 `pg_get_indexdef` 逐项断言（见 REVIEW §3.2）。

## 3. 幂等性核验

| 步骤 | 幂等手段 | 实测 |
| --- | --- | --- |
| up01 二次 | `IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / DO 存在性判断 | PASS，快照与首次 up 完全一致 |
| up02 二次 | `CREATE TABLE/INDEX IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` | PASS |
| up13 二次 | `CREATE INDEX IF NOT EXISTS` / 信息存在性补列 / 预检 | PASS |
| down13 二次 | `DROP INDEX IF EXISTS` / `DROP COLUMN IF EXISTS` + 守卫 | PASS，第二次 down 后仍与 01/02 状态 0 差异 |
| down02 / down01 二次 | `DROP IF EXISTS` / 存在性判断 | PASS（全链 down 后基线 0 差异） |

## 4. 失败注入与半套结构核验

### 4.1 重复生效行 → up13 预检 fail-closed（实测）

- 库：`test_hse_fix01_inject`（基线恢复 → up01 → up02）。
- 注入：同一事件业务键（cycle_id=1001, target_id=2001, source_table=violation_records, source_id=9001, kind=violation）插入两条生效扣分行。
- 结果：up13 `exit=3`，`ERROR: Sprint13 dedup: 事件模式存在 1 组重复生效扣分行，去重后再建唯一索引`（见 `logs/wp-c-inject-dup.log`）。
- 回滚核验：事务整体中止，`retry_count/next_retry_at/last_retry_at` 三列 0 残留，`uq_deduction_*` 两索引 0 残留，无半套结构。

### 4.2 down01 NULL 行条件（沿用 WP-B 证据，本链口径一致）

- `score.metric_id` 恢复 NOT NULL 时，若存在 `metric_id IS NULL` 的 AUTO_TOTAL_SNAPSHOT 快照行，`SET NOT NULL` 失败并整体回滚；须先人工归档/清除 NULL 行后再 down01。
- 01/02 事务内 RAISE 探针（WP-B `inject-txn-fail.log`）已验证：探测列 0 残留，无半套结构。本轮未重复造同型探针。

### 4.3 事务模型

- 每个 up/down 文件为单事务，结构变更同事务提交；应用命令强制 `-v ON_ERROR_STOP=1`，DO 块只做存在性判断，不吞 SQL 错误。
- 预检 RAISE 在同事务内回滚前序补列（§4.1 实测）。

## 5. WP-B 补偿候选 rollback 复核（只读，非本分支文件）

来源：`F:\hse-sprint13-fix01\worktrees\wp-b-assessment\server\sql\pending-approval\20261230_fix01_assessment_event_compensation.sql` 及其 rollback。

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 依赖顺序 | 须在 01（建 event_log）之后；文件头声明晚于 13。与 13 对象不重叠 | REVIEW §2.1 |
| up 幂等 | `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` | `comp-after-comp-idem.json`：与首次 up 0 差异 |
| down 还原 | 先删 `idx_assessment_event_claim`，再守卫删 `claimed_at` | `compare-comp-down.json`：与 13 后状态 missing=0 added=0 modified=0 |
| down 幂等 | `DROP INDEX IF EXISTS` + 信息存在性删列 | `compare-comp-down-idem.json`：0 差异 |
| 结构差异 | 仅新增 `event_log.claimed_at`（timestamptz 可空）+ `idx_assessment_event_claim(status, claimed_at)` | `compare-comp-vs-after13.json`：added=2 |

链顺序建议（交付组织者统筹）：up `01 → 02 → 13 → 补偿`；down `补偿 → 13 → 02 → 01`。补偿候选与 13 之间无对象依赖，交叉调换在结构上不冲突，但统一按逆序执行更安全。

## 6. 不可逆点与生产回滚前置要求（口径，沿用并复核）

1. **备份前置**：down 前对涉及表做一致性 `pg_dump -Fc` 备份，留存基线快照与行数指纹。
2. **删列数据丢失**：`employment_relation/leave_date/is_deleted/target_role`、category_limit 五运行期列、13 三列、补偿 `claimed_at` 删列后列内值不可由 down 复原；需要留存时先 `COPY ... TO CSV`。
3. **删表数据丢失**：event_log、metric_rule、sanwei_monthly 删除前须整表导出归档；event_log 禁删触发器阻止人工 DELETE。
4. **NULL 行归档**：回滚 `score.metric_id NOT NULL` 前先识别归档 `metric_id IS NULL` 行。
5. **共享函数**：`set_updated_at()` 不随链回退删除。
6. **未入正式账本**：本链全部为 PENDING APPROVAL，生产执行须独立审批、登记版本号与文件 SHA256；隔离库结果不构成生产就绪证据。

## 7. 本轮 SQL 改动清单

- 核心链 up/rollback SQL：**未修改**（基线指纹与 WP-B 记录一致，见 REVIEW §1 表内 SHA256）。
- 新增测试脚本：`deploy/tests/fix01/fix01-migration-verify.cjs`（结构快照 / 比对 / roundtrip 断言，fail-closed 回环守卫）。
- 未提交任何 t3 审计 JSON（由组织者统一重生成）。
