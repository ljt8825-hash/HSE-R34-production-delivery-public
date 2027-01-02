# RESULT · 任务 F（生产发布前风险与部署准备）结果回执

> 任务：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F
> 基线：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（Round 03 最终候选）
> 工作树：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-f` · 分支 `fix/ac-01-f-readiness` · Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39` · Parent `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d` · `git status --short` 干净
> 结论时间：2027-01-02（Asia/Shanghai）

## 1. 总体结论

**PASS_WITH_GAPS**

- 本机静态审查与隔离/单元测试通过，未发现阻断发布准备的代码缺陷；生产侧核查项因无生产访问授权/未连接生产环境，全部标注 `NOT_RUN / NOT_VERIFIED`，**不得据此判定生产就绪（PRODUCTION_READY）**。
- 代码侧可复用的只读核查 SQL、清单、Linux 只读脚本已按基线整理到 `PRODUCTION-READINESS/`。
- 未修改源码/工作树，未连接/修改生产服务器或生产 PG，未部署/重启/切流，未 push 或上传公共仓库。

## 2. 实跑命令 / 退出码 / 通过失败数

| # | 环境 | 命令（在 `worktrees/wt-f/server` 下） | 套件 | 测试 | 失败 | 退出码 | 日志 |
|---|---|---|---|---|---|---|---|
| 1 | 本机 Node 22.23.2 / Jest | `NODE_ENV=test npx jest --runTestsByPath __tests__/goLive03DbTls.unit.test.js --ci` | 1 | 27 | 0 | 0 | `logs/01-tls-unit.log` |
| 2 | 隔离 PG（55438/55440 hostssl）/ Jest 集成 | `GO_LIVE03_TLS_PG=1 ALLOW_INTEGRATION_TESTS=true DB_NAME=test_gl_accel03_probe DB_HOST=127.0.0.1 DB_PORT=55437 npx jest --config jest.integration.config.js --runTestsByPath __tests__/goLive03DbTls.pg.integration.test.js --ci` | 1 | 9 | 0 | 0 | `logs/02-tls-pg-integration.log` |
| 3 | 本机 Node 22.23.2 / Jest | `NODE_ENV=test npx jest --runTestsByPath <6 个健康/账本/迁移/治理单测> --ci` | 6 | 138 | 0 | 0 | `logs/03-health-ledger-migration-unit.log` |
| 4 | 本机 Node 22.23.2 | `node --check` 10 个关键 JS/CJS | — | 10/10 | — | 0 | `logs/04-syntax-checks.log` |
| 5 | Git Bash 5.3.9(1) | `bash -n` 11 个部署/备份/回滚 shell | — | 11/11 | — | 0 | `logs/04-syntax-checks.log` |

第 3 项套件：`w2-b-sql-migration-guard.unit`、`targetVersion.unit`、`build-prod-script-contract.unit`、`goLive02Health.unit`、`r04-t3-schema-compat-audit.unit`、`test-governance-config.unit`。

本机环境补充：WSL 无发行版（`system32\bash.exe` 为桩，不可用）；语法检查使用 `C:\Program Files\Git\bin\bash.exe`。本机 PG 集群 55437/55438/55440 仅做只读/隔离连接，未重启、未杀进程。

## 3. 产出文件（绝对路径）

- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\RESULT.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\01-tencent-pg-readonly-audit.sql`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\02-TLS-CONFIG-CHECKLIST.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\03-BACKUP-PITR-CHECKLIST.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\04-RESTORE-DRILL-CHECKLIST.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\05-linux-runtime-audit.sh`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\06-nginx-tls-process-checklist.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\07-version-ledger-health-checklist.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\README.md`
- `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\PRODUCTION-READINESS\evidence\production-readiness-manifest.json`
- 日志：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\f\logs\01-tls-unit.log`、`02-tls-pg-integration.log`、`03-health-ledger-migration-unit.log`、`04-syntax-checks.log`

## 4. 所有 NOT_RUN / NOT_VERIFIED 项及原因

| 编号 | 项目 | 状态 | 原因/前置条件 |
|---|---|---|---|
| N-01 | 生产 PG 结构/账本/SSL/角色/归档只读核查（SQL 01） | NOT_RUN / NOT_VERIFIED | 未获生产库只读账号，未连接生产 PG；SQL 未在生产执行 |
| N-02 | 生产 `DB_SSLMODE`、CA 路径、证书链、主机名、有效期 | NOT_VERIFIED | 需云控制台授权只读查看；生产证书链 NOT_VERIFIED |
| N-03 | 自动备份开关/频率/保留期/加密/异地副本 | NOT_VERIFIED | 需控制台/只读 API；本轮未登录云控制台 |
| N-04 | WAL 归档区间、PITR 可恢复点、复制槽/归档统计 | NOT_VERIFIED | 同上；未读 `pg_stat_archiver`/`pg_replication_slots` |
| N-05 | 隔离恢复演练（恢复、结构/账本/行数指纹比对） | NOT_RUN / BLOCKED | 无隔离实例与备份副本；恢复操作需审批 |
| N-06 | RPO/RTO 实测 | NOT_RUN | 目标值待业务确认，且需演练环境 |
| N-07 | Linux 宿主 systemd/Node/进程/端口/日志/磁盘实测 | NOT_VERIFIED | 需授权宿主执行 `05-*.sh`；脚本仅做 `bash -n`，未在 Linux 实跑 |
| N-08 | Nginx 进程态、配置语法实测、安全头/TLS 响应头、Cookie 属性 | NOT_VERIFIED | 需授权宿主只读核查；未探测生产域名 |
| N-09 | 生产启动门禁实测（缺配置 fail-closed、越权拒绝、旁路写入、考核开关、503 降级） | NOT_RUN | 需隔离环境故障注入与权限用例演练 |
| N-10 | 生产前后端版本一致性、构建产物哈希追溯 | NOT_VERIFIED | 发布包尚未打包；以主执行线构建记录为准 |
| N-11 | 历史库采纳门禁、空库重复装配演练 | NOT_RUN | 需隔离空库环境 |
| N-12 | 生产宿主 Node 大版本、运行账号、开机自启/自动拉起实测 | NOT_VERIFIED | 未接触生产宿主；本机 Node 22.23.2 不代表生产 |
| N-13 | 真实飞书/微信/COS/Cloudflare 联调 | NOT_RUN / EXTERNAL_BLOCKED | 未获授权；仅有 Mock/契约与隔离 PG 验证（沿用上轮阻断口径） |

## 5. 发现的问题与建议处理（只读记录，未改代码）

1. **TLS 模式覆盖不一致**：`server/scripts/lib/pg-tls-policy.cjs` 有效模式仅 `require/verify-full/disable`，未含 `verify-ca`；Node pg 路径（`dbTls.js`）支持 `verify-ca`。建议对齐模式列表，或明确生产统一 `verify-full`。
2. **`DATA_ENCRYPTION_KEY` 未纳入启动强制密钥清单**：`productionEnvGuard.js` 强制项为 `DB_PASSWORD/JWT_SECRET/JWT_REFRESH_SECRET`；加密工具按需抛错。建议在生产启动门禁中提前校验 `DATA_ENCRYPTION_KEY`，避免首条加密写入才失败。
3. **Nginx 安全头灰度项**：HSTS 模板注释未启用；CSP 含 `unsafe-inline/unsafe-eval`。建议前端构建确认无依赖后收紧，并先以短 `max-age` 灰度 HSTS。
4. **一次性/诊断脚本清点**：`server/` 根目录存在 `tmp_*.js`、`migrate-*.js`、`prepare-dashboard-data.js` 等；发布打包时应清点排除，避免进入生产宿主。
5. **备份脚本目标差异**：`deploy/backup-db.sh` 面向 Docker 容器 `hse-db`；生产目标为腾讯云 PG，备份须以云平台能力为准，旧脚本不可直接套用。
6. **Node 版本口径**：Runbook 记 Node 24，部署脚本最小主版本门槛 22；部署前需核对生产宿主 Node 大版本。

## 6. 未完成事项与边界

- 未运行全量 Jest 套件（本轮仅按任务范围运行 TLS、健康/账本/迁移/治理相关单测）；全量回归结果以主执行线为准。
- 未执行任何生产写操作、迁移、备份下载、恢复或服务重启。
- 未修改 main / PR #7、未 push、未上传公共仓库；其他任务目录与源码保持原样。
