# HSE-RELEASE-GATE-02 技术审查与实施报告

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`，Parent `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`）
- 分支：`integration/hse-production-acceleration-01`
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 本轮前置 HEAD：`69eb16d8694d712f36d18fc03b82e2f058786485`（RG01 文档提交，Tree `4d9bc57bcc97d778f08c947671f74c4825a257d2`，Parent 固定基线 `84ebfeef...`）
- 本轮唯一代码提交 SHA / Tree / Parent：见交付回执 `RELEASE-GATE-02-FINAL-RECEIPT.md` 与 `git/GIT_COORDINATES.txt`（提交后记录；本文件随该提交提交，无法在文件内自引用自身 SHA）
- 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 是否具备进入正式生产发布审批条件：**否（不具备 `RELEASE_APPROVAL_ELIGIBLE`）**

## 1. 本轮目标与完成度

| 任务 | 状态 | 交付物 |
| --- | --- | --- |
| A 原生 Node.js + systemd 部署候选 | **COMPLETED（本机代码/静态/等价进程 PASS；Ubuntu systemd 运行态 `NOT_RUN`）** | `docs/release-gate-02/TASK-A-NATIVE-NODE-SYSTEMD-DEPLOYMENT.md`；`deploy/native/**`；API readiness 与 Worker 单实例健康门禁 |
| B 正式迁移安全执行链 | **COMPLETED（本机合成库 38/38 PASS；生产克隆/生产执行 `NOT_RUN`）** | `server/db/migrations/run-production-migrations.cjs`；`docs/release-gate-02/TASK-B-PRODUCTION-MIGRATION-SAFETY.md`（含 down migration 逐项审查） |
| C 腾讯云 PostgreSQL 备份恢复方案 | **COMPLETED（本机合成库脚本/恢复 PASS；腾讯云备份/PITR/云端恢复 `NOT_CONFIRMED`/`NOT_RUN`）** | `server/scripts/native-pg-backup.cjs`、`native-pg-restore-verify.cjs`；`docs/release-gate-02/TASK-C-TENCENT-POSTGRES-BACKUP-RESTORE.md` |
| D 首发范围与旧 H5/飞书双写风险 | **COMPLETED（边界收口；业务签字/生产只读核对缺失，未确认业务全部标暂不进入首发）** | `docs/release-gate-02/TASK-D-FIRST-RELEASE-DOUBLE-WRITE-BOUNDARY.md` |
| E 生产只读信息获取能力 | **COMPLETED（无已授权生产只读通道；全部 `NOT_CONFIRMED` + 最小只读命令清单）** | `docs/release-gate-02/TASK-E-PRODUCTION-READ-ONLY-CAPABILITY.md` |
| F 本机隔离回归 | **COMPLETED_WITH_FAILURES（详见第 3 节，未放宽断言）** | 本机日志/结果 JSON；前端构建日志 |
| G 最终生产阻断矩阵 | **COMPLETED** | `docs/release-gate-02/TASK-G-PRODUCTION-BLOCKER-MATRIX.md` |

## 2. 本轮变更文件清单

### 2.1 修改（7 个既有文件）

1. `server/app.js`：新增匿名 `GET /api/health/ready`（PG `SELECT 1` 2s 超时，200/503，`Cache-Control:no-store`，不暴露 DB 细节）。
2. `server/middleware/auth.js`：`PUBLIC_ROUTES` 精确加入 `GET /health/ready`。
3. `server/db/migrations/006_r04_dual_deploy_audit_table.sql`：`sys_operation_log.detail` TEXT→JSONB 改为 `pg_input_is_valid(btrim(detail::text),'jsonb')` 安全校验，非法文本保留 `jsonb_build_object('legacy_text', detail::text)`，不删除/覆盖历史记录。
4. `server/db/migrations/014_rule_engine_observability_columns.sql`：删除顶层内层 `BEGIN/COMMIT`，避免在正式迁移外层事务中提前提交；补注释。
5. `server/db/migrations/run-migrations.cjs`：抽取并导出 `applyUpCore`/`assertCurrentDatabase`/`validateMigrationFileContent`/`listMigrationFiles`/`LEDGER_DDL`/`MIGRATION_LOCK_KEY`/`sha256`；保留原 `applyUp` 的 `assertSafeTestDatabaseName` 测试库保护。
6. `server/scripts/run-outbox-worker.cjs`：新增可选 `OUTBOX_SINGLE_INSTANCE_LOCK_FILE` 单实例文件锁（`wx` 创建、同 PID 存活拒绝、陈旧/损坏锁清理、`--once`/优雅关闭/异常路径释放）；未配置时行为不变。
7. `server/scripts/outbox-worker-healthcheck.cjs`：新增可选锁属主 PID 存活检查，异常返回明确错误码并使 `healthy=false` exit 1；未配置时行为不变。

### 2.2 新增（文件）

- `server/db/migrations/run-production-migrations.cjs`
- `server/scripts/api-readiness-probe.cjs`
- `server/scripts/native-pg-backup.cjs`
- `server/scripts/native-pg-restore-verify.cjs`
- `deploy/native/systemd/hse-api.service`
- `deploy/native/systemd/hse-outbox-worker.service`
- `deploy/native/systemd/hse-api-readiness.service`
- `deploy/native/systemd/hse-api-readiness.timer`
- `deploy/native/systemd/hse-outbox-worker-healthcheck.service`
- `deploy/native/systemd/hse-outbox-worker-healthcheck.timer`
- `deploy/native/env/hse-api.env.example`
- `deploy/native/env/hse-outbox-worker.env.example`
- `deploy/native/scripts/deploy-release.sh`
- `deploy/native/scripts/rollback-release.sh`
- `deploy/native/scripts/validate-native-deploy.cjs`
- `deploy/native/logrotate/hse-native.conf`
- `docs/release-gate-02/TASK-A-NATIVE-NODE-SYSTEMD-DEPLOYMENT.md`
- `docs/release-gate-02/TASK-B-PRODUCTION-MIGRATION-SAFETY.md`
- `docs/release-gate-02/TASK-C-TENCENT-POSTGRES-BACKUP-RESTORE.md`
- `docs/release-gate-02/TASK-D-FIRST-RELEASE-DOUBLE-WRITE-BOUNDARY.md`
- `docs/release-gate-02/TASK-E-PRODUCTION-READ-ONLY-CAPABILITY.md`
- `docs/release-gate-02/TASK-G-PRODUCTION-BLOCKER-MATRIX.md`
- `docs/release-gate-02/RELEASE-GATE-02-TECHNICAL-REPORT.md`（本文件）

未修改：Worker 业务逻辑（除可选单实例锁）、认证业务逻辑（除公开 readiness 路由精确白名单）、权限边界、自动考核开关（保持关闭）、D-1~D-6 跨组织权限（保持关闭）、PostgreSQL 权威/Feishu 异步副本架构、`G:\hse-dashboard`、`D:\WeChatProjects\miniprogram-1`、生产配置/数据、main/PR #7。Jest 运行副作用导致 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json` 时间戳变化，已 `git restore` 恢复，未纳入提交。

## 3. 本机隔离回归结果汇总（任务 F）

> 全部为 2026-12-31 在本机 Windows + Node `v22.23.2` + 隔离 PG 17.10 `127.0.0.1:55437` 真实执行；未连接生产库、未安装 Docker/WSL、未部署。合成测试库均位于本机隔离实例。

| 回归项 | 执行命令/脚本 | 结果 | 证据日志 |
| --- | --- | --- | --- |
| 原生部署静态校验 | `node deploy/native/scripts/validate-native-deploy.cjs` | **71/71 PASS**，`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST` | `F:\hse-local-test\logs\release-gate-02\native-deploy-static-validation.json` |
| 正式迁移包装器 + 006/009/013/014 专项 | `F:\hse-local-test\scripts\release-gate-02\run-migration-gate-tests.cjs` | **38/38 PASS**（含 21 项门禁拒绝、锁冲突回滚、006 JSONB 14 行边界、009/013/014 幂等与历史保留） | `rg2-foundation-tests-result.json`、`rg2-foundation-tests.stdout.log`、`wrapper-audit-test_rg2_*.jsonl` |
| 历史审计 JSONB 边界（独立夹具库 `test_rg2_jsonb_01`） | 同上 | **全部 PASS**（普通文本/合法对象/合法数组/非法 `{`/非法 `[`/空串/纯空白/NULL/标量等 14 类；历史行不删不覆盖；重复幂等） | 同上 |
| 空白隔离库正式初始化 | `pwsh -NoProfile -ExecutionPolicy Bypass -File server/scripts/local-test-bootstrap.ps1 -DatabaseName test_rg2_blank_01 -Reset -Port 55437 -LogDirectory F:\hse-local-test\logs\release-gate-02\blank-init` | **PASS**：exit 0；70 steps；199 tables；13 views；84,179 ms；正式迁移 runner 执行 20/20（全部幂等）；新建独立测试库 `test_rg2_blank_01` | `blank-init.console.log`、`blank-init/` |
| 正式迁移完整执行 + 连续重复执行 | 同上（完整执行）；随后 `DB_NAME=test_rg2_blank_01 DB_PORT=55437 node server/db/migrations/run-migrations.cjs --up` ×2 | **PASS**：两次重复迁移 exit 0，输出 `[]`（无待执行迁移，幂等）；`--status` 显示 11 个正式迁移文件全部已入账、ledgerCount=11；无错误回滚 | `blank-migration-repeat-1.log`、`blank-migration-repeat-2.log`、`blank-migration-status.json` |
| 历史 Schema 升级 | `pwsh -File server/scripts/run-legacy-schema-upgrade-test.ps1 -DatabaseName test_rg2_legacy_upgrade_01 -Port 55437 -OutputDir F:\hse-local-test\logs\release-gate-02\legacy-upgrade` | **PASS**：`pass=true`，failures=0，56,186 ms；历史行保留（`sys_operation_log:7`、`employee:6`、`employee_assignment:7`、`hse_org_unit:22`、`file_records:1`、`import_logs:1`、`hazards:1`、`grid_inspection_records:1`）；列/索引/回填/重复执行数据保留；重复后 schema fingerprint 前后均 `32b73daeb4c18b54ede005adc448a503` | `legacy-upgrade/legacy-schema-upgrade-result.json`、`legacy-upgrade.console.log` |
| Task03 首发 E2E 10 项 | `pwsh -File server/scripts/run-local-pg-integration.ps1 -TemplateDatabase test_rg2_blank_01 -Port 55437 -OutputDir F:\hse-local-test\logs\release-gate-02\e2e -Suite '__tests__/firstReleaseE2E.pg.integration.test.js'` | **PASS**：`10/10`，failed=0，411,146 ms；从本轮新模板 `test_rg2_blank_01` 克隆到 `test_r3_first_release_e2e_01`（仅合成数据）；无跳过/无降低断言 | `e2e/summary.json`、`e2e/raw/*.out.log`、`e2e.console.log` |
| R03 PostgreSQL 专项 | `DB_PORT=55437 ALLOW_INTEGRATION_TESTS=true NODE_ENV=test node server/scripts/run-r03-pg-suite.cjs --out-dir F:\hse-local-test\logs\release-gate-02\r03` | **PASS**：`pass=true`；9/9 组、13 文件、98/98 用例，failed=0，skippedLike=0，xwp13FailureCount=0；556,609 ms；G8 行数快照前后精确不变 | `r03.console.log`、`r03/suite-summary.json` 及各组原始日志 |
| 备份生成 | `server/scripts/native-pg-backup.cjs`（合成源库 `test_rg2_backup_source_01`） | **PASS**；dump size 5411，SHA256 `9ec2501e4cd25627c30885dc5f81696fdcc6dd34442577e4c02eac6709a97a58`，`pg_restore --list` 13 entries | `backup-generate.json`、`.meta.json` |
| 备份恢复验证 | `server/scripts/native-pg-restore-verify.cjs` → `test_rg2_restore_01` | **PASS**；3 表、2 账本行、3 审计行、无 missing、targetCreated=true | `backup-restore-verify.json` |
| 备份/恢复安全门禁拒绝 | 同上测试脚本 | **全部 exit 2 按预期拒绝**（密码参数不回显、无密码通道、缺参、非 test 目标、非 loopback、5432、已存在库拒绝覆盖） | `backup-restore-gate-tests.json` |
| API readiness 真实进程 DB 断连/恢复 | `run-api-readiness-test.cjs` + `tcp-proxy.cjs`（API 连 `test_r4_worker_template_01`） | **11/11 PASS**（正常 200/probe 0；杀代理 API 不重启→503 `disconnected`/probe 1，旧 `/api/health` 仍 200；恢复代理→200/probe 0；不可达 probe 1；非法参数 2） | `api-readiness-result.json`、`api-readiness-api-process.log`、`api-readiness-proxy-1.log`/`2.log` |
| Task04 Worker 当前候选真实子进程回归 | `run-local-worker-runtime-test.cjs --db-name test_rg2_worker_runtime_01 --template test_r4_worker_template_01 --port 55437` | **8/8 PASS**（新建运行库；真实 Node 子进程；启动心跳、Outbox 消费、幂等重放、5xx 重试、terminate backend 断连恢复、强杀检测、重启恢复、DB 不可达健康识别） | `worker-runtime-rg2.stdout.log`、`rg2-worker-runtime\worker-runtime-result.json` |
| Worker 单实例与健康门禁 | `run-worker-single-instance-test.cjs`（克隆 `test_rg2_worker_single_01 ← test_r4_worker_template_01`） | **8/8 PASS**（持锁启动+心跳、健康识别存活锁主、第二实例 exit1 `OUTBOX_WORKER_ALREADY_RUNNING`、SIGKILL 后伪造心跳仍 `WORKER_LOCK_OWNER_NOT_ALIVE`、重启回收陈旧锁、DB 端口错 `DB_UNREACHABLE`、再次强杀失败、`--once` 正常退出锁释放） | `worker-single-instance.stdout.log`、`rg2-worker-single\worker-single-instance-result.json` |
| Jest 主套件回归 | `NODE_ENV=test npm test`（`jest-main.log`） | **Test Suites: 3 failed, 169 passed (172)；Tests: 3 failed, 2847 passed (2850)**；240s。失败分类见 3.1 | `jest-main.log`、`jest-fix01-upload-isolated.log` |
| 前端生产构建 | `pnpm --dir "安全看板vben/apps/web-naive" run build` | **PASS**：exit 0；`✓ built in 6m 16s`；dist 429 文件 / 7,825,579 bytes；存在非阻断警告（`%VITE_APP_TITLE%` 未定义、chunk >500kB、`:deep` pseudo-class 提示）；`git status` 无构建产物残留（dist 未纳入提交） | `F:\hse-local-test\logs\release-gate-02\frontend-build.log` |
| Ubuntu 22.04 systemd 真实运行态 | — | **`NOT_RUN`**（Windows 无 systemd；未安装 WSL/Docker） | 无（不虚报） |
| Docker 运行态 / 真实腾讯云 PG / 真实飞书 API / 云端备份恢复 / 生产部署重启切流 | — | **`NOT_RUN` / `NOT_CONFIRMED`**（未授权/禁止本轮执行） | 见任务 E/G |

### 3.1 Jest 主套件 3 项失败分类（未跳过、未降断言、未删用例）

1. `fix01-upload-resource.unit.test.js`：全量并行运行时因 `server/uploads` 出现临时文件 `pkg4-rollback-645f3530.pdf`（并发/残留临时文件干扰）导致快照失败；单独 `npx jest __tests__/fix01-upload-resource.unit.test.js --runInBand` **17/17 PASS**（`jest-fix01-upload-isolated.log`）；运行后 `server/uploads` 无该残留文件。判定：并行运行临时干扰，非 RG02 业务逻辑回归；保留全量结果如实列示，不把它写成全绿。
2. `wps-reverse-write-hard-ban.unit.test.js`：`t3 SQL 零漂移核对` 失败。
3. `r04-t3-schema-compat-audit.unit.test.js`：两条 committed audit JSON 对比失败。
   - 失败 2/3 已核验为**固定基线已有审计快照漂移**：当前 `HEAD`（含上述基线）已包含 `firstReleaseE2E.pg.integration.test.js`、`013`、`014` 迁移，而 `HEAD:server/db/audit/t3-schema-compat-audit.json`（最后更新 commit `4bbf3940`，早于 Task03 代码提交 `02615c56`）不含这些文件；非本轮代码改动引入。按任务“不批量改绿历史测试债务、不删除/降低断言”未修改审计快照，保留为已知基线债务（P2-1 关联）。

## 4. 未完成/未执行项及真实原因

| 项 | 状态 | 真实原因 |
| --- | --- | --- |
| Ubuntu 22.04 systemd 真实启停/崩溃拉起/timer/日志轮转/SIGTERM 优雅退出 | `NOT_RUN` | 本机 Windows 无 systemd；禁止安装 WSL/Docker/系统软件；需用户授权预发或目标主机 |
| Node24 目标运行态 | `NOT_VERIFIED` | 本机 Node v22.23.2；未安装/切换 Node24；需授权目标主机验证或正式变更基线 |
| 生产 PG 只读版本/扩展/权限/Schema/迁移账本 | `NOT_CONFIRMED` | 无已授权生产只读通道；本轮禁止连接生产库；`ssh.exe` 存在但不等于授权，未连接 |
| 腾讯云备份/PITR/保留期/云端恢复演练 | `NOT_CONFIRMED` / `NOT_RUN` | 无腾讯云控制台/API 只读授权；禁止连接生产/下载生产备份；本机 `pg_dump` 不冒充云备份 |
| 生产克隆/预发 001→014 全链迁移、锁等待/耗时/回滚演练 | `NOT_RUN` | 需生产备份/克隆与授权预发环境；本轮只做本机合成库验证 |
| 生产主机/Nginx/TLS/端口/旧 H5/旧 Worker 只读基线 | `NOT_CONFIRMED` | 无 SSH/控制台只读授权；未尝试连接 |
| 真实飞书 API 验证 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 无独立测试应用/凭据；禁止读取/上传生产密钥；`FEISHU_SYNC_ENABLED=false`；仅 Mock 验证 |
| 真实微信小程序/COS/Cloudflare 联调 | `NOT_RUN` | 无授权/凭据；小程序未完成 `/api/mobile/v1/*` 迁移页面不进入首发，旧入口不切断 |
| 旧 H5/飞书历史数据迁移对账、业务签字 | `NOT_RUN` | 需业务负责人确认与生产/旧系统只读数据访问授权；不能用技术推测替代业务确认 |
| 生产部署/重启/切流/生产变更 | 未执行（安全边界） | 明确禁止；本轮只交付本机候选与验证证据 |
| 25 项旧测试债务批量修复 | 未执行（按约定） | 保留分类历史债务，不要求批量改绿；首发核心模块由新套件/本轮验证覆盖并在任务 G 列明 |

## 5. 生产阻断变化摘要

- **P0-4 已关闭（部署路径选择规避）**：采用原生 Node.js + systemd + 腾讯云 PG 外部权威，不再使用 Docker Compose 本地 `hse-db` 路径；若未来改回 Docker 需重新评审。
- **P0-1 部分进展但未关闭**：生产迁移包装器、门禁、本机合成库验证完成；生产克隆/预发全链演练与生产执行仍缺。
- **P0-2 部分进展但未关闭**：原生备份/恢复脚本与合成库验证完成；腾讯云备份/PITR/云端恢复演练未确认。
- **P0-3 未关闭（重新收窄、未用旧入口保留关闭）**：旧 H5 只写飞书主台账（三违+网格巡查），新 PG 首发不启用三违/网格巡查现场写入、不启用旧 H5 附件双写、不启用 Outbox→飞书；可安全判定最小首发仅新 HSE 登录/权限+只读看板；其余业务未取得业务确认/生产只读核对全部暂不进入首发；小程序未迁页面不得擅宣可用。
- **P1-3 代码候选完成但运行态未关闭**：systemd units/env/探针/部署回滚/静态校验/本机等价进程验证完成；Ubuntu systemd 与 Node24 运行态 `NOT_RUN`。
- P1-1/P1-2/P1-4/P1-7 未关闭；P1-5/P1-6 为条件性阻断（真实外部验证/业务范围确认）；详见 `TASK-G-PRODUCTION-BLOCKER-MATRIX.md`。

## 6. 安全边界执行声明

- 仅在 `integration/hse-production-acceleration-01` 分支与 `F:\hse-production-acceleration-01\worktrees\candidate`、本机隔离目录 `F:\hse-local-test` 及隔离 PostgreSQL 测试库操作。
- 未改 `main`；未合并/更新 PR #7；未推送 HSE 业务代码到远端；未连接腾讯云生产库；未读取生产业务数据；未执行生产 DDL/DML；未部署/重启/切流；未改腾讯云/Nginx/防火墙/域名/生产配置；未安装 Docker/WSL/系统软件；未改 Windows 系统设置；未改 `G:\hse-dashboard`；未修改/覆盖 `D:\WeChatProjects\miniprogram-1`。
- 自动考核保持关闭；D-1~D-6 跨组织权限保持关闭；`FEISHU_SYNC_ENABLED` 默认关闭；PostgreSQL 仍为唯一正式业务权威数据源，Feishu 仅为异步只读展示副本。
- 未读取/上传生产密钥或生产备份；证据包不含生产密码、Token、真实个人信息或生产业务数据。
- 本机测试 PASS 不代表生产 READY；证据上传成功不等于 ChatGPT 独立验收通过。

## 7. 固定状态

- 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 是否允许进入正式生产发布审批：**否**
