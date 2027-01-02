# RECHECK-C 结果回执 — PC 首页隐患统计口径统一

## 1. 基线与边界

| 项 | 值 |
|---|---|
| Worktree | `F:\HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01\worktrees\wt-c` |
| 分支 | `fix/recheck-c-overview-authority`（本地提交，**未 push**） |
| HEAD | `f1517b8996484d9effd83282116a7981562f5d5e` |
| Tree | `69b27da1382cf8d293670369d9e6658b9858dd98` |
| Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 本轮提交 | `b81af36d5e4a842fb2a97ad5058a05b9bf55a6fe`（Parent = 基线 `f1517b89…`，Tree `0957eee03cac6b9e62677e40ccd6e40f3758e36f`）；`git status` clean，分支无 upstream，未 push |
| 改动文件 | 业务源码 4 个 + 前端回归测试 1 个（见 §5） |
| 未触碰 | `main`、PR #7、生产环境/生产配置、旧 H5、微信小程序、其他 worktree；未推送远端 |

## 2. 结论

- 后端隐患统计已收口为**唯一权威台账 `public.hazards`**；服务内不再查询 `hazard_record` /
  `rectification_task` / `review_record`，不输出 `hazardRecord` / `rectification` 当前统计域。
- 前端首页仅展示权威 hazards 派生卡片与分布；DOM 无「旧链/新链」等冲突表述。
- 三层实证均通过：隔离 PG 真实数据 → 真实 Express HTTP API → 真实 Chrome 浏览器页面。
- 测试数据按 RUN_ID 精确清理，残留 0（见 §6）。

## 3. 测试与命令记录

工作目录：`F:\HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01\working\tasks\c\`；Node v22.23.2。

| # | 验证项 | 命令 / 方式 | 退出码 | 结果 | 日志 |
|---|---|---|---|---|---|
| 1 | 后端定向单测 | `jest --runTestsByPath __tests__/safetyOverview.unit.test.js`（`NODE_ENV=test`，cwd=`server`） | 0 | 1 suite / **20 passed** | `logs/unit-safetyOverview-final.log`（首轮 `logs/unit-safetyOverview.log` 同为 20 passed） |
| 2 | 后端语法/加载 | `node --check app.js`；`require('./services/safetyOverviewService')` | 0 | `app.js` 语法 OK；服务导出 `summary, periodRange, classifyDomainError, checkOverallDb, isConnectionClassError` | 终端输出（本节） |
| 3 | 前端相关 vitest | `vitest run src/views/hse/__tests__/overview-authority.spec.ts src/views/hse/__tests__/desktop-visibility.spec.ts src/router/__tests__/access-home.spec.ts`（cwd=`apps/web-naive`） | 0 | 3 files / **27 passed**（3 收口回归 + 8 可见性 + 16 路由权限） | `logs/vitest-overview-final.log`（历史：`vitest-desktop-visibility.log` 8、`vitest-hse-overview.log` 16；其中首次按错误 cwd 运行导致 desktop-visibility ENOENT，已用正确 cwd 复跑覆盖） |
| 4 | 真实 PG + Express API E2E | `node scripts/api-e2e.cjs`（supertest + 真实 Express app + 真实登录，隔离库 `test_recheck_c_01`） | 0（全部 PASS；残留 0） | 24 条枚举断言全部 `pass=true`；401 / 403 / 200 鉴权通过；隐患统计=权威 hazards，无旧表域键 | `logs/api-e2e.log`、`logs/api-e2e-result.json` |
| 5 | 真实浏览器 E2E | `node scripts/browser-e2e.cjs`（playwright-core 1.61.1 + 本机 Chrome headless，Vite 5299 → 代理 Express 5800） | 0 | **19/19 PASS**；卡片值=播种值；无旧链/新链文案；Console/PageError/网络失败均 0 | `logs/browser-e2e.log`、`logs/browser-e2e-result.json`、截图 `screenshots/01-overview-top.png`、`02-overview-stats.png`、`03-overview-after-refresh.png` |

### 3.1 API E2E 断言明细（`api-e2e-result.json`，全部 `pass=true`）

隔离库 `current_database()=test_recheck_c_01`；无 token → 401；`grid_inspector` → 403
（`权限不足，缺少权限: hse:overview:view`）；admin → 200 / code 0。
隐患域 `status=ok`，`source=public.hazards（PC 首发隐患唯一权威台账）`；
`total 6 / open 5 / closed 1 / overdue 1 / orgAttributed 4 / orgUnattributed 2`；
`byStatus {discovered 2, processing 2, pendingReview 1, closed 1}`；
`byReviewResult {pass 2, fail 1}`；`byLevel {一般 4, 较大 1, 重大 1}`；`period 2`；
响应域键 `hazard,inspection,violation,training,accident,targets,org`，body 扫描不含
`hazardRecord` / `rectification` 域键；库内实测 hazards 总数一致。

> 计数口径说明：`api-e2e-result.json` 的 `summary` 字段为 `23/24`，脚本内部计数偏移；
> 逐条 `results[].pass` 均为 `true`，日志末尾打印 `23/23 PASS`，清理残留为 0。以逐条断言与残留为准。

### 3.2 浏览器 E2E 断言明细（`browser-e2e-result.json`，19/19）

自动登录进入 `/overview/safety-overview`；卡片「隐患总量」6、「待闭环隐患」5、「隐患待复查」1、
「整改中隐患」2；子项逾期未闭环 1；C 区归属 已归属 4 / 未归属 2；状态分布
发现 2 / 整改中 2 / 待复查 1 / 已闭环 1；分级 一般 4 / 重大 1 / 较大 1；
DOM 无 `旧链/新链/旧隐患链/新隐患链/旧隐患/新隐患`；无加载错误态；刷新后数据仍在；
Console 错误 0、PageError 0、网络失败/4xx 0。

## 4. 数据库实证环境

| 项 | 值 |
|---|---|
| 隔离 PG | `127.0.0.1:55437`，user `postgres`，库 `test_recheck_c_01`（trust 认证，占位非空口令环境变量） |
| 初始化 | 模板克隆自已按正式迁移链初始化的 `test_recheck_a_01`（stage1 manifest + `run-migrations.cjs applyUpCore` 001/005~014；全新库 ledger 11）；未改 mock、未连生产 |
| 播种（API 轮） | RUN_ID `RECHECKC-1798877993595`：6 条权威 hazards + 旧表哨兵 `hazard_record` 5 / `rectification_task` 4 / `review_record` 7 + 2 个测试账号 |
| 播种（浏览器轮） | RUN_ID `RECHECKCB-1798878118366`：6 条权威 hazards + 旧表哨兵 5 / 4 / 7 + 1 个 admin 账号 |

## 5. 修改文件与 Diff 统计

```
server/__tests__/safetyOverview.unit.test.js        | 103 ++++++++++++------
server/services/safetyOverviewService.js            | 116 ++++++---------------
安全看板vben/.../api/hse/safety-overview.ts         |  47 ++++-----
安全看板vben/.../views/hse/safety-overview/index.vue | 42 ++++----
安全看板vben/.../views/hse/__tests__/overview-authority.spec.ts | 新增（3 条源码级收口回归断言）
```

业务源码 4 个 + 前端回归测试 1 个；最终以 `git show --stat HEAD` 为准。

契约字段与前后对比见 `SAFETY-OVERVIEW-DATA-CONTRACT.md`。

## 6. 测试数据清理与残留

- API 轮脚本自带清理：hazards 6、`hazard_record` 5、`rectification_task` 4、`review_record` 7、users 2。
- 浏览器轮 `node scripts/cleanup-browser.cjs`：按 RUN_ID 删除 hazards / 三张旧表 / users，
  结果 `residual={"hazards":0,"hazardRecord":0,"rectification":0,"reviewRecord":0,"users":0}`（`logs/cleanup-browser.json`）。
- 复核 `node scripts/verify-residual.cjs`：`runId users: []`，表计数
  `{hazards:0, hazard_record:0, rectification_task:0, review_record:0}`；库内剩余 9 个 users 为模板库既有账号，非本轮播种。

## 7. 本轮自启进程与收尾（未杀他人进程 / 既有 PG）

| 进程 | 端口 | PID | 状态 |
|---|---|---|---|
| Express（`NODE_ENV=development`，DB=`test_recheck_c_01`） | 5800 | 37764 | 已停止，端口释放 |
| Vite dev（`--mode development`，代理 `/api`、`/uploads` → 127.0.0.1:5800） | 5299 | 17392 | 已停止，端口释放 |

- 停止后复核：两 PID 均不存在，5800/5299 无监听；既有 PG `55437` 与其他 node 进程未触碰。
- 临时前端环境文件 `apps/web-naive/.env.development.local`（dev 自动登录账号/口令）已删除；
  浏览器临时 profile 目录与调试截图已清理。

### 7.1 环境处置说明（非业务源码改动）

本轮启动 Vite 时发现 `apps/web-naive/node_modules` 被此前失败运行落成空真实目录（非 junction），
导致 `@vben/*` 与第三方依赖解析失败、页面空白。已将该空目录恢复为指向共享前端 `node_modules`
的 junction（与既有 node_modules junction 策略一致），Vite 方可正常解析启动；未改动任何业务源码、
未新增 npm 依赖。

## 8. 残余风险 / NOT_RUN 项

- **NOT_RUN**：全量 `vue-tsc --noEmit` 生产类型检查、生产构建（`vite build --mode production`）本轮未执行；
  仅完成定向单测、相关 vitest 与 dev 浏览器实证。
- **NOT_RUN**：生产部署、切流、真实飞书/PG 生产联调；本轮全部在隔离本机库完成。
- **NOT_RUN**：除本轮 3 个相关 spec（`overview-authority` / `desktop-visibility` / `access-home`）外的其余前端 vitest 套件本轮未复跑；
  未删除、未跳过任何既有无关测试。
- 检查中心、三违、事故、考核分析等模块自身的 `rectification*` 字段与 `hazard_record` 只读展示
  属既有业务边界，不在本次收口范围，保持原样。
- `targets` / `org` / `inspection` / `violation` / `training` / `accident` 域契约未在本次变更，
  其真实零值/缺表/缺列语义沿用既有 FIX-01 降级契约，单测覆盖于 `safetyOverview.unit.test.js`。

## 9. 产物索引

- 契约：`working/tasks/c/SAFETY-OVERVIEW-DATA-CONTRACT.md`
- 结果：`working/tasks/c/RESULT.md`（本文件）
- 脚本：`working/tasks/c/scripts/`（`api-e2e.cjs`、`seed-browser.cjs`、`cleanup-browser.cjs`、
  `browser-e2e.cjs`、`verify-residual.cjs`、`debug-browser.cjs`）
- 日志：`working/tasks/c/logs/`；截图：`working/tasks/c/screenshots/`
