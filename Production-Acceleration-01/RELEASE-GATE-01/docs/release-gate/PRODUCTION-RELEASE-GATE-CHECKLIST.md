# 正式生产发布门禁清单（HSE-RELEASE-GATE-01 / 任务 E）

- 基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- 判定规则：P0 = 数据丢失、权限绕过、系统不可恢复等重大风险；P1 = 生产发布必须完成的技术或外部验证；P2 = 发布后可受控处理但必须明确责任与期限。
- **不得为通过率降低标准；不得把本机测试通过写成生产 READY。**
- 当前门禁总判定：**`PRODUCTION_NOT_READY`；不具备进入正式生产发布审批（`RELEASE_APPROVAL_ELIGIBLE`）的条件。**

## 1. P0（重大风险，生产发布硬阻断）

| 编号 | 阻断项 | 当前状态 | 证据 | 阻断发布 | 最小解决方案 | 本机可完成 | 需用户单独授权 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P0-1 | 生产迁移执行链未闭环：当前迁移执行器拒绝生产库；旧初始化脚本不是候选正式基线；006/009/013 含表重写/回填，无生产备份前置/锁窗/回滚运行态 | **NOT_RUN / BLOCKED** | `server/db/migrations/run-migrations.cjs:38-45` 强制 `test_*` 且非 5432；`scripts/init-db.sh:80-87,125` 仅 5 个旧 SQL + 默认弱口令提示；`deploy/docker-compose.production.yml:204` 用旧 `scripts/import_schema.sql`；`006:61-83`、`009`、`013` 重写/回填；无生产迁移演练/回滚证据 | **是** | 新增显式授权的生产迁移包装器（复用同一迁移账本/SHA/单事务/advisory lock，强门禁 expected DB/host + `ALLOW_PRODUCTION_MIGRATION=1` + 备份校验）；先在**生产克隆/预发**演练 20 个正式迁移与重复幂等、历史 JSONB 边界、回滚，再经审批窗口执行生产；不改测试守卫、不使用旧 init 脚本 | 代码/脚本：**部分可**（可设计本地验证隔离库）；生产执行/克隆演练：**否** | **是**（生产读取/克隆/迁移执行/维护窗口） |
| P0-2 | 生产备份/恢复与系统可恢复性未验证：备份脚本绑定 Docker 本地 `hse-db`，无腾讯云 PG 备份/PITR/恢复演练证据 | **NOT_VERIFIED** | `deploy/backup-db.sh:37-44,88-107,137-148` 硬编码 `docker exec hse-db`；`deploy/docker-compose.production.yml:222-258` backup 仅针对 compose `hse-db`；无云备份策略/PITR/恢复演练原始证据 | **是** | 核实腾讯云 PG 自动备份/PITR 保留与最近可恢复点；新增宿主机/独立节点 `pg_dump`（匹配主版本客户端）→ `pg_restore --list` 校验 → 加密异地存储 → 定期恢复演练；记录 RTO/RPO 与最近恢复时间；恢复演练只在隔离实例 | 备份/恢复脚本：**部分可**；云备份/PITR/实际恢复演练：**否** | **是**（云控制台/生产备份账号/隔离恢复环境） |
| P0-3 | 旧 H5/飞书主台账历史数据向 PG 迁移与对账未完成端到端验证；旧小程序 `/api/mobile/*` 页面调用未完成迁移；若切换/停用旧入口存在历史数据未入 PG 或业务中断风险 | **NOT_DONE** | `deploy/PRODUCTION_READINESS_RUNBOOK.md` 第 7 节明确列首发阻断：小程序旧 `/api/mobile/*` 未迁完、H5/飞书历史数据迁移对账未完成端到端验证；`docs/191副/project_memory.md:207,210` 与 `2026-10-11_H5飞书主台账与PostgreSQL无自动同步链路风险.md` 记录旧 H5 只写飞书、旧 Worker 不连 PG、无自动同步 | **是（完整切流/停旧入口时）** | 首发阶段**不得切换/停用旧 H5 与旧小程序入口，不得删除旧数据**；保留旧链路只读/原运行模式；另立迁移与对账专项：先完成只读盘点、映射、幂等迁移、行数/SHA/抽样对账、回滚方案与业务签字；小程序逐页迁移到 Express `/api/mobile/v1/*` 并验收后才可切流 | 盘点/对账脚本设计：**部分可**；真实数据迁移/小程序联调/业务签字：**否** | **是**（生产/旧系统数据访问、旧入口变更、切流） |
| P0-4 | 现有 Docker Compose 生产路径直接部署会造成数据分叉/误连本地新库：`x-backend-env` 硬编码 `DB_HOST: hse-db`，启动本地 `postgres:17-alpine` 且用旧 `scripts/import_schema.sql` 初始化，违背腾讯云 PostgreSQL 单权威架构 | **CODE_REVIEW_FINDING（路径级阻断，禁止按现状使用）** | `deploy/docker-compose.production.yml:38-52`（`DB_HOST: hse-db`、`DB_PORT: "5432"`）、`:184-220`（本地 `hse-db` + `import_schema.sql`）；`.env.production` 外部 DB 配置会被 `environment` 覆盖 | **是（若选择 Docker 路径）** | **禁止按现状使用该 compose 部署腾讯云生产**；采用原生 Node 方案 A（§3 报告）；若坚持 Docker，必须删除/禁用 `hse-db`、移除 `DB_HOST: hse-db` 硬编码改外部腾讯云 PG、改用经审批的生产迁移与外部备份，并在预发重新验证 | 方案/代码修改：**可**；实际部署/切换路径：**否** | **是**（部署路径决策、生产配置变更） |

## 2. P1（生产发布必须完成的技术或外部验证）

| 编号 | 阻断项 | 当前状态 | 证据 | 阻断发布 | 最小解决方案 | 本机可完成 | 需用户单独授权 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1-1 | 生产 PostgreSQL 实际版本/扩展/权限/Schema 只读基线缺失；不能确认是否满足当前候选最低 PG16+，也不能确认 `pgcrypto` 与迁移角色权限 | **EXTERNAL_BLOCKED / NOT_CONFIRMED** | 候选 `006_r04_dual_deploy_audit_table.sql:69`、`sql/unified_schema.sql:708` 使用 `pg_input_is_valid`（PG16+）；历史 2026-10-01 归档与 `project_memory.md:174` 记录 PG17.10，但旧文档写 PG15，无实时只读结果；本机 PG17.10 不能代替 | **是** | 用授权只读账号执行 `PG-VERSION-COMPATIBILITY-REPORT.md` §5 的 `SHOW server_version/server_version_num`、`pg_proc`、`pg_extension/pg_available_extensions(pgcrypto)`、角色权限、关键对象与数据类型、`schema_migrations` 查询；若 `<16` 则按 §4 先做最小兼容补丁并在目标等价版本验证；若 ≥16 继续检查扩展/权限/Schema | 只读 SQL 清单：已提供；本机模拟：**部分**；生产实时只读查询：**否** | **是**（生产只读连接/账号授权） |
| P1-2 | 未在生产克隆/预发环境完成 20 个正式迁移全链路、数据对账与回滚演练；正式迁移中 `006/009/013` 含表重写/回填，存在生产锁等待/耗时不确知风险 | **NOT_RUN** | Task04 只在隔离本机 PG17.10 验证；生产克隆/预发无证据；`006` 整表 `ALTER COLUMN TYPE`、`009` 列类型重写、`013` 批量回填+`SET NOT NULL`；无生产表规模/锁等待测量；无发布前回滚演练 | **是** | 从生产只读备份/克隆恢复出隔离预发库（含真实数据规模、脱敏/受控环境），按生产迁移包装器完整执行 001→014 全链；核对迁移前后关键表行数/`sys_operation_log` 原文保留/JSONB legacy_text/`schema_migrations`/重复执行幂等/Schema 指纹；记录锁等待与实际耗时；演练应用软链回滚和数据库恢复；输出由用户/Release 审批人签字 | 迁移测试方法/断言：已有隔离验证；生产克隆演练：**否** | **是**（生产备份/克隆、预发环境、生产数据访问审批） |
| P1-3 | 原生 Node 部署产物缺失：无 systemd unit；无独立 Worker 守护配置（PM2 现有配置仅 `hse-backend`，根 cluster 2 + 占位 deploy，`server/` fork/5666）；匿名 `/api/health` 不检测 DB；环境模板缺 Worker 必需项；原生备份/部署/回滚脚本缺失 | **DESIGNED_NOT_IMPLEMENTED** | `ecosystem.config.js:26-99` 与 `server/ecosystem.config.js` 均无 Worker；`server/app.js:323-369` 匿名 health 恒 200；`outboxWorkerRuntime.js:123-127`、`run-outbox-worker.cjs:50` 需 `FEISHU_CLIENT_MODULE`，`.env.production.example:21-30` 未列且 `ALLOWED_TARGETS` 注释格式错误；`deploy/scripts/worker-health-gate.sh`、`deploy/deploy.sh`、`rollback.sh` 均 Docker-only | **是（原生路径）** | 按 `NATIVE-NODE-VS-DOCKER-DEPLOYMENT-REPORT.md` §3 增加 `hse-api.service`、`hse-outbox-worker.service`、`/etc/hse/hse.env` 模板（含 Worker 变量与正确 `appToken:tableId` 示例）、DB 就绪探针（认证 `/api/health` 或专用只读 readiness）、宿主机备份/部署/回滚脚本；在预发 Ubuntu 22.04 / Node24 做 `systemd-analyze verify`、启停、崩溃重启、DB 断连恢复、Worker 单实例与健康门禁验证；不启用内嵌 Worker | 设计/代码：**可**；Ubuntu systemd/预发运行态：**否** | **是**（预发/生产主机部署、systemd/Nginx/用户/目录变更） |
| P1-4 | 生产主机与网关只读运行态基线缺失：OS/架构、Node 版本、systemd/Nginx 配置、端口/防火墙、域名/TLS、Nginx `/api/mobile/v1/` 与 `/api/wechat-auth/` 转发、旧进程/旧 Worker、磁盘/上传目录均未只读盘点 | **NOT_RUN** | `deploy/PRODUCTION_READINESS_RUNBOOK.md` 第 7 节与旧 Nginx/部署文档不足以证明腾讯云当前配置；`scripts/r03/scan-miniprogram-api-matrix.cjs` 记录腾讯云 `82.156.23.157` 的 Nginx 是否配置 `/api/mobile/v1/`、`/api/wechat-auth/` 转发须线下核实；仓库 `deploy/nginx.conf` 是 Docker upstream `hse-backend:3000` | **是** | 在授权只读窗口采集：`uname -a`、`cat /etc/os-release`、`node -v`、`systemctl list-units`、当前进程/端口、`nginx -T`（脱敏）、TLS/域名/证书到期、防火墙/安全组、磁盘与上传目录、旧服务/旧 Worker 启动项；形成主机基线并设计最小变更与回滚 | 采集清单/模板：**可**；生产只读采集：**否** | **是**（主机只读访问/命令授权） |
| P1-5 | 真实飞书 API 未验证：仅本机 Mock；缺独立测试应用/测试 Base 凭据；真实限流、Token 失效/过期、网络超时、真实写入幂等未观测；生产只读对账 CLI 仅允许 `test_*`；环境模板缺项 | **EXTERNAL_BLOCKED / NOT_RUN** | `docs/local-test/WORKER-CURRENT-CANDIDATE-REVERIFY-REPORT.md` 为 Mock 客户端；本轮未调用真实 API；`verify-feishu-test-tenant.cjs` 仅预检且需 `ALLOW_REAL_FEISHU_TEST=1`；`check-outbox-reconciliation.cjs:8-16,25` 仅 `test_*`；`.env.production.example` 缺 `FEISHU_CLIENT_MODULE`/映射 | **条件性：开启真实飞同步时必须；若首发 `FEISHU_SYNC_ENABLED=false` 且业务接受飞书副本暂不更新，可不阻断 PG-only 首发** | 按 `FEISHU-REAL-API-VERIFICATION-PLAN.md` 准备独立测试应用/Base 凭据与合成数据，完成 P0–P10 实测并保留脱敏 JSON/日志；补全 Worker 环境模板；设计经授权的生产只读对账入口；未通过前保持 `FEISHU_SYNC_ENABLED=false`，不宣称双端同步闭环 | 测试方案/脚本：**可**；真实 API 调用与凭据：**否** | **是**（独立测试应用/凭据、真实 API 网络调用；如启用生产还需生产只读对账授权） |
| P1-6 | 真实微信小程序/COS/Cloudflare 等外部服务联调未授权/未验证；首发若含小程序登录/附件上传/公网接入，存在配置缺失或附件存储偏离目标架构风险 | **NOT_RUN** | `deploy/PRODUCTION_READINESS_RUNBOOK.md` 第 7 节列真实飞书/微信/COS/Cloudflare 联调未获授权；`.env.production.example` 中 `WX_MINIPROGRAM_*`、COS 变量为空；未配置时接口 fail-closed（如微信配置缺失 503） | **条件性：首发范围包含小程序/附件/Cloudflare 入口时必须** | 明确首发最小范围：若仅 PC 内网/已有 Nginx，则逐项确认不依赖未验证外部服务；若包含小程序登录/COS 附件/Cloudflare，则完成独立测试/预发联调、证书/域名/回调校验、失败回退与审计验证，再经授权切换 | 范围/接口矩阵整理：**可**；真实联调：**否** | **是**（外部服务控制台/凭据/域名 DNS/Cloudflare/微信授权） |
| P1-7 | 目标生产 Node 24 运行态未验证：本机验证为 Node `v22.23.2`，Runbook 要求 Node.js 24，Dockerfile 使用 node:24；原生宿主机 Node 版本/安装路径/依赖兼容未确认 | **NOT_VERIFIED** | 本轮只读记录 `node=v22.23.2`；`deploy/PRODUCTION_READINESS_RUNBOOK.md` 要求 Node 24 构建基线；`deploy/Dockerfile.backend` 使用 Node24；原生主机未盘点 | **是（原生路径）** | 在预发/目标 Ubuntu 22.04 安装并锁定 Node 24 LTS（经用户授权；不得本轮安装）；执行 `node -v`、`npm ci --omit=dev`/构建、`node --check`、启动 `app.js`/Worker 冒烟与现有回归；确认原生插件/依赖（如 bcrypt）在 Node24 正常；若业务决定改用 Node22 则需正式变更基线并重新验证，不得口头假定 | 本机无法安装到生产；Node24 预发验证：**否** | **是**（目标主机安装 Node24/变更运行时） |

## 3. P2（发布后可受控处理，但必须有责任和期限）

> 以下项不单独阻断首发，但必须登记负责人与完成期限（建议由发布负责人在上线前确认排期；未完成不得静默消失）。

| 编号 | 事项 | 当前状态 | 证据/说明 | 阻断发布 | 最小方案/责任建议 | 本机可完成 | 需用户单独授权 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P2-1 | 25 项旧测试债务治理：15 项历史夹具/旧断言/收集问题、6 项新接口替代、2 项非首发；其中生产锁定探针未纳入默认 CI | 已分类，未批量改绿 | `LEGACY-25-TEST-DISPOSITION.md`；2 项真实缺陷 #13/#19 已修复关闭；核心认证/隐患/事故有正式新套件覆盖 | 否 | 责任：测试/后端负责人；期限：上线后 1~2 个迭代内把生产锁定探针、认证 refresh 契约与核心旧测试迁移至现行套件/CI；归档 0/0 与非首发用例；禁止再以旧测试失败掩盖真实回归 | 是 | 否 |
| P2-2 | `/api/health` 匿名探活不检测 DB：可能造成监控误判进程健康即服务就绪 | 已记录，未改代码 | `server/app.js:323-369`；本轮采用外部 DB/认证探针作为临时补偿 | 否（部署时需按 P1-3 组合探针规避） | 责任：后端/运维负责人；上线后一个迭代增加受保护的本地就绪端点（DB SELECT 1，失败 503）并接入监控；保持匿名 liveness 最小信息；不泄露 DB 细节 | 是 | 否（若改代码并经发布流程） |
| P2-3 | 配置/文档不一致：`ecosystem.config.js` 根 cluster 2 + 占位 deploy、`server/ecosystem.config.js` 5666；`deploy/.env.production.example` 缺 Worker 项且 allowedTargets 注释错误；`deploy/README.md`/`security-checklist.md` 仍写 Node22/Docker 必需；`server/scripts/prod-rollback.md` 为旧 Windows 5876 预案 | 已发现，未修改 | 本轮代码审查；原生部署前必须按 P1-3 修正实际使用模板，其余文档归档/统一 | 否（若生产误用旧模板则升级为 P1） | 责任：运维/后端负责人；上线前修订实际使用的 `/etc/hse/hse.env` 模板与原生部署文档，归档旧 Docker/Windows 预案并明确“非腾讯云生产流程”；上线后统一仓库文档 | 是 | 否 |
| P2-4 | `check-outbox-reconciliation.cjs` 生产只读对账入口缺失（仅 `test_*`/非 5432）；生产启用飞书后运维只能依赖手工 SQL | 已发现 | `server/scripts/check-outbox-reconciliation.cjs:8-16,25,123-136` | 否（PG-only 首发且飞书关闭时）；开启飞书时升级 P1-5 | 责任：后端/运维负责人；若启用飞书，发布前实现生产只读对账（显式授权/只读账号/只读事务/无写补偿）并预发验证；若保持关闭，上线后一迭代补齐 | 部分（可开发） | 是（生产只读对账入口授权） |
| P2-5 | 前端构建残留警告（`%VITE_APP_TITLE%` 未定义提示、chunk 体积提示）与旧测试/脚本清理；非功能阻断 | 已知，不阻断 | Task04 前端生产构建 PASS（5m24s，429 文件约 7.83MB）；警告不影响产物但影响可读性 | 否 | 责任：前端负责人；上线后迭代处理 Vite 环境变量定义与按需拆包；不要为清警告引入无目标重构 | 是 | 否 |
| P2-6 | 生产运维可观测性增强：日志保留/轮转、告警阈值、备份恢复演练周期、发布记录/回滚演练留存、容量监控 | 待落实 | 本轮只设计原生方案；需上线后进入常态运维 | 否（但备份与监控基线已由 P0-2/P1-3 前置） | 责任：运维负责人；上线前明确监控告警接收人与备份责任人；上线后按季度恢复演练并保留记录 | 部分 | 部分（监控/云资源接入） |
| P2-7 | 旧脚本/审批外 SQL 与文档退役：`server/sql/pending-approval/**`、`scripts/init-db.sh` 默认管理员提示、旧 `prod-rollback.md` 等易误导，需明确不可用于本次生产 | 已发现 | 仓库存在 `server/sql/pending-approval/` 与旧部署脚本；本轮未改动、未执行 | 否（若有操作员误用可升级 P1） | 责任：发布负责人/运维；在上线操作清单中明确仅使用经批准原生流程与生产迁移包装器；上线后归档/标注旧脚本，避免误执行 | 是 | 否 |

## 4. 发布门禁结论与剩余阻断汇总

### 4.1 当前是否具备进入正式生产发布审批条件？

**不具备。** 原因：

1. **P0 阻断 4 项未关闭**：生产迁移执行链/备份恢复未闭环、历史 H5/飞书数据与小程序旧接口迁移未完成、现有 Docker 路径与腾讯云 PG 单权威冲突。
2. **P1 阻断 7 项未关闭**：生产 PG 版本/扩展/权限只读确认、生产克隆迁移演练、原生部署产物与运行态、生产主机/网关只读基线、真实飞书 API（条件性）、微信/COS/Cloudflare 外部联调（条件性）、目标主机 Node24 运行态。
3. 目前可确认的只是：**当前候选代码在隔离本机环境的技术回归基础 `PASS_WITH_GAPS`**；Task04 的 8/8 Worker、JSONB 15+15、E2E 10/10、R03 98/98、前端构建 PASS 是重要候选证据，但**不能替代生产环境验证，不能改变 `PRODUCTION_NOT_READY`**。

### 4.2 本机可完成 vs 必须外部授权

| 类别 | 事项 |
| --- | --- |
| **本机可完成（若用户另立开发任务）** | 生产迁移包装器代码与本地隔离验证；systemd unit / 原生部署回滚脚本 / 环境模板 / 就绪探针 / 宿主备份脚本代码；飞书真实 API 测试脚本增强；25 项历史测试 P2 治理；文档与旧脚本归档 |
| **必须用户单独授权/外部环境** | 生产 PostgreSQL 只读版本/扩展/权限/Schema 查询；腾讯云备份/PITR 与恢复演练；生产克隆/预发迁移演练；生产主机只读基线；目标主机 Node24 安装与 Ubuntu systemd 验证；独立飞书测试应用凭据与真实 API 调用；微信/COS/Cloudflare 真实联调；旧 H5/小程序入口切换与历史数据迁移；任何生产变更/部署/重启/切流 |

### 4.3 进入 `RELEASE_APPROVAL_ELIGIBLE` 的最小前置条件（建议顺序）

1. 用户授权完成 **P1-1 生产 PG 只读基线**；若版本 <16 先完成最小兼容补丁并在等价环境验证。
2. 完成 **P0-1/P0-2/P1-2**：原生生产迁移包装器 + 腾讯云备份/PITR 确认 + 备份恢复演练 + 生产克隆/预发 20 迁移全链路与回滚演练。
3. 完成 **P1-3/P1-4/P1-7**：原生 Node24 + systemd 产物、预发运行态验证、生产主机/Nginx 只读基线与配置核对。
4. 完成 **P0-3** 的范围隔离/迁移对账与业务签字；明确首发不切流旧 H5/小程序或完成迁移验收。
5. 明确首发范围与外部服务策略：若保持 `FEISHU_SYNC_ENABLED=false` 则记录飞书副本不更新并获得业务书面接受；若启用飞书则完成 **P1-5** 真实 API 验证。若含小程序/COS 则完成 **P1-6**。
6. 禁止按现状使用 Docker Compose 本地 `hse-db` 路径（**P0-4**）。
7. 由 ChatGPT 独立验收并完成用户发布审批；**本清单不授权任何生产变更，不宣布生产 READY。**

## 5. 最终固定状态

- 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 是否具备进入正式生产发布审批条件：**否（不具备 `RELEASE_APPROVAL_ELIGIBLE`）**
