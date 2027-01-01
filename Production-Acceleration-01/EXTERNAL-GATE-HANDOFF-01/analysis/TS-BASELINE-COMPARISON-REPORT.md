# HSE-EXTERNAL-GATE-HANDOFF-01 · TypeScript 基线对照报告

- 任务：任务 A（BIF-02 独立验收问题修正）附带核验；对应阻断 B-13「既有测试债务」。
- 性质：本机静态类型检查（`pnpm --filter '@vben/web-naive' typecheck`，cwd 为 `安全看板vben`），不是生产验证。
- 结论：**FAIL（exit 2）在固定代码基线与本轮最终候选上均为 229 处 `error TS`；本轮新增 0，历史既有 229，无法判断 0；修改文件零报错。** 生产状态保持 `PRODUCTION_NOT_READY`。

## 1. 对照输入

| 项 | 固定代码基线工作树 | 本轮最终候选工作树 |
| --- | --- | --- |
| 工作树 | `F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01-ts-baseline`（detached HEAD `8370f5c5`） | `F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01`（分支 `integration/hse-external-gate-handoff-01`） |
| Git 坐标 | HEAD `8370f5c59f39ab80667ddda64691bdde61f75862`，Tree `393864a39e0ecd09949855c193548c34c0e317dd` | HEAD `edfbbcf847a766278a59b90e95be9c3955522c43`，Tree `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9`，Parent `6b16b47fd60f37a439ec71f79b38190dfc1b981e` |
| 运行时代码差异 | — | 相对 `6b16b47f` 仅修改 2 个 E2E 测试文件 + 1 个 T3 审计快照（`3 files changed, 179 insertions(+), 181 deletions(-)`），未改任何 `src/` 运行时代码或 tsconfig |
| 命令 | `pnpm --filter '@vben/web-naive' typecheck`（cwd `安全看板vben`） | 同左 |
| 退出码 | 2 | 2 |
| 日志 | `logs/ts-baseline/baseline-typecheck.log` | `logs/ts-baseline/current-typecheck.log`（270 行） |

> 说明：当前工作树 typecheck 在提交 `edfbbcf8` 之前运行（此时工作树改动与最终提交内容一致，只是未提交）；之后仅新增 Git commit 与 T3 审计快照（快照已包含在 commit 中，`src/` 未变、未重跑 typecheck）。基线 typecheck 由后台任务 `b7f4e963-a939-47b8-9a16-a7492c31d49b` 执行，退出码 2。

## 2. 错误总量与逐条归一化对照

对日志逐行匹配 `^(文件)\((行),(列)\): error (TSxxxx): (消息)$` 解析：

| 指标 | 固定基线 `8370f5c5` | 最终候选 `edfbbcf8` |
| --- | --- | --- |
| `error TS` 总数 | 229 | 229 |
| 修改文件 `e2e/hazard-business-loop.spec.ts` 报错 | — | 0 |

归一化键 = `文件相对路径 | TS 错误码 | 错误消息（剥离工作树绝对路径差异）`，按多重集比较：

- **仅基线存在：0**；**仅本轮存在：0**；**共同：229**。
- 严格按 `文件|行号|错误码|消息` 原始文本比较时，仅有 9 条文本差异，全部为同一既有错误的路径/行号漂移，不构成新增或消除：
  - `src/views/accidents/index.vue` 3 条 `TS2694`（`AccidentApi` 无导出成员 `AccidentInvestigation`，行 944/1106/1179）：仅错误消息里嵌入的工作树绝对路径不同（`...external-gate-handoff-01-ts-baseline\...` vs `...external-gate-handoff-01\...`）。
  - `src/views/hazards/index.vue` 6 条 `TS2322`（`unknown` 不能赋给 `string | number | undefined`）：基线行 907/910/913/916/919/922，候选行 957/960/963/966/969/972，整体下移 50 行，来自 BIF-02 既有页面修改（本交接 commit 未改该文件）。

### 分类结论

| 分类 | 数量 | 说明 |
| --- | --- | --- |
| 历史既有错误 | 229 | 全部可逐条在固定代码基线 `8370f5c5` 同一文件/错误码/消息找到 |
| 本轮引入 | 0 | 最终候选未新增任何 `error TS` |
| 无法判断 | 0 | 无需归因模糊项 |
| 修改文件报错 | 0 | 两个修改的 E2E 文件均未出现在报错清单 |

## 3. 按文件分布（最终候选，共 34 个文件）

| 文件 | 错误数 |
| --- | ---: |
| `src/views/analysis/cockpit/index.vue` | 38 |
| `src/views/analysis/assessment/index.vue` | 33 |
| `src/views/hse/assessment-rule/index.vue` | 28 |
| `src/views/analysis/cockpit-dashboard/index.vue` | 15 |
| `src/views/inspection/tasks/index.vue` | 13 |
| `src/views/accidents/index.vue` | 13 |
| `src/views/hazards/special-inspection/index.vue` | 9 |
| `src/api/company-ai.ts` | 8 |
| `src/views/hazards/index.vue` | 6 |
| `src/views/inspection/plans/index.vue` | 5 |
| `src/composables/__tests__/useAsyncState.spec.ts` | 5 |
| `src/views/training/certificates/index.vue` | 4 |
| `src/views/risk-control/index.vue` | 4 |
| `src/views/objectives/responsibility/index.vue` | 4 |
| `src/views/hse/meeting-records/index.vue` | 4 |
| `src/views/hse/assessment-monthly/scoring.vue` | 4 |
| `src/views/training/stats/index.vue` | 4 |
| `src/components/hse/useLedgerCrud.ts` | 3 |
| `src/views/company/report-generate/index.vue` | 3 |
| `src/views/inspection/tasks/detail.vue` | 3 |
| `src/views/site/driver/violation/ViolationList.vue` | 3 |
| `src/views/hse/assessment-monthly/deduction-adjust.vue` | 3 |
| `src/views/hse/responsibility-forms/index.vue` | 2 |
| `src/views/site/grid/index.vue` | 2 |
| `src/views/company/excel-analysis/index.vue` | 2 |
| `src/views/objectives/target-version/index.vue` | 2 |
| `src/views/training/records-manage/index.vue` | 1 |
| `src/views/company/document-parse/index.vue` | 1 |
| `src/views/ledger/violation/index.vue` | 1 |
| `src/views/objectives/assessment/index.vue` | 1 |
| `src/views/ledger/grid/index.vue` | 1 |
| `src/api/hse/system.ts` | 1 |
| `src/views/hse/employee/departments.vue` | 1 |
| `src/views/company/inspection-analysis/index.vue` | 1 |
| `src/views/analysis/violation/index.vue` | 1 |

## 4. 按错误码分布（最终候选）

| 错误码 | 数量 |
| --- | ---: |
| TS18048 | 107 |
| TS2322 | 61 |
| TS6133 | 14 |
| TS2304 | 8 |
| TS2345 | 7 |
| TS2532 | 5 |
| TS2551 | 4 |
| TS7053 | 4 |
| TS2339 | 3 |
| TS2694 | 3 |
| TS7006 | 3 |
| TS18046 | 3 |
| TS2367 | 1 |
| TS7031 | 1 |
| TS2561 | 1 |
| TS2739 | 1 |
| TS2769 | 1 |
| TS18047 | 1 |
| TS2353 | 1 |
| **合计** | **229** |

## 5. 处置边界与说明

- 本报告**不将 typecheck 记为 PASS**，也不通过删除断言、屏蔽错误、扩大类型断言或改 tsconfig 来制造全绿；229 处作为既有 TypeScript 基线债务继续如实列示（B-13，不单独阻断最小首发，但阻断“全绿/生产可用”表述）。
- 本轮修改的两个 E2E 文件（`server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`、`安全看板vben/apps/web-naive/e2e/hazard-business-loop.spec.ts`）不在 frontend typecheck 报错清单中；修改行未引入类型错误。
- 类型检查为静态检查，不代表运行时或生产环境验证；生产状态继续保持 `PRODUCTION_NOT_READY`。
