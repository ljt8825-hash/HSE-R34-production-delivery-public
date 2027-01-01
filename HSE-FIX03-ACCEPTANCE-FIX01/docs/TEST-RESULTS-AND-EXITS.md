# 测试结果、环境与原始退出码

环境：Windows；Node.js v22.23.2；本地一次性 PostgreSQL 17.10 集群 `127.0.0.1:55433`（数据目录 `C:\hse-fix03-pgdata`）；测试库 `test_hse_fix03_e2e`、`test_hse_fix03_safety`、`test_hse_fix03_fp`、`test_hse_fix03_outbox`；未连接生产 PG/飞书/微信。

| 测试 | 结果 | 退出码 | 原始日志/报告 |
|---|---|---|---|
| 全量 Jest | 174 suites / 2834 tests PASS，154.304s | 0 | `logs/fix01-jest-full.log`、`logs/fix01-jest-full-results.json`、`logs/fix01-jest-full.exit.txt` |
| 新增安全单测+状态回归 | 2 suites / 24 tests PASS | 0 | `logs/fix01-jest-new-unit.log` |
| 小程序发布 E2E（安全加固后） | 36/36 PASS，cleanup residual 全0 | 0 | `logs/fix01-miniprogram-release-e2e.log`、`evidence/fix01-miniprogram-release-e2e-report.json` |
| Worker HTTP Mock E2E | 16/16 PASS | 0 | `logs/fix01-outbox-http-e2e.log`、`evidence/fix01-outbox-http-e2e-report.json` |
| 结构指纹破坏性测试 | 8/8 PASS，对象/数据不变 | 0 | `logs/fix01-fingerprint-destructive.log`、`evidence/fix01-fingerprint-destructive-report.json` |
| 测试库安全拒绝与中断清理恢复 | allPass=true | 0 | `logs/fix01-test-db-safety-integration.log`、`evidence/fix01-test-db-safety-integration-report.json` |
| 完整指纹重新生成 | tables=199 columns=3554 checks=56 indexes=984 fingerprint=c6fe4bf... | 0 | `logs/fix01-generate-fingerprint.log` |
| 指纹 status：fresh DB | ok=true totalIssues=0 | 0 | `logs/fix01-fingerprint-status-fresh.log` |
| 指纹 status：含额外历史表旧E2E库 | 拒绝 extraTables=[hse_material_price] issues=2 | 1（预期拒绝） | `logs/fix01-fingerprint-status-legacy-extra.log` |
| 迁移 `--status` 只读 | readOnly=true, transactionReadOnlySetting=on, structuralCheck.ok=true | 0 | `logs/fix01-migration-status-readonly.log` |
| 小程序 tsc --noEmit | 项目 TS 0 错；vendored 微信声明 1 条错误 | 2（如实保留，来自前轮） | 前轮 `logs/miniprogram-tsc.log` |
| 真实微信编译/真机 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权资源 |
| 真实飞书联调 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权测试租户 |
| Vben PC 构建/UI 自动化 | NOT_RUN | N/A | 本轮只做 PC API 同库互通/代码核对 |

注：Worker E2E 为本地 HTTP Mock，不代表真实飞书通过；全量 Jest/本地 E2E 不等于生产验证。
