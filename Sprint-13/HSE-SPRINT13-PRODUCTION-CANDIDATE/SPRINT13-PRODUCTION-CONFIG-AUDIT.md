# Sprint-13 WP-F「正式发布运行态与恢复能力准备」— 生产配置审计报告

> 配套：`SPRINT13-PRODUCTION-RUNBOOK.md`、`SPRINT13-BACKUP-RESTORE-READINESS.md`
> 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`；本分支 `sprint13/wp-f-gates`。
> 提交：`sprint13/wp-f-gates` commit `711686057e9efb1154aee45abe7fe65dec42b699`（仅含 Sprint-13 隔离门禁脚本，未 push、未合并）。
> 证据：`F:\hse-sprint13\evidence\wp-f-gates\`。
> 边界：只读核查仓库配置与脚本；**未读取/复制任何生产真实秘密**，未连接生产环境。

## 1. 审计范围与方法

- 仓库内配置：`server/.env.example`、`deploy/.env.production.example`、`server/utils/validateEnv.js`、`server/utils/productionEnvGuard.js`、`deploy/ci/secret-scan.mjs`、`server/utils/logger.js`、`deploy/docker-compose.production.yml`、`grid-mobile-cloudflare/worker/wrangler.toml`。
- 方法：静态阅读配置与守卫代码；运行仓库自带秘密扫描器对工作树扫描（输出脱敏）；复用隔离环境守卫/COS 探针断言。未导出秘密明文。
- 线上配置（生产 `.env`、环境变量、Secret 管理、Cloudflare/COS 线上值）：**未实证**，需授权后只读核查。

## 2. 环境变量清单（仓库口径，按类别）

### 2.1 数据库（后端）

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `DB_HOST` | 非敏感 | 生产 PG 主机；禁止指向 5432 未授权实例 |
| `DB_PORT` | 非敏感 | 隔离 55432；生产端口待核查 |
| `DB_USER` | 非敏感 | 业务账号（最小权限） |
| `DB_PASSWORD` | **秘密** | 守卫校验非空/非占位/非弱默认/与 PG 一致；隔离自测通过 |
| `DB_NAME` / `DB_DATABASE` | 非敏感 | 业务库名 |
| `DB_MAX_POOL` | 非敏感 | 连接池上限 |
| `DB_SSL` | 非敏感 | 是否启用 SSL |

### 2.2 认证与会话

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `JWT_SECRET` | **秘密** | 签发访问令牌；守卫要求 ≥ 长度阈值、非占位 |
| `JWT_REFRESH_SECRET` | **秘密** | 刷新令牌签名；须与 `JWT_SECRET` 独立 |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | 非敏感 | 令牌有效期 |

### 2.3 应用与跨域

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `NODE_ENV` | 非敏感 | `production` 时启用生产日志格式与守卫 |
| `PORT` | 非敏感 | 后端监听端口（生产口径待核查） |
| `SERVICE_NAME` | 非敏感 | 日志服务名 |
| `CORS_ORIGIN` | 非敏感 | 跨域白名单；生产须收敛为确切域名，不用 `*` |
| `LOG_LEVEL` | 非敏感 | 日志级别 |

### 2.4 飞书 / WPS（只读展示通道）

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | **秘密** | 飞书应用凭据；`FEISHU_SYNC_ENABLED=false` 时不启用 |
| `FEISHU_APP_TOKEN`、各 `FEISHU_*_TABLE_ID`、`FEISHU_ADMIN_OPEN_ID` | 非敏感/标识 | 表与人员标识；无 secret 性质 |
| `FEISHU_SYNC_ENABLED` | 开关 | 生产三开关 fail-closed；禁止反向覆盖 PG |
| `WPS_APP_ID/KEY/SECRET`、`WPS_CLIENT_ID/SECRET` | **秘密** | WPS/OAuth 凭据 |
| `WPS_TOKEN_URL/USERINFO_URL/REDIRECT_URI/SCOPE/BASE_URL`、`WPS_FILE_ID/SHEET_ID/DBSHEET_*` | 非敏感/标识 | 端点与表标识 |
| `WPS_GRID_SYNC` / `WPS_SYNC_ENABLED` | 开关 | 网格同步开关 |

### 2.5 Outbox 异步 Worker

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `OUTBOX_ENABLED` | 开关 | 是否启动 Outbox Worker |
| `OUTBOX_WORKER_POLL_INTERVAL` / `BATCH_SIZE` / `MAX_RETRY` / `RETRY_DELAY` / `DEAD_LETTER_HOURS` | 非敏感 | 轮询与重试策略 |

### 2.6 AI 分析

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `AI_PROVIDER` | 非敏感 | `none`/`ollama`/`openai`/`deepseek` 等；隔离用 `none` |
| `AI_BASE_URL` | 非敏感 | 模型端点 |
| `AI_API_KEY` | **秘密** | 模型服务密钥 |
| `AI_MODEL` / `AI_TIMEOUT_MS` / `AI_MAX_TOKEN` | 非敏感 | 模型与超时参数 |

### 2.7 附件存储（COS）

| 变量 | 性质 | 说明/风险 |
| --- | --- | --- |
| `COS_SECRET_ID` / `COS_SECRET_KEY` | **秘密** | 腾讯云 COS 密钥；隔离探针要求缺凭证拒绝、授权头不含 secretKey |
| `COS_BUCKET` / `COS_REGION` / `COS_BASE_URL` / `COS_UPLOAD_PREFIX` | 非敏感/标识 | 桶、区域、访问前缀 |
| `COS_PRESIGN_EXPIRES` | 非敏感 | 预签名有效期；探针钳制上限 600s |
| `ATTACHMENT_STORAGE` | 开关 | `cos`/`local`/`mock`；生产禁用 `mock`（守卫断言） |

### 2.8 Cloudflare Worker 边缘层（独立注入，不进后端 `.env`）

| 变量 | 性质 | 注入方式 |
| --- | --- | --- |
| `WPS_CLIENT_ID` / `WPS_CLIENT_SECRET` | **秘密** | `wrangler secret put` |
| `JWT_VERIFY_SECRET` | **秘密** | 与后端 `JWT_SECRET` 同值（仅验签） |
| `WORKER_SESSION_SECRET` | **秘密** | Worker 专用 Session 密钥，须与 JWT 密钥不同 |
| `FS_APP_ID` / `FS_APP_SECRET` | **秘密** | 飞书应用凭据 |
| `AMAP_WEB_KEY`、`WX_APP_TOKEN` | **秘密/可选** | 高德 Web 服务 key、WxPusher 应用 token |

## 3. 秘密注入审计

### 3.1 仓库内实证

- 后端从 `process.env` 读取；`server/.env`、`.env*` 均在 `.gitignore` 排除；仓库内**仅跟踪** `.env.example`、`deploy/.env.production.example`、`server/.env.example`（无真实秘密）。
- 启动守卫 `productionEnvGuard.js` 对秘密做缺失/空/占位/弱默认/过短/不一致校验，fail-closed；隔离自测 24 断言全过（`app/config-secret-cos.json`）。
- Worker 秘密通过 `wrangler secret` 注入，`wrangler.toml` 仅存非敏感 `[vars]`，文件注释明确 secret 不入库。
- 附件服务层做秘密脱敏（`cos-redact-secrets` 断言通过），授权响应不回传 `secretKey`。

### 3.2 待核查（未实证）

- 生产环境变量实际注入方式（环境变量 / 配置中心 / Secret 管理器 / 挂载文件）与权限边界。
- 生产秘密是否存在轮换机制、上次轮换时间、最小权限账号。
- Worker 线上 Secret 是否与后端密钥分离、`WORKER_SESSION_SECRET` 是否独立随机。
- 是否有进程环境、备份、日志、前端 bundle 中泄露秘密的路径。

## 4. 默认口令与弱凭据风险

### 4.1 扫描结果（仓库工作树，脱敏）

- 仓库自带 `deploy/ci/secret-scan.mjs` 对工作树扫描：**633 条**潜在凭据命中，扫描退出码 1（`app/secret-scan.json`、`logs/secret-scan.log`）。
- 命中分类（静态判断）：绝大多数为 `known_weak_default_password`（文档/前端登录示例中的 `admin`/`password` 等弱默认引用）、`hardcoded_credential_assignment`、少量 `weak_default_credential`（如 Dockerfile 内默认口令引用）。
- 上述命中**多为文档/测试/前端占位引用，不等于已确认的生产秘密**；需逐条复核分类，区分：真实硬编码秘密（须清除并轮换）、示例/测试占位（保留并加标注）、误报（规则泛化）。

### 4.2 风险判据

- 生产数据库账号、JWT 密钥、COS 密钥、飞书/WPS/Worker 密钥**不得**使用默认值、示例值或弱口令。
- 初始管理员账号上线前须强制改密；测试/演示账号不得进入生产。
- Dockerfile/Compose 中如出现默认 DB 口令，生产必须由秘密覆盖并校验不一致即拒绝。

## 5. 日志、监控、告警与脱敏

### 5.1 日志（仓库实证，`server/utils/logger.js`）

- 生产环境 JSON 结构化输出；错误日志 + 综合日志双文件轮转：单文件 100MB，保留 30 天，自动 gzip 归档。
- 请求追踪带 `requestId`；`uncaughtException` / `unhandledRejection` 记录；含 EPIPE 孤儿进程熔断。
- 日志级别生产默认 `info`。

### 5.2 待核查（未实证）

- 日志是否在服务边界对手机号、身份证号、姓名、附件 URL、密钥等做脱敏；日志平台采集与留存周期。
- 在线 APM（仓库含 OTel 配置 `otel-collector-config.yaml`、Sentry 客户端代码）是否实际挂接；指标/追踪/错误上报链路。
- 告警规则与通道：后端不可用、健康检查失败、备份失败、错误率/延迟/连接池告警、Outbox 堆积告警是否配置并验证。
- 日志与秘密扫描结果是否进入发布门禁。

## 6. 配置模板（骨架，文档级）

> 完整可填模板见交付物 `SPRINT13-PRODUCTION-ENV-TEMPLATE.md`。下列为骨架要点；真实值由秘密管理注入，不入库、不进镜像层、不写日志。

```dotenv
# ---- 运行环境 ----
NODE_ENV=production
PORT=<待核查>
SERVICE_NAME=safety-dashboard-server
CORS_ORIGIN=https://<确切生产域名>

# ---- 数据库（最小权限业务账号）----
DB_HOST=<待核查>
DB_PORT=<待核查>
DB_USER=<最小权限账号>
DB_PASSWORD=<秘密，独立随机，非占位/非弱默认>
DB_NAME=<业务库名>
DB_MAX_POOL=<合理值>
DB_SSL=<true/false>

# ---- 认证 ----
JWT_SECRET=<秘密，≥32 字节随机>
JWT_REFRESH_SECRET=<秘密，与 JWT_SECRET 独立>
JWT_EXPIRES_IN=<如 2h>
JWT_REFRESH_EXPIRES_IN=<如 7d>

# ---- 飞书/WPS 只读展示通道（fail-closed）----
FEISHU_SYNC_ENABLED=false
WPS_GRID_SYNC=false
# FEISHU_APP_ID / FEISHU_APP_SECRET / WPS_* 凭据按需经秘密注入

# ---- Outbox ----
OUTBOX_ENABLED=true
OUTBOX_WORKER_POLL_INTERVAL=<合理值>
OUTBOX_BATCH_SIZE=<合理值>

# ---- AI（隔离用 none；生产按需）----
AI_PROVIDER=<none|provider>
# AI_API_KEY 按需秘密注入

# ---- 附件 COS ----
ATTACHMENT_STORAGE=cos
COS_BUCKET=<桶名>
COS_REGION=<区域>
COS_BASE_URL=<访问域名>
COS_PRESIGN_EXPIRES=<≤600>
# COS_SECRET_ID / COS_SECRET_KEY 经秘密注入
```

## 7. 配置检查清单（发布前逐项核验）

### 7.1 秘密与口令
- [ ] 所有 `**秘密**` 类变量已注入，守卫退出码 0；无空值/占位/弱默认/过短/不一致。
- [ ] `JWT_SECRET` 与 `JWT_REFRESH_SECRET` 独立；Worker `WORKER_SESSION_SECRET` 与后端 JWT 密钥不同。
- [ ] 数据库账号为最小权限；初始管理员已改密；无测试/演示账号残留。
- [ ] 秘密未出现在 Git、镜像层、前端 bundle、备份、日志中。

### 7.2 网络与跨域
- [ ] `CORS_ORIGIN` 为确切生产域名，未用 `*`。
- [ ] 管理端口/管理界面不对公网暴露；出网白名单收敛到必要上游。
- [ ] 后端与 Nginx/反向代理端口、协议一致；TLS 证书有效。

### 7.3 存储与附件
- [ ] `ATTACHMENT_STORAGE=cos`（生产禁用 mock/local 临时态）；COS 桶最小权限、防盗链、预签名 TTL 已核查。
- [ ] 附件对象与 PG 元数据关联一致；对象副本/版本策略纳入备份方案。

### 7.4 日志与观测
- [ ] 生产 JSON 日志、轮转、`requestId` 正常；敏感字段在服务边界脱敏。
- [ ] APM/错误上报已挂接并验证；告警规则与通道已确认。
- [ ] 备份失败、服务不可用、错误率/延迟、Outbox 堆积有对应告警。

### 7.5 扫描与门禁
- [ ] 秘密扫描器在发布前运行；高置信度真实秘密已清除/轮换；误报与示例占位已标注。
- [ ] 配置与环境变量一致性通过守卫与配置一致性检查脚本。

## 8. 未实证项与 Gaps

1. 生产真实环境变量来源、秘密管理与轮换机制未实证。
2. 633 条扫描命中需逐条人工复核分类；当前不能据此判定存在或不存在真实硬编码秘密。
3. 线上日志脱敏、APM、告警挂接未实证。
4. COS 最小权限/防盗链/服务端加密与 Worker 线上 Secret 状态未实证。
5. 模板中的主机、端口、桶名、域名等占位值需生产只读核查后填实。

> 配置审计状态：**PASS_WITH_GAPS**（仓库守卫/脱敏/隔离自测通过；生产秘密注入、线上观测与 COS/边缘最小权限待核查闭环）。
