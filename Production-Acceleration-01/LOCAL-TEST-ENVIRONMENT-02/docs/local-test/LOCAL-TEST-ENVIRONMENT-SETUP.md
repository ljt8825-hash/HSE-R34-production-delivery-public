# HSE 本机隔离测试环境搭建说明（LOCAL-TEST-ENVIRONMENT-SETUP）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02
- 日期：2026-12-30
- 基线：`ebb41f820c97d1fa55fe2941b102eeca90850fc9` → 候选代码提交 `4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`
- 工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 证据根：`F:\hse-local-test`

## 1. 实际选型

| 方案 | 状态 | 说明 |
| --- | --- | --- |
| Docker Desktop + Compose | NOT_AVAILABLE / NOT_RUN | 本机未安装 Docker；不擅自安装需管理员权限软件，不为形式阻断测试 |
| 本机隔离 PostgreSQL 17 + 原生 Node 22 | **已采用并实测 PASS** | `F:\hse-local-test\pgdata`、`127.0.0.1:55436`、trust、仅 `test_*` 库 |

## 2. 隔离边界与安全检查

- PostgreSQL：`F:\hse-local-test\pgdata` 独立数据目录，端口 `55436`（非默认 5432、非既有实例端口 5432/15854/55433）；监听 `127.0.0.1`；用户 `postgres`，本机 trust 无密码；测试专用 `fsync=off`、`synchronous_commit=off`、`full_page_writes=off`。
- 数据库名：只允许 `^test_[A-Za-z0-9_]+$`，拒绝 `safety_dashboard`、`test_prod`、`postgres`、`template0/1` 等；不连接腾讯云正式库，不复制正式库数据。
- 配置：所有测试命令显式传 `DB_HOST=127.0.0.1`、`DB_PORT=55436`、`DB_NAME=test_*`、`DB_USER=postgres`；`jest.integration.config.js` globalSetup 二次 fail-closed 校验；未读取/打印/上传生产密码、Token、密钥。
- 数据：初始化只由正式 SQL + 迁移 + 合成种子 `server/scripts/local-test-seed.sql` 构成；合成 QA 账号口令 `Hse@2026Test`（仅本地合成），无生产个人信息。
- 保护：未修改 `G:\hse-dashboard`、`D:\WeChatProjects\miniprogram-1`、main、PR #7、正式数据库/服务器/配置；未部署/切流；未开放 D-1~D-6；自动考核默认关闭；未改权限体系。

## 3. 目录与端口

| 项目 | 值 |
| --- | --- |
| 测试根 | `F:\hse-local-test` |
| PG 数据 | `F:\hse-local-test\pgdata` |
| PG 日志 | `F:\hse-local-test\logs\postgres.log` |
| 日志根 | `F:\hse-local-test\logs`（Task02 主要日志 `r2-*`） |
| 模板库 | `test_hse_template_r2_01`（199 tables / 13 views） |
| 空白验证库 | `test_hse_final_blank_02` |
| Worker 运行库 | `test_hse_worker_runtime_02` |
| R03 题库 | 9 个 `test_hse_r03_*` / `test_hse_t0b_*` 库（从最终模板克隆） |
| 普通 PG 集成 | `run-local-pg-integration.ps1` 按套件映射到显式授权 `test_*` 库（默认未映射套件自动 `test_hse_it_*`，仍经测试自身 `REQUIRED_DB/EXPECTED_DB` 校验） |

## 4. 可重复初始化（`server/scripts/local-test-bootstrap.ps1`）

### 4.1 参数

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\local-test-bootstrap.ps1 `
  -DatabaseName test_hse_final_blank_02 -Reset -Port 55436 `
  -LogDirectory F:\hse-local-test\logs\r2-blank-init
```

- `-DatabaseName` 必填、必须 `test_*`；
- `-Reset` 仅删除显式指定的隔离 `test_*` 库并重建空白库；
- 默认 `PgHost=127.0.0.1`、`User=postgres`、`PsqlPath=D:\PostgreSQL\17\bin\psql.exe`。

### 4.2 执行内容（固定 70 步，SQL 失败立即中止并非零退出）

1. 校验 host/port/db 安全护栏；
2. 正式基础 SQL：`sql/auth_schema.sql`、`sql/unified_schema.sql`、`server/sql/hse_employee_master_v59_migration.sql`；
3. 正式迁移 runner：`node db/migrations/run-migrations.cjs --up`（001→012，按序、幂等）；
4. 经授权培训结构迁移 CLI；
5. 已审查幂等候选结构 SQL（仅隔离库）；
6. 各业务模块正式迁移 SQL；
7. 合成 QA 种子 `server/scripts/local-test-seed.sql`。

### 4.3 本次实测结果

- 空白库 `test_hse_final_blank_02`：exit 0，`steps=70`，`tables=199`，`views=13`，耗时约 55s；日志 `F:\hse-local-test\logs\r2-blank-init.out`。
- 模板库 `test_hse_template_r2_01`：同样 70 步、199 tables/13 views；日志 `F:\hse-local-test\logs\r2-template-final.out`。
- 重复迁移验证：`DB_NAME=test_hse_final_blank_02 DB_PORT=55436 node db/migrations/run-migrations.cjs --up` exit 0；规范化 schema dump SHA256 前后一致（`1444009D55AF...`，见 `r2-migration-repeat-fingerprint.txt`）。
- 未使用 `local-bootstrap-shims.sql` 伪造正式结构。

## 5. 测试执行入口

### 5.1 Jest 全量单元测试

```powershell
cd F:\hse-production-acceleration-01\worktrees\candidate\server
$env:NODE_ENV='test'
node node_modules\jest\bin\jest.js --runInBand --ci --json --outputFile F:\hse-local-test\logs\r2-unit-final.jest.json *> F:\hse-local-test\logs\r2-unit-final.out
```

结果：172 suites / 2850 tests 全 PASS；原始日志见该路径。

### 5.2 普通 PostgreSQL 集成全量 sweep

```powershell
cd F:\hse-production-acceleration-01\worktrees\candidate\server
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\run-local-pg-integration.ps1 `
  -TemplateDatabase test_hse_template_r2_01 -Port 55436 `
  -OutputDir F:\hse-local-test\logs\r2-final-sweep
```

- 收集 63 个 `jest.integration.config.js` 套件；每套件克隆独立全新 `test_*` 库；结果：38 PASS / 25 FAIL（25 项全部为历史 legacy/旧 API 契约或旧 e2e 夹具，详见 PG 集成报告）。
- 原始日志：`F:\hse-local-test\logs\r2-final-sweep.out`、`summary.json`、`raw\*.out.log` / `*.jest.json`。

### 5.3 R03 PG 9 组 98 用例

```powershell
cd F:\hse-production-acceleration-01\worktrees\candidate\server
$env:DB_PORT='55436'; $env:ALLOW_INTEGRATION_TESTS='true'; $env:NODE_ENV='test'
node scripts\run-r03-pg-suite.cjs --out-dir F:\hse-local-test\logs\r2-r03-final
```

- 结果：`suite-summary.json` pass=true；G1 17/17、G2 32/32、G3 7/7、G4 8/8、G5 13/13、G6 7/7、G7 6/6、G8 3/3、G9 5/5（98/98 PASS）。

### 5.4 Worker 真实运行/恢复

```powershell
cd F:\hse-production-acceleration-01\worktrees\candidate\server
node scripts\run-local-worker-runtime-test.cjs --port 55436 --output-dir F:\hse-local-test\logs\r2-worker
```

- 结果：脚本 exit 0，`worker-runtime-result.json` pass=true；8 个步骤全 OK（含真实消费、幂等重放、失败重试、DB 断连恢复、强杀 Worker 健康检查检测与重启恢复、健康检查 DB 不可达）。
- Worker 仅用本地 Mock 飞书模块（`server/test/local-worker/mockFeishuClient.cjs`，无外网调用、无生产 Token），不改变正式 Feishu 异步只读边界。

### 5.5 前端构建

```powershell
cd F:\hse-production-acceleration-01\worktrees\candidate\安全看板vben
pnpm --filter @vben/web-naive build *> F:\hse-local-test\logs\r2-frontend-build.out
```

- 结果：exit 0，`✓ built`（约 686s）；构建产物在候选前端工作树，仅验证构建，不改 Vben 核心。

## 6. 失败排查与安全护栏说明

- `run-local-worker-runtime-test.cjs` 首次运行时测试自身 Pool 未监听 `error` 事件，被 `pg_terminate_backend` 断连触发 `57P01` 未捕获异常；已修复脚本（`pool.on('error', () => {})`）后重跑 8/8 通过；这是测试脚本问题，不是 Worker 缺陷。
- 所有数据库连接目标均检查为 `127.0.0.1:55436` 的 `test_*`；未发现测试配置指向生产库。
- 公开上传前扫描仅发送本机合成/证据文件，不包含生产密钥、真实个人信息或生产数据。
