# PC-BROWSER-E2E-REPORT（HSE-SPRINT10-FIX01）

## 1. 环境与真实性声明

- 候选后端：`F:\hse-sprint10\worktrees\sprint10-fix01\server\app.js`，`127.0.0.1:15811`，`NODE_ENV` 非生产，连接隔离 PostgreSQL 17 `127.0.0.1:55432` 数据库 `test_hse_fix01_e2e`（从 Sprint-10 dump 恢复并应用 FIX01 11 条迁移）。
- 浏览器：本机 Google Chrome，Playwright core（headless），真实请求经静态服务/代理转发到候选 Express；未使用 Mock 数据。
- 前端候选阻塞：FIX01 worktree 位于 F 盘，`pnpm install --offline` 复制依赖极慢且原 G 工作区 `node_modules/.pnpm` 包内容为空（断链 junction 指向已清理路径），无法在证据截止前完成候选 Vben 源码的 Vite 启动；因此浏览器页面验证使用的是 `G:\hse-dashboard\安全看板vben\apps\web-antd\dist`（2026-10-29 构建的旧 dist）。已核对该仓库 `apps/web-antd`、`packages`、`internal` 的 Git tree hash 与候选基线一致（`1aa0a2…`、`16db71…`、`97cd9d…`），但旧 dist 的 bootstrap 路由表缺少候选新增的 `/accidents` 及默认首页路由（`/overview/safety-overview` 404），故**旧 dist 不能作为候选前端构建产物**。
- 结论级别：**PC 浏览器级真实联调仅部分通过（`PASS_WITH_GAPS` / 完整闭环 `BLOCKED`）**；未把旧 dist 结果冒充候选前端完整通过。

## 2. 候选 Express 真实 API/认证核查（实测，`api-pc-endpoints.log`）

| 检查项 | 请求 | 结果 |
|---|---|---|
| 健康检查 | `GET /api/health` | 200，`status=ok` |
| 无令牌 | `GET /api/core/users?page=1&pageSize=10` 无 Authorization | 401 `未提供认证令牌` |
| 无效令牌 | `GET /api/hazards` Bearer invalid | 401 |
| admin 登录 | `POST /api/auth/login` (`sprint10_admin`) | 200，返回 token |
| hse_manager 登录 | `POST /api/auth/login` (`sprint10_manager`) | 200，返回 token |
| admin 权限码 | `GET /api/auth/codes` | 200 |
| admin 用户信息 | `GET /api/user/info` | 200，roles 含 `admin` |
| 隐患列表/统计 | `GET /api/hazards`、`/api/hazards/stats` | 200，真实库 1 条已闭环隐患 |
| 事故列表/统计 | `GET /api/accidents`、`/api/accidents/stats` | 200，返回真实库测试事故记录 1 条 |
| 三违列表/统计 | `GET /api/violations`、`/api/violations/stats` | 200，返回真实库测试违章记录 1 条 |
| 用户列表 | `GET /api/core/users` (admin) | 200，返回 3 个用户 |
| 角色列表 | `GET /api/core/roles` (admin) | 200，返回 3 个角色 |
| 审计日志接口（尝试路径） | `GET /api/core/audit-logs?page=1&pageSize=5` | 404（路径不存在，日志路径/契约待核对，未判定为通过） |
| manager 访问用户列表 | `GET /api/core/users` | **403**（权限差异真实生效） |
| manager 访问用户创建 | `POST /api/core/users` | **403** |
| manager 访问角色列表 | `GET /api/core/roles` | 200（只读受权） |
| manager 访问隐患/事故/三违列表 | 对应 GET | 200 |

## 3. 浏览器逐项验证（旧 dist + 真实候选后端）

测试脚本与日志：`evidence/browser/browser-login-test.cjs/.log`、`browser-routes-test.cjs/.log`、`browser-manager-test.cjs/.log`；截图为 `browser-login-page.png`、`browser-after-login.png`、`browser-routes.png`、`browser-manager-users.png`。

| # | 任务书验证项 | 状态 | 实测说明 |
|---:|---|---|---|
| 1 | 登录和退出 | 部分通过 / 退出 `NOT_RUN` | 滑块拖动显示“验证通过”，`sprint10_admin` 提交后真实调用 `POST /api/auth/login`、`GET /api/user/info`、`GET /api/auth/codes` 均 200 并进入系统；`sprint10_manager` 登录接口 200、user/info/codes 200，但旧 dist 未完成跳转仍停留登录页（旧前端默认路由缺失）；未验证退出按钮 |
| 2 | admin/hse_manager 菜单权限差异 | 部分通过 | API 层面 manager 访问 `/api/core/users`、POST 创建用户均 403；浏览器侧 manager 菜单未能可靠渲染（旧 dist 跳转失败），完整菜单差异未通过 |
| 3 | 用户与角色管理 | 页面只读通过 / 写操作 `NOT_RUN` | `/#/system/users` 渲染 3 用户、`/#/system/roles` 渲染 3 角色；仅列表读取，未执行新增/编辑/删除/重置密码 UI 操作 |
| 4 | 隐患登记 | 页面入口与已有数据通过 / 新建 `NOT_RUN` | `/#/hazards/list` 显示真实库“Sprint10 隔离PG闭环测试隐患”，共 1 条、状态“已完成”；未在旧 dist 完成新增表单提交 |
| 5 | 整改分派 | `NOT_RUN` | 浏览器 UI 未执行；Sprint-10 历史隔离 PG E2E 已有闭环测试记录（本报告未把历史证据计为 FIX01 浏览器实测） |
| 6 | 整改反馈 | `NOT_RUN` | 同上 |
| 7 | 提交复查 | `NOT_RUN` | 同上 |
| 8 | 复查通过及关闭 | `NOT_RUN` | 列表显示已关闭状态记录，但 FIX01 浏览器未逐步操作 |
| 9 | 事故登记和调查入口 | `BLOCKED`（旧 dist 路由缺失） | `/#/accidents` 在旧 dist 返回 404；旧 dist bootstrap 无 `accidents` 路由，仅存在 `views/accidents/index.vue` chunk；候选 API `/api/accidents`、`/api/accidents/stats` 200 有数据 |
| 10 | 三违登记和列表 | 列表页通过 / 登记 `NOT_RUN` | `/#/site/violation` 渲染三违管理，违章总数 1，列表暂无数据（接口 `/api/violations` 返回 1 条待处理记录）；未执行新增违章提交 |
| 11 | 页面刷新后数据持久化 | 部分通过 | 隐患列表刷新重新请求 `GET /api/hazards` 200 并显示真实记录（通过）；manager 刷新受旧 dist 登录跳转缺陷影响未通过 |
| 12 | 错误提示、401、403、服务不可用 | API 层通过 / 浏览器 UI 部分 | 401/403 经真实 API 验证；浏览器未构造 503 场景（`NOT_RUN`） |

## 4. 失败保留与未完成原因

- 候选 Vite 启动失败日志：`vben-pnpm-install.log`、`vben-pnpm-install-e.log/.err.log`、`vben-pnpm-install-e2.log`、`vben-dev-fix01.err.log`。原因为 F 盘 `pnpm install` 复制进度极慢（数十分钟仅完成百余包）且 G 盘既有 `node_modules/.pnpm` 内容为空，无法在合理时间内产出候选前端运行环境。未删除或篡改失败日志。
- 未覆盖项均为 `NOT_RUN` 或 `BLOCKED`，未标记为 PASS。

## 5. 后续关闭建议（需在新环境/可写高速盘执行）

1. 在可用依赖缓存或联网环境对 FIX01 candidate `安全看板vben` 执行 `pnpm install --frozen-lockfile`，启动候选 Vite（代理到 15811 候选 Express）；
2. 按任务书 1–12 项重跑真实浏览器脚本：登录/退出、admin vs manager 菜单、用户角色管理、隐患登记→分派→反馈→提交复查→复查通过关闭、事故登记调查、三违登记、刷新持久化、401/403/503 与错误提示；
3. 产出候选构建产物 SHA256 与逐项日志后再认定 PC 端完整通过。