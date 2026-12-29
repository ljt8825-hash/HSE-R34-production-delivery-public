# Sprint-11 工作线 C — PC 真实联调报告（WP-C-PC）

- 分支：`sprint11/wp-c-pc`
- Worktree：`F:\hse-sprint11\worktrees\wp-c-pc`
- 基线 HEAD：`797b607cbdef6a12f4dba7f7d12eaeb241499e97`（Sprint-10 production candidate tip）
- 隔离后端：`http://127.0.0.1:15812`（Express `server/app.js`）
- 隔离数据库：PostgreSQL `127.0.0.1:55432` / `test_hse_sprint11_pc`（由 `test_hse_sprint10_e2e.dump` 恢复）
- 证据目录：`F:\hse-sprint11\evidence\wp-c-pc\`
- 报告生成时间：2026-12-29（Asia/Shanghai）
- 更新记录：同日后续由 Organizer 在同一 worktree 完成依赖安装、生产构建、Vite dev 与真实浏览器页面补测，见 **§10 Organizer 补充验证**；§1 表格中「前端依赖安装/生产构建」「浏览器端页面级联调」两行的 NOT_RUN 结论已被 §10 覆盖（补测后前端构建/浏览器层为 PASS，typecheck 仍 NOT_RUN；整体状态仍为 PASS_WITH_GAPS）。

## 1. 总体状态

**状态：PASS_WITH_GAPS**（§10 补充后：前端安装/构建/Vite dev/浏览器登录与页面回显为 PASS；typecheck NOT_RUN；菜单树 500 隔离库 schema 缺口仍在）

| 维度 | 结论 |
|---|---|
| 正式 PC 工程判定 | **PASS** — 正式 PC 入口为 `安全看板vben/apps/web-naive`（Naive UI），`web-antd` 为 Vben 模板兄弟工程，未承载当前 HSE 生产业务 |
| 后端 API 真实联调（隔离库 + 真实 HTTP/JWT） | **PASS** — 登录/退出/Token 刷新、admin 与 hse_manager 权限差异、隐患完整闭环、事故/三违列表、异常权限与错误口令提示均有真实请求证据 |
| 前端依赖安装 / 生产构建 / typecheck | **NOT_RUN（外部阻塞）** — `pnpm install` 在挂载阶段被宿主连接中断（exit -1 / -1073740791），未能完成 node_modules 链接，故 `build` / `typecheck` / Vite dev 与浏览器真实页面联调未执行 |
| 浏览器端页面级联调（Playwright/CDP 截图） | **NOT_RUN（外部阻塞）** — 依赖未就绪，dev server 无法启动；未复用 G 盘旧产物冒充本次构建 |
| 前端缺陷最小修复并提交 | **无代码改动** — 在可执行范围内未发现需最小修复的前端缺陷；工作树干净，未产生新 commit |

> 说明：后端 API 200/code=0 不等同于前端页面通过；本次前端 dev/build/浏览器层因依赖安装阻塞标注 NOT_RUN，结论不覆盖前端可用性。未连接 5432 或任何生产/腾讯云数据库，未部署、未切流、未推送。

## 2. 正确 PC 工程判定（证据驱动，未默认选 web-antd）

### 2.1 结论

正式 PC 生产入口为 **`安全看板vben/apps/web-naive`**（`@vben/web-naive`，Naive UI 技术栈）。
`web-antd`（`@vben/web-antd`，ant-design-vue）以及 `web-antdv-next`、`web-ele`、`web-tdesign`、`backend-mock` 是 Vben Admin monorepo 的模板兄弟应用；当前 HSE 业务路由、视图、部署脚本与 CI 均指向 `web-naive`。

### 2.2 证据清单

| # | 证据项 | 位置 / 行 | 事实 |
|---|---|---|---|
| E1 | 根 `package.json` scripts | `package.json`（worktree 根） | `build` / `preview` / `typecheck` 全部指向 `pnpm --dir "安全看板vben\apps\web-naive"`；无任何脚本指向 web-antd |
| E2 | vben 根 `package.json` scripts | `安全看板vben/package.json` | `build:naive = pnpm run build --filter=@vben/web-naive`；`dev:naive` 同指；`dev:antd` 仅为模板旁路 |
| E3 | `Dockerfile.frontend.vben` | `Dockerfile.frontend.vben` | `RUN pnpm run build:naive`；`COPY --from=builder /app/apps/web-naive/dist /usr/share/nginx/html`；`EXPOSE 8080` |
| E4 | `deploy/Dockerfile.frontend` | `deploy/Dockerfile.frontend` | 注释「Naive UI 版本，当前主应用」；`RUN pnpm run build:naive`；产物取 `apps/web-naive/dist` |
| E5 | `deploy/frontend/Dockerfile` | `deploy/frontend/Dockerfile` | `RUN pnpm run build:naive`；`COPY ... /app/apps/web-naive/dist` |
| E6 | GitHub Actions | `.github/workflows/deploy.yml` L50/L110/L121；`ci-cd.yml` L93/L232/L238/L244/L245；`ci.yml` L183/L192；`ci-quality-gate.yml` L263/L266；`security-scan.yml` L77 | 工作目录、构建命令 `pnpm run build:naive`、产物路径、密钥扫描范围全部锁定 `apps/web-naive`，无 web-antd 构建/扫描 |
| E7 | 后端 Nginx 反代 | `deploy/nginx.conf`、`deploy/nginx/hse.conf` | 静态根 `/usr/share/nginx/html`，`/api/` 反代后端；静态产物由 E3/E4/E5 决定为 web-naive dist |
| E8 | 启动脚本 | `start-hse-naive-fe.ps1` L72/L74/L124 | `Resolve-Path ...*\apps\web-naive`，vite bin 与 dev 命令均取自 web-naive；日志标题「HSE Naive UI」 |
| E9 | 业务路由规模 | `安全看板vben/apps/web-naive/src/router/routes/modules/`（22 个模块：hse-accidents/hazards/inspection/insurance/objectives/personnel/standards/training/risk/emergency/…） | web-naive 承载 HSE 全量业务路由；web-antd 模板路由为通用骨架 |
| E10 | 视图规模 | web-naive `src/views` 209 文件；web-antd `src/views` 152 文件 | 业务页面资产集中在 web-naive |
| E11 | UI 组件库 | `web-naive/package.json`：`naive-ui: catalog:`；`web-antd/package.json`：`ant-design-vue: catalog:` | 与任务约束「Naive UI 技术栈不变，不引入其他 UI 库」一致 |
| E12 | 文档 SOP | `上线SOP_web-naive内网常驻.md` | 标题与正文均以 web-naive 为试点前端，5173 端口 + 后端 5800；未出现 web-antd 部署入口 |
| E13 | Vite 代理对照 | `web-naive/vite.config.ts`：`/api` target `VITE_PROXY_TARGET || http://127.0.0.1:5882`，`/uploads` 5876；`web-antd/vite.config.ts`：默认 `http://127.0.0.1:5800` | 两套独立代理；web-naive 为当前 HSE 前端 |

### 2.3 两者关系

- 同属 `安全看板vben` pnpm workspace（`pnpm-workspace.yaml` 含 `apps/*`），并列模板应用。
- 生产部署链（Dockerfile / CI / Nginx / 启动脚本 / 文档）只消费 `web-naive`；`web-antd` 不参与本次生产构建与部署。
- 本次未重建 PC 项目，未改动 web-antd 任何文件。

## 3. 隔离环境与后端启动记录

### 3.1 数据库准备

- 模板库 `test_hse_sprint10_e2e` 在 55432 实例中已不存在（仅留 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`，1,052,699 字节，PGDMP 格式）。
- 执行：`CREATE DATABASE test_hse_sprint11_pc OWNER postgres;` + `pg_restore --no-owner --no-privileges` 恢复 dump。
- 恢复后表结构与种子账号可读（见 `api-matrix.json`、`accidents-list.json`、`violations-list.json`）。
- 事故/隐患/三违核心列核对：`accidents` 已含 `accident_category/accident_nature/accident_nature_level3/party_dept/related_hazard_id/casualties/injuries`；`hazards` 闭环字段齐全；`violation_records.source_type` 存在。`wp-a-accident-violation/sql/` 下迁移文件为只读参考，本次核对后未重复 DDL 到隔离库（列已具备）。

### 3.2 后端环境变量（隔离、合成密钥，已 gitignore）

- 配置文件：`server/.env`（被 `.gitignore` 忽略，`git check-ignore server/.env` 命中；未提交、未上传）。
- 关键值：`NODE_ENV=development`、`PORT=15812`、`DB_PORT=55432`、`DB_NAME=test_hse_sprint11_pc`、`DB_USER=postgres`；JWT/刷新/数据加密密钥为本机合成随机值；`FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`。
- 启动前已读 `server/app.js`、`server/config/db.js`、`server/utils/validateEnv.js`、`server/utils/productionEnvGuard.js`、`server/middleware/auth.js`：
  - `validateEnv()` 在 `app.js` L134-135 启动即调用；`productionEnvGuard` 强制 `JWT_SECRET/JWT_REFRESH_SECRET/DB_PASSWORD` 非空、非占位符、非弱默认、长度 ≥12，否则 `process.exit(1)`（fail-closed，未绕过）。
  - `auth.js` L13-17：未设置 JWT 密钥直接 `process.exit(1)`；受保护路径黑名单/用户查询异常 fail-closed 返回 503。
  - 实测 `validateEnv` 通过（`DB=test_hse_sprint11_pc PORT=15812`）。

### 3.3 后端启动与健康检查

- 命令：`node app.js`（工作目录 `server/`），PID 22368。
- 日志：`server-stdout.log`、`server-stderr.log`。
- 启动关键日志：`[DB] PostgreSQL 连接池初始化成功`；`HSE 后端服务启动成功 {"port":"15812"}`；`/api/health` 200 `{"code":0,"data":{"status":"ok",...}}`。
- 已知非阻断告警：`PYTHON_PATH 未设置，智能导入功能不可用`（AI/OCR 链路，本次未测）；`MaterialPrice/file-records` 表初始化连接超时（与本次联调用例无关，不影响隐患/事故/三违/用户/角色/菜单主链路）。

## 4. 前端依赖 / 构建 / typecheck 记录（外部阻塞）

### 4.1 命令与结果

| 步骤 | 命令（工作目录 `安全看板vben/`） | 结果 |
|---|---|---|
| 安装 | `pnpm install --frozen-lockfile` | 解析 1737 包，复用本地 store；在 node_modules 链接阶段宿主连接中断（exit -1，后一次 exit -1073740791 / 0xC0000409），未生成根 `node_modules/.bin` 与 `apps/web-naive/node_modules/.bin` |
| 安装（重试，偏好离线复用） | `pnpm install --prefer-offline` | 复用 1734/1737，链接到约 47 个包后再次被宿主中断；进程为 corepack pnpm，已人工停止 |
| 生产构建 | `pnpm run build:naive`（=`vite build`） | **NOT_RUN** — 依赖未链接完成，Vite/vue-tsc 不可执行 |
| 类型检查 | `vue-tsc --noEmit --skipLibCheck`（web-naive `typecheck`） | **NOT_RUN** — 同上 |
| 单元测试 | `vitest run --dom` | **NOT_RUN** — 同上 |

- 证据：`pnpm-install.log`、`pnpm-install2.log`。
- 环境事实：Node v22.23.2；pnpm 11.11.0（corepack 提示 10.33.4）；`pnpm-lock.yaml` 与基线一致（未改锁文件）；G 盘余量约 2.14 GB，F 盘余量约 53.9 GB；仓库 `.npmrc` store-dir 指向 `G:/hse-pnpm-store`（未改写提交配置）。
- 阻塞判断：两次中断均发生在 pnpm 链接/物化阶段，表现为宿主侧连接/进程异常，非业务代码错误；未伪造构建产物，未用 G 盘 2026-10-19 旧 dist 冒充本次构建。

### 4.2 前端 dev 联调（未执行）

- Vite dev 端口：任务要求自选未占用端口；`web-naive/vite.config.ts` 的 `/api`、`/uploads` 代理目标可用 `VITE_PROXY_TARGET` / `VITE_UPLOADS_PROXY_TARGET` 覆盖到 `15812`。
- 因依赖未就绪，dev server 未启动，浏览器页面级登录/菜单渲染/表单交互未执行（见第 5 节用例标注）。

## 5. 后端 API 真实联调用例结果（隔离库 + 真实 HTTP/JWT）

证据：`api-matrix.json`（含每个用例 method/path/身份/HTTP 状态/摘要）、`hazard-flow.json`（隐患闭环全链路响应）、`login-admin.json`、`login-manager.json`、`accidents-list.json`、`violations-list.json`。

### 5.1 认证与权限

| 用例 | 接口 | 身份 | 结果 | 证据 |
|---|---|---|---|---|
| 健康检查 | GET `/api/health` | 匿名 | **PASS** 200 code=0 status=ok | api-matrix.json HEALTH |
| admin 登录 | POST `/api/auth/login` | admin / admin123 | **PASS** 200，返回 access/refresh token，`role=admin` | login-admin.json |
| hse_manager 登录 | POST `/api/auth/login` | sprint10_manager / admin123（隔离库内已重置为合成测试口令） | **PASS** 200，`role=hse_manager` | login-manager.json |
| 错误口令 | POST `/api/auth/login` | admin / wrongpw | **PASS** 401「用户名或密码错误」 | api-matrix.json LOGIN-BAD-PW |
| 无 token 访问受保护接口 | GET `/api/core/users` | 匿名 | **PASS** 401「未提供认证令牌」 | api-matrix.json NO-TOKEN-401 |
| 坏 token | GET `/api/core/users` | `Bearer invalidtoken123` | **PASS** 401「无效的令牌」 | api-matrix.json BAD-TOKEN-401 |
| Token 刷新 | POST `/api/auth/refresh` | hse_manager refreshToken | **PASS** 200，换取新 access token | api-matrix.json TOKEN-REFRESH |
| 退出登录 | POST `/api/auth/logout` | admin | **PASS** 200「登出成功」；旧 access token 随后 401「令牌已失效」（黑名单生效） | 本轮实测，日志见 server-stdout.log |
| admin 读用户列表 | GET `/api/core/users` | admin | **PASS** 200 用户列表 | api-matrix.json USERS-ADMIN |
| hse_manager 读用户列表 | GET `/api/core/users` | hse_manager | **PASS** 403「权限不足，无法执行此操作」 | api-matrix.json USERS-MANAGER-403 |
| admin 读角色列表 | GET `/api/core/roles` | admin | **PASS** 200 角色列表 | api-matrix.json ROLES-ADMIN |
| hse_manager 读角色列表 | GET `/api/core/roles` | hse_manager | **PASS** 200 角色列表（只读可达，未越权写） | api-matrix.json ROLES-MANAGER |

> 角色权限差异结论：`/api/core/users` 仅 admin 可达，hse_manager 返回 403；`/api/core/roles` 两角色可读。权限判定由后端 `requirePermission`/角色集合 fail-closed 执行，前端未绕过。

### 5.2 隐患完整闭环（列表 → 新建 → 整改 → 提交复查 → 复查 → 关闭 → 回显）

隔离库新建隐患 ID=2，全链路真实请求：

| 步骤 | 接口 | 状态 | 回显 |
|---|---|---|---|
| 初始详情 | GET `/api/hazards/2` | 200 | `status=discovered`, reviewResult=null |
| 新建 | POST `/api/hazards` | 200 | `description=WP-C PC 联调隔离隐患-通道护栏缺失`，`status=discovered`（hazard-create.json） |
| 整改提交 | PUT `/api/hazards/2/rectify` | 200 | `status=processing`，整改说明落库 |
| 提交复查 | PUT `/api/hazards/2/submit-review` | 200 | `status=pending_review` |
| 复查合格 | PUT `/api/hazards/2/review` | 200 | `status=pending_review`, `reviewResult=pass`，复查人=登录态 admin（禁止请求体冒用他人 reviewerId） |
| 正式关闭 | PUT `/api/hazards/2/close` | 200 | `status=closed`, `reviewResult=pass` |
| 关闭后回显 | GET `/api/hazards/2` | 200 | `status=closed`, `reviewResult=pass` |

- PG 直读持久化（psql，隔离库）：`id=2, status=closed, review_result=pass, reviewer_id=1, rectify_date=2026-12-29, review_date=2026-12-29`。
- 证据：`hazard-flow.json`（六步请求/响应全量）、`hazard-create.json`、psql 查询结果记录于本报告。
- 状态机约束已核对：仅 `discovered` 可整改、仅 `processing` 可提交复查、仅 `pending_review` 可复查；复查通过待关闭不可重复复查；关闭前提为 `pending_review + review_result=pass`（`server/services/hazardService.js` rectify/submitReview/review/close）。

### 5.3 事故 / 三违页面（现状核对）

| 用例 | 接口 | 身份 | 结果 | 证据 |
|---|---|---|---|---|
| 事故列表 | GET `/api/accidents` | admin | **PASS** 200，count=1（`status=processing`，标题「测试事故登记闭环」） | accidents-list.json |
| 三违列表 | GET `/api/violations` | admin | **PASS** 200，count=1（`status=待处理`，「Sprint10 隔离PG三违登记测试」） | violations-list.json |

- 事故/三违本次为列表与现状核对；登记/整改闭环写操作未在本轮追加（事故迁移后字段以 wp-a 工作线为准，本轮仅只读核对列与列表可用性）。

### 5.4 异常与容错

| 用例 | 结果 | 说明 |
|---|---|---|
| 无 token / 坏 token | 401 明确提示 | 见 5.1 |
| 越权访问用户管理 | 403 明确提示 | hse_manager → `/api/core/users` |
| 错误口令 | 401 明确提示 | 未泄露用户存在性以外信息 |
| 菜单树 | **GAP 500** | GET `/api/core/menus` 返回 500「获取菜单树失败」；后端 stderr：`column "is_deleted" does not exist`。根因：dump 恢复的 `menus` 表缺少当前 `routes/menus.js` SQL 引用的 `is_deleted` 列（dump 基线与当前代码 schema 漂移），属隔离库 schema 缺口，非前端缺陷；待迁移补齐该列后复验。 |

## 6. 缺口与未完成事项（如实标注）

1. **前端依赖安装 / 构建 / typecheck / Vite dev / 浏览器页面联调 — NOT_RUN（外部阻塞）**：pnpm install 在链接阶段被宿主中断两次，node_modules 未完整物化；未取得可运行的前端 dev server，因此没有 Playwright/CDP 页面截图、菜单按角色渲染截图、表单页面交互截图。后续需在依赖可正常物化的环境重跑 `pnpm install` → `typecheck` → `build:naive` → dev 对接 `15812` 补浏览器证据。
2. **菜单树 500 — 隔离库 schema 缺口**：`menus` 表缺 `is_deleted` 列，需按当前迁移补齐后复验 `/api/core/menus`；本轮未改后端 SQL 以规避基线漂移判定。
3. **事故 / 三违写闭环未追加**：本轮仅完成列表与现状核对；事故登记、三违登记/处置闭环写操作留待前端联调阶段或 wp-a 事故迁移收口后补测。
4. **AI/OCR/智能导入链路未测**：`PYTHON_PATH` 未配置，属本轮范围外。
5. **未执行生产 DDL / 部署 / 重启 / 切流**；未读取或写入生产库；未推送任何分支或 tag。

## 7. 代码改动与提交

- 工作树状态：`git status --short` 为空（0 个未跟踪/未提交源码文件）。
- 本轮未修改 `安全看板vben/apps/web-naive`、`web-antd`、`server` 业务源码；未引入其他 UI 组件库；Naive UI 技术栈保持不变。
- `server/.env` 为隔离合成配置，已被 gitignore 排除，不进入提交。
- 无新增 commit；分支当前指向基线：`797b607cbdef6a12f4dba7f7d12eaeb241499e97`（`sprint11/wp-c-pc`）。
- 未修改 main、PR #7、其他 wp-* worktree 或 `F:\hse-sprint10` 旧工作区。

## 8. 证据索引

| 文件 | 内容 |
|---|---|
| `api-matrix.json` | 15 条认证/权限/列表/菜单用例的方法、路径、身份、HTTP 状态与摘要 |
| `hazard-flow.json` | 隐患新建→整改→提交复查→复查→关闭→回显全链路响应 |
| `hazard-create.json` | 隐患创建响应 |
| `login-admin.json` / `login-manager.json` | 两角色登录响应（token/用户信息，隔离合成账号） |
| `accidents-list.json` / `violations-list.json` | 事故、三违列表响应 |
| `server-stdout.log` / `server-stderr.log` | 后端启动、请求、异常与黑名单记录 |
| `pnpm-install.log` / `pnpm-install2.log` | 前端依赖安装尝试与中断记录 |
| `_matrix.cjs` / `_hazard_flow.cjs` / `_list_av.cjs` / `_probe.cjs` | 本轮可复现的请求脚本（只读/隔离库） |

## 9. 状态回执（限定取值）

- 正式 PC 工程判定：**PASS**（web-naive）
- 后端隔离 API 联调：**PASS_WITH_GAPS**（菜单树 500 为隔离库 schema 缺口）
- 前端构建/类型检查/浏览器联调：**NOT_RUN**（依赖安装外部阻塞）
- 生产就绪判定：**NOT_READY** — 代码 API 联调局部通过不等于前端/生产就绪；前端 dev/build/页面证据缺失，菜单树待 schema 补齐复验。

## 10. Organizer 补充验证（前端依赖安装 / 生产构建 / Vite dev / 真实浏览器页面）

> 本节由 Organizer 在同一 worktree（`F:\hse-sprint11\worktrees\wp-c-pc\安全看板vben`，分支 `sprint11/wp-c-pc`，基于 `797b607`）上直接执行，覆盖 §1 中因依赖安装中断而 NOT_RUN 的前端条目。前端源码零改动（本节执行后 `git status --short` 应为空，见 §7；`dist`、`node_modules` 均未入库）。

### 10.1 依赖安装与生产构建

| 步骤 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 依赖安装 | `pnpm install --frozen-lockfile --reporter=append-only`（store `G:/hse-pnpm-store`，pnpm v10.33.4） | **PASS** — `Done in 29m 29.1s`，exit 0 | `F:\hse-sprint11\logs\pc-pnpm-install.log` |
| 生产构建（正式 PC 工程） | `pnpm run build:naive` | **PASS** — `Tasks: 11 successful, 11 total`（exit 0，约 9m35s） | `F:\hse-sprint11\logs\pc-build-naive.log` |
| 构建产物 | `apps/web-naive/dist` | 429 个文件 / 7,825,225 字节（`index.html`、`js/`、`css/`、`jse/`、`geojson/`、`_app.config.js`、`favicon.ico`） | 本机实测统计 |
| typecheck | `pnpm run typecheck` | **NOT_RUN** — 本轮未执行 | — |

### 10.2 Vite dev 与代理配置

- 启动：在 `apps/web-naive` 目录执行 `node ..\..\node_modules\vite\bin\vite.js --mode development --port 5188 --strictPort`，`VITE v8.1.4 ready`，监听 `http://127.0.0.1:5188`（日志 `F:\hse-sprint11\logs\pc-vite-dev2.log`）。
- 环境变量：`VITE_GLOB_API_URL=/api`、`VITE_APP_TITLE=HSE安全管理系统`、`VITE_PROXY_TARGET=http://127.0.0.1:15812`、`VITE_UPLOADS_PROXY_TARGET=http://127.0.0.1:15812`、`VITE_DEV_USERNAME=__auto_login_disabled__`。
- **观察项（不阻断，未改动）**：`apps/web-naive/src/bootstrap.ts` L63/L106-119 在 `import.meta.env.DEV` 下存在 `devAutoLogin()`（默认 `admin`/`admin123`，当 `VITE_DEV_USERNAME=__auto_login_disabled__` 时跳过）。该逻辑仅在 dev 模式生效，生产构建不包含；本次浏览器联调已用哨兵关闭，走真实登录页 + 滑块验证。建议在生产环境变量与发布检查中保持 dev 哨兵/禁止以 dev 模式暴露到非受信网络。

### 10.3 真实浏览器页面联调（headless Chrome + CDP 9333，视口 1584×905）

| # | 场景 | 实测结果 | 证据（`F:\hse-sprint11\evidence\wp-c-pc\ui\`） |
|---|---|---|---|
| B1 | 登录页渲染 | **PASS** — 2 个输入框、滑块「请按住滑块拖动」、「登录」按钮；未带 token 时访问受保护页被守卫重定向至 `/auth/login` | `03-login-page.png/.json` |
| B2 | 填表 + 滑块 + 登录 | **PASS** — 填 `admin`/`admin123`，CDP `Input.dispatchMouseEvent` 分 24 步拖动滑块出现「验证通过」→ 点击登录：`POST /api/auth/login` **200**、`GET /api/user/info` **200**、`GET /api/auth/codes` **200**（另有 `/api/hse/safety-overview/summary?year=2026` 200）；localStorage 写入 token，跳转 `/overview/safety-overview`，标题「安全总览 - HSE安全管理系统」 | `04-after-slider.png`、`04-after-login.png`、`04-login-result.json`、`05-after-login.png` |
| B3 | `/hazards/list`（隐患清单） | **PASS（附注）** — 首次整页进入时该路由 chunk 被 Vite 首次编译，页面先显示「数据接口不可用 / 网络异常或后端服务不可用」（此时未发出业务 XHR）；点击「重试」后 XHR 捕获到 `GET /api/hazards/stats` **200**、`GET /api/hazards?page=1&pageSize=20` **200**，页面回显：隐患总数 **2**、待整改 0、整改中 0、待复查 0、已关闭 **2**、重大隐患 0；表格 2 行：`WP-C PC 联调隔离隐患-通道护栏缺失`（已完成/已关闭）、`Sprint10 隔离PG闭环测试隐患`（已完成/已关闭），操作列「查看/只读」 | `06-hazards.png/.json` |
| B4 | `/hazards/list` 整页刷新（持久登录 + 回显） | **PASS** — document-start 注入 XHR 捕获后 `Page.reload`：`GET /api/user/info` 200 → `GET /api/hazards?page=1&pageSize=20` 200 → `GET /api/hazards/stats` 200，登录态保持（未跳登录页），表格 2 行、统计与 B3 一致 | `07-reload-hazards.png/.json` |
| B5 | `/accidents`（事故管理） | **PASS** — `GET /api/user/info` 200、`GET /api/accidents?page=1&pageSize=20` **200**、`GET /api/accidents/stats` **200**、`GET /api/accidents/teams` **200**、`GET /api/accidents/category-nature` **200**；事故总数 **1**、重大事故 0、未结案 **1**、死亡 0、经济损失(万元) 0.00；表格 1 行：`测试事故登记闭环`（2026-12-29，处理中），操作列 查看/编辑/删除 | `08-accidents.png/.json` |
| B6 | `/site/violation/records`（三违记录管理） | **PASS** — `GET /api/violations?page=1&pageSize=20` **200**、`GET /api/violations/stats` **200**、`GET /api/violations/filter-options` **200**；违章总数 **1**；表格 1 行：`Sprint10 Admin` / 违章人 `测试人员`（2026-12-29，历史正式记录，待处理），操作列 查看/编辑/删除/整改 | `09-violation-records.png/.json` |
| B7 | 退出登录（UI 路径） | **PASS** — 点击顶栏用户下拉（`reka-dropdown-menu-trigger-v-11`）→ 真实鼠标点击菜单项「退出登录」（1456,371）→ 二次确认弹窗（取消/确认）→ `POST /api/auth/logout` **200** → 跳转 `/auth/login`（标题「登录 - HSE安全管理系统」），localStorage 中 `core-access` 的 `accessToken` 为 **null** | `10-after-logout.png/.json` |
| B8 | 未登录守卫 | **PASS** — 退出后直接访问 `/hazards/list` 被重定向至 `/auth/login?redirect=%252Fhazards%252Flist`，无任何业务 API 调用 | `11-unauth-guard.png/.json` |

说明：
- 数据来源为隔离库 `test_hse_sprint11_pc`（由 `test_hse_sprint10_e2e.dump` 恢复，含 WP-C 新建隐患 id=2、dump 自带事故/三违各 1 条）。WP-A 的候选迁移（`20261229_accident_aux_tables.sql`）**未**应用到该隔离库，因此 B5/B6 仅验证既有数据的读回显；事故登记/三违整改处置的浏览器写操作 **NOT_RUN**（写闭环在 API 层由 WP-A 报告覆盖）。
- 复现脚本（F:\hse-sprint11\tools）：`pc-ui-02-login-page.cjs`、`pc-ui-03-login.cjs`（填表+滑块+登录）、`pc-ui-04-nav.cjs`（整页导航+API 收集）、`pc-ui-05-retry.cjs`（XHR 捕获+点重试）、`pc-ui-06-reload.cjs`、`pc-ui-07-goto.cjs`、`pc-ui-08-logout.cjs`、`pc-ui-eval.cjs`。

### 10.4 更新后的状态回执（以本节为准）

| 维度 | 状态 |
|---|---|
| 正式 PC 工程判定（web-naive） | **PASS** |
| 后端隔离 API 联调（登录/刷新/退出/权限差异/隐患闭环/事故/三违列表） | **PASS_WITH_GAPS**（`GET /api/core/menus` 500：隔离库 `menus` 缺 `is_deleted` 列） |
| 前端依赖安装 | **PASS** |
| 生产构建 `build:naive` | **PASS**（11 tasks，dist 429 文件 / 7,825,225 字节） |
| typecheck | **NOT_RUN** |
| Vite dev + `/api` 代理至 15812 | **PASS** |
| 浏览器：登录页渲染 + 滑块验证 + 登录跳转 | **PASS** |
| 浏览器：隐患清单 / 事故管理 / 三违记录管理 数据回显 | **PASS** |
| 浏览器：整页刷新保持登录与回显 | **PASS** |
| 浏览器：退出登录（UI + 接口 + token 清除） | **PASS** |
| 浏览器：未登录守卫重定向 | **PASS** |
| 浏览器：事故登记 / 三违整改处置写操作 | **NOT_RUN**（API 层见 SPRINT11-ACCIDENT-E2E.md / SPRINT11-VIOLATION-E2E.md） |
| 菜单树 500（隔离库 schema 漂移） | **GAP（未关闭）** |
| 前端源码改动 | 无 |

**PC 工作线总体状态：PASS_WITH_GAPS**（构建、dev、真实浏览器登录与三大核心页面读回显、刷新、退出、守卫均 PASS；GAP 为 typecheck 未跑、菜单树 500 隔离库缺列、浏览器写操作未测）。**生产就绪：NOT_READY**（不因前端补测通过而改变整体发布结论，见 SPRINT11-PRODUCTION-BLOCKERS.md）。