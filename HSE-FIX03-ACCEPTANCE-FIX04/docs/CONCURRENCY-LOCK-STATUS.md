# P1 并发锁忙状态与退出码 4

## 状态区分

| 状态 | 结果字段 | 汇总计数 | 是否成功 |
|---|---|---|---|
| 本次自动恢复成功 | `skipped=false, ok=true, status=recovered` | `recovered` | 是 |
| 已处于 recovered 终态 | `skipped=true, terminal=true, ok=true, status=recovered` | `terminal` | 不重复处理；汇总 allOk=true |
| 已处于 manual_review 终态 | `skipped=true, terminal=true, ok=false, manualReviewRequired=true, status=manual_review` | `manualReviewRequired` | 否，exit 3 |
| 正由其他进程恢复（锁忙） | `skipped=true, terminal=false, lockBusy=true, retryable=true, ok=false, status=in_progress_other_process, reason=concurrent_recovery_lock_busy` | `lockBusy`（不计入 processed/recovered/terminal） | 否，exit 4 |
| 等待再次恢复（重试） | 同上，`retryable=true` | `lockBusy` | 否，exit 4；释放锁后重跑可恢复 |
| 需要人工复核 | `ok=false, manualReviewRequired=true, status=manual_review` | `manualReviewRequired` | 否，exit 3 |
| 恢复失败 | `skipped=false, ok=false, manualReviewRequired=false` | `failed` | 否，exit 1 |

`summarizeRecoveryResults` 的 `allOk` 仅在 `overallStatus === all_auto_success`（exit 0）时为 true；`lockBusy` 优先级高于 `all_auto_success`，低于 input error / failed / manual_review。

## 实测结果（`evidence/fix04-interruption-recovery.json`）

1. **Case 4c `allTasksLockBusyNotReportedAsSuccess`**（本轮新增）
   - runTag：`FIX03-E2E-1798795246419-e9525280`；测试父连接持有 `pg_advisory_lock(hashtext('FIX02-RECOVER:'+runTag))` 后运行 CLI。
   - 锁忙 CLI：`busyExitCode=4`，`busySummary={allOk:false, overallStatus:lock_busy_retry_required, exitCode:4, recovered:0, lockBusy:1, processed:0}`；结果项 `skipped=true, terminal=false, lockBusy=true, retryable=true, ok=false`。
   - 锁忙期间所有测试行保留（employee/user/binding/hazard/attachment/patrol/outbox/versions/audit/login 各 1），manifest 仍 `active`。
   - 释放锁后重跑：`retryExitCode=0`、`retrySummary={allOk:true, overallStatus:all_auto_success, recovered:1, lockBusy:0}`，所有行清空。
   - 判定：**PASS** — 全部任务因锁忙未实际恢复时，不再作为 skipped 成功处理，也不再让用户误以为已自动恢复。

2. **Case 4 `concurrentRecovery`**（两个进程同时恢复同一 runTag）
   - 一个进程 `exitA=0/allOk=true/recovered=1/lockBusy=0`；另一个 `exitB=4/allOk=false/overallStatus=lock_busy_retry_required/recovered=0/lockBusy=1`。
   - 最终总 recovered=1，数据库行全部清空，manifest 为 recovered，无重复删除错误。
   - 判定：**PASS**。

3. **Case 5 `concurrentDifferentTasksNoCrossDeletion`**
   - runTag A/B 两个并发恢复各 `exitA=exitB=0`，两任务各自全表残留为 0；旁观任务 C 的数据恢复前各 1 行、manifest 仍 active，A/B 清理后 C 数据仍各 1 行（仅 C 自己恢复时清理，exit 0）。
   - 判定：**PASS** — 按 runTag advisory lock 与逐行归属证明不跨任务误删。

4. **Case 2 `repeatedRecoveryIdempotent`**
   - 已 recovered 清单再次运行：`exitCode=0`、`allOk=true`、结果 `skipped=true, terminal=true, ok=true, reason=status=recovered`；残留全 0，不重复处理。

5. **多任务部分 manual_review**：见 `MANUAL-REVIEW-RESULTS.md`，已成功任务不被重复处理，整体仍因 manual 返回 exit 3；有损坏清单时 exit 2。

## 原始日志位置

`logs/fix04-interruption-recovery.log`、`logs/fix04-interruption-recovery.exit.txt`（EXIT_CODE=0）。
