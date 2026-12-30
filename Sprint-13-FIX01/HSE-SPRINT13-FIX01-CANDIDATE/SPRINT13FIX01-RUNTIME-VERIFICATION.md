# SPRINT13FIX01-RUNTIME-VERIFICATION — WP-F 发布运行态 / 失败关闭 / 只读链路隔离验证（HSE-Sprint-13-FIX01）

## 0. 基线与范围

- 仓库：`ljt8825-hash/HSE`；本地裸仓库 `F:\hse-sprint07\repo.git`；工作 worktree `F:\hse-sprint13-fix01\worktrees\wp-f-runtime`，分支 `fix01/wp-f-runtime`。
- 固定基线：`integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`）。
- 本轮代码提交：`0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`（parent `53933c1…`，tree `34c61d5a5cee1702b438e72c94ddbdd19fae75c9`），仅适配 `deploy/tests/sprint13/fp-self-test.cjs` 库名环境变量。
- 隔离 PG：`127.0.0.1:55432`（PG17，user `postgres`，trust；二进制 `D:\PostgreSQL\17\bin\`）。隔离库：`test_hse_fix01_fgate`（模板 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`，166 表 / 553 行）、`test_hse_fix01_fgate_restore`、`test_hse_fix01_fp`、`test_hse_fix01_fp2`。
- 本轮未连接 5432 / 腾讯云 / 生产；未 push、未合并、未改 main / PR#7；未为通过测试临时改变正式部署架构。
- 证据根：`F:\hse-sprint13-fix01\evidence\wp-f-runtime\`；日志：`F:\hse-sprint13-fix01\logs\wp-f\`。

> 状态词：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。隔离原生 Node 验证只证明应用/数据库/健康/回滚行为；**正式 Compose 运行态与线上环境未在本轮验证**（见 §9）。

## 1. 逐项状态表

| # | 验证项 | 状态 | 命令 / 探针 | 退出码 | 关键结果 | 证据 |
|---|--------|------|-------------|--------|----------|------|
| 1 | Node 服务启动 + 健康检查 + 关键只读接口 | **PASS** | `node deploy/tests/sprint11/app-release-launch.cjs`（端口 15844）→ `app-health-probe.cjs` → 自研 `endpoint-probe.cjs` | 健康探针 0；端点探针 0 | `/api/health` 200 `status=ok`；匿名访问受保护端点 401；带隔离合成 JWT 后 `/api/hazards` 200、`/api/core/users` 200（3 行）、`/api/personnel` 200、`/api/vehicles` 200（8 行）、`/api/regulations` 200 | `app/release-a.health.json`、`app/release-a.endpoints.json`、`app/release-a.stdout.log` |
| 2 | 数据库连接失败安全行为（失败关闭） | **PASS** | 不存在库 `test_hse_fix01_nonexist`（15845）；错误端口 `55999`（15846） | 两者均 **exit 1** | 均在身份校验阶段 `DB_IDENTITY_CHECK_FAILED` 退出，**未监听端口、未伪装健康**；15845/15846 无监听；恢复后 release-a 仍 200 | `app/release-b-baddb.{pid,stdout,stderr}.log`、`app/release-c-badport.{pid,stdout,stderr}.log` |
| 3 | 配置与秘密注入 fail-closed（缺失/空/占位/弱默认/过短/不一致/COS 缺凭据/TTL 钳制/脱敏） | **PASS** | `node deploy/tests/sprint13/config-guard-cos-probe.cjs`；单元 `sprint07-fix01-production-env-guard.unit.test.js` | 探针 0；Jest 0 | 26 项断言 `allPass=true`；秘密守卫覆盖 MISSING / EMPTY / PLACEHOLDER / WEAK_DEFAULT / TOO_SHORT / PASSWORD_MISMATCH；COS 缺凭据拒绝、对象键防穿越、预签名 TTL 钳制 600s、错误信息脱敏、生产禁用 mock；env-guard 单测 13 项全过 | `app/config-secret-cos.json`、`tests/env-guard-unit.log` |
| 4 | 文件存储权限（防穿越 / 仅上传者可见 / 预签名 TTL / 类型白名单） | **PASS_WITH_GAPS** | 单元 `fix01-upload-resource.unit.test.js`、`r03-closure-upload-static.unit.test.js`；COS 守卫复用 §3 探针 | Jest 0 | 26 项单测全过：匿名读 401、孤儿图片 403、admin 可读、活动/非白名单类型 403、防穿越/编码斜杠/反斜杠/空字节/dotfiles/目录列表、`st` 令牌绑定路径且 ≤300s 防篡改；隔离模式 `ATTACHMENT_STORAGE=mock`；**真实 COS 对象上传/下载未实跑（无凭据、隔离环境）** | `tests/upload-static-unit.log`、`app/config-secret-cos.json` |
| 5 | 全量备份 → 恢复 → 逐表一致；指纹自测 | **PASS** | `pg_dump -Fc` → `pg_restore` 到 `test_hse_fix01_fgate_restore` → `db-fingerprint.cjs` + `db-compare.cjs`；`fp-self-test.cjs` | dump/restore 0；compare 0；fp-self-test 0 | 备份 1,053,804 字节，SHA256 `E01CACD9…4001B43`；恢复库 166 表 / 553 行，逐表 `identical=true`（无 onlyIn/rowDiff/checksumDiff）；指纹自测 A/B/C 4 断言全过 | `db/test_hse_fix01_fgate.dump`、`db/03-pgdump-fgate.sha256`、`db/06-compare-fgate-restore.json`、`db/fingerprint-fgate*.json`、`fp/fp-self-test.json` |
| 6 | 发布失败 → 回滚 → 重启指纹一致 | **PASS** | 坏版本 baddb/badport 失败关闭（§2）→ 回滚 release-a 健康 200 → 重启 release-a-restart → 指纹比对 | 回滚健康 0；重启健康 0；重启后 compare 0 | 回滚后 `/api/health` 200；重启后 200；重启后指纹与基线 `identical=true`（166/553） | `app/release-a-rollback.health.json`、`app/release-a-restart.health.json`、`db/11-compare-fgate-after-restart.json` |
| 7 | 日志与审计（结构化 / 脱敏 / requestId / 审计写入路径） | **PASS** | 审查运行日志与隔离库 `sys_operation_log`；扫描应用日志与服务日志 | — | 运行日志为结构化 JSON，含 `requestId/method/url/statusCode/responseTimeMs/ip`；敏感查询参数（st/token/…）脱敏；应用日志与服务日志**未发现 DB 密码 / JWT 明文泄漏**；文件操作审计写入 `sys_operation_log(user_id,username,action,module,description,ip_address,status_code,detail jsonb,created_at)`；库内 11 条种子审计记录 | `app/release-a.*.log`、`server/logs/combined-*.log`（工作树内）、隔离库 `sys_operation_log` 抽样 |
| 8 | 生产依赖版本与 lockfile 来源审计 | **PASS** | `node --version`；`server/package-lock.json` 静态扫描 | 0 | Node `v22.23.2`；express 4.22.2、pg 8.22.0、jsonwebtoken 9.0.3、bcrypt 6.0.0、multer 1.4.5-lts.2、winston 3.19.0、ws 8.21.1；616 个 resolved 源仅 `registry.npmjs.org`(79) 与 `registry.npmmirror.com`(537)，**无 git/私有/非 registry 源** | `app/versions-lockfile-audit.json` |
| 9 | 正式部署方式判定（只读核查） | **PASS（判定）** / Compose 运行态 **NOT_RUN** / 线上只读 **EXTERNAL_BLOCKED** | 只读审查仓库 `deploy/`、`Dockerfile.backend`、`ecosystem.config.js`、`nginx/`、`grid-mobile-cloudflare/` | — | 仓库声明唯一权威生产编排为 `deploy/docker-compose.production.yml`（Compose：frontend/backend/outbox-worker/db/backup）；PM2 `ecosystem.config.js` 为备用/历史配置；**本机未安装 Docker，Compose 运行态未验证**；**无生产只读授权，线上运行态未核查** | §9 与 `SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` |

## 2. 启动 / 健康 / 只读链路（任务 1）

### 2.1 隔离库准备
- 命令：
  ```
  psql -h 127.0.0.1 -p 55432 -U postgres -c 'DROP DATABASE IF EXISTS "test_hse_fix01_fgate";'
  psql -h 127.0.0.1 -p 55432 -U postgres -c 'CREATE DATABASE "test_hse_fix01_fgate";'
  pg_restore -h 127.0.0.1 -p 55432 -U postgres --dbname=test_hse_fix01_fgate --no-owner --no-privileges --exit-on-error F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump
  ```
- 结果：`pg_restore` exit 0；`information_schema` 基表 166 张；`db-fingerprint.cjs` 总计 553 行（exit 0）。
- 基线指纹：`db/fingerprint-fgate.json`（166 表 / 553 行）。

### 2.2 启动与健康
- 启动探针复用 Sprint-11 发布门禁探针（隔离合成密钥，`NODE_ENV=test`，`ATTACHMENT_STORAGE=mock`），进程信息见 `app/*.pid`。
- 健康探针命令：
  ```
  node deploy/tests/sprint11/app-health-probe.cjs --base http://127.0.0.1:15844 --timeout-ms 20000 --out F:\hse-sprint13-fix01\evidence\wp-f-runtime\app\release-a.health.json
  ```
  exit 0，HTTP 200，`data.status=ok`。
- 只读端点探针（自研，GET，不写业务数据）命令：
  ```
  node F:\hse-sprint13-fix01\tools\wp-f\endpoint-probe.cjs --worktree F:\hse-sprint13-fix01\worktrees\wp-f-runtime \
    --base http://127.0.0.1:15844 --secret <隔离 JWT_SECRET> --user-id 1 --username admin --role admin \
    --out F:\hse-sprint13-fix01\evidence\wp-f-runtime\app\release-a.endpoints.json
  ```
  exit 0，`ok=true`。

### 2.3 端点结果（release-a，15844）

| 端点 | 匿名 | 带令牌 | 行/备注 |
|------|------|--------|---------|
| `/api/health` | 200 | 200 | 开放健康端点 |
| `/api/hazards` | 401 | 200 | 0 行 |
| `/api/core/users` | 401 | 200 | 3 行 |
| `/api/personnel` | — | 200 | 0 行（部分路由在 test 模式返回“数据库未连接”提示，健康端点与 users/vehicles 走真实库） |
| `/api/vehicles` | — | 200 | 8 行 |
| `/api/regulations` | — | 200 | 0 行 |

- 说明：隔离库为模板 dump，业务表多为空；200 仅证明鉴权放行与路由可达，不等同完整业务数据链路。

## 3. 数据库连接失败安全行为（任务 2）

| 场景 | 端口 | 命令要点 | exit code |  stderr 结论 | 监听 |
|------|------|----------|-----------|--------------|------|
| 不存在库 | 15845 | `--db-name test_hse_fix01_nonexist --db-port 55432` | **1** | `DB_IDENTITY_CHECK_FAILED: database test_hse_fix01_nonexist does not exist` | 无 |
| 错误端口（连接被拒/终止连接） | 15846 | `--db-name test_hse_fix01_fgate --db-port 55999` | **1** | `DB_IDENTITY_CHECK_FAILED: connect ECONNREFUSED 127.0.0.1:55999` | 无 |

- 判定：两种失败场景均在监听前身份校验失败并退出，未出现“端口已起但健康伪装 200”的行为；release-a 在坏场景前后保持 200（§6）。
- 证据：`app/release-b-baddb.stderr.log`、`app/release-c-badport.stderr.log`（pid `43252`、`43668`）。

## 4. 配置与秘密注入（任务 3）

- 探针：`node deploy/tests/sprint13/config-guard-cos-probe.cjs --out …/app/config-secret-cos.json`，exit 0，`allPass=true`，26 项断言全过。
- 秘密守卫（`secretGuard`）拒绝用例：缺失 JWT_SECRET / JWT_REFRESH_SECRET / DB_PASSWORD；空 DB_PASSWORD / POSTGRES_PASSWORD；占位符 JWT_SECRET；弱默认 DB_PASSWORD / POSTGRES_PASSWORD；过短 JWT_SECRET；POSTGRES_PASSWORD 与 DB_PASSWORD 不一致；合法合成用例通过；各拒绝用例 `secretLeak=false`。
- COS 守卫（`cos`）：缺凭据拒绝；签名缺凭据拒绝；对象键 `hse/../x`、`/x`、`a\b`、`../secret.png` 全部拒绝；预签名 TTL 钳制到 600s；错误信息 `[REDACTED]`；生产环境禁用 mock 驱动；Authorization 串不泄漏 secretKey。
- 单元回归：`sprint07-fix01-production-env-guard.unit.test.js` 13 项全过（`tests/env-guard-unit.log`，exit 0）。

## 5. 文件存储权限（任务 4）

- 单测（`tests/upload-static-unit.log`，exit 0，26 项）覆盖：
  - 匿名读 `/uploads` 下 images/hazards/documents 全部 401；
  - 普通 JWT 读孤儿安全图片 403，admin 可读且 mime/inline/bmp attachment 正确；
  - documents/excel/default 非图片目录：无归属普通用户 403，admin 200 强制 attachment + nosniff；
  - html/svg/json/无扩展名等活动或非白名单类型即使 admin 也 403；
  - 防路径穿越、编码斜杠、反斜杠、空字节、dotfiles、目录列表；
  - `st` 签名令牌绑定路径、有效期 ≤300s、防篡改、过期拒绝；
  - 上传批次 32MB / 余量 256KB / 并发 4 / 队列 8 / 超时 10s、文件数硬上限 9、类型魔数校验、并发与资源释放。
- 实际存储模式：隔离运行 `ATTACHMENT_STORAGE=mock`（`MockAttachmentStorage`，provider `mock`）；`CosXmlStorage` 在缺 secretId/secretKey/bucket/region 时构造即抛 `COS 存储凭证未配置`。真实 COS 对象上传/下载/预签名下载本轮 **NOT_RUN**（隔离环境无 COS 凭据）。

## 6. 备份 / 恢复 / 回滚（任务 5、6）

详见 `SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md`。摘要：

- 备份：`pg_dump -Fc`，1,053,804 字节，SHA256 `E01CACD9F8A7E2799736BCF1EAFB9B7ABA1DA9816B3F5048AB1A21ABE4001B43`。
- 恢复：`pg_restore` 到 `test_hse_fix01_fgate_restore`，exit 0；比对 `identical=true`（166/553，无差异表）。
- 回滚：坏版本失败关闭 → release-a `/api/health` 200 → 重启 release-a-restart（pid `47684`，15844）200 → 重启后指纹与基线 `identical=true`。
- 指纹自测：`fp-self-test.cjs` 4 断言（A 新内容 ctid 变化指纹稳定 / A 旧 ctid 方法同内容变 / B dump-restore 一致 / C 内容变化可检出）全过。

## 7. 日志与审计（任务 7）

- 运行日志：`server/logs/combined-*.log` 结构化 JSON，字段 `timestamp/level/message/requestId/method/url/statusCode/responseTimeMs/ip/userAgent/env/service/version`；错误日志 `error-*.log` 本轮 0 字节。
- 脱敏：`requestLogger` 对 `st/token/access_token/refresh_token/id_token/jwt` 查询参数打 `***`；COS 错误信息 `[REDACTED]`；应用日志与服务日志扫描未发现 DB 密码 / JWT 明文。
- 审计写入路径：`writeFileAuditLog`（`server/middleware/upload.js`）→ `sys_operation_log`；失败仅 `console.error` 不阻断主流程。隔离库抽样 11 条（login/create/rectify/review/close 等，user_id/username/action/module/status_code/created_at 齐全）。

## 8. 依赖与 lockfile（任务 8）

- Node `v22.23.2`（package.json engines `>=22.18.0`，满足）。
- 关键依赖（已装版本）：express 4.22.2、pg 8.22.0、jsonwebtoken 9.0.3、bcrypt 6.0.0、bcryptjs 3.0.3、multer 1.4.5-lts.2、winston 3.19.0、ws 8.21.1、dotenv 16.6.1、cors 2.8.6、helmet 8.2.0、compression 1.8.1、express-rate-limit 8.5.2。
- lockfile：`server/package-lock.json`（lockfileVersion 3）；616 个 resolved 源仅官方 npm registry 与 npmmirror 镜像，无 git/私有/非 registry 源。
- 证据：`app/versions-lockfile-audit.json`。

## 9. 正式部署方式判定与未验证项（任务 9）

### 9.1 仓库只读核查结论
- 唯一权威生产编排（Compose 头注释声明）：`deploy/docker-compose.production.yml`，含 `hse-frontend`(nginx:alpine)、`hse-backend`(node:24-slim, 127.0.0.1:3000)、`hse-outbox-worker`(独立进程, 无 HTTP)、`hse-db`(postgres:17-alpine)、`backup`(profile)。健康检查后端用镜像内 Node fetch `/api/health`；强制密钥 `${VAR:?}` 缺一则 compose 配置解析失败。
- 备用/历史配置：根与 `server/ecosystem.config.js`（PM2，fork/cluster），未在 Compose 头注释中被声明为权威生产入口。
- Nginx：Compose 内前端 nginx:alpine；`deploy/nginx/hse.conf`；Cloudflare Worker 在 `grid-mobile-cloudflare/`（移动端边缘探测，独立于主生产编排）。
- 部署脚本：`deploy/deploy.sh`（Compose 包装）、`deploy/rollback.sh`（Compose 回滚包装）、`deploy/Dockerfile.backend`。

### 9.2 NOT_RUN / EXTERNAL_BLOCKED 项（不得记 PASS）

| 项 | 状态 | 原因 |
|----|------|------|
| Docker Compose 生产编排运行态（构建/健康检查/多服务依赖/Worker 起停） | **NOT_RUN / EXTERNAL_BLOCKED** | 本机未安装 Docker / docker compose（`docker` 命令不存在）；本轮未构建镜像、未起容器 |
| 生产服务器运行态只读核查（健康、进程、连接池、版本、容器状态、备份任务） | **EXTERNAL_BLOCKED** | 无生产只读授权；未连接生产域名 / 5432 / 腾讯云，未做任何推断 |
| PITR / 加密备份 / 异地备份 | **NOT_RUN** | 隔离环境与授权均不具备，沿用 Sprint-13 未完成项 |
| APM / 监控运行态 | **NOT_RUN** | 未接入监控链路 |
| 真实 COS 对象存储上传/下载/预签名 | **NOT_RUN** | 隔离 mock，无凭据 |

## 10. 代码改动回执

- 提交：`0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`
- parent：`53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（固定基线）
- tree：`34c61d5a5cee1702b438e72c94ddbdd19fae75c9`
- `git show --stat`：
  ```
  deploy/tests/sprint13/fp-self-test.cjs | 4 ++--
  1 file changed, 2 insertions(+), 2 deletions(-)
  ```
- 改动内容：`DB_FP/DB_FP2` 改为 `process.env.FP_DB_A || 'test_hse_sprint13_fp'` / `FP_DB_B || 'test_hse_sprint13_fp2'`，保留 sprint13 默认值，仅做库名环境适配；未重写已通过逻辑；未提交 t3 审计 JSON。

## 11. 进程与端口清理

- 本轮自起进程与端口见 §1/§6；收尾核验：`app/process-cleanup-receipt.json`（PID/端口/退出码/最终状态，15844–15849 全部释放）。仅停止本轮自起的 node/Express 进程，未触碰其他进程。
