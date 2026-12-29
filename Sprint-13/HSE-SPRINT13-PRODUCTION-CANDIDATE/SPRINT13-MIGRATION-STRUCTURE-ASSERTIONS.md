# Sprint-13 WP-B 结构断言说明报告

| 项 | 内容 |
| --- | --- |
| 脚本 | `F:\hse-sprint13\worktrees\wp-b-migration\deploy\tests\sprint13\wp-b-structure-assert.cjs`（20766 字节，SHA256 `E4003291F3B716B9A93BC3737836045048C971BC18DD1844451554101A3CB553`） |
| Commit | 分支 `sprint13/wp-b-migration`，SHA `9bef1450ab607f140bbe1e525b06bfca901eb770`，parent `eca87301414c00f6e30d76e86b2df281ac950972`，未 push；更新时间 2026-12-29（UTC+8） |
| 隔离 PG | `127.0.0.1:55432`，user `postgres`，trust；fail-closed 守卫回环地址 / 端口非 5432 / 库名 `^test_` |
| 断言口径 | 逐对象核验列名、类型、长度、可空、默认值、主键、唯一、检查、外键、索引（列名/列顺序/谓词/方向/唯一性）、触发器、函数签名、序列；不靠数索引数量或布尔存在性放行 |
| 总状态 | **PASS_WITH_GAPS**（隔离库断言全过；空库权威 bootstrap 为 EXTERNAL_BLOCKED，不计 PASS） |

## 1. 断言脚本能力

脚本三个阶段（`--phase`）：

- `roundtrip`：采集当前库基线快照 → up01 → up02（断言 up）→ 幂等重跑 up01/02（与首次 up 全量比对）→ down02 → down01（与基线全 schema 比对）→ 关闭旧连接、新建 Pool 重连 → up01/02（重连后断言 up）。
- `snapshot`：采集当前库全结构快照到 JSON，不做变更。
- `compare`：读取两份快照 JSON，输出 missing / added / modified，无差异 exit 0。

fail-closed：
- 迁移一律经 `psql.exe` 子进程应用，强制 `-v ON_ERROR_STOP=1`；任一步非零退出即整体失败。
- 环境守卫：`DB_HOST` 必须回环；`DB_PORT` 显式提供且非 5432；`DB_NAME` 匹配 `^test_[a-zA-Z0-9_]+$`；连接后 `current_database()` 二次核对。
- 任一断言不满足 → exit 1；证据 JSON 落盘，失败也写入 `failed: true`。

## 2. 快照维度（全 public schema）

| 维度 | 采集来源 | 比对键 | 纳入比对字段 |
| --- | --- | --- | --- |
| 基表 | `pg_class` relkind r/p | `tbl:<relkind>:<relname>` | 存在性 |
| 列 | `information_schema.columns` | `<table>.<column>` | udt 名、长度、可空、默认值（空白归一） |
| 约束 | `pg_constraint` | `<table>.<conname>` | 约束类型、`pg_get_constraintdef`（空白归一） |
| 索引 | `pg_index` | `<table>.<index>` | 唯一性、是否主键、`pg_get_indexdef`（列名/顺序/谓词/方向） |
| 触发器 | `pg_trigger`（排除内部） | `<table>.<tgname>` | `pg_get_triggerdef` |
| 函数 | `pg_proc` | `<proname>:<args>` | 存在性 + 参数签名 |
| 序列 | `pg_class` relkind S | `seq:<relname>` | 存在性 |

默认值文本做了空白折叠（多空格归并、首尾去空白），不做跨同义词（`now()` / `CURRENT_TIMESTAMP`）归并——基线回退路径只触碰既有列的可空性，不改变其默认值，因此保持原始文本比对更严格。

## 3. Up 结构断言清单（afterUp / afterUpIdempotent / afterRestore）

| 编号 | 断言 | 期望 | 实测 |
| --- | --- | --- | --- |
| A1 | `menus.is_deleted` 存在 | 存在，`BOOLEAN NOT NULL DEFAULT FALSE` | 通过 |
| A2 | `employee.employment_relation` 存在 | 存在，`VARCHAR(50)` 可空 | 通过 |
| A3 | `employee.leave_date` 存在 | 存在，`DATE` 可空 | 通过 |
| A4 | `category_limit.target_role` 存在 | `VARCHAR(20) NOT NULL`，default `'manager'` | 通过 |
| A5 | `score.metric_id` 可空 | `is_nullable=YES` | 通过 |
| A6 | `hse_assessment_event_log` 表存在 | 存在 | 通过 |
| A7 | event_log 禁删触发器 `trg_prevent_event_delete` | 存在 | 通过 |
| A8 | 函数 `prevent_assessment_event_delete` | 签名存在 | 通过 |
| A9 | `hse_assessment_metric_rule` 表存在 | 存在 | 通过 |
| A10 | `hse_sanwei_score_monthly` 表存在 | 存在 | 通过 |
| A11 | metric_rule `trg_metric_rule_updated_at` | 存在 | 通过 |
| A12 | category_limit 运行期列 | `deduct_target/sort_order/rule_count/rule_names/rule_items` 全在 | 通过 |
| A13 | 复合唯一索引核验 | 恰好 1 个，定义含 `(category, target_role)`，`indisunique=true`，无部分谓词 | 通过 |
| A14 | up 状态不留基线单列唯一 | 不存在残留约束 `uq_category_limit` | 通过 |
| A15 | metric_rule 四索引 | `idx_rule_metric_active`、`idx_rule_object_type`、`idx_metric_rule_valid_time`、`idx_rule_priority` 全在 | 通过 |

## 4. Down 回退比对（afterDown vs 基线快照）

| 维度 | missing（基线有/回退后无） | added（回退后有/基线无） | modified（定义不同） |
| --- | --- | --- | --- |
| 基表 | 0 | 0 | — |
| 列 | 0 | 0 | 0 |
| 约束 | 0 | 0 | 0 |
| 索引 | 0 | 0 | 0 |
| 触发器 | 0 | 0 | 0 |
| 函数 | 0 | 0 | — |
| 序列 | 0 | 0 | — |

比对基准：基线参照库 `test_hse_sprint13_base`（`test_hse_sprint10_e2e.dump` 恢复），快照 `baseline-snapshot.json`。主往返库 afterDown 快照内嵌于 `roundtrip-evidence.json`，`downToBaseline.identical = true`。

## 5. 幂等断言

- 第二次执行 up01 → up02 后，全结构与首次 afterUp 比对：`identical = true`。
- 未产生重复表、重复唯一约束、重复索引、重复触发器、重复函数或残留序列。
- 复跑过程 psql 仅有既有对象的 NOTICE（`IF NOT EXISTS` 跳过），无 ERROR。

## 6. 唯一索引/约束专项核验（不靠计数）

| 索引/约束 | 表 | 类型 | 列（顺序） | 谓词 | 核验结果 |
| --- | --- | --- | --- | --- | --- |
| `hse_assessment_category_limit_pkey` | category_limit | 主键唯一 | `id` | 无 | 基线保留，未被改动 |
| `hse_assessment_category_limit_cat_role_key` | category_limit | 普通唯一索引 | `category, target_role` | 无 | up 存在；down 删除；列顺序与谓词经 `pg_get_indexdef` 确认 |
| `uq_category_limit` | category_limit | 唯一约束 | `category` | 无 | 基线存在；up 删除；down 恢复为同名约束 |
| `idx_score_unique` | score | 普通唯一索引 | `target_id, metric_id` | `is_deleted = false` | 基线保留；down 未触碰 |
| `uq_assessment_event` | event_log | 唯一约束 | `event_type, event_key` | 无 | up 创建；down 随表删除 |
| `uq_sanwei_monthly_month_town` | sanwei_monthly | 唯一约束 | `month, town` | 无 | up 创建；down 随表删除 |
| `idx_rule_metric_active` | metric_rule | 普通索引 | `metric_code, active` | `is_deleted = false` | up 创建；down 随表删除 |
| `idx_rule_object_type` | metric_rule | 普通索引 | `object_type, object_value` | `is_deleted = false` | up 创建；down 随表删除 |
| `idx_metric_rule_valid_time` | metric_rule | 普通索引 | `valid_from, valid_to` | `is_deleted = false` | up 创建（重命名规避基线 `idx_rule_valid_time` 占用）；down 随表删除 |
| `idx_rule_priority` | metric_rule | 普通索引 | `priority DESC` | 无 | up 创建；down 随表删除 |

## 7. 基线参照指纹（`test_hse_sprint13_base`）

| 维度 | 数量 |
| --- | --- |
| 基表 | 166 |
| 列 | 3035 |
| 约束 | 331 |
| 索引 | 866 |
| 触发器 | 16 |
| 函数 | 159 |
| 序列 | 160 |

## 8. 未覆盖 / 限制

- 断言基于基线 dump 恢复的隔离库；未在含生产规模数据的库上核验 default 回填、NULL 归一的实际影响（隔离库脚手架表 0 行）。
- 外键专项：基线目标表无外键约束（已核验 `contype='f'` 为 0）；放宽 `score.metric_id`、删列不受外键引用完整性约束。
- 未对历史碎片 SQL、MySQL 残留脚本做结构断言。
- 状态：空库权威 bootstrap 为 **EXTERNAL_BLOCKED**（BASE DDL 未交付），不计入本断言通过范围。
