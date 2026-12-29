# Sprint-13 WP-C · 基线与隔离库结构指纹（实测留痕）

> 任务：HSE-SPRINT13-WP-C-ASSESSMENT
> 采集环境：本机隔离 PG `127.0.0.1:55432`（PG17，postgres/trust），库 `test_hse_sprint13_assess`
> 基线：分支 `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`
> （tree `81c47403078dc2438a7f88f2940c3a055962fa8a`）
> 数据来源：`F:\hse-sprint12\evidence\wp-b-migration\test_hse_sprint12_mig_v2_after.dump`（176 表，WP-B 01/02 链已落库）
> 采集时间：2026-12-29（本地 shell 因 C: 盘 0 可用空间被阻塞之前，以下 psql 查询已实际执行并回读）

## 1. 库规模与基线行数（空脚手架）

| 表 | 行数 | 说明 |
|---|---|---|
| public 表总数 | 176 | information_schema.tables 回读 |
| hse_assessment_event_log | 0 | 事件日志 |
| hse_assessment_deduction | 0 | 扣分明细 |
| hse_assessment_target | 0 | 考核对象 |
| hse_assessment_score | 0 | 周期评分快照 |
| hse_assessment_cycle | 0 | 考核周期 |

## 2. hse_assessment_deduction 既有约束（基线，无业务唯一兜底）

- 既有索引：仅主键 `hse_assessment_deduction_pkey` 及普通检索索引；无针对业务幂等键的 DB 唯一约束。
- `source_id` 列为 `bigint`（可空）；月度模式 `source_id = NULL`，幂等键落在 `source_detail->>'deductKey'`。
- `deduction_source` 取值：`auto`（规则引擎/事件链自动扣分）；传导行同样记 `auto`，由 `is_transmission` 标识。
- 既有防重口径：引擎存在性预检 SELECT + INSERT；事件层靠 `hse_assessment_event_log` 唯一键。预检与 INSERT 之间存在并发竞态窗口。

## 3. hse_assessment_event_log 既有结构

- 唯一键：`uq_assessment_event (event_type, event_key)`。
- 触发器：禁止删除事件日志行（prevent-delete trigger）。
- `status` 列为 `VARCHAR(20)`，默认 `pending`；基线无 `retry_count / next_retry_at / last_retry_at` 列（本线候选迁移补齐）。

## 4. 规则库 / 台账基线（回读）

| 项 | 数量 / 取值 |
|---|---|
| users | 3 |
| v_employee_org_full | 2 |
| violation_records | 1（violator_id 为空，violation_date=2026-12-29） |
| hse_assessment_rule | 12 |
| hse_assessment_category_limit | 0 |

### 经理岗权威台账表缺失（EXTERNAL_BLOCKED 事实，不造表）

以下表在基线库中**不存在**，经理岗月度/三违重算所需权威台账无来源：

- `driver_three_violation`（驾驶员三违台账）
- `driver_monthly`（驾驶员月度台账）
- `hse_violator_name_resolution`
- `hse_sanwei_excel`
- `hse_safety_culture_monthly`

> 结论：经理岗 `driver_three_violation / driver_monthly` 路径记 **EXTERNAL_BLOCKED**；本线不创建上述表，需权威口径来源需求单列。

## 5. 本线候选迁移在隔离库的应用结果（已执行）

候选迁移：`server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql`
回滚：`server/sql/pending-approval/rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql`

应用后回读（pg_index / information_schema.columns）：

- 唯一索引 `uq_deduction_event_bizkey`（事件模式，部分索引 `WHERE is_deleted=FALSE AND source_id IS NOT NULL`）已建。
- 唯一索引 `uq_deduction_monthly_bizkey`（月度模式，部分索引 `WHERE is_deleted=FALSE AND source_id IS NULL`）已建。
- `hse_assessment_event_log` 新增列：`retry_count INT NOT NULL DEFAULT 0`、`next_retry_at TIMESTAMPTZ`、`last_retry_at TIMESTAMPTZ`。

## 6. 探针与实测留痕（2026-12-29 已执行）

| 探针 | 日志 | 结论 |
|---|---|---|
| `probe-consistency.js` | `probe-consistency.log` | 首扫 2 条生效扣分；二次重跑幂等无新增 |
| `probe-concurrency.js` | `probe-concurrency.log` | N=10 并行后生效 2 行、无重复业务键 |
| `probe-recovery.js` | `probe-recovery.log` | 撤销 / 复核拒绝 / 关闭恢复 / 上限钳制 / 经理岗阻断 |
| `probe-compensation.js` | `probe-compensation.log` | 重复事件去重、pending 残留补偿重放、listEvents 回读 |
| `probe-api-smoke.js` | `probe-api-smoke.log` | Express 15832 登录 200、API 回读扣分/对象与 DB 直读一致 |
| Jest 定向套件 | `jest-wp-c.log` | 4 套件 79 用例通过 |

未在线演练（NOT_RUN，非 PASS）：进程中断 mid-flight 重启补偿、DB 断连 fail-closed 与恢复；隔离 PG 不可停机，代码与单测已就位。详见三份报告状态表。
