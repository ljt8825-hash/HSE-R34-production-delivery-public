# WP-B 持久化运行清单与异常中断恢复

## 1. 实现

新增 `server/scripts/lib/fix03-run-manifest.cjs`：

- **持久化运行清单**：每次运行生成唯一 `runTag`（`FIX03-E2E-<timestamp>-<random>`），原子写入 `run-manifests/<runTag>.json`（`schemaVersion=HSE-FIX03-ACCEPTANCE-FIX02-RUN-MANIFEST-1.0.0`），记录数据库连接身份配置、appid、员工/用户/OpenID 标识、每条记录的类型、ID 与归属证明字段、清理历史与状态（`active`/`cleaned`/`recovered`/`manual_review`）。
- **证明式清理 `cleanupRunStrict`**：在单个 `BEGIN/COMMIT` 事务内，对 employee、user、binding、hazard、patrol、attachment 逐条先按 ID + 归属证明（如手机号、openid、`client_request_id`、描述前缀、objectKey 等）匹配；匹配才删除，不匹配放入 `preservedUncertain` 并保留不删。outbox、versions、audit、login_attempts 只依据已证明的父记录清理。返回 `deleted/ownedCounts/skippedAbsent/preservedUncertain/manualReviewRequired/residual/ok`。
- **恢复 `recoverManifestFile`**：恢复前再次执行 `safety.validateTargetConfig` 与 `verifyDatabaseIdentity`；使用 `pg_try_advisory_lock(hashtext('FIX02-RECOVER:'+runTag))` 防并发；持锁后重读清单；已 `cleaned/recovered/manual_review` 则跳过；成功标 `recovered/cleaned`，归属证明不匹配标 `manual_review`，失败保持 `active` 并记录 `lastError`。
- **批量恢复 `recoverPendingManifests` + CLI** `server/scripts/fix03-recover-run-manifests.cjs --dir --tag --report`：扫描指定清单目录并恢复待处理项。
- **未证明清单拒绝**：`server/scripts/lib/fix03-test-safety.cjs` 的旧清理入口改为只调用严格实现；缺少 `records` 或 `database` 的旧版 ID-only 清单直接抛出 `TEST_CLEANUP_MANIFEST_UNPROVEN`，不执行任何 SQL。
- **E2E 集成**：`server/scripts/fix03-miniprogram-release-e2e.cjs` 在每次 seed/捕获后持久化证明条目，正常结束、异常与 SIGINT/SIGTERM/SIGHUP 均调用校验身份后的 `scopedCleanup`；修复了 DB-down 子服务固定等待 1.5s 的竞态，改为轮询 `waitReachable(30000)`，不改变断言标准。

## 2. 真实进程中断测试（Linux VM）

Windows 下 `child.kill('SIGINT'/'SIGTERM')` 由 TerminateProcess 直接终止进程，Node 信号处理器不会执行，不能作为真实 handler 证明（已实测确认）。因此真实 POSIX 信号验证在 Linux 云主机完成：Node v22.24.0、PostgreSQL 17.12、数据库 `test_hse_fix03_safety`；通过用户态临时 PostgreSQL 二进制与最小 fixture 表（10 类表，列名与实际一致，**不是完整迁移 schema**）运行原样传输的 `fix03-safety-cleanup-child.cjs`、`fix03-test-safety.cjs`、`fix03-run-manifest.cjs`；由独立 harness 在子进程 marker READY 后执行真实 `process.kill(child.pid, 'SIGINT'/'SIGTERM')`。

报告：`evidence/fix02-unix-signal-report.json`（SHA256 `c273a1fc1e6e3f247ebd14ad055d6a632e4e23213955dbdddbf57c62ccbc2261`）。

| 信号 | PID | handlerInvoked | 退出 | 清理前 10 类记录 | 清理后残留 | manifest | 结果 |
|---|---|---|---|---|---|---|---|
| SIGINT | 790 | true | code 0 / signal null | 各 1 | 全 0 | cleaned | PASS |
| SIGTERM | 798 | true | code 0 / signal null | 各 1 | 全 0 | cleaned | PASS |

## 3. Windows 本机异常退出/恢复测试（5/5 PASS）

脚本：`server/scripts/fix03-interruption-recovery-tests.cjs`；报告：`evidence/fix02-interruption-recovery-report.json`；日志：`logs/fix02-interruption-recovery.log`；exit 0，`allPass=true`。

| 用例 | 场景 | 结果 |
|---|---|---|
| forcedKillOrphanRecovery | 子进程被 `SIGKILL` 强制终止（exit signal SIGKILL），清单 active，10 类孤儿各 1；CLI 恢复 | PASS：processed=1 recovered=1，10 类残留全 0，manifest `recovered` |
| repeatedRecoveryIdempotent | 对已恢复清单再次恢复 | PASS：skipped，reason `status=recovered`，残留 0，exit 0 |
| cleanupFailureRollbackThenRecover | 在 `DELETE FROM public.hazards` 注入失败，事务回滚，清单保持 active；随后 CLI 恢复 | PASS：注入前后所有行计数不变，恢复后残留 0 |
| concurrentRecovery | 两个 CLI 并发恢复同一 tag | PASS：advisory lock 下 recoveredCount=1、skipped=1（`concurrent_recovery_lock_busy`），均 exit 0，残留 0 |
| ownershipProofMismatchPreserved | 修改 hazard 描述使归属证明不匹配 | PASS：`manualReviewRequired=true`，`preservedUncertain` 保留该 hazard，hazard 行保留 1 未删，manifest `manual_review`；人工核验后恢复为 0 |

IPC 主动调用清理函数已从 `fix03-test-db-safety-integration.cjs` 移除，该脚本报告只记录 `interruptionRecovery.delegatedTo=fix03-interruption-recovery-tests.cjs`、`ipcSimulationRemoved=true`，不再把 IPC 调用称为真实进程中断测试。

## 4. 强制终止/机器重启后的恢复方案

1. 排查阶段：运行 `node scripts/fix03-recover-run-manifests.cjs --dir <清单目录> --report <报告>`；默认清单目录由 `resolveManifestDir(serverDir)` 解析（可用 `FIX03_MANIFEST_DIR` 覆盖），E2E 实际位于 `F:\hse-preproduction-fix03\worktrees\run-manifests`，中断测试为独立临时目录。
2. 恢复程序先校验目标库连接配置与实时数据库身份（`current_database/inet_server_addr/inet_server_port/current_user/version`）；不符则拒绝。
3. 逐清单获取 advisory lock、重读状态，只删除记录 ID 与归属证明同时匹配的数据；无法证明归属的数据保留并标记 `manual_review`，不得自动删除。
4. 失败时保持 `active` 并记录 `lastError`，事务回滚；可重复执行，幂等跳过已处理清单。
5. 人工复核：查看报告 `preservedUncertain` 与 manifest 状态，确认归属后再人工处理或修正证明，不在恢复程序中放宽条件。
6. 说明：本机未实际断电/重启机器测试；“强杀后孤儿恢复”用 `SIGKILL` 子进程模拟，恢复路径与机器重启后相同。
