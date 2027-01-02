# PRODUCTION-READINESS · 生产发布准备核查汇总（任务 F 整合版）

> 任务：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F（生产发布前风险与部署准备）
> 基线：Round 03 最终候选 `a622f43a5c79b543365ce56ffa913827f7ab2fd4`
> 工作树：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-f` · 分支 `fix/ac-01-f-readiness` · Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39` · Parent `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d` · `git status --short` 干净
> 生成时间：2027-01-02（Asia/Shanghai）

## 0. 本轮未执行生产操作声明

- 未连接生产服务器、未连接生产 PostgreSQL、未访问生产域名/内网。
- 未部署、未重启、未切流、未执行迁移、未修改任何生产配置或数据。
- 未安装依赖或工具；未 push、未上传公共仓库；未修改 main / PR 及其他任务目录。
- 本机实跑仅使用隔离测试环境（本机 PG 集群 55437/55438/55440 未被重启/杀进程）与静态/单元测试。
- 本汇总不构成生产上线许可；生产 READY 判定以主执行线独立验收为准。

## 1. 核查范围与产物清单

详细材料见 `PRODUCTION-READINESS/` 子目录：

| 编号 | 材料 | 覆盖内容 | 状态 |
|---|---|---|---|
| 01 | `PRODUCTION-READINESS/01-tencent-pg-readonly-audit.sql` | PG 只读结构/运行核查：版本、扩展、schema、对象计数与清单、账本、SSL/角色、复制归档、关键表存在性与行数估算 | NOT_RUN / NOT_VERIFIED |
| 02 | `PRODUCTION-READINESS/02-TLS-CONFIG-CHECKLIST.md` | `DB_SSLMODE=verify-full` 要求、生产 fail-closed、CA/主机名/证书链、明文拒绝、轮换、错误码 | NOT_VERIFIED |
| 03 | `PRODUCTION-READINESS/03-BACKUP-PITR-CHECKLIST.md` | 自动备份、WAL/PITR、保留期、异地副本、加密、恢复权限 | NOT_VERIFIED / NOT_RUN |
| 04 | `PRODUCTION-READINESS/04-RESTORE-DRILL-CHECKLIST.md` | 隔离恢复演练、结构/账本/行数哈希校验、RPO/RTO、清理与授权边界 | NOT_RUN |
| 05 | `PRODUCTION-READINESS/05-linux-runtime-audit.sh` | Linux 只读运行态核查脚本（systemd/Node/进程/端口/env 权限/日志/磁盘/Nginx 语法/本地健康探测） | NOT_RUN（仅语法检查） |
| 06 | `PRODUCTION-READINESS/06-nginx-tls-process-checklist.md` | Nginx/HTTPS/TLS/安全头/反代/localhost 绑定/进程运行态 | NOT_VERIFIED |
| 07 | `PRODUCTION-READINESS/07-version-ledger-health-checklist.md` | 版本基线、账本 011~014 兼容、`/api/health`、`/api/health/ready`、fail-closed 与启动门禁 | NOT_VERIFIED / NOT_RUN |

## 2. 基线代码静态审查结论（只读）

### 2.1 DB TLS（生产 fail-closed）

- `server/config/dbTls.js`：支持 `require/verify-ca/verify-full`；`NODE_ENV=production` 下未配置模式或 `disable` 拒绝建池；CA 取自 `DB_SSLROOTCERT`/`DB_SSL_CA_PATH`/`DB_SSL_CA`；错误码 `DB_TLS_MODE_REQUIRED/INVALID`、`DB_SSL_CA_FILE_MISSING/UNREADABLE/EMPTY`；错误信息不含口令/CA 内容/私钥。
- `server/config/db.js`：在 `createPool` 前完成 TLS 解析；捕获错误后不回显原始配置；缺配置/禁用明文在生产启动阶段失败关闭。
- `server/scripts/lib/pg-tls-policy.cjs`：libpq/CLI 路径 TLS 策略；`disable` 仅限本机合成/回环/非 5432/`test_*` 库。
- 观察项：CLI/包装器模式列表未含 `verify-ca`；Node pg 路径支持。生产统一按 `verify-full` 落地可规避。

### 2.2 迁移链 / 账本 / 重复执行 / 失败回滚

- 账本 `public.schema_migrations(version, name, sha256, execution_ms, applied_at)`；SHA256 登记、advisory xact lock、单迁移事务。
- 已应用版本跳过（幂等）；已应用版本哈希不一致拒绝执行；版本范围前存在未应用迁移拒绝跳序；清单与磁盘不一致 fail-closed。
- 失败回滚：当前迁移事务 `ROLLBACK`，错误附带版本/名称/耗时；011/012/013/014 无 down 文件，生产包装器禁止 `--down`/`--rollback`/`--to`，不自动 DROP。
- 生产包装器前置：备份新鲜度校验、身份/口令/TLS 校验；结构回退须人工评审 + 备份恢复演练 + 单独授权。
- 静态/迁移相关单元测试通过（见第 3 节）；生产库账本与结构一致性 **NOT_VERIFIED**。

### 2.3 健康检查与启动门禁

- `/api/health`：匿名最小化存活字段；带 Token 才返回详情。
- `/api/health/ready`：真实 `SELECT 1`；DB 不通 503；strict（`NODE_ENV=production`）下账本 unknown/incompatible 503；200 含 ready/connected/账本兼容信息。
- 启动 `validateEnv()`：`DB_PASSWORD/JWT_SECRET/JWT_REFRESH_SECRET` 缺失/空/占位/弱默认/过短即 `process.exit(1)`；错误信息只含变量名与原因码。
- 观察项：`DATA_ENCRYPTION_KEY` 在加密工具内按需抛错，未纳入启动强制密钥清单；建议生产启动门禁复核是否提前校验。

### 2.4 部署 / 进程 / Nginx

- 原生 Node + systemd：`hse-api.service`（User=hse、Restart=always、受限特权/路径）、`hse-outbox-worker.service` 独立单元；`hse-api-readiness.service` oneshot 探针。
- 部署/回滚脚本仅切版本软链 + 重启 + 探针校验，不执行 DB down migration；前置检查 Node 版本、env 占位值、探针可用性。
- Nginx 模板：上游 `127.0.0.1:3000`，80→301，443 TLS1.2/1.3；安全头已配基础项；HSTS 注释待灰度启用；CSP 含 `unsafe-inline/unsafe-eval` 待评估收紧。

## 3. 本机可验证项实跑记录（隔离/静态）

| 序号 | 命令/动作 | 结果 | 退出码 | 证据日志 |
|---|---|---|---|---|
| 1 | `npx jest --runTestsByPath __tests__/goLive03DbTls.unit.test.js --ci`（`NODE_ENV=test`） | 1 套件 / 27 测试通过，0 失败 | 0 | `logs/01-tls-unit.log` |
| 2 | `npx jest --config jest.integration.config.js --runTestsByPath __tests__/goLive03DbTls.pg.integration.test.js --ci`（`GO_LIVE03_TLS_PG=1`，隔离 55438/55440 hostssl） | 1 套件 / 9 测试通过，0 失败 | 0 | `logs/02-tls-pg-integration.log` |
| 3 | `npx jest --runTestsByPath` 健康/账本/迁移静态/治理 6 文件 `--ci` | 6 套件 / 138 测试通过，0 失败 | 0 | `logs/03-health-ledger-migration-unit.log` |
| 4 | `node --check` 10 个关键 JS/CJS | 10/10 exit 0 | 0 | `logs/04-syntax-checks.log` |
| 5 | `bash -n` 11 个部署/备份/回滚 shell（Git Bash 5.3.9） | 11/11 exit 0 | 0 | `logs/04-syntax-checks.log` |

第 3 项套件：`w2-b-sql-migration-guard`、`targetVersion`、`build-prod-script-contract`、`goLive02Health`、`r04-t3-schema-compat-audit`、`test-governance-config`。

> 以上仅证明基线代码在本机隔离/静态环境行为符合预期；不代表生产 PG、生产证书链、生产宿主运行态已验证。

## 4. 阻断项与未验证缺口

### 4.1 阻断 / 待授权（BLOCKED / NOT_VERIFIED）

| 编号 | 事项 | 状态 | 说明 |
|---|---|---|---|
| BLK-01 | 生产 PG 只读结构/账本/连接 TLS 实测 | NOT_VERIFIED | 需只读账号在生产实例执行 `01-*.sql`；未连接生产库 |
| BLK-02 | 生产 TLS 证书链 / CA / 主机名 / 有效期 | NOT_VERIFIED | 需云控制台授权只读查看；生产证书链 NOT_VERIFIED |
| BLK-03 | 云备份 / WAL 归档 / PITR 区间 / 加密 / 异地副本 | NOT_VERIFIED | 需控制台/只读 API；旧容器备份脚本不可直接套用 TencentDB |
| BLK-04 | 隔离恢复演练与 RPO/RTO 实测 | NOT_RUN / BLOCKED | 需隔离实例、备份副本与恢复审批 |
| BLK-05 | Linux 宿主 / Nginx / systemd 运行态实测 | NOT_VERIFIED | 需授权宿主只读执行 `05-*.sh` 与探针；脚本未在 Linux 实跑 |
| BLK-06 | 生产启动门禁（缺配置 fail-closed、越权拒绝、旁路写入、考核开关、503 降级） | NOT_RUN | 需隔离环境故障注入演练 |

### 4.2 观察项（建议复核，不自行改代码）

1. `pg-tls-policy.cjs` 模式列表缺 `verify-ca`，与 Node pg 路径不完全对齐。
2. `DATA_ENCRYPTION_KEY` 未纳入启动强制密钥清单，建议生产启动前复核提前校验。
3. Nginx HSTS 未启用；CSP `unsafe-inline/unsafe-eval` 待前端构建评估后收紧。
4. `server/` 根目录存在 `tmp_*.js`、`migrate-*.js`、`prepare-dashboard-data.js` 等一次性/诊断脚本；生产发布包应清点排除，避免误入生产宿主。
5. Runbook 记 Node 24 基线，部署脚本最小主版本门槛 22；生产宿主 Node 大版本需在部署前核对。

## 5. 状态总表

| 维度 | 本机静态/隔离 | 生产运行态 |
|---|---|---|
| TLS 策略代码与隔离握手 | PASS（27 + 9 测试） | NOT_VERIFIED |
| 账本/迁移/健康代码 | PASS（138 测试） | NOT_VERIFIED |
| 脚本语法 | PASS（node --check 10，bash -n 11） | NOT_RUN |
| 备份/PITR/恢复演练 | NOT_RUN | NOT_VERIFIED / BLOCKED |
| Nginx/进程/宿主运行态 | 静态审查完成 | NOT_VERIFIED |

## 6. 边界与后续

- 后续生产核查回填：实测命令、时间、结果、证据位置；未执行项保持 `NOT_RUN`，不得引用旧结果冒充本轮验证。
- 交付包由主执行线统一集成打包上传；本目录不改动其他任务文件。
