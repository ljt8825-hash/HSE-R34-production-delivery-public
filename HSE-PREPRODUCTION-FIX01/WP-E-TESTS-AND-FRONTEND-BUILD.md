# WP-E：测试债务与前端构建

## 结论

`JEST = PASS`；`FRONTEND_BUILD = PASS_WITH_GAPS`；`MINIPROGRAM_BUILD = BLOCKED`（静态检查 PASS，微信开发者工具 CLI 编译因 IDE 端口连接超时未完成）。

## 1. 两个基线失败套件

上一轮固定基线 `c0f23a18` 复现：169 suites、2791 tests、2 个套件 13 个失败。本轮父提交 `12b8f0b` 上同样存在。

| 套件 | 根因判断 | 修复 |
|---|---|---|
| `hazard-edit-delete-boundary.unit.test.js` | 旧 Mock 与现行 SQL 契约不匹配，不是业务真实回退：测试仅 mock `pool.query`，而 `hazardService.update/remove` 已强制 `pool.connect()` 事务 + 版本/Outbox，导致 `DB_TRANSACTION_REQUIRED` | 让 `setRowStatus` 的 mock 事务 client 复用同一 `pool.query` SQL 路由；保留全部原断言 |
| `hazard-ac-integration-contract.unit.test.js` | 旧 Mock 的 auth 中间件 pass-through 未注入 `req.user`，现行 rectify/submit-review 强制真实操作人，导致业务全部 `-3` | 仅为 rectify/submit-review 注入测试 actor `{id:1, username:'tester', realName:'测试员'}`；未改 close/review 既有边界期望 |

- 基线失败日志：`evidence/logs/wp-e-baseline-failures.log`（13 failed / 12 passed）。
- 修复后两套件日志：`evidence/logs/wp-e-fixed-suites.log`（25 tests PASS）。
- 未删除测试、未降低断言、未跳过用例、未篡改基线测试结果。

## 2. 完整 Jest

- 命令：`NODE_ENV=test node node_modules/jest/bin/jest.js --runInBand --ci`
- 结果：**172 suites passed / 172 total；2810 tests passed / 2810 total；exit 0；171.031 s**
- 原始日志：`evidence/logs/wp-e-jest-full-final.log`，退出码文件 `wp-e-jest-full-final.exit`（`JEST_EXIT=0`）。
- 历史排障日志（`wp-e-jest-full.log` 等）保留，显示我们发现并修复了因新增 `leave_date` SQL 导致 mock 契约失败、以及静态审计 JSON/矩阵行号漂移问题；最终均未通过放宽测试解决。

## 3. Vben 前端（独立 worktree）

- 目录：`安全看板vben`（`apps/web-naive`），以 `pnpm install --frozen-lockfile --offline` 复用已有 pnpm store；未修改 `package.json`/`pnpm-lock.yaml`，未增加依赖。
- `pnpm -F @vben/web-naive run build`：**exit 0**，`✓ built in 4m 48s`；日志 `evidence/logs/wp-e-vben-build.log`。
- `pnpm -F @vben/web-naive run typecheck`：**exit 2**，`vue-tsc --noEmit --skipLibCheck` 报 229 个 TS 错误；日志 `evidence/logs/wp-e-vben-typecheck.log`。
- `pnpm exec eslint src --ext .vue,.ts`（`apps/web-naive`）：**exit 1**，3230 problems（3194 errors、36 warnings）；日志 `evidence/logs/wp-e-vben-lint.log`。
- 前端目录相对父提交未改动，上述 lint/typecheck 债务为既有基线问题；本轮未做无关重构。汇总见 `evidence/logs/wp-e-vben-exit-codes.txt`。

## 4. 小程序

- TypeScript 语法与适配静态检查：**10/10 PASS，43 个 TS 文件 0 语法错误**；日志 `evidence/logs/wp-e-miniprogram-static-check.log`。
- 微信开发者工具 CLI：在隔离临时副本将 AppID 替换为 `touristappid` 后尝试 `cli open`；CLI 报 `IDE may already started at port 40410` 后 `wait IDE port timeout`，未能完成编译验证；日志 `evidence/logs/wp-e-miniprogram-devtools-open.log`、`wp-e-miniprogram-devtools-open-2.log`。
- 无真实 AppID/Secret，不宣称真实微信联调通过；`MINIPROGRAM_BUILD` 标记 **BLOCKED**（静态检查不替代编译）。
