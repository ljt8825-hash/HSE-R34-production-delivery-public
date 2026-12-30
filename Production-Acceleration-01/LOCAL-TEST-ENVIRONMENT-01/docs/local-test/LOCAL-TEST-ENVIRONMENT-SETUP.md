# HSE 本机隔离测试环境搭建说明（LOCAL-TEST-ENVIRONMENT-SETUP）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 搭建日期：2026-12-30（Asia/Shanghai）
- 环境根目录：`F:\hse-local-test`（创建前不存在；未使用建议的 `G:\hse-local-test`，原因：G 盘仅剩约 2.11 GB，G:\hse-local-test 不存在，F 盘约 28 GB 可用）
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`

## 1. 环境选型与优先级

1. 盘点结论：本机无 Docker Desktop/Engine/Compose，WSL 无发行版；不擅自安装需管理员权限软件。
2. 优先级回退：按任务给定优先级，转入“本机已有 PostgreSQL + 独立测试实例/数据库 + 原生 Node”。
3. 未使用 Docker Compose；所有 Docker 专属验证（Compose 启动、容器强杀、容器内健康检查、部署门禁容器实测、回滚容器恢复）标记 `NOT_RUN`，不伪造。

## 2. 隔离设计

| 隔离项 | 实际配置 | 说明 |
| --- | --- | --- |
| PostgreSQL 实例 | `F:\hse-local-test\pgdata`，监听 `127.0.0.1:55436`，PostgreSQL 17.10 | 新建独立 cluster，`-A trust` 仅本机回环；未连接/未改动 5432、15854、55433 |
| 测试数据库 | `test_hse_local_01` | 符合 `^test_` 规则，显式非默认端口 55436；不指向腾讯云正式库 |
| 测试数据 | 全部为合成数据：`LOCAL-EMP-001`/`本地测试员工`、`LCL2026123000001` 等 | 未复制正式库数据，未读取/打印/上传生产密码、Token、密钥 |
| 后端端口 | Express `127.0.0.1:15872` | 独立于常见 3000/5666/5876 等端口 |
| 后端配置 | `NODE_ENV=development`，`DB_HOST=127.0.0.1`，`DB_PORT=55436`，`DB_NAME=test_hse_local_01`，`FEISHU_SYNC_ENABLED=false`，`CORS_ORIGINS=http://127.0.0.1:15872` | 使用合成密钥占位值；不读取生产 `.env`；测试配置不含任何生产地址 |
| Worker | 独立 Node 进程 `server/scripts/run-outbox-worker.cjs`，自有 PG Pool 连接同一隔离测试库；`FEISHU_SYNC_ENV=test`、`FEISHU_SYNC_ALLOWED_TARGETS=appPkg2local01:tblPkg2local01` | 飞书客户端通过 `FEISHU_CLIENT_MODULE` 指向本地文件型桩 `scripts/local-test/fixtures/mock-feishu-client.cjs`，零外网调用；字段映射用本地桩 `mock-field-resolver.cjs` |
| Worker 心跳/日志 | `F:\hse-local-test\logs\outbox-heartbeat.json`、`worker-*.log` | 心跳每 1s 更新，健康检查阈值 9000ms（仅本地测试收紧） |
| 临时目录 | `TEMP/TMP=F:\hse-local-test\tmp` | 避免 C 盘空间不足 |
| 生产隔离检查 | 所有脚本/命令显式校验 DB 端口非 5432、库名 `test_*`、主机 `127.0.0.1`；后端与 Worker 均未配置任何腾讯云/生产域名 | 发现测试配置指向生产库即停止（本次未发现） |

## 3. 实际搭建步骤与结果

### 3.1 初始化并启动隔离 PostgreSQL

```powershell
& 'D:\PostgreSQL\17\bin\initdb.exe' -D 'F:\hse-local-test\pgdata' -U postgres -A trust -E UTF8 --locale=C
& 'D:\PostgreSQL\17\bin\pg_ctl.exe' -D 'F:\hse-local-test\pgdata' -l 'F:\hse-local-test\logs\postgres.log' -o '-p 55436 -h 127.0.0.1' start
& 'D:\PostgreSQL\17\bin\createdb.exe' -h 127.0.0.1 -p 55436 -U postgres test_hse_local_01
& 'D:\PostgreSQL\17\bin\psql.exe' -h 127.0.0.1 -p 55436 -U postgres -d test_hse_local_01 -c "SELECT version();"
```

实际输出关键值：`17.10 | postgres | 55436`；日志 `F:\hse-local-test\logs\initdb.log`、`postgres.log`。

### 3.2 执行候选仓库 SQL 与迁移

按顺序执行（全部在隔离测试库）：

1. `sql/auth_schema.sql` → exit 0
2. `server/sql/hse_employee_master_v59_migration.sql` → exit 0
3. `sql/unified_schema.sql` → psql 进程 exit 0，但日志记录大量 `ERROR: relation "file_records" does not exist` 与 `relation "import_logs" does not exist`（末尾视图创建失败；默认未启用 ON_ERROR_STOP 所以进程未失败，历史基础表不完整，详见 PostgreSQL 报告）
4. 本机测试兼容 shim：`scripts/local-test/sql/local-bootstrap-shims.sql` → exit 0
5. `server/db/migrations/001,005,006,007,008,009,010` → 全部 exit 0
6. `node server/db/migrations/run-migrations.cjs --up`（`DB_HOST=127.0.0.1 DB_PORT=55436 DB_NAME=MIGRATION_DB_NAME=test_hse_local_01`，trust 无密码）→ exit 0；`schema_migrations` 登记 7 条（001/005/006/007/008/009/010）
7. 再次执行迁移 runner → exit 0，输出 `[]`，证明迁移台账幂等可重复。

### 3.3 本地兼容 shim（仅本机隔离测试，不提交为生产迁移）

`scripts/local-test/sql/local-bootstrap-shims.sql` 内容：

- `DROP TABLE IF EXISTS public.sys_operation_log CASCADE;` 并在随后执行候选 `006` 重建含 `user_id` 的审计表（仓库 `sql/unified_schema.sql` 的旧表结构缺 `user_id`）。
- `ALTER TABLE public.employee ADD COLUMN IF NOT EXISTS department varchar(100);`（候选测试/部分运行时代码仍查询该列，而 `hse_employee_master_v59_migration.sql` 未定义）。
- 新建本机最小 `public.hse_org_unit` 与 `public.employee_assignment` 结构（候选仓库 SQL 未包含该基础表定义；Sprint-05 等业务接口运行时依赖）。

> 以上 shim 仅用于隔离测试能让真实服务/测试继续执行，不代表正式生产 schema；正式一致性缺口已列入 `LOCAL-POSTGRESQL-INTEGRATION-REPORT.md` 的 P0/P1，不修改正式库。

### 3.4 最小合成数据

`scripts/local-test/sql/seed-minimal.sql`：

- 员工：`LOCAL-EMP-001 / 本地测试员工 / 本地测试部`
- 培训活动：`LCL2026123000001 / BLOCAL001 / daily_training / 2026-12 / client_request_id=local-test-req-001`
- Outbox：`aggregate_type=activity`、`aggregate_id=1`、`sync_revision=1`、`event_type=upsert`、`status=pending`

### 3.5 启动 HSE 后端（真实运行）

启动方式见 `scripts/local-test/03-start-backend.ps1`。实际运行结果：

- 进程：`node app.js`，PID 12724（首次）/ 后续脚本验证 PID 42060，`NODE_ENV=development`
- 监听：`127.0.0.1:15872`
- 健康接口：`GET http://127.0.0.1:15872/api/health` → HTTP `200`

```json
{"code":0,"data":{"status":"ok","timestamp":"2026-12-30T11:40:01.375Z","uptime":11.8321624,"environment":"development","responseTimeMs":0}}
```

- 日志 `F:\hse-local-test\logs\backend.dev.out.log` 记录：
  - `[DB] PostgreSQL 连接池初始化成功`
  - `HSE 后端服务启动成功 {"port":"15872","env":"development"}`
  - `[assessment-scheduler] 自动考核已停用（HSE_AUTO_ASSESSMENT_ENABLED 未显式置 true，fail-closed）；定时调度未注册`
  - `[wps-pull] SCHEDULER_ENABLED 未显式设为 true，调度器未启动（显式双闸，fail-closed）`
- stderr 仅有非阻断提示：`[FATAL] import.js: PYTHON_PATH 环境变量未设置，智能导入功能不可用`（不影响健康接口/核心 API）。
- 注意：`NODE_ENV=test` 时 `app.js` 不执行自动 listen（设计为 supertest 导出 app），因此真实启动使用 `development`；数据库、端口、密钥均为隔离合成值。
- PostgreSQL 断开再恢复演练中，后端进程保持存活，恢复后 `/api/health` 再次返回 200（PID 12724，uptime 261s）。

### 3.6 启动 Outbox Worker（真实进程 + 本地飞书桩）

启动方式见 `scripts/local-test/04-start-worker.ps1`。实际结果：

- 真实 Node 进程：`node scripts/run-outbox-worker.cjs`（常驻 mode=loop，pollMs=1000，batchSize=5，envMode=test，workerId 示例 `worker-42916-58645855`）
- 配置校验输出：`[run-outbox-worker] 配置校验通过 {"mode":"loop","dbName":"test_hse_local_01","envMode":"test","pollMs":1000,...}`
- 心跳文件：`runsCompleted` 持续递增；健康检查 CLI 退出码 0，`healthy:true`、`loopProven:true`、`lastRunFresh:true`
- 消费与恢复详见 `LOCAL-WORKER-RUNTIME-REPORT.md`。

### 3.7 前端构建

- 命令：`pnpm --filter @vben/web-naive build`（在候选工作树 `安全看板vben`）
- 实际结果：exit 0，耗时 441.7s（vite 报告 built in 4m31s），生成 `安全看板vben/apps/web-naive/dist` 共 429 个文件（`index.html`、`css/`、`js/`、`geojson/` 等）。
- 日志：`F:\hse-local-test\logs\frontend-build.log`（仅有 `%VITE_APP_TITLE%` 未定义及 chunk 大小告警，不阻断构建）。

## 4. 可重复脚本

已新增到候选仓库 `scripts/local-test/`（并在本机 F 盘实际使用）：

| 脚本 | 用途 | 验证情况 |
| --- | --- | --- |
| `01-bootstrap-postgres.ps1` | 首次初始化隔离 PG，已存在 pgdata 则拒绝覆盖 | 语法检查通过；本环境对应手动 initdb/createdb 已实测 |
| `02-bootstrap-schema.ps1` | 执行候选 SQL + 本地 shim + 迁移台账，仅允许 test_* 库 | 语法检查通过；流程已在隔离库实测 |
| `03-start-backend.ps1` | 启动后端并轮询 `/api/health` | 已实际运行通过（`OK: backend pid=42060 health=200`） |
| `04-start-worker.ps1` | 启动 Worker 并等待健康检查 exit 0 | 语法检查通过；等价启动命令已实测 |
| `05-run-tests.ps1` | Jest 全量 + 定向 PG 集成 + Worker PG 专项 + 前端构建 | 语法检查通过；各分项命令均已实际执行 |
| `06-verify-worker.ps1` | 健康检查 + Outbox/映射 SQL 查询 | 语法检查通过；等价命令已实测 |
| `07-db-outage-recovery.ps1` | 停止隔离 PG→验证 Worker 存活/health 失败→恢复 PG→等待 healthy | 语法检查通过；等价场景已在实测中执行（修复后通过） |
| `99-stop-apps.ps1` | 按 pid 文件停止本机后端/Worker | 语法检查通过 |

全部脚本通过 PowerShell AST 语法解析检查（`ALL_SCRIPTS_PARSE_OK`）；脚本硬性拒绝 5432 端口和非 `test_*` 库，不触碰生产目录/服务。

## 5. 环境状态结论

| 项目 | 结果 | 状态 |
| --- | --- | --- |
| 隔离测试环境建立 | 独立 PG 17.10@127.0.0.1:55436 + 独立 test_hse_local_01 + 独立 15872 后端 + 本地文件型飞书桩 | `PASS` |
| Docker Compose 路径 | 本机无 Docker/Compose，未使用 | `NOT_RUN` |
| 真实 PostgreSQL 启动 | 已启动并接受 psql 连接 | `PASS` |
| Express 后端启动并健康 | `/api/health` HTTP 200；日志确认 PG 连接成功 | `PASS` |
| Outbox Worker 真实运行 | 真实进程、真实 PG、实际消费成功 | `PASS`（飞书外部目标为本地桩，非真实飞书） |
| 前端构建 | 429 个 dist 文件，exit 0 | `PASS` |

## 6. 清理/重建说明

- 重建测试库前需停止本机后端/Worker（脚本 `99-stop-apps.ps1`），然后 `dropdb/createdb test_hse_local_01` 并重跑 `02-bootstrap-schema.ps1`；本次已实际执行一次完整重建并记录 `logs\db-rebuild.log`（全部 SQL exit 0）。
- 不自动删除或覆盖 `F:\hse-local-test\pgdata`；停止隔离 PG 使用 `pg_ctl -D F:\hse-local-test\pgdata -m fast stop`，不影响其他端口 PG 实例。
- 测试产生的合成数据仅保留在隔离库中；未向任何远端/生产库上传测试数据。
