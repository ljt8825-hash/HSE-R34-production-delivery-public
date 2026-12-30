# HSE 本机环境盘点报告（LOCAL-ENVIRONMENT-INVENTORY）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 盘点时间：2026-12-30（Asia/Shanghai）
- 盘点原则：先盘点、不先安装软件；不触碰现有 PostgreSQL 实例 5432/15854/55433 端口、不读取生产密钥。
- 原始证据：`F:\hse-local-test\logs\inventory-raw.txt`（真实命令输出）、`F:\hse-production-acceleration-01\worktrees\candidate` 工作树只读检查结果。

## 1. 代码基线与前置检查

| 项目 | 实际值 | 状态 |
| --- | --- | --- |
| 候选工作树 | `F:\hse-production-acceleration-01\worktrees\candidate` | AVAILABLE |
| 本地分支 | `integration/hse-production-acceleration-01` | AVAILABLE |
| 本地起始 HEAD | `009debc40219a0dce88f92b5e109da5181398b94` | 与任务坐标一致 |
| 本地起始 Tree | `73071bb5c70072ecca22aee7ebdcb164b7d7cce4` | 与任务坐标一致 |
| 起始工作区 | `git status --short` 为空 | 干净 |
| 远端分支 | `gh api repos/ljt8825-hash/HSE/branches/integration/hse-production-acceleration-01` 返回 `009debc40219a0dce88f92b5e109da5181398b94` | 任务执行中已存在且指向给定基线（PA01 早期曾为 404，本次重新查询已变化，如实记录） |
| 备注 | 本次为修复 Worker DB 断连崩溃与测试端口硬编码，在候选分支本地新增提交（见执行报告），未修改远端 HSE 分支 | 新增提交不覆盖基线 |

真实命令输出摘录（`inventory-raw.txt`）：

```text
integration/hse-production-acceleration-01
009debc40219a0dce88f92b5e109da5181398b94
73071bb5c70072ecca22aee7ebdcb164b7d7cce4 1f8a94c4a0db057461b9cdd76837a4b2b5ac7084 fix(pa01-wp-a): 补强 Worker 健康门禁消费循环证明判定
```

## 2. Windows 本机环境

| 项目 | 实际状态/值 | 状态 | 真实命令输出/依据 |
| --- | --- | --- | --- |
| Windows 版本/架构 | Microsoft Windows 11 专业版，10.0.26300，64 位 | AVAILABLE | `Win32_OperatingSystem` |
| CPU | 12th Gen Intel(R) Core(TM) i5-12400，6 核 12 线程 | AVAILABLE | `Win32_Processor` |
| 内存 | 31.72 GB 可见内存 | AVAILABLE | `TotalVisibleMemorySize` |
| 磁盘 | C 1.28 GB 空闲；F 28.02 GB 空闲；G 2.11 GB 空闲 | AVAILABLE（G 空间不足，测试根目录改用 F） | `Get-PSDrive` |
| PowerShell | 7.6.4 | AVAILABLE | `$PSVersionTable.PSVersion` |
| Git | git version 2.54.0.windows.1 | AVAILABLE | `git --version` |
| GitHub 访问 | `gh` 2.103.3 已登录账号 ljt8825-hash，scopes 含 `gist, read:org, repo, workflow`；HSE 远端分支 API 可读 | AVAILABLE | `gh auth status` / `gh api` |
| Node.js / npm / pnpm | v22.23.2 / 10.9.8 / 10.33.4 | AVAILABLE | 版本命令 |
| Python | 仅有 `C:\WINDOWS\py.exe` 启动器，`Get-Command python` 为空；未核实具体解释器版本 | NOT_CONFIGURED（本任务不依赖，标 NOT_REQUIRED） | 后端启动日志 `[FATAL] import.js: PYTHON_PATH 环境变量未设置，智能导入功能不可用`，仅影响智能导入 |
| WSL | 未安装任何 Linux 发行版（`wsl -l -v` 提示无已安装发行版） | NOT_CONFIGURED | `wsl -l -v` |
| Docker Desktop/Engine/Compose | `docker`、`docker-compose`、`podman` 均不在 PATH/不存在 | NOT_INSTALLED | `Get-Command` 返回空 |
| PostgreSQL 客户端/服务端 | PostgreSQL 17.10，二进制 `D:\PostgreSQL\17\bin`（initdb/pg_ctl/psql/pg_dump/pg_restore 可用） | AVAILABLE | `psql (PostgreSQL) 17.10` |
| 隔离 PG 测试实例 | `F:\hse-local-test\pgdata`，监听 `127.0.0.1:55436`，数据库 `test_hse_local_01` | AVAILABLE（本任务新建） | `ss`/`Get-NetTCPConnection` 及 psql `17.10\|postgres\|55436` |
| 既有端口占用 | 5432 PID 9688、15854 PID 32604、55433 PID 38680（既有实例，未触碰）；55436 为本任务隔离 PG；15872 为本任务后端 | 隔离端口独立 | `Get-NetTCPConnection -State Listen` |
| 用户权限 | 当前用户可执行本机工具、读写 F/D/G 盘；未安装需管理员权限软件、未改服务、未重启系统 | AVAILABLE（最小权限操作） | 本次所有命令 |

> 结论：Docker 未安装，但本机 PostgreSQL 17.10 可用，按用户给定优先级直接采用“独立本机 PG 测试实例 + 原生 Node”，不为追求 Docker 形式阻断测试；Docker 专属测试全部标 `NOT_RUN`。

## 3. HSE 项目盘点

### 3.1 `G:\hse-dashboard`（只读盘点，未修改）

| 项目 | 实际情况 | 状态 |
| --- | --- | --- |
| 仓库存在 | 存在 | AVAILABLE（只读） |
| 分支/提交 | `feat/b02-dec-03.13-a02d-status-code` @ `2e2f58cc246ba214960b37e35409d13ba830c911` | 非本任务候选分支 |
| 工作区状态 | `git status --porcelain` 计数 309（大量未提交修改/未跟踪文件） | 不得修改，全程只读 |
| 根目录 | 无 `package.json`；前端位于 `安全看板vben`，后端位于 `server` | AVAILABLE |

### 3.2 候选工作树 `F:\hse-production-acceleration-01\worktrees\candidate`

| 项目 | 实际情况 | 状态 |
| --- | --- | --- |
| 后端入口 | `server/package.json`：`main: app.js`；`start/dev = node app.js`；`build = node --check app.js` | AVAILABLE |
| 依赖 | `server/node_modules` junction 指向 `F:\hse-fix07-test\worktrees\fix07\server\node_modules`（复用，不新装依赖） | AVAILABLE |
| 前端 | `安全看板vben` Vben Monorepo，`apps/web-naive`，pnpm 10.33.4；`node_modules` 复用 PA01 junction | AVAILABLE |
| Express 启动 | `node app.js`；`NODE_ENV=development` 才自动 listen，`NODE_ENV=test` 仅导出 app 供 supertest（代码 `app.js:744` 起）；`/api/health` 返回 200 | AVAILABLE（已验证） |
| PG 配置 | `server/config/db.js` 读取 `DB_HOST/DB_PORT/DB_USER/DB_NAME/DB_PASSWORD`，连接池 `pg.Pool`；优先显式环境变量，`.env` 非本任务修改 | AVAILABLE |
| Outbox Worker | 独立入口 `server/scripts/run-outbox-worker.cjs`（支持 `--once`）；运行时 `server/workers/outboxWorkerRuntime.js`；健康检查 `server/scripts/outbox-worker-healthcheck.cjs` | AVAILABLE（真实启动验证） |
| Jest 配置 | `jest.config.js` 仅收集 `*.unit.test.js`；`jest.integration.config.js` 普通非 unit 集成；`jest.r03-pg.config.js` 专属 13 文件配置 | AVAILABLE |
| Dockerfile/Compose | `deploy/Dockerfile.backend`、`deploy/Dockerfile.frontend`、`deploy/docker-compose.production.yml`；`docker-compose*` 生产编排存在但本机无 Docker，未执行 | NOT_RUN |
| 环境变量模板 | `server/.env.example`、`deploy/.env.production.example`（只读查看键名，不打印生产值） | AVAILABLE |
| 迁移脚本 | `server/db/migrations/001..010`（实际存在 001/005/006/007/008/009/010）+ `run-migrations.cjs`；基础 SQL `sql/auth_schema.sql`、`sql/unified_schema.sql`、`server/sql/hse_employee_master_v59_migration.sql` | AVAILABLE（存在 Schema 漂移，见下） |
| 现有测试脚本 | `npm test`、`test:integration`、`test:r03-pg`、`test:collect-check` 等；本次按真实脚本执行 | AVAILABLE |

### 3.3 微信小程序 `D:\WeChatProjects\miniprogram-1`（只读盘点，未覆盖/删除/迁移）

| 项目 | 实际情况 | 状态 |
| --- | --- | --- |
| 目录 | 存在；顶层 `miniprogram/`、`spec/`、`typings/`、`package.json`、`project.config.json`、`project.private.config.json`、`tsconfig.json` | AVAILABLE（只读保护） |
| 技术栈 | 微信原生小程序 + TypeScript + Less（`project.config.json` 编译插件 TS/Less，`miniprogramRoot=miniprogram/`） | AVAILABLE |
| 页面 | `app.json` 注册 30 个页面：首页/巡查/台账/我的/登录/修改密码/详情/统计/三违/人员/确认/整改/完成/无权限；隐患 list/form/detail/assign/todos/rectify/review；培训 home/form/onboard/towns/admins/list/detail/todos/inspect | AVAILABLE |
| 组件/工具 | `components/navigation-bar`、`components/photo-grid`；`utils/api.ts/request.ts/config.ts/session.ts/checkDraft.ts/pendingRectify.ts/format.ts/util.ts` | AVAILABLE |
| 接口 | 统一走 `API_BASE + path`，覆盖 `/api/mobile/auth/login`、`/auth/password`、`/summary`、`/inbox`、`/me`、`/patrol/meta|submit|records|attach`、`/hazard/*`、`/training/*`、`/org/subordinates`、`/roster`、`/assign*`、`/dispatched` 等 | AVAILABLE |
| 运行方式 | 由微信开发者工具导入 `D:\WeChatProjects\miniprogram-1` 编译运行；`package.json` 无构建脚本，依赖仅 `miniprogram-api-typings` | 未在本任务启动（无自动 CLI 验证） |
| 完成度判断 | 目录结构完整、页面/接口覆盖隐患与培训主流程；本次仅盘点，不评价为生产可发布 | 只读盘点完成 |
| 配置注意 | `miniprogram/utils/config.ts` 中 `API_BASE` 硬编码为生产域名 `https://njbkxxhpt.cn`；本任务未修改、未调用该域名 | 需后续独立阶段治理，不在本任务范围 |

## 4. 盘点结论

1. 本机无 Docker/WSL，但有可用 PostgreSQL 17.10 与 Node 22，满足“独立本机 PG 测试实例 + 原生 Node”隔离测试条件。
2. 建议目录 `G:\hse-local-test` 不存在，但 G 盘仅剩约 2.11 GB；实际使用 `F:\hse-local-test`（创建前不存在，未覆盖任何目录），全部日志、数据、临时文件与交付包均放 F 盘。
3. 候选工作树坐标与任务给定基线一致；`G:\hse-dashboard` 为另一分支且有 309 项未提交修改，全程只读未触碰。
4. 代码仓库基础 SQL 与迁移之间存在可复现的 Schema 漂移/缺失（详见 `LOCAL-POSTGRESQL-INTEGRATION-REPORT.md`），本机测试用本地 shim 补齐；该 shim 不提交为生产迁移、不修改正式库。
