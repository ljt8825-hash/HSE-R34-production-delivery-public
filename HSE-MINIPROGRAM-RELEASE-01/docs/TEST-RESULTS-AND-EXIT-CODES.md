# 测试结果与原始退出码索引

| 项 | 结果 | 退出码 | 证据 |
|---|---|---|---|
| 全量 Jest 第二轮 | 173 suites / 2819 tests PASS，189.565s | 0 | `logs/fix03-jest-full-r2.log`、`logs/fix03-jest-results-r2.json`、`logs/fix03-jest-full-r2.exit.txt` |
| 小程序发布 E2E（真实 Express+PG） | 35/35 PASS | 0 | `logs/fix03-miniprogram-release-e2e.log`、`evidence/fix03-miniprogram-release-e2e-report.json` |
| Worker HTTP Mock E2E | 16/16 PASS | 0 | `logs/fix03-outbox-http-e2e.log`、`evidence/fix03-outbox-http-e2e-report.json` |
| 小程序基线 Jest | 7 suites / 81 tests PASS | 0 | `logs/jest-mp-baseline.log` |
| 状态映射回归 | 9/9 PASS | 0 | `logs/jest-fix03-status-mapping.log` |
| 人员保险单测 | 163/163 PASS | 0 | `logs/jest-personnel-insurance.log` |
| T3/WPS 定向回归 | 67/67 PASS | 0 | `logs/jest-t3-targeted.log` |
| T3 审计重生成 | occurrences=3690 | 0 | `logs/regenerate-t3-audit.log` |
| 小程序 tsc --noEmit | 1 条 vendored 微信类型错误 | 2（如实保留） | `logs/miniprogram-tsc.log` |
| 全量 Jest 首轮（历史失败记录） | 170 suites 通过 / 3 suites、8 tests 失败 | 1 | `logs/fix03-jest-full.log`、`logs/fix03-jest-results.json` |
| 真实微信编译/真机 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权资源 |
| 真实飞书测试租户 | NOT_RUN / EXTERNAL_BLOCKED | N/A | 缺授权凭证 |
| Vben PC 构建/UI 自动化 | NOT_RUN | N/A | 仅完成同库 PC API 互通验证 |

环境：Windows，Node.js v22.23.2；一次性 PostgreSQL 17 本地集群（端口 55433，数据目录 `C:\hse-fix03-pgdata`，仅测试用），本地数据库 `test_hse_fix03_e2e`、`test_hse_fix03_outbox`；Express 127.0.0.1:5697/5698；未连接生产 PG。
