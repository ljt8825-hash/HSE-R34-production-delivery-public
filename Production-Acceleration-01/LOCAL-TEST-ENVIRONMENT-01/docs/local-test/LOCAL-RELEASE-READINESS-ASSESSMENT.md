# HSE 本机隔离测试发布就绪评估（LOCAL-RELEASE-READINESS-ASSESSMENT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 评估日期：2026-12-30（Asia/Shanghai）
- 评估范围：本机隔离测试环境建设、真实 Express/Worker 运行、Worker 异常恢复、PostgreSQL 集成、构建与权限/业务边界检查。
- 约束：本报告仅评估技术证据，不代替发布审批，不宣布生产上线 READY。

## 1. 最终状态

| 字段 | 判定 |
| --- | --- |
| 最终回执状态 | `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE` |
| 技术状态 | `PASS_WITH_GAPS` |
| 生产状态 | `PRODUCTION_NOT_READY` |
| 是否具备进入正式生产发布审批条件 | **否**（存在未闭合 P0 Schema/可部署性缺口；Docker 运行态门禁/回滚实测 `NOT_RUN`，全量非 unit PG 集成 `FAIL`） |

## 2. 本机环境与运行结论总表

| 问题 | 结论 | 证据 |
| --- | --- | --- |
| 本机环境盘点结果 | Windows 11 专业版 64 位 10.0.26300 / i5-12400 6C12T / 31.72GB / PowerShell 7.6.4 / Git 2.54.0 / Node v22.23.2 / npm 10.9.8 / pnpm 10.33.4 / PostgreSQL 17.10；Docker、WSL 发行版未安装；G 盘空间低改用 F:\hse-local-test | `LOCAL-ENVIRONMENT-INVENTORY.md`、`logs\inventory-raw.txt` |
| 是否成功建立隔离测试环境 | 是：独立 PG 17.10@127.0.0.1:55436、独立库 `test_hse_local_01`、独立端口 15872、合成数据、本地飞书桩；未连接腾讯云正式库/未复制正式数据 | `LOCAL-TEST-ENVIRONMENT-SETUP.md`、`logs\postgres.log` |
| 实际用 Docker 还是原生本机运行 | **原生本机运行**（Windows Node 进程 + 本机独立 PostgreSQL）；Docker Compose 未使用 | `LOCAL-TEST-ENVIRONMENT-SETUP.md` |
| PostgreSQL 是否真实启动 | 是（17.10，127.0.0.1:55436，psql 实测 `17.10\|postgres\|55436`） | `logs\initdb.log`、`logs\postgres.log` |
| HSE 后端是否真实启动 | 是：`node app.js` PID 12724/42060，`/api/health` HTTP 200，日志确认 PG 连接与自动考核默认关闭 | `logs\backend.dev.out.log` |
| Worker 是否真实消费过任务 | 是（原生 Node + 真实 PG + 本地文件型飞书客户端桩）：`--once` claimed=1/done=1；outbox id=1 done；external_record_map rec_local_0001 synced | `logs\worker-once.log`、`LOCAL-WORKER-RUNTIME-REPORT.md` |
| Worker 异常恢复是否通过 | 是（原生进程级）：强杀后健康检查 exit 1（HEARTBEAT_STALE），重启后 exit 0；DB 停止后修复版进程存活、恢复后自动 healthy 且继续消费 | `LOCAL-WORKER-RUNTIME-REPORT.md`、`logs\worker-db-recovery.err.log` |
| 数据库断开恢复是否通过 | 是（修复 1 个候选缺陷后）：修复前 Worker 因 pg Pool 'error' 未捕获崩溃；修复后 PG 断开 10s 进程存活、健康检查 `DB_UNREACHABLE`，PG 重启后自动恢复 healthy，事件 id=4 被消费 | `LOCAL-WORKER-RUNTIME-REPORT.md`、`logs\worker-loop-restart.err.log` |
| Jest 全量测试结果 | `PASS`：172 suites / 2850 tests passed，exit 0，耗时 308.7s | `logs\jest-full.log` |
| PostgreSQL 集成测试结果 | 定向 `PASS`：Sprint-05 3/3（原 3 项失败已通过本地 shim 恢复）、external-record-map 并发 6 项共 9/9、Worker PG 运行时专项 13/13；**普通非 unit PG 全量集成 `FAIL`**（1 pass/40 fail 后中止，缺完整基础 schema） | `logs\pg-integration-targeted.log`、`logs\worker-runtime-pg-test.log`、`logs\pg-integration-full.log` |
| 前端构建结果 | `PASS`：`pnpm --filter @vben/web-naive build` exit 0，耗时 441.7s，dist 429 文件；仅非阻断告警 | `logs\frontend-build.log` |
| 已修复问题 | ① `server/scripts/run-outbox-worker.cjs`：为独立 pg Pool 增加 `error` 监听，修复 DB 断连时 Worker 未捕获异常崩溃，实测 DB 断连恢复自动继续消费；② `server/__tests__/r03-pg/r04-t0b-pkg2-outbox-runtime.test.js`：去除子进程测试硬编码 DB_PORT=5432，改为跟随隔离环境端口，13/13 通过 | 见 `patch\LOCAL-TEST-CANDIDATE-FIX.patch` |
| 尚未解决 P0/P1 | P0：候选仓库 SQL/迁移不自洽（`employee.department` 缺失与运行时代码冲突；`sys_operation_log` 版本冲突使 006 失败；`unified_schema.sql` 缺 `file_records/import_logs`；`hse_org_unit/employee_assignment` 无 CREATE 定义）；Docker/Compose 运行态与部署/回滚门禁实测未执行；完整非 unit PG 集成失败。P1：`hse-employee.roster-position.test.js` process.exit 中断全量集成及测试清理可能破坏 schema；前端 `%VITE_APP_TITLE%` 与 chunk 体积告警；小程序 API_BASE 硬编码生产域名且未运行验证 | `LOCAL-POSTGRESQL-INTEGRATION-REPORT.md`、`LOCAL-WORKER-RUNTIME-REPORT.md` |
| Git 候选分支及提交坐标 | 起始/远端基线：branch `integration/hse-production-acceleration-01` @ `009debc40219a0dce88f92b5e109da5181398b94`（tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`）；本次本地新增修复提交见 `LOCAL-TEST-GIT-COORDINATES.txt`（未推送远端 HSE；远端仍指向基线，未擅改） | git 命令输出与交付文件 |
| GitHub 证据上传及逐文件 SHA256 回读结果 | 目标公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public` 的 `Production-Acceleration-01/LOCAL-TEST-ENVIRONMENT-01/`（查询时为 404 不存在，未覆盖他线）；上传 ZIP、SHA256SUMS 与解压文件后逐文件回读，详见 `LOCAL-TEST-REMOTE-READBACK-VERIFICATION.md` | 见交付目录回读报告 |
| 最终技术状态 | `PASS_WITH_GAPS` | 本报告 |
| 是否具备进入正式生产发布审批条件 | **否 — `PRODUCTION_NOT_READY`** | 见第 3 节 |

## 3. 生产就绪阻断项（P0/P1）

### P0（发布前必须闭合）

1. **数据库 Schema/迁移权威基线缺失（P0）**
   - `employee.department`：候选迁移未定义，但 `attachmentService.js:62`、`activityService.js:521`、`r04-legacy-migration.cjs:147`、`sprint05-pg-outbox-chain.test.js:92` 依赖；`mobileV1OpsService.js` 又明确使用 `employee_assignment/hse_org_unit` 新模型。需 DBA 提供生产权威 DDL 并统一模型。
   - `sys_operation_log`：旧 `unified_schema.sql` 建表缺 `user_id`，`006` 期望新版表结构，导致干净迁移链失败。
   - `file_records`/`import_logs` 及 `hse_org_unit`/`employee_assignment` 无完整创建 SQL，仓库无法从零 bootstrap 出可运行生产结构。
   - 证据：`logs\db-rebuild.log`、`logs\pg-integration-full.log`、`LOCAL-POSTGRESQL-INTEGRATION-REPORT.md`。
2. **Docker/Compose 真实运行门禁未验证（P0/P1，环境不具备）**
   - 本机无 Docker/WSL，Compose 启动、容器 Worker 消费、强杀恢复、PG 不可用恢复、部署失败门禁阻断、回滚恢复均 `NOT_RUN`；静态复查 `deploy.sh`/`rollback.sh`/`worker-health-gate.sh`/`ci-cd.yml`/`deploy.yml` 通过（无 `wait_worker_running || true`，部署/回滚均硬门禁，deploy.yml 已降级为构建验证）。
   - 需在具备 Docker 的测试/预发环境完成真实部署与回滚门禁验收，不得以本机原生结果替代。
3. **普通非 unit PG 全量集成为 `FAIL`**
   - 因候选仓库最小 schema 不能支撑完整历史集成测试，且测试脚本 `process.exit` 中断；不能作为“PostgreSQL 集成全部通过”证据。需先解决 P0 schema 基线后重跑全量并纳入验收。

### P1（首发前应处理/记录）

1. `hse-employee.roster-position.test.js` 被 integration 配置收集但在内部 `process.exit(1)`，污染整套测试退出码；部分失败清理可能删表，应治理为独立 runner 或显式清理事务。
2. 前端构建告警：`VITE_APP_TITLE` 未定义；部分 chunk >500 kB（xlsx/echarts/vxe-table 等），不阻断但建议按需拆包。
3. 小程序 `miniprogram/utils/config.ts` 硬编码生产 API 域名；本任务只读未改，后续发布阶段需按环境配置治理；本次未运行微信开发者工具编译验证。
4. 微信小程序/旧 H5 未在隔离环境启动；旧 H5 与旧 Worker 双写风险本次通过“后端 FEISHU_SYNC_ENABLED=false、未启动旧进程”规避，尚未做旧 H5 运行态验证。

## 4. 权限与业务边界复核

| 要求 | 复核结果 | 依据 |
| --- | --- | --- |
| 自动考核默认关闭 | 未启用；启动日志明确 fail-closed：`自动考核已停用（HSE_AUTO_ASSESSMENT_ENABLED 未显式置 true，fail-closed）；定时调度未注册` | `logs\backend.dev.out.log`、`services\assessmentScheduler.js:434` |
| AI 仅辅助，最终合规状态人工确认 | 代码与提示词明确“仅参考性建议，不作为最终结论，最终由人工审核确认”；AI-11 人工审核服务存在；未做真实 AI 外部调用 | `services\aiService.js:167`、`services\aiPromptRegistry.js:30/52/74`、`services\ai\review\aiReviewService.js` 静态核对 |
| D-1~D-6 未授权跨组织权限继续关闭 | 权限中间件 `pendingApprovalGuard.js`、`supervisionScopeGuard.js`、`routes\hse-employee\org-tree.js` 等对未获书面确认的跨组织读取保持 fail-closed；本次未修改权限系统、未开放任何新权限；全量 Jest 权限相关单测通过 | 代码静态检索 + Jest 全量 |
| 旧 H5/旧 Worker 不形成未经批准双写 | 本次只启动独立 `run-outbox-worker.cjs`（单写 PG→飞书桩）；后端 `FEISHU_SYNC_ENABLED=false`，未启动旧 H5/旧 Worker；Worker PG 专项验证并发领取不重复消费 | `LOCAL-WORKER-RUNTIME-REPORT.md`、`logs\worker-runtime-pg-test.log` |
| PostgreSQL 仍是正式业务数据权威来源 | 所有业务记录/Outbox/external_record_map 均在隔离 PG 事务验证；飞书仅为本地桩只读副本；未以飞书反向覆盖 PG；Sprint-05 失败重试未破坏 PG 正式记录 | `logs\pg-integration-sprint05.log` |

## 5. 结论与建议

- 本次已把 HSE 测试从“等待外部测试服务器”转为“用户 Windows 本机可重复运行”，完成了独立本机 PostgreSQL、Express 后端、Outbox Worker 真实进程、真实消费、重试、幂等、强杀/重启、DB 断连恢复、Jest 全量、定向 PG 集成、前端构建和可重复脚本/日志/报告闭环。
- 由于候选仓库自身存在可复现 P0 Schema/迁移缺口、完整非 unit PG 集成失败、Docker 部署/回滚门禁未实测，**生产状态必须判定 `PRODUCTION_NOT_READY`，不具备直接进入正式生产发布审批的条件**；需先闭合 P0/P1 并在具备 Docker 的预发环境重验部署/回滚门禁，再提交独立验收与发布审批。
- 本次未改 main、未合并 PR #7、未改腾讯云正式库/正式服务/正式数据、未自动切流或开启自动考核、未上传生产密钥或真实个人信息；候选分支修改仅限本机测试修复与测试脚本/报告。
