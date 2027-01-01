# HSE-GO-LIVE-ACCELERATION-02 — 部署安全与健康检查加固报告（E 线）

- 候选工作树：`F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02`
- 分支：`integration/hse-go-live-acceleration-02`
- 基线 HEAD：`b4422d8fef0c00e9e7fdf834f29614f6736ce2f3`
- 执行环境：Windows 11，Node `C:\Program Files\nodejs\node.exe`（v24.18.0），本机隔离 PostgreSQL `127.0.0.1:55437`（trust）；未安装 Docker / WSL。
- 边界：未执行 `git add/commit/push/checkout/reset/restore`；未连接生产；未安装新依赖。

> 本报告只记录本机实测结果；Linux 运行态（systemd / PM2 / Docker Compose 真实起停 / Nginx 重载）在本机标记 **NOT_RUN**。

---

## 1. 修改 / 新增文件清单

### 新增（3）
| 文件 | 作用 |
|---|---|
| `server/utils/appVersion.js` | 应用版本可追溯解析（package.json / 环境变量覆盖 / 构建版本 / 提交哈希） |
| `server/services/healthLedgerService.js` | DB 迁移账本只读读取、版本兼容判定、fail-closed 健康状态决策 |
| `server/__tests__/goLive02Health.unit.test.js` | E 线健康/版本/账本兼容单元测试（mock 池，17 例） |

### 修改（7）
| 文件 | 修改点 |
|---|---|
| `server/app.js` | `/api/health` 与 `/api/health/ready` 增补应用版本、账本版本与兼容判定；匿名最小化保持不变 |
| `sql/auth_schema.sql` | 移除默认 admin 账号 / `admin123` bcrypt 种子；改为受控引导创建说明 |
| `Dockerfile` | 移除烘焙的 `DB_PASSWORD=postgres` 弱默认与 `postgres` 超管默认；标注为遗留归档镜像 |
| `docker-entrypoint.sh` | 移除 `PGPASSWORD:-postgres` 弱默认；默认关闭内存兜底；生产 DB 不可达直接退出（fail-closed） |
| `deploy/.env.production.example` | 补齐 DB_HOST、DB_PORT、NODE_ENV、PORT、CORS_ORIGINS、TRUST_PROXY 等模板与说明；不放置未实现的 DB_SSLMODE 无效变量 |
| `deploy/native/env/hse-api.env.example` | 明确数据库 TLS 当前 NOT_IMPLEMENTED，不放置无效的 DB_SSLMODE 变量 |
| `deploy/README.md` | 修复失效 `.env.production.template` 引用；新增健康/版本/账本兼容、HTTPS/HSTS 与 DB TLS 边界、NOT_RUN 说明 |

> 另：`server/config/db.js` 初版曾修改，主执行线终审后已完整还原、**不计入修改（未修改）**；数据库 TLS 映射为 `NOT_IMPLEMENTED`，见第 5.1 节。

### 未触碰（按边界）
`server/db/migrations/`、`server/sql/`、迁移 runner，以及 `server/services/mobileV1OpsService.js`、`hazardService.js`、`hazardScope.js`、`statisticsTrustService.js`。工作树中上述文件在本次任务前已存在的改动属于其他工作线，E 线未修改。

---

## 2. 健康检查与版本 / 账本兼容实现

### 2.1 应用版本来源（可追溯，不写死不可核对字符串）
`server/utils/appVersion.js` 解析优先级：
1. 后端 `server/package.json` 的 `name` / `version`（随构建产物发布，可核对）；缺省时回退仓库根 `package.json`；
2. `APP_VERSION` 环境变量覆盖（CI/构建注入），`source` 记为 `env:APP_VERSION`；
3. `BUILD_VERSION`、`GIT_COMMIT` 存在时一并透出（`GIT_COMMIT` 截断到 40 字符，不臆造、不查远端）；
4. 三者均缺失 → `version="unknown"`，`source="unknown"`，不伪装成可追溯版本。

### 2.2 DB 迁移账本只读核查
- 只读查询 `public.schema_migrations`（`version, name, applied_at`），**本线代码不执行任何 INSERT/UPDATE/DELETE/DDL**。
- 账本表不存在（PG `42P01`）→ `status=missing`；查询异常 → `status=unavailable`；空账本 → `missing`。
- 最低兼容版本：`healthLedgerService.js` 常量 `MIN_DB_MIGRATION_VERSION = "014"`（对应仓库 `server/db/migrations/` 当前最高迁移编号），可被 `HSE_MIN_DB_MIGRATION_VERSION` 显式覆盖（仅限测试/灰度，生产不得调低）。
- 版本比较：三位零填充数字按数值比较，非纯数字回退字典序。

### 2.3 fail-closed 规则
| 场景 | 生产（strict，`NODE_ENV=production`） | 非生产 / 本机 / 测试 |
|---|---|---|
| DB 不可达 | `unhealthy` / 503 | `degraded` / 503（保持既有行为） |
| 账本缺失 / 不可读 | `unhealthy` / 503（fail-closed） | 标注 `unknown`，不单独把已连库服务降级（本机无 DB 兼容） |
| 账本版本 < 最低要求 | `unhealthy` / 503（fail-closed） | `degraded`，并标注 `incompatible` |
| 账本版本 ≥ 最低要求 | `ok` / 200 | `ok` / 200 |

- strict 判定可用 `HEALTH_STRICT_LEDGER=true|false` 显式覆盖。
- 就绪探针 `/api/health/ready`：生产 strict 下账本 unknown/incompatible → `503 not_ready`；既有 CLI `api-readiness-probe.cjs` 依赖的 `status=ready`、`database=connected` 字段保持不变。

### 2.4 健康响应示例（不含敏感信息）

**匿名 `GET /api/health`（200，仅最小字段 + 应用版本）**
```json
{
  "code": 0,
  "data": {
    "status": "ok",
    "timestamp": "2027-01-01T12:25:00.000Z",
    "uptime": 12.34,
    "environment": "test",
    "app": {
      "name": "safety-dashboard-server",
      "version": "2.0.0",
      "source": "package:server/package.json"
    },
    "responseTimeMs": 2
  }
}
```

**已认证 `GET /api/health`（DB 可达、账本兼容，生产示例）**
```json
{
  "code": 0,
  "data": {
    "status": "ok",
    "timestamp": "2027-01-01T12:25:00.000Z",
    "environment": "production",
    "app": {
      "name": "safety-dashboard-server",
      "version": "2.0.0",
      "source": "package:server/package.json"
    },
    "database": {
      "status": "connected",
      "responseTimeMs": 3,
      "ledger": {
        "status": "ok",
        "latestVersion": "014",
        "appliedCount": 14,
        "minRequired": "014"
      }
    },
    "compatibility": {
      "status": "compatible",
      "reason": "meets_min_required",
      "strict": true
    },
    "memory": { "rss": 128, "heapUsed": 64, "heapTotal": 96 },
    "ai": { "provider": "not configured", "available": false }
  }
}
```

**生产 strict 账本不可用（503 示例，不暴露 DB 主机/库名/账号/原始错误）**
```json
{
  "code": 0,
  "data": {
    "status": "unhealthy",
    "database": {
      "status": "connected",
      "ledger": { "status": "unavailable", "latestVersion": null, "appliedCount": 0, "minRequired": "014" }
    },
    "compatibility": { "status": "unknown", "reason": "ledger_unavailable", "strict": true }
  }
}
```

**就绪探针 `GET /api/health/ready`（200）**
```json
{
  "status": "ready",
  "database": "connected",
  "app": { "name": "safety-dashboard-server", "version": "2.0.0", "source": "package:server/package.json" },
  "ledger": { "status": "ok", "latestVersion": "014", "appliedCount": 2, "minRequired": "014" },
  "compatibility": { "status": "compatible", "reason": "meets_min_required" },
  "responseTimeMs": 3,
  "timestamp": "2027-01-01T12:25:31.340Z"
}
```

---

## 3. 弱默认清理点

### 3.1 `sql/auth_schema.sql`
- 删除旧版默认种子：`admin` 账号 + `admin123` 的 bcrypt 哈希（`$2b$10$iiRdJFl7...`）及其 `ON CONFLICT DO UPDATE` 覆盖。
- 改为注释说明：生产首个管理员必须经受控引导创建，口令强随机、首次登录强制改密；脚本内不写死明文或哈希。附了一份需现场替换占位符的引导 SQL 模板（注释块，不进入生产库）。
- 全仓 `sql/` 与 `server/db/migrations/` 扫描：除注释说明外，无其他 `admin123` / 该哈希 / `INSERT INTO users` 弱种子。

### 3.2 根 `Dockerfile`（遗留归档镜像）
- 移除烘焙环境变量 `DB_PASSWORD=postgres`（弱默认口令）；密码必须运行时注入，缺省由启动校验 fail-closed 拒绝。
- 应用账号默认由 `postgres` 超级用户改为 `hse_app`（最小权限应用角色，部署时注入）。
- 文件头标注：该根 Dockerfile 对应已归档的 TS 源码目录，不是当前生产后端镜像；生产后端镜像以 `deploy/Dockerfile.backend` 为准，原生发布以 `deploy/native/systemd` 为准。

### 3.3 `docker-entrypoint.sh`
- 移除 `PGPASSWORD="${DB_PASSWORD:-postgres}"` 弱默认；DB 连接参数不再回退 `postgres` 超管。
- DB 等待超时后：生产（`NODE_ENV=production`）或未显式 `ALLOW_IN_MEMORY_FALLBACK=true` 时 `exit 1`，不再静默进入“内存降级模式”；内存兜底仅作为本机/测试显式 opt-in。
- 不再自动执行历史全量 schema 种子与默认账号播种；迁移由受控流程执行。

---

## 4. 环境变量模板 / 文档修复

- **失效引用修复**：`deploy/README.md` 中两处 `cp deploy/.env.production.template` 与附录文件结构清单的 `.env.production.template`，修正为实际存在的 `deploy/.env.production.example`；顺带修正 psql/`pg_isready` 命令里的库名笔误 `safety-dashboard` → `safety_dashboard`。
- **模板补齐**（`deploy/.env.production.example`）：新增 `DB_HOST`、`DB_PORT`、`NODE_ENV`、`PORT`、`CORS_ORIGINS`、`TRUST_PROXY`；数据库密码仍统一取自 `POSTGRES_PASSWORD`，不单独写 `DB_PASSWORD`（与既有 env guard 测试一致）；未放置未实现的 `DB_SSLMODE`。
- **原生 API 模板**（`deploy/native/env/hse-api.env.example`）：注明数据库 TLS 当前 `NOT_IMPLEMENTED`，不放置无效变量。
- 既有 `scripts/health-check.sh`、`scripts/init-db.sh`、`scripts/import_schema.sql` 在仓库 `scripts/` 下实际存在，README 相关引用有效；未发现其他指向缺失脚本的失效引用。

---

## 5. HTTPS / HSTS / DB TLS / 启动失败行为

### 5.1 数据库 TLS（NOT_IMPLEMENTED，主执行线终审核减）
- E 线初版曾修改 `server/config/db.js` 增加 `DB_SSLMODE` 映射；主执行线终审发现 `server/config/db.js` 属既有测试治理保护文件（`test-governance-config.unit.test.js` 要求与 HEAD 一致），且该改动未在真实证书链实测，故已完整还原 `server/config/db.js` 并移除模板中的无效 `DB_SSLMODE`。
- 当前状态：**数据库 TLS 连接映射未实现**；生产数据库链路若必须强制 TLS，需作为后续独立变更评审实现并做证书链实测。该缺口如实列为生产遗留风险，不宣称已加固。

### 5.2 HTTPS / HSTS
- `deploy/nginx/hse.conf`：443 ssl http2 + 80 → 443 301 跳转，TLS1.2/1.3，安全响应头；HSTS 注释待证书稳定后开启。
- `deploy/nginx.conf`（compose 内部上游）：当前仅监听 80，位于外部 TLS 终止之后；本线未改动其网络拓扑。
- 后端仅在可信反向代理之后运行（`TRUST_PROXY=1`），不直接暴露公网。

### 5.3 启动失败行为（静态/模拟口径）
- 强制密钥缺失 / 空串 / 占位符 / 两库密码不一致：既有 `validateProductionSecrets` 在创建连接前 `exit 1`（未改动，回归测试通过）。
- 生产 DB 不可达或账本不满足兼容：健康/就绪探针 503 fail-closed；本机非生产保留降级兼容。
- 说明：以上为代码路径与静态校验结论；**systemd / PM2 真实常驻守护进程、容器重启策略、Nginx 重载均未在本机执行**。

---

## 6. 本机验证命令与结果

| # | 命令 / 检查 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node --check server/app.js` | 0 | 语法通过 |
| 2 | `node --check server/config/db.js` | 0 | 语法通过 |
| 3 | `node --check server/utils/appVersion.js` | 0 | 语法通过 |
| 4 | `node --check server/services/healthLedgerService.js` | 0 | 语法通过 |
| 5 | `node --check server/__tests__/goLive02Health.unit.test.js` | 0 | 语法通过 |
| 6 | Jest `goLive02Health.unit.test.js` | 0 | **17 passed / 17** |
| 7 | Jest `auth-gate.unit.test.js`（回归） | 0 | **50 passed / 50**（既有健康最小化/鉴权边界无回归） |
| 8 | Jest `sprint07-fix01-production-env-guard.unit.test.js`（回归） | 0 | **13 passed / 13**（模板/密钥/密码一致性无回归） |
| 9 | `node deploy/native/scripts/validate-native-deploy.cjs` | 0 | **88 项检查，88 passed，0 failed**；`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST` |
| 10 | 隔离 PG 库 `test_gl_accel02_e` 账本只读核查 | 0 | 账本 `latestVersion=014`，`compatibility=compatible`，strict 决策 `ok/200` |

- 日志：`F:\HSE-GO-LIVE-ACCELERATION-02\TEST-LOGS\`
  - `goLive02-health-jest.log`
  - `auth-gate-regression-jest.log`
  - `env-guard-regression-jest.log`
  - `native-deploy-validator.log`
- 证据：`F:\HSE-GO-LIVE-ACCELERATION-02\evidence\deployment-security.json`、`deployment-security-ledger.json`、`check-ledger.cjs`。

### 隔离 PG 核查明细（`test_gl_accel02_e`，唯一隔离库）
- 仅连接 `127.0.0.1:55437 / test_gl_accel02_e`，自建最小 `schema_migrations` 表并写入 `013`、`014` 两条记录；未触碰其他库与生产。
- 只读查询结果：`status=ok`，`latestVersion=014`，`appliedCount=2`，`compatibility.ok=true`，`minRequired=014`。

---

## 7. NOT_RUN 与局限

**NOT_RUN（本机无 Docker / WSL，Linux 运行态未执行）**
- Linux `systemd` 服务起停、开机自启、Restart 策略与健康计时器；
- PM2 常驻进程、`pm2 save/startup`；
- Docker Compose 真实构建/起停、依赖镜像拉取、容器健康标记；
- 真实 Nginx 配置 `nginx -t` 与 `reload`、线上 80/443 流量；
- 生产数据库连接、生产 HTTPS 证书链与 DB `verify-full` 实测。

**局限**
- 最低兼容版本 `014` 以仓库当前迁移文件清单为准；后续迁移编号提升时需同步更新 `MIN_DB_MIGRATION_VERSION`。
- 版本解析不校验构建产物与源码哈希一致性；`GIT_COMMIT` 仅在环境注入时透出，未在容器内执行 `git rev-parse`。
- 数据库 TLS 连接映射当前未实现（`NOT_IMPLEMENTED`，见 5.1），无真实证书链实测结果。
- 健康响应不暴露数据库主机/库名/账号/原始错误；账本 `names` 列表仅在已认证响应内透出。
- 本报告不构成生产准入或发布批准；代码通过、本机测试通过与生产 READY 为相互独立阶段。

## 8. 未完成 / 待后续线确认
- 监控编排（Prometheus/Grafana/告警）在仓库内仅有脚本与指标端点，独立编排是否纳入发布属其他线范围，本线未新增。
- `deploy/security-checklist.md` 历史条目“Nginx 仅监听 80”为既有缺口记录；compose 内部 `deploy/nginx.conf` 与对外 TLS 终止拓扑的最终收口需在 Linux 环境复核。
