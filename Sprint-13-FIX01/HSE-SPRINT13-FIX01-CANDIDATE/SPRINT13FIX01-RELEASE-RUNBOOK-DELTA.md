# SPRINT13FIX01-RELEASE-RUNBOOK-DELTA — 运行手册增补（对 Sprint-13 Runbook 的本轮更新）

> 基线手册：`F:\hse-sprint13\deliverables\SPRINT13-PRODUCTION-RUNBOOK.md`（Sprint-13 WP-F，只读参考，未修改）。
> 本文件为 FIX01 轮增补/勘误；与基线手册冲突时，以本文件标注的实测证据为准，未被本文件覆盖的章节仍以基线手册为准。

## 0. 本轮范围与状态

- 分支 `fix01/wp-f-runtime`；基线 `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；提交 `0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`。
- 验证环境：隔离 PG `127.0.0.1:55432`，隔离原生 Node（端口 15844–15849），`NODE_ENV=test`，`ATTACHMENT_STORAGE=mock`。
- 本轮**未**在生产主机、未起 Docker 容器、未连生产库/COS/飞书。
- 配套报告：`SPRINT13FIX01-RUNTIME-VERIFICATION.md`、`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md`、`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md`。

## 1. 对基线 §1.4「编排形态结论」的勘误与补充

### 1.1 仓库只读核查到的事实（FIX01 复核）

- `deploy/docker-compose.production.yml` 文件头注释声明其为「**唯一权威生产编排入口**」，定义 `hse-frontend`(nginx:alpine)、`hse-backend`(node:24-slim, 仅绑 `127.0.0.1:3000`)、`hse-outbox-worker`(独立进程, 禁用 HTTP healthcheck)、`hse-db`(postgres:17-alpine)、`backup`(profile)；后端健康检查用镜像内 Node fetch `/api/health`；强制密钥 `${VAR:?}` 缺一则 compose 配置解析失败。
- 仓库另存 PM2 配置（根 `ecosystem.config.js`、`server/ecosystem.config.js`，fork/cluster），属备用/历史预案；`deploy/deploy.sh` / `deploy/rollback.sh` 为 Compose 包装脚本。
- `deploy/Dockerfile.backend` 基于 `node:24-slim`，非 root（uid 1001）运行，仅装生产依赖。

### 1.2 与基线手册的差异说明（不得据此改架构过测试）

- 基线 §1.4 将「原生 Node」列为正式候选、「Docker Compose」列为备选；该结论是**隔离环境路径判断**，尚未经生产只读核查证实。
- FIX01 复核提示：仓库内 Compose 文件自声明为权威生产编排。二者口径需在**生产只读核查**或发布决策会上统一裁定；本轮**不**为通过隔离测试而把生产改为原生 Node，也**不**在本机假定 Compose 已可用。
- 因此编排形态本轮状态：
  - 原生 Node 隔离链路（启动/健康/失败关闭/回滚/重启一致性）：**PASS**（仅隔离证据）。
  - Compose 生产编排运行态（镜像构建、多服务依赖、健康检查、Worker 起停、备份 profile）：**NOT_RUN / EXTERNAL_BLOCKED**（本机无 Docker）。
  - 生产主机实际进程管理器（PM2/systemd/Windows 服务/任务计划/Compose）：**EXTERNAL_BLOCKED**（无授权只读核查）。

## 2. 对基线 §3「原生 Node 发布流程」的隔离实测补充

> 以下为隔离实测记录，补充基线 §3.1–§3.3；生产命令以授权后实际主机 OS/进程管理器为准。

### 2.1 隔离启动与健康（本轮实测）

| 阶段 | 端口/PID | 命令要点 | 退出码 | 结果 |
|------|----------|----------|--------|------|
| release-a | 15844 / pid `50080` | `node deploy/tests/sprint11/app-release-launch.cjs --release release-a --port 15844 --db-name test_hse_fix01_fgate --db-port 55432` | 健康探针 0 | `/api/health` 200 `status=ok` |
| 坏版本 baddb | 15845 / pid `43252` | `--db-name test_hse_fix01_nonexist` | **1** | `DB_IDENTITY_CHECK_FAILED`（库不存在），未监听 |
| 坏版本 badport | 15846 / pid `43668` | `--db-port 55999` | **1** | `ECONNREFUSED 127.0.0.1:55999`，未监听 |
| 回滚 release-a | 15844 / pid `50080` | 坏版本失败关闭后复核 | 健康探针 0 | `/api/health` 200 |
| 重启 release-a-restart | 15844 / pid `47684` | 停止旧进程后重新拉起 | 健康探针 0 | `/api/health` 200；重启后指纹与基线 `identical=true` |

- 只读链路抽查（带隔离合成 JWT，GET）：`/api/hazards` 200、`/api/core/users` 200(3)、`/api/personnel` 200、`/api/vehicles` 200(8)、`/api/regulations` 200；匿名访问受保护端点 401。
- 隔离实测备注：本机 node_modules 经 junction 指向既有安装，模块加载受磁盘/实时扫描影响较慢（首进程约 3–3.5 min 才 `EXPRESS_READY`）；健康探针超时需相应放宽，隔离结论不受影响。

### 2.2 失败关闭判据（补充基线 §3.3）

- 数据库身份校验在监听前完成：库不存在 / 端口不可达 / 连接被拒均 `DB_IDENTITY_CHECK_FAILED` 并 `exit 1`，不进入 listen、不返回健康 200。
- 回滚步骤沿用基线 §3.3：先停看护/自动拉起 → 停当前 release 并确认端口释放 → 回退制品/配置 → 拉起上一稳定版本 → 健康复核 → 数据复核 → 记录上报。

## 3. 对基线 §2.2「备份与数据基线」的补充（FIX01 实测）

- 全量备份：`pg_dump -Fc` → `test_hse_fix01_fgate.dump`，1,053,804 字节，SHA256 `E01CACD9F8A7E2799736BCF1EAFB9B7ABA1DA9816B3F5048AB1A21ABE4001B43`。
- 恢复到独立库 `test_hse_fix01_fgate_restore`：`pg_restore` exit 0；逐表比对 `identical=true`（166 表 / 553 行，无 onlyIn/rowDiff/checksumDiff）。
- 指纹自测 A/B/C 4 断言全过（宽表 600 行）；重启后业务库指纹与基线 `identical=true`。
- 证据：`F:\hse-sprint13-fix01\evidence\wp-f-runtime\db\`、`fp\`；详见 `SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md`。

## 4. 对基线 §2.4「健康检查与观测」的补充

- 健康端点：`GET /api/health` 200，`data.status=ok`；响应含 `environment/uptime/responseTimeMs`。
- 运行日志：结构化 JSON，含 `requestId/method/url/statusCode/responseTimeMs/ip/userAgent/env/service/version`；敏感查询参数（`st/token/access_token/refresh_token/id_token/jwt`）脱敏；应用日志与服务日志未发现 DB 密码 / JWT 明文。
- 审计：文件操作审计写 `sys_operation_log`（`user_id,username,action,module,description,ip_address,status_code,detail jsonb,created_at`），审计写失败不阻断主流程。
- 线上告警 / APM 挂接：**NOT_RUN**（未接入观测链路）。

## 5. 版本与依赖基线（补充基线 §1.2）

- Node `v22.23.2`（package.json engines `>=22.18.0`）。
- 关键已装依赖：express 4.22.2、pg 8.22.0、jsonwebtoken 9.0.3、bcrypt 6.0.0、bcryptjs 3.0.3、multer 1.4.5-lts.2、winston 3.19.0、ws 8.21.1、dotenv 16.6.1、cors 2.8.6、helmet 8.2.0、compression 1.8.1、express-rate-limit 8.5.2。
- `server/package-lock.json`：616 个 resolved 源仅 `registry.npmjs.org` 与 `registry.npmmirror.com`，无 git/私有/非 registry 源。证据 `app/versions-lockfile-audit.json`。

## 6. 仍为 NOT_RUN / EXTERNAL_BLOCKED 的项（沿用基线，不记 PASS）

| 项 | 状态 | 说明 |
|----|------|------|
| Compose 生产编排运行态 | NOT_RUN / EXTERNAL_BLOCKED | 本机未安装 Docker / docker compose |
| 生产主机运行态只读核查（OS/进程/端口/环境/PG/Nginx/CF/COS/Outbox/APM） | EXTERNAL_BLOCKED | 无生产只读授权 |
| PITR / 备份加密 / 异地副本 | NOT_RUN | 隔离环境不具备 |
| 真实 COS 对象上传/下载/预签名 | NOT_RUN | 隔离 mock，无凭据 |
| 线上 Outbox 续传 / 硬停机 / 调度器在线表现 | NOT_RUN | 隔离未覆盖 |

## 7. 提交回执

- HEAD：`0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`；parent `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；tree `34c61d5a5cee1702b438e72c94ddbdd19fae75c9`。
- 改动：`deploy/tests/sprint13/fp-self-test.cjs`（库名环境变量适配，保留默认值），1 文件 +2/-2。
- 未 push、未合并、未改 main / PR#7；未提交 t3 审计 JSON。
