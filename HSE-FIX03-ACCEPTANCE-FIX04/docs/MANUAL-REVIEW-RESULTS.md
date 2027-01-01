# manual_review 结果汇总

证据：`evidence/fix04-ownership-proof.json`、`evidence/fix04-interruption-recovery.json`、`logs/fix04-ownership-proof.log`、`logs/fix04-interruption-recovery.log`。

## 退出码定义（`RECOVERY_EXIT_CODES`）

| overallStatus | 退出码 | 含义 |
|---|---:|---|
| `all_auto_success` | 0 | 全部任务自动恢复成功，或已处于 recovered 终态 |
| `recovery_failed` | 1 | 存在实际恢复失败（非 manual_review/非输入错误） |
| `input_or_identity_error` | 2 | 清单损坏/结构非法/DB 身份校验失败等输入或身份错误 |
| `manual_review_required` | 3 | 存在需人工复核的保留数据（`preservedUncertain`） |
| `lock_busy_retry_required` | 4 | 任务正由其他进程恢复，需重试，不能报告为成功 |

优先级：input error > failed > manual_review > lock busy > all_auto_success。

## FIX04 反例套件中的 manual_review

6/6 场景均：`recoveryExitCode=3`、`summary.allOk=false`、`summary.overallStatus=manual_review_required`、`summary.manualReviewRequired=1`、`summary.recovered=0`、`summary.failed=0`。

逐场景 `preservedUncertain` 数量/关键对象：

| 场景 | manual_review | 保留对象 |
|---|---|---|
| P0_1 巡检 | 1 个任务 | patrol 71、72 |
| P0_2 附件 | 1 个任务 | attachment 74、75、76；FK-safe user 72、employee 77 |
| P0_3 login | 1 个任务 | loginAttempt 73、74 |
| P0_4 跨配对 | 1 个任务 | employee 80、user 75 |
| P0_5 依赖行 | 1 个任务 | outbox 76、outbox 75、version 70、audit 72、hazard 70 |
| 旧 FIX03 清单 | 1 个任务 | loginAttempt 78、outbox 77、version 71、hazard 71、audit 73 |

## 中断恢复套件中的 manual_review

- `ownershipProofMismatchPreserved`：`recoveryExitCode=3`，`recoverySummary={processed:1, recovered:0, manualReviewRequired:1, failed:0, allOk:false, overallStatus:manual_review_required, exitCode:3}`；`result.ok=false`、`result.status=manual_review`；首次恢复后 DB 仍保留 hazard/outbox/version/audit 各 1 行；`preservedUncertain` 列出 4 行（hazard 79、outbox 85、version 79、audit 81）。只有执行显式人工修复（测试中修复数据归属标记）后再次恢复才 `manualReviewResolutionExitCode=0` 并清空。
- `multiTaskPartialManualReview`：2 个任务，一个正常 recovered、一个 manual_review；第一次 `exitCodeFirst=3`、`allOk=false`、`recovered=1`、`manualReviewRequired=1`；第二次 `processed=0`、`skipped=2`，已 recovered 的任务不再重复处理（`okManifestUntouchedOnSecondRun=true`），但仍因 manual 任务返回 exit 3。加入损坏兄弟清单后 `exitCodeWithCorruptSibling=2`（输入错误优先），已成功任务仍不被重复处理。人工解决 manual 后 `finalResolutionExitCode=0`，全表残留为 0。
- `malformedManifestAndInvalidDbFailClosed`：损坏/截断/字段缺失清单返回 `exitCode=2`、`overallStatus=input_or_identity_error`、`inputErrors=3`、不执行清理。

## 结论

- 任何存在未解决 `manual_review` 的恢复任务：`allOk` 必为 `false`，CLI 必返回非零退出码（3，若同时有输入错误则 2）。
- `manual_review` 状态不被删除、不被改写为 `recovered`；`terminalResult` 对 `manual_review` 终态也返回 `ok=false, manualReviewRequired=true`。
- 已成功恢复的终态任务不会因其他任务 manual_review/失败/损坏而被再次清理。
