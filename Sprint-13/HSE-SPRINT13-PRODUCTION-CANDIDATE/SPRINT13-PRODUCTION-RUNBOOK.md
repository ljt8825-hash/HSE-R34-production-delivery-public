# Sprint-13 WP-F「正式发布运行态与恢复能力准备」— 正式发布运行手册（Runbook）

> 项目：宁津城乡环卫与市政园林 HSE 安全管理系统
> Sprint：Sprint-13 WP-F-GATES（正式发布运行态与恢复能力准备）
> 基线：分支 `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`）；本分支 `sprint13/wp-f-gates`。
> 提交：`sprint13/wp-f-gates` commit `711686057e9efb1154aee45abe7fe65dec42b699`（仅含 Sprint-13 隔离门禁脚本，未 push、未合并）。
> 生成时间：2026-12-29（Asia/Shanghai）
> 配套报告：`SPRINT13-BACKUP-RESTORE-READINESS.md`、`SPRINT13-PRODUCTION-CONFIG-AUDIT.md`
> 证据目录：`F:\hse-sprint13\evidence\wp-f-gates\`；日志：`F:\hse-sprint13\logs\`

## 0. 边界与状态约定（务必先读）

- 本阶段**本机无生产服务器访问授权**；未连接、未读取、未修改任何腾讯云/生产主机/生产 PostgreSQL（5432）/生产 Nginx/Cloudflare/COS。
- 本手册所有「生产事实」均来自**仓库代码、部署脚本、既有 Sprint 报告与隔离环境实测**，并逐项标注**已实证**或**未实证（需生产只读授权）**。凡未实证项一律不得当作生产现状，也不得在未授权前提下执行。
- 状态词表：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED`。未执行的 Compose、PITR、APM、线上 Nginx/Cloudflare 核查一律记 `NOT_RUN`/`EXTERNAL_BLOCKED`，**不计 PASS**。
- 本手册为预案与操作清单；生产执行须经发布决策人书面授权。禁止在未授权情况下做 DDL、部署、重启、停止、切流、密钥轮换或生产库操作。

## 1. 正式服务器运行态核查（仓库/既有证据可查部分）

### 1.1 核查方法与范围

只读核查对象：仓库 `deploy/`、`server/`、`ecosystem.config.js`、`nginx/`、`grid-mobile-cloudflare/` 内的部署配置与脚本，以及 Sprint-11/12 既有交付报告。未对任何线上环境发起连接探测。

### 1.2 已实证（仓库/脚本/隔离环境可证实）

| 项 | 仓库证据 | 结论（已实证） |
| --- | --- | --- |
| 后端技术栈 | `server/app.js`、`server/config/db.js`（Node 22 + Express + pg 连接池） | 后端为原生 Node + Express，PG 为业务数据底座 |
| 进程管理候选 A：PM2 | `ecosystem.config.js`（根）、`server/ecosystem.config.js` | 仓库内存在 PM2 进程配置；**未在本机/生产实测 PM2 守护** |
| 进程管理候选 B：Docker Compose | `deploy/docker-compose.production.yml`（hse-frontend / backend / outbox-worker / db / backup） | 仓库内存在 Compose 编排；本机无 Docker，Compose 运行态 `NOT_RUN`（见 §1.4） |
| 历史 Windows 守护脚本 | `server/scripts/prod-launch.cjs`（Windows Service `LocalSystem` 启动器，`require(app.js)` 同进程）、`server/scripts/prod-rollback.md`（任务计划程序/服务回滚预案） | 仓库内存在一套历史 Windows 原生守护与回滚预案；其指向 `G:\hse-dashboard\server`、历史端口 5876，**是否仍在线上运行未实证** |
| Nginx 配置 | `deploy/nginx.conf`、`deploy/nginx/hse.conf`、`nginx/conf.d/hse.conf`、`security/hardening/nginx-hardening.conf`、`安全看板vben/scripts/deploy/nginx.conf` | 仓库内存在 Nginx 反代/静态配置；**线上 Nginx 实际启用版本、监听端口、TLS、与后端端口一致性未实证** |
| Cloudflare 边缘 | `grid-mobile-cloudflare/worker/wrangler.toml`、`pages/functions/`、`worker/index.js` | 存在 Cloudflare Pages/Worker 边缘层（历史 H5/WPS-飞书通道）；线上 Worker 版本、Secret 注入、域名与回源配置**未实证** |
| 备份脚本（仓库内） | `server/scripts/backup.sh`、`server/scripts/restore.sh`、`deploy/backup-db.sh`、`deploy/cron-backup.sh`、`scripts/backup_pg.ps1` | 存在备份/恢复脚本；能力缺口见 `SPRINT13-BACKUP-RESTORE-READINESS.md` |
| 秘密校验守卫 | `server/utils/productionEnvGuard.js`、`server/utils/validateEnv.js` | 启动前对缺失/空/占位/弱默认/过短/不一致秘密 fail-closed；隔离自测 24 断言全过（见 §5） |
| 隔离发布/回滚/失败关闭 | `deploy/tests/sprint11/app-release-launch.cjs`、`app-health-probe.cjs`、`db-fingerprint.cjs`、`db-compare.cjs` | Sprint-13 在隔离 PG `127.0.0.1:55432` + Express `15835` 重跑通过（见 §5） |

### 1.3 未实证（需生产只读授权，本阶段不得推断）

| 项 | 现状 | 需要的只读核查手段（授权后） |
| --- | --- | --- |
| 生产主机 OS / 主机名 / CPU / 内存 / 磁盘 | 未实证 | 只读 `uname -a` / `systeminfo`、`df -h`、`free -h` |
| 生产后端进程与进程管理器 | 未实证（PM2 / systemd / Windows 服务 / 任务计划 / Compose 哪一种实际在跑） | 只读 `ps -ef`、`pm2 list`、`systemctl status`、`sc query`、`docker ps` |
| 生产后端监听端口与绑定地址 | 未实证（仓库历史出现 3000、5876 等多个口径；隔离用 15835） | 只读 `ss -ltnp` / `netstat -ano` 对照 PID 身份 |
| 生产环境变量来源（`.env` / 环境变量 / 配置中心 / Secret 管理器） | 未实证；未读取任何生产真实秘密 | 只读核对进程环境与配置文件路径（**不导出秘密明文**） |
| 生产 PG 实例、端口、库名、账号权限、连接池参数 | 未实证（禁止连接 5432/腾讯云） | 授权后只读 `pg_settings`、角色权限、连接数；不做写操作 |
| 线上 Nginx 实际启用配置、TLS 证书、上游地址、限流/安全头 | 未实证 | 只读 `nginx -T` 与证书有效期 |
| Cloudflare 线上 Worker 版本、Secret、回源域名、CORS 白名单 | 未实证 | `wrangler deployments list`、只读 `wrangler secret list`（不读值） |
| COS 桶最小权限、防盗链、预签名 TTL、服务端加密 | 未实证 | 只读桶策略/ACL/密钥策略；见配置审计报告 §7 |
| 线上 Outbox 在途续传、硬停机、调度器在线表现 | 未实证（隔离未覆盖） | 授权后只读 Outbox 待发队列与 Worker 日志 |
| APM/日志/告警在线挂接 | 未实证（仓库有 OTel 配置与 Sentry 客户端代码，未挂线上） | 只读采集器/Agent 状态与告警规则 |

### 1.4 编排形态结论

- **原生 Node（Express + pg 连接池）为正式候选**：隔离环境按原生 Node 方式完成发布、坏版本拒绝、回滚、重启一致性与失败关闭门禁（§5）。
- **Docker Compose 为备选编排**：本机无 Docker（`docker`/`docker-compose` 均 `NOT_INSTALLED`），Compose 启动/停止/回滚/健康检查 **NOT_RUN / EXTERNAL_BLOCKED**，不得记 PASS。
- 历史 Windows 服务/任务计划脚本仅作参考预案；是否替代原生 Node 或 Compose，需生产只读核查后由决策人裁定。

## 2. 发布前检查清单（Pre-flight）

> 以下为文档级清单；生产执行须授权。每项给出判据与责任角色（角色定义见 §6）。

### 2.1 配置与秘密
- [ ] 生产 `.env`（或等效秘密注入）存在且经 `productionEnvGuard.js` 校验通过：`JWT_SECRET`、`JWT_REFRESH_SECRET`、`DB_PASSWORD` 已设置、非空、非占位、非弱默认、长度达标，且 `DB_PASSWORD` 与 PG 实际账号一致。**负责人：后端运维；验收：守卫退出码 0，无秘密明文落日志。**
- [ ] 非敏感开关（`OUTBOX_ENABLED`、`FEISHU_SYNC_ENABLED`、`WPS_GRID_SYNC`、`ATTACHMENT_STORAGE`、`AI_PROVIDER`、`CORS_ORIGIN` 等）与本发布目标一致。
- [ ] 未把任何真实秘密写入 Git、镜像层、前端 bundle、日志或本手册。
- [ ] 数据库地址/端口/库名/账号与 §4 首批发布资源表一致；禁止指向 5432 生产基线以外的未知实例。

### 2.2 备份与数据基线
- [ ] 发布前已完成一次全量备份并落盘、校验（`pg_restore --list` / gzip 完整性），记录文件大小与 SHA256。详见备份报告 §3。
- [ ] 记录发布前数据基线：关键表行数、表数量、`schema_migrations` 版本号，供发布后比对。
- [ ] 恢复前快照（可回滚到发布前状态）已生成并可定位。

### 2.3 权限与网络
- [ ] 后端进程运行账号为最小权限，不以 root/LocalSystem 直连之外的特权身份运行；目录（上传、日志、临时）权限受限。
- [ ] 出网/入网白名单明确：仅必要上游（PG、COS、飞书/WPS 只读展示通道）可达；管理端口不对公网暴露。
- [ ] Nginx/反向代理与后端端口、协议（HTTP/HTTPS）一致；TLS 证书未过期。

### 2.4 健康检查与观测
- [ ] 健康探针可用：`GET /api/health` 返回 200 且 `status=ok`（隔离实测见 §5.3）。
- [ ] 日志为结构化 JSON、带 `requestId`；错误堆栈与敏感字段已脱敏（配置审计报告 §5）。
- [ ] 告警通道已验证（后端不可用、健康检查失败、备份失败、错误率/延迟上升）。**线上告警实际挂接：未实证。**

## 3. 原生 Node 发布流程（正式候选路径）

> 本节为标准操作预案；隔离环境已按等价链路验证（§5）。生产命令以实际主机 OS/进程管理器为准。

### 3.1 发布步骤

1. **冻结变更**：发布窗口内停止非必要变更，通知相关角色。
2. **前置备份**：按备份报告执行全量备份并校验，留存基线指纹。
3. **拉取代码/制品**：在发布目录检出本发布对应的提交（记录 commit SHA）；安装依赖（锁文件一致）。
4. **配置注入**：写入/挂载生产环境变量与秘密（不入库、不进镜像层）。
5. **执行迁移**：在受控环境运行 DB 迁移 up；核对 `schema_migrations` 版本与业务表结构。迁移 down 仅在补偿模式受控下使用（隔离见 §5.4）。
6. **启动后端**：按选定进程管理器（PM2 / systemd / Windows 服务或任务计划，见 §1.2）拉起后端；记录 PID、监听端口、启动时间。
7. **健康检查**：`GET /api/health` 连续 3 次（间隔 10s）返回 200；抽查登录、隐患列表、附件元数据等只读链路。
8. **发布后比对**：数据指纹与发布前基线一致（表数量、行数、关键表）；Outbox 无异常堆积。
9. **观察窗口**：观察错误率、延迟、日志、告警；无异常后关闭发布单。

### 3.2 健康检查判据

| 探针 | 期望 | 失败动作 |
| --- | --- | --- |
| `GET /api/health` | HTTP 200，`data.status=ok`，`environment` 与目标环境一致 | 连续失败即进入回滚预案 |
| 进程身份 | PID 与监听端口、启动账号一致 | 人工核验 PID 身份，禁止盲杀 |
| 数据基线 | 表数量/关键表行数与发布前指纹一致 | 不一致则暂停观察并核查 |

### 3.3 失败回滚（原生 Node）

1. **停止看护/自动拉起**：先停 PM2 看门、systemd 自动重启或任务计划，防止回滚期间被自动拉起（历史预案见 `server/scripts/prod-rollback.md`）。
2. **停止当前版本**：停掉当前 release 进程，确认监听端口释放（`ss -ltnp` / `netstat -ano` 无残留 PID；核验身份后再处置）。
3. **回退制品/配置**：切回上一稳定版本代码/制品与对应配置；如本次含迁移，按回滚决策评估是否逆向迁移（默认不做破坏性 down，见 §5.4）。
4. **重启上一稳定版本**：拉起 release-a，记录新 PID 与端口。
5. **健康复核**：`/api/health` 200；只读链路抽查通过。
6. **数据复核**：必要时用发布前备份/指纹比对；若数据被破坏，转入数据恢复流程（备份报告 §6）。
7. **记录与上报**：记录回滚时间、原因、版本、PID、健康结果，提交发布决策人。

> 隔离实测：release-a 健康 200 → 坏 release-b（不存在库）进程身份校验失败退出、不监听 → 坏 release-badport（55999 拒绝连接）失败关闭 → 回滚 release-a 健康 200 → 重启后指纹与基线 identical（§5.3、§5.5）。

### 3.4 数据恢复步骤

1. 判定数据丢失/损坏范围，确定恢复点（最近全量备份 + 是否需要 WAL/PITR；PITR 可行性见备份报告 §4）。
2. **优先恢复到隔离/备用库**做完整性验证，不直接覆盖生产。
3. 校验恢复库表数量、行数、关键表与指纹；通过后再按决策流程切回生产。
4. 恢复前对目标库再留一份快照，便于二次回退。
5. 恢复后重跑健康检查与只读链路抽查，记录 RTO/RPO 实际值。

## 4. 首批发布资源（占位，未实证项以授权后核查为准）

> 下表中的具体主机名/IP/库名/端口/桶名在生产只读核查前**不得填实**；标注「待核查」的均为未实证项。

| 资源 | 规划值 | 状态 | 备注 |
| --- | --- | --- | --- |
| 后端主机 | 待核查（OS / 规格 / 磁盘） | 未实证 | 需生产只读授权 |
| 后端进程管理器 | 原生 Node + PM2（候选）；Compose 备选 NOT_RUN | 待裁定 | 历史 Windows 服务脚本参考 |
| 后端监听端口 | 待核查（仓库历史口径 3000 / 5876；隔离 15835） | 未实证 | 以线上实际监听为准 |
| PostgreSQL 实例 | 待核查（主机/端口/库名/账号/连接池） | 未实证 | 禁止连接 5432/腾讯云；PG 为唯一正式业务数据底座 |
| 附件存储 COS | 桶名/区域/最小权限/预签名 TTL/防盗链 待核查 | 未实证 | PG 存元数据与业务关联，COS 存对象 |
| 边缘层（Cloudflare/Worker） | 线上版本/Secret/回源域名待核查 | 未实证 | 历史 H5/WPS-飞书通道 |
| 备份存放 | 本地 + 异地/对象存储（策略见备份报告） | 未实证 | 加密与保留策略待落地 |
| 日志/观测 | 采集器、APM、告警通道待核查 | 未实证 | 仓库有 OTel/Sentry 代码，线上未挂接 |

### 4.1 人员角色（职责划分，具体责任人由项目组织确认）

| 角色 | 职责 |
| --- | --- |
| 发布决策人（Owner） | 批准发布窗口、回滚决策、例外放行；对是否上线负最终责任 |
| 后端运维 | 执行配置注入、启动/停止、迁移、健康检查、回滚操作 |
| DBA / 数据库管理员 | 备份、恢复、PITR 评估、数据库基线与权限核查 |
| 安环/业务代表 | 确认发布窗口与业务影响，验收关键业务链路 |
| 安全/合规 | 秘密、最小权限、脱敏、告警与审计核查 |

### 4.2 时间窗口与回退条件（规划）

- **建议窗口**：业务低峰期（夜间或周末），避开保洁/巡查作业高峰；具体时段由业务代表确认。
- **回退触发条件（任一满足即回退）**：
  - `/api/health` 连续 3 次失败或非 200；
  - 登录/隐患/附件等关键只读链路不可用；
  - 数据指纹与基线不一致（表数量/关键行数漂移）；
  - 出现未预期错误激增、告警触发、进程反复重启或端口双监听；
  - 迁移未按预期生效或补偿模式报错。
- **回退决策人**：发布决策人；后端运维执行，DBA 配合数据复核。

## 5. Sprint-13 隔离门禁重跑结果摘要

> 隔离环境：PG `127.0.0.1:55432`（PG17.10，trust），Express `127.0.0.1:15835`；库前缀 `test_hse_sprint13_`；模板 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（166 表 / 553 行）。未触碰其他 WP 的库与 Sprint-08..12 证据。

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| 基线恢复（dump → `test_hse_sprint13_gate`） | PASS：166 表 / 553 行；关键表 users=3、hazards=1、departments=0、biz_attachments=0 | `db/fingerprint-gate.json`、`db/key-tables-test_hse_sprint13_gate.txt` |
| 全量备份（pg_dump custom） | PASS：`test_hse_sprint13_gate.dump` 1,053,812 字节；SHA256 `EFB66AA863A47440960AD56B42B540C4892ADB125AA04AE0F8A71CEDB00220E8`；`pg_restore --list` 可解析 | `db/test_hse_sprint13_gate.dump`、`db/03-pgdump-gate.sha256`、`db/04-pgrestore-list.txt` |
| 备份 → 恢复逐表比对 | PASS：`test_hse_sprint13_restore` 与基线 identical（无 onlyInSource/Target、无 rowDiff/checksumDiff） | `db/fingerprint-restore.json`、`db/06-compare-gate-restore.json` |
| 指纹自测（去 ctid 稳定排序） | PASS：A（ctid 变化后指纹稳定）、B（dump/restore 一致）、C（内容变化可检出）全过；618 行种子，600 行宽表基线校验 | `fp/fp-self-test.json`、`fp/` 目录 |
| 迁移 up 幂等 | PASS：已达基线版本，重复 up 结果为空、退出 0 | `logs/07b-up-idempotent.stdout.log` |
| 迁移 down-010 补偿模式 | PASS（失败关闭）：补偿模式报错退出 1，未执行破坏性回滚；迁移后状态保留 | `logs/07-migration-roundtrip.stdout.log` |
| 迁移负向守卫（生产库名） | PASS：库名 `safety_dashboard` 在 DDL 前拒绝 | `logs/08-negative-prod-dbname.log` |
| 迁移负向守卫（5432 端口） | PASS：指向 5432 在连接前拒绝 | `logs/09-negative-port-5432.log` |
| 空库 bootstrap | FAIL/已知缺口：空库 up 依赖 `public.users` 不存在，退出 1；空库初始化未支持 | `logs/07a-runner-up-empty.log` |
| 原生 Node release-a 健康 | PASS：HTTP 200，`status=ok`，`environment=test` | `app/release-a.health.json`、`app/release-a.stdout.log` |
| 坏 release-b（不存在库） | PASS（失败关闭）：身份校验失败退出，未监听 | `app/release-b.stderr.log`、`app/release-b.stdout.log` |
| 坏 release-badport（55999） | PASS（失败关闭）：`ECONNREFUSED` 退出，未监听 | `app/release-badport.stderr.log` |
| 回滚 release-a 健康 | PASS：HTTP 200；回滚后指纹与基线 identical | `app/release-a-rollback.health.json`、`db/10-compare-gate-rollback.json` |
| 重启一致性 | PASS：再次重启后健康 200，指纹与基线 identical | `app/release-a-restart.health.json`、`db/11-compare-gate-restart.json` |
| 秘密注入/COS 守卫 | PASS：24 断言全过（缺失/空/占位/弱默认/过短/不一致拒绝；COS 缺凭证拒绝、路径穿越拒绝、TTL 钳制 600、秘密脱敏、生产禁用 mock、授权头不含 secretKey） | `app/config-secret-cos.json` |
| Compose 编排 | NOT_RUN / EXTERNAL_BLOCKED：本机无 Docker，未启动/停止/回滚 Compose 栈 | 本机核查记录 |
| PITR / WAL 归档 | NOT_RUN：未配置 WAL 归档，未做时间点恢复演练 | 备份报告 §4 |
| APM / 线上 Nginx / Cloudflare / COS 最小权限 | 未实证（见 §1.3） | — |

## 6. Gaps 与阻断项（本阶段未闭环）

1. **Compose 运行态未验证**（NOT_RUN/EXTERNAL_BLOCKED）：无 Docker；编排可用性、健康检查、Compose 回滚未实测。
2. **空库 bootstrap 未支持**：迁移从空库起缺 `public.users` 依赖；全新环境初始化流程未打通。
3. **生产运行态未实证**：主机、进程管理器、端口、环境变量来源、Nginx/Cloudflare/COS 线上状态均需只读授权后核查。
4. **PITR/WAL 归档未配置、未演练**；在线 pg_dump 生产表现未测。
5. **Outbox 在途续传、硬停机、调度器在线表现**隔离未覆盖。
6. **APM/告警/线上日志挂接**未实证；OTel/Sentry 仅代码存在。
7. **备份加密、异地存放、恢复演练**尚未落地（备份报告 §3）。
8. **历史 Windows 服务/任务计划预案**与当前原生 Node/Compose 候选的关系待裁定。

> 结论：隔离门禁原生 Node 路径 `PASS_WITH_GAPS`；生产上线准入仍为 `BLOCKED / NOT_READY`，待上述缺口闭环与生产只读核查、外部审批后再评估。代码通过、报告完成或分支合并均不等于生产 READY。
