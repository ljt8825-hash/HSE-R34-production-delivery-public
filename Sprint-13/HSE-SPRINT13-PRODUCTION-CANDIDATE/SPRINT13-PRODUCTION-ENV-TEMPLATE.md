# Sprint-13 生产环境变量模板（骨架 / 文档级）

> 用途：发布前配置核对模板。**真实值经秘密管理系统注入，不入库、不进镜像层、不写日志、不进入本文件。**
> 标注 `<待核查>` 的值需生产只读授权后填实；标注 `秘密` 的项由秘密管理注入。
> 配套：`SPRINT13-PRODUCTION-CONFIG-AUDIT.md`。
> 提交：`sprint13/wp-f-gates` commit `711686057e9efb1154aee45abe7fe65dec42b699`（仅含 Sprint-13 隔离门禁脚本，未 push、未合并）。

## 1. 后端（Express）

```dotenv
# ---- 运行环境 ----
NODE_ENV=production
PORT=<待核查：后端监听端口>
SERVICE_NAME=safety-dashboard-server
CORS_ORIGIN=https://<确切生产域名>

# ---- 数据库（最小权限业务账号）----
DB_HOST=<待核查：生产 PG 主机>
DB_PORT=<待核查：生产 PG 端口>
DB_USER=<最小权限业务账号>
DB_PASSWORD=<秘密：独立随机，非占位、非弱默认、非空>
DB_NAME=<业务库名>
DB_MAX_POOL=<合理值>
DB_SSL=<true|false>

# ---- 认证与会话 ----
JWT_SECRET=<秘密：≥32 字节随机>
JWT_REFRESH_SECRET=<秘密：与 JWT_SECRET 独立随机>
JWT_EXPIRES_IN=<如 2h>
JWT_REFRESH_EXPIRES_IN=<如 7d>

# ---- 日志 ----
LOG_LEVEL=info
LOG_FILE=<日志文件路径，按部署目录>
LOG_MAX_SIZE=100mb
LOG_MAX_FILES=30d

# ---- 飞书 / WPS（只读展示通道，fail-closed）----
FEISHU_SYNC_ENABLED=false
WPS_GRID_SYNC=false
# FEISHU_APP_ID=<秘密，按需>
# FEISHU_APP_SECRET=<秘密，按需>
# WPS_CLIENT_ID / WPS_CLIENT_SECRET=<秘密，按需>

# ---- Outbox 异步 Worker ----
OUTBOX_ENABLED=true
OUTBOX_WORKER_POLL_INTERVAL=<合理值，如 5000ms>
OUTBOX_BATCH_SIZE=<合理值>
OUTBOX_MAX_RETRY=<合理值>
OUTBOX_RETRY_DELAY=<合理值>
OUTBOX_DEAD_LETTER_HOURS=<合理值>

# ---- AI 分析 ----
AI_PROVIDER=<none|ollama|openai|deepseek|...>
# AI_BASE_URL=<模型端点>
# AI_API_KEY=<秘密，按需>
# AI_MODEL=<模型名>
# AI_TIMEOUT_MS=<合理值>
# AI_MAX_TOKEN=<合理值>

# ---- 附件存储 COS ----
ATTACHMENT_STORAGE=cos
COS_BUCKET=<桶名>
COS_REGION=<区域>
COS_BASE_URL=<附件访问域名>
COS_UPLOAD_PREFIX=<对象前缀>
COS_PRESIGN_EXPIRES=<≤600>
# COS_SECRET_ID=<秘密>
# COS_SECRET_KEY=<秘密>
```

## 2. Cloudflare Worker 边缘层（独立注入，不进后端 `.env`）

```text
# 经 `wrangler secret put <NAME>` 注入；wrangler.toml 仅存非敏感 [vars]
WPS_CLIENT_ID          # 秘密
WPS_CLIENT_SECRET      # 秘密
JWT_VERIFY_SECRET      # 秘密：与后端 JWT_SECRET 同值，仅验签
WORKER_SESSION_SECRET  # 秘密：Worker 专用，与后端 JWT 密钥不同，随机 ≥32 字节
FS_APP_ID              # 秘密（按需）
FS_APP_SECRET          # 秘密（按需）
AMAP_WEB_KEY           # 秘密（可选，高德 Web 服务 key）
WX_APP_TOKEN           # 秘密（可选，WxPusher）
```

## 3. 填写与核对约束

- 所有 `秘密` 项：禁止示例值、默认值、弱口令、硬编码；上线前经 `productionEnvGuard` 校验退出码 0。
- `CORS_ORIGIN`：确切域名，禁止 `*`。
- 生产 `ATTACHMENT_STORAGE` 不得为 `mock`；临时 `local` 不作为生产态。
- 飞书/WPS 同步开关 fail-closed；禁止飞书/WPS 反向覆盖 PG，禁止双主写。
- 模板本身不含任何真实凭据；提交前用秘密扫描器复核。
