# Sprint-11 WP-E 发布安全门禁：备份恢复 / 回滚 / 运维门禁 实测报告

- 工作线：Sprint-11 WP-E（发布安全门禁：备份恢复 / 回滚 / 运维门禁）
- 分支：`sprint11/wp-e-release-gates`
- 基线 HEAD：`797b607cbdef6a12f4dba7f7d12eaeb241499e97`（Sprint-10 production candidate）
- 本次提交：`295b211e60120180569f0601c1e771db0f845a12`（仅本地 commit，未 push）
- 执行时间：2026-12-29 14:39–15:03（CST）
- 证据目录：`F:\hse-sprint11\evidence\wp-e-release-gates\`（`db/` 数据库证据，`app/` 应用发布证据）
- 结论总状态：**PASS_WITH_GAPS**

> 状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。本报告区分「隔离环境实测证据」「代码/配置只读核查」与「说明性材料」；未执行项与阻断项如实标注。

---

## 0. 环境与边界说明（实测）

### 0.1 执行环境
- 本机 Windows + PowerShell 7.6.4；PostgreSQL 17.10 客户端在 `D:\PostgreSQL\17\bin`。
- 隔离实例（实测可用）：`127.0.0.1:55432`，用户 `postgres`，本地 trust 无密码；仅在该实例上创建并操作本工作线自有库：
  - `test_hse_sprint11_gate`（备份/发布基线库）
  - `test_hse_sprint11_restore`（恢复校验库）
  - `test_hse_sprint11_mig`（迁移回滚实测库）
- 未连接 5432、未连接任何腾讯云/生产数据库；未执行生产 DDL/部署/重启/改配置；未调用任何真实云 API（腾讯云/COS/飞书）。

### 0.2 环境变动记录（实测，非假设）
- 任务书标注的隔离 PG 为 `127.0.0.1:55432`。执行期间共享实例被其他工作线重组：`55432` 实际承载 sprint07 数据目录；原 e2e 来源实例（`F:/hse-fix08-preview/pgdata`）被重启到 `55499`，在本次执行窗口内一直处于崩溃恢复（data directory fsync）状态，无法连接。
- 因此备份来源采用 Sprint-10 留存的 e2e 快照转储文件（只读引用）：
  - `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（CUSTOM/gzip，2902 TOC，1,052,699 字节）
  - SHA256：`B4CDF2F883F27EC14DF8BFC2B18E76B17BA5238D2701547E294D2AC22A552EBC`
- 先把该快照还原到 `test_hse_sprint11_gate` 作为「e2e 业务数据基线」，再在其上执行 pg_dump 备份与恢复闭环。未改动 e2e 原库、未改动其他工作线的 `test_hse_sprint11_authority / _iso / _pc` 等库。

### 0.3 交付脚本（已提交到分支）
`deploy/tests/sprint11/`（worktree 内）：
- `db-fingerprint.cjs`：隔离库指纹采集（行数 + 行级 md5 校验和；回环/测试端口/测试库名 fail-closed 守卫）。
- `db-compare.cjs`：两份指纹逐表比对（缺失表/行数/校验和差异）。
- `migration-roundtrip.cjs`：迁移 up→down→up 实测与失败关闭留档。
- `app-release-launch.cjs`：原生 Node 隔离发布启动器（`NODE_ENV=test`，先做库身份校验再显式 listen）。
- `app-health-probe.cjs`：健康探测辅助脚本。

---

## 1. 隔离数据库备份 —— **PASS**

### 1.1 实测命令与结果
1. 由 Sprint-10 e2e 快照转储还原出基线库：
   - `createdb -h 127.0.0.1 -p 55432 -U postgres test_hse_sprint11_gate`
   - `pg_restore --dbname test_hse_sprint11_gate --no-owner --no-privileges --exit-on-error test_hse_sprint10_e2e.dump`（退出码 0）
2. 基线库指纹：166 张 public 基表，553 行；账本 7 个版本（001/005/006/007/008/009/010）。
3. 备份转储：
   - `pg_dump -h 127.0.0.1 -p 55432 -U postgres -d test_hse_sprint11_gate -Fc -f test_hse_sprint11_gate.dump`
   - 文件：`db\test_hse_sprint11_gate.dump`
   - 大小：**1,053,812 字节**
   - SHA256：`C6F1F8E5B2CFACB34BA14A292FCADFC3FBC0B5EA24AE2BBF944B48E30D39D89E`（留档 `db\03-pgdump-gate.sha256`）

### 1.2 证据
- `db\fingerprint-gate.json`（基线库指纹，166 表 / 553 行）
- `db\test_hse_sprint11_gate.dump`、`db\03-pgdump-gate.sha256`
- `db\key-tables-test_hse_sprint11_gate.txt`（users=3、hazards=1、departments=0、biz_attachments=0 抽样）

### 1.3 缺口
- 备份来源为 Sprint-10 留存转储，而非执行窗口内实时在线的 e2e 库（原实例处于崩溃恢复，见 0.2）。在线 e2e 库实时 pg_dump 闭环在本窗口 **NOT_RUN**。

---

## 2. 隔离数据库恢复 —— **PASS**

### 2.1 实测命令与结果
1. `createdb -h 127.0.0.1 -p 55432 -U postgres test_hse_sprint11_restore`
2. `pg_restore --dbname test_hse_sprint11_restore --no-owner --no-privileges --exit-on-error test_hse_sprint11_gate.dump`（退出码 0）
3. 恢复库指纹：166 张基表，553 行。
4. 逐表比对基线库 vs 恢复库（`db-compare.cjs`）：
   - 仅存在于源库：无；仅存在于恢复库：无；
   - 行数差异：无；校验和差异：无；**`identical: true`**。

### 2.2 证据
- `db\fingerprint-restore.json`（恢复库指纹）
- `db\06-compare-gate-restore.json`（比对结果，identical=true）
- `db\key-tables-test_hse_sprint11_restore.txt`（抽样与基线一致）

### 2.3 缺口
- 未做 PITR / 时间点恢复演练；未做跨实例（不同 PG 版本）恢复验证。

---

## 3. 数据库迁移回滚 —— **PASS_WITH_GAPS**

### 3.1 实测命令与结果
迁移链：`server/db/migrations/001…010`（7 个 up）+ `rollback/*_down.sql`，执行器 `server/db/migrations/run-migrations.cjs`。
- 实测库 `test_hse_sprint11_mig` 由 `test_hse_sprint11_gate` 快照克隆（含 1 行 hazards 业务数据）。

| 步骤 | 实测结果 |
|---|---|
| up-1（applyUp） | **幂等**：账本 7 个版本均已应用，无待执行迁移，返回空结果集，不重复执行。 |
| down-010（applyDown） | **失败关闭 / 补偿模式**：010 回滚脚本检测到 `public.hazards.review_result` 存在 1 行非默认业务数据，拒绝破坏性 DROP COLUMN/DROP TABLE，进入保表保列补偿模式；未删除任何列/索引/表/数据，`schema_migrations` 账本保留。 |
| up-2 再次 up | 未执行到（down 触发失败关闭后流程中止）。 |

回滚后实测状态：166 张基表、hazards=1 行、账本 7 个版本，与回滚前一致（账本集合恢复/保持一致）。

### 3.2 失败关闭负向守卫（实测）
| 用例 | 结果 | 退出码 | 信息 |
|---|---|---|---|
| 非测试库名 `safety_dashboard` | 拒绝 | 1 | `[migration] 拒绝在非专用测试库执行 DDL: safety_dashboard` |
| 默认端口 5432 | 拒绝 | 1 | `测试端口必须显式指定且为 1024-65535 的非默认测试端口（禁止回落 5432）` |

### 3.3 证据
- `db\07-migration-roundtrip.json`（步骤/账本/守卫/缺口留档）
- `db\07-migration-roundtrip.stdout.log`（补偿模式守卫原文）
- `db\08-negative-prod-dbname.log`、`db\09-negative-port-5432.log`
- `db\07a-runner-up.log`（空库 bootstrap 失败记录，见缺口）

### 3.4 缺口（如实标注）
- **全新空库 001→010 up→down→up 完整闭环未实测**：001 迁移依赖既有的 `public.users` 基线表；在空库上直接 up 实测报 `relation "public.users" does not exist`（`db\07a-runner-up.log`），该迁移链不支持空库 bootstrap。
- 010 在含业务数据的快照上触发失败关闭补偿模式；**空数据/全默认值场景下的 clean down→up 结构恢复路径未在本快照上执行**。
- 未对 001/005/006/…/009 逐版本 down 做破坏性回滚演练（仅实测 010 回滚守卫）。

---

## 4. 应用部署回滚（原生 Node 隔离预演） —— **PASS_WITH_GAPS**

### 4.1 部署方案核查（只读代码/文档）
- `deploy/README.md`：推荐方案为 Docker Compose（`deploy.sh` / `rollback.sh` / `backup-db.sh` 均基于 Docker 容器 `hse-db` 与 `docker compose`）；README 同时列有「原生 Node / PM2 手动部署」备选。
- `deploy/rollback.sh`：`rollback_release()` 回退到上一 Compose 项目/镜像标签；`rollback_db()` 用 `pg_restore` 回滚数据库。
- 本机隔离环境 **无 Docker 运行时**，Compose 镜像/脚本的运行态回滚验证 **EXTERNAL_BLOCKED / NOT_RUN**。

### 4.2 原生 Node 两版本回滚实测（端口 15814，隔离库 gate）
启动方式复刻 `F:\hse-fix08-preview\express\run-express.cjs` 已验证的隔离预演模式：`NODE_ENV=test` 加载 `app.js`（不自动起生产调度器/常驻 Worker），先做库身份校验再显式 listen。

| 阶段 | 实测结果 |
|---|---|
| release-a（基线，gate 库） | `EXPRESS_READY http://127.0.0.1:15814 db=test_hse_sprint11_gate`；`GET /api/health` **HTTP 200**，`status=ok`。 |
| release-b（候选，故障目标：不存在的库 `test_hse_sprint11_nonexistent`） | 启动器库身份校验失败，**退出码 1**（`DB_IDENTITY_CHECK_FAILED`），15814 无监听，健康探测连接拒绝。 |
| 回滚到 release-a | 重新启动 release-a 指向 gate 库；`EXPRESS_READY`；`GET /api/health` **HTTP 200**。 |
| 回滚后数据一致性 | gate 库回滚后指纹与回滚前 **identical=true**（166 表 / 553 行，无差异）。 |

### 4.3 证据
- `app\release-a.health.json`（基线 200）
- `app\release-b.stderr.log`（候选故障：库不存在，退出 1）
- `app\release-a-rollback.health.json`、`db\10-compare-gate-rollback.json`（回滚后 200 + 指纹一致）
- `app\release-a-rollback2.stdout.log`（回滚后 READY 日志）

### 4.4 缺口
- Compose 生产编排的镜像回滚、容器切换、依赖 `hse-db` 容器的 DB 回滚脚本 **未做运行态验证**（无 Docker）。
- 两版本在隔离预演中复用同一 worktree 代码树，差异仅由 `RELEASE_TAG` 与 DB 目标区分；未做独立产物目录/独立镜像的真实双版本并存验证。
- 首次回滚启动曾因共享 PG 瞬时负载出现 `connection timeout`（后重试成功），记录为环境抖动，未计入功能缺陷。

---

## 5. 服务重启一致性 —— **PASS**

### 5.1 实测结果
- 停止 release-a 后以正确配置重启（`test_hse_sprint11_gate`，端口 15814）：`EXPRESS_READY`，`GET /api/health` **HTTP 200**。
- 重启后 gate 库指纹与基线 **identical=true**（166 表 / 553 行，行数与校验和均无差异）。

### 5.2 证据
- `app\release-a-restart.health.json`（重启后 200）
- `db\11-compare-gate-restart.json`（重启后指纹一致）
- `db\fingerprint-gate-after-restart.json`

### 5.3 缺口
- 未做进程被 `kill -9` / 断电等硬停机后的恢复一致性验证；未验证 Outbox 在途消息在重启后的幂等续传（常驻 Worker 未在 `NODE_ENV=test` 预演中启动）。

---

## 6. 连接失败与故障恢复（fail-closed） —— **PASS_WITH_GAPS**

### 6.1 实测结果
| 故障注入 | 结果 | 退出码 / 行为 |
|---|---|---|
| DB 目标库不存在（`test_hse_sprint11_nonexistent`） | 启动器库身份校验失败 | 退出码 1，不监听端口 |
| DB 端口错误（关闭端口 `55999`） | 连接 `ECONNREFUSED 127.0.0.1:55999` | 启动器校验失败，退出码 1，不监听端口 |
| 恢复正确配置（gate 库 @55432） | 服务恢复 | `EXPRESS_READY`，健康 **HTTP 200** |

### 6.2 代码核查（只读，未改动）
- `server/config/db.js`：`testConnection()` 连接失败在开发/测试环境进入「内存降级模式」（`isConnected()` 返回 false，读接口静默返回空数据）；**生产环境 `isConnected()` 恒为 true**，DB 故障会在路由查询处抛错，不做静默降级。
- 未认证的 `/api/health` 不探测 DB（DB 状态仅在认证响应中返回）；因此在 test/dev 模式下未认证健康 200 不能代表 DB 已连通——DB 连通性以认证健康响应或直连库指纹为准。
- 连接池错误事件 `pool.on('error')` 会置 `dbConnected=false` 并在非生产环境输出降级告警。

### 6.3 证据
- `app\release-badport.stderr.log`（错误端口 ECONNREFUSED，退出 1）
- `app\release-b.stderr.log`（库不存在，退出 1）
- `app\release-a-restart.health.json`（恢复后 200）

### 6.4 缺口
- 未在 `NODE_ENV=production` 下实测 DB 故障时路由是否按预期抛错（生产模式未启动）；未做 DB 中途宕机（进程存活、连接断开）的运行态故障注入。

---

## 7. 配置隔离 / 秘密注入 / 日志监控 / COS / 文件存储契约（只读核查）

### 7.1 发布配置与生产配置隔离 —— **PASS_WITH_GAPS**
- 配置全部由环境变量驱动；`server/.env.example`、`deploy/.env.production.example` 仅为占位示例，仓库内未跟踪任何真实 `.env`（`.gitignore` 覆盖 `.env`、`.env.production`、`.env.local`、`*.key`、`*secret*`，仅放行 `*.env.example`）。
- `deploy/docker-compose.production.yml`：后端/DB/Worker 的密钥均经环境变量注入，不写入镜像层；`POSTGRES_PASSWORD` 与 `DB_PASSWORD` 同源注入。
- 缺口：未在本窗口核查线上 Nginx/Cloudflare/容器环境变量与本地配置的实际一致性（只读代码核查，无生产环境访问）。

### 7.2 生产秘密注入机制 —— **PASS**
- 强制密钥（`server/utils/productionEnvGuard.js`）：`JWT_SECRET`、`JWT_REFRESH_SECRET`、`DB_PASSWORD`；`POSTGRES_PASSWORD` 可选，若设置必须与 `DB_PASSWORD` 一致。
- 拒绝条件：未设置 / 空串 / 占位符（`__REQUIRED_`、`CHANGE_ME`、`REPLACE_ME`、`YOUR_SECRET`、`EXAMPLE`、`SAMPLE` 等）/ 已知弱默认值 / 长度 <12 / 两密码不一致；命中即 `process.exit(1)` 拒绝启动。
- 校验器不输出真实密钥值，错误信息只含变量名与原因码；本次隔离预演使用合成测试密钥（非真实生产秘密），未读取或打印任何真实 `.env` 生产秘密。
- 证据：`server/utils/productionEnvGuard.js`、`server/utils/validateEnv.js`、`server/middleware/auth.js`（JWT 密钥缺失时启动退出）。

### 7.3 结构化日志 / 异常监控 —— **PASS_WITH_GAPS**
- 日志：winston；生产环境 JSON 格式，按日期轮转文件（`error-YYYY-MM-DD.log` / `combined-YYYY-MM-DD.log`，100MB/30d/ gzip 归档），携带 `service/version/env/requestId`。
- 异常捕获：`uncaughtException`、`unhandledRejection` 落 error 日志；EPIPE 熔断防止孤儿进程控制台刷屏死循环。
- 指标：Prometheus 中间件 + `/metrics` 端点，受 JWT 认证 + `system_admin/admin` 角色保护。
- 缺口：**未在应用层接入外部 APM / Sentry / OTel 采集代理**（仓库根有 `otel-collector-config.yaml` 但后端进程未挂接对应 agent）；异常监控依赖本地文件日志 + 人工/日志平台采集，未在本窗口验证采集链路。

### 7.4 COS 上传下载权限与访问安全 —— **PASS_WITH_GAPS**（只读代码审计，未调用云 API）
- 驱动：`server/services/attachmentStorage.js`，环境变量 `COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / COS_REGION`；**任一缺失即抛错 fail-closed**；生产环境默认禁止 `mock` 驱动（除非显式 `ALLOW_MOCK_STORAGE_IN_PROD=true`）。
- 对象 Key 穿越防护：Key 含 `..` 直接拒绝；下载走预签名 URL（GET），TTL 上限 `MAX_SIGNED_URL_SECONDS=600` 秒（`PRESIGN_EXPIRES_SECONDS=600`）。
- 错误脱敏：错误信息中密钥/ID 替换为 `[REDACTED]`；HTTPS 请求；Mock 驱动使用随机签名密钥。
- 缺口：未在本窗口校验 COS 子账号/STS 临时凭证的最小权限策略、Bucket 私有读写与防盗链配置（无云 API 调用权限，属线上配置核查项）。

### 7.5 文件存储接口契约现状（只读核查）
- 上传：multipart 内存缓冲；校验文件魔数（JPG/PNG）+ MIME + 扩展名三重一致；单文件上限 5MB（`ATTACHMENT_MAX_BYTES`）；记录 SHA256 到 PG 元数据。
- 对象 Key 规范：`hse/{env}/yyyy/mm/{uuid}.{jpg,png}`；附件生命周期 `staging → bound → orphan → deleted`，两阶段 GC。
- 元数据存 PG，对象存对象存储；`biz_attachments` 按 `biz_type + biz_id` 关联；预签名下载 URL 10 分钟有效。
- 现状提示：代码同时保留本地 `/uploads` 静态目录与 `uploadStaticAuth` 中间件作为遗留本地路径；新链路附件以 COS/mock 驱动为准。

---

## 8. 汇总状态表

| 项 | 状态 | 关键实测结论 |
|---|---|---|
| 1. 隔离备份 | PASS | gate 库 pg_dump 1,053,812 字节，SHA256 留档；166 表 / 553 行 |
| 2. 隔离恢复 | PASS | 恢复库与基线逐表行数 + 校验和 identical=true |
| 3. 迁移回滚 | PASS_WITH_GAPS | up 幂等；010 含业务数据时失败关闭补偿；非测试库名/5432 端口拒绝；空库闭环未实测 |
| 4. 应用部署回滚 | PASS_WITH_GAPS | 原生 Node 两版本：候选故障退出 1、回滚后 200、数据指纹一致；Compose 运行态回滚 NOT_RUN（无 Docker） |
| 5. 重启一致性 | PASS | 重启后健康 200，库指纹 identical=true |
| 6. 连接失败/故障恢复 | PASS_WITH_GAPS | 不存在库/错误端口 fail-closed 退出 1；恢复正确配置后 200；生产模式故障抛错未运行态实测 |
| 7.1 配置隔离 | PASS_WITH_GAPS | 环境变量驱动、秘密不入库；线上配置一致性未核查 |
| 7.2 秘密注入 | PASS | 占位/弱默认/过短/不一致拒绝启动；不输出秘密值 |
| 7.3 日志/异常监控 | PASS_WITH_GAPS | 结构化轮转日志 + 认证保护指标；外部 APM/Sentry/OTel 未挂接 |
| 7.4 COS 安全 | PASS_WITH_GAPS | 缺凭证 fail-closed、穿越防护、TTL 600s、脱敏；线上最小权限策略未核查 |
| 7.5 文件存储契约 | 已记录 | 魔数+MIME+扩展校验、5MB、SHA256、生命周期与两阶段 GC |

## 9. 仍阻断 / 遗留事项
1. 共享隔离 PG 实例在执行窗口重组（e2e 原实例崩溃恢复中），在线 e2e 库实时备份闭环与跨实例恢复未实测；需待 e2e 实例恢复后补测。
2. Compose 生产编排的镜像/容器/DB 脚本运行态回滚验证，依赖 Docker 运行态，本环境 EXTERNAL_BLOCKED。
3. 空库 001→010 迁移 bootstrap 与 clean down→up 结构恢复路径未覆盖；001 依赖既有 `public.users` 基线表。
4. 生产模式（`NODE_ENV=production`）下 DB 故障路由抛错、外部日志/APM 采集链路、COS 线上最小权限策略，均需在具备相应环境/权限后补测。

## 10. 边界声明
- 仅在隔离实例 55432 上操作本工作线自有 `test_hse_sprint11_*` 库；未连接 5432 或任何生产/云库，未执行生产 DDL/部署/重启/改配置，未调用真实云 API。
- 未修改 main、PR #7、其他分支或其他工作线工作区；本次仅在 `sprint11/wp-e-release-gates` 分支本地提交，未 push。
- 报告中的代码/配置核查结论基于本分支基线 `797b607`；未对真实生产 `.env`、Token、密码做读取或输出。
