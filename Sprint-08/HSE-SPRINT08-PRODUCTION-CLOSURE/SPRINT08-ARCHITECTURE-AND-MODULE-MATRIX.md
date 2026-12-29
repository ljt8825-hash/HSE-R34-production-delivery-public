# Sprint-08 架构与模块矩阵

## 1. 三端与统一后端接入现状

| 端 | 位置/入口 | 当前调用方式 | 本轮结论 | 缺口/阻断 |
| --- | --- | --- | --- | --- |
| PC 管理端 | `安全看板vben/apps/web-antd`、`apps/web-naive`（生产镜像构建 `web-naive`） | 生产经 `deploy/nginx.conf` 同源 `/api`、`/uploads`、`/ws` 代理到 `hse-backend:3000`；开发 `vite.config.ts` 默认代理 `http://127.0.0.1:5800` | 生产链路静态核验通过；本轮修复 Nginx 上游服务名 | 开发代理默认 5800 与 `server/app.js` 默认 5666 不一致（本地开发体验项，不阻断生产）；真实浏览器联调 `NOT_RUN` |
| 微信小程序（仓库候选） | `miniprogram/miniprogram/api/client.ts`、`api/mobileV1.ts` 及页面 | 客户端校验只允许 `/api/mobile/v1/*`；挂载 `mobileV1Profile`、`mobileV1Legacy`（隐患/派发/整改/复查/提交/待办、巡查、培训、花名册）、`attachments`、`activities`，先经 `authMiddleware` + `mobileAuthGuard` | 代码路径符合统一 Express 边界；Jest 中 mobile audit 等套件通过 | 微信开发者工具/真机接入联调 `NOT_RUN`；需预置测试账号/隔离业务 schema |
| 微信小程序（D 盘现有项目） | `D:\WeChatProjects\miniprogram-1` | 仍为旧 `/api/mobile/*` 路径 | 只读识别，未修改、未覆盖 | 未升级到 `/api/mobile/v1/*`，不纳入本轮候选；如作为上线入口需单独评估/迁移 |
| 手机 H5 | `grid-mobile-cloudflare/frontend` + `worker` | 前端仍调用 `/api/mobile/auth/login`、`/api/mobile/upload`、`/api/mobile/photo`；Worker 仍为飞书多维表格后端（`STORAGE_BACKEND` 固定飞书、`legacy-write-guard.js` 等） | 未修改；**不符合**“PG 唯一正式业务底座、禁止飞书直写、统一 Express”的目标架构 | 外部依赖/上线阻断：需由双底座/独立任务负责迁移，主体系统不重复建设另一套数据系统 |
| 统一 Express 后端 | `server/app.js` | `/api/hazards`、`/api/accidents`、`/api/emergency`、`/api/training`、`/api/violations`、`/api/core/users`、`/api/core/roles`、`/api/personnel`、`/api/hse/*` 等统一挂载；`/api/mobile/v1` 鉴权后挂载 | 路由与中间件链路在本轮静态检查及 Jest 中核验 | 完整隔离 PG 业务 E2E 与真实前后端联调 `NOT_RUN` |

## 2. 核心业务模块矩阵

| 模块 | 统一后端入口（代码核验） | 业务闭环检查 | 已有测试证据 | 运行态/缺口 |
| --- | --- | --- | --- | --- |
| 检查与隐患 | `/api/hazards`、`/api/mobile/v1` hazard 路由 | 发现→上报→派发→整改→复查→提交/关闭链路在单测/契约测试覆盖；`public.hazards` 为唯一主表约束保留 | 全量 Jest 相关隐患/移动端审计套件通过 | 完整隔离 PG 业务流程 E2E 未跑；AI 仅提供辅助判断/证据，最终状态需人工确认（口径保留） |
| 整改、复查与关闭 | 隐患整改/复查路由及 mobile v1 legacy 路由 | 状态流转、越权写入限制在单测中核验 | 全量 Jest 通过 | 真实浏览器/真机联调 `NOT_RUN` |
| 事故管理 | `/api/accidents` | 接口挂载、鉴权与基础单测覆盖 | 全量 Jest 相关套件通过 | 复杂跨模块联动 E2E `NOT_RUN` |
| 应急管理 | `/api/emergency` | 接口挂载、鉴权与单测覆盖 | 全量 Jest 相关套件通过 | 同上 |
| 培训管理 | `/api/training`、mobile v1 training 路由 | 接口挂载、角色权限与单测覆盖 | 全量 Jest 相关套件通过 | 同上 |
| 三违管理 | `/api/violations` | 接口挂载、鉴权与单测覆盖 | 全量 Jest 相关套件通过 | 同上 |
| 人员、组织与权限 | `/api/core/users`、`/api/core/roles`、`/api/personnel`、`/api/hse/*` | 角色定义保留合法 `hse_manager`；`auth-gate.unit.test.js` 将 `safety_manager` 列入 dirtyRoles 拒绝；未引入 `safety_manager` | 全量 Jest 权限/角色/组织范围套件通过 | 真实多角色数据范围联调 `NOT_RUN`；仓库配置/历史注释中仍有 `safety_manager` 旧命名待清理 |
| 必要的考核与档案关联 | 统一 `/api/hse/*` 及人员/组织关联接口 | 既有单测/契约测试覆盖；本轮未扩大业务范围 | 全量 Jest 通过 | 页面级细节/统计展示列入上线后优化 |

## 3. 权限与数据隔离口径

- 统一 Express 入口先经过 `authMiddleware`，移动端经 `mobileAuthGuard`，再按项目/乡镇/部门及角色范围校验；本轮未修改认证、JWT、角色与业务 Schema。
- 合法角色 `hse_manager` 保持；禁止引入无效 `safety_manager`。`safety_manager` 仅在历史配置/备份/注释/文档中出现，属于历史命名清理项，非本轮新增。
- 用户定位为监督、协调、检查、复核；未将一线生产整改职责错误迁移到管理端。
- AI 仅辅助判断与提供证据，最终合规状态由人工确认（业务口径未变）。

## 4. 数据权威与双底座接口边界

```text
PC / 小程序 ──(/api 或 /api/mobile/v1)──► 统一 Express ──► PostgreSQL（正式业务数据底座）
                                                │
                                                └── Outbox / Worker 异步只读同步飞书（双底座任务负责）

H5（现状）──旧 /api/mobile/*──► Cloudflare Worker ──► 飞书多维表格（旧直写链路，未迁移）
```

- 本轮未修改 PostgreSQL 权威 Schema、未建设 Outbox/Worker/飞书同步、未执行历史数据迁移、未连接正式数据库。
- 主体系统（PC/候选小程序/Express）未发现绕过统一业务接口直接写飞书/PG 的代码路径；H5 旧链路为例外，已列入 `SPRINT08-EXTERNAL-DEPENDENCIES.md`。
- Worker 独立入口已有，但真实容器运行态待非生产 Docker 环境验证。

## 5. 部署拓扑（仓库静态配置）

| 组件 | 编排/镜像配置 | 端口/依赖 | 核验结论 |
| --- | --- | --- | --- |
| `hse-frontend` | `deploy/Dockerfile.frontend` 构建 `web-naive`，复制 `deploy/nginx.conf` | 80:80；依赖 `hse-backend healthy`、`hse-db healthy` | 上游已修正为 `hse-backend:3000`；运行态未验证 |
| `hse-backend` | `Dockerfile.backend` | `127.0.0.1:3000:3000`，`PORT=3000`，依赖 `hse-db healthy`，healthcheck `/api/health`（`server/app.js` 存在该路由） | 静态一致；运行态 `NOT_RUN` |
| `hse-outbox-worker` | 与 backend 同镜像，独立命令 `node scripts/run-outbox-worker.cjs` | `healthcheck.disable: true`，仅依赖 `hse-db healthy`，单副本 | 静态一致；单测通过；Docker 运行态 `NOT_RUN` |
| `hse-db` | PostgreSQL 服务 | 由 `POSTGRES_PASSWORD` 单一来源注入 | 生产接入未执行 |