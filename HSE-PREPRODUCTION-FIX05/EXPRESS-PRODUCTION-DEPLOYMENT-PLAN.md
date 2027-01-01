# FIX05 Express 统一 API 生产部署预案

状态：模板与本地隔离验证完成；**生产部署 = NOT_RUN（本轮禁止部署）**
模板目录：`deploy/fix05/`；适用基线：`304c544d41fdf8057723e3ab0966da65befb1cdf`

## 1. 现状事实与边界识别

- 生产事实来源：`docs/191副/project_memory.md` 等仓库文档记录腾讯云上现有 `h5-mobile`（旧 H5 `/opt/h5-mobile/frontend` 与旧只读 API、独立 `h5-mobile.service`）以及 Cloudflare 旧 Worker（`grid-mobile-cloudflare`，`STORAGE_BACKEND=feishu` 直读写飞书）。本轮未连接生产，也未对这些事实做实时核验；上线前必须做只读盘点确认。
- **旧 H5 / 旧只读 API ≠ 新统一 Express 生产入口**：不得用“旧站点仍在运行”推断新 Express 已部署；也不得直接修改旧 `h5-mobile.service`、旧 Nginx server 块或证书。
- 新统一入口：`server/app.js`（同源托管 Vben PC + `/api/*` + `/uploads/*` + `/metrics` + `/ws`），业务库为腾讯云 PostgreSQL，Worker 独立运行并异步推送飞书展示副本。

## 2. 代码与入口审查

- 启动入口：`server/app.js`，`PORT` 默认 8791、`HOST` 默认 `0.0.0.0`（FIX05 前忽略 HOST，现已修复为 `HOST` 生效；生产模板设为 `127.0.0.1`）。
- 路由注册：107 个挂载点、544 条唯一 method+path（静态盘点，详见 `EXPRESS-API-INVENTORY.md` 与 `deploy/fix05/express-api-inventory.json`）。`/api` 后挂全局 `authMiddleware`；8 条公开/可选 JWT 路由；移动端 `/api/mobile/v1/*` 与 `/api/mobile/auth/*`、`/api/wechat-auth/*` 走 `mobileAuthGuard` 或专门鉴权。
- 健康检查：`/api/health` 匿名分支不查数据库；认证分支查询数据库，但数据库不可达时 `authMiddleware` 的 `checkUser` 会先失败并按匿名处理，仍返回 200 且不含 `database` 字段（本地已复现）。**匿名 `/api/health` 不能作为 DB 就绪探针**。
- 数据库就绪：管理员 JWT 调用 `/api/postgres/status`；本地实测 DB 不可达时返回 HTTP 503，正常时 HTTP 200 且 `data.online=true`；其 `catch` 分支会返回 `error` 文本，生产应限制仅管理员可达并避免错误细节外泄到公网日志。
- 连接池/SSL（`server/config/db.js`、`server/utils/deployConfig.js`）：
  - `DB_POOL_MAX` 默认 30、`DB_POOL_IDLE_TIMEOUT_MS` 默认 30000、`DB_POOL_CONNECTION_TIMEOUT_MS` 默认 5000；
  - `DB_SSL=true/1/require/verify-full/verify-ca` 开启 TLS，默认 `rejectUnauthorized=true`；`DB_SSL_CA_PATH` 读取 CA；仅显式 `DB_SSL_REJECT_UNAUTHORIZED=false` 可关闭校验（不推荐）；
  - Worker（`run-outbox-worker.cjs`、`feishuOutboxWorker.js`）自有连接池同样应用 `DB_SSL`。
  - 超时：代码未见独立 `statement_timeout`/`idle_in_transaction_session_timeout` 设置，建议由 PG 角色级 `statement_timeout` 与 Nginx `proxy_read_timeout` 共同约束（需 DBA 确认，不自动改）。
- 后台调度器（默认行为需特别注意）：
  - `initHealthCheckScheduler`：FIX05 前硬编码启用；现由 `HEALTH_CHECK_ENABLED=false` 可关，默认启用；
  - `initAssessmentScheduler`、`initMonthlyLedgerImportScheduler`、`initTrainingLedgerAutoInitScheduler`：`SCHEDULER_ENABLED === 'false'` 时关闭，否则默认启用；
  - `initWpsGridSyncScheduler`：需 `SCHEDULER_ENABLED === 'true'` + `WPS_GRID_SYNC=true` + 凭证才注册；
  - 生产模板 `env.production.example` 将 `SCHEDULER_ENABLED=false`、`HEALTH_CHECK_ENABLED=false`、`WPS_GRID_SYNC=false`，首个候选版本仅验证 HTTP API + PG 基础读写，后台调度逐项审批后再启用。
  - `server/.env.example` 第 138 行存在 `WPS_GRID_SYNC=true`，**不得照搬示例**；WPS 仅历史数据单向 Pull 且 `/api/wps/dbsheet/integration-test`、`/cleanup` 会写/删 WPS 外部表，生产必须保持关闭且禁止调用。
- 文件与目录：`UPLOAD_DIR` 默认 `./uploads`（模板改 `/var/lib/hse-production/uploads`）；`ATTACHMENT_STORAGE_DRIVER=local` 时用 `ATTACHMENT_LOCAL_DIR`；代码将日志写到 `server/logs`，模板用 systemd journal 同时保留文件日志；`logs` 目录必须可写。
- 前端：`SERVE_DIST=1` 且 `FRONTEND_DIST_DIR` 存在时同源托管 Vben 构建产物；模板指向 `/opt/hse-production/current/web`。前端构建产物是否由选定 release 提供需在发布包中核验，不能使用旧目录未审批文件。
- 环境守卫：`server/utils/validateEnv.js`、`productionEnvGuard.js` 强制 `JWT_SECRET`、`JWT_REFRESH_SECRET`、`DB_PASSWORD` 非空、非占位、非弱默认、长度 ≥12；生产必须独立强随机密钥，不复用旧 H5/飞书/微信凭据。

## 3. 生产部署预案（草案，未在腾讯云执行）

### 3.1 运行环境与用户

- Node：22.x LTS（本地验证 `v22.23.2`）；生产建议独立安装到 `/opt/hse-node22/current`，不替换旧 H5 使用的 Node。
- 运行用户：`ubuntu`（与模板一致；实际以只读盘点结果为准）；代码目录 root 所有，运行用户仅对 `logs/`、`/var/lib/hse-production/uploads`、`/var/lib/hse-production/attachments` 可写。
- 进程隔离：主服务与 Worker 分开 systemd 单元；`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`。
- 发布目录：`/opt/hse-production/releases/<release-id>`，`/opt/hse-production/current` 软链；旧版本保留用于回滚。不得覆盖 `/opt/h5-mobile`。

### 3.2 配置与密钥

- `/etc/hse-production.env`：root 所有、运行用户仅可读（`root:ubuntu 0640` 或 `root:root 0600` + systemd 读取），禁止进入 Git、日志、证据包或对话。
- 变量清单见 `deploy/fix05/env.production.example`；空值必须由审批后的安全通道注入：`DB_HOST/DB_NAME/DB_USER/DB_PASSWORD`、`JWT_SECRET`、`JWT_REFRESH_SECRET`、`CORS_ORIGINS`、域名；微信/COS/飞书变量在外部联调前保持为空或关闭。
- CA 证书放 `/etc/hse-production/certs/` 只读，`DB_SSL_CA_PATH` 指向它；`DB_SSL_REJECT_UNAUTHORIZED=true`。
- `TRUST_PROXY` 模板留空使用代码默认数值 1；不要在未确认 Nginx 层数时设成字符串 `"1"`（Express 会按 IP/无效值解析）。

### 3.3 systemd 单元

- 主服务：`deploy/fix05/hse-production.service.template` → `/etc/systemd/system/hse-production.service`；
  - `ExecStart=/opt/hse-node22/current/bin/node /opt/hse-production/current/server/app.js`
  - `EnvironmentFile=/etc/hse-production.env`，`WorkingDirectory=/opt/hse-production/current/server`
  - `Restart=always`、`RestartSec=5`、`TimeoutStopSec=40`、`LimitNOFILE=65535`
  - 安全项：`NoNewPrivileges=true`、`PrivateTmp=true`、`ProtectSystem=full`、`ProtectHome=true`、`ProtectKernelTunables/Modules/ControlGroups=true`、`RestrictSUIDSGID=true`、`LockPersonality=true`、`ReadWritePaths=/var/lib/hse-production`。
  - 备注：`server/logs` 在 `/opt/...` 下，不受 `ReadWritePaths=/var/lib/hse-production` 限制但受目录权限限制；发布时预建 `server/logs` 并赋权运行用户，代码文件保持 root 所有只读（若整个 release 由运行用户可写，存在被改代码风险，应由发布流程控制）。
- 独立 Worker：`deploy/fix05/hse-production-worker.service.template` → `hse-production-worker.service`，默认**不启用**；需完成真实飞书测试租户联调、白名单与目标表映射审批后，再设置 `FEISHU_SYNC_ENABLED=true` 等并启动。

### 3.4 Nginx / TLS

- 草案：`deploy/fix05/nginx-hse-production.conf.template`（未在真实腾讯云验证/未应用）。
- 设计原则：
  - 不覆盖现有 `h5-mobile` Nginx 配置与证书；应用前只读盘点 `/etc/nginx` 全量配置、server_name、已有 location 顺序、TLS 路径、旧 H5/旧小程序实际调用路径。
  - 若必须同域，保留旧 `/api/mobile/*`（非 v1、非 auth）到旧上游精确 location，并让 `/api/mobile/v1/`、`/api/mobile/auth/`、`/api/wechat-auth/` 更长前缀优先到 Express；若无法确认旧路由全集，优先申请独立子域（如 `hse.<domain>`）单独证书，避免改动旧站点。
  - TLS：仅 TLSv1.2/1.3，证书覆盖新域名；80 → 443 跳转；`client_max_body_size 12m` 与 `express.json` 10mb 限额匹配，附件上限需业务另行审批。
  - 代理：`Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto`；`/api/`、`/uploads/`、`/ws`、`/metrics`、静态 SPA `try_files`。
- 上线前必须做 `nginx -t` 与独立配置目录 dry-run；本轮 `NOT_RUN`。

### 3.5 健康检查与就绪检查

- 存活：匿名 `GET /api/health` 200 且仅含 `status/timestamp/uptime/environment/responseTimeMs`（不暴露 `database`）；**仅证明进程可监听，不代表 DB 就绪**。
- 就绪：使用管理员 JWT 调 `GET /api/postgres/status`，要求 HTTP 200 且响应含 `"online":true`；失败返回非 200 或 `online:false` 视为未就绪。
- `deploy-production.sh` 已实现上述顺序：匿名 health 最小字段检查 → 管理员 JWT（`HSE_READINESS_TOKEN_FILE` 指向的只读文件，不得写入命令行/日志）调用 `/api/postgres/status` 严格同时满足 200 与 `"online":true`，否则失败并清理/回滚本次启动（脚本仅本地验证语法/模板，未在 Linux 执行）。
- 监控探针频率与 JWT 轮换由运维确定；探针 token 文件权限 600、不落盘证据。

### 3.6 日志、监控、告警

- 标准输出/错误进 journald（`SyslogIdentifier=hse-production` / `hse-production-worker`）；应用文件日志写到 `server/logs`。
- 告警建议：systemd service 状态、restarts 次数、HTTP 5xx 率、health 探针失败、`/api/postgres/status` 非 200、连接池超时日志、Outbox pending/failed 积压（仅 Worker 启用后）、证书到期时间。
- 日志脱敏：确认不回显 DB 密码、JWT、AppSecret、`Authorization`、附件签名 URL；本轮未做完整日志脱敏审计，列为上线前检查项。

### 3.7 Worker 独立运行与故障恢复

- 入口：`server/scripts/run-outbox-worker.cjs`；独立进程，读取同一 `/etc/hse-production.env`。
- 默认关闭：`FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`、`OUTBOX_WORKER_ENABLED=false`；真实飞书参数（`FEISHU_APP_ID/SECRET/BITABLE_APP_TOKEN`、`FEISHU_SYNC_ALLOWED_TARGETS`、`FEISHU_OUTBOX_TARGET_MAP`、`FEISHU_CLIENT_MODULE`、`OUTBOX_FIELD_RESOLVER_MODULE`）未审批前不得填写/启用。
- 故障恢复：systemd `Restart=always`、`RestartSec=10`；Worker 幂等消费 Outbox，重启后从 pending/重试状态继续；死信/重试上限与对账指标由真实租户联调验证（本轮 `NOT_RUN`）。
- `server/config/feishuSyncSchemas.js` 不内置任何生产字段名，未显式配置 `FEISHU_SYNC_SCHEMA_JSON` 即 `MAPPING_NOT_CONFIGURED` fail-closed。

### 3.8 崩溃、机器重启与发布/回滚

- 崩溃：systemd 自动重启主服务/Worker；启动后依次执行启动时自动执行的事务/初始化与调度器（按 env 开关）。
- 机器重启：`WantedBy=multi-user.target` 开机自启（仅主服务模板默认 enable；Worker 在联调通过后再 enable）；数据库连接失败时服务仍监听，由就绪探针与监控告警接管，不循环崩溃。
- 发布：`deploy/fix05/deploy-production.sh` 默认 `HSE_APPLY=NO`（PLAN_ONLY），仅打印计划；`HSE_APPLY=YES` 需 root、release 源目录、env 文件和 `HSE_READINESS_TOKEN_FILE`；脚本只准备 release/软链/重启 `hse-production.service` 并做健康/就绪验证，不改 Nginx、不执行迁移、不操作旧 H5/旧 DB。
- 回滚：`deploy/fix05/rollback-production.sh` 默认 `HSE_APPLY_ROLLBACK=NO`（PLAN_ONLY）；`YES` 时切回上一 release 并重启主服务，保留失败版本与日志；不自动回滚数据库（数据库回滚按 `PG-MIGRATION-ROLLBACK-PLAN.md`）。

## 4. 本地验证结果（隔离环境，真实 Express 启动）

证据：`evidence/local-express-readiness.json`（exit 0）、`evidence/deploy-template-validation.json`（exit 0）、`logs/fix05-deploy-config-jest.log`（4 tests PASS）。

- 语法检查：`server/app.js`、`server/config/db.js`、`server/services/employeeHealthCheckScheduler.js`、`server/utils/deployConfig.js` 通过 `node --check`。
- 单元测试：`fix05-deploy-config.unit.test.js` 4/4 通过（HOST、连接池/SSL、health scheduler 开关）。
- 真实本地启动（`NODE_ENV=production`，隔离 PG `127.0.0.1:55433`）：
  - 设置 `HOST=127.0.0.1` 生效，`Get-NetTCPConnection` 仅见 `127.0.0.1` 监听；
  - 匿名 `/api/health` 200 无 `database` 字段；管理员 JWT `/api/health` 200 且 `database.status=connected`；
  - 无 token `/api/postgres/status` 401；带 token 200 且 `online=true`；
  - 无 token `/api/mobile/v1/me` 401；带 token 未绑定员工返回 403 `EMPLOYEE_NOT_BOUND`；
  - 不可达 DB 端口 55499：服务仍启动监听，匿名 `/api/health` 200 无 `database`；带 token `/api/health` 因 auth 查询失败按匿名仍 200；带 token `/api/postgres/status` 返回 503。证实匿名 health 不能做 DB 就绪探针；
  - `wps-grid-sync/status` 在 WPS 关闭时返回 200，但本地测试库缺 `grid_record_sync_map` 表（`data.error='relation "grid_record_sync_map" does not exist'`）；该表不在核心迁移链，说明 WPS/历史辅助表与核心 schema 需分别盘点和审批；
  - 探针临时管理员用户已清理（已核验）。
- 模板校验：`validate-deploy-templates.cjs` 检查占位符、默认关闭项、禁止敏感信息、Nginx 前缀顺序等，通过。
- **NOT_RUN**：Linux 实机 systemd 加载、`nginx -t`、TLS 证书、真实域名/反代、腾讯云主机权限、真实 PG TLS 连接、生产备份/PITR、Worker 真实飞书投递。Windows 上不能验证 Linux systemd/Nginx 运行行为。

## 5. 上线前待办（部署相关）

1. 只读盘点生产主机：现有服务、Nginx 全量配置、端口、目录、运行用户、Node、证书、旧 H5/旧 Worker 调用清单。
2. 确定新入口域名/证书（优先独立子域）。
3. 由 DBA/运维审批并创建生产 DB 最小权限账号与 TLS CA，再执行只读审计 SQL。
4. 注入生产密钥到 `/etc/hse-production.env`（不进入仓库/证据）。
5. 构建并校验 Vben PC 生产产物放入 release `web/`。
6. 在预发布/隔离 Linux 主机演练 systemd + Nginx + 健康/就绪 + 回滚。
7. 真实微信/飞书/COS 测试资源到位后按 WP-C 清单联调，再决定是否开启 Worker 及外部集成。
