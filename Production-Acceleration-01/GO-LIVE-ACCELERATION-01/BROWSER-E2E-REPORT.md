# HSE-GO-LIVE-ACCELERATION-01 · PC 前端与真实浏览器 E2E 报告（工作线 B）

- 报告日期：2027-01-01
- 最终候选工作树：`F:\hse-production-acceleration-01\worktrees\go-live-acceleration-01`
- 分支：`integration/hse-go-live-acceleration-01`
- 最终候选 HEAD：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`
- Tree：`1c1753404fca90b31c47bc1a53114f228c0a356e`
- Parent：`edfbbcf847a766278a59b90e95be9c3955522c43`
- 本轮总体生产状态：**PRODUCTION_NOT_READY**；本报告只陈述本机隔离环境中 PC 主体系统启动与浏览器实测结果，不构成预发/生产运行态验证、独立验收或发布准入。

## 1. 结论摘要

| 项目 | 本轮实测结果 | 状态 |
| --- | --- | --- |
| 当前候选能否在本机完整启动 | **能**：隔离 PG 17.10（127.0.0.1:55437）+ 当前候选 Express（127.0.0.1:5800，`/api/health` 200）+ Vite（127.0.0.1:5174，`/api/health` 经代理 200） | PASS（仅本机隔离） |
| 浏览器 E2E（最终候选 HEAD `b4422d8f`，测试前后 `git status` 均为 0 条） | **4 / 4 PASS**，0 failed、0 skipped、0 flaky，耗时 1.4 分钟（Playwright 报告 duration 82,220.496 ms），退出码 0 | PASS（本机隔离、合成账号与合成库） |
| 测试查询修复提交 | `b4422d8f` `test(e2e): query audit actions across run-scoped accounts`，仅改 `安全看板vben\apps\web-naive\e2e\hazard-business-loop.spec.ts`，1 文件 +2/-2；产品/运行时代码未改 | COMPLETED |
| 测试数据清理 | 全部按本轮 `runId` 定位清理，9 张表 residual 全部为 0 | PASS |
| 页面未捕获异常 | `page-errors.json` 为空数组 `[]` | PASS |
| API E2E | **本轮未重新执行**；上一轮 HANDOFF-01 的 API E2E 3/3 绑定 `edfbbcf8`，不作为本轮实测结果引用 | NOT_RUN（本轮未重跑） |
| 预发/生产浏览器验证 | 未接入预发或生产环境，未做 HTTPS/域名/真实飞书/微信/COS 联调 | NOT_RUN |

## 2. 环境与启动过程

### 2.1 本机隔离组件（全部为合成/测试环境）

| 组件 | 地址/标识 | 验证结果 |
| --- | --- | --- |
| PostgreSQL | `127.0.0.1:55437`，user `postgres`，trust，数据目录 `F:\hse-local-test\pgdata`，版本 PG 17.10 | 存活；本轮浏览器库 `test_bif_02_browser_e2e` 为既有本机合成库，未触碰 C 线新建的 `test_gl_accel_20270101_glc01` |
| Express 后端 | `127.0.0.1:5800`，由最终候选工作树代码启动（Windows 系统 Node `C:\Program Files\nodejs\node.exe`） | `GET http://127.0.0.1:5800/api/health` → 200 |
| Vite 前端（`apps\web-naive`） | `127.0.0.1:5174`，开发模式，显式环境变量 `VITE_GLOB_API_URL=/api`、`VITE_PROXY_TARGET=http://127.0.0.1:5800`、`VITE_UPLOADS_PROXY_TARGET=http://127.0.0.1:5800` | `GET http://127.0.0.1:5174/api/health` → 200（代理到 5800） |
| 浏览器 | 本机 Google Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）+ Playwright 1.61.1 | 真实 Chromium 浏览器执行 |

最终 E2E 启动命令（cwd = `...\worktrees\go-live-acceleration-01\安全看板vben`）：

```powershell
pnpm exec playwright test --config playwright.hazards.config.ts
```

运行环境变量（仅进程级、合成测试参数）：

- `E2E_WEB_NAIVE_URL=http://127.0.0.1:5174`
- `E2E_API_BASE=http://127.0.0.1:5800`
- `E2E_ARTIFACT_DIR=F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\browser-e2e-artifacts`
- `E2E_DB_NAME=test_bif_02_browser_e2e`、`E2E_DB_HOST=127.0.0.1`、`E2E_DB_PORT=55437`、`E2E_DB_USER=postgres`
- `E2E_TEST_PASSWORD`：本机合成测试账号口令，仅通过进程环境变量传入，不写入交付物；`E2E_CHROME_PATH` 指向本机 Chrome

### 2.2 上轮浏览器 E2E 未能运行的三个实际原因与处置

1. **Node 进程路径问题**：PATH 中的 `node` 指向 sandbox 包装节点，直接 `Start-Process node` 启动后端出现无日志挂起；改用系统 `C:\Program Files\nodejs\node.exe` 显式启动后，Express 正常监听 5800 且 `/api/health` 返回 200。
2. **Vite 冷启动慢而非死锁**：`@vben/vite-config` 冷导入约 16.7 s，首次依赖预构建耗时较长；后续启动日志 `TEST-LOGS\browser-frontend.log`，端口 5174 可代理 `/api/health` 200。启动脚本需预留 10–25 s（首次依赖优化可能数分钟），不可按进程存活与否误判端口未监听。
3. **新工作树缺少 `.env` 导致登录请求 404**：未设置 `VITE_GLOB_API_URL` 时前端把登录请求发到 `/auth/login` 而非 `/api/auth/login`；显式设置 `VITE_GLOB_API_URL=/api` 后登录成功。

### 2.3 E2E 失败诊断轮次（保留日志，未删除）

| 轮次 | 日志 | 结果/原因 |
| --- | --- | --- |
| run1 | `TEST-LOGS\browser-e2e-run.log` | 失败：首次运行遇 Vite 依赖优化/启动等待超时 |
| run2 | `TEST-LOGS\browser-e2e-run2.log` | 失败：缺 `VITE_GLOB_API_URL`，登录请求 404 |
| run3 | `TEST-LOGS\browser-e2e-run3.log` | 失败：推进到操作历史断言，审计查询只覆盖 admin，漏计 hse 账号执行的 rectify/submit_review |
| run4 | `TEST-LOGS\browser-e2e-run4.log` | 通过 4/4（1.9m）；发生在提交 `b4422d8f` 之前的工作树，内容与提交一致 |
| **最终轮（run5）** | `TEST-LOGS\browser-e2e-final.log` | **HEAD `b4422d8f` 上通过 4/4（1.4m），退出码 0，测试前后工作树干净** |

### 2.4 本轮测试修复

- 文件：`安全看板vben\apps\web-naive\e2e\hazard-business-loop.spec.ts`
- 问题：上一轮 HANDOFF-01 为修清理链路，把操作历史查询收窄为 `username = $1` 并只传 `RUN_USERNAMES.admin`，而隐患闭环中的 `rectify`、`submit_review` 由 hse_manager 账号执行，导致预期 `["create","review","close"]` 与实际（缺 rectify/submit_review）不一致。
- 修复：查询改为 `username = ANY($1::text[])`，参数改为 `[TEST_USERNAMES, ...]`，覆盖本轮全部 run-scoped 账号（admin、hse、viewer）。
- 修复提交：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`（Tree `1c1753404fca90b31c47bc1a53114f228c0a356e`，Parent `edfbbcf847a766278a59b90e95be9c3955522c43`，1 文件 +2/-2）。补丁：`PATCHES\0002-b4422d8f-browser-e2e-audit-query.patch`。
- 性质：仅测试查询修复，不改变任何产品/运行时代码；因此 A/C/D/E 以 `edfbbcf8` 为审查基线的结论对最终候选仍适用。

## 3. 最终 E2E 用例与实测结果（HEAD `b4422d8f`）

执行日志：`TEST-LOGS\browser-e2e-final.log`；执行前后 `HEAD_AT_E2E_START/END=b4422d8f...`、`git status --porcelain` 计数均为 0。

| # | 用例（`apps\web-naive\e2e\hazard-business-loop.spec.ts`） | 真实结果 | 耗时 |
| --- | --- | --- | --- |
| 1 | PC 真实 UI 登录（滑块）→ 新增隐患 → 整改 → 提交复查 → 复查通过 → 正式关闭 → 详情/操作历史；390×844 基础检查 | ok | 34.9 s |
| 2 | `qa_viewer`：UI 不展示写操作入口；浏览器上下文内真实 API 创建/整改/提交复查/复查/关闭全部 403 | ok | 11.6 s |
| 3 | 网络失败：不产生记录；重试复用同一 `clientRequestId` 并仅落库 1 条 | ok | 15.6 s |
| 4 | 连续快速点击保存：仅发出 1 个 POST、库中仅 1 条（前端重复提交防护） | ok | 13.9 s |

Playwright JSON 报告统计（`TEST-LOGS\browser-e2e-artifacts\playwright-report.json`）：`expected=4`、`unexpected=0`、`skipped=0`、`flaky=0`，`duration=82220.496 ms`，1 个 suite。页面错误 `page-errors.json` 为 `[]`。

### 3.1 测试数据隔离与清理（最终轮）

- 本轮 `runId`：`BIF02UI-mycrk956-des-c7e7`；账号：`qa_admin_BIF02UI-mycrk956-des-c7e7`、`qa_hse_BIF02UI-mycrk956-des-c7e7`、`qa_viewer_BIF02UI-mycrk956-des-c7e7`。
- 创建隐患 3 条（ids 53、54、55）；全部按本轮 runId/账号关联清理，不使用全局 MAX(id) 或全局记录数。
- 清理明细（`TEST-LOGS\browser-e2e-artifacts\cleanup.json`）：

| 表 | 清理前 | 已删除 | 残留 |
| --- | ---: | ---: | ---: |
| hazards | 3 | 3 | 0 |
| hazard_versions | 8 | 8 | 0 |
| hazard_attachments | 0 | 0 | 0 |
| hse_events | 3 | 3 | 0 |
| notifications | 0 | 0 | 0 |
| sys_operation_log | 12 | 12 | 0 |
| pg_sync_outbox | 0 | 0 | 0 |
| login_attempts | 5 | 5 | 0 |
| users | 3 | 3 | 0 |

### 3.2 真实请求/响应/截图证据

- 网络记录 `network-log.json`：76 条，字段为 `test/method/path/status/failed/requestBody/responseSnippet/ts`；登录请求/响应正文已脱敏为 `[REDACTED_AUTH_REQUEST]` / `[REDACTED_AUTH_RESPONSE]`。已核验记录覆盖 `/api/auth/login`、`/api/auth/codes`、`/api/user/info`、`/api/hazards` 系列、`/api/hse/safety-overview/summary` 等。
- 截图 20 张：位于 `SCREENSHOTS\`（同时保留在 `TEST-LOGS\browser-e2e-artifacts\`），覆盖登录成功、新增弹窗填写、列表、整改填写、待复查列表、复查通过确认、关闭列表、详情/操作历史、390×844 移动视口列表与详情、viewer 列表、网络失败保留弹窗与重试成功、连续点击单条记录等。
- 控制台记录 `console-log.json` 与 Playwright HTML 报告/trace 位于 `TEST-LOGS\browser-e2e-artifacts\`。
- 敏感信息自检：对 `network-log.json`、`console-log.json`、`cleanup.json` 检索合成测试口令、合成 DB/JWT 密钥、Bearer JWT、refresh/access token、明文 password 字段，命中 0。

## 4. 局限与未验证项

1. 本轮仅验证本机隔离合成库 `test_bif_02_browser_e2e`、合成账号、回环地址，不代表腾讯云生产或预发环境运行态（B-11 仍为 NOT_RUN / 生产未验证）。
2. 浏览器 E2E 覆盖 PC 主体隐患闭环主链路与权限/幂等/防重关键点，不等于全模块、全角色、全数据范围覆盖；工作线 A 已指出其余监督角色行级范围缺口（P1-3）与移动端第二写路径、上报幂等竞态（P1-1/P1-2）等未在本轮浏览器用例中覆盖。
3. 本轮未重跑 API E2E、未执行真实飞书/微信/COS/HTTPS 联调、未做生产只读或写入核对。
4. 本报告及全部测试产物均为候选侧本机证据，不改变 `GO-LIVE-GATE-LEDGER.json` 中 B-01~B-13、G-1~G-7 的开放状态；生产状态保持 **PRODUCTION_NOT_READY**，等待 ChatGPT 独立审查。
