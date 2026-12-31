# HSE-RELEASE-GATE-01 正式生产发布门禁审查报告（当前候选技术审查与最终回执）

- 任务：`HSE-RELEASE-GATE-01` 正式生产发布门禁收口
- 审查日期：2026-12-31（Asia/Shanghai）
- 候选仓库：`ljt8825-hash/HSE`；分支：`integration/hse-production-acceleration-01`
- 固定候选代码提交：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 固定候选 Tree：`b5c63053b449cbb63a306e8b552d52b61fd4d2fc`
- 固定候选父提交：`4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`
- Task04 证据仓库提交：`6b333c2031b82264870c35545fbf9739466c6777`
- 本轮工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 本轮性质：**只读审查、门禁设计与证据归档；不修改业务代码、不改 main、不合并/更新 PR #7、不连接生产库、不执行生产 DDL、不部署/重启/切流、不安装 Docker、不改 Windows 系统设置。**
- 本轮报告文档提交：仅新增 `docs/release-gate/` 报告文件；提交 SHA/Tree/Parent 以证据包 `git/GIT_COORDINATES.txt` 为准（文档不能自引用自身 commit SHA）。候选业务代码坐标保持 `84ebfeef...` 不变。

## 1. 最终结论（最高优先级）

| 判定项 | 结论 |
| --- | --- |
| 最终状态固定口径 | **`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`** |
| 技术状态 | **`PASS_WITH_GAPS`** |
| 生产状态 | **`PRODUCTION_NOT_READY`** |
| 是否具备进入正式生产发布审批的技术条件 | **否 — 不具备 `RELEASE_APPROVAL_ELIGIBLE` 条件** |
| 是否可直接宣布生产 READY | **否；本机测试通过不等于生产 READY，本轮未触碰生产环境** |

**一句话结论：** 当前候选的**应用代码与隔离环境验证基础较强**（Task04 已用当前候选重新验证 Worker 8/8、历史审计 JSONB 边界 15+15 项断言 PASS、空白库初始化、迁移重复、历史 Schema 升级、首发 E2E 10/10、R03 98/98、前端生产构建 PASS），但**生产发布门禁尚未闭合**：生产迁移执行入口与生产备份/回滚运行态未闭环、生产 PostgreSQL 实际版本/扩展/权限/Schema 未取得授权只读证据、现有 Docker Compose 路径与腾讯云 PostgreSQL 单权威架构冲突、原生 Node 部署/Worker 守护/就绪探针/备份脚本尚需补齐、旧 H5/飞书历史数据迁移及小程序旧接口迁移未完成端到端验证、真实飞书 API 未验证。**因此只能判定技术候选 `PASS_WITH_GAPS`、生产 `PRODUCTION_NOT_READY`，不能进入正式生产发布审批。**

## 2. 本轮审查范围与复用证据

本轮遵守“不扩展业务、不做无目标 FIX、不重复已通过测试”的要求，未重跑 Task04 已通过的测试；对以下已提交证据做一致性复用与交叉核对：

| 证据 | 复用结论 | 原始坐标/路径 |
| --- | --- | --- |
| Task04 Worker 当前候选复验 | 8/8 PASS；`candidateHead=84ebfeef...`；模板 `test_r4_worker_template_01`、运行库 `test_r4_worker_runtime_01` | `docs/local-test/WORKER-CURRENT-CANDIDATE-REVERIFY-REPORT.md`；Task04 证据 `Production-Acceleration-01/LOCAL-TEST-ENVIRONMENT-04/` |
| 历史审计 JSONB 边界修复 | 完整链与 006 独立路径各 15 项断言 PASS、12/12 行保留、重复执行幂等；使用 `pg_input_is_valid()` | `docs/local-test/LEGACY-AUDIT-JSONB-CONVERSION-REPORT.md` |
| Task04 针对性回归 | 空白初始化 70 steps/199 tables/13 views/20 migrations；迁移重复指纹一致；历史升级 PASS；E2E 10/10；R03 98/98；前端构建 PASS | `docs/local-test/LOCAL-TEST-ENVIRONMENT-04-REGRESSION-REPORT.md` |
| Task03 首发范围与 25 项失败分类 | 25 项逐项六类分类、`UNRESOLVED=0`；2 项真实业务缺陷已修复 | `docs/local-test/FIRST-RELEASE-BUSINESS-SCOPE.md`、`PG-FAILURE-TRIAGE.md` |
| 部署/飞书/PG 代码与运行手册 | 只读审查，结果分别见本目录 5 份专项报告 | 本轮 `docs/release-gate/*.md` |
| 本轮只读检查 | 候选分支/HEAD/Tree/Parent/工作区干净；Node `v22.23.2`；本机 psql `17.10`；6 个关键脚本 `node --check` 全部 exit 0；本机无 Docker | 证据包 `logs/gate-readonly-checks.log` |

> 说明：本机 PostgreSQL `17.10` 仅用于隔离验证，**不能作为腾讯云生产版本兼容性证明**；本机 Node `v22.23.2` 与生产 Runbook 要求的 Node 24 也不等价，已列为生产验证缺口。

## 3. 本轮机读代码审查关键发现

### 3.1 PostgreSQL 版本与迁移

1. `sql/unified_schema.sql:708` 与 `server/db/migrations/006_r04_dual_deploy_audit_table.sql:69` 使用 `pg_input_is_valid(btrim(detail::text), 'jsonb')`；该函数为 **PostgreSQL 16+** 提供。当前候选的硬最低版本因此是 **PostgreSQL 16+**，不是 `001_r03_core_tables.sql:1` 注释所称的 13+。
2. 全量正式迁移（`server/db/migrations/001,005,006,007,008,009,010,011,012,013,014`）已扫描版本敏感语法：除 `pg_input_is_valid` 外，未发现 PG17 专属语法；其余 `gen_random_uuid()`（PG13+ 内置；`unified_schema.sql:12` 仍尝试 `CREATE EXTENSION IF NOT EXISTS pgcrypto`）、`ADD COLUMN IF NOT EXISTS`、`CREATE INDEX IF NOT EXISTS`、`ON CONFLICT`、`WITH ORDINALITY`、`SKIP LOCKED`、`pg_advisory_xact_lock` 等均为 PG13+ 可用的旧特性。
3. 仓库历史证据冲突：`docs/191副/③决策结论/2026-10-01_花名册导入失效根因与修复（PG17.10类型推断）.md` 与 `docs/191副/project_memory.md:174` 明确记录 **PostgreSQL 17.10** 升级事实；`deploy/docker-compose.production.yml:186` pin `postgres:17-alpine`；但部分旧基线/交付文档写 PostgreSQL 15。仓库不含当前腾讯云生产库的实时只读 `SHOW server_version` 结果，**生产精确版本为 `NOT_CONFIRMED`，禁止猜测**。详见 `PG-VERSION-COMPATIBILITY-REPORT.md`。

### 3.2 生产迁移入口/备份/回滚存在硬缺口

1. **迁移执行器仅允许测试库**：`server/db/migrations/run-migrations.cjs:38-45` 的 `assertSafeTestDatabaseName()` 要求库名匹配 `^test_.+|.+_test$` 且不等于 `safety_dashboard`；CLI 还通过 `resolveTestPort()` 强制非默认测试端口。该脚本**会拒绝在生产库执行**，当前候选没有经批准的生产迁移入口。
2. **旧初始化脚本不等于当前正式基线**：`scripts/init-db.sh:80-87,125` 只按顺序执行 5 个旧 SQL 文件，且会输出默认管理员 `admin / admin123` 提示；`deploy/docker-compose.production.yml:204` 挂载的是 `scripts/import_schema.sql`（旧式合并初始化文件），并非当前 `sql/unified_schema.sql` + `server/db/migrations/001..014` 正式链。若按该路径初始化新库，会与已验证的 199 表/13 视图基线不一致。
3. **生产备份/回滚脚本绑定 Docker 本地库**：`deploy/backup-db.sh:37-44,88-107,137-148` 硬编码容器 `hse-db` 并通过 `docker exec pg_dump` 备份；`deploy/docker-compose.production.yml:222-257` 的 `backup` profile 同样只针对 compose 内 `hse-db`。对腾讯云生产 PostgreSQL 无可用备份/恢复演练证据。
4. **迁移中存在表重写/回填与锁风险**：`006_r04_dual_deploy_audit_table.sql:61-83` 会 `ALTER COLUMN detail TYPE JSONB`（整表重写）并回填 `username/ip_address/module/action`；`009` 重写 `legacy_migration_batches.status` 列宽；`013` 对 `import_logs` 做批量 `UPDATE` 并 `SET NOT NULL`。这些在隔离库已验证，但生产大表执行时间、锁等待、维护窗口、备份前置条件均未验证。
5. **回滚脚本不是生产安全回滚**：`deploy/rollback.sh` 是 Docker 镜像版本切换脚本；`server/scripts/prod-rollback.md` 是旧 Windows 计划任务/5876 端口预案，与腾讯云 Ubuntu 22.04 不一致。`006` 的 down 文件仅 `SELECT 1`（不删除审计数据，符合数据保留原则），但 `001/005/007/010` 的 down 脚本包含 `DROP TABLE/COLUMN`，不得作为生产自动回滚路径。

### 3.3 部署方式：不能默认 Docker 为唯一方式

1. **`deploy/docker-compose.production.yml` 现状与腾讯云生产 PG 单权威冲突**：`x-backend-env` 在 `deploy/docker-compose.production.yml:46-51` 硬编码 `DB_HOST: hse-db`、`DB_PORT: "5432"`，并在 `hse-db` 服务内启动 `postgres:17-alpine` 本地数据库（`:185-220`）。该配置会覆盖 `.env.production` 中的外部数据库设置，令 API/Worker 连接 compose 内新库，而非腾讯云生产 PostgreSQL；直接按现状部署会导致**数据分叉/误连空库**的严重风险。
2. **原生 Node.js + systemd 可行且更符合最小依赖原则**：Ubuntu 22.04 自带 systemd，已有 Nginx 可继续承载静态站点/反向代理；无需在 Windows 本机安装 Docker Desktop，也无需把 Docker 安装当作生产前置。当前仓库已有原生 Node 入口（`server/app.js`、`server/scripts/run-outbox-worker.cjs`），但缺少原生部署产物：无 systemd unit、无独立 Worker 守护配置（`ecosystem.config.js` 与 `server/ecosystem.config.js` 仅有 `hse-backend`，且根配置为 cluster 2、`server/` 配置为 fork/5666，deploy 段是占位远端）、无原生备份/回滚/就绪探针脚本。详见 `NATIVE-NODE-VS-DOCKER-DEPLOYMENT-REPORT.md`。
3. **匿名 `/api/health` 不能证明数据库可达**：`server/app.js:323-369` 中匿名请求只返回 `status:'ok'`、HTTP 200，不执行数据库查询；只有携带有效 token 才查询 `SELECT NOW()` 并在失败时返回 503 `degraded`。若用匿名 `/api/health` 作为系统健康门禁，DB 断连时仍会误判健康。原生部署必须补充“认证探针或专用本地 readiness 探针 + DB 检测”，Worker 则使用 `server/scripts/outbox-worker-healthcheck.cjs`（心跳+DB+Outbox 统计，fail-closed）。
4. **环境变量模板与 Worker 实际要求不完整**：`deploy/.env.production.example:21-30` 未列出 Worker 启动必需的 `FEISHU_CLIENT_MODULE`（`outboxWorkerRuntime.js:123-127`、`run-outbox-worker.cjs:50`）与字段映射配置（`OUTBOX_FIELD_RESOLVER_MODULE` / `OUTBOX_FIELD_SCHEMA_MODULE` / `FEISHU_SYNC_SCHEMA_JSON`），且 `FEISHU_SYNC_ALLOWED_TARGETS` 注释写成表名列表，实际要求为 `appToken:tableId`（`feishuSyncClient.js:100-105`、`outboxWorkerRuntime.js:84-95`）。按模板启用 Worker 会 fail-closed 退出/配置退避。

### 3.4 真实飞书 API 与外部联调

1. 代码具备真实 Bitable 客户端与完整同步链：`server/services/feishuBitableClient.js`（tenant token、超时、429/5xx/408 重试、4xx 不重试、token 失效单次刷新、脱敏）、`server/services/feishuSyncClient.js`（生产/测试目标互斥白名单）、`server/workers/feishuOutboxWorker.js`（SKIP LOCKED/租约、Search-Before-Create、`external_record_map` 幂等、重试/死信审计、manual_review）、`server/services/outboxReconciliationService.js`（只读对账）。
2. 但**当前仅通过本机 Mock 客户端验证，真实飞书 API 调用 0 次**；本轮没有测试租户凭据，未发起任何真实网络请求，未伪造真实 API PASS。`scripts/verify-feishu-test-tenant.cjs` 存在，但只有设置 `ALLOW_REAL_FEISHU_TEST=1` 并提供独立测试应用/表凭据才会执行，且仅做连通性预检，不等于完整同步矩阵。
3. 生产只读对账 CLI `server/scripts/check-outbox-reconciliation.cjs:8-16,25,123-136` 也强制仅允许 `test_*` 库且端口非 5432；生产开启飞书同步后如何执行只读对账/重放审计还没有生产安全入口，需单独设计。
4. 结论：**真实飞书 API 验证状态 `EXTERNAL_BLOCKED` / `NOT_RUN`**。在业务接受“先以 PG 为唯一权威上线、`FEISHU_SYNC_ENABLED=false`、飞书展示副本暂不更新”的前提下，可不阻断 PG 首发；但开启真实飞书同步前必须完成 `FEISHU-REAL-API-VERIFICATION-PLAN.md` 的验证与独立授权。

### 3.5 25 项旧测试债务

- Task03 `PG-FAILURE-TRIAGE.md` 已完成 25 项逐项分类，`UNRESOLVED=0`；本轮没有为数字好看批量改旧测试。
- 最终处置：**2 项真实首发缺陷（#13 导入日志 SQL 歧义、#19 培训空姓名）已修复并回归，可关闭**；**6 项旧 API/旧契约已由新接口替代**（#2/#8/#9/#15/#16/#20）；**2 项确认不属于首发范围**（#18 site-mgmt 危险作业、#21 AI 生成记录）；**15 项仅保留历史测试债务**（旧夹具/旧断言/0-0 收集问题；核心认证、隐患、事故模块已由正式新测试套件与 E2E 覆盖）；**仍存在风险不能关闭：0 项（就首发核心功能而言）**。详见 `LEGACY-25-TEST-DISPOSITION.md`。

## 4. 关键问题本机可完成性 / 外部授权矩阵

| 问题 | 本机可完成部分 | 必须外部/授权完成部分 |
| --- | --- | --- |
| 生产 PG 版本/扩展/权限/Schema 确认 | 无（本机 17.10 不构成证明） | 对生产 PG 执行授权只读 SQL（`SHOW server_version` 等）；需用户单独授权只读连接 |
| 生产迁移执行链 | 可设计/实现受控生产迁移 runner 并在隔离库验证 | 生产库备份、生产克隆/预发演练、生产迁移执行；需单独授权与维护窗口 |
| 备份/恢复与回滚 | 可编写原生 `pg_dump`/恢复校验/回滚脚本 | 腾讯云备份/PITR 状态、实际恢复演练、生产主机切换；需授权 |
| 原生 Node 部署 | 可补齐 systemd unit、环境变量模板、探针、部署/回滚方案并做本地静态/隔离验证 | 在腾讯云 Ubuntu 22.04 安装/验证 Node 24、systemd/Nginx 配置、端口/防火墙、实际进程启动；需授权 |
| 真实飞书 API | 可编写测试脚本/合成数据/安全注入方案；Mock 验证已完成 | 独立测试应用凭据、测试 Bitable 表、真实 API 调用与限流/故障观测；需用户提供并授权 |
| 微信/COS/Cloudflare/小程序旧接口/H5 历史数据迁移 | 可整理接口矩阵与核对 SQL | 真实外部联调、旧入口切换、历史数据迁移对账与业务签字；需授权 |
| 25 项旧测试债务 | 可继续把历史测试迁移到新契约（P2，不阻断首发） | 无外部依赖 |

## 5. 交付物索引

| 文件 | 内容 |
| --- | --- |
| `RELEASE-GATE-01-TECHNICAL-REVIEW.md` | 本文件：当前候选技术审查、结论、关键发现、最终回执 |
| `PG-VERSION-COMPATIBILITY-REPORT.md` | 任务 A：PostgreSQL 版本兼容性、只读检查清单、最小兼容修复方案 |
| `FEISHU-REAL-API-VERIFICATION-PLAN.md` | 任务 B：真实飞书 API 权限/接口/字段映射/同步链/限流/重试/幂等/对账/测试表/凭据注入方案 |
| `NATIVE-NODE-VS-DOCKER-DEPLOYMENT-REPORT.md` | 任务 C：原生 Node.js + systemd/PM2 与 Docker Compose 可行性、部署/回滚设计 |
| `LEGACY-25-TEST-DISPOSITION.md` | 任务 D：25 项旧测试债务最终处置表 |
| `PRODUCTION-RELEASE-GATE-CHECKLIST.md` | 任务 E：P0/P1/P2 生产发布阻断清单 |
| `EVIDENCE-INDEX.md` | 证据包结构、Git 坐标、日志与本地检查索引 |

## 6. 最终回执

- 本轮唯一业务代码变更为 **0 个文件**（候选业务代码仍为 `84ebfeef978f4463885437c6ce66de6ab7103a31`）；本轮仅新增 `docs/release-gate/` 报告文档（提交坐标见证据包 `git/GIT_COORDINATES.txt`）。
- 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 证据上传目标：`ljt8825-hash/HSE-R34-production-delivery-public` 的 `Production-Acceleration-01/RELEASE-GATE-01/`；上传 commit、Tree、ZIP SHA256、逐文件回读结果以本地交付回执 `F:\hse-local-test\deliverables\RELEASE-GATE-01-REMOTE-READBACK-VERIFICATION.md` 与证据包 `git/GIT_COORDINATES.txt` 为准。
- 证据上传成功不等于 ChatGPT 独立验收通过；本报告未宣布生产 READY。
