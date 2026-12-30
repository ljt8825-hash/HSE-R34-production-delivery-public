# SPRINT13FIX02-COMPOSE-RUNTIME-VERIFICATION — WP-B 正式 Docker Compose 运行态验证（HSE-Sprint-13-FIX02）

## 0. 基线与范围

| 项 | 值 |
| --- | --- |
| 任务 | HSE-Sprint-13-FIX02 WP-B「正式 Docker Compose 运行态验证」 |
| 仓库 | `ljt8825-hash/HSE`（只读工作树，未修改其中任何文件） |
| 候选工作树 | `F:\hse-sprint13-fix02-gate\worktrees\candidate` |
| HEAD | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| Tree | `5c5812029ec2bd9b5cfd6be4313460eb714039c4` |
| Parent | `8cfd53aaae317137937c6b639b27dc9e9f538800` |
| 分支 | `integration/hse-sprint13-fix02-release-gate`（porcelain 变更数 = 0） |
| 目标编排（唯一权威） | `deploy/docker-compose.production.yml`（11,626 B，SHA256 `FB4EBED4…5FD8F7`） |
| 本轮日期 | 2026-12-30（Asia/Shanghai） |
| 产出目录 | 报告 `F:\hse-sprint13-fix02-gate\deliverables\`；证据 `F:\hse-sprint13-fix02-gate\evidence\wp-b\`；工具 `F:\hse-sprint13-fix02-gate\tools\wp-b\` |

> 状态词：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `EXTERNAL_BLOCKED`。后三者不计 PASS；代码通过、脚本存在、静态解析通过均不等于运行态 PASS。本轮未改写正式部署架构，未安装 Docker，未连接腾讯云/生产 PG，未 push、未提交。

---

## 1. 最终判定

| 层 | 判定 | 说明 |
| --- | --- | --- |
| Compose 正式编排运行态（构建/起栈/健康/多服务依赖/Worker/备份 profile/重启持久化） | **`EXTERNAL_BLOCKED`**（条件性 `NOT_RUN`） | 本机 Windows 与云主机 `vm` 两个环境均无 Docker / Compose / Podman / containerd，无法构建镜像或起容器；未进入运行态。 |
| 编排文件静态结构审查 | **`PASS_WITH_GAPS`** | 5 个服务的不变量核对全部通过（23/23 项 `ok=true`）；遗留 7 项观察项需在具备 Docker 的外部环境复核（§3.3）。 |
| 生产主机只读核查（进程/端口/环境/PG/Nginx/COS/Outbox/APM） | **`EXTERNAL_BLOCKED`** | 无生产只读授权；未连接生产域名 / 5432 / 腾讯云，不做推断。 |

**一句话结论：** 权威编排 `deploy/docker-compose.production.yml` 的静态结构与 fail-closed 配置在只读解析下通过核对；但**正式 Compose 运行态在本机与云沙箱均被外部环境阻断（无容器运行时），本轮不能记 PASS**。已交付可在隔离 Docker 主机直接执行的验证脚本与命令清单（§6），外部条件满足后回填回执即可形成运行态结论。

### 1.1 十维度状态总表

| # | 验证维度 | 运行态状态 | 静态核对 | 证据 / 依据 |
| --- | --- | --- | --- | --- |
| 1 | 健康检查（healthcheck） | **NOT_RUN** | 通过：前端 wget、后端 Node fetch `/api/health`、DB `pg_isready`、Worker 禁用继承 API 健康检查 | `04-compose-static-review.json` → `hse-frontend/hse-backend/hse-db/hse-outbox-worker.invariants` |
| 2 | 数据库连接 | **NOT_RUN** | 通过：`DB_HOST=hse-db`、`DB_PORT=5432`、`DB_NAME/DB_USER` 默认值、密码统一 `POSTGRES_PASSWORD` 注入 | compose L46–51、L185–199；FIX01 原生 PG fail-closed 已实测 |
| 3 | 登录鉴权 | **NOT_RUN** | 通过：`/api/auth/login`、`/api/auth/current-user`、`authMiddleware`；匿名受保护端点 401 已在 FIX01 原生链路实测 | `server/routes/auth.js:266,546`；FIX01 `SPRINT13FIX01-RUNTIME-VERIFICATION.md` §2.3 |
| 4 | 关键 API（只读探针） | **NOT_RUN** | 路由存在：`/api/hazards`、`/api/core/users`、`/api/vehicles`、`/api/regulations`、`/api/overview` | `server/app.js:402–420`；FIX01 原生端点探针 200/401 |
| 5 | 前端静态资源 | **NOT_RUN** | 通过：Nginx SPA 回退、`/assets/` 长缓存、`index.html` no-cache、构建 `build:naive` | `deploy/nginx.conf:147–173`；`deploy/Dockerfile.frontend:35,41` |
| 6 | 错误 DB 地址/端口/配置缺失 fail-closed | **NOT_RUN**（Compose 层）；原生层 FIX01 已 **PASS** | 通过：compose `${POSTGRES_PASSWORD:?…}` 缺一则配置解析失败；应用/Worker 启动守卫拒绝缺失/空/占位/弱默认/过短/不一致 | compose L51、L188、L230；`server/utils/productionEnvGuard.js:39–83`；FIX01 §3/§4 |
| 7 | 容器重启 / 服务重启 / 数据持久化 | **NOT_RUN** | 通过：常驻服务 `restart: unless-stopped`；持久化卷 `postgres_data`、`uploads_data`；DB 端口仅绑 `127.0.0.1`；Worker 单副本 | compose L67、L102、L141、L181、L195–196、L263–269 |
| 8 | 备份 / 恢复 | **NOT_RUN**（Compose 层）；原生层 FIX01 已 **PASS** | 通过：`backup` profile 一次性服务，`pg_dump --format=custom` + `pg_restore --list` 自检；Shell 备份脚本并存 | compose L215–260；`deploy/backup-db.sh`；FIX01 §5/§6 |
| 9 | 镜像 / 容器 / 日志 / 构建产物秘密扫描 | 源码/编排配置 **PASS_WITH_GAPS**（生产配置 0 命中；21 条为测试夹具/文档）；镜像/容器/运行日志/构建产物 **NOT_RUN** | 21 条命中全部为测试夹具/文档示例；权威编排、Dockerfile、Nginx、env 示例 **0 命中** | `03-secret-scan-deploy.{txt,json}` |
| 10 | 清理（容器/镜像/卷/网络/临时库） | **NOT_RUN** | 静态：日志轮转 `json-file 50m×5`；脚本提供 `compose down`（默认不删卷）与进程/端口回执 | compose L53–57；`tools/wp-b/compose-runtime-verify.sh` 维度 10 |

---

## 2. 阻断证据（命令 + 原始输出）

### 2.1 本机 Windows（DESKTOP-FOO62V3）

命令与原始输出见证据 `01-windows-host-env-detection.txt`。复核要点：

```text
OS: Microsoft Windows 11 专业版 build 26300；CPU i5-12400；RAM 31.7 GB
docker          => NOT FOUND
docker-compose  => NOT FOUND
podman          => NOT FOUND
nerdctl         => NOT FOUND
DOCKER_HOST     => <未设置>
docker --version        => ERROR: The term 'docker' is not recognized ...
docker-compose --version=> ERROR: The term 'docker-compose' is not recognized ...
podman --version        => ERROR: The term 'podman' is not recognized ...
```

结论：本机无容器运行时与 Compose 插件，无法 `build` / `up` / `exec` / `logs` / `inspect`。

### 2.2 云主机（env `vm`，Linux 沙箱）

命令与原始输出见证据 `01b-cloud-vm-detection.txt`。复核要点：

```text
host: vefaas-...-sandbox；kernel 6.6.95.bck.4-rc6-amd64；AMD EPYC 9Y24；mem 3.9Gi
docker / docker-compose / podman / nerdctl / ctr / containerd => NOT FOUND
DOCKER_HOST=<unset>；/.dockerenv 不存在；cgroup 0::/（自身即沙箱容器）
docker --version => command not found (exit 127)
podman --version => command not found (exit 127)
```

结论：云沙箱本身无 Docker/DinD 能力，且未提供可挂载的外部 Docker 主机；不具备起栈条件。

### 2.3 GitHub Actions 只读核查（未触发任何 workflow、未 push）

命令与原始输出见证据 `02-github-read-only-checks.txt`。

- 鉴权：`gh auth status` → 账号 `ljt8825-hash`（token scope `gist, read:org, repo`）。
- `gh run list --repo ljt8825-hash/HSE --limit 20`：最近 20 条均 `completed/failure`；push 触发的 `ci.yml`/`ci-cd.yml`/`deploy.yml` 时长 `0s`（作业未在可用 runner 上展开）；`Security Scan`（schedule）18s 失败。
- `gh api repos/ljt8825-hash/HSE/actions/runners` → `{"total_count":0,"runners":[]}`（无注册自托管 runner）。
- 匿名 API（vm，未鉴权）：repo/workflows/runs 均 `404`，runners `401 Requires authentication`。

> 解读：CI 侧同样没有可承载 Docker Buildx/Compose 的在线 runner；近期失败与 runner 容量/编排配置相关，但因无运行态证据，本轮只记录现象，不归因到具体代码缺陷。

### 2.4 阻断判定

| 条件 | 本机 Windows | 云沙箱 vm | 外部 Docker 主机（待提供） |
| --- | --- | --- | --- |
| Docker Engine / Compose v2 | 缺失 | 缺失 | **需提供** |
| 隔离 PG（非 5432/非生产） | 本机 55432 可用（FIX01 隔离库） | 不可达 | **需提供或复用隔离 PG** |
| `.env.production`（强制密钥） | 未提供（仅 `.env.example`/`.env.production.example`） | 不可达 | **需由运维按最小权限下发** |
| 生产只读授权 | 无 | 无 | **另行申请，不在本轮** |

---

## 3. 编排静态结构审查

### 3.1 服务与不变量（`04-compose-static-review.json`）

解析器：仓库内 `server/node_modules/js-yaml`（只读引用）；工具 `tools/wp-b/compose-static-review.mjs`，退出码 0。

| 服务 | 镜像 / 构建 | 端口 | 依赖条件 | 健康检查 | 持久化 / 安全 | 不变量 |
| --- | --- | --- | --- | --- | --- | --- |
| `hse-frontend` | `deploy/Dockerfile.frontend`（nginx:alpine 阶段） | `80:80` | backend `service_healthy`、db `service_healthy` | busybox `wget http://127.0.0.1/`，30s/5s/3 次/启动 10s | `no-new-privileges`、`cap_drop: ALL`；日志 50m×5 | 3/3 ok |
| `hse-backend` | 镜像 `hse-backend:prod`；构建 `deploy/Dockerfile.backend`（node:24-slim） | `127.0.0.1:3000:3000` | db `service_healthy` | Node fetch `/api/health`，15s/5s/3 次/启动 20s | `uploads_data:/app/uploads`；`no-new-privileges`、`cap_drop: ALL`；内存 512M/预留 128M | 5/5 ok |
| `hse-outbox-worker` | 复用 `hse-backend:prod`；命令 `node scripts/run-outbox-worker.cjs` | 无（不监听 HTTP） | db `service_healthy` | `healthcheck.disable: true`（不伪造 healthy） | `read_only: true` + tmpfs `/tmp`；单副本；256M | 6/6 ok |
| `hse-db` | `postgres:17-alpine` | `127.0.0.1:5432:5432` | — | `pg_isready -U ${DB_USER:-hse_app} -d ${DB_NAME:-safety_dashboard}`，10s/5s/5 次/启动 10s | `postgres_data:/var/lib/postgresql/data`；`import_schema.sql:ro` 初始化；内存 1G | 6/6 ok |
| `backup` | `postgres:17-alpine` | 无 | db `service_healthy` | 无（一次性 profile） | 挂 `../backups:/backups`、`../server/scripts:/scripts:ro`；`profiles: [backup]` | 3/3 ok（restart 策略 N/A） |

顶层：卷 `postgres_data`（`hse_postgres_data`）、`uploads_data`（`hse_uploads_data`）；网络 `hse-network`（bridge）。

### 3.2 强制 / 可选环境变量（compose 解析层）

- compose `${...:?}` 强制变量（缺一则 `docker compose config` 解析失败）：**`POSTGRES_PASSWORD`**（compose L51、L188、L230）。
- 可选默认变量：`DB_NAME`（默认 `safety_dashboard`）、`DB_USER`（默认 `hse_app`）。
- 经 `env_file: ../.env.production` 注入、由应用/Worker 启动守卫强制校验：`JWT_SECRET`、`JWT_REFRESH_SECRET`（守卫 `REQUIRED_SECRET_ENV_VARS`）；`DB_PASSWORD` 由 `POSTGRES_PASSWORD` 同源注入，守卫另校一致性。
- 守卫拒绝类别：`missing / empty / placeholder / weak_default / too_short / PASSWORD_MISMATCH`（`productionEnvGuard.js:39–49,60–83`）；不评估熵值，强随机由密钥生成/分发流程保证。

### 3.3 静态观察项（需外部 Docker 环境复核，均非已实测失败）

| # | 代码 | 位置（file:line） | 观察 | 建议复核动作 |
| --- | --- | --- | --- | --- |
| O-1 | `CI_COMPOSE_LEGACY_REF` | `.github/workflows/ci-cd.yml:355,358`；`.github/workflows/deploy.yml:133,134` | CI 部署步骤仍用旧根编排 `docker-compose.yml -f docker-compose.production.yml` 与旧服务名 `frontend/backend/nginx`；权威编排服务名为 `hse-frontend/hse-backend/hse-outbox-worker/hse-db`。旧根 `docker-compose.yml` 服务为 `postgres/backend/frontend`、`postgres:15-alpine`，与权威编排不一致。 | 在 Docker 主机核对 CI 部署目标是否已切到 `deploy/docker-compose.production.yml` 及新服务名；未切换前 CI deploy 步骤对权威编排会找不到服务。 |
| O-2 | `SCRIPT_WORKER_NOT_RESTARTED` | `deploy/deploy.sh:154`；`deploy/rollback.sh:339,498` | 重启/回滚服务列表仅 `hse-db/hse-backend/hse-frontend`，未显式含 `hse-outbox-worker`。 | 运行态确认 Worker 由 `restart: unless-stopped` 自动拉起，或在脚本服务列表补入 Worker。 |
| O-3 | `BACKUP_SCRIPT_PASSWORD_SOURCE` | `deploy/backup-db.sh:52`；`deploy/cron-backup.sh:87,89` | Shell 备份脚本从 env 文件读 `DB_PASSWORD`；权威模型已统一为 `POSTGRES_PASSWORD` 单一来源（compose 注入 `DB_PASSWORD/PGPASSWORD`）。若 `.env.production` 只写 `POSTGRES_PASSWORD`，Shell 备份路径可能取不到密码。 | 运行态用 `POSTGRES_PASSWORD` 来源跑通 Shell 备份；或脚本改为读 `POSTGRES_PASSWORD`。compose `backup` profile 服务本身用 `PGPASSWORD=${POSTGRES_PASSWORD:?}`，不受此问题影响。 |
| O-4 | `ENV_SURFACE_RECONCILE` | `deploy/PRODUCTION_READINESS_RUNBOOK.md:21-29`；`deploy/.env.production.example:13-41` | Runbook 列 `DATA_ENCRYPTION_KEY`、`TRUST_PROXY`、`PYTHON_PATH`、`OUTBOX_IN_PROCESS_WORKER_ENABLED`、`ALLOW_INTEGRATION_TESTS` 等生产变量；env 示例未列全。 | 外部环境核对最终 env 面，补齐示例或在 Runbook 标注可选/默认值。 |
| O-5 | `FRONTEND_DOCKERFILE_DUAL` | `deploy/Dockerfile.frontend:44`；`deploy/frontend/Dockerfile:16-22` | 两份前端 Dockerfile：前者复制 `deploy/nginx.conf`，后者未复制 nginx 配置。权威 `hse-frontend.build.dockerfile = deploy/Dockerfile.frontend`。 | 确认 `deploy/frontend/Dockerfile` 未被任何 compose/CI 引用；避免构建产物缺 Nginx 反代配置。 |
| O-6 | `MONITORING_COMPOSE_ABSENT` | `deploy/deploy.sh:37`；`deploy/deploy.sh:220-224`；`deploy/deploy.sh:247-250` | `deploy.sh` 引用 `monitoring/docker-compose.monitoring.yml`，但该文件不在候选工作树；脚本按 `! -f` 守卫跳过监控起停。 | 生产若启用可观测性（Prometheus/Grafana/Loki/AlertManager），需先补齐该监控编排；未启用时该跳过行为符合预期。 |
| O-7 | `MONITORING_DEFAULT_CRED_HINT` | `deploy/deploy.sh:235` | 脚本文案提示 Grafana 默认 `admin/admin`；仅在可选监控启用时打印。 | 生产若启用监控，必须更换默认口令并核对监控编排无硬编码弱口令；不启用则无影响。 |

---

## 4. 十维度逐项核对（静态依据 + 未执行原因）

### 4.1 健康检查（healthcheck）
- **静态**：后端探活镜像内 Node fetch `/api/health`（`deploy/Dockerfile.backend:44-45`，compose L116）；DB `pg_isready`（compose L199）；前端 busybox wget（compose L77）；Worker 显式 `healthcheck.disable: true`（compose L149-150），避免对无 HTTP 进程误判 unhealthy。
- **运行态**：**NOT_RUN**。未起容器，无法观测健康检查实际周期、退出码与 unhealthy 传导；`depends_on: service_healthy` 的等待行为未实测。
- **外部复核**：`compose up -d` 后逐服务 `docker inspect --format '{{.State.Health.Status}}'`；确认 backend/frontend 转 `healthy`，Worker 仅看容器 `running` + 日志 + Outbox 积压。

### 4.2 数据库连接
- **静态**：后端/Worker 同锚点 `DB_HOST=hse-db`、`DB_PORT=5432`、`DB_NAME/DB_USER` 默认值（compose L46-49）；密码由 `POSTGRES_PASSWORD` 注入 `DB_PASSWORD`（L51）；DB 服务 `postgres:17-alpine`，端口仅绑 `127.0.0.1`（L183）。
- **运行态**：**NOT_RUN**。未观测后端到 PG 的连接建立、连接池参数、身份校验与重连。
- **可参照的原生证据**：FIX01 在隔离 PG `127.0.0.1:55432` 实测坏库/坏端口均在监听前 `DB_IDENTITY_CHECK_FAILED` 退出（exit 1，未伪装健康）；该证据属原生 Node/PG 层，不等于 Compose 栈内连接已验证。

### 4.3 登录鉴权
- **静态**：登录 `POST /api/auth/login`（`server/routes/auth.js:266`）；当前用户 `GET /api/auth/current-user`（:546）；`app.use('/api', authMiddleware)`（`server/app.js:253`）。
- **运行态**：**NOT_RUN**。未在 Compose 栈内完成登录取令牌、受保护端点 401/200 与令牌校验。
- **可参照的原生证据**：FIX01 原生链路匿名受保护端点 401、带合成 JWT 后 `/api/core/users` 200（3 行）等；未覆盖 Compose Nginx → 后端的鉴权透传。

### 4.4 关键 API（只读探针）
- **静态**：路由注册于 `server/app.js:402-420`：`/api/hazards`、`/api/vehicles`、`/api/regulations`、`/api/violations`、`/api/accidents`、`/api/overview` 等；`/api/core/users` 由 FIX01 探针验证可达。
- **运行态**：**NOT_RUN**。未经 Nginx `:80` 反代到后端逐端点取状态码与行数。
- **外部复核**：脚本维度 5 遍历 `/api/hazards`、`/api/core/users`、`/api/vehicles`、`/api/regulations`、`/api/overview`，记录 HTTP 码与响应体落日志。

### 4.5 前端静态资源
- **静态**：`deploy/nginx.conf`：`/assets/` 30 天 immutable 缓存（L148-153）；带哈希 JS/CSS/字体 1h 缓存（L156-160）；`index.html` no-store（L163-168）；History 模式回退 `try_files $uri $uri/ /index.html`（L171-173）；隐藏文件 `location ~ /\. deny all`（L77-81）。前端镜像 `build:naive` 产物 `apps/web-naive/dist`（`deploy/Dockerfile.frontend:35,41`）。
- **运行态**：**NOT_RUN**。未实测 `index.html` 200、哈希资源 200、SPA 深链回退 200、gzip/缓存头实际下发。
- **外部复核**：`curl -i /`、抽取 `/assets/*` 资源码、`curl /some/spa/route` 期望 200 回退。

### 4.6 错误 DB 地址 / 端口 / 配置缺失 fail-closed
- **静态**：
  - Compose 层：`POSTGRES_PASSWORD` 用 `${VAR:?…}`，缺一则 `config` 解析拒绝启动（L51、L188、L230）。
  - 应用层：`validateProductionSecrets` 拒绝 missing/empty/placeholder/weak_default/too_short/不一致；`validateEnv` 缺 `DB_HOST/DB_USER` 退出 1（`validateEnv.js:53-74`）。
  - Worker：`FEISHU_SYNC_ENABLED` 非 true 等条件不满足时 fail-closed 退出（compose 头注释 L33-35；`run-outbox-worker.cjs`）。
- **运行态**：Compose 层 **NOT_RUN**（未跑缺变量 `config` 与坏库/坏端口起栈）；原生层 FIX01 **PASS**（坏库/坏端口 exit 1、无监听、恢复后 200）。
- **外部复核**：去掉 `POSTGRES_PASSWORD` 跑 `compose config` 应失败；注入错误 `DB_PORT`/不存在库，后端/Worker 应退出 1 且不监听端口；不得出现“端口已起但健康伪装 200”。

### 4.7 容器重启 / 服务重启 / 数据持久化
- **静态**：常驻服务 `restart: unless-stopped`（frontend/backend/worker/db）；卷 `postgres_data`、`uploads_data`（compose L263-269）；DB 数据目录挂卷（L196）；上传目录挂卷（L113）；Worker 单副本（L162）。
- **运行态**：**NOT_RUN**。未实测 `docker restart` 后数据留存、`kill -9` 后 `unless-stopped` 自动拉起、重启后健康恢复与指纹一致。
- **外部复核**：记录基线 `pg_sync_outbox` 行数 → 重启 db/backend → 比对行数；`docker kill hse-backend` 后 8s 内观察状态回到 `running` 并恢复 healthy。

### 4.8 备份 / 恢复
- **静态**：`backup` profile 服务用 `pg_dump --format=custom --no-owner --no-privileges`，`pg_restore --list` 自检（compose L235-249）；`deploy/backup-db.sh`（plain SQL gzip，7 天保留）、`deploy/cron-backup.sh`（方案二 `compose run backup`）并存。
- **运行态**：Compose 层 **NOT_RUN**；原生层 FIX01 **PASS**（`pg_dump -Fc` 1,053,804 B，SHA256 `E01CACD9…4001B43`；恢复库 166 表/553 行 `identical=true`；指纹自测 A/B/C 全过）。
- **外部复核**：`compose --profile backup run --rm backup`；`pg_restore` 到隔离快照库 → `db-fingerprint.cjs` + `db-compare.cjs` 期望 `identical=true`。注意 O-3 密码来源需先核对。

### 4.9 镜像 / 容器 / 日志 / 构建产物秘密扫描
- **源码/编排配置静态扫描**：`node deploy/ci/secret-scan.mjs --workspace deploy`，退出码 1（命中规则），21 条命中 = `test_fixture` 20 + `documentation` 1；规则 `hardcoded_credential_assignment` 17、`weak_default_credential` 4。**权威编排、后端/前端 Dockerfile、Nginx 配置、env 示例 0 命中**。README:394 `AI_API_KEY=ollama` 为本地 Ollama 占位说明；测试夹具内为合成假值，非生产秘密。
- **NOT_RUN**：镜像历史层、容器环境变量、运行日志、前端 dist/构建产物的秘密扫描未执行（无 Docker、无构建产物）。CI `security-scan.yml` 现有 npm audit + grep 规则 + Trivy FS 扫描，未含镜像/容器/日志扫描。
- **外部复核**：`docker inspect` 对比容器 env 秘密字段；`docker logs` 正则扫 JWT(`eyJ…`)、`PGPASSWORD=`、`password=`；`docker history` 与 dist 目录过扫描器/Trivy 镜像扫描。

### 4.10 清理
- **静态**：日志轮转 `json-file max-size=50m max-file=5`（compose L53-57）；脚本默认不 `down -v`（避免误删持久化卷），清理回执记录容器/镜像/卷/网络与临时库。
- **运行态**：**NOT_RUN**。未产生需清理的容器/镜像/卷/临时库；本轮未触碰 5432/55432/55433/55434 任何 PG 实例。

---

## 5. 最小外部条件（解除阻断所需）

1. **隔离 Docker 主机**：Docker Engine ≥ 24 + Compose v2 插件（或独立 `docker-compose`），可拉取 `node:24-slim`、`node:24-alpine`、`nginx:alpine`、`postgres:17-alpine`；资源 ≥ 2 vCPU / 4 GB（DB 限 1G、后端 512M、前端/Worker 各 256M）。
2. **隔离数据库**：与生产物理/逻辑隔离的 PG17（或由 compose 内 `hse-db` 自建空库 + `import_schema.sql`）；禁止指向 5432/生产库；库名 `test_hse_fix02_*`。
3. **`.env.production`**：按 `deploy/.env.production.example` 下发，至少 `POSTGRES_PASSWORD`、`JWT_SECRET`、`JWT_REFRESH_SECRET` 为强随机值（非空、非占位、非弱默认、≥12 位）；飞书/微信/COS 凭据在未联调时保持空/关闭，Worker 按 fail-closed 处理。
4. **网络**：主机可访问 Docker Hub/镜像仓库；栈内 `hse-network` 互通；后端 3000 与 DB 5432 仅绑回环。
5. **授权边界**：仅隔离环境；不连接腾讯云、不改生产配置、不部署/切流/回滚生产；生产只读核查另需独立授权（本轮 `EXTERNAL_BLOCKED`）。

> 不满足以上条件时，任何运行态结论都应保持 `NOT_RUN` / `EXTERNAL_BLOCKED`，不得用静态解析或原生 Node 证据替代 Compose 运行态 PASS。

---

## 6. 可执行验证脚本与命令（外部环境回填用）

### 6.1 交付脚本
- `F:\hse-sprint13-fix02-gate\tools\wp-b\compose-static-review.mjs` — 只读静态结构审查（本轮已执行，回执 `04-compose-static-review.json`）。
- `F:\hse-sprint13-fix02-gate\tools\wp-b\compose-runtime-verify.sh` — 外部 Docker 主机运行态验证脚本，覆盖 §1 全部十维度；缺 Docker/Compose 时自动退出码 3 并写 `EXTERNAL_BLOCKED` 回执，不把未执行项记 PASS。

### 6.2 手工命令清单（在仓库根目录）

```bash
# 0. 前置探测
docker --version && docker compose version

# 1. 配置解析（缺强制变量应失败 = fail-closed）
cp deploy/.env.production.example .env.production   # 填强随机值后
docker compose -f deploy/docker-compose.production.yml --env-file .env.production config

# 2. 构建与起栈
docker compose -f deploy/docker-compose.production.yml --env-file .env.production build
docker compose -f deploy/docker-compose.production.yml --env-file .env.production up -d

# 3. 健康检查
docker inspect --format '{{.State.Health.Status}}' hse-db hse-backend hse-frontend
curl -sf http://127.0.0.1:3000/api/health
curl -sf http://127.0.0.1/api/health

# 4. 登录鉴权（隔离种子账号；禁止把真实口令写入脚本/日志）
curl -s -X POST http://127.0.0.1:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"<seed_admin>","password":"<seed_pass>"}'
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/hazards            # 期望 401
curl -s -H "Authorization: Bearer <token>" http://127.0.0.1:3000/api/auth/current-user

# 5. 前端静态资源
curl -i http://127.0.0.1/
curl -i http://127.0.0.1/<抽取的 /assets/... js|css>
curl -i http://127.0.0.1/some/spa/route                                  # 期望 SPA 回退 200

# 6. 重启 / 持久化
docker restart hse-db hse-backend
docker kill hse-backend && sleep 8 && docker inspect --format '{{.State.Status}}' hse-backend

# 7. 备份 / 恢复
docker compose -f deploy/docker-compose.production.yml --env-file .env.production --profile backup run --rm backup

# 8. 秘密扫描（源码/配置/镜像/容器 env/日志/产物）
node deploy/ci/secret-scan.mjs --workspace deploy --out secret-scan-deploy.txt --report secret-scan-deploy.json
docker inspect hse-backend hse-outbox-worker hse-db --format '{{range .Config.Env}}{{println .}}{{end}}'
docker logs hse-backend hse-outbox-worker hse-db hse-frontend 2>&1 | grep -iE 'eyJ[A-Za-z0-9_-]+\.|PGPASSWORD=|password='

# 9. 清理（默认不删卷；删卷需另行确认）
docker compose -f deploy/docker-compose.production.yml --env-file .env.production down
docker ps -a --filter name=hse-
```

### 6.3 回执约定
脚本输出 JSON 维度状态：`healthcheck / db_connection / login_auth / key_apis / frontend_static / fail_closed / restart_persistence / backup_restore / secret_scan / cleanup`，取值 `PASS / FAIL / NOT_RUN / EXTERNAL_BLOCKED`；每个维度附命令、退出码、日志路径。本机/沙箱运行该脚本将在维度 `environment` 返回 `EXTERNAL_BLOCKED`，其余 `NOT_RUN`。

---

## 7. 秘密扫描明细（本轮已执行部分）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 扫描器 | `deploy/ci/secret-scan.mjs`，workspace=`deploy` | `03-secret-scan-deploy.exit.txt`（exit 1） |
| 命中总数 | 21（`test_fixture` 20 / `documentation` 1） | `03-secret-scan-deploy.json` `summary.findingsCount` |
| 规则分布 | `hardcoded_credential_assignment` 17；`weak_default_credential` 4 | 同上 `findings[].rule` |
| 生产配置命中 | **0**：`docker-compose.production.yml`、`Dockerfile.backend`、`Dockerfile.frontend`、`nginx.conf`、`.env.production.example` 均无命中 | 同上 `findings[].file` 过滤结果 |
| 命中位置 | `tests/sprint11/app-release-launch.cjs`(4)、`tests/sprint12/config-guard-cos-probe.cjs`(8)、`tests/sprint13/config-guard-cos-probe.cjs`(8)、`README.md:394`(1) | `03-secret-scan-deploy.txt` |
| 镜像层 / 容器 env / 运行日志 / dist 产物 | **NOT_RUN**（无 Docker、无构建产物） | — |

> 测试夹具内为合成假值与守卫反例，不构成生产秘密泄漏；逐条人工签字分类沿用 FIX01 R-15 口径，不在本轮范围。

---

## 8. 未完成 / 缺口（如实披露，未记 PASS）

1. **Compose 运行态全链路 NOT_RUN/EXTERNAL_BLOCKED**：未构建镜像、未起栈、未观测健康检查传导、未做栈内登录/API/静态资源/重启持久化/备份恢复实测。
2. **生产主机只读核查 EXTERNAL_BLOCKED**：无授权，未核查 OS/进程/端口/环境/PG/Nginx/CF/COS/Outbox/APM。
3. **O-1 CI 编排漂移**：CI deploy 步骤仍指向旧根编排与旧服务名，需在 Docker 环境核对是否切换到权威编排。
4. **O-2 Worker 重启/回滚未纳入脚本服务列表**；**O-3 Shell 备份脚本密码来源**与统一 `POSTGRES_PASSWORD` 模型可能不一致；**O-4 env 面** Runbook 与示例未对齐；**O-5 双前端 Dockerfile** 需确认未被误用；**O-6 监控编排缺失**（可选，脚本按守卫跳过）；**O-7 Grafana 默认口令提示**，启用监控前须更换。
5. **镜像/容器/日志/构建产物秘密扫描 NOT_RUN**；Trivy 镜像扫描、容器 env 与运行日志正则扫描未执行。
6. **PITR / 加密备份 / 异地副本 / 线上 Outbox 续传 / APM 告警**：沿用 FIX01 R-14，条件不具备。
7. 本轮未改写正式部署架构：权威编排仍为 `deploy/docker-compose.production.yml`；未新增双主写、未让小程序直连 PG、未改飞书反向覆盖链路。

---

## 9. 证据索引

| 文件 | 内容 |
| --- | --- |
| `evidence\wp-b\01-windows-host-env-detection.txt` | 本机 Windows 工具探测原始输出（docker/compose/podman/nerdctl 均 NOT FOUND） |
| `evidence\wp-b\01b-cloud-vm-detection.txt` | 云沙箱 vm 工具探测 + 匿名 API 404/401 原始输出 |
| `evidence\wp-b\02-github-read-only-checks.txt` | `gh auth status`、`gh run list`、`gh api runners` 只读输出（runners=0，近期 runs failure/0s） |
| `evidence\wp-b\03-secret-scan-deploy.txt` | 源码/编排配置秘密扫描命中清单（脱敏预览） |
| `evidence\wp-b\03-secret-scan-deploy.json` | 扫描结构化结果（分类/规则/文件） |
| `evidence\wp-b\03-secret-scan-deploy.exit.txt` | 扫描退出码（1 = 命中规则） |
| `evidence\wp-b\04-compose-static-review.json` | 服务不变量核对（23/23 ok）+ 7 项观察项（含 file:line refs） |
| `evidence\wp-b\04-compose-static-review.exit.txt` | 静态审查退出码（0） |
| `evidence\wp-b\05-git-traceability.txt` | HEAD/Tree/Parent/分支/干净状态 + 关键文件 SHA256/字节数 |
| `evidence\wp-b\06-manifest.json` | 本轮证据/工具/报告清单（字节数 + SHA256） |
| `tools\wp-b\compose-static-review.mjs` | 静态结构审查工具（只读，可复跑） |
| `tools\wp-b\compose-runtime-verify.sh` | 外部 Docker 主机运行态验证脚本（本轮 NOT_RUN） |

参照 FIX01 只读证据：`F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-RUNTIME-VERIFICATION.md`、`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md`、`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md`、`SPRINT13FIX01-RELEASE-READINESS.md`（R-12/R-13/R-14 缺口口径一致）。

---

## 10. 边界声明

- 本轮只读候选工作树；**未修改仓库代码、未提交、未 push、未合并 main / PR #7**。
- 未安装 Docker / Podman / containerd；未构建镜像、未起容器。
- 未连接腾讯云、未触碰 5432 / 55432 / 55433 / 55434 任何 PG 实例；未读写 `F:\hse-sprint13-fix02`（并发会话目录）。
- 本机隔离原生 Node/PG 结论沿用 FIX01，不替代 Compose 运行态；本报告所有 `NOT_RUN`/`EXTERNAL_BLOCKED` 项不得记为 PASS，生产准入状态不因本轮静态审查而变化。
