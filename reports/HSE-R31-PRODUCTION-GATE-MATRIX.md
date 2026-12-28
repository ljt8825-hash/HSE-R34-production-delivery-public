# HSE-R31 生产准入门禁表

> 候选：`integration/hse-r31-production-candidate`（HEAD `9e3da6e02e473542564f390ad0f9522f74310c27` / Tree `6f46a61181353029f74e1ce02596407449a645b1` / Parent `661165d40b85787086e3dbe17f0d36b6ded3c8e5`；相对 R30 基线 `f06df07c9b6e2762665f9cf76350ea3ffea42c64` 54 files changed）  
> 最终状态：`PASS_WITH_GAPS`；生产准入：`NOT_READY`（等待 ChatGPT 独立源码审核，不自行宣布生产 READY）

| # | 门禁项 | 状态 | 证据 | 剩余要求 |
|---|---|---|---|---|
| 1 | WP-A 扫描器漏报修复（纯字母密码、注释/Markdown/Shell/YAML 注释、Token/连接串/凭据赋值） | PASS | `scripts/ci/secret-scan.mjs`、`scripts/ci/test-security-scan.sh` 90/90、`evidence/r31/logs/r31-secret-scan-tests.log` | — |
| 2 | 当前候选树全仓库凭据扫描（不跳过 tests/docs/acceptance） | PASS | `evidence/r31/credentials/r31-full-scan-after.json`（0 findings，7048 文件）、`r31-secret-scan-shell-results.txt` | — |
| 3 | 公开交付仓库同等范围扫描 | PASS | 见公开仓库 `release/HSE-R31-REMOTE-VERIFICATION.json` 中 publicScan 结果及 `evidence/r31/credentials/` 对应扫描报告 | — |
| 4 | 历史凭据分类、当前树脱敏与测试假值区分 | PASS | `evidence/r31/credentials/r31-credential-classification.json`、`evidence/r29/credentials/r29-credential-inventory.json` | 保留 Git 历史；不将历史未改写误报为已轮换 |
| 5 | 唯一隐患主表 `public.hazards` | PASS | `HAZARD_ALLOWED_MASTER_TABLES=['hazards']`、`APPROVED_HAZARD_MASTER_TABLES=['hazards']`、`evidence/r31/wp-b/r31-wpb-master-table-recheck.json`、R31 定向 Jest 47/47（含 R30 主表单测 16/16） | 正式迁移前 DBA 复核 |
| 6 | `hazard_record` 与空配置 fail-closed | PASS | R30 `evidence/r30/config-failclosed/r30-config-failclosed-result.json`、R30 主表单测；R31 未改业务代码 | 生产模板保持 `HAZARD_MASTER_TABLE=hazards`、`HSE_HAZARD_WRITE_ENABLED=false` |
| 7 | PG 断库 fail-closed、无飞书写入回退、无前端假成功 | PASS（隔离证据复用） | `evidence/r30/pg-fail-closed/pg-fail-closed-result.json`；R31 未改业务运行时 | 生产演练随部署窗口执行 |
| 8 | PC 隐患全链路（上报/编辑/指派/整改/复核/关闭/删除/附件/版本/提醒） | PASS（隔离证据复用） | `evidence/r30/pc-unified-e2e/r28-pc-unified-result.json`（hazardId=4448）、`evidence/r30/pc-hazard-ops/r29-pc-hazard-ops-result.json`（hazardId=4449） | 生产/准生产受控验证 |
| 9 | H5 部署副本与真实入口、PG 写入与附件访问 | PASS（隔离证据复用） | `evidence/r30/logs/r30-h5-predeploy-guard.log`、`evidence/r30/h5-browser/r28-h5-browser-result.json`（hazardId=4451） | 生产入口受控验证 |
| 10 | 微信小程序（复用现有代码/D 盘原项目） | PASS_WITH_GAPS | R30 `preview` 通过、`tsc --noEmit` 0；R31 未改/未覆盖 `D:\WeChatProjects\miniprogram-1`（157 文件只读检查） | 真机扫码：`EXTERNAL_TECHNICAL_DEPENDENCY` |
| 11 | 权限与属地隔离（匿名/普通员工/网格长/乡镇/HSE/跨属地） | PASS（隔离证据复用） | R30 PC/H5/主表 E2E 401/403/200 实测 | 生产账号/角色/属地绑定确认 |
| 12 | 附件 ACL、绑定、软删除、历史附件兼容 | PASS（隔离证据复用） | R30 附件 E2E；R31 未改附件业务代码 | 生产存储桶与 ACL 演练 |
| 13 | AI 建议与人工 `compliance_status` 边界 | PASS（静态复核复用） | AI 仅建议/证据，不替代人工判定；R31 未改 AI 业务代码 | — |
| 14 | 备份文件、SHA256 与独立恢复证据 | PASS（隔离复核） | `evidence/r31/backup/r31-backup-restore-recheck.json`、`evidence/r30/backup/r30-restore-report.json` | 生产备份计划和定期恢复演练未执行 |
| 15 | 六个 workflow 与 R30/R26 修复后一致 | PASS（静态） | `evidence/r31/ci/r31-workflow-static-check.json` | — |
| 16 | Actions 真实成功 run + 故意失败阻断 run | EXTERNAL_TECHNICAL_DEPENDENCY | `gh` scopes 缺 `workflow`、计费/权限未恢复；`evidence/r31/ci/r31-workflow-static-check.json` | 外部条件恢复后执行；不得伪造 |
| 17 | 私有仓库代码分支推送 | EXTERNAL_TECHNICAL_DEPENDENCY | `evidence/r31/ci/r31-private-code-push-attempt.log`（被 GitHub 拒绝，远端分支不存在） | 使用独立公开交付仓库提供完整可审查源码 |
| 18 | 独立公开交付仓库源码快照/证据/回读验证 | PASS | `https://github.com/ljt8825-hash/HSE-R31-production-delivery-public`、`release/HSE-R31-REMOTE-VERIFICATION.json`、`release/HSE-R31-MANIFEST.json`、`release/HSE-R31-SHA256SUMS.txt` | 逐文件 Blob SHA/大小/SHA256 与远端回读结果以该验证 JSON 为准 |
| 19 | R30 报告统计口径校准（5925 vs 5928） | PASS | R31 文档分支 `reports/HSE-R30-FINAL-REPORT.md` 已修正为 5928 文件 / 5927 SHA256SUMS 行并加注；R31 报告口径一致 | — |
| 20 | 生产凭据实际轮换与旧凭据失效验证 | NOT_EXECUTED_EXTERNAL_DEPENDENCY | `reports/HSE-R31-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md` | 项目所有者明确授权后执行并验证旧凭据失效、新凭据可用；未执行前门禁保持关闭 |
| 21 | 正式 PostgreSQL schema/迁移/迁移前备份/回滚 | NOT_READY | 隔离验证与恢复报告已完成 | 未操作 `safety_dashboard`；需所有者授权、DBA 复核、正式备份与回滚演练 |
| 22 | 生产部署、健康检查与回滚演练 | NOT_READY | 静态检查/隔离部署演练证据 | 未部署生产；待所有者批准窗口与生产配置/密钥注入 |

## 汇总

- PASS：12 项；PASS（隔离证据复用）：5 项；PASS_WITH_GAPS：2 项；EXTERNAL_TECHNICAL_DEPENDENCY：3 项；NOT_EXECUTED_EXTERNAL_DEPENDENCY：1 项；NOT_READY：2 项（分类有重叠项，按表格逐项状态为准）。
- 最终状态：`PASS_WITH_GAPS`；生产准入：`NOT_READY`。
- 未关闭项均为真实外部依赖/生产操作，不以业务审批替代，不伪造成功。