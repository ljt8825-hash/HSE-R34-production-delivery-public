# REPORT-CONSISTENCY-VERIFICATION.md · 跨报告一致性核验

- 核验日期：2027-01-01
- 核验对象：A~F 各线报告、证据 JSON、测试日志、统一门禁台账与最终候选坐标
- 核验方式：脚本解析 JSON、日志正则统计、工作树只读 git 命令、关键词交叉比对
- 总体结论：**PASS_WITH_GAPS（报告与证据自洽）**；所有一致性核验只证明交付材料内部一致，不改变任何生产门禁状态，生产状态仍为 `PRODUCTION_NOT_READY`。

## 1. 坐标一致性

| 项目 | 报告值 | 证据 | 结果 |
| --- | --- | --- | --- |
| 固定代码基线 | `8370f5c59f39ab80667ddda64691bdde61f75862` | `SOURCE-BASELINE-VERIFICATION.md`、`evidence\source-review.json`、`GO-LIVE-GATE-LEDGER.json`、`PATCHES\FINAL-CANDIDATE-GIT-COORDINATES.txt` | 一致 |
| 审查基线/最终 Parent | `edfbbcf847a766278a59b90e95be9c3955522c43` | A/B/C/D/E 报告与台账 | 一致 |
| 最终候选 HEAD | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` | 浏览器 E2E 最终日志开头/结尾、`FINAL-CANDIDATE-GIT-COORDINATES.txt`、台账 | 一致 |
| 最终 Tree / Parent | `1c1753404fca90b31c47bc1a53114f228c0a356e` / `edfbbcf847a766278a59b90e95be9c3955522c43` | 坐标文件、BROWSER-E2E-REPORT、FINAL-REPORT | 一致 |
| 最终相对审查基线差异 | 1 文件 `安全看板vben\apps\web-naive\e2e\hazard-business-loop.spec.ts` +2/-2，无产品/运行时代码改动 | `PATCHES\0002-b4422d8f-browser-e2e-audit-query.patch`、最终提交 | 一致 |
| 源码快照 | `HSE-edfbbcf8.tar.gz`，130,344,750 B，SHA256 `A57A7F9AA55A5E2D526CDA30412A1A73381CA9E98DE61EBD4C097873EF49DFB6` | A 线报告/清单、本机 `Get-FileHash` 复核 | 一致；快照为审查基线全源码，最终候选差异为 0002 补丁 |

说明：工作线 A/C/D/E 的审查/静态/合成库结论以 `edfbbcf8` 为基线；最终候选 `b4422d8f` 仅增加 E2E 测试查询修复（+2/-2），产品/运行时代码与 `edfbbcf8` 相同，因此这些结论对最终候选仍适用，各报告与台账已显式记录该差异。B 线浏览器 E2E 已直接在最终候选 `b4422d8f` 上执行并绑定。

## 2. 测试数字一致性

| 指标 | 报告/台账值 | 原始证据复核 | 结果 |
| --- | --- | --- | --- |
| 浏览器 E2E | 最终候选 4/4 PASS，0 failed / 0 skipped / 0 flaky，耗时 1.4m（82,220.496 ms），退出码 0 | `TEST-LOGS\browser-e2e-final.log`：4 passed (1.4m)，`PLAYWRIGHT_EXIT=0`；`browser-e2e-artifacts\playwright-report.json`：`expected=4, unexpected=0, skipped=0, flaky=0, duration=82220.496` | 一致 |
| E2E 测试前后工作树 | HEAD `b4422d8f…`，`git status --porcelain` 0 条 | 最终运行命令输出 | 一致 |
| E2E 数据清理 | 3 条隐患（ids 53、54、55）；9 张表残留全 0 | `browser-e2e-artifacts\cleanup.json`：`hazardsCreated=3`、`ids=[53,54,55]`、`residual` 全 0 | 一致 |
| 页面错误 | `[]` | `browser-e2e-artifacts\page-errors.json` 为 `[]` | 一致 |
| 截图 | 20 张 | `SCREENSHOTS\` 20 张；`browser-e2e-artifacts\` 20 张 PNG | 一致 |
| 网络记录 | 76 条，登录请求/响应已脱敏 | `network-log.json` 长度 76；首条 `requestBody="[REDACTED_AUTH_REQUEST]"`、`responseSnippet="[REDACTED_AUTH_RESPONSE]"`；敏感模式扫描命中 0 | 一致 |
| 完整 server Jest | 173/173 suites、2857/2857 tests PASS，184.372 s，exit 0 | `TEST-LOGS\final-jest.log`：`Test Suites: 173 passed, 173 total`、`Tests: 2857 passed, 2857 total`、`Time: 184.372 s`、`JEST_EXIT=0` | 一致 |
| Jest 后工作树 | 0 条改动（临时被测试改写的 docs 证据文件已还原） | `git status --short` 输出为空 | 一致 |
| TypeScript | 229 项错误（exit 2）；历史既有 229、新增 0、不确定 0、本轮修改文件 0 | `TEST-LOGS\ts-typecheck-current.log` 229 条 `error TS`；`evidence\ts-baseline-comparison.json`：baseline 229、current 229、onlyInBaseline 0、onlyInCurrent 0、normalizedCommon 229、introducedThisRound 0 | 一致 |
| 本轮 API E2E | 未重跑（NOT_RUN） | 台账 B-11 与 FINAL-REPORT 均标注；未引用上轮 API E2E 作为本轮实测 | 一致 |

## 3. 各线证据 JSON 可解析与统计一致性

以下 JSON 经 `JSON.parse` 校验全部通过：

| 证据文件 | 解析 | 关键字段/统计与报告一致 |
| --- | --- | --- |
| `GO-LIVE-GATE-LEDGER.json` | 通过 | `productionStatus=PRODUCTION_NOT_READY`、`technicalStatus=PASS_WITH_GAPS`、`deliveryStatus=COMPLETED`、`eligibleForProductionReleaseApproval=false`；`blockersTotal=13`、`openHardBlockers=12`、`closedBlockers=0`、`evidenceReceivedBlockers=0`、`independentlyVerifiedBlockers=0`；`gatesTotal=7`、`openGates=7`、`closedGates=0`；`pcCoreWithHazardLoopFirstRelease.unavoidableHardGateCount=9`、`conditionalIds=[B-06,B-07,B-08]`、`currentOpenHardGateCount=12`；`minimalReadonlyPcSkeleton.unavoidableHardGateCount=8`；`fullSystemRelease.hardGateCount=12` |
| `evidence\source-review.json` | 通过 | `issues.P0=0`、`issues.P1=3`（P1-1 双写路径、P1-2 上报幂等、P1-3 行级范围）、`issues.P2=7`；`overallVerdict` 为 `NOT_READY_FOR_PRODUCTION` 静态审查声明 |
| `evidence\database-readiness.json` | 通过 | bootstrap exitCode 0、steps=70、tables=199、views=13、indexes=979、foreignKeys=58、uniqueConstraints=53、checkConstraints=1442、triggers=22、sequences=194；账本 `ledgerShaMatchesOnDisk` 一致；幂等与包装器 fail-closed 结果与报告一致 |
| `evidence\deployment-recovery.json` | 通过 | `node --check` 8 个文件 PASS/exit 0；原生校验器 88/88；`bash -n` NOT_RUN；门禁映射 B-03/B-04/B-10（静态 PASS_WITH_GAPS）/B-11/B-12 与权威台账定义一致；无旧错误标题 |
| `evidence\business-decisions.json` | 通过 | `statistics.total=12`、`techRecommendationProvided=12`、`businessDecisionRequired=12`；`techCanProceedWithoutSignature=[D-03,D-06,D-07,D-08,D-09,D-11]`；`hardGateOwnerAppointments=[D-12]`；无 `UNDECIDED` 决策 |
| `evidence\ts-baseline-comparison.json` | 通过 | 与 Q4 及台账数字一致 |
| `evidence\secret-scan-result.json` | 通过 | 与 `DEPLOYMENT-RECOVERY-REPORT.md` 扫描计数口径一致（非泄露式，不输出敏感原值） |

## 4. 门禁定义与措辞一致性

- 权威台账 `GO-LIVE-GATE-LEDGER.json` 为唯一门禁口径来源；`FINAL-REPORT.md`、`GO-LIVE-CRITICAL-PATH.md`、`BROWSER-E2E-REPORT.md` 与各线报告中的 B-01~B-13、G-1~G-7 编号均引用该台账。
- 工作线 D 原报告将 B-04/B-10/B-11 标题误写（部署前数据对账与冒烟 / 备份恢复与回滚 / 人工生产发布准入）；D 线已按唯一台账修正两份文件，复核结果：
  - `DEPLOYMENT-RECOVERY-REPORT.md` 含对齐标题：`B-04 生产 TLS 证书链与服务端身份验证`、`B-10 正式生产部署 / 健康检查 / 回滚 / 运维责任`、`B-11 生产前后端真实运行态验证`、`B-12 用户验收 / 业务规则确认 / 正式发布审批`（均为 true）。
  - D 报告与 `evidence\deployment-recovery.json` 中旧错误标题检索均为 false（0 命中）。
  - 台账 `consistencyReconciliation.blockerNaming` 已更新为“D 线已按唯一台账修正并复核（B-12 新增归位）”。
- 台账 `B-07.blockingClass` 的繁体字「決」已修正为简体「决定」；全文 `browser-e2e-run4` 引用已清零（0 命中），最终证据统一引用 `browser-e2e-final.log`。
- 所有报告统一：交付 `COMPLETED` / 技术 `PASS_WITH_GAPS` / 生产 `PRODUCTION_NOT_READY` / `eligibleForProductionReleaseApproval=false`；没有把本机、静态、合成库 PASS 写成生产 PASS；没有宣布生产 READY。

## 5. 审查时点差异说明（如实保留，不篡改原始证据）

1. **A 线 P2-7「E2E 未在本轮执行」**：A 线为只读静态代码审查，形成结论时未执行任何测试（A 报告与 `evidence\source-review.json` 已声明“未执行 Jest/Playwright/PG 集成测试、未做 typecheck/构建”）。其后 B 线在本轮最终候选执行浏览器 E2E 4/4 PASS；该 P2-7 是本轮审查时点记录，最终实测状态以 `BROWSER-E2E-REPORT.md` 与 `browser-e2e-final.log` 为准。A 线报告与 JSON 保留原始时点表述，不做回溯修改。
2. **A/C/D/E 基线 vs 最终候选**：各线报告以 `edfbbcf8` 为审查/验证基线，最终候选 `b4422d8f` 仅新增 E2E 测试查询修复（1 文件 +2/-2），不改变产品/运行时代码、数据库脚本或部署材料；补丁 `PATCHES\0002-b4422d8f-browser-e2e-audit-query.patch` 可复核。
3. **Jest 运行期间证据文件变动**：`docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json` 被测试套件改写（时间戳/记录），已 `git restore` 还原至 HEAD；该变动不涉及任何产品/运行时代码，已在 FINAL-REPORT 与 BROWSER-E2E-REPORT/Q3 说明。
4. **D 线报告关于本机可运行备份校验脚本的表述**：D 报告“本地可验证”列出备份/结构校验/恢复校验脚本可在本机合成库运行；本轮实际执行的 D 线本机验证为 8 入口 `node --check`、原生部署静态校验 88/88、敏感扫描与路径引用核对，未把它写成已完成本机恢复演练；B-03 仍为 `NOT_CONFIRMED / NOT_RUN`。FINAL-REPORT 与台账按实际执行口径表述。
5. **C 线合成库保留**：`test_gl_accel_20270101_glc01` 可保留待复核，未清理；既有共享库 `test_bif_02_browser_e2e` 仅浏览器 E2E 按 runId 使用并清零残留，其他共享库未触碰。

## 6. 核验结论

- 跨报告坐标、测试数字、门禁数量与命名、状态口径均一致；所有证据 JSON 可解析。
- 报告与台账均明确 `PRODUCTION_NOT_READY`、开放硬阻断 12（PC 主体不可规避 9 + 条件性 3）、B-13 仅披露、G-1~G-7 全部开放；无任何“材料完成 = 生产 READY”的表述。
- 一致性核验结果：**PASS_WITH_GAPS**（内部一致；生产事实、生产操作、独立审查与发布授权仍是外部缺口）。
