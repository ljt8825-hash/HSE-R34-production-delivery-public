# WP-C 回归测试范围与结果

环境：Windows 本机；Node.js v22.23.2；本地隔离 PostgreSQL 17.10，`127.0.0.1:55433`，数据目录 `C:\hse-fix03-pgdata`；测试库 `test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`（均属于 `server/scripts/lib/fix03-test-safety.cjs` 白名单/测试目标校验范围，本次未连接生产 PG、生产飞书、真实微信）。另在 Linux 云主机（Node v22.24.0、PostgreSQL 17.12、最小 fixture schema）执行真实 POSIX SIGINT/SIGTERM 测试，报告见 WP-B。

## 1. 测试清单

| 编号 | 测试 | 范围/断言 | 结果 | 退出码 | 原始日志/报告 |
|---|---|---|---|---|---|
| R1 | 全量 Jest | `node node_modules/jest/bin/jest.js --runInBand --ci --json`，全仓单测/集成套件 | 175 suites / 2839 tests PASS，0 failed，154.7s | 0 | `logs/fix02-jest-full.log`、`logs/fix02-jest-full-results.json`、`logs/fix02-jest-full.exit.txt` |
| R2 | 新增单测 | `fix02-schema-fingerprint-pk.unit.test.js`（额外/缺失/变更主键、兼容映射、MANUAL_BLOCK）与 `fix03-test-db-safety.unit.test.js`（legacy manifest 拒绝零 SQL、证明不匹配保留） | 2 suites / 20 tests PASS | 0 | `logs/fix02-jest-new-unit.log` |
| R3 | T3 静态审计回归 | 代码变更后重生成 `server/db/audit/t3-schema-compat-audit.json`；`r04-t3-schema-compat-audit.unit.test.js` 与 `wps-reverse-write-hard-ban.unit.test.js` | 2 suites / 67 tests PASS | 0 | `logs/fix02-regenerate-t3-audit.log`、`logs/fix02-jest-t3-targeted.log` |
| R4 | 结构指纹破坏性测试 | 9 个破坏用例（缺失/类型/nullable/唯一索引降级/额外表/额外主键/额外列/额外 CHECK/额外表达式索引）；status 只读且对象/数据摘要不变 | 9/9 PASS，allPass=true | 0 | `logs/fix02-fingerprint-destructive.log`、`evidence/fix02-fingerprint-destructive-report.json` |
| R5 | 结构指纹 status | fresh 库通过；含历史额外表旧库 fail-closed；迁移 status 只读 | fresh ok=true；旧库 exit 1（预期拒绝并命中 extraTables+extraPrimaryKeys）；迁移 status readOnly=true | 0 / 1（预期拒绝）/ 0 | `logs/fix02-fingerprint-status-fresh.log`、`logs/fix02-fingerprint-status-legacy-extra.log`、`logs/fix02-migration-status-readonly.log` |
| R6 | 数据库身份拒绝测试 | 非白名单库、生产库名、远程主机、错误端口、连接身份不匹配、固定命名空间占用；均在任何写操作前退出且各表计数不变 | 6/6 PASS，allPass=true | 0 | `logs/fix02-test-db-safety-integration.log`、`evidence/fix02-test-db-safety-integration-report.json` |
| R7 | 异常退出残留恢复 | 强杀 SIGKILL 孤儿恢复、重复恢复幂等、清理失败回滚后恢复、并发恢复 advisory lock、归属证明不匹配保留 | 5/5 PASS，allPass=true | 0 | `logs/fix02-interruption-recovery.log`、`evidence/fix02-interruption-recovery-report.json` |
| R8 | 真实 SIGINT/SIGTERM 子进程清理 | Linux 真实 OS 信号、真实 PG17.12、真实 SQL、handler 内校验身份并清理；10 类记录清理前后 | SIGINT/SIGTERM 均 PASS，handlerInvoked=true，残留全 0，manifest cleaned | 0 | `evidence/fix02-unix-signal-report.json` |
| R9 | 小程序发布 E2E | Express + PG 真实链路、微信员工绑定、隐患提交/指派/整改/复核/关闭、附件、Outbox、PC 状态一致性、DB-down fail-closed、安全清理 | 36/36 PASS；cleanup ok=true，residual 全 0，manifest cleaned | 0 | `logs/fix02-miniprogram-release-e2e.log`、`evidence/fix02-miniprogram-release-e2e-report.json` |
| R10 | Worker HTTP Mock E2E | 本地 HTTP Mock 飞书接口：成功/重复消费/连接重置达到最大次数死信/死信重放/崩溃重启回收租约，Outbox 状态一致 | 16/16 PASS，FIX02_HTTP_E2E_ALL_PASS=true | 0 | `logs/fix02-outbox-http-e2e.log`、`evidence/fix02-outbox-http-e2e-report.json` |
| R11 | 小程序 tsc --noEmit | 沿用 FIX01 结果：项目 TS 0 错；vendored 微信声明 1 条错误 | 2（如实保留） | 2 | FIX01 包 `logs/fix00-miniprogram-tsc.log` |
| R12 | 真实微信编译/真机、真实飞书联调 | 缺授权资源，未伪造 | NOT_RUN / EXTERNAL_BLOCKED | N/A | WP-D 清单 |

## 2. 本轮 E2E 修复说明

`fix03-miniprogram-release-e2e.cjs` 中 DB-down 子服务启动原先固定等待 1500ms，本机实测服务约 1.5–3s 才监听，导致业务请求得到 `status:0` 而非后端 fail-closed 响应。已改为 `waitReachable(DOWN_PORT, 30000)` 轮询 `/api/health` 直至端口可连接，再发送同一业务请求；断言标准（不得假成功、必须 fail-closed）未放宽。重跑 36/36 PASS。

## 3. 边界与未执行项

- 全量 Jest 使用本地隔离测试库；Worker 为 HTTP Mock，不代表真实飞书通过；本地 E2E 不代表生产验证。
- 未执行 Vben PC 构建/UI 自动化、真实微信开发者工具编译/真机、真实飞书测试租户联调、生产数据库审计/迁移/部署。
- 未在 Windows 以 TerminateProcess 冒充 POSIX 信号 handler 验证；真实 SIGINT/SIGTERM 证明来自 Linux VM，且其 schema 为最小 fixture 而非完整迁移，文档已如实披露。
