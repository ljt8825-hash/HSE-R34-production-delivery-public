# Sprint-13 WP-C · 实测回执与证据索引（RECEIPT）

> 任务：HSE-SPRINT13-WP-C-ASSESSMENT（三违自动考核数据一致性攻坚）
> 提交分支：`sprint13/wp-c-assessment`；HEAD `280776a5147a14096c1cf5599e3fccf122cb25f6`；tree `5627fc56d18c977b2202e1fa9e97297bdc042b82`；parent `eca87301414c00f6e30d76e86b2df281ac950972`（Sprint-12 基线）。未 push、未上传。

## 1. 环境

- 隔离 PG：`127.0.0.1:55432`，PG17，postgres/trust，库 `test_hse_sprint13_assess`（176 张 public 表）。
- 基线来源：`F:\hse-sprint12\evidence\wp-b-migration\test_hse_sprint12_mig_v2_after.dump`（`HANDOFF-S13.txt` 在环境中不存在，WP-B 未交接 Sprint-13 修订）。
- Express 冒烟：端口 15832，PID `42352`，收尾已停止，端口监听数 0（`express-15832.pid` / `express-15832.out.log` / `express-15832.err.log`）。

## 2. 提交文件清单（8）

| 文件 | 类型 |
|---|---|
| `server/services/ruleEngine/deductionWriter.js` | 修改：applyExisting 抽取、23505 回查收敛、非唯一键错误上抛 |
| `server/services/assessmentScoringEngine.js` | 修改：addAutoDeduction 23505 → null |
| `server/services/assessmentEventService.js` | 修改：状态机 pending/applied/failed、processEventRow、retryPendingEvents、listEvents、fail-closed |
| `server/services/assessmentScheduler.js` | 修改：每日校验改走 retryPendingEvents |
| `server/services/ruleEngine/__tests__/deductionWriter.unit.test.js` | 修改：23505 竞态段 3 例 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | 新增：状态机/补偿/回读 7 例 |
| `server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql` | 新增候选迁移（EXTERNAL_APPROVAL_REQUIRED，需 WP-B 并入） |
| `server/sql/pending-approval/rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql` | 新增配对回滚 |

## 3. 实测结果摘要（DB 直读 + API 回读）

| 探针 | 日志 | 结果 |
|---|---|---|
| 幂等首扫/重跑 | `probe-consistency.log` | 首扫 scanned=2 assessed=1 affected=2，落 2 条生效扣分（emp3，source 2/3，suggested 1.00，pending，非传导）；二次重跑仍 2 条，无新增 |
| 并发 N=10 | `probe-concurrency.log` | 10 路全 ok/assessed=1/affected=2；并行后生效 2 行（source2 n=1、source3 n=1），重复业务键 0 |
| 撤销 revoke | `probe-recovery.log` §C | source2 软删 → 旧行 `is_deleted=TRUE`，生效 1 行，score_auto 98→99 |
| 复核拒绝 rejected | `probe-recovery.log` §D | source3 rejected，score_auto=100（不计入有效分），行保留留痕 |
| 关闭/恢复 reopen-close | `probe-recovery.log` §B | CLOSED / reopen CREATED 事件均 applied；source3 保持生效 |
| 类别上限钳制 | `probe-recovery.log` §E | cap=1，V4(source5) 被钳为 0、不落生效行；生效 pending 1 |
| 本人/非对象路径 | `probe-recovery.log` §A/§F | E001 本人落库；E002 非考核对象跳过 |
| 经理岗路径 | `probe-recovery.log` §F | source6 扣分行落 target2；重算失败 `relation "driver_three_violation" does not exist`，manager score_auto=null → EXTERNAL_BLOCKED |
| 补偿重放/重复事件 | `probe-compensation.log` | 第二次 `VIOLATION_CREATED:2` → duplicate-event；pending 999999 重放 applied，生效 2→2 无重复；listEvents 回读 4 条 applied |
| API 冒烟 | `probe-api-smoke.log` | 登录 200；deductions 2 条；targets 回读 worker 99/A、manager null |
| Jest 定向 | `jest-wp-c.log` | 4 套件 79 用例通过（eventService / deductionWriter / categoryCap / engine） |

## 4. 最终 DB 回读（`hse_assessment_deduction`）

| id | target_id | source_id | emp | suggested_score | review_status | is_deleted |
|---|---|---|---|---|---|---|
| 1 | 1 | 2 | 3 | 1.00 | pending | t |
| 2 | 1 | 3 | 3 | 1.00 | pending | f |
| 3 | 2 | 6 | 5 | 1.00 | pending | f |

对象：target1 emp3 保洁员 score_auto=99.00 / total=99.00 / grade A；target2 emp5 经理 score_auto=null（EXTERNAL_BLOCKED）。
事件日志：4 条 applied（CLOSED:3、CREATED:3、CREATED:2、CREATED:999999），retry_count=0。

## 5. 状态回执

| 项 | 状态 |
|---|---|
| 事件/月度业务唯一约束设计 + 隔离库建成 | PASS |
| 候选迁移 + 配对 rollback | PASS_WITH_GAPS（生产历史重复处置未在线演练） |
| 幂等 / 并发去重 / 撤销 / 拒绝 / 关闭恢复 / 上限钳制 / 本人路径 / 补偿重放 | PASS |
| 进程中断 mid-flight 重启补偿 | NOT_RUN（代码+单测就位，隔离 PG 不可停机） |
| DB 断连 fail-closed 与恢复 | NOT_RUN（非 23505 上抛由单测覆盖；断连恢复未在线演练） |
| 经理岗 driver 台账路径 | EXTERNAL_BLOCKED（`driver_three_violation / driver_monthly` 权威表缺失，不造表） |
| 单事务合并扣分写入与快照刷新 | NOT_RUN（残留窗口在线复现：经理行已落、快照 null） |

## 6. 外部阻断 / 待办

- 经理岗台账权威定义（`driver_three_violation / driver_monthly`，另 `hse_violator_name_resolution / hse_sanwei_excel / hse_safety_culture_monthly`）需独立需求来源；本线不造表。
- 候选迁移需 WP-B 并入有序候选链后方可生产执行。
- 未连 5432 / 腾讯云 / 生产库；未改 main / PR#7 / Sprint08–12 证据；未删历史数据。
