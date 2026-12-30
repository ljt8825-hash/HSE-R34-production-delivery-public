# FIX01 WP-B · 实测回执与证据索引（RECEIPT）

> 任务：HSE-SPRINT13-FIX01-WP-B-ASSESSMENT（三违自动考核失败补偿与一致性修复）
> 分支：`fix01/wp-b-assessment`；HEAD `57f633c2c622a6ec1d05474481264f1210a04107`；tree `848cc42bc8c6189379f643c534c962ceea9a7c18`；parent `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（Sprint-13 候选基线）。未 push、未上传、未合并、未改 main / PR#7。

## 1. 环境

- 隔离 PG：`127.0.0.1:55432`（PG17.10，user=postgres，trust）；实测库 `test_hse_fix01_assess`。
- 基线模板：`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`；依次应用 Sprint-12 漂移 01/02 → Sprint-13 去重 → FIX01 补偿候选。
- 未连接 5432 / 腾讯云 / 生产；未启动 Express；未占用 15841。

## 2. 提交文件清单（4）

| 文件 | 类型 |
|---|---|
| `server/services/assessmentEventService.js` | 修改：失败回写改 make_interval；事务化领取 FOR UPDATE SKIP LOCKED + processing；metricSourceFor 去漂移；stale 收敛 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | 修改：状态机 / 幂等 / 领取事务 / ROLLBACK / stale 单用例 |
| `server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql` | 新增候选迁移：claimed_at 列 + (status,claimed_at) 索引 |
| `server/sql/pending-approval/rollback/20261230_fix01_assessment_event_compensation_rollback.sql` | 配对回滚 |

未改动：`20261229_sprint13_assessment_deduction_dedup.sql` 及其 rollback（归属 WP-C）；未改 t3 审计 JSON。

## 3. 真实库探针结果

| 探针 | 日志 | exit | 关键结果 |
|---|---|---|---|
| 幂等 / 并发领取 | `wp-b-probe-happy.log` | 0 | 首扫 1 条生效扣分；重复 consume duplicate；4 路并行 replayed=4 / failures=0；补偿后生效扣分仍 1 |
| 失败回写 / 退避 / 收敛 | `wp-b-probe-failure.log` | 0 | 旧表达式 42883 复现；新表达式落 failed/error/retry_count/next_retry_at；过期 failed→applied；未来 failed 不领取；stale processing→applied |
| 断连 fail-closed | `wp-b-probe-disconnect.log` | 0 | consume / 补偿入口均抛 ECONNREFUSED，不静默放行 |

## 4. 单测（Jest，mock DB）

| 套件 | 日志 | 结果 |
|---|---|---|
| assessmentEventService | `wp-b-jest.log` | 9 passed / 9，exit 0 |
| scheduler / scoringEngine.fill / deductionWriter / engine / categoryCap / violationAdapter | `wp-b-jest-other.log` | 6 suites, 103 passed，exit 0 |

合计 7 suites, 112 tests passed；未跑全量 Jest。

## 5. 状态摘要

| 项 | 状态 |
|---|---|
| 失败回写 SQL 合法性 / 落库 | PASS |
| 失败事件重试次数 / 错误 / 退避时间落库 | PASS |
| 过期 failed 补偿收敛 | PASS |
| 重复事件 / 重复重放不双扣 | PASS |
| 并发领取不重复消费 | PASS |
| 23505 收敛为幂等 | PASS（既有逻辑 + 单测） |
| 断连 fail-closed | PASS |
| processing 残留 stale 收敛 | PASS_WITH_GAPS（未做整进程 SIGKILL 重启演练） |
| 扣分+快照+事件状态单事务 | NOT_RUN |
| 断连自动重连恢复 | NOT_RUN |
| 事件侧 legacy CLOSED/UNCLOSED 撤销链 | NOT_RUN |
| 引擎真实抛错触发的服务级失败→补偿收敛 E2E | NOT_RUN（回写 SQL 真实库已验证，编排单测覆盖） |
| 经理岗 driver 台账 | EXTERNAL_BLOCKED |
| 全量 Jest / 生产准入 / 外部真实环境 | NOT_RUN |

## 6. 收尾

- 工作树 `git status --porcelain` 干净；无本轮遗留服务进程；15841 / 55999 无监听。
- 隔离库 `test_hse_fix01_assess` 为本线自建，含探针残留事件行；未 DROP 其他 WP 库。
