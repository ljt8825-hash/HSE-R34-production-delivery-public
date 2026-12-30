# HSE 本机隔离测试执行报告（LOCAL-TEST-EXECUTION-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02（数据库基线统一与完整 PostgreSQL 集成测试闭环）
- 执行日期：2026-12-30（Asia/Shanghai）
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 候选分支：`integration/hse-production-acceleration-01`
- 起点基线：`ebb41f820c97d1fa55fe2941b102eeca90850fc9`
- 候选代码提交：`4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`（Tree `3d75256a23ccefb211e1797e69a5423e286ca817`，Parent `ebb41f820c97d1fa55fe2941b102eeca90850fc9`）
- 运行形态：原生 Windows Node.js 22.23.2 + 隔离 PostgreSQL 17.10（127.0.0.1:55436，test_* 库）；Docker 未安装，Docker 专属项 `NOT_RUN`

## 1. 执行结果总览

| 测试项 | 命令入口 | 结果 | 通过/失败/未执行 | 原始日志 |
| --- | --- | --- | --- | --- |
| 空白隔离库正式初始化 | `server/scripts/local-test-bootstrap.ps1 -DatabaseName test_hse_final_blank_02 -Reset -Port 55436` | **PASS** | 70 steps，199 tables，13 views，exit 0，约 55s | `F:\hse-local-test\logs\r2-blank-init.out` |
| 正式迁移重复执行 | `DB_NAME=test_hse_final_blank_02 DB_PORT=55436 node db/migrations/run-migrations.cjs --up` | **PASS** | exit 0；规范化结构 SHA256 前后一致 | `r2-migration-repeat.out`、`r2-migration-repeat-fingerprint.txt`、`r2-schema-before/after-mig-repeat.sql` |
| Schema 结构指纹比对 | `pg_dump --schema-only` + 去随机 restrict 行 SHA256 | **PASS** | before=after=`1444009D55AF...` | `r2-migration-repeat-fingerprint.txt` |
| Jest 全量单元测试 | `node node_modules/jest/bin/jest.js --runInBand --ci` | **PASS** | 172 suites PASS / 0 fail；2850 tests PASS / 0 fail | `F:\hse-local-test\logs\r2-unit-final.out`、`r2-unit-final.jest.json` |
| R03 PG 专项（9 组） | `node scripts/run-r03-pg-suite.cjs --out-dir F:\hse-local-test\logs\r2-r03-final` | **PASS** | 9/9 组 PASS；98/98 用例 PASS；exit 0 | `r2-r03-final\suite-summary.json` 及各组日志 |
| 普通 PG 集成全量 sweep | `scripts/run-local-pg-integration.ps1 -TemplateDatabase test_hse_template_r2_01 -Port 55436` | **PASS_WITH_LEGACY_FAILURES**（完整结果：38 PASS / 25 FAIL） | 63 套件；371 用例通过 / 117 失败；25 项为历史 legacy/旧 API/旧 e2e 夹具 | `r2-final-sweep.out`、`summary.json`、`raw\*` |
| Worker 真实运行/恢复专项 | `node scripts/run-local-worker-runtime-test.cjs --port 55436 --output-dir F:\hse-local-test\logs\r2-worker` | **PASS** | 8/8 步骤 PASS；含真实消费、重试、幂等、DB 断连恢复、强杀重启恢复、健康检查故障识别 | `r2-worker\worker-runtime-result.json` 及各 worker 日志 |
| Express 后端启动 + 健康接口 | `NODE_ENV=development DB_NAME=test_hse_template_r2_01 ... node app.js` + GET `/api/health` | **PASS** | HTTP 200，`{"code":0,"data":{"status":"ok"...}}`；启动日志显示自动考核默认关闭 fail-closed、WPS 调度器未启动 | `r2-express-start.out`、`r2-express-start.err` |
| 前端生产构建 | `pnpm --filter @vben/web-naive build` | **PASS** | exit 0，`✓ built` 约 686s | `r2-frontend-build.out` |
| 后端语法检查 | `node --check app.js` 及关键修改文件 | **PASS** | 全部 exit 0 | 本报告第 3 节 |
| Docker Compose 配置/运行 | Docker 未安装 | `NOT_RUN` | 未执行，不伪造通过 | — |

## 2. 逐项命令、时间、退出码与日志

### 2.1 空白库初始化（Task D）

- 命令：`pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\local-test-bootstrap.ps1 -DatabaseName test_hse_final_blank_02 -Reset -Port 55436 -LogDirectory F:\hse-local-test\logs\r2-blank-init`
- 退出码：0
- 输出摘要：`[summary] steps=70 database=test_hse_final_blank_02 tables=199 views=13 elapsed_ms=54849`
- 日志：`F:\hse-local-test\logs\r2-blank-init.out`（逐步骤日志另存 `r2-blank-init\bootstrap-*.log`）
- 说明：仅使用正式 SQL + 正式迁移 + 合成种子；无 `local-bootstrap-shims.sql`；SQL 错误会中止并 exit 1。

### 2.2 迁移重复执行与结构指纹

- 重复迁移命令：`node db/migrations/run-migrations.cjs --up`（`DB_HOST=127.0.0.1 DB_PORT=55436 DB_USER=postgres DB_NAME=test_hse_final_blank_02`）
- 退出码：0
- 结果：无待执行新迁移，不破坏结构；`pg_dump --schema-only` 去随机 `\restrict` 行后 SHA256：
  - before = `1444009D55AF67AEFA21C73C953219EAAC07CF5005E4F71E964E6EF4BDCF1BCB`
  - after = `1444009D55AF67AEFA21C73C953219EAAC07CF5005E4F71E964E6EF4BDCF1BCB`
  - `identical=True`
- 日志：`r2-schema-before-mig-repeat.sql`、`r2-schema-after-mig-repeat.sql`、`r2-migration-repeat.out`、`r2-migration-repeat-fingerprint.txt`。

### 2.3 Jest 全量单元测试

- 命令：`cd server; $env:NODE_ENV='test'; node node_modules\jest\bin\jest.js --runInBand --ci --json --outputFile F:\hse-local-test\logs\r2-unit-final.jest.json *> F:\hse-local-test\logs\r2-unit-final.out`
- 退出码：0；耗时约 155s
- 结果：`Test Suites: 172 passed, 172 total`；`Tests: 2850 passed, 2850 total`
- 说明：首次全量执行有 10 suites/24 tests 失败，均为 B1 数据模型改造后的旧 fake DB/旧断言（`activityService/attachmentService` 员工查询、T3 审计 JSON、R03 治理文件计数）。已按新组织模型更新测试（未降低授权/状态/幂等断言），并重新生成 `t3-schema-compat-audit.json`；提交候选代码后全量重跑全 PASS。`docs/.../fix09-unit-evidence.json` 会被测试自动改写时间戳，已恢复为 HEAD 版本，不作为本次业务改动提交。

### 2.4 R03 PG 9 组 98 用例

- 准备：先用最终模板重建 9 个 R03 专库（`test_hse_r03_impl_01`、`test_hse_t0b_a_failclosed_01`、`test_hse_t0b_int_fix01_01`、`test_hse_t0b_pkg1_01`、`test_hse_t0b_pkg2_01`、`test_hse_t0b_pkg3_01`、`test_hse_t0b_pkg4_01`、`test_hse_t0b_e_schema_01`、`test_hse_t0b_d_reconcile_01`）。
- 命令：`$env:DB_PORT='55436'; $env:ALLOW_INTEGRATION_TESTS='true'; $env:NODE_ENV='test'; node scripts\run-r03-pg-suite.cjs --out-dir F:\hse-local-test\logs\r2-r03-final`
- 退出码：0；`suite-summary.json` `pass=true`
- 分组结果：G1 17/17、G2 32/32、G3 7/7、G4 8/8、G5 13/13、G6 7/7、G7 6/6、G8 3/3、G9 5/5；各组 `rowCountsUnchanged=true`。
- 日志：`F:\hse-local-test\logs\r2-r03-final\suite-summary.json`、`group-*/`、`raw/` 原始 stdout/stderr/jest json。

### 2.5 普通 PG 集成全量 sweep

- 命令：`pwsh -NoProfile -ExecutionPolicy Bypass -File scripts\run-local-pg-integration.ps1 -TemplateDatabase test_hse_template_r2_01 -Port 55436 -OutputDir F:\hse-local-test\logs\r2-final-sweep`
- 退出码：脚本按完整 sweep 记录结果（summary 落盘）；实际 63 套件逐一执行，`PASS 38 / FAIL 25`。
- 用例统计：总 644，通过 371，失败 117；另有 2 个 legacy suite 0/0 运行失败（计入 25 suites FAIL）。
- 通过范围：全部当前 R03/业务闭环/权限/移动端/Outbox/写入校验/W2B 套件；详细列表与 25 项失败逐条根因见 `LOCAL-POSTGRESQL-INTEGRATION-REPORT.md`。
- 原始日志：`r2-final-sweep.out`、`r2-final-sweep\summary.json`、`r2-final-sweep\raw\`（63×2 文件）。
- **诚实声明**：未将历史 legacy 失败跳过或改 Mock；完整 PG 套件不是全绿，但当前正式候选门禁套件全部 PASS。

### 2.6 Worker 真实运行/恢复（详见 Worker 专项报告）

- 命令：`node scripts\run-local-worker-runtime-test.cjs --port 55436 --output-dir F:\hse-local-test\logs\r2-worker`
- 退出码：0；`worker-runtime-result.json.pass=true`；8/8 steps OK。
- 修复记录：首次运行测试脚本自身 `Pool` 未监听 error 导致 `57P01` 未捕获异常；已在本地测试脚本补 `pool.on('error', () => {})`，清理孤儿 Worker 进程后重跑 8/8 PASS。
- 日志：`r2-worker.out`、`r2-worker\worker-runtime-result.json`、`worker-1-initial.*`、`worker-2-restarted.*`、`worker-heartbeat.json`。

### 2.7 Express 后端启动验证

- 启动环境：`NODE_ENV=development`、`DB_HOST=127.0.0.1`、`DB_PORT=55436`、`DB_USER=postgres`、`DB_NAME=test_hse_template_r2_01`、`DB_PASSWORD=local-trust-nonempty-placeholder`、`PORT=15872`、合成本地 JWT secret（仅测试）。
- 结果：`GET http://127.0.0.1:15872/api/health` → HTTP 200，`{"code":0,"data":{"status":"ok",...}}`。
- 启动日志关键边界证据：
  - `[assessment-scheduler] 自动考核已停用（HSE_AUTO_ASSESSMENT_ENABLED 未显式置 true，fail-closed）；定时调度未注册`
  - `[wps-pull] SCHEDULER_ENABLED 未显式设为 true，调度器未启动（显式双闸，fail-closed）`
- 日志：`F:\hse-local-test\logs\r2-express-start.out`、`r2-express-start.err`。进程验证后已停止，不残留常驻服务。

### 2.8 前端构建

- 命令：`cd 安全看板vben; pnpm --filter @vben/web-naive build *> F:\hse-local-test\logs\r2-frontend-build.out`
- 退出码：0；耗时 686s；输出 `✓ built in 7m`（含大部分 chunk 体积 warning，不阻断构建）。
- 日志：`F:\hse-local-test\logs\r2-frontend-build.out`。仅构建候选目录，未修改 `G:\hse-dashboard`、未改 Vben 核心。

### 2.9 后端语法/静态检查

- `node --check app.js` exit 0
- `node --check services/mobileV1OpsService.js` exit 0
- `node --check services/activityService.js` exit 0
- `node --check services/attachmentService.js` exit 0
- `node --check scripts/run-local-worker-runtime-test.cjs` exit 0
- `node --check db/migrations/run-migrations.cjs` exit 0
- 静态审计：`node scripts/audit-t3-schema-compat.cjs --out db/audit/t3-schema-compat-audit.json` exit 0；occurrences=3512；`r04-t3-schema-compat-audit.unit.test.js` 22/22 PASS；`wps-reverse-write-hard-ban.unit.test.js` 45/45 PASS（合计 67/67）。

## 3. 已修改代码/脚本/测试清单（全部在候选分支提交 `4bbf394`）

- 数据库/迁移：`server/db/migrations/006_r04_dual_deploy_audit_table.sql`、`011_legacy_core_schema.sql`、`012_runtime_module_tables.sql`、`sql/unified_schema.sql`、`server/sql/hse_base_data_v69_migration.sql`、`hse_chain_v42_migration.sql`、`hse_core_v1_migration.sql`、`hse_statistics_v50_migration.sql`、`hse_workflow_v43_migration.sql`、`sprint5_6_employee_master_migration.sql`、`sql/migrate_emergency_objectives.sql`。
- 业务兼容修复：`server/services/activityService.js`、`attachmentService.js`、`mobileV1OpsService.js`（canonical 状态显示映射）、`server/scripts/r04-legacy-migration.cjs`。
- 本机测试资产：`server/scripts/local-test-bootstrap.ps1`、`local-test-seed.sql`、`run-local-pg-integration.ps1`、`run-local-worker-runtime-test.cjs`、`server/test/local-worker/mockFeishuClient.cjs`、`mockFieldResolver.cjs`、`server/test/uuid-cjs-shim.cjs`、`server/__tests__/r03-pg/_orgFixture.cjs`（因 `.gitignore _*.cjs` 需 `git add -f`）。
- 测试适配：`server/jest.integration.config.js`（uuid shim + 独立 roster-position 脚本排除）；11 个 R03 测试文件；`p1-backend-role-canonicalization`、`trainingUsability03A`、`hazardProductionScope`、`legacy-hazard-read-permission-closure`、`identity-no-name-inference`、`specialInspectionBusinessClosure`、`specialInspectionFix01`、`trainingBusinessClosure`、`w2b01`、`w2b17`、`w2b22`、`sprint04-mobile-v1`、`sprint05-pg-outbox-chain`；6 个单元测试 fake DB/断言适配；`test-governance-config` 与 `r04-t3-schema-compat-audit.unit.test.js` 更新并重新生成审计 JSON。
- 边界：`G:\hse-dashboard` 0 修改；`D:\WeChatProjects\miniprogram-1` 0 修改；未改 main/PR #7/生产库/正式服务/权限；未新增生产依赖；未上传代码到远端 HSE。

## 4. 结论

- 技术执行结果：**TECHNICAL_CANDIDATE_READY**（Schema 基线/迁移/空白库/重复迁移/R03/Jest/Worker/前端构建/当前 PG 业务套件全部真实 PASS；普通 PG 全量中存在 25 项历史 legacy 测试失败已如实披露，未宣称 PG 全量全绿）。
- 生产状态：**PRODUCTION_NOT_READY**（未执行生产库/生产部署/生产验证，尚需独立验收与发布审批流程）。
