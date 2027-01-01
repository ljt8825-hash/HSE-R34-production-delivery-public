# 测试结果、数据库身份与原始退出码

## 环境

- Windows 本机：Node.js v22.23.2；本地隔离 PostgreSQL 17.10（`127.0.0.1:55433`，数据目录 `C:\hse-fix03-pgdata`）；测试库 `test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`；迁移测试 `DB_NAME/MIGRATION_DB_NAME=test_hse_fix03_fp`。
- 所有写操作仅针对上述白名单隔离测试库；未连接生产 PG/飞书/微信。全量 Jest 前校验测试库目标身份，测试库配置为 `DB_HOST=127.0.0.1 DB_PORT=55433 DB_USER=postgres`，E2E 需 `PYTHON_PATH=python`。
- Linux 云主机（真实信号测试）：Node v22.24.0、PostgreSQL 17.12（用户态临时二进制）、数据库 `test_hse_fix03_safety`、最小 fixture schema（10 类表，列名与实际一致，非完整迁移 schema），详见 WP-B。

## 结果与退出码

| 测试 | 结果 | 退出码 | 原始日志/报告 |
|---|---|---|---|
| 全量 Jest | **175 suites / 2839 tests PASS**，0 failed，0 pending，154.7s | **0** | `logs/fix02-jest-full.log`、`logs/fix02-jest-full-results.json`、`logs/fix02-jest-full.exit.txt` |
| 新增安全/PK 单测 | 2 suites / 20 tests PASS | 0 | `logs/fix02-jest-new-unit.log` |
| T3 静态审计定向回归 | 2 suites / 67 tests PASS | 0 | `logs/fix02-jest-t3-targeted.log`、`logs/fix02-regenerate-t3-audit.log` |
| 结构指纹破坏性测试 | 9/9 PASS（含 extra_primary_key），allPass=true | 0 | `logs/fix02-fingerprint-destructive.log`、`evidence/fix02-fingerprint-destructive-report.json` |
| 结构指纹 status：fresh 库 | ok=true，totalIssues=0，指纹 c6fe4bf... | 0 | `logs/fix02-fingerprint-status-fresh.log` |
| 结构指纹 status：旧 E2E 库（含历史额外表） | fail-closed，extraTables=[hse_material_price]，extraPrimaryKeys 命中 | 1（预期拒绝） | `logs/fix02-fingerprint-status-legacy-extra.log` |
| 迁移 `--status` 只读 | readOnly=true，transactionReadOnlySetting=on，structuralCheck.ok=true | 0 | `logs/fix02-migration-status-readonly.log` |
| 数据库身份拒绝测试 | 6/6 PASS，allPass=true，每项 beforeWrite=true 且表计数不变 | 0 | `logs/fix02-test-db-safety-integration.log`、`evidence/fix02-test-db-safety-integration-report.json` |
| 异常退出/恢复测试（Windows） | 5/5 PASS，allPass=true | 0 | `logs/fix02-interruption-recovery.log`、`evidence/fix02-interruption-recovery-report.json` |
| 真实 SIGINT/SIGTERM（Linux VM） | SIGINT/SIGTERM 均 PASS，handlerInvoked=true，残留全 0，manifest cleaned | 0 | `evidence/fix02-unix-signal-report.json` |
| 小程序发布 E2E | 36/36 PASS；cleanup ok=true，residual 全 0，manifest cleaned | 0 | `logs/fix02-miniprogram-release-e2e.log`、`evidence/fix02-miniprogram-release-e2e-report.json` |
| Worker HTTP Mock E2E | 16/16 PASS，FIX02_HTTP_E2E_ALL_PASS=true | 0 | `logs/fix02-outbox-http-e2e.log`、`evidence/fix02-outbox-http-e2e-report.json` |
| 小程序 tsc --noEmit | 沿用 FIX01：TS 0 错，vendored 微信声明 1 错 | 2（如实保留） | FIX01 包 `logs/fix00-miniprogram-tsc.log` |
| 真实微信编译/真机、真实飞书联调 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺 WP-D 所列授权资源 |

## 说明

- 首次全量 Jest 因本轮改动导致 T3 SQL 静态审计 JSON 漂移出现 2 suites / 3 tests 失败；已用 `node server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json` 重生成审计 JSON，定向回归 67/67 PASS 后重跑全量 Jest 得到最终 175 suites / 2839 tests PASS，退出码 0。全量 Jest 会改写 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`，已在提交前还原，不属于本轮代码变更。
- Worker E2E 为本地 HTTP Mock，不代表真实飞书通过；本地全量测试不等于生产验证。未宣布内部试用 READY 或生产 READY。
