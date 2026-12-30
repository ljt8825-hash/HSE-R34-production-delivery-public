# SPRINT13-FIX01 WP-B · 考核扣分一致性与边界报告

> 任务：HSE-SPRINT13-FIX01-WP-B-ASSESSMENT；commit `57f633c2c622a6ec1d05474481264f1210a04107`。
> 本报告聚焦「重复不双扣、撤销一致、口径唯一、外部依赖隔离」的一致性结论与残留边界。

## 1. 一致性分层

| 层 | 机制 | 状态 | 说明 |
|---|---|---|---|
| 事件幂等 | `hse_assessment_event_log` 唯一键 `(event_type, event_key)`；重复 consume 返回 `duplicate-event` | **PASS** | 真实库二次 consume 命中唯一键，不再分发 |
| 扣分业务幂等（事件模式） | 唯一索引 `uq_deduction_event_bizkey`：`(cycle_id,target_id,deduction_source,source_table,source_id, source_detail->>'kind')`，仅约束生效行 | **PASS** | Sprint-13 候选迁移已在隔离库建成 |
| 扣分业务幂等（月度模式） | 唯一索引 `uq_deduction_monthly_bizkey`：`(cycle_id,target_id,deduction_source,source_table,kind,deductKey)` | **PASS** | 同上 |
| 并发同键第二写 | `deductionWriter.upsert` 捕获 23505 → 回查既有行 → `applyExisting` 幂等收敛（noop/updated/revived），不抛 500 | **PASS** | 单测覆盖 23505 回查 / 无回查上抛 / 非唯一键错误上抛 |
| 软删复活 | 命中 `is_deleted=TRUE` 既有行时复用原行重置 pending，不新建重复行 | **PASS** | deductionWriter 既有逻辑 |
| 人工锁定 | `approved/adjusted` 行不被自动扫描覆盖或软删 | **PASS** | deductionWriter 既有逻辑 |
| 撤销一致性 | violation 适配器按「当前期望扣分对象集合」自动软删失效记录扣分；换人撤销旧行 | **PASS**（适配器层，Sprint-13 已验证） | 事件侧 legacy CLOSED/UNCLOSED 处理器本轮 NOT_RUN |

## 2. 真实库一致性回读（cycle 1）

- 生效扣分：1 条（id=1，target=1，source_id=2，kind=`violation_event`，suggested_score=1.00，pending，未软删）。
- 事件日志：9 行，applied 6、failed 2（1 条为未来退避、1 条为 SQL 验证残留）、无重复业务键。
- 证据：`evidence/wp-b-assessment/final-state.txt`、`schema-fingerprint.txt`。

## 3. 事务边界与残留窗口

扣分 upsert、快照重算（`hse_assessment_target.score_auto/score_total/grade`、`hse_assessment_score` 快照）、事件状态回写为分步 pool 语句，**未纳入同一数据库事务**。

- 已具备：事件唯一键 + 扣分唯一索引双重幂等兜底；补偿重放可收敛，不产生双扣。
- 残留窗口：进程在「扣分已落库、快照/事件状态未落库」时中断，快照可能滞后到下一轮调度重算；事件状态由补偿队列最终收敛。
- 后续若要求强一致，需将扣分写入 + 快照重算 + 事件状态纳入同一 `BEGIN/COMMIT` 事务（本轮 NOT_RUN，未改动）。

## 4. 外部依赖隔离（EXTERNAL_BLOCKED）

- `driver_three_violation`、`driver_monthly` 权威台账表未交付；`driverThreeViolationAdapter` / `driverMonthlyAdapter` 依赖上述表。
- 本轮**未造表、未虚构台账数据**；经理岗自动考核保持外部阻断状态。
- 相关待交付台账（沿用 Sprint-13 结论）：`hse_violator_name_resolution` / `hse_sanwei_excel` / `hse_safety_culture_monthly` 等亦以独立需求来源为准。

## 5. NOT_RUN / 未闭环清单

- 扣分 + 快照 + 事件状态单事务原子合并（NOT_RUN）。
- 整进程 SIGKILL 后重启后端的端到端收敛演练（NOT_RUN；stale processing 收敛已在库内验证）。
- DB 断连后连接池自动重连恢复（NOT_RUN）。
- 事件侧 legacy CLOSED/UNCLOSED 撤销链隔离库重跑（NOT_RUN）。
- 全量 Jest、生产准入、外部真实环境验证（NOT_RUN，由组织者 / 后续阶段执行）。

## 6. 边界声明

- 未连接 5432 / 腾讯云 / 生产库；未修改 main、PR#7、Sprint-08–13 既有证据；未删历史业务数据。
- FIX01 候选迁移 `20261230_fix01_assessment_event_compensation.sql` 排在 Sprint-13 去重迁移之后，交 WP-C 集成复核。
