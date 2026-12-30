# HSE 本机环境盘点报告（LOCAL-ENVIRONMENT-INVENTORY）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01（原始盘点）→ HSE-LOCAL-TEST-ENVIRONMENT-02（复用并补充当前基线状态）
- 盘点时间：2026-12-30（Asia/Shanghai）
- 原则：先盘点、不安装软件；Docker/WSL 未安装则采用“独立本机 PostgreSQL 测试实例 + 原生 Node”；不触碰现有实例 5432/15854/55433；不读取生产密钥。
- 原始证据：`F:\hse-local-test\logs\inventory-raw.txt`（Task01 真实命令输出）；本报告补充 Task02 实际运行环境与基线证据。

## 1. 代码基线与前置检查（Task02 当前状态）

| 项目 | 实际值 | 状态 |
| --- | --- | --- |
| 候选工作树 | `F:\hse-production-acceleration-01\worktrees\candidate` | AVAILABLE |
| 本地分支 | `integration/hse-production-acceleration-01` | AVAILABLE |
| 任务起点 HEAD | `ebb41f820c97d1fa55fe2941b102eeca90850fc9` | 与 Task02 坐标一致 |
| 候选代码提交 | `4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`（父 `ebb41f820c97d1fa55fe2941b102eeca90850fc9`；Tree `3d75256a23ccefb211e1797e69a5423e286ca817`） | 已验证 |
| 候选工作区 | 代码提交后干净；最终文档/证据提交见执行报告 | AVAILABLE |
| 远端 HSE 分支 | 未推送未经验收业务代码；远端仍为 Task01 基线 `009debc40219a0dce88f92b5e109da5181398b94` | 按约束不推送 |
| 禁改保护 | `G:\hse-dashboard`（309 项未提交修改）未修改；`D:\WeChatProjects\miniprogram-1` 只读未触碰 | 已保护 |

## 2. Windows 本机环境（Task01 原始盘点结论，Task02 继续使用）

| 项目 | 实际状态/值 | 状态 | 依据 |
| --- | --- | --- | --- |
| Windows | Microsoft Windows 11 专业版 10.0.26300，64 位 | AVAILABLE | `Win32_OperatingSystem` |
| CPU / 内存 | Intel i5-12400（6 核 12 线程）/ 约 31.72 GB | AVAILABLE | `Win32_Processor` / `TotalVisibleMemorySize` |
| PowerShell | 7.6.4 | AVAILABLE | `$PSVersionTable.PSVersion` |
| Git / GitHub | git 2.54.0.windows.1；`gh` 2.103.3 已登录 `ljt8825-hash`（scopes 含 repo/workflow/read:org/gist） | AVAILABLE | 版本/认证命令 |
| Node.js / npm / pnpm | v22.23.2 / 10.9.8 / 10.33.4 | AVAILABLE | 版本命令 |
| Python | 仅 py.exe 启动器，未配置具体解释器 | NOT_CONFIGURED（本任务 NOT_REQUIRED） | Task01 盘点 |
| WSL | 未安装发行版 | NOT_CONFIGURED | Task01 盘点 |
| Docker Desktop/Engine/Compose | `docker` 不在 PATH/未安装 | NOT_INSTALLED | Task01 `Get-Command` 为空；本任务 Docker 专属项标 `NOT_RUN` |
| PostgreSQL | PostgreSQL 17.10，服务端/客户端 `D:\PostgreSQL\17\bin` | AVAILABLE | `psql --version` |
| 隔离 PG 测试实例 | `F:\hse-local-test\pgdata`，`127.0.0.1:55436`，用户 `postgres`，本机 trust（测试无密码）；测试参数 fsync/synchronous_commit/full_page_writes=off | AVAILABLE | `psql`/进程/连接验证 |
| 测试根目录 | `F:\hse-local-test`（G 盘空间不足，Task01 创建前不存在） | AVAILABLE | 目录与日志 |
| 现有数据库 | 模板库 `test_hse_template_r2_01`；空白验证库 `test_hse_final_blank_02`；R03 9 个专库；Worker 库 `test_hse_worker_runtime_02` | 均为 `test_*` 隔离库，不指向腾讯云 | 实测 |
| 生产配置边界 | 未读取/打印/上传生产密码/Token/密钥；未连接腾讯云正式库；未改正式环境配置 | 已遵守 | 全部命令记录 |

## 3. HSE 项目盘点（Task02 复核实况）

| 项目 | 实际情况 | 状态 |
| --- | --- | --- |
| 后端目录 | `F:\hse-production-acceleration-01\worktrees\candidate\server` | AVAILABLE |
| 后端入口 | `server/app.js`；`package.json` main=app.js，`start/dev=node app.js`；`NODE_ENV=development` 监听，`NODE_ENV=test` 导出 app 供 supertest；`/api/health` 可用 | AVAILABLE |
| 依赖 | `server/node_modules` 复用既有 junction（测试中解析到共享依赖），未新增生产依赖 | AVAILABLE |
| PostgreSQL 配置 | `config/db.js` 读取 `DB_HOST/DB_PORT/DB_USER/DB_NAME/DB_PASSWORD`；本任务仅显式指向 127.0.0.1:55436 的 test_* 库 | AVAILABLE |
| 迁移链 | 基础 SQL + `server/db/migrations/001..012`（含新增 011/012）+ `run-migrations.cjs`；重复执行 exit 0 且结构指纹一致 | AVAILABLE（已修复 Schema 漂移） |
| 初始化脚本 | `server/scripts/local-test-bootstrap.ps1`、`server/scripts/local-test-seed.sql`、`server/scripts/run-local-pg-integration.ps1`、`server/scripts/run-r03-pg-suite.cjs`、`server/scripts/run-local-worker-runtime-test.cjs` | AVAILABLE |
| Outbox Worker | 独立 `server/scripts/run-outbox-worker.cjs`；健康检查 `server/scripts/outbox-worker-healthcheck.cjs`；本任务真实启动并消费 | AVAILABLE（详见 Worker 报告） |
| Jest | 单元 `jest.config.js`（仅 `*.unit.test.js`，排除独立脚本）；集成 `jest.integration.config.js`（含 uuid CJS shim，排除独立 roster-position 脚本）；R03 `jest.r03-pg.config.js` | AVAILABLE |
| 前端 | `安全看板vben` Vben monorepo，`apps/web-naive`；`pnpm --filter @vben/web-naive build` exit 0（约 686s） | AVAILABLE（本任务构建通过） |
| Dockerfile/Compose | 仓库存在 `deploy/Dockerfile.*`、`deploy/docker-compose.production.yml`；本机无 Docker，未执行 | NOT_RUN |
| 微信小程序 | `D:\WeChatProjects\miniprogram-1` 只读盘点：原生小程序+TS+Less，30 页面，接口覆盖登录/巡查/隐患/培训/人员/组织；配置 `API_BASE` 指向生产域名但本任务未调用、未修改 | AVAILABLE（只读保护） |

## 4. Task02 实际使用方式结论

- 实际运行方式：**原生本机 PostgreSQL 17.10 + 原生 Node.js 22**，不是 Docker 容器。
- Docker Desktop/Engine/Compose：`NOT_INSTALLED`；Docker 专属测试（Compose 启停、容器强杀、部署/回滚门禁运行态）均如实标 `NOT_RUN`。
- 隔离性：所有测试库名称 `test_*`、地址 `127.0.0.1:55436`、trust 仅本机；数据库初始化/测试脚本均 fail-closed 拒绝生产库名/非回环地址/5432；未复制生产数据，未读取生产凭据。
- 数据：仅使用 `local-test-seed.sql` 合成 QA 账号/员工/组织/计划；口令与 bcrypt hash 均为本地测试合成值。
