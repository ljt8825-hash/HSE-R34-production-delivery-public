# 浏览器 E2E 实测报告（HSE-GO-LIVE-ACCELERATION-02）

- 最终候选 HEAD：`3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`（Tree `08baef8bf2644ca02e237fa1b21f5485a71d834a`，Parent `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`）
- 执行时间：2027-01-01（UTC+8 晚间），提交后重跑；执行前后 `git status --porcelain` 为 0 条
- 状态：**4 / 4 PASS**（Playwright 1.61.1 + 本机 Chrome；隔离合成 PG 17.10 `test_bif_02_browser_e2e`）

## 1. 运行环境（本机隔离）

- PostgreSQL 17.10：`127.0.0.1:55437`，用户 `postgres`，trust；数据目录 `F:\hse-local-test\pgdata`；合成库 `test_bif_02_browser_e2e`。
- Express（最终候选工作树代码）：`127.0.0.1:5800`，`GET /api/health` → 200，返回 `app.version=2.0.0`、`source=package:server/package.json`；本轮新代码 PID 42796。
- Vite（`安全看板vben\apps\web-naive`，开发模式）：`127.0.0.1:5174`，PID 10936，`GET /api/health` 经代理 → 200；进程级环境变量 `VITE_GLOB_API_URL=/api`、`VITE_PROXY_TARGET=http://127.0.0.1:5800`、`VITE_UPLOADS_PROXY_TARGET=http://127.0.0.1:5800`。
- 排障记录：首轮 `pnpm exec ... -- ...` 因参数中出现字面 `--` 被 Vite 忽略，落到默认 5173 且与另一个 Vite 进程争用 `.vite/deps` 报 `ENOTEMPTY`，登录页 90s 超时；清理冲突进程后改用直接 `node vite.js --mode=development --host=127.0.0.1 --port=5174 --strictPort` 单实例启动，5.5s ready，代理健康 200，重跑通过。失败首轮日志保留于 `TEST-LOGS\final-browser-e2e.log` 的覆盖前版本历史不可追溯，最终 `final-browser-e2e.log` 为提交后成功轮。

## 2. 最终结果

命令（cwd `F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02\安全看板vben`）：

```
pnpm exec playwright test --config playwright.hazards.config.ts
```

日志：`TEST-LOGS\final-browser-e2e.log`；退出码 **0**；Playwright 统计 `expected=4, unexpected=0, skipped=0, flaky=0`，耗时 84.5s（1.4 分钟）。

| # | 用例 | 结果 | 耗时 |
| --- | --- | --- | --- |
| 1 | PC 真实 UI 登录（滑块）→ 新增 → 整改 → 提交复查 → 复查通过 → 正式关闭 → 详情/操作历史；390×844 基础检查 | PASS | 37.0s |
| 2 | `qa_viewer`：UI 不展示写操作入口；浏览器上下文内真实 API 创建/整改/提交复查/复查/关闭全部 403 | PASS | 11.9s |
| 3 | 网络失败：不产生记录；重试复用同一 `clientRequestId` 并仅落库 1 条 | PASS | 14.5s |
| 4 | 连续快速点击保存：仅发出 1 个 POST、库中仅 1 条（前端重复提交防护） | PASS | 15.1s |

## 3. 产物、清理与断言

- `TEST-LOGS\browser-e2e-artifacts\`：`playwright-report.json`、`cleanup.json`、`network-log.json`（76 条）、`console-log.json`、`page-errors.json`（`[]`）、`screenshots.json`、20 张截图、html-report、trace。
- `SCREENSHOTS\`：20 张截图（01-admin-login-success 到 20-duplicate-submit-single-record，含 390×844 移动端基础布局与 viewer 只读页）。
- 清理回执：runId `BIF02UI-myd0lza5-85w-43e1`，run-scoped 账号 `qa_admin_/qa_hse_/qa_viewer_BIF02UI-...`；创建隐患 3 条（ids 64、65、66）；按 run-scoped 账号与 id 精确清理；9 张表 residual 全部为 0（hazards、hazard_versions、hazard_attachments、hse_events、notifications、sys_operation_log、pg_sync_outbox、login_attempts、users）；未做全局 `MAX(id)` 或全局清理。
- 页面未捕获异常：`page-errors.json` 为 `[]`。
- 登录请求/响应日志已脱敏；该结果仅代表本机隔离合成环境真实浏览器链路，不等同生产/预发运行态（B-11 仍开放，Linux 运行态 NOT_RUN）。

## 4. 说明

- 浏览器 E2E 在提交后重跑，测试绑定 HEAD `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`（Tree `08baef8bf2644ca02e237fa1b21f5485a71d834a`）；执行后工作树干净。
- 本轮未修改浏览器 E2E 用例源码；API E2E 已在最终工作树单独重跑 3/3 PASS（见 `FINAL-REPORT.md` 与 `TEST-LOGS\final-api-e2e.log`）。
