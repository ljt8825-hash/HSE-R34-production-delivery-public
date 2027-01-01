# WP-A：manual_review 误判成功修复（P0）

## 修复内容

1. `cleanupRunStrict` 返回 `ok = residualTotal===0 && !manualReviewRequired`，并新增 `residualZero` 独立字段。归属证明不匹配时保留原始数据、`manualReviewRequired=true`、`ok=false`。
2. `recoverManifestFile` 对 `manual_review` 终态（及持锁后重读的终态）返回 `skipped:true, ok:false, manualReviewRequired:true, status:'manual_review'`；首次进入人工复核时把清单持久化为 `manual_review`，写入 `manualReviewRequiredAt`、`manualReviewReason`、`lastCleanup` 与 history。
3. 新增总体状态 `OVERALL_STATUS`：
   - `all_auto_success`：全部自动恢复成功
   - `manual_review_required`：存在未解决人工复核（含部分成功 + 部分人工复核）
   - `recovery_failed`：存在恢复失败
   - `input_or_identity_error`：输入/清单/数据库身份异常
4. 汇总优先级：`input_or_identity_error` > `recovery_failed` > `manual_review_required` > `all_auto_success`。`allOk` 仅在 `all_auto_success` 时为 `true`。
5. CLI 退出码 `RECOVERY_EXIT_CODES`：
   - `0` 全部自动恢复成功
   - `1` 恢复失败
   - `2` 输入/清单/数据库身份异常
   - `3` 存在未解决 `manual_review`（含部分成功、部分人工复核）
6. `fix03-recover-run-manifests.cjs` 按报告的 `exitCode` 设置进程退出码；CLI 自身异常时写出 `overallStatus=input_or_identity_error, allOk:false, exitCode:2` 报告。
7. 未删除人工复核状态；未在归属证明不匹配时自动清理；人工复核保留 `preservedUncertain`、观测值与运行标识供追查。

## 验证证据

Windows 隔离 PG17 测试库 `test_hse_fix03_safety` @ `127.0.0.1:55433`：

- `ownershipProofMismatchPreserved`：首次恢复 CLI **exit 3**，`allOk=false`，`overallStatus=manual_review_required`，`result.ok=false`，`result.status=manual_review`；hazard 行保留 1，outbox/versions/audit 保留；人工修正归属后恢复 exit 0、残留全 0。
- `multiTaskPartialManualReview`：2 个任务中 1 自动恢复 + 1 人工复核，首次 CLI **exit 3**，`processed=2, recovered=1, manualReviewRequired=1, allOk=false`；第二次重复恢复仍 exit 3 且已 recovered 任务 `recoveredAt` 不被改写；加入损坏 sibling manifest 后 CLI **exit 2**（`inputErrors=1`），已 recovered 任务仍不重处理；最终人工解决后 exit 0、全 0 残留。
- `fix03-run-manifest-durability.unit.test.js`：覆盖 manual 存在时 allOk=false、退出码 3、多任务部分成功、skipped recovered+manual、recovery failure 优先、input error 优先、空目录 exit 0。

报告：`evidence/fix03-interruption-recovery-report.json`（11 cases，`allPass=true`）；日志：`logs/fix03-interruption-recovery.log`（exit 0）。
