# WP-C：针对性回归与独立测试结果

## 环境

- Windows 11 专业版 10.0.26300；Node.js v22.23.2；npm 10.9.8；本地隔离 PostgreSQL 17.10 @ `127.0.0.1:55433`（白名单测试库 `test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`）；依赖：`pg`、`jest 30.4.2`（仓库既有依赖），未新增依赖。
- Linux 云主机（真实 POSIX 信号/目录 fsync）：Node.js v22.24.0；PostgreSQL 17.12（用户态临时二进制）；`pg 8.23.1`；数据库 `test_hse_fix03_safety` @ `127.0.0.1:55433`，最小 10 类 fixture schema（非完整迁移 schema），仅用于信号/fsync 针对性测试。
- 未连接生产数据库；未使用真实生产账号或凭据；测试数据均使用唯一 runTag/命名空间，测试后清理并报告残留（见各报告）。

## 原始日志与退出码

全部原始日志位于 `logs/`，原始报告位于 `evidence/`，退出码文件为 `logs/*.exit.txt`。

| 测试 | 结果 | 退出码 | 原始日志 / 报告 |
|---|---|---|---|
| 全量 Jest | **176 suites / 2860 tests PASS**，0 failed，0 skipped，232.9s | **0** | `logs/fix03-full-jest.log`、`logs/fix03-full-jest.exit.txt` |
| 定向 Jest（安全+清单持久性+PK） | 3 suites / 41 tests PASS | 0 | `logs/fix03-jest-targeted-unit.log`、`logs/fix03-jest-targeted-unit.exit.txt` |
| 数据库身份拒绝集成测试 | 6/6 reject PASS，allPass=true，beforeWrite=true，表计数不变 | 0 | `logs/fix03-db-safety-integration.log`、`evidence/fix03-db-safety-integration-report.json` |
| 结构指纹破坏性测试 | 9/9 PASS（缺失列、类型、nullable、唯一索引被普通索引替换、额外表、额外主键、额外列、额外 CHECK、额外表达式索引） | 0 | `logs/fix03-fingerprint-destructive.log`、`evidence/fix03-fingerprint-destructive-report.json` |
| 结构指纹 `--status` 只读（fresh 库） | ok=true，fingerprintVersion 2.0.0，确认只读事务 | 0 | `logs/fix03-fingerprint-status.log`、`logs/fix03-fingerprint-status.exit.txt` |
| 异常中断/恢复集成（Windows） | 11/11 cases PASS，allPass=true | 0 | `logs/fix03-interruption-recovery.log`、`evidence/fix03-interruption-recovery-report.json` |
| 小程序发布 E2E | 36/36 PASS，0 fail；cleanup ok=true、residual 全 0、manualReviewRequired=false、discovered=0 | 0 | `logs/fix03-miniprogram-release-e2e.log`、`evidence/fix03-miniprogram-release-e2e-report.json` |
| Worker HTTP Mock E2E | 16/16 checks PASS，`FIX02_HTTP_E2E_ALL_PASS=true` | 0 | `logs/fix03-worker-http-mock-e2e.log`、`evidence/fix03-worker-http-mock-e2e-report.json` |
| 真实 SIGINT/SIGTERM（Linux VM） | 2/2 PASS（SIGINT、SIGTERM） | 0 | `evidence/fix03-unix-signal-report.json`、`logs/fix03-linux-unix-signal.exit.txt` |
| Linux 真实目录 fsync（Linux VM） | allPass=true，二次 fsync 目录成功，无临时文件残留 | 0 | `evidence/fix03-linux-durability-report.json`、`logs/fix03-linux-durability.exit.txt` |
| 真实微信编译/真机、真实飞书租户联调 | **NOT_RUN / EXTERNAL_BLOCKED** | N/A | 缺外部授权资源，不伪造 |
| 真实断电/机器重启持久性 | **NOT_RUN / UNVERIFIED** | N/A | 当前测试环境无法证明，明确不标 PASS |
| 生产数据库/生产迁移/生产部署验证 | **PROHIBITED / NOT_RUN** | N/A | 本轮严格禁止 |

## 异常中断/恢复 11 个用例（Windows，allPass=true）

1. `forcedKillOrphanRecovery`：子进程 `SIGKILL`，清单 active，10 类孤儿各 1；CLI 恢复 exit 0，残留全 0。
2. `repeatedRecoveryIdempotent`：已恢复清单重复恢复 skipped，残留 0，exit 0。
3. `cleanupFailureRollbackThenRecover`：注入 `DELETE` 失败事务回滚，行数和清单不变；随后恢复 exit 0，残留全 0。
4. `concurrentRecovery`：并发同一 tag，recovered=1 / skipped lock busy=1，均 exit 0，残留 0。
5. `concurrentDifferentTasksNoCrossDeletion`：并发 A/B 不跨删；旁观任务保持 active 与 10 类各 1，随后自行恢复清理。
6. `ownershipProofMismatchPreserved`：**CLI exit 3**，`allOk=false`，`manual_review_required`，hazard 保留 1；人工修正后 exit 0、全 0。
7. `multiTaskPartialManualReview`：部分成功+人工复核 **exit 3**；重复恢复不重处理 recovered；损坏 sibling 后 **exit 2** 且 recovered 任务不被改写；最终 exit 0。
8. `crashBeforeCommitWalAbsentRows`：预写清单后退出 **code 86**，DB 无行；恢复 skippedAbsent，不误删，exit 0。
9. `crashAfterCommitBeforeFinalManifestRecovered`：COMMIT 后退出 **code 87**，DB 10 类各 1，清单 pending_commit；恢复全清，exit 0。
10. `committedRowsMissingManifestIdsDiscoveredByProof`：清除清单 records 模拟 COMMIT 后清单未记 ID/丢失；discovery 发现 6 类并全清，exit 0。
11. `malformedManifestAndInvalidDbFailClosed`：非法 JSON、缺字段清单、非法 DB 名共 3 个输入，**exit 2**，errorCodes `MANIFEST_JSON_INVALID,MANIFEST_SCHEMA_INVALID,TEST_DB_NAME_REJECTED`，DB 总行数不变、输入文件不变。

## 未执行项及原因

- 未执行任何生产写入/迁移/部署/启动/重启（安全边界禁止）。
- 未执行真实微信、真实飞书联调（缺授权资源，见 WP-D）。
- 未执行真实掉电/重启（环境无法提供，且不得虚报）。
- 未执行 Vben PC 构建/UI 自动化、微信 tsc typing 修复（非本轮 P0，沿用 FIX02 P2 未关闭项）。
