# SPRINT13FIX01 WP-C 三违候选迁移链审查报告（静态 + 隔离实测）

| 项 | 内容 |
| --- | --- |
| 任务 | HSE-SPRINT13-FIX01-WP-C-MIGRATION |
| 仓库 | ljt8825-hash/HSE（本地裸仓库 `F:\hse-sprint07\repo.git`） |
| 固定基线 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，parent `e2d4504c2b322100acfeca164844896d2ca6d13e`） |
| 工作 worktree / 分支 | `F:\hse-sprint13-fix01\worktrees\wp-c-migration` / `fix01/wp-c-migration` |
| 隔离环境 | 127.0.0.1:55432（PG17，user=postgres，trust；二进制 `D:\PostgreSQL\17\bin\`）；未连接 5432 / 腾讯云 / 生产 |
| 模板 dump | `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（166 表基线） |
| 候选性质 | 全部为 **PENDING APPROVAL**，未写入 `public.schema_migrations` 正式账本；状态 **EXTERNAL_APPROVAL_REQUIRED** |
| 报告日期 | 2026-12-30（UTC+8） |
| 总状态 | **PASS_WITH_GAPS**（隔离库链结构、幂等、回滚还原、失败注入均通过；生产规模数据 NOT_RUN；正式入账本 EXTERNAL_APPROVAL_REQUIRED） |

## 1. 审查范围与边界

本轮审查覆盖 `server/sql/pending-approval/` 中与三违/考核链路直接相关的候选迁移：

| 段 | Up 文件 | 配对 Down 文件（rollback/） |
| --- | --- | --- |
| 01 | `20261229_sprint12_schema_drift.sql`（8504 B） | `20261229_sprint12_schema_drift_rollback.sql`（3464 B） |
| 02 | `20261229_sprint12_schema_drift_02_assessment_tables.sql`（6937 B） | `20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql`（2126 B） |
| 13 | `20261229_sprint13_assessment_deduction_dedup.sql`（6404 B） | `20261229_sprint13_assessment_deduction_dedup_rollback.sql`（1202 B） |
| 补偿（WP-B，只读引用） | `20261230_fix01_assessment_event_compensation.sql`（来自 wp-b-assessment worktree，未复制到本分支；WP-B commit `57f633c2c622a6ec1d05474481264f1210a04107`） | `20261230_fix01_assessment_event_compensation_rollback.sql`（同左） |

未纳入本轮审查的其他 pending-approval 文件（事故闭环、隐患挂接、事故辅助表）归属其他工作线，WP-C 不复制、不修改其内容。

边界遵守：未改 main / PR #7 / 其他 WP worktree；未 push、未合并；未操作生产库、Cloudflare、Nginx、飞书、G 盘；未在隔离库写入正式账本。

## 2. 依赖顺序与执行链

### 2.1 Up 顺序（由低到高，各自单事务 `BEGIN … COMMIT`）

```
01 sprint12_schema_drift
   ├─ menus.is_deleted
   ├─ employee.employment_relation / leave_date
   ├─ category_limit.target_role + 复合唯一索引 (category, target_role)
   ├─ score.metric_id 放宽为可空
   └─ hse_assessment_event_log 表 / 唯一约束 / 3 索引 / 禁删触发器 / 函数
02 sprint12_schema_drift_02_assessment_tables
   ├─ hse_assessment_metric_rule 脚手架（4 索引 + updated_at 触发器）
   ├─ hse_sanwei_score_monthly 脚手架（UNIQUE month, town）
   └─ category_limit 运行期列 deduct_target / sort_order / rule_count / rule_names / rule_items
13 sprint13_assessment_deduction_dedup
   ├─ event_log 可观测性列 retry_count / next_retry_at / last_retry_at
   ├─ 重复生效行预检（fail-closed RAISE）
   └─ hse_assessment_deduction 两段部分唯一索引（事件模式 / 月度模式）
补偿 fix01_assessment_event_compensation（WP-B）
   ├─ event_log.claimed_at TIMESTAMPTZ
   └─ idx_assessment_event_claim (status, claimed_at)
```

依赖关系核验：
- 13 依赖 01 已建 `hse_assessment_event_log`（三列挂在该表上）；不依赖 02 的脚手架表。
- 补偿候选依赖 01 已建 event_log；文件头注释声明其晚于 13 应用。补偿列/索引与 13 的列/索引**对象互不重叠**（`claimed_at` + `idx_assessment_event_claim`  vs  `retry_count/next_retry_at/last_retry_at` + `uq_deduction_*`），二者 up/down 交叉不冲突。
- 补偿候选读 `(status, claimed_at)`；event_log.status 为 `VARCHAR(20)`、无 CHECK 约束（01 建表定义已核验），新增 `processing` 取值无需改列类型。

### 2.2 Down 顺序（逆序）

```
补偿 rollback → 13 dedup rollback → down02 → down01
```

## 3. 逐对象静态核对

### 3.1 13 段：事件日志可观测性列（hse_assessment_event_log）

| 列 | 类型 | 可空 | 默认值 | 代码使用核对 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `retry_count` | int4 | NO | `0` | `assessmentEventService.consume` INSERT 显式写 `retry_count`；`processEventRow` 失败时累加；`retryPendingEvents` 条件 `COALESCE(retry_count,0) < maxRetries` | PASS |
| `next_retry_at` | timestamptz | YES | 无默认值 | 失败时置 `NOW() + 退避`；成功时置 NULL；补偿查询 `next_retry_at IS NULL OR next_retry_at <= NOW()` | PASS |
| `last_retry_at` | timestamptz | YES | 无默认值 | 成功/失败分支均置 `NOW()` | PASS |

幂等：up 以 `information_schema.columns` 存在性判断 + `ADD COLUMN IF NOT EXISTS` 口径补列；down 以 `DROP COLUMN IF EXISTS` + `to_regclass` 守卫。

### 3.2 13 段：两段部分唯一索引（hse_assessment_deduction）

基线 deduction 表为 `id` 主键 + 7 个普通索引（`idx_deduction_cycle/metric/score/source/status/type/target`），无外键约束（已核验 `contype='f'` 为 0 行）。

| 索引 | 列（按序） | 唯一性 | 部分谓词 | 代码口径核对 | 结论 |
| --- | --- | --- | --- | --- | --- |
| `uq_deduction_event_bizkey` | `cycle_id, target_id, deduction_source, source_table, source_id, (source_detail->>'kind')` | UNIQUE | `is_deleted = FALSE AND source_id IS NOT NULL` | `findEventExisting` 匹配 target_id/cycle_id/deduction_source='auto'/source_table/source_id/kind；事件模式一条源记录一条扣分 | PASS |
| `uq_deduction_monthly_bizkey` | `cycle_id, target_id, deduction_source, source_table, (source_detail->>'kind'), (source_detail->>'deductKey')` | UNIQUE | `is_deleted = FALSE AND source_id IS NULL` | `findMonthlyExisting` 匹配 target_id/cycle_id/source/deduction_source='auto'/kind/deductKey；月度模式 source_id 写 NULL | PASS |

- 索引表达式 `source_detail->>'kind'`、`->>'deductKey'` 与 `deductionWriter.js` 的 JSONB 键一致；`is_deleted=FALSE` 部分谓词允许软删行被复活复用（与 `applyExisting` 复活口径一致）。
- 两段谓词以 `source_id IS NOT NULL / IS NULL` 互斥分区，不产生重叠唯一约束冲突。
- 基线不存在同名索引（已核验 `uq_deduction_*` 为 0 行），无命名冲突。

### 3.3 01/02 段对象（沿用 WP-B 结论，本轮独立复跑核验）

- `menus.is_deleted`、`employee.employment_relation/leave_date`、`category_limit.target_role`（varchar NOT NULL DEFAULT 'manager'）、`score.metric_id` 放宽可空、event_log 表/约束/索引/触发器/函数；
- `hse_assessment_metric_rule`、`hse_sanwei_score_monthly` 脚手架表及索引/触发器；category_limit 五个运行期列。
- 逐对象 up/down 可逆性与默认值/非空约束，见 `SPRINT13FIX01-MIGRATION-ROLLBACK-FIX.md` §2。

### 3.4 触发器 / 外键 / 账本

- 触发器：event_log `trg_prevent_event_delete`（BEFORE DELETE 拒绝）；metric_rule、deduction 各有 `updated_at` 触发器指向共享函数 `set_updated_at()`（down02 明确不删共享函数）。
- 外键：deduction 无外键；链内新脚手架表为独立空表脚手架。
- 账本：pending-approval 脚本不读写 `public.schema_migrations`；隔离测试库账本行数与基线 dump 一致（7 行，未被本轮脚本追加）。

## 4. 代码与 SQL 一致性核对（git grep）

- `server/services/ruleEngine/deductionWriter.js`：事件/月度两套幂等查找键与 3.2 两段索引列一一对应；并发兜底注释引用索引名 `uq_deduction_event_bizkey / uq_deduction_monthly_bizkey`，与 up 脚本索引名一致。
- `server/services/assessmentEventService.js`：`retry_count / next_retry_at / last_retry_at` 三列读写与 3.1 一致；状态机 `pending / applied / failed`（WP-B 补偿候选将新增 `processing` 取值）。
- 未发现代码读取了候选链中未定义的列或索引。

## 5. 静态发现与建议（不阻塞隔离验证）

| # | 级别 | 发现 | 说明 / 建议 |
| --- | --- | --- | --- |
| S1 | P2 | 13 up 段对 event_log 缺失为**静默跳过**而非 RAISE | 13 up 的 DO 块以 `to_regclass(event_log) IS NOT NULL` 守卫三列补列；若前置 01 未应用，13 会静默跳过补列但仍继续建 deduction 索引。链内固定顺序下不会触发；建议后续可改为像补偿候选那样在缺表时 RAISE fail-closed。本轮未改动该 SQL（链顺序受控，隔离实测通过）。 |
| S2 | P3 | 02 up 段对 `photo_defect/info_defect/not_assessed` 先建表含列、又 ALTER `ADD COLUMN IF NOT EXISTS` 重复声明 | 幂等无害；保留现状，后续可去重。 |
| S3 | 观察 | 补偿候选 `claimed_at` 列注释为列级 COMMENT，随 down 删列一并清除 | 与 13 段索引 COMMENT 随 DROP INDEX 清除一致，无残留。 |

## 6. 提交回执

| 项 | 值 |
| --- | --- |
| 分支 | `fix01/wp-c-migration` |
| 提交 SHA | `4dce28298d8d896fad297ee25c2bc07db24f6299` |
| parent | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（固定基线） |
| commit tree | `5794548cd21cee9f7e41353f33ddb8ba3640bb4b` |
| 变更 | 1 file changed, 444 insertions（仅新增 `deploy/tests/fix01/fix01-migration-verify.cjs`）；核心链 up/rollback SQL 未修改 |
| 推送 / 合并 | 未 push、未合并；未改 main / PR #7 |

## 7. 状态结论

| 检查项 | 状态 | 证据 |
| --- | --- | --- |
| 链对象静态存在性 / 依赖顺序 | PASS | 本报告 §2、§3 |
| up 幂等（二次 up 结构不变） | PASS | roundtrip-evidence.json `idempotentIdentical=true` |
| 13 down 还原 01/02 状态 | PASS | `down13To0102.identical=true`（missing=0 added=0 modified=0） |
| 全链 down 还原基线 | PASS | `downToBaseline.identical=true` |
| down 幂等（二次 down） | PASS | `down13IdempotentIdentical=true` |
| 失败注入：重复生效行 fail-closed | PASS | logs/wp-c-inject-dup.log，exit=3，无半套结构 |
| WP-B 补偿候选 up/down 链验证 | PASS | comp-*.json，added=2、missing=0、modified=0，down 后 0 差异 |
| Jest 单元（event 服务 / t3 审计） | PASS | 7/7、22/22，见 VERIFY 报告 |
| 正式空库 bootstrap | **EXTERNAL_BLOCKED** | 001 依赖 BASE `public.users/employee`，权威 DDL 未交付；空库 0 表，未自造 BASE 表 |
| 候选迁移入账本 | **EXTERNAL_APPROVAL_REQUIRED** | 未入 `schema_migrations`；生产执行须独立审批 + 留痕 + 验收 |
| 生产规模数据 / 锁 / 耗时 | **NOT_RUN** | 隔离库脚手架 0 行业务数据 |
