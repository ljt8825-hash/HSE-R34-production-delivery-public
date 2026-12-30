# SPRINT13FIX03-COMPOSE-WORKER-VERIFICATION — WP-C 正式 Compose 与 Outbox Worker 健康验证（HSE-Sprint-13-FIX03）

## 0. 基线与范围

| 项 | 值 |
| --- | --- |
| 任务 | HSE-Sprint-13-FIX03 WP-C「正式 Compose 与 Outbox Worker 健康验证」 |
| 工作树 | `F:\hse-sprint13-fix03-gate\worktrees\wp-c`（git worktree） |
| 分支 | `fix03/wp-c` |
| 基线 HEAD | `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（= FIX02 候选 HEAD） |
| 本轮提交 HEAD | `115ad6ab64ebdf669016ed6fac82be40650866a4` |
| 提交 Tree | `7cda3868f191d2b67a5a3581706c78020c366e08` |
| 提交 Parent | `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5` |
| 提交作者 | Wave2 Local Agent <wave2-local@local.invalid> |
| 权威编排 | `deploy/docker-compose.production.yml`（11,626 B，SHA256 `FB4EBED4…5FD8F7`，本轮未改动） |
| 本轮日期 | 2026-12-30（Asia/Shanghai） |
| 报告 | `F:\hse-sprint13-fix03-gate\deliverables\SPRINT13FIX03-COMPOSE-WORKER-VERIFICATION.md` |
| 证据 | `F:\hse-sprint13-fix03-gate\evidence\wp-c\`；工具 `F:\hse-sprint13-fix03-gate\tools\wp-c\` |

> 状态词：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `EXTERNAL_BLOCKED`。后三者不计 PASS。本轮未改写正式部署架构，未安装 Docker，未连接腾讯云/生产 PG，未 push、未合并 main / PR #7。所有运行态项均为 `NOT_RUN` / `EXTERNAL_BLOCKED`，不得记为 PASS。

参照（只读）：FIX02 WP-B 报告 `F:\hse-sprint13-fix02-gate\deliverables\SPRINT13FIX02-COMPOSE-RUNTIME-VERIFICATION.md` 与证据 `F:\hse-sprint13-fix02-gate\evidence\wp-b\`。

---

## 1. 最终判定

| 层 | 判定 | 说明 |
| --- | --- | --- |
| 正式 Compose 运行态（构建/起栈/健康传导/Worker 运行/重启持久化/备份 profile） | **`EXTERNAL_BLOCKED`**（条件性 `NOT_RUN`） | 本机 Windows 与云主机 `vm` 均无 Docker / Compose / Podman / containerd；GitHub runners `total_count=0`。无法进入运行态。 |
| 编排与 Worker 静态结构审查 | **`PASS_WITH_GAPS`** | 权威编排 11/11 不变量核对通过；Worker 健康证据面已静态盘点；遗留观察项见 §4。 |
| 本轮代码修复（部署/回滚脚本、CI 编排对齐、备份密码来源） | **`PASS_WITH_GAPS`** | 6 文件 +87/-16；shell 脚本 `bash -n` 全部 exit 0；改动仅经静态/语法验证，运行态未测。 |
| 生产主机只读核查（进程/端口/PG/Nginx/COS/Outbox/APM） | **`EXTERNAL_BLOCKED`** | 无生产只读授权；未连接生产域名 / 5432 / 腾讯云，不做推断。 |

**一句话结论：** 权威 Compose 编排的静态不变量与 Outbox Worker 健康证据面在只读解析下通过核对；本轮补齐了部署/回滚脚本对 Worker 的运行态核对、CI 部署步骤与权威编排的对齐、备份脚本密码来源；但**正式 Compose / Worker 运行态在本机与云沙箱均被外部环境阻断（无容器运行时），不能记 PASS**。外部隔离 Docker 主机具备条件后，按 §6 脚本与命令清单回填回执即可形成运行态结论。

### 1.1 十维度状态总表

| # | 维度 | 运行态 | 静态核对 | 依据 |
| --- | --- | --- | --- | --- |
| 1 | 健康检查（healthcheck） | **NOT_RUN** | 通过：前端 wget、后端 Node fetch `/api/health`、DB `pg_isready`、Worker `healthcheck.disable: true` | `04-compose-worker-static-review.json`；compose L75-81 / L114-120 / L149-150 / L198-203 |
| 2 | 数据库连接 | **NOT_RUN** | 通过：`DB_HOST=hse-db`、`DB_PORT=5432`、`DB_NAME/DB_USER` 默认值；密码同源 `POSTGRES_PASSWORD` 注入 | compose L46-51 / L185-193 |
| 3 | 登录鉴权 | **NOT_RUN** | 通过（沿用 FIX01 原生证据）：`/api/auth/login`、`/api/auth/current-user`、`authMiddleware` | `server/routes/auth.js`；`server/app.js` |
| 4 | 关键 API 只读探针 | **NOT_RUN** | 通过：路由注册存在；栈内 Nginx→后端透传未测 | `server/app.js` |
| 5 | 前端静态资源 | **NOT_RUN** | 通过：Nginx SPA 回退、`/assets/` 长缓存、构建 `build:naive` | `deploy/nginx.conf`；`deploy/Dockerfile.frontend` |
| 6 | 配置缺失 fail-closed | **NOT_RUN**（Compose 层）；原生层 FIX01 已 **PASS** | 通过：compose `${POSTGRES_PASSWORD:?}`；应用/Worker 启动守卫拒绝 missing/empty/placeholder/weak/不一致 | compose L51 / L188 / L230；`server/utils/productionEnvGuard.js` |
| 7 | 容器重启 / 持久化 | **NOT_RUN** | 通过：常驻服务 `restart: unless-stopped`；卷 `postgres_data`/`uploads_data`；DB 仅绑回环；Worker 单副本 | compose L67 / L102 / L141 / L181 / L162 / L183 / L263-269 |
| 8 | 备份 / 恢复 | **NOT_RUN**（Compose 层）；原生层 FIX01 已 **PASS** | 通过：`backup` profile `pg_dump -Fc` + `pg_restore --list`；Shell 备份脚本密码来源本轮对齐（见 §3.4） | compose L216-260；`deploy/backup-db.sh`；`deploy/cron-backup.sh` |
| 9 | 秘密扫描（源码/配置） | **PASS_WITH_GAPS** | 21 条命中全部为测试夹具 / README；权威编排、Dockerfile、Nginx、env 示例 **0 命中**；镜像层/容器 env/运行日志/dist 产物 **NOT_RUN** | `07-secret-scan-deploy.json` |
| 10 | 清理 | **NOT_RUN** | 静态：日志轮转 `json-file 50m×5`；脚本默认不 `down -v` | compose L53-57；`compose-worker-runtime-verify.sh` 维度 10 |

---

## 2. 阻断证据（命令 + 原始输出）

### 2.1 本机 Windows（DESKTOP-FOO62V3）

证据：`01-windows-host-env-detection.txt`。复核要点：

```text
OS: Microsoft Windows NT 10.0.26300.0
docker          => NOT FOUND
docker-compose  => NOT FOUND
podman          => NOT FOUND
nerdctl         => NOT FOUND
ctr             => NOT FOUND
containerd      => NOT FOUND
DOCKER_HOST=<未设置>
docker --version => ERROR: The term 'docker' is not recognized ...
```

结论：本机无容器运行时与 Compose 插件，无法 `build` / `up` / `exec` / `logs` / `inspect`。

### 2.2 云主机（env `vm`，Linux 沙箱）

证据：`01b-cloud-vm-detection.txt`。复核要点：

```text
host: vefaas-wg260eey-iduxwrrtjl-dcq8k080opapv7ghc36g-sandbox
kernel: 6.6.95.bck.4-rc6-amd64；mem 3.9Gi（可用 3.3Gi）
docker / docker-compose / podman / nerdctl / ctr / containerd => NOT FOUND
DOCKER_HOST=<unset>；/.dockerenv 不存在（自身为沙箱容器，无 DinD 能力）
```

结论：云沙箱无 Docker / DinD 能力，未提供可挂载的外部 Docker 主机；与 FIX02 WP-B `01b` 结论一致。

### 2.3 GitHub Actions 只读核查（未触发 workflow、未 push）

证据：`02-github-runners.json` → `{"total_count":0,"runners":[]}`。

- `gh api repos/ljt8825-hash/HSE/actions/runners` → `total_count=0`（无注册自托管 runner）。
- 近期 CI 失败/0s 现象沿用 FIX02 WP-B `02-github-read-only-checks.txt`；本轮不新增归因。

### 2.4 阻断判定

| 条件 | 本机 Windows | 云沙箱 vm | 外部隔离 Docker 主机（待提供） |
| --- | --- | --- | --- |
| Docker Engine ≥24 + Compose v2 | 缺失 | 缺失 | **需提供** |
| 隔离 PG（非 5432 / 非生产） | 本机 55432 为 FIX01 隔离库，本轮未连接 | 不可达 | **需提供或复用隔离 PG** |
| `.env.production`（强制密钥） | 未提供（仅 example） | 不可达 | **需由运维按最小权限下发** |
| 生产只读授权 | 无 | 无 | **另行申请，不在本轮** |

---

## 3. C1 静态审查与本轮修复

### 3.1 审查范围与方法

静态审查对象：`deploy/deploy.sh`、`deploy/rollback.sh`、`deploy/backup-db.sh`、`deploy/cron-backup.sh`、`deploy/docker-compose.production.yml`、`.github/workflows/*`、Worker 入口与运行时（`server/scripts/run-outbox-worker.cjs`、`server/workers/outboxWorkerRuntime.js`、`server/workers/feishuOutboxWorker.js`、`server/routes/outboxAdmin.js`）、环境变量、健康检查、重启策略、依赖关系。

验证手段（均为静态/语法级，未运行容器）：
- shell 脚本 `bash -n`（Git bash 5.3.9）：证据 `05-bash-n-checks.txt`，4 个仓库脚本 + 外部验证脚本全部 exit 0。
- YAML 解析：仓库内 `server/node_modules/js-yaml`；证据 `06-yaml-parse.json`。
- 编排不变量：`tools/wp-c/compose-worker-static-review.cjs`，回执 `04-compose-worker-static-review.json`，11/11 `ok=true`。
- 秘密扫描：`node deploy/ci/secret-scan.mjs --workspace deploy`，证据 `07-secret-scan-deploy.{txt,json}`。

### 3.2 修复清单（commit `115ad6a`，6 文件 +87/-16）

| # | 文件:行 | 处置 | 说明 |
| --- | --- | --- | --- |
| F-1 | `deploy/deploy.sh:195-219`（新增 `wait_worker_running`） | **已修复** | 新增 Worker 容器运行态核对：Worker 无 HTTP API，权威编排 `healthcheck.disable=true`，故只核对 `State.Status == running`，**不读取 `Health.Status`**；Worker fail-closed 退出不作为前端/后端可用性硬门禁，异常输出 `docker logs` 指引。 |
| F-2 | `deploy/deploy.sh:240`（原 L209 断行） | **已修复（语法错误）** | 基线 `show_result` 中一行 `    - 启动监控: ./monitoring/start.sh"` 缺失 `echo "` 前缀，引号未闭合导致整脚本 `bash -n` 退出 2（证据 `baseline/deploy.sh` 复核）。已补为 `echo "    - 启动监控: ./monitoring/start.sh"`。 |
| F-3 | `deploy/deploy.sh:321` | **已修复** | `main()` 在 `wait_healthy` 后调用 `wait_worker_running \|\| true`，非硬门禁，与 F-1 语义一致。 |
| F-4 | `deploy/rollback.sh:351-360` | **已修复** | 回滚元数据可选采集 `hse-outbox-worker`：旧版本栈可能无此容器，缺失时记 `null` 并 `info` 提示，**不中止回滚**（前端/后端/DB 仍为硬门禁）。 |
| F-5 | `deploy/rollback.sh:548-556` | **已修复** | 回滚健康检查后新增 Worker 容器 running 核对（非硬门禁），异常提示查看 `docker logs hse-outbox-worker` 与 Outbox 积压。 |
| F-6 | `.github/workflows/ci-cd.yml:355,358` | **已修复（对齐权威编排）** | 原 `docker compose pull frontend backend` 与 `-f docker-compose.yml -f docker-compose.production.yml up -d frontend backend nginx` 改指 `deploy/docker-compose.production.yml --env-file .env.production`，服务名 `hse-frontend hse-backend hse-outbox-worker`；nginx 反代内置于 `hse-frontend` 镜像。 |
| F-7 | `.github/workflows/deploy.yml:134-135` | **已修复（对齐权威编排）** | 原 `pull frontend` / `up -d frontend nginx` 改指权威编排与 `hse-frontend`。 |
| F-8 | `deploy/backup-db.sh:46-57,137` | **已修复（密码来源对齐）** | 密码读取优先 `POSTGRES_PASSWORD`，兜底 `DB_PASSWORD`；`pg_dump` 经 `docker exec -e PGPASSWORD="$DB_PASSWORD"` 注入。 |
| F-9 | `deploy/cron-backup.sh:83-97` | **已修复（密码来源对齐）** | `.env.production` 与 `.env` 两级均优先 `POSTGRES_PASSWORD`、兜底 `DB_PASSWORD`。 |

### 3.3 未改动 / 刻意保留

- `deploy/docker-compose.production.yml`：本轮**未改动**（SHA256 与 FIX02 基线一致）。
- 未新增服务、未改正式部署架构、未让小程序直连 PG、未改飞书反向覆盖链路。
- `deploy/rollback.sh:496-500` 镜像覆盖 `sed` 仅作用于 `hse-backend` 块；Worker 复用 `hse-backend:prod` 镜像，回滚镜像标签是否随覆盖传播到 Worker **未在本轮验证**（见 §4 残留 R-2）。

### 3.4 备份脚本密码来源（O-3）说明

- 权威模型：`POSTGRES_PASSWORD` 为唯一数据库密码来源，compose 注入 API/Worker `DB_PASSWORD` 与备份 `PGPASSWORD`（compose L51 / L188 / L230）。
- 本轮修复后 Shell 备份脚本先取 `POSTGRES_PASSWORD`，缺失再兜底旧 `DB_PASSWORD`；`backup-db.sh` 原先读出 `DB_PASSWORD` 却未传入 `pg_dump`（死变量），本轮补 `-e PGPASSWORD`。
- **残留限制**：PGTCP 认证（scram-sha-256）下 `PGPASSWORD` 是否被容器接受、备份文件可恢复性，均需外部隔离 DB 实测；本轮无运行态，记 `NOT_RUN`。

### 3.5 静态审查结论

- 编排不变量 11/11 通过（`04-compose-worker-static-review.json`）：Worker 服务定义存在、命令 `node scripts/run-outbox-worker.cjs`、`healthcheck.disable=true`、`restart=unless-stopped`、单副本、`read_only=true`、`depends_on hse-db service_healthy`、不监听 HTTP 端口；Backend/Frontend 依赖链与 DB 回环绑定均符合预期。
- 秘密扫描：21 命中 = `test_fixture` 20 + `documentation` 1；生产配置 0 命中（`07-secret-scan-deploy.json` `summary.findingsCount=21`）。

---

## 4. O-1 ~ O-7 逐项本轮处置

| # | 观察项 | 基线位置 | 本轮处置 | 残留 / 状态 |
| --- | --- | --- | --- | --- |
| O-1 | CI 旧编排服务名 / 文件不一致 | `ci-cd.yml:355,358`；`deploy.yml:133,134` | **部分修复**：两个部署步骤已改指权威 `deploy/docker-compose.production.yml --env-file .env.production` 与 `hse-*` 服务名（F-6/F-7）。 | **残留 R-1**：CI 构建作业仍引用根 `Dockerfile.frontend.vben`（`ci-cd.yml:288`、`deploy.yml:16`、`docker-build.yml:48`），权威前端镜像为 `deploy/Dockerfile.frontend`；`pull` 对本地 tag 镜像的 registry 来源、`.env.production` 在 `/opt/hse-app` 的落地均需外部 Docker/registry 环境核对。 |
| O-2 | deploy/rollback 未覆盖/未重启 Worker | `deploy.sh:154`；`rollback.sh:339,498` | **部分修复**：部署/回滚脚本新增 Worker 容器 running 核对与元数据可选采集（F-1/F-3/F-4/F-5）；`compose up -d`/`down` 本身已覆盖全部服务。 | **残留 R-2**：回滚镜像覆盖 `sed` 未显式作用于 Worker 服务段；Worker 复用 `hse-backend:prod`，标签回滚传播需实测。脚本核对为非硬门禁，Worker fail-closed 时的告警/升级路径需运行态确认。 |
| O-3 | 备份脚本密码来源 | `backup-db.sh:52`；`cron-backup.sh:87,89` | **部分修复**：优先 `POSTGRES_PASSWORD`、兜底 `DB_PASSWORD`，并向 `pg_dump` 注入 `PGPASSWORD`（F-8/F-9）。 | **残留 R-3**：Shell 备份的 TCP 认证通过性、plain SQL gzip 备份可恢复性需隔离 DB 实测；compose `backup` profile 用 `PGPASSWORD=${POSTGRES_PASSWORD:?}`，不受此问题影响。 |
| O-4 | env 面文档不一致 | `deploy/PRODUCTION_READINESS_RUNBOOK.md:21-29`；`deploy/.env.production.example:13-41` | **未改（留作观察）**：Runbook 列 `DB_PASSWORD`、`DATA_ENCRYPTION_KEY`、`ALLOW_INTEGRATION_TESTS`、`TRUST_PROXY`、`PYTHON_PATH`、`OUTBOX_IN_PROCESS_WORKER_ENABLED`；env 示例未列全；Runbook 仍提 `DB_PASSWORD`（新模型不应单独写）。 | **残留 R-4**：需在外部环境核对最终 env 面后补齐示例或标注可选/默认值；本轮不改文档以避免越界。 |
| O-5 | 双前端 Dockerfile | `deploy/Dockerfile.frontend`；`deploy/frontend/Dockerfile:16-22` | **未改（留作观察）**：`deploy/frontend/Dockerfile` 未复制 `nginx.conf`；全仓检索未发现 compose/脚本引用它。 | **残留 R-5**：需确认该文件不被任何构建/部署路径误用；权威 `hse-frontend.build.dockerfile=deploy/Dockerfile.frontend`。 |
| O-6 | 监控编排缺失 | `deploy/deploy.sh:37,251-253,278-280` | **未改（守卫符合预期）**：`monitoring/` 目录在工作树不存在；脚本按 `! -f` 守卫跳过监控起停。 | **残留 R-6**：生产若启用 Prometheus/Grafana/Loki/AlertManager，需先补齐 `monitoring/docker-compose.monitoring.yml`；未启用时跳过行为正确。 |
| O-7 | Grafana 默认口令提示 | `deploy/deploy.sh:266` | **未改（留作观察）**：脚本文案提示 `admin/admin`，仅在可选监控启用时打印。 | **残留 R-7**：启用监控前必须更换默认口令并核对监控编排无硬编码弱口令；不启用则无影响。 |

> 说明：R-1 ~ R-7 均为需在外部隔离环境或后续 Sprint 复核的事项，不构成本轮静态审查的失败项；本轮未把任一残留项记为 PASS。

---

## 5. Worker 健康可观测性盘点（静态）

### 5.1 已具备的证据面（源码静态核对）

| 能力 | 实现位置 | 说明 |
| --- | --- | --- |
| 状态机 | `server/workers/feishuOutboxWorker.js:33-85`、`:430-460` | `pg_sync_outbox.status`：`pending / retry_wait / processing / done / dead`；映射表 `sync_status`：`pending / synced / error / manual_review`。 |
| 单轮计数 | `feishuOutboxWorker.js:1273-1283` | `runOnce` summary：`claimed, done, retry_wait, dead, skipped_duplicate, lease_lost, manual_review, released`；`--once` 输出单行 JSON（`run-outbox-worker.cjs:150`）。 |
| 心跳 / 续租 | `feishuOutboxWorker.js:811-843`、`:1306-1320` | `OUTBOX_HEARTBEAT_INTERVAL_MS`；批内尾部行 `UPDATE locked_at=now()` 续租；租约过期由 `claimBatch` 回收。 |
| 租约守卫 | `feishuOutboxWorker.js:33-85`、`:618-652`、`:700` | 状态 CAS 带 `status='processing' AND locked_by=workerId`；租约丢失零 map 写入。 |
| 幂等 / 去重 | `feishuOutboxWorker.js:1028-1033` | `mapRow.sync_status=synced` → `skipped_duplicate`；upsert `feishu_record_id/sync_hash`。 |
| 优雅退出 | `run-outbox-worker.cjs:164-213`；`outboxWorkerRuntime.js:500-563` | SIGTERM/SIGINT → 中断退避、等待在途、`releaseUnprocessed` 归还租约、关闭自有 Pool；二次信号强制退出；超时兜底 `unref`。 |
| 管理态统计 | `server/routes/outboxAdmin.js:54-65`；`server/services/syncOutboxService.js:239-280` | `GET /api/admin/outbox/stats`（admin/system_admin）：`outboxByStatus / mapByStatus / oldestPendingAgeSeconds`。 |
| 启动配置日志 | `run-outbox-worker.cjs:131-143` | 启动行输出 `mode/dbName/envMode/pollMs/batchSize/leaseMs/heartbeatIntervalMs/targetCount/workerId`（不含密钥）。 |

### 5.2 可观测性缺口（需外部环境补齐确认）

1. **Worker 运行态未对外暴露**：`runtime.getState()`（`runsCompleted / consecutiveErrors / lastSuccessAt / lastSummary / workerId`，`outboxWorkerRuntime.js:448-465`）仅进程内可见；独立 Worker 容器无 HTTP 端点，`/api/health`（`server/app.js:323-369`）不含 Worker 运行态。外部核对只能依赖容器状态、日志行、Outbox 积压 SQL 与 admin 统计端点。
2. **无独立 Worker 探活端点**：compose 已正确禁用继承的 API 健康检查；若后续需要主动探活，需新增受控只读端点（不在本轮范围）。
3. **死信 / 人工复核**：`dead`、`manual_review` 经 `/api/admin/outbox/dead`、`/manual-review` 查看；告警阈值（积压增长、`oldestPendingAgeSeconds`、死信突增）未在编排/脚本中定义。
4. **运行日志/镜像层秘密扫描 NOT_RUN**：容器 env、`docker logs`、`docker history`、前端 dist 产物未扫描（无 Docker、无构建产物）。
5. **Worker 重启自愈**：`restart: unless-stopped` 下崩溃自动拉起、租约回收、积压续传需运行态实测。

---

## 6. 最小外部条件（解除阻断所需）

### 6.1 环境与凭证

1. **隔离 Docker 主机**：Docker Engine ≥24 + Compose v2（或独立 `docker-compose`）；可拉取 `node:24-slim`、`node:24-alpine`、`nginx:alpine`、`postgres:17-alpine`；资源 ≥2 vCPU / 4 GB（DB 限 1G、后端 512M、前端/Worker 各 256M）。
2. **隔离数据库**：与生产物理/逻辑隔离的 PG17（或由 compose `hse-db` 自建空库 + `import_schema.sql`）；禁止指向 5432 / 生产库；库名 `test_hse_fix03_*`。
3. **`.env.production`**：按 `deploy/.env.production.example` 下发，`POSTGRES_PASSWORD`、`JWT_SECRET`、`JWT_REFRESH_SECRET` 为强随机值（非空、非占位、非弱默认、≥12 位）；飞书/微信/COS 凭据未联调时保持空/关闭，Worker 按 fail-closed 处理。
4. **网络**：主机可访问镜像仓库；栈内 `hse-network` 互通；后端 3000 与 DB 5432 仅绑回环。
5. **授权边界**：仅隔离环境；不连接腾讯云、不改生产配置、不部署/切流/回滚生产；生产只读核查另需独立授权。

### 6.2 可复制执行命令（外部隔离主机，仓库根目录）

交付脚本：`evidence/wp-c/compose-worker-runtime-verify.sh`（缺 Docker/Compose 时自动 exit 3 并写 `EXTERNAL_BLOCKED` 回执，未执行项记 `NOT_RUN`）。

```bash
# 0. 前置探测
docker --version && docker compose version

# 1. 配置解析（缺 POSTGRES_PASSWORD 应失败 = fail-closed）
cp deploy/.env.production.example .env.production   # 填强随机值后
docker compose -f deploy/docker-compose.production.yml --env-file .env.production config

# 2. 构建与起栈
docker compose -f deploy/docker-compose.production.yml --env-file .env.production build
docker compose -f deploy/docker-compose.production.yml --env-file .env.production up -d

# 3. 健康检查（DB/后端/前端 healthy；Worker 仅看 running + 日志）
docker inspect --format '{{.State.Health.Status}}' hse-db hse-backend hse-frontend
docker inspect --format '{{.State.Status}}' hse-outbox-worker
curl -sf http://127.0.0.1:3000/api/health

# 4. Worker 日志与启动配置行
docker logs hse-outbox-worker | grep '\[run-outbox-worker\] 配置校验通过'
docker logs hse-outbox-worker 2>&1 | grep -iE 'eyJ[A-Za-z0-9_-]+\.|PGPASSWORD=|password='   # 期望无输出

# 5. Outbox 积压与租约（admin 令牌由隔离环境注入，禁止写真实口令）
curl -s -H "Authorization: Bearer $SEED_ADMIN_TOKEN" http://127.0.0.1:3000/api/admin/outbox/stats
docker exec hse-db psql -U hse_app -d safety_dashboard -c \
  "SELECT status, locked_by, COUNT(*) FROM public.pg_sync_outbox GROUP BY status, locked_by ORDER BY status;"

# 6. 优雅停机与重启自愈
docker stop hse-outbox-worker && docker logs hse-outbox-worker --since 5m | grep '开始优雅停机'
docker start hse-outbox-worker; sleep 8
docker kill hse-outbox-worker; sleep 8
docker inspect --format '{{.State.Status}}' hse-outbox-worker   # 期望 running（unless-stopped）

# 7. 备份 profile
docker compose -f deploy/docker-compose.production.yml --env-file .env.production --profile backup run --rm backup

# 8. 秘密扫描（容器 env / 日志 / 镜像历史）
docker inspect hse-backend hse-outbox-worker hse-db --format '{{range .Config.Env}}{{println .}}{{end}}'
docker logs hse-backend hse-outbox-worker hse-db hse-frontend 2>&1 | grep -iE 'eyJ[A-Za-z0-9_-]+\.|PGPASSWORD=|password='

# 9. 清理（默认不删卷；删卷需另行确认）
docker compose -f deploy/docker-compose.production.yml --env-file .env.production down
docker ps -a --filter name=hse-
```

### 6.3 每步预期结果与责任方

| 步骤 | 预期结果 | 责任方 |
| --- | --- | --- |
| 0 探测 | docker/compose 版本可打印 | 运维/发布执行人 |
| 1 config | 正常 env 解析通过；缺 `POSTGRES_PASSWORD` 解析被拒绝 | 后端开发 + 运维 |
| 2 build/up | 5 服务（含 Worker）容器创建；无构建错误 | 运维/发布执行人 |
| 3 健康 | db/backend/frontend `healthy`；Worker `running`（无 Health 状态） | 运维 + 后端开发 |
| 4 Worker 日志 | 有启动配置行；无致命错误、无秘密泄漏 | 后端开发 |
| 5 积压/租约 | `pending/retry_wait` 不持续增长；`processing` 租约 `locked_by` 非空且在租约窗口；无僵尸租约 | 后端开发 + DBA |
| 6 停机/自愈 | 优雅停机日志存在；kill 后由 `unless-stopped` 拉起 `running`；租约已归还 | 后端开发 + 运维 |
| 7 备份 | `pg_dump -Fc` 成功；`pg_restore --list` 自检通过；可恢复到隔离快照库指纹比对 `identical=true` | DBA + 运维 |
| 8 秘密扫描 | 容器 env/日志/镜像历史无明文秘密；产物目录过扫描器/Trivy | 安全 + 后端开发 |
| 9 清理 | 容器停止；卷未误删；回执记录容器/镜像/卷/网络 | 运维 |

> 不满足以上条件时，任何运行态结论保持 `NOT_RUN` / `EXTERNAL_BLOCKED`，不得用静态解析或原生 Node 证据替代 Compose 运行态 PASS。

---

## 7. 未完成 / 缺口（如实披露，未记 PASS）

1. **Compose / Worker 运行态全链路 NOT_RUN / EXTERNAL_BLOCKED**：未构建镜像、未起栈、未观测健康传导、未做栈内登录/API/静态资源/重启持久化/备份恢复/Worker 优雅停机实测。
2. **生产主机只读核查 EXTERNAL_BLOCKED**：无授权，未核查 OS/进程/端口/环境/PG/Nginx/CF/COS/Outbox/APM。
3. **R-1 CI 编排漂移残留**：CI 构建作业仍引用根 `Dockerfile.frontend.vben`；镜像 registry 来源与 `.env.production` 落地路径待外部环境核对。
4. **R-2 回滚镜像覆盖未显式作用于 Worker**；Worker 标签回滚传播需实测。
5. **R-3 Shell 备份认证/可恢复性**未实测；compose `backup` profile 路径不受影响。
6. **R-4 ~ R-7**：env 面对齐、双前端 Dockerfile 确认、监控编排补齐、Grafana 默认口令更换，均待外部环境/后续 Sprint。
7. **镜像/容器/日志/构建产物秘密扫描 NOT_RUN**；Trivy 镜像扫描、容器 env 与运行日志正则扫描未执行。
8. 本轮未改写正式部署架构：权威编排仍为 `deploy/docker-compose.production.yml`；未新增双主写、未让小程序直连 PG、未改飞书反向覆盖链路。

---

## 8. 证据索引

| 文件 | 内容 |
| --- | --- |
| `evidence\wp-c\01-windows-host-env-detection.txt` | 本机 Windows 工具探测原始输出（docker/compose/podman/nerdctl/ctr/containerd 均 NOT FOUND） |
| `evidence\wp-c\01b-cloud-vm-detection.txt` | 云沙箱 vm 工具探测 + 内核/内存/无 DinD 结论 |
| `evidence\wp-c\02-github-runners.json` | `gh api runners` 只读回执（`total_count=0`） |
| `evidence\wp-c\03-git-diff-before-commit.txt` | 提交前完整 `git diff` |
| `evidence\wp-c\03-git-diff-stat.txt` | 提交前 diff 统计（6 文件 +87/-16） |
| `evidence\wp-c\04-compose-worker-static-review.json` | 编排 11/11 不变量 + Worker 健康证据面盘点 |
| `evidence\wp-c\05-bash-n-checks.txt` | 4 个仓库脚本 + 外部验证脚本 `bash -n` 退出码（全 0） |
| `evidence\wp-c\06-yaml-parse.json` | 7 个 YAML 解析结果（含 baseline 对照；两条 WARN 为既有 GitHub Actions 表达式写法，非本轮引入） |
| `evidence\wp-c\07-secret-scan-deploy.txt` / `.json` | 源码/编排配置秘密扫描（21 命中，生产配置 0） |
| `evidence\wp-c\08-file-hashes.json` | 关键文件字节数 + SHA256 |
| `evidence\wp-c\09-git-traceability.txt` | 提交 HEAD / Parent / Tree |
| `evidence\wp-c\compose-worker-runtime-verify.sh` | 外部隔离 Docker 主机运行态验证脚本（本轮 NOT_RUN） |
| `evidence\wp-c\baseline\` | 本轮修改前 6 个文件副本（供 diff 与基线语法复核） |
| `tools\wp-c\compose-worker-static-review.cjs` | 编排/Worker 静态审查工具（只读，可复跑） |
| `tools\wp-c\yaml-parse-check.cjs` | YAML 解析对照工具（baseline vs modified） |

参照 FIX02 只读证据：`F:\hse-sprint13-fix02-gate\deliverables\SPRINT13FIX02-COMPOSE-RUNTIME-VERIFICATION.md`、`evidence\wp-b\`。

---

## 9. 边界声明

- 本轮在 `fix03/wp-c` 分支提交 1 个 commit（`115ad6a`）；**未 push、未合并 main / PR #7**，未修改其他 worktree，未触碰 `F:\hse-sprint13-fix03`、`F:\hse-sprint13-fix02`、`F:\hse-sprint13-fix02-gate`（只读参考）。
- 未安装 Docker / Podman / containerd；未构建镜像、未起容器、未部署/重启/停止/切流/回滚任何正式服务。
- 未连接腾讯云、未触碰 5432 / 55432 / 55433 / 55434 任何 PG 实例。
- 本机隔离原生 Node/PG 结论沿用 FIX01/FIX02，不替代 Compose 运行态；本报告所有 `NOT_RUN` / `EXTERNAL_BLOCKED` 项不得记为 PASS，生产准入状态不因本轮静态审查而变化。
