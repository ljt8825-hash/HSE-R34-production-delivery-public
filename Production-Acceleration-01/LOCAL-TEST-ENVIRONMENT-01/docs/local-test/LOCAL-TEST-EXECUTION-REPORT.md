# HSE 本机隔离测试执行报告（LOCAL-TEST-EXECUTION-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 执行日期：2026-12-30（Asia/Shanghai）
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 起始基线：HEAD `009debc40219a0dce88f92b5e109da5181398b94` / Tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`
- 执行环境：Windows 11 专业版 + PowerShell 7.6.4 + Node v22.23.2 + PostgreSQL 17.10（本机隔离实例 127.0.0.1:55436/test_hse_local_01）；无 Docker/WSL。
- 原始日志目录：`F:\hse-local-test\logs\`

## 1. 测试执行结果总表

| # | 测试项 | 实际命令（摘要） | 起止/耗时 | 退出码 | 结果数量 | 原始日志 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Jest 全量（单元/静态/Worker 单测等） | `npm test -- --runInBand`（NODE_ENV=test，TEMP/TMP=F:\hse-local-test\tmp） | 耗时 308.7s，2026-12-30 晚间 | 0 | 172 suites passed / 2850 tests passed / 0 failed | `logs\jest-full.log` | `PASS` |
| 2 | 已知问题专项：Sprint-05 PG Outbox 链路（原 3 项失败） | `npx jest --config jest.integration.config.js --runInBand --runTestsByPath __tests__/sprint05-pg-outbox-chain.test.js ...` | 21.8s（与 #3 合计） | 0 | Sprint-05 3/3 passed | `logs\pg-integration-targeted.log`、`logs\pg-integration-sprint05.log` | `PASS`（需本机 shim 补齐基础表/列，见 PG 报告） |
| 3 | 定向 PG 集成：external-record-map 并发 | 同上，含 `__tests__/external-record-map-concurrency.integration.test.js` | 同上 | 0 | 2 suites passed / 9 tests passed | `logs\pg-integration-targeted.log` | `PASS` |
| 4 | Worker PG 运行时专项（13 用例） | `npx jest --config jest.r03-pg.config.js --runInBand --runTestsByPath __tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js` | 4.2s | 0 | 13/13 passed | `logs\worker-runtime-pg-test.log` | `PASS`（修复测试端口硬编码后） |
| 5 | 普通非 unit PG 全量集成（64 文件） | `npx jest --config jest.integration.config.js --runInBand` | 60.8s | 1 | 仅 1 个通过、40 个失败后因脚本 `process.exit(1)` 中止；无完整汇总 | `logs\pg-integration-full.log` | `FAIL`（环境 schema 不完整导致，未计为通过；详见第 3 节） |
| 6 | 后端语法检查 | `node --check app.js` | <1s | 0 | - | 本次命令输出 | `PASS` |
| 7 | Worker/健康检查语法检查 | `node --check scripts/run-outbox-worker.cjs`；`node --check scripts/outbox-worker-healthcheck.cjs` | <1s | 0/0 | - | 本次命令输出 | `PASS` |
| 8 | 前端生产构建 | 在 `安全看板vben` 执行 `pnpm --filter @vben/web-naive build` | 441.7s（vite built in 4m31s） | 0 | dist 429 文件 | `logs\frontend-build.log` | `PASS`（有非阻断告警：VITE_APP_TITLE 未定义、chunk >500kB） |
| 9 | DB 迁移台账/幂等 | `node db\migrations\run-migrations.cjs --up` 两次 | 首次+复跑均 <5s | 0/0 | 首次 7 条登记；复跑输出 `[]` | `logs\migrations-up-clean.log`、`logs\migrations-repeat.log` | `PASS`（在本地 shim 前提下） |
| 10 | 测试库完整重建 | `dropdb` + `createdb` + 11 个 SQL + 迁移 runner | 约数十秒 | 0（main 迁移 SQL 均 0；unified_schema 含已知历史视图 ERROR 但进程 exit 0） | 11 个 SQL 命令 exit 0；unified_schema 日志有 `file_records/import_logs does not exist` 错误；迁移 7 条 | `logs\db-rebuild.log` | `PASS_WITH_GAPS`（本地 shim 补齐后可用，仓库自洽性缺口见 PG 报告） |
| 11 | 后端真实启动/健康接口 | `node app.js`（NODE_ENV=development，PORT=15872） | 启动约 2s | 0（服务进程） | `GET /api/health` HTTP 200 | `logs\backend.dev.out.log` | `PASS` |
| 12 | Worker 真实消费/异常恢复/DB 断连恢复 | 见 `LOCAL-WORKER-RUNTIME-REPORT.md` | 见该报告 | 见该报告 | 见该报告 | `logs\worker-*.log`、`logs\outbox-heartbeat.json` | `PASS`（修复 1 处候选缺陷后） |
| 13 | Docker Compose 配置检查/容器实测 | 本机无 docker/docker-compose | - | - | - | - | `NOT_RUN`（环境不具备，未伪造） |
| 14 | 微信小程序编译/运行 | 仅盘点未运行 | - | - | - | `logs\inventory-raw.txt` | `NOT_RUN`（只读保护，不覆盖 D 盘） |

> 说明：`NOT_RUN` 项未写成 `PASS`；#5 全量非 unit 集成失败已如实记录，不把定向通过冒充全量通过。

## 2. 关键执行证据

### 2.1 Jest 全量

日志末尾（`F:\hse-local-test\logs\jest-full.log`）：

```text
Test Suites: 172 passed, 172 total
Tests:       2850 passed, 2850 total
Snapshots:   0 total
Time:        298.824 s
Ran all test suites.
```

- 执行完成后 Jest 改写了 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`，已用 `git checkout -- docs` 恢复，不纳入交付修改。
- 含 Worker/权限/业务边界相关单元测试（如 `r03-closure-outbox-sync.unit.test.js`、`r04-feishu-write-governance.unit.test.js`、`r04-t0b-pkg2-worker-di.unit.test.js` 等），均在全量结果中通过。

### 2.2 定向 PostgreSQL 集成与 Sprint-05 原失败项

`logs\pg-integration-targeted.log`：

```text
[integration-gate] OK: 数据库门控通过
PASS __tests__/external-record-map-concurrency.integration.test.js (20.352 s)
PASS __tests__/sprint05-pg-outbox-chain.test.js
Test Suites: 2 passed, 2 total
Tests:       9 passed, 9 total
Time:        21.782 s
```

Sprint-05 3 个用例实际通过（`logs\pg-integration-sprint05.log`）：

```text
√ 正常链路与幂等：v1 training/submit 同事务写 PG 与 Outbox，Worker 同步 Mock 飞书且重复请求不产生重复远端副本
√ 失败→重试→恢复：Mock 飞书首次 503 不破坏 PG 正式记录，Outbox 进入 retry_wait 后重试成功
√ 审核更新产生新 Outbox 版本并同步更新同一条 Mock 飞书记录，不新建副本
Tests: 3 passed, 3 total
```

### 2.3 Worker PG 运行时专项

`logs\worker-runtime-pg-test.log`：

```text
PASS __tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js
Test Suites: 1 passed, 1 total
Tests:       13 passed, 13 total
Time:        4.248 s
```

覆盖：网络阶段不持锁、SKIP LOCKED 并发领取、租约崩溃恢复、慢请求心跳续租、有界重试、不可重试终态、重放权限（admin/viewer/匿名）、runtime 启停与独立 `--once` 子进程。

### 2.4 前端构建

`logs\frontend-build.log` 末尾：

```text
✓ built in 4m 31s
```

- 退出码 0，耗时 441.7s；`dist` 429 个文件；无编译错误。
- 警告：`%VITE_APP_TITLE% is not defined`；部分 chunk >500kB，不阻断构建，建议后续优化。

## 3. 普通非 unit PG 全量集成失败说明（如实记录）

- 尝试命令：`npx jest --config jest.integration.config.js --runInBand --runTestsByPath ...全部 64 个文件`。
- 实际结果：60.8s 后退出码 1；日志中 `PASS` 仅 1 个（`external-record-map-concurrency.integration.test.js`），`FAIL` 40 个；随后 `__tests__/hse-employee.roster-position.test.js` 作为独立自定义脚本调用 `process.exit(1)` 直接中止进程，导致无标准 Jest 汇总。
- 根因（已核实）：
  1. 本机测试库是按候选仓库现有 SQL 从零构建的最小结构，不含生产库完整历史业务表/视图；大量测试在该最小库上因缺表/缺视图/缺列失败。
  2. 部分普通集成测试在失败清理异常时甚至破坏了测试库 schema（本次全量失败后发现 `employee` 等表被测试清理流程删除，随后已用 `dropdb/createdb` + 全部 SQL 完整重建，重建后定向测试恢复通过；说明隔离测试库不得与生产复用且需重建脚本）。
  3. `hse-employee.roster-position.test.js` 被 integration 配置收集但内部直接 `process.exit`，会中断整套测试，属测试治理问题；本次未修改为大规模测试重构。
- 处理：不将全量非 unit 结果计为 PASS；以定向真实 PG 集成（Sprint-05 + 外部映射并发 + Worker 运行时 13 项）作为本机可证明范围，并将“仓库缺少完整生产基线 schema / 完整非 unit 集成不可从零自洽”列为发布前阻断项（P0/P1）。
- 测试后重建：`F:\hse-local-test\logs\db-rebuild.log` 记录 11 个 SQL 进程 exit 0，但其中 `unified_schema.sql` 虽 exit 0 仍有 `file_records`/`import_logs` 不存在的视图 ERROR（psql 默认继续执行），说明仓库 SQL 本身不能完整自洽；在本地 shim 补齐后定向套件重新执行通过；测试库现保留最小合成数据（employee 1 条、outbox 1 条）。

## 4. 后端/前端/接口与数据一致性验证摘要

| 检查 | 实际结果 | 状态 |
| --- | --- | --- |
| `/api/health` | HTTP 200，`{"code":0,"data":{"status":"ok","environment":"development"}}` | PASS |
| 数据库连接 | 启动日志 `[DB] PostgreSQL 连接池初始化成功`；`[MaterialPrice] 表 hse_material_price 已就绪` | PASS |
| 后端断库恢复 | PG fast stop 后进程存活；PG 重启后 `/api/health` HTTP 200（uptime 261s） | PASS |
| 业务事务链 | Sprint-05 测试验证 Express API→PG 业务记录+Outbox 同事务→Worker→Mock 飞书→映射幂等 | PASS（测试内真实 PG + mock 飞书） |
| 权限 | Sprint-05 / Worker PG 测试含 JWT admin/viewer/匿名权限；全量 Jest 含权限单测通过 | PASS（范围见说明；D-1~D-6 保守关闭未开放） |
| 自动考核默认关闭 | 后端启动日志 `[assessment-scheduler] 自动考核已停用（HSE_AUTO_ASSESSMENT_ENABLED 未显式置 true，fail-closed）` | PASS |
| AI 辅助人工确认边界 | 代码检索可见 `services/aiService.js:167`、`aiPromptRegistry.js`、`aiReviewService.js` 明确“仅参考建议，最终由人工审核确认”/人工审核闭环；未修改 | 静态核对 PASS（未做真实 AI 外网调用） |
| 旧 H5/旧 Worker 双写 | 本机 Worker 仅启用独立 `run-outbox-worker.cjs`，后端 `FEISHU_SYNC_ENABLED=false` 未启用内嵌 Outbox（需双开关）；未启动旧 H5/旧 Worker | 未发现双写；旧 H5 运行未测 `NOT_RUN` |

## 5. 修改范围

本次候选分支修改仅 2 个文件（另新增本机测试脚本与报告）：

1. `server/scripts/run-outbox-worker.cjs`：`createOwnPool()` 为 pg Pool 增加 `error` 事件监听，避免 DB 断开时空闲连接 'error' 未捕获导致 Worker 进程直接崩溃；仅输出脱敏错误摘要，不退出、不吞掉健康判定。
2. `server/__tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js`：独立子进程测试不再硬编码 `DB_PORT=5432`，改为读取当前隔离测试端口 `process.env.DB_PORT`，使 Worker PG 专项可在非默认隔离端口运行（不降低断言与门禁）。
3. 新增 `scripts/local-test/*`（可重复本机测试脚本与 fixture/shim SQL，仅测试用途，不用于生产）。
4. 新增 `docs/local-test/*.md` 六份报告。

未改：main、PR #7、G:\hse-dashboard、腾讯云生产库/配置、正式服务、D 盘小程序、Vben 核心、权限系统主体、历史业务代码、正式 workflow 权限；未引入新依赖；未上传生产密钥/真实个人信息/未授权生产数据。
