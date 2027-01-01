# DEPLOYMENT / BACKUP / RECOVERY REPORT — HSE-GO-LIVE-ACCELERATION-01 工作线 D

> 工作线：D —— 部署、备份和恢复准备（只读 / 静态 / 本机可验证部分）
> 报告生成时间：2027-01-01（UTC+8，Asia/Shanghai）
> 任务性质：**静态只读核对 + 本机可执行的非启动性校验**。本轮未连接生产服务器、未部署、未重启、未改配置、未回滚、未修改源码、未提交/推送、未上传任何敏感信息。

---

## 0. 固定状态声明（必读护栏）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 本轮是否连接生产 PG / 生产服务器 / 云控制台 | **否** | 仅在本机候选工作树做静态审查与本机脚本校验 |
| 本轮是否执行生产备份 / PITR 配置 / 恢复动作 | **否** | 未下载、未读取任何生产备份 |
| 本轮是否修改源码 / 提交 / 推送 / 部署 | **否** | 工作树干净（dirtyEntries=0），未改 main、PR #7、共享分支 |
| 本机静态校验结果 | **PASS_WITH_GAPS** | 仅代表候选材料在静态/只读边界/引用/路径/密钥规则层面自洽 |
| 生产部署准入结论 | **PRODUCTION_NOT_READY** | 静态扫描 PASS ≠ 生产部署 PASS；本机隔离实测 ≠ 生产可恢复 |
| 是否具备进入正式生产发布审批条件 | **否** | 仍需独立验收、生产只读事实核查、受控窗口演练与用户授权 |

> 口径护栏：代码通过、报告完成、本机隔离 PASS、证据齐备，**均不等于**生产准入或独立验收通过。

---

## 1. 候选坐标核验（git 只读）

| 项 | 值 | 核验 |
| --- | --- | --- |
| 工作树 | `F:\hse-production-acceleration-01\worktrees\go-live-acceleration-01` | 存在 |
| 分支 | `integration/hse-go-live-acceleration-01` | 与任务书一致 |
| HEAD | `edfbbcf847a766278a59b90e95be9c3955522c43` | 与任务书一致 |
| Tree | `0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9` | 与任务书一致 |
| Parent | `6b16b47fd60f37a439ec71f79b38190dfc1b981e` | 本机只读取得 |
| 工作树脏文件数 | 0 | `git status --short` 计数为 0 |
| 跟踪文件总数 | 9183 | `git ls-files` 计数 |

原始记录：`TEST-LOGS\deploy-static-facts.log`。

---

## 2. 部署材料盘点（对当前候选真实文件重新核对，未沿用本轮之前结论）

候选仓库内存在**两套可执行部署轨道**，外加一套遗留/可选的进程管理配置。

### 2.1 权威 Docker 编排轨道（deploy/）

| 类别 | 文件 | 状态 |
| --- | --- | --- |
| 生产编排 | `deploy/docker-compose.production.yml` | 存在；服务：`hse-api`、`hse-outbox-worker`、`backup`（profile: backup）、`hse-db`、前端；均 `restart: unless-stopped` + 资源限制 + 日志轮转 |
| 后端镜像 | `deploy/Dockerfile.backend` | 存在；`node:24-*` 基底，内置 `node fetch` 健康检查，无 DB 密码 ENV 默认 |
| 前端镜像 | `deploy/Dockerfile.frontend` | 存在；多阶段（Node 24-alpine 构建 → nginx:alpine 静态服务） |
| 代理配置 | `deploy/nginx.conf`、`deploy/nginx/hse.conf` | 存在；反代 `/api/`、WebSocket 升级、安全头 |
| 环境变量模板 | `deploy/.env.production.example` | 存在；敏感项为占位符（`__REQUIRED_...__` / `REPLACE_WITH_...`） |
| 部署脚本 | `deploy/deploy.sh` | 存在；`set -euo pipefail`，DB 就绪等待、构建、启动、Worker 就绪门控、健康检查 |
| 回滚脚本 | `deploy/rollback.sh` | 存在；按版本回退镜像/代码，DB 不自动 DROP |
| Worker 健康门控 | `deploy/scripts/worker-health-gate.sh` | 存在；心跳/消费循环/错误状态检查 |
| 备份脚本 | `deploy/backup-db.sh`、`deploy/cron-backup.sh` | 存在；逻辑 pg_dump，7 天本地保留 |

网络与绑定（来自编排静态阅读）：
- API 仅绑定 `127.0.0.1:3000`；PG 仅绑定 `127.0.0.1:5432`，外部不可直连。
- 健康检查：API `fetch(/api/health)`；Worker `scripts/outbox-worker-healthcheck.cjs`；DB `pg_isready`；前端 `wget 127.0.0.1`。

### 2.2 原生 systemd 轨道（deploy/native/）

| 类别 | 文件 | 状态 |
| --- | --- | --- |
| API 单元 | `deploy/native/systemd/hse-api.service` | 存在；`WorkingDirectory=/opt/hse/current/server`，EnvironmentFile 独立 |
| Worker 单元 | `deploy/native/systemd/hse-outbox-worker.service` | 存在；单实例，锁文件 |
| 就绪探针单元/定时器 | `hse-api-readiness.service` / `.timer` | 存在；oneshot 调 `api-readiness-probe.cjs` |
| Worker 健康单元/定时器 | `hse-outbox-worker-healthcheck.service` / `.timer` | 存在 |
| 环境变量模板 | `deploy/native/env/hse-api.env.example`、`hse-outbox-worker.env.example` | 存在；占位符 |
| 发布/回滚脚本 | `deploy/native/scripts/deploy-release.sh`、`rollback-release.sh` | 存在；版本目录 + 软链切换 + 回退 |
| 静态校验器 | `deploy/native/scripts/validate-native-deploy.cjs` | 存在；本机可执行 |
| 日志轮转 | `deploy/native/logrotate/hse-native.conf` | 存在；可选，journal 重定向到文件时安装 |

### 2.3 进程管理与遗留资产

- `ecosystem.config.js`（PM2）：遗留/可选进程管理配置；`cluster` 2 实例，PM2 `deploy` 段为主机/仓库占位符（`your-production-server.com`）。**权威生产轨道未以 PM2 为准**，需在发布方案中明确二选一。
- 根目录 `Dockerfile`、`docker-entrypoint.sh`：遗留资产，含 `DB_PASSWORD=postgres` 弱默认兜底；**权威生产编排 `deploy/docker-compose.production.yml` 未引用它们**。
- 根目录 `docker-compose.production.yml`：已标注 DEPRECATED 桩文件，仅提示迁移到 `deploy/`，不可运行。
- `scripts/health-check.sh`：面向 Docker 栈的综合健康脚本（容器状态/API/DB/WS/磁盘/内存/监控）；与原生 systemd 轨道的就绪探针是两套检查口径。

### 2.4 部署前检查 / 失败退出 / 回滚逻辑（静态阅读）

- 失败退出：部署脚本 `set -euo pipefail`；Worker 健康门控失败即退出；备份失败/备份结构校验失败即 `exit 1`；`productionEnvGuard.js` 在缺失/空/占位/弱默认/过短/口令不一致时拒绝启动。
- 部署前检查：Runbook 要求先核对 HEAD/Tree、备份、待执行 SQL 仅新增、测试表隔离、Outbox 白名单与飞书凭证最小权限。
- 回滚：镜像/代码回退至上一版本；**已提交的增量 DB 迁移不自动 DROP**，逆向 SQL 须经人工审批后执行（Runbook 第 6 节、回滚脚本注释一致）。

---

## 3. 备份 / PITR / 恢复方案现状

### 3.1 已有材料（静态存在）

| 能力 | 材料 | 说明 |
| --- | --- | --- |
| 逻辑备份（Docker） | `deploy/backup-db.sh`、compose `backup` 服务 | `pg_dump --format=custom --no-owner --no-privileges`，产物落本地 `../backups`，`pg_restore --list` 做结构清单校验 |
| 逻辑备份（原生） | `server/scripts/native-pg-backup.cjs` | 自管理备份：文件头 magic、SHA256、`meta.json`、`pg_restore --list`；脚本注释明确**非云备份、非 PITR** |
| 恢复校验（原生） | `server/scripts/native-pg-restore-verify.cjs` | 隔离实例恢复后结构/账本/行数核对脚本 |
| 定时备份 | `deploy/cron-backup.sh` | 7 天本地保留，本地轮转 |
| 迁移账本 | `server/db/migrations/`（11 个 up SQL、7 个 down rollback）、`schema_migrations` 账本、`schema-contract.json` | 生产迁移执行器记录版本 + SHA256，advisory lock，单迁移事务 |
| 生产迁移门禁 | `server/db/migrations/run-production-migrations.cjs` | 强制：备份核验文件存在、DB/主机匹配、版本区间、TLS；不满足拒绝执行 |

### 3.2 明确缺口（静态可见）

1. **无 PITR / WAL 归档**：仓库 `deploy/` 内未检索到 `archive_command` / `wal_level` / `archive_mode` / `receivewal` / 基础备份配置；备份为纯逻辑 pg_dump，不支持时间点恢复。
2. **无异地副本 / 加密 / 备份校验和归档**：备份落本机/本机卷，未见异地对象存储副本、静态加密、独立校验清单或备份保留策略在仓库内落地。
3. **无隔离恢复演练闭环证据**：本机 `native-pg-restore-verify.cjs` 可在隔离库运行，但**未对最近生产备份执行过隔离恢复演练**；结构/账本/关键行数核对结果无生产证据。
4. **RPO / RTO 未实测、未签字**：无实测数据，候选值待业务/运维确认。
5. **备份服务结构校验仅限 `pg_restore --list`**：不等于真实恢复成功；未在本机对真实数据量做过还原计时与可用性核对。

> 本机 PG 上的 pg_dump / pg_restore 与隔离合成库结果，仅为隔离环境证据，**不得冒充**云自动备份、PITR 或生产恢复可用。

---

## 4. 应用版本 ↔ DB 迁移版本匹配

- 迁移账本 `schema_migrations` 记录已应用版本与 SQL SHA256；重复执行时比对 SHA256，不一致即拒绝执行。
- 生产迁移执行器 `run-production-migrations.cjs` 限定版本区间并校验备份核验文件。
- **缺口**：运行态健康端点不返回 DB 迁移账本版本——`/api/health/ready` 仅 `SELECT 1`；`/api/health` 不暴露 schema_migrations 当前版本。仓库内缺少一个在部署后/运行态可判定「应用代码版本 ↔ 已应用迁移账本」是否一致的门禁（当前依赖人工比对与迁移执行器前置约束）。

---

## 5. 敏感信息 / 密钥静态扫描（非泄露式，不输出真实值）

### 5.1 扫描口径

- 工具：仓库内置 `deploy/ci/secret-scan.mjs`（非泄露式规则扫描）。
- 范围：候选工作树；自动排除 `node_modules`、`dist`、`security` 等目录。
- 原始报告：`evidence\secret-scan-result.json`、`evidence\secret-scan-result.txt`；终端记录：`TEST-LOGS\deploy-secret-scan.log`。

### 5.2 扫描计数（不含真实敏感值）

| 指标 | 值 |
| --- | --- |
| 纳入文件 | 7041 |
| 扫描文件 | 7036 |
| 扫描字节 | 71,376,847 |
| 命中总数 | 650（扫描器退出码 1） |

按类别：

| 类别 | 计数 |
| --- | --- |
| test_fixture（测试夹具/脚本） | 422 |
| documentation（文档/示例） | 113 |
| source_or_config（源码/配置） | 106 |
| config_template（环境模板） | 9 |

按规则：

| 规则 | 计数 |
| --- | --- |
| hardcoded_credential_assignment | 473 |
| known_weak_default_password | 159 |
| weak_default_credential | 14 |
| url_userinfo_password | 4 |

**高风险敏感类命中（关键判定）**：

| 类别 | 计数 |
| --- | --- |
| provider_token（ghp_/AKIA/sk_live/eyJ 等） | 0 |
| private_key_block（私钥块） | 0 |
| postgres_uri_password（带口令 DB URI） | 0 |
| url_query_secret（URL 查询串密钥） | 0 |

### 5.3 命中分类与观察

- `config_template` 9 处：全部位于 `deploy/native/env/*.env.example`，为 `__REQUIRED_...__` / `REPLACE_WITH_...` 占位符；部署脚本在取值仍为占位符时拒绝执行。
- `source_or_config` 106 处主要为：测试/探针/校验脚本、Vben 演示登录页弱口令引用、防御性弱口令黑名单字面量、环境变量名/URL 路径误报，以及遗留根 `Dockerfile` / `docker-entrypoint.sh` 的 `postgres` 弱默认兜底。
- 跟踪文件中未发现真实 `.env.production`、证书（`.pem/.crt/.key`）、`.pgpass`、备份 dump / gz / 归档文件入库。
- **需复核项**：`sql/auth_schema.sql` 内含默认 `admin/admin123` 种子账号（注释要求生产首登改密）；须确认生产 bootstrap 不使用该种子，或强制首登改密。

> 扫描器命中 650 处不代表存在 650 个可泄露秘密；其中绝大多数为夹具、文档示例、防御性黑名单与占位符。上表仅记录类别/位置/计数，未写入任何真实敏感值。

---

## 6. 本机静态 / 本机可执行校验记录

### 6.1 Node 语法检查（`node --check`）

| 文件 | 结果 |
| --- | --- |
| `server/app.js` | PASS（exit 0） |
| `server/scripts/run-outbox-worker.cjs` | PASS（exit 0） |
| `server/scripts/api-readiness-probe.cjs` | PASS（exit 0） |
| `server/scripts/outbox-worker-healthcheck.cjs` | PASS（exit 0） |
| `server/scripts/native-pg-backup.cjs` | PASS（exit 0） |
| `server/scripts/native-pg-restore-verify.cjs` | PASS（exit 0） |
| `server/db/migrations/run-production-migrations.cjs` | PASS（exit 0） |
| `deploy/native/scripts/validate-native-deploy.cjs` | PASS（exit 0） |

环境：Node `v22.23.2`，npm `10.9.8`，Windows `DESKTOP-FOO62V3`。

### 6.2 原生部署静态校验器（validate-native-deploy）

- 检查项 **88 / 88 PASS**，failed 0；输出见 `TEST-LOGS\deploy-native-validate.log`。
- `systemdRuntimeStatus = NOT_RUN_WINDOWS_HOST`：systemd 单元/定时器在 Windows 主机无法执行，静态文件、单元结构、引用一致性通过，运行态**未验证**。

### 6.3 Shell 语法检查（`bash -n`）

- 状态：**NOT_RUN**。Windows 主机存在 `bash.exe`，但未安装 WSL 发行版（调用返回“适用于 Linux 的 Windows 子系统未安装”）；本轮对 `.sh` 仅做静态只读审查，未做 `bash -n` 语法解析执行。

### 6.4 路径 / 配置引用存在性

- 2.1 / 2.2 节列出的部署、备份、回滚、探针、迁移、模板文件均 **EXISTS**（矩阵见 `TEST-LOGS\deploy-static-facts.log`）。
- 不一致 / 缺失引用：
  - `deploy/.env.production.template`（部署 README 引用）：**MISSING**；现状模板为 `deploy/.env.production.example`。
  - `monitoring/docker-compose.monitoring.yml`：**MISSING**；`deploy.sh` 中监控栈为可选降级路径，缺失时告警而非阻断主服务。

---

## 7. 门禁映射（B-03 / B-04 / B-10 / B-11 / B-12，定义沿用唯一权威台账）

> 每个门禁区分四象限：**静态可验证** / **本机可验证** / **生产只读事实** / **生产操作条件**。

### B-03 正式 DB 备份 / PITR / 恢复演练

| 象限 | 内容 |
| --- | --- |
| 静态可验证 | 备份脚本、原生备份/恢复校验脚本、迁移账本与生产迁移门禁在仓库内存在且自洽 |
| 本机可验证 | 本机隔离 PG 可运行备份与结构/恢复校验（本机合成库证据，非生产） |
| 生产只读事实 | 腾讯云 PG 自动备份开启状态/周期/保留期/异地副本/加密/告警、PITR-WAL 归档窗口、最近备份可恢复性 —— **未取得云控制台只读证据** |
| 生产操作条件 | 授权后由 DBA/云运维在受控窗口核查备份策略、下载最近备份到隔离实例演练、结构/账本/行数核对并签字 |
| **状态** | **NOT_CONFIRMED / NOT_RUN** |

### B-04 生产 TLS 证书链与服务端身份验证

| 象限 | 内容 |
| --- | --- |
| 静态可验证 | 仓库内 Nginx 配置仅见 80 端口监听；未见 TLS 证书链、服务端身份验证或 HTTPS 重定向落地；TLS 生产链路未在仓库内验证 |
| 本机可验证 | 未对任何生产域名执行 `openssl s_client` 握手；本机无生产主机访问，TLS 握手/协议套件未在本机验证 |
| 生产只读事实 | 证书主体/SAN/签发者/有效期/序列号/指纹/链完整度、监听端口、Nginx location→proxy_pass/upstream 上游身份、DB 连接 TLS 模式/CA/fail-closed —— **未取得生产只读证据** |
| 生产操作条件 | 授权后由 Ops 只读采集握手、`ss -ltnp`、脱敏 `nginx -T`，逐域名核对证书链与上游身份，明确证书续期责任与到期告警 |
| **状态** | **NOT_CONFIRMED / NOT_RUN** |

### B-10 正式生产部署 / 健康检查 / 回滚 / 运维责任

| 象限 | 内容 |
| --- | --- |
| 静态可验证 | 两套部署轨道（Docker Compose + 原生 systemd）脚本/编排/单元/探针/回滚脚本存在；部署脚本 `set -euo pipefail`、失败退出、Worker 就绪门控；回滚分镜像/代码回退与 DB 逆向 SQL，已提交迁移不自动 DROP，逆向 SQL 人工审批 |
| 本机可验证 | 8 个关键 JS/CJS 入口 `node --check` 通过；原生静态校验器 88/88 通过；**systemd/Compose/PM2 运行态、启停、崩溃拉起、timer/logrotate、readiness 探针联动未在本机执行（NOT_RUN）**；`bash -n` 因 WSL 未安装 NOT_RUN |
| 生产只读事实 | 预发/生产主机基线（OS/Node/路径/磁盘/进程/端口）、健康检查 JSON、回滚演练记录与运维责任成文 —— **未在预发/生产取得证据** |
| 生产操作条件 | 授权预发 Ubuntu + 目标 Node 主机，验证原生部署/启停/崩溃拉起/timer/logrotate/readiness 联动，演练部署失败回滚与升级失败恢复，成文发布决策/值班/回退责任并归档运行日志与健康 JSON |
| **状态** | **PASS_WITH_GAPS（静态材料存在）/ 生产 NOT_RUN** |

### B-11 生产前后端真实运行态验证

| 象限 | 内容 |
| --- | --- |
| 静态可验证 | Runbook 含首发冒烟清单与观测项；材料可支撑运行态验证，但不构成运行态结论 |
| 本机可验证 | 本机可跑接口契约/隔离 PG 冒烟；真实前后端链路（Express/PG/前端静态资源/Nginx 反代/健康门禁）未在本机运行 |
| 生产只读事实 | 生产关键表行数基线、Outbox 积压/死信、飞书只读副本一致性、真实飞书/微信/COS/Cloudflare 联调、HTTPS/域名 —— **未取得证据** |
| 生产操作条件 | 前置 B-10 部署与运行态验证完成；在预发验证真实前后端链路与越权零写库探针，批准后在生产窗口执行冒烟并进入观察期，归档运行态证据与业务验收记录 |
| **状态** | **NOT_RUN** |

### B-12 用户验收 / 业务规则确认 / 正式发布审批

| 象限 | 内容 |
| --- | --- |
| 静态可验证 | 本工作线不产出用户验收/业务规则裁定/发布审批材料 |
| 本机可验证 | 无；最终闸门，须 B-01~B-11 关闭证据经独立复核、D-01~D-12 业务决策签字后，由用户（发布总指挥）签署正式发布批准 |
| **状态** | **NOT_RUN**（批准前生产环境零变更） |

---

## 8. 缺口清单（按优先级建议）

1. **P0 — 可恢复性闭环（B-03）**：补齐云 PG 自动备份/PITR 策略只读核查记录；在隔离实例用最近生产备份完成恢复演练与结构/账本/行数核对；明确 RPO/RTO 并签字。
2. **P0 — 运行态版本一致性门禁（B-10）**：健康端点或部署后检查增加「应用代码版本 ↔ schema_migrations 账本版本」一致性判定，不一致即告警/阻断。
3. **P1 — 文档与引用对齐（B-10）**：修正部署 README 中 `.env.production.template` 等失效引用；补齐或明确移除监控编排缺失项；确认 PM2 与 systemd/Compose 轨道二选一。
4. **P1 — 种子账号与遗留弱默认（B-10）**：复核 `sql/auth_schema.sql` 默认 admin 种子不进入生产 bootstrap；在构建/打包环节确认遗留根 `Dockerfile`/`entrypoint.sh` 弱默认不进入生产镜像。
5. **P1 — 传输层安全 / TLS 身份验证（B-04）**：确认生产 Nginx/反代层 HTTPS、HSTS、证书链与域名落地（仓库内当前仅见 80 端口配置），核对服务端身份与 DB 连接 TLS 策略。
6. **P2 — 脚本可校验性与部署运行态（B-10）**：具备 Linux/WSL 环境后补做 `bash -n` 语法解析；systemd/Compose/PM2 启停、崩溃拉起、timer/logrotate、readiness 联动在受控服务器实跑验证。
7. **P1 — 前后端真实运行态与联调（B-11）**：生产前后端真实链路冒烟、关键表行数对账、真实飞书/微信/COS/Cloudflare 联调、HTTPS/域名可达性尚未在预发/生产运行。

---

## 9. 结论

- **部署材料**：存在两套（Docker Compose + 原生 systemd）可直接执行的脚本、编排、单元与探针材料；另有遗留 PM2 配置。**均未经生产或受控服务器实跑验证**。
- **备份/恢复材料**：存在逻辑备份脚本与本机隔离恢复校验脚本；**PITR、云自动备份、异地副本、加密、恢复演练闭环为缺口**。
- **已验证（本机静态/只读）**：候选坐标与工作树干净；部署/备份/回滚/探针/迁移文件存在且引用可达；8 个关键 JS/CJS 入口 `node --check` 通过；原生静态校验器 88/88 通过；高风险密钥类（provider token / 私钥 / DB URI 口令 / URL 查询密钥）命中为 0；未发现真实环境文件/证书/备份入库。
- **未验证（NOT_RUN / NOT_CONFIRMED）**：B-03 生产备份策略/可恢复性与隔离恢复演练；B-04 TLS 证书链与服务端身份；B-10 systemd/Compose/PM2 部署运行态、回滚演练与运维责任成文；B-11 生产前后端真实链路冒烟、对账与真实联调；bash 脚本语法解析（WSL 未安装）。
- **总体生产状态**：**PRODUCTION_NOT_READY**。本轮静态 PASS 不得记为生产部署 PASS。

### 下一步与责任边界

- 本轮（工作线 D）只交付本报告与原始日志/证据，不重复上轮大包。
- 生产备份核查与隔离恢复演练（B-03）、TLS 证书链与身份核查（B-04）、预发部署与回滚演练及运维责任成文（B-10）、前后端真实运行态冒烟与真实联调（B-11）、用户验收与正式发布审批（B-12），均须在**用户另行授权**后，由 DBA / 云运维 / 后端 / 业务负责人 / 发布总指挥在受控窗口执行，并独立留证。
- 本轮未修改源码、未提交、未推送、未操作生产数据库 / Cloudflare / Nginx / 飞书 / WPS / G 盘 / D 盘原始小程序。

---

## 10. 证据索引

| 证据 | 路径 |
| --- | --- |
| 本报告 | `F:\HSE-GO-LIVE-ACCELERATION-01\DEPLOYMENT-RECOVERY-REPORT.md` |
| 候选坐标 / 路径存在性原始日志 | `F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\deploy-static-facts.log` |
| 原生部署静态校验器原始输出 | `F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\deploy-native-validate.log` |
| 密钥扫描终端记录 | `F:\HSE-GO-LIVE-ACCELERATION-01\TEST-LOGS\deploy-secret-scan.log` |
| 结构化扫描结果（JSON） | `F:\HSE-GO-LIVE-ACCELERATION-01\evidence\secret-scan-result.json` |
| 结构化扫描结果（文本） | `F:\HSE-GO-LIVE-ACCELERATION-01\evidence\secret-scan-result.txt` |
| 部署/恢复结构化证据 | `F:\HSE-GO-LIVE-ACCELERATION-01\evidence\deployment-recovery.json` |
| 参考（未当作本轮通过依据） | `F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01\packages\ops-readonly-evidence`、`packages\backup-pitr-recovery-drill` |
