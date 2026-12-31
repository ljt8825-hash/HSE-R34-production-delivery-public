# WP-D Vben 前端 TypeScript / Lint 分级

本轮未修改 Vben 核心框架、未新增依赖、未关闭 ESLint 规则、未全局忽略 TS 错误、未删除检查脚本或大范围格式化；前端源码相对父提交无改动。FIX02 在独立 worktree 复用 FIX01 已有 node_modules（junction），执行了 build / typecheck / lint。

## 结果汇总
| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| production build | `pnpm run build`（web-naive） | **0** | 成功，dist 429 文件 / 7.46 MB；仅 chunk >500kB 提示 |
| TypeScript typecheck | `pnpm run typecheck`（web-naive，`vue-tsc --noEmit --skipLibCheck`） | **2** | 229 个 TS 错误 |
| 全量 lint | `pnpm run lint`（Vben 根 `vsh lint`） | **1** | 49828 problems（49828 errors，0 warnings），随后 stylelint exit 2 |
| web-naive ESLint JSON | `pnpm exec eslint apps/web-naive/src --format json` | **1** | 363 文件，264 有发现；13412 errors / 41 warnings |

**FRONTEND_BUILD = PASS_WITH_GAPS**：production build 通过不等于 typecheck/lint 通过；不得将 build exit 0 表述为类型检查通过。

## TypeScript 229 错误分级（全量逐条见 evidence/vben-typecheck-classification.json）
- 规则分布：TS18048 107、TS2322 61、TS6133 14、TS2304 8、TS2345 7、TS2532 5、TS7053 4、TS2551 4、TS2339 3、TS2694 3、TS7006 3、TS18046 3，其余各 1。
- 成因分类：
  - strict null/possibly undefined（含 `useAsyncSources` 动态 Record 索引）：115 —— 历史类型模型/`noUncheckedIndexedAccess`，非 FIX02 schema 或鉴权改动引入；production build 不执行 TS 检查。
  - view-model contract mismatch：90 —— 旧页面 record 类型与 API payload 契约漂移，集中在 analysis/cockpit（38）、analysis/assessment（33）、hse/assessment-rule（28）、inspection/tasks（16）、accidents（13）等。
  - unused symbol：14；implicit any callback：4；其他诊断：6。
- 首发核心模式文件（hazards/hse/system/auth/employee/accident/audit/attachment/outbox）命中 70 条，全部已在 JSON 中逐条给出规则、文件、行号、分类与影响说明；其中登录页无 TS 错误。本轮未修复这些历史诊断，因此标记为未消除的前端技术债，而非声称通过。
- 未发现本轮变更造成的 TS 回归（前端相对父提交未改动）。

## Lint 分级（逐条见 evidence/vben-lint-classification.json）
- web-naive ESLint 13412 errors：主要是 `unicorn/numeric-separators-style` 8760（其中 `components/hse/risk-map-data.ts` 单文件 8486 条数字分隔风格）、`perfectionist/sort-union-types` 1782、`perfectionist/sort-object-types` 795、`perfectionist/sort-imports` 618、`perfectionist/sort-named-imports` 339、`unicorn/explicit-length-check` 200、`unicorn/catch-error-name` 170。
- 类别：style-order/formatting debt（低风险、无运行时影响）、best-practice style debt（低风险）、typescript-lint debt（中，类型安全）、vue-template-lint debt（中，可维护性）、parser config mismatch（配置问题：部分文件被 `tsconfig.node.json` project 拒绝解析）。
- 全量 `vsh lint` 49828 问题来自 monorepo 多 app 与样式规则；未关闭规则或改动框架，保留精确基线清单。

## 原始日志
`logs/fix02-vben-build.log` + `.exit`；`logs/fix02-vben-typecheck.log` + `.exit`；`logs/fix02-vben-lint.log`；`logs/fix02-vben-eslint-web-naive.log` + `.json` + `.exit`。
