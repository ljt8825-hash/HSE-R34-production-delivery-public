# PC-BROWSER-E2E-REPORT（HSE-SPRINT10-FIX02）

## 1. 结论

- 候选版本：分支 `integration/hse-sprint10-fix02`，HEAD `df821d396156e460ea20ac9ecc1107665945c193`，Tree `dbdf366de9869454a828e84269a7e65d86a2b701`，Parent `a77752dafbfe18e97ec55c18abd4d8563f9a12c8`（完整保留 FIX01 历史）。
- 测试方式：**真实候选 Vben 前端构建产物 + 真实候选 Express + 隔离 PostgreSQL + 本机 Chrome（Playwright headless）**；未使用旧 dist，未使用 Mock 业务数据。
- 结果：19 个自动检查项中 **18 PASS、1 FAIL**；唯一 FAIL 为 `A17-manager-users-control` 的自动断言（页面仍渲染“新增用户”按钮，但接口返回 403、表格无数据并展示“权限不足”）。安全结论成立（无越权数据），前端路由/按钮隐藏存在体验缺口，列入 BLK-12，不虚报 PASS。
- `503/服务不可用` 未在本轮自动化中真实触发（标记 `NOT_RUN`）；`401`、`403` 已用真实接口验证 PASS。
- 浏览器联调直接发现并修复 5 个候选代码缺陷，形成 FIX02 唯一代码提交 `df821d3`。

## 2. 环境与可复现信息

| 项 | 值 |
|---|---|
| 候选 worktree | `E:\hse-sprint10-fix02`（sparse: deploy/scripts/server/sql/tools/安全看板vben，后补 miniprogram/grid-mobile-cloudflare 供全量 Jest 只读引用） |
| 候选前端源码/构建目录 | `C:\hse-fix02-vben`（从 E worktree 复制的候选源码；不含 `.git`） |
| 依赖安装 | pnpm store 副本 `C:\pnpm-store-copy`，`pnpm install --offline --frozen-lockfile --package-import-method=hardlink`，1737 包完成；`prepare` 的 lefthook 因无 `.git` 退出码 1（日志 `evidence/logs/vben-install-c-hardlink.log`） |
| 构建命令 | `pnpm --filter @vben/web-antd build`；最终产物 `C:\hse-fix02-vben\apps\web-antd\dist` 与 `dist.zip`（3,945,065 bytes） |
| 前端构建注入 | 从 G 工作区复制未提交的 `.env`、`.env.development`、`.env.production`、`.env.analyze`（均非秘密；`.env.production` 含 `VITE_GLOB_API_URL=/api`）。源码仓库 `.gitignore` 忽略 `.env*`，**干净 clone 构建前必须注入这些文件，否则 `_app.config.js` 为空、登录请求会错发 `/auth/login`** |
| 静态代理 | `F:\hse-sprint10\evidence-fix01\serve-vben-dist.cjs` 托管候选 dist 于 `http://127.0.0.1:5174`，`/api`、`/uploads` 代理到 `http://127.0.0.1:15812` |
| 候选 Express | `NODE_ENV=development`、`PORT=15812`、`SERVE_DIST=0`、`CORS_ORIGINS=http://127.0.0.1:5174`，工作目录 `E:\hse-sprint10-fix02\server`，日志 `evidence/logs/express-fix02.out.log/.err.log` |
| 隔离 PG | `127.0.0.1:55432`，`test_hse_fix01_e2e`（隔离实例，非生产） |
| 浏览器 | `C:\Program Files\Google\Chrome\Application\chrome.exe` + `playwright-core@1.61.1`；脚本 `evidence/browser-e2e.cjs` |
| 登录账号 | admin：`sprint10_admin` / `Fix01Test#2026`；manager：`sprint10_manager` / `Fix01Test#2026` |

## 3. 浏览器联调发现并修复的 5 个候选代码缺陷

提交 `df821d396156e460ea20ac9ecc1107665945c193`（5 files changed, 26 insertions(+), 7 deletions(-)），补丁见 `patches/FIX02-CODE-FIX.patch`：

1. `server/routes/vben-compat.js`：`ROLE_HOME_PATHS` 中 admin/hse_manager/group_admin/township_manager/viewer 的默认首页由不存在的 `/overview/safety-overview` 修正为 `/overview/cockpit`，修复登录成功后落入 404。
2. `安全看板vben/apps/web-antd/src/router/routes/index.ts`：`dynamicRouteFiles` 加入 `./modules/hse-accidents.ts`，修复 `/#/accidents` 直接 404。
3. `.../views/hazards/index.vue`：新增隐患不再发送 `reviewerId`（仅编辑时发送），修复后端“创建接口不得指定状态或复查字段（reviewerId）”拒绝。
4. `.../views/accidents/index.vue`：事故创建请求补充后端 schema 要求的 `accident_date`、`accident_type`、`loss_amount`，同时保留原 camelCase 字段，修复创建 400。
5. `.../views/violations/index.vue`：补充必填 `checkSource` 字段（默认 `company`，编辑回填，新增“查处来源”下拉：公司查处/乡镇查处/自查自纠），修复三违创建被后端拒绝。

## 4. 逐项验证结果

证据：`evidence/browser-e2e-result.json`（结构化结果与完整 API 日志）、`evidence/logs/browser-e2e.log`、各步骤 `evidence/screenshots/browser-*.png`。

| 编号 | 验证项 | 结果 | 证据摘要 |
|---|---|---|---|
| A1 | admin 登录 | PASS | 登录后直达 `/#/overview/cockpit`，无 404 |
| A2 | admin 菜单 | PASS | 侧栏含安全总览/目标职责/制度标准/风险管控/隐患治理/现场管理/人员管理/培训考核/应急管理/保险管理/系统管理 |
| A3 | 用户列表 | PASS | `/#/system/users` 展示 sprint10_manager/admin 等用户 |
| A4 | 角色列表 | PASS | `/#/system/roles` 展示 admin 等角色 |
| A5 | 隐患登记 | PASS | 新增“FIX02-E2E隐患-*”，列表状态“发现”，POST `/api/hazards` 200 |
| A6 | 整改分派/反馈 | PASS | PUT `/api/hazards/7/rectify` 200，状态“整改中” |
| A7 | 提交复查 | PASS | PUT `/api/hazards/7/submit-review` 200，状态“待复查” |
| A8 | 复查通过 | PASS | PUT `/api/hazards/7/review` 200，提示“复查合格，待正式关闭” |
| A8b | 正式关闭 | PASS | PUT `/api/hazards/7/close` 200，状态“已完成” |
| A9 | 刷新持久化（隐患） | PASS | 刷新后仍显示“已完成” |
| A10 | 事故登记 | PASS | 新增“FIX02-E2E事故-*”，列表显示“一般/其他/已上报”，POST `/api/accidents` 200 |
| A11 | 事故详情调查入口 | PASS | 详情抽屉含“开始调查”按钮（仅入口可见性，未执行后续调查流转） |
| A12 | 三违登记与列表 | PASS | POST `/api/violations` 200 code 0；列表总数与行数增加（本轮 rowCount=4） |
| A13 | 刷新持久化（三违） | PASS | 刷新后行数保持 4 |
| A14 | admin 退出登录 | PASS | 确认退出后回到 `/#/auth/login`，POST `/api/auth/logout` 200 |
| A15 | hse_manager 登录 | PASS | 登录成功进入 `/#/overview/cockpit`；页面同时出现 `/api/overview/cards` 500，提示“数据库表不存在，请检查数据库初始化” |
| A16 | 菜单权限差异 | PASS | admin 菜单含 10 个业务域；hse_manager 侧栏仅“安全总览/安全总览首页”，未见系统管理 |
| A17 | manager 用户列表权限控制 | **FAIL（安全有效，UI 缺口）** | 直访 `/#/system/users` 仍渲染“新增用户”按钮；`GET /api/core/users?page=1&pageSize=10` 返回 403，表格“暂无数据”，提示“权限不足，无法执行此操作”。无越权数据，但前端路由/按钮未隐藏（BLK-12） |
| A18 | 401（无 token 访问 `/api/hazards`） | PASS | 真实接口返回 401 |
| A19 | 403（manager 访问 `/api/core/users`） | PASS | 使用 manager 登录后捕获的真实 Bearer token，返回 403“权限不足，无法执行此操作” |
| — | 503/服务不可用 | NOT_RUN | 本轮未停服/注入故障验证；不虚报 PASS |
| — | 报告人必填校验 | GAP | 事故表单规则 key 为 `reporter` 而 v-model 为 `reporterId`，未实际阻止空报告人提交；后端允许为空，本轮创建事故“报告人：-” |

## 5. 其他观察

- `GET /api/overview/cards` 在本机隔离库返回 500（疑似缺少概览相关表/视图），导致登录后概览页出现“数据库表不存在，请检查数据库初始化”提示；未在 FIX02 内自行建表或改 Schema，列为 BLK-13（需双底座/DBA 确认权威定义）。
- hse_manager 角色在当前候选路由 `authority` 配置下仅能看到安全总览；若业务要求其管理隐患/事故/三违，需业务负责人确认权限矩阵，本轮未擅自放宽权限。
- 本轮所有写操作仅发生在隔离库 `test_hse_fix01_e2e`，未连接生产。