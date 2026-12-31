# HSE-RELEASE-GATE-02 任务 G：生产阻断矩阵与门禁结论

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- 上轮状态（RELEASE-GATE-01）：技术 `PASS_WITH_GAPS`；生产 `PRODUCTION_NOT_READY`；不具备进入正式生产发布审批条件。
- 本轮判定：**生产状态 `PRODUCTION_NOT_READY`；仍不具备进入正式生产发布审批（`RELEASE_APPROVAL_ELIGIBLE`）条件。**
- 原因概要：本机可完成的原生部署候选、生产迁移包装器、备份恢复脚本、API readiness、Worker 单实例/健康门禁、JSONB 边界已实现并验证；但 **所有真实生产运行态/外部服务/云端备份/PITR/生产克隆迁移演练/旧入口业务范围确认均未取得授权证据**，P0 仍存在未关闭项（P0-1 生产执行演练、P0-2 云备份恢复闭环、P0-3 旧 H5/小程序范围确认与对账未关闭；P0-4 已通过原生部署路径选择规避）。

## 1. 原 P0 阻断项变化矩阵

| 编号 | 原阻断项 | 原阻断是否关闭 | 关闭依据/本轮变化 | 仅本机验证？ | 仍需真实生产只读证据？ | 仍需云端备份恢复演练？ | 仍需 Ubuntu systemd 运行态验证？ | 仍需真实飞书测试？ | 仍需旧 H5/小程序迁移对账？ | 允许进入正式生产发布审批？ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0-1 | 生产迁移执行链未闭环（006/009/013 重写/回填、无生产备份前置/锁窗/回滚运行态） | **未关闭（部分进展）** | 已新增独立 `run-production-migrations.cjs`：复用正式账本/SHA/顺序/事务/advisory lock；默认拒绝，强制生产开关、预期 DB/host、版本范围、备份 meta 校验、精确人工确认；禁止 `--force/--skip-sha/--ignore-backup/--drop/--down/--password`；本机合成库 38/38 PASS（含 21 项拒绝、锁冲突回滚、006/009/013/014 幂等与历史行保留）；014 顶层 BEGIN/COMMIT 已移除。**但包装器尚未在从生产备份克隆的预发库执行 001→014 全链，生产锁窗/耗时/回滚演练无证据，未执行任何生产迁移。** | 是（包装器/合成库仅本机） | 是（P1-1 版本/权限/Schema 只读基线） | 是（备份 meta 生产校验、恢复演练） | 否（迁移包装器可独立宿主执行；但部署回滚需 systemd/原生验证） | 否（不依赖飞书） | 否（但生产克隆迁移需历史数据核对） | **否** |
| P0-2 | 生产备份/恢复与系统可恢复性未验证（旧脚本绑定 Docker `hse-db`，无腾讯云 PG 备份/PITR/恢复演练） | **未关闭（部分进展）** | 已新增 `native-pg-backup.cjs`（外部连接参数、密码仅环境/受保护文件、SHA256、`pg_restore --list`、meta）、`native-pg-restore-verify.cjs`（仅本机 loopback 非5432 `test_*`、拒绝覆盖/密码参数、不 DROP）；合成库备份/恢复 PASS，拒绝门禁全部 exit 2；已写保留策略/异地加密/RPO-RTO 模板。**但腾讯云自动备份策略、PITR 能力/保留期、真实生产备份与云端恢复演练均 `NOT_CONFIRMED`/`NOT_RUN`；不得用本机 `pg_dump` 冒充云备份/PITR。** | 是（脚本与合成库）；否（云侧） | 是（PG 只读版本/备份权限/账号） | 是（必须） | 否（备份脚本宿主执行，但生产发布流程需主机确认） | 否 | 否 | **否** |
| P0-3 | 旧 H5/飞书主台账向 PG 迁移与对账未端到端验证；小程序 `/api/mobile/*` 未迁完；停旧入口有数据未入 PG/业务中断风险 | **未关闭（已重新收窄，不以旧入口保留关闭）** | 已新增 `TASK-D-FIRST-RELEASE-DOUBLE-WRITE-BOUNDARY.md`：确认旧 H5 只写飞书主台账（三违+网格巡查）、不自动同步 PG、旧 Worker 不连 PG；**重新判定**：新 PG 首发不启用三违/网格巡查现场写入、不启用旧 H5 照片/附件双写、不启用 Outbox→飞书；可安全判定的最小首发仅新 HSE 登录/权限+只读看板；其余业务（含隐患/事故/培训/检查/附件/告警/通知/工作流/应急等）未取得业务确认与生产只读核对，全部标**暂不进入首发**；小程序未迁页面不得擅宣可用。**P0-3 仍阻断“完整首发/切流/停旧入口”，不能关闭。** | 否（业务范围判定为文档/代码证据，非生产确认） | 是（生产只读核对旧 H5/旧 Worker 实际写入目标表） | 否 | 否 | 否（但启用飞书同步时需 P1-5） | 是（业务签字+迁移对账+小程序逐页迁移验收必须） | **否** |
| P0-4 | Docker Compose 生产路径硬编码本地 `hse-db`/旧初始化，会造成数据分叉 | **已通过部署路径选择规避（关闭，不再阻断原生路径）** | 本轮选择**原生 Node.js + systemd + 腾讯云 PG 外部权威**路径，提供独立 `hse-api.service`/`hse-outbox-worker.service`、独立 env 模板、部署/回滚脚本与静态校验 71/71；不再使用 `docker-compose.production.yml` 的本地 `hse-db` 路径。**不得按现状使用旧 Docker Compose 路径部署生产**；若未来改回 Docker 需重新评审。 | 是（路径选择与静态校验本机；systemd 运行态另列 P1-3） | 否（部署路径已选；主机基线仍 P1-4） | 否 | 是（原生部署实际运行态见 P1-3） | 否 | 否 | **是（该项不再构成原生路径阻断）** |

## 2. P1 阻断项矩阵

| 编号 | P1 阻断项 | 是否关闭 | 本轮变化/依据 | 仅本机验证？ | 仍需真实生产只读证据？ | 仍需云端备份恢复演练？ | 仍需 Ubuntu systemd 运行态验证？ | 仍需真实飞书测试？ | 仍需旧 H5/小程序迁移对账？ | 允许进入正式生产发布审批？ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1-1 | 生产 PG 版本/扩展/权限/Schema 只读基线缺失（最低 PG16+ / `pg_input_is_valid`、pgcrypto） | **未关闭** | 006 继续使用 `pg_input_is_valid`（PG16+）；本机仅 PG17.10。任务 E 将 PG 版本/ext/pgcrypto/Schema/账本/权限全部列 `NOT_CONFIRMED` 并给出只读 SQL；无生产连接授权，不猜测。 | 否（本机 PG17.10 不能代替） | **是** | 否 | 否 | 否 | 否 | **否** |
| P1-2 | 未在生产克隆/预发完成 20 个正式迁移全链路、数据对账、锁等待/耗时与回滚演练 | **未关闭** | 本机合成库 006/009/013/014 与包装器 38/38 PASS；生产克隆/预发、真实数据规模、锁等待/耗时、回滚演练仍 `NOT_RUN`；生产只读 DB 规模查询在 E-5。 | 是（合成库） | 是（生产版本/Schema/规模 + 备份） | 是（克隆源备份） | 否（需预发数据库/执行环境，可与 systemd 预发同机验证） | 否 | 是（历史数据保留核对） | **否** |
| P1-3 | 原生 Node 部署产物缺失（systemd unit、Worker 守护、DB 就绪探针、Worker 环境模板、部署/回滚脚本） | **未关闭（代码候选已完成，运行态待验证）** | 已新增 6 个 systemd unit/timer、API/Worker 独立 env 模板（补全 Worker 必需变量、`appToken:tableId` 示例、占位改 `__REQUIRED_*`）、deploy/rollback/logrotate、静态校验 71/71 PASS；API `/api/health/ready` 真实进程断连/恢复 11/11 PASS；Worker 单实例/健康门禁 8/8 PASS、Worker current candidate 8/8 PASS。**Ubuntu systemd 真实启动/重启/崩溃拉起/timer/日志轮转/SIGTERM 优雅退出 `NOT_RUN`。** | 是（静态/Windows 等价进程） | 否（但 P1-4 主机基线相关） | 否 | **是** | 否 | 否 | **否** |
| P1-4 | 生产主机与网关只读运行态基线缺失（OS/Node/systemd/Nginx/TLS/端口/旧进程/旧 Worker） | **未关闭** | 任务 E 已核查本机工具存在性（ssh 存在、tccli/cloudflared/wrangler 缺失、ssh 配置存在但未读内容未连接）；所有主机/Nginx/TLS/端口/旧进程/旧 Worker 项 `NOT_CONFIRMED`；给出最小只读命令与授权清单。 | 否 | **是** | 否 | 是（systemd 状态只读） | 否 | 是（旧 H5/Worker 运行方式只读） | **否** |
| P1-5 | 真实飞书 API 未验证（仅本机 Mock，缺独立测试应用/凭据，限流/Token/超时/重试/幂等/对账未观测） | **未关闭（条件性阻断）** | 原生 Worker env 模板已补全 `FEISHU_CLIENT_MODULE`、`OUTBOX_FIELD_RESOLVER_MODULE`、`OUTBOX_FIELD_SCHEMA_MODULE`、`FEISHU_SYNC_SCHEMA_JSON`、`FEISHU_SYNC_ALLOWED_TARGETS`（`appToken:tableId`）等；`FEISHU_SYNC_ENABLED=false` 默认关闭；未调用真实 API、未读/上传生产密钥。若首发坚持 PG-only 且 `FEISHU_SYNC_ENABLED=false`，并取得业务书面接受飞书副本暂不更新，该项可作为条件性不阻断；**开启真实飞书同步前必须关闭**。 | 是（仅 Mock/静态/本机） | 条件性（生产只读对账授权） | 否 | 否 | **是**（真实 API 与独立测试凭据授权） | 是（对账/旧入口确认） | **否（开启飞书时）；若 PG-only 且业务签字可条件性不阻断，但整体仍受 P0/P1 阻断** |
| P1-6 | 真实微信小程序/COS/Cloudflare 等外部服务联调未授权/未验证 | **未关闭（条件性阻断）** | 任务 D 已明确小程序 `/api/mobile/*` 未迁页面/接口不进入首发，不切断旧入口；首发若仅用新 HSE 登录/权限+只读看板且不启用小程序/COS 公网入口，则须取得业务确认并保持旧入口；否则仍必须完成联调。 | 否 | 是（生产只读核对旧入口/配置） | 否 | 否 | 否 | 是（小程序逐页迁移对账） | **否（整体）；首发范围明确排除并签字后条件性不阻断** |
| P1-7 | 目标生产 Node 24 运行态未验证（本机 Node v22.23.2，Runbook 要求 Node24） | **未关闭** | 本机所有验证均在 Node v22.23.2；未安装/切换 Node24，未盘点目标主机；原生 unit 模板默认 `/usr/bin/node` 需与目标主机实际路径/版本核对。 | 否 | 是（主机 Node 版本只读） | 否 | **是**（目标 Ubuntu/Node24 运行态） | 否 | 否 | **否** |

## 3. P2 事项矩阵（发布后可受控处理，须明确责任与期限）

| 编号 | 事项 | 当前状态 | 本轮变化/证据 | 阻断发布 | 本机可完成 | 需用户单独授权 |
| --- | --- | --- | --- | --- | --- | --- |
| P2-1 | 25 项旧测试债务治理（15 历史夹具/断言/收集、6 新接口替代、2 非首发） | 已分类，未批量改绿 | 沿用 `docs/release-gate/LEGACY-25-TEST-DISPOSITION.md`；本轮 Jest 主套件 3 项失败：1 项并行上传临时文件冲突单跑 17/17 PASS，2 项为基线已有审计快照漂移（`t3-schema-compat-audit.json` 最后更新早于 Task03 新增文件/迁移）；未删除/降低断言、未批量改绿历史债务。 | 否 | 是 | 否 |
| P2-2 | `/api/health` 匿名探活不检测 DB | **本机代码已提供 readiness 端点，生产未验证** | 新增匿名 `GET /api/health/ready`（PG `SELECT 1`，503/200），11/11 本机真实进程断连/恢复 PASS；旧 `/api/health` 仍保留 liveness；生产 Nginx/监控接入未做（P1-4）。 | 否（部署时须接入 readiness 探针） | 是 | 否（生产变更另授权） |
| P2-3 | 配置/文档不一致（旧 ecosystem/旧 env/Docker/Windows 预案） | **部分处理** | 新增 native env/unit/deploy/rollback 候选模板；旧 `ecosystem.config.js`、`deploy/.env.production.example`、旧 Docker/Windows 文档未删除/未全面统一；发布清单须明确仅用原生候选模板，禁止误用旧 Docker 路径。 | 否（若误用旧模板可升级 P1） | 是 | 否 |
| P2-4 | `check-outbox-reconciliation.cjs` 生产只读对账入口缺失（仅 `test_*`/非5432） | 未改 | 仍仅测试库；PG-only 且飞书关闭时非阻断；启用飞书时为 P1-5 前置。 | 否（关闭飞书时）；启用升级 P1 | 部分可 | 是（生产只读入口授权） |
| P2-5 | 前端构建残留警告/旧测试脚本清理 | 本轮前端生产构建 PASS，非阻断警告保留 | `F:\hse-local-test\logs\release-gate-02\frontend-build.log`：exit 0，built in 6m16s，dist 429 文件/7,825,579 bytes；`%VITE_APP_TITLE%`/chunk >500kB/`:deep` 提示不影响产物；dist 未纳入提交。 | 否 | 是 | 否 |
| P2-6 | 生产运维可观测性：日志轮转、告警阈值、备份恢复演练周期、发布/回滚记录 | 已提供原生 logrotate/health timer 模板与 RPO/RTO 模板；生产未接入 | systemd/timer/logrotate 运行态 `NOT_RUN`（P1-3/P1-4）。 | 否（监控基线由 P1-3/P0-2 前置） | 部分 | 部分（云资源/主机接入） |
| P2-7 | 旧脚本/审批外 SQL/文档退役 | 未改 | `scripts/init-db.sh`、`server/sql/pending-approval/**` 等未用于本轮；发布操作清单须明确仅用正式迁移包装器与原生流程。 | 否（误用则升级 P1） | 是 | 否 |

## 4. 明确结论

1. **是否具备进入正式生产发布审批条件：否。** 本轮虽关闭了 P0-4（部署路径选择规避：采用原生 Node+systemd，不再使用 Docker 本地 `hse-db`），并补齐 P0-1/P0-2/P1-3 的本机代码候选与验证证据，但 P0-1（生产克隆迁移演练/生产执行）、P0-2（腾讯云备份/PITR 与云端恢复）、P0-3（旧 H5/小程序范围确认/历史迁移对账/业务签字）仍未关闭；P1-1/P1-2/P1-3 运行态/P1-4/P1-7 等真实生产与 Ubuntu 运行态验证均未取得授权证据。
2. **可进入审批的最小路径（均需用户单独授权，本轮未执行）**：
   - 取得 P1-1 生产 PG 只读版本/扩展/权限/Schema 基线；若版本 <16，先做最小兼容补丁并在等价版本验证，不改生产。
   - 完成 P1-4 主机/Nginx/TLS/旧进程只读基线；在授权预发 Ubuntu 22.04 + Node24 验证 P1-3/P1-7 的原生 systemd 运行态。
   - 在授权隔离预发用生产备份克隆执行 P0-1/P1-2 全链迁移演练、锁等待/耗时/回滚演练；完成 P0-2 腾讯云备份/PITR 确认与隔离恢复演练。
   - 按任务 D 逐业务取得业务确认：首发若仅新 HSE 登录/权限+只读看板且不启用三违/网格巡查现场采集/旧入口切流，可显著缩小首发风险面；但 P0-3 仍需生产只读核对旧 H5/旧 Worker 写入表与业务签字，不能以“旧入口保留”关闭。
   - 若启用飞书同步，先完成 P1-5 真实飞书 API 验证；若启用小程序/COS/Cloudflare，先完成 P1-6。
   - 由 ChatGPT 独立验收并完成用户正式发布审批；本清单与任何本机测试 PASS 均**不授权生产变更，不宣布生产 READY**。

## 5. 固定状态

- 最终状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 是否允许进入正式生产发布审批：**否**
