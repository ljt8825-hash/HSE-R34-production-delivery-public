# 测试、原始日志、退出码与未执行项

所有代码测试在隔离 worktree `F:\hse-preproduction-fix03\worktrees\code-fix04` 执行；数据库测试仅连接本机隔离库 `test_hse_fix03_safety` / `test_hse_fix03_e2e`（`127.0.0.1:55433`），未连接生产 PostgreSQL，未使用生产账号/凭据。测试数据使用唯一 runTag，结束后精确清理。

## 环境版本

| 项 | 值 |
|---|---|
| OS | Microsoft Windows 11 专业版 10.0.26300（Build 26300）；Linux 探针 VM 内核见报告 hostname |
| Node.js | Windows `v22.23.2`；Linux VM `v22.24.0` |
| PostgreSQL | `PostgreSQL 17.10 on x86_64-windows`（隔离实例 `127.0.0.1:55433`） |
| npm 直接依赖版本（server/package.json） | `pg ^8.22.0`、`express ^4.19.2`、`jest ^30.4.2`、`supertest ^7.2.2`；dependencies 21 项 / devDependencies 13 项，未新增依赖 |
| 测试库 | `test_hse_fix03_safety`、`test_hse_fix03_e2e` |

## 测试命令与结果

| # | 测试 | 命令（均在 `server` 目录执行，除特别说明） | 套件/用例 | 通过 | 失败 | 跳过 | 实际退出码 | 原始日志 / 退出码文件 |
|---|---|---|---|---:|---:|---:|---:|---|
| 1 | FIX04 定向单元测试 | `node node_modules\jest\bin\jest.js __tests__/fix03-run-manifest-durability.unit.test.js __tests__/fix03-test-db-safety.unit.test.js --runInBand --ci` | 2 suites / 43 tests（durability 28 + safety 15） | 43 | 0 | 0 | 0 | `logs/fix04-targeted-unit.log`、`logs/fix04-targeted-unit.exit.txt` |
| 2 | FIX04 归属证明反例套件 | `node scripts\fix04-ownership-proof-tests.cjs --report F:\hse-preproduction-fix03\evidence\fix04-ownership-proof.json --tmp F:\hse-preproduction-fix03\tmp\fix04-ownership` | 6 cases | 6 | 0 | 0 | 0 | `logs/fix04-ownership-proof.log`、`logs/fix04-ownership-proof.exit.txt`；报告 `evidence/fix04-ownership-proof.json` |
| 3 | 异常中断/恢复集成测试 | `node scripts\fix03-interruption-recovery-tests.cjs --report F:\hse-preproduction-fix03\evidence\fix04-interruption-recovery.json --tmp F:\hse-preproduction-fix03\tmp\fix04-recovery` | 12 cases | 12 | 0 | 0 | 0 | `logs/fix04-interruption-recovery.log`、`logs/fix04-interruption-recovery.exit.txt`；报告 `evidence/fix04-interruption-recovery.json` |
| 4 | 小程序发布 E2E（本地 HTTP + 隔离 PG） | `$env:PYTHON_PATH='python'; node scripts\fix03-miniprogram-release-e2e.cjs --report F:\hse-preproduction-fix03\evidence\fix04-miniprogram-e2e.json` | 36 checks | 36 | 0 | 0 | 0 | `logs/fix04-miniprogram-e2e.log`、`logs/fix04-miniprogram-e2e.exit.txt`；报告 `evidence/fix04-miniprogram-e2e.json` |
| 5 | T3 静态审计定向回归 | `node node_modules\jest\bin\jest.js __tests__/wps-reverse-write-hard-ban.unit.test.js __tests__/r04-t3-schema-compat-audit.unit.test.js --runInBand --ci` | 2 suites / 67 tests | 67 | 0 | 0 | 0 | `logs/fix04-targeted-t3.log`、`logs/fix04-targeted-t3.exit.txt` |
| 6 | 全量 Jest | `node node_modules\jest\bin\jest.js --runInBand --ci` | 176 suites / 2866 tests | 2866 | 0 | 0 | 0 | `logs/fix04-full-jest.log`（697,120 bytes）、`logs/fix04-full-jest.exit.txt`、`evidence/fix04-full-jest-exit.txt` |
| 7 | T3 audit 数据重生成 | `node scripts\audit-t3-schema-compat.cjs --out db\audit\t3-schema-compat-audit.json` | 生成 `occurrences=3718` | — | — | — | 0 | `logs/fix04-t3-audit-regen.log` |
| 8 | 目录 fsync 能力探针 | Windows 本地真实文件系统；Linux VM `/tmp/fix04-fsync/probe.cjs` | 1 + 1 | 2 | 0 | 0 | 探针退出 0 | `evidence/fix04-windows-fsync-capability.json`、`evidence/fix04-linux-fsync-capability.json` |

### 全量 Jest 首轮失败与修复说明（透明记录）

- 全量 Jest 首轮在新增脚本/修改代码后运行，结果 `EXIT=1`：2 suites failed / 174 passed，3 tests failed / 2863 passed / 2866 total。失败仅为 T3 静态审计 JSON 基线漂移（`wps-reverse-write-hard-ban.unit.test.js`、`r04-t3-schema-compat-audit.unit.test.js`，因新增脚本和行号变化导致 occurrences/scannedJsFiles 变化）。
- 随后用当前提交源码重生成 `server/db/audit/t3-schema-compat-audit.json`，定向重跑这两套 67 tests PASS（表格 #5），最终全量重跑 176 suites / 2866 tests 全部 PASS、exit 0（表格 #6）。
- 首轮失败日志已被最终全量日志文件覆盖，未单独保留；此事实不被隐瞒。
- 全量 Jest 会改写无关文件 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`；提交前已 `git checkout --` 回退，本轮代码提交未包含该文件。

## 异常中断恢复 12 个场景（全部 PASS）

`forcedKillOrphanRecovery`、`repeatedRecoveryIdempotent`、`cleanupFailureRollbackThenRecover`、`concurrentRecovery`、`allTasksLockBusyNotReportedAsSuccess`、`concurrentDifferentTasksNoCrossDeletion`、`ownershipProofMismatchPreserved`、`multiTaskPartialManualReview`、`crashBeforeCommitWalAbsentRows`、`crashAfterCommitBeforeFinalManifestRecovered`、`committedRowsMissingManifestIdsDiscoveredByProof`、`malformedManifestAndInvalidDbFailClosed`。

关键结果：`allPass=true`；manual=exit 3；损坏清单/非法 DB=exit 2；提交前崩溃走 WAL absent rows 恢复 exit 0；提交后崩溃/已提交但 manifest 缺 ID 由证明发现补偿恢复 exit 0；并发锁忙 exit 4 且重试 exit 0；不同任务不跨删；重复恢复跳过终态。

## E2E 关键结果

`summary={total:36,passed:36,failed:0}`；run `FIX03-E2E-1798795266288-7a2dd42f`；`loginAttemptsCaptured=4`；cleanup `ok=true, manualReviewRequired=false, residualZero=true`，deleted：outbox 9、versions 11、hazardAudit 7、hazards 2、patrols 1、attachments 1、bindings 4、loginAttempts 4、users 5、employees 5；残留全 0；`manifestDurability` 为 Windows unsupported（见 fsync 报告）。

## 未执行项目及原因

- 真实断电/机器重启恢复演练：本轮无物理断电/重启隔离环境，标记 NOT_RUN。
- 真实微信登录/真实 AppID 授权联调：需项目所有者提供授权测试资源，本轮未提供，未执行。
- 真实飞书租户/多维表格同步联调：需外部授权与测试租户，本轮未执行。
- FIX03 的指纹只读、Outbox HTTP Mock、Worker HTTP Mock、Unix SIGINT/SIGTERM、备份恢复等既有套件：本轮任务书未要求重跑，未执行；本轮未改动对应生产业务逻辑，不将 FIX03 结果冒充 FIX04 新实测（本轮原始证据包仅包含 FIX04 报告与日志）。
- 生产 PostgreSQL 兼容性/迁移/生产部署/备份恢复：禁止连接生产，需生产授权，未执行。
- 完整 Jest 耗时约 175s，一次完整运行完成，未分组、未跳过。

## 约束遵守

未使用生产数据库；未使用真实生产账号/凭据；测试数据均唯一 runTag；报告显示测试脚本精确清理测试行（未报告清理失败）；未删除安全校验/归属验证；未将未执行测试标为 PASS。
