# 部署方式与回滚路径比较报告（HSE-RELEASE-GATE-01 / 任务 C）

- 审查基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 目标环境假设：腾讯云 Ubuntu 22.04 主机；PostgreSQL 为腾讯云生产 PostgreSQL（唯一业务权威数据源）；Nginx/反向代理提供 HTTPS 与 API 转发；本轮不安装 Docker、不部署生产服务、不修改系统配置。
- 本机可执行验证边界：本机为 Windows 11；Task04 已用当前候选原生 Node.js（v22.23.2）完成 Worker 真实子进程 8/8 与隔离 PG 验证（见 `docs/local-test/WORKER-CURRENT-CANDIDATE-REVERIFY-REPORT.md`）。**Ubuntu systemd、Nginx 生产配置与 Node 24 实际运行态尚未在本机验证，不能写成已完成运行态验收。**

## 1. 结论摘要

| 问题 | 结论 |
| --- | --- |
| 是否必须使用 Docker | **否**；原生 Node.js + systemd + 现有 Nginx 是可行且更符合最小依赖的路径 |
| 推荐方案 | **方案 A：原生 Node.js 24 LTS + systemd 托管 `hse-api` 与独立 `hse-outbox-worker` 服务 + 宿主机 Nginx**（不使用 Docker 作为前置） |
| 当前 Docker Compose 是否可直接用于生产 | **否**；现状 `deploy/docker-compose.production.yml` 启动本地 `hse-db`（`postgres:17-alpine`）并在 `x-backend-env` 中把 `DB_HOST` 固定为 `hse-db`，会连接 compose 内新库而非腾讯云生产 PG，且以旧 `scripts/import_schema.sql` 初始化，严重偏离单权威架构 |
| PM2 是否可选 | 可选但不是最小依赖首选；若采用 PM2，必须新增独立 Worker app（现无）并修正根配置 cluster 2/占位 deploy、`server/` 配置端口 5666 等不一致 |
| 原生路径还缺哪些代码/脚本 | systemd unit、独立 Worker 环境配置模板、DB/readiness 健康探针、原生 `pg_dump`/恢复校验/备份定时器、生产迁移入口、原生部署/回滚脚本；均需在预发或经授权后验证 |
| 本轮是否完成生产部署 | **否**；本轮仅设计、静态审查与本机只读检查；未修改任何生产配置/服务/数据 |

## 2. 现有部署资产只读审查

### 2.1 Docker Compose 路径现状

| 文件/位置 | 现状 | 生产适用性判断 |
| --- | --- | --- |
| `deploy/docker-compose.production.yml:38-52` | `x-backend-env` 固定 `NODE_ENV=production`、`DB_HOST: hse-db`、`DB_PORT: "5432"`、`DB_PASSWORD: ${POSTGRES_PASSWORD}` | **与腾讯云 PG 单权威冲突**：`environment` 覆盖 `env_file`，即使 `.env.production` 配了外部 PG，API/Worker 仍连本地 compose 内 `hse-db` |
| `deploy/docker-compose.production.yml:184-220` | 定义 `hse-db`（`postgres:17-alpine`），挂 `scripts/import_schema.sql` 初始化，端口 `127.0.0.1:5432` | 本地新库+旧初始化脚本，不是当前 `unified_schema.sql` + `001..014` 正式链；不能替代腾讯云生产 PG |
| `deploy/docker-compose.production.yml:98-134` | `hse-backend` 仅绑定 `127.0.0.1:3000`，使用 Node24 镜像 healthcheck（fetch `/api/health`） | 仅进程存活探活；匿名 `/api/health` 不查 DB（见 §3.4），不能独立证明 DB 就绪 |
| `deploy/docker-compose.production.yml:136-182` | `hse-outbox-worker` 同镜像 `node scripts/run-outbox-worker.cjs`；无 HTTP；`outbox-worker-healthcheck.cjs`；read_only/tmpfs；单副本 | Worker 运行模型可复用；但受 `DB_HOST: hse-db` 影响，且环境模板缺 Worker 必需变量 |
| `deploy/docker-compose.production.yml:222-258` | `backup` profile 用 `postgres:17-alpine` 对 `hse-db` 执行 `pg_dump` | 只适合 compose 本地库，不适用于腾讯云 PG |
| `deploy/deploy.sh:59-85,116-152` | 强依赖 `docker`、`docker compose`、`deploy/docker-compose.production.yml` 和 `.env.production`，启动 `hse-db/hse-backend/hse-frontend` | Docker-only；若用于腾讯云 PG 需大改并验证，不能直接用 |
| `deploy/rollback.sh:1-27,69-76` | 基于 Docker 镜像标签/容器状态回滚，引用 compose 与 worker-health-gate | 原生 Node 路径不可直接用；回滚需按 symlink/版本目录设计 |
| `deploy/backup-db.sh:37-44,88-107,137-148` | 硬编码容器 `hse-db`，`docker exec pg_dump`，恢复提示也是 `docker exec` | 不适用于腾讯云 PG；需改宿主机 `pg_dump` 或云备份 |
| `deploy/scripts/worker-health-gate.sh:15-58` | 用 `docker inspect --format ...` 与 `docker exec` 判定 Worker 健康 | Docker-only；原生路径需调用 `systemctl is-active` + `node scripts/outbox-worker-healthcheck.cjs` |
| `scripts/health-check.sh:14-20,141+` | 检查 Docker 容器/后端/数据库等 | Docker-only 入口，不能作为原生部署健康检查 |

### 2.2 原生 Node 路径现状

| 文件/位置 | 现状 | 缺口 |
| --- | --- | --- |
| `server/package.json:6-21,32-70` | 原生 Node 入口 `node app.js`；无 `engines` 字段；依赖 `pg`、`express`、`jsonwebtoken`、`bcrypt` 等 | 生产应显式锁定 Node 24（Runbook 要求）；当前本机验证 Node 22.23.2，需目标节点验证 |
| `server/scripts/run-outbox-worker.cjs:48-53,82-151` | 独立 Worker 入口；支持 `--once`、`--timeout-ms`；生产密钥强校验；优雅 SIGTERM/SIGINT；自建 pg Pool；不读进程内 `.env`（由 `DOTENV_CONFIG_PATH` 或外部环境注入） | 需 systemd 单独 unit、独立 env 文件、`FEISHU_CLIENT_MODULE`/映射配置 |
| `server/scripts/outbox-worker-healthcheck.cjs:11-20,125-163` | 独立健康检查 CLI：heartbeat 新鲜 + running + DB SELECT 1 + Outbox 统计 + 连续错误可控 + 消费循环已证明；exit 0/1/2 | 需系统定时探活/告警接线；`OUTBOX_HEARTBEAT_FILE` 必须指向 Writer 写入位置 |
| `ecosystem.config.js:26-99` | 仅 `hse-backend`；`instances: 2`、`exec_mode: cluster`、PORT 3000、PM2 日志；deploy 段为 `your-production-server.com` / `your-org` 占位 | **无 Worker app**；生产不应使用占位 deploy；cluster 2 与 Worker 单实例/资源预算需核对 |
| `server/ecosystem.config.js` | 仅 `hse-backend`，fork 单实例，PORT 5666（历史端口） | 与根配置/现代生产端口不一致；无 Worker app |
| `server/app.js:323-369` | `/api/health`：匿名仅返回 `status:'ok'`；有效 token 才查 DB，失败返回 503 `degraded` | 缺独立 readiness 探针；匿名探活不能检测 DB 断连 |
| `server/db/migrations/run-migrations.cjs:5-18,38-55` | 迁移执行器（账本、SHA256 校验、advisory lock、单迁移事务、dry-run/down），但**强制仅 test_* 库且非 5432 端口** | 无生产迁移授权入口；生产 DDL 不能直接执行 |
| `server/services/outboxReconciliationService.js`；`server/scripts/check-outbox-reconciliation.cjs:8-16,25,123-136` | 只读对账服务与 CLI；默认只读、写补偿需显式授权 | CLI 仅允许 `test_*`；生产只读对账入口缺失（飞书启用前需补） |

## 3. 方案 A：原生 Node.js + systemd（推荐）

### 3.1 组件与目录设计

- 发布目录：`/opt/hse/releases/<git-sha>/`（后端源码/依赖与前端静态产物），当前版本软链 `/opt/hse/current`；回滚只需切换软链并重启服务。
- 运行用户：专用非 root 用户 `hse`（`useradd --system --home /opt/hse --shell /usr/sbin/nologin hse`）；文件由 root 所有，运行用户只读；上传/临时目录仅授予必要写权限。
- 环境文件：`/etc/hse/hse.env`（`root:hse 0640`），只存运行时变量；密钥值不写入 unit、命令行、日志或 Git。若使用 systemd `LoadCredential`，凭据文件放 `/etc/credstore` 或在 `hse.env` 中控制权限；无论哪种方式，均不得把真实密钥贴入报告。
- Nginx：沿用腾讯云已有 Nginx/证书配置（只读核对后小步变更）；静态目录指向 `/opt/hse/current/frontend-dist`（或发布流水线产物路径）；`/api/` 反代 `http://127.0.0.1:3000`；WebSocket `/ws` 保持 Upgrade；上传大小/超时与现有 `deploy/nginx.conf` 对齐（需核对生产域名/TLS/转发 `/api/mobile/v1/` 和 `/api/wechat-auth/`）。
- 日志：后端/Worker 交 systemd journald（`journalctl -u hse-api -u hse-outbox-worker`），配置 journald 持久化与轮转/保留；业务日志文件由 Winston 输出至 `/var/log/hse`（若启用文件日志，需 logrotate）。不要输出密钥/完整个人数据。
- 上传/附件：若生产当前使用本地磁盘，需在 `hse-api.service` 中使用独立可写目录 `/var/lib/hse/uploads`；若按目标架构切 COS，则挂载/注入 COS 凭据，Nginx `/uploads/` 代理策略按现有配置核对。**未取得 COS 联调前不得声称 COS 已生效。**

### 3.2 systemd unit 设计（示例，尚未在目标主机安装）

**API 服务 `/etc/systemd/system/hse-api.service`：**

```ini
[Unit]
Description=HSE API (Node.js)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=hse
Group=hse
WorkingDirectory=/opt/hse/current/server
Environment=NODE_ENV=production
EnvironmentFile=/etc/hse/hse.env
ExecStartPre=/usr/bin/node --check /opt/hse/current/server/app.js
ExecStart=/usr/bin/node /opt/hse/current/server/app.js
Restart=always
RestartSec=5
TimeoutStopSec=30
KillSignal=SIGTERM
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/log/hse /var/lib/hse/uploads
LimitNOFILE=65535
StandardOutput=journal
StandardError=journal
SyslogIdentifier=hse-api

[Install]
WantedBy=multi-user.target
```

**Outbox Worker 独立服务 `/etc/systemd/system/hse-outbox-worker.service`：**

```ini
[Unit]
Description=HSE Outbox Worker (PG -> Feishu Bitable async replica)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=hse
Group=hse
WorkingDirectory=/opt/hse/current/server
Environment=NODE_ENV=production
EnvironmentFile=/etc/hse/hse.env
Environment=OUTBOX_HEARTBEAT_FILE=/run/hse-worker/outbox-worker-heartbeat.json
RuntimeDirectory=hse-worker
RuntimeDirectoryMode=0750
ExecStart=/usr/bin/node /opt/hse/current/server/scripts/run-outbox-worker.cjs
Restart=always
RestartSec=5
TimeoutStopSec=60
KillSignal=SIGTERM
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/log/hse
LimitNOFILE=65535
StandardOutput=journal
StandardError=journal
SyslogIdentifier=hse-outbox-worker

[Install]
WantedBy=multi-user.target
```

**部署注意：**
- **不要同时启用 `hse-outbox-worker.service` 与 `app.js` 内嵌 Worker**：`OUTBOX_IN_PROCESS_WORKER_ENABLED` 保持未设置/非 `true`；生产只运行一个独立 Worker 实例。
- 在真实飞书 API 未验收且业务未要求同步时，保持 `FEISHU_SYNC_ENABLED=false` 并**不启用/不启动** `hse-outbox-worker.service`（否则 Worker 会 fail-closed 退出/重启循环，属预期安全行为）。启用飞书需完成 `FEISHU-REAL-API-VERIFICATION-PLAN.md` 并单独授权。
- `ExecStartPre=/usr/bin/node --check ...` 只检查语法，不代替运行态健康检查；若 Node 安装路径不是 `/usr/bin/node`，以 `command -v node` 为准（版本必须先验证为 Node 24 LTS）。
- `ProtectSystem=strict` 下 `/opt/hse/current` 只读可运行，但软链切换后需确认 permissions；若上传目录/日志路径不同，按实际调整 `ReadWritePaths` 并在预发验证，避免因权限导致启动失败。
- systemd 单元文件、用户、目录、Nginx 配置均需在预发环境先做 `systemd-analyze verify` / `nginx -t` 与启动冒烟，**本轮未在 Ubuntu 执行，不能标为已验收**。

### 3.3 服务启动、守护与故障恢复

| 场景 | 设计 | 验证要求 |
| --- | --- | --- |
| API 启动与异常退出 | `hse-api.service` `Restart=always`、`RestartSec=5`；`systemctl enable --now`；启动前检查 env/密钥/DB 连接 | 预发验证进程崩溃自动拉起；journald 可查日志 |
| Worker 独立运行 | 单独 `hse-outbox-worker.service`，单实例；SIGTERM 触发 runtime graceful stop 归还租约（`TimeoutStopSec=60`） | 预发验证启停、崩溃重启、租约归还与恢复消费（Task04 已有本机子进程证据，但非 systemd 运行态） |
| 数据库断连恢复 | API `pg.Pool` 报错由业务层失败返回；Worker `pool.on('error')` 保留进程等待恢复（`run-outbox-worker.cjs:70-75`），runtime 连续错误退避 | 预发/隔离环境模拟 DB 断开再恢复；健康探针须返回异常，不能仅看 API 200 |
| 日志/进程异常监控 | journald + `systemctl is-active`/`is-failed` + 健康 CLI 定时探活；告警接入现有运维渠道（待确认） | 预发验证日志轮转、告警触发与静默恢复 |
| 配置与密钥管理 | `/etc/hse/hse.env` 0600/0640；不提交 Git；`NODE_ENV=production`、强制密钥由启动校验（`productionEnvGuard.js`）；`ALLOW_INTEGRATION_TESTS` 不设置；`TRUST_PROXY=1`（Nginx 一层） | `systemd-analyze verify` + 启动日志无敏感值；检查 env 文件权限 |

### 3.4 健康检查/就绪检查（必须修正的地方）

- 现状：匿名 `GET /api/health` 永远返回 200 `status:"ok"`，**不查数据库**（`server/app.js:323-369`）；有效 token 才返回 `database.status=disconnected` 且 HTTP 503。
- 生产建议（最小改动优先级）：
  1. **短期不修改业务代码：** systemd `ExecStartPre` 只做静态检查；外部监控用两项组合——“API 匿名 liveness”+“独立 DB 探活”（`pg_isready` 或只读账号 `SELECT 1`），并人工/定时调用带有效 service token 的 `/api/health` 检查 503；禁止把匿名 `/api/health` 单独当就绪证明。
  2. **建议的最小代码改进（P2，需另立任务）：** 增加仅限本机或受保护 token 的 `/api/health/ready`（或类似）执行 `SELECT 1` 并按 DB 状态返回 200/503；匿名 `/api/health` 保持最小信息不泄露 DB 细节。
- Worker 健康检查直接使用现有 `server/scripts/outbox-worker-healthcheck.cjs`（`OUTBOX_HEARTBEAT_FILE=/run/hse-worker/outbox-worker-heartbeat.json`，`DB_NAME` 等 env 注入）；exit 0=healthy、1=unhealthy、2=配置/IO 错误；输出为不含密钥/业务 payload 的 JSON。systemd 可配合 `ExecStartPost` 轮询、或独立 timer 探活。注意该 CLI 会以 `DB_PORT`/`DB_NAME` 连接并 `SELECT 1`，需确认生产 DB 账号有该权限且遵守只读要求。

### 3.5 备份、恢复与回滚

- **备份：**宿主安装 PostgreSQL 客户端工具（`pg_dump` 版本应不低于生产服务器主版本，如生产 17 则使用 17 客户端），使用专用只读备份账号或受控凭据文件（`PGPASSFILE` 权限 600，不放在命令行/日志）；示例：
  `pg_dump -h <tencent-pg-host> -p <port> -U <backup_user> -d safety_dashboard --format=custom --no-owner --no-privileges -f /var/backups/hse/hse_$(date +%Y%m%d_%H%M%S).dump`
  随后执行 `pg_restore --list <dump>` 校验可读；加密/压缩后复制到与生产库隔离的异地存储（如同租户 COS 备份桶或另一可用区），设置保留策略。**不要使用 `deploy/backup-db.sh` 的 `docker exec hse-db` 路径。**
- **恢复演练：**发布前/季度在独立恢复环境按备份恢复并核对关键表行数（`employee`、`personnel_insurance`、`violation_records`、`hse_target_contracts`、`grid_areas`、`pg_sync_outbox`）与抽样业务接口；记录实际 RTO/RPO。恢复演练只能针对隔离实例，禁止覆盖生产库。
- **发布回滚：**发布前保留当前 release 软链目标与 Git SHA；新版本部署到新 `/opt/hse/releases/<sha>`，执行迁移（按 P0/P1 门禁）→ 切换 `/opt/hse/current` → `systemctl restart hse-api`（如启用 Worker 再重启 Worker）→ 验证健康/关键接口/数据对账。失败时先停新流量/Worker（Nginx 维护页或保留旧端口策略按运维审批），软链切回旧 release 并重启；保留日志与数据库现场。
- **数据库迁移失败处理：**当前 `run-migrations.cjs` 每个迁移在单事务中、失败即 `ROLLBACK` 并停止后续迁移；不要自动执行 down 中 `DROP TABLE/COLUMN` 脚本。若已有部分迁移提交且与预期不一致，停止应用写入，评估使用发布前逻辑备份/PITR 恢复或人工审批的逆向 SQL；任何恢复生产库均需单独授权。`006` 的 down 仅 `SELECT 1`，不会自动删除审计数据。
- **原生回滚脚本：**需新增 `deploy/native/deploy.sh`、`rollback.sh`、`backup-pg.sh`、`restore-verify.sh`、`health-gate.sh`（本轮仅设计，未创建/未执行）；与现有 Docker 脚本分开，避免混用。

### 3.6 生产迁移入口设计（原生部署必须补齐）

- 当前 `run-migrations.cjs` 仅 `test_*` + 非 5432，不能用于生产；需要在候选分支新增**显式授权的生产迁移包装器**（不改变测试守卫，不让测试脚本直接连生产）：
  - 强门禁：`NODE_ENV=production`、`ALLOW_PRODUCTION_MIGRATION=1`（显式授权变量）、`MIGRATION_EXPECTED_DB_NAME`/`MIGRATION_EXPECTED_HOST` 与连接后 `current_database()`/`inet_server_addr()` 二次核对、维护窗口标记、拒绝交互式默认值；
  - 复用同一迁移文件列表/SHA256 账本/单迁移事务/advisory lock；
  - 执行前强制检查最近备份完成且 `pg_restore --list` 通过（失败即拒绝迁移）；
  - 输出每迁移耗时、锁等待/警告与最终 `schema_migrations` 摘要；不包含任何自动 `DROP`/`CASCADE`；
  - 先在**生产克隆/预发库**完成 20 个正式迁移、重复执行幂等、历史 JSONB 边界、历史 Schema 升级与数据对账，再经用户单独授权窗口执行生产。
- 在未提供该入口与预发演练证据前，生产迁移状态为 `NOT_RUN`，详见门禁清单 P0-1/P1-2。

### 3.7 PM2 备选方案（若团队更熟悉 PM2）

- 需要执行 `npm i -g pm2`（额外全局依赖）并新增 Worker app（独立 fork、单实例），例如在 ecosystem 中增加 `hse-outbox-worker`（script `server/scripts/run-outbox-worker.cjs`、`instances:1`、`exec_mode:'fork'`、`autorestart:true`、独立日志、`kill_timeout:60000`）。
- 必须修正：根 `ecosystem.config.js` 的 `deploy` 占位远端不得使用；cluster 2 需核对 DB 连接数/内存预算（512M×2）与 Worker 单实例；`server/ecosystem.config.js` 的 PORT 5666 与生产 3000/Nginx upstream 对齐或明确废弃。
- PM2 自身需 `pm2 startup`/`pm2 save` 做开机自启；健康检查仍需外部 systemd timer/cron/监控调用健康 CLI。相对 systemd 多一层 Node 守护进程依赖，因此**推荐 systemd，PM2 作为可选替代**。

## 4. 方案 B：Docker Compose（条件性可行，但非当前首选）

### 4.1 若坚持使用 Docker Compose，必须完成的改造

1. **删除或禁用 `hse-db` 本地数据库服务**，API/Worker 通过 env 注入 `DB_HOST=<腾讯云PG内网地址>`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`；不要再用 `x-backend-env` 固定 `DB_HOST: hse-db`；不得挂载/初始化新的本地 `postgres_data` 作为生产库。
2. **移除旧 `scripts/import_schema.sql` 初始化**；迁移改为经审批的独立迁移任务/容器（使用生产迁移包装器，先备份/克隆演练），不得用旧 initdb 目录构建生产库。
3. `backup` 服务不能以 `hse-db` 为目标；改为宿主机/独立备份任务对腾讯云 PG 执行 `pg_dump`，或使用云备份/PITR。
4. 重新验证 `deploy.sh`、`rollback.sh`、`worker-health-gate.sh`、`scripts/health-check.sh` 的容器假设（镜像仓库、标签、healthcheck、日志、资源限制）；Worker 继续单副本；`/api/health` 仍是匿名探活，需组合 DB 就绪探针。
5. 宿主机需安装并维护 Docker Engine/Compose（Ubuntu 22.04 可行，但非零依赖；Windows 本机 Docker Desktop 更不能作为生产前置）；镜像构建/推送/拉取、磁盘空间、日志轮转、安全补丁均需运维流程。

### 4.2 比较结论

| 维度 | 方案 A 原生 Node.js + systemd | 方案 B Docker Compose |
| --- | --- | --- |
| 额外运行时依赖 | 仅 Node 24 LTS（+ 现有 Nginx/systemd），最小依赖 | Docker Engine/Compose + 镜像仓库/构建/拉取流程 |
| 与腾讯云 PG 单权威 | 直接 `DB_HOST` 连腾讯云 PG，天然匹配 | 现有 compose 自带本地 PG 且覆盖 DB_HOST，**必须大改后才可用**；否则有数据分叉风险 |
| 启动/守护 | systemd 原生 `Restart=always`、开机自启、journald | 容器 restart policy + healthcheck；依赖 Docker daemon |
| Worker 独立运行 | 独立 `hse-outbox-worker.service` 单实例 | 已有独立 `hse-outbox-worker` 服务定义（当前只作为 compose 内服务可用） |
| 健康检查 | 需补 DB readiness/认证探针；Worker CLI 复用 | API healthcheck 仍匿名；Worker healthcheck 可复用 |
| 部署/回滚运行态 | 需新建原生脚本；软链切换直观，DB 恢复依赖备份/PITR | 已有 Docker 脚本但绑定本地 hse-db，需改外部 PG 后重验；镜像回滚容易 |
| 备份/恢复 | 宿主机 `pg_dump`/云备份；需新增脚本 | backup 服务当前绑定 hse-db；需改为外部 PG 或宿主机任务 |
| 资源/复杂度 | 较低；单 Node 进程组 + Nginx | 较高；镜像构建/容器层/存储/网络/日志额外开销 |
| 本机/预发验证现状 | 原生 Node Worker 已有 Task04 本机 8/8 证据；Ubuntu systemd 未跑 | 本机未安装 Docker；Compose 生产路径未运行态验证，且静态审查发现阻断性配置冲突 |
| 推荐度 | **高（首选）**；补齐 §3.2–§3.6 产物后预发验证 | 条件性可选；必须先改造外部 PG 与备份/迁移，且不把 Docker 当必要前置 |

## 5. 配置与密钥管理核对清单（原生部署）

| 变量/项 | 要求 | 现状/备注 |
| --- | --- | --- |
| `NODE_ENV=production` | 关闭内存降级，DB 故障显式失败 | 必须；`validateEnv.js`/`productionEnvGuard.js` 强制密钥校验 |
| `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD` | 指向腾讯云生产 PG；不写入仓库 | 需只读核对连接地址与权限；`DB_PASSWORD` 与 `POSTGRES_PASSWORD` 若同时存在需一致 |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` / `DATA_ENCRYPTION_KEY` | 随机强密钥，不入库/日志 | 生成与分发由独立流程；启动校验不做熵评分 |
| `ALLOW_INTEGRATION_TESTS` | 必须未设置或非 `true` | 生产禁止集成测试入口 |
| `OUTBOX_IN_PROCESS_WORKER_ENABLED` | 默认关闭；独立 Worker 模式不启用 | 避免与 systemd Worker 双消费 |
| `FEISHU_SYNC_ENABLED` | 真实 API 未验收前 `false`；验收后单独授权开启 | 开启时还需 `FEISHU_CLIENT_MODULE`、`FEISHU_SYNC_ALLOWED_TARGETS`（`appToken:tableId`）、`FEISHU_OUTBOX_TARGET_MAP`、显式字段映射；模板待补 |
| `TRUST_PROXY` | 按 Nginx 层数设置（通常 1） | 需核对 Nginx 实际拓扑 |
| `PYTHON_PATH` | 智能 Excel 解析所需 Python 绝对路径 | 若生产使用该功能需验证；不得假定存在 |
| `ATTACHMENT_STORAGE_DRIVER` / COS 变量 | 按目标 COS 架构配置 | 当前 `.env.production.example` 为空；真实 COS 联调未授权（P1/P2） |
| `WX_MINIPROGRAM_*` | 小程序登录/绑定必需 | 未配置时接口 fail-closed 返回 503 `WECHAT_CONFIG_MISSING`；真实联调未授权 |
| 生产 Nginx 路由 | 静态、`/api/`、`/uploads/`、`/ws`、`/api/mobile/v1/`、`/api/wechat-auth/` | 仓库 `deploy/nginx.conf` 仍写 `upstream backend { server hse-backend:3000; }`（Docker 服务名）与 `/usr/share/nginx/html`，原生部署需改写为 `127.0.0.1:3000` 与宿主机静态目录并核对腾讯云现有配置 |

## 6. 本机可执行验证与本轮未执行项

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 当前候选原生 Node Worker 真实子进程（隔离 PG + Mock 飞书） | PASS（复用 Task04 8/8） | 非本轮重复测试；覆盖启动/心跳/Outbox 消费/幂等/重试/DB 断连/强杀恢复/健康检查 |
| 当前候选关键入口 `node --check`（Node v22.23.2） | PASS（6/6 exit 0） | 本轮只读检查，原始输出 `logs/gate-readonly-checks.log`；不等于 Node24 运行态验证 |
| Ubuntu 22.04 systemd unit 语法/启动/停止/重启 | `NOT_RUN` | 本机 Windows，无 systemd；需预发或授权目标主机验证 |
| 原生 Nginx 配置改写与 TLS/域名/路由核对 | `NOT_RUN` | 需只读查看生产 Nginx 配置并经授权变更 |
| 宿主机 `pg_dump`/恢复演练/腾讯云备份策略 | `NOT_RUN` | 需授权访问生产/云控制台与隔离恢复环境 |
| Docker Compose 路径（改造后）运行态验证 | `NOT_RUN` | 本机未安装 Docker；本轮明确不安装；现有 compose 静态审查判定不可按现状用于腾讯云 PG |
| 生产部署/重启/切流 | `NOT_RUN`（禁止） | 按严格安全边界，本轮不执行、不宣布生产 READY |

## 7. 结论

- **不强依赖 Docker**：推荐**方案 A 原生 Node.js 24 + systemd 独立 API/Worker 服务 + 现有 Nginx + 腾讯云 PostgreSQL**；它避免 Windows 本机/生产额外 Docker 依赖，同时天然符合腾讯云 PG 单权威。
- **原生方案不是“现成可一键上线”**：必须先补齐 systemd unit、Worker 独立配置与环境模板、DB readiness 探针、原生备份/恢复、生产迁移入口、部署/回滚脚本，并在预发 Ubuntu 22.04 / Node24 环境完成运行态验收。
- **Docker Compose 现有配置禁止直接用于腾讯云生产**：本地 `hse-db` 与旧 `import_schema.sql` 会引入数据分叉/旧 Schema 风险；只有在删除本地库、改为外部腾讯云 PG、更新迁移/备份/探针并重新验证后才可作为备选。
- 在以上完成前，生产状态保持 **`PRODUCTION_NOT_READY`**，技术状态 **`PASS_WITH_GAPS`**。
