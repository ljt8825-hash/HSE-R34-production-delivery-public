# FIX06 双数据底座架构一致性核验报告（CROSS-PLATFORM-ARCHITECTURE-GAP-REPORT）

核验结论：**PASS_WITH_GAPS**（代码主干架构成立；生产实际部署、旧入口流量、真实外部联调未核验）。本轮未改变架构，未触碰生产。

目标架构：腾讯云 PostgreSQL 唯一正式业务数据源；HSE Express 统一业务 API；Vben PC 与微信小程序共用 Express+PG；PG 业务事务与 Outbox 同事务；Worker 异步幂等同步飞书；飞书仅展示副本；小程序不直连 PG/不直写飞书；微信身份绑定公司员工；私有 COS + PG 附件元数据；旧 H5 不得绕过 Express 直写飞书（本轮只审计并提方案，不关闭生产入口）。

## 1. 逐项核验（含 FIX06 增量）

| # | 架构要求 | 代码位置/证据 | 判定 | 差距/风险（实际文件/函数/调用链） | 修复建议 |
|---|---|---|---|---|---|
| 1 | PG 为唯一正式数据源 | `server/config/db.js`、`server/utils/deployConfig.js`、`server/db/migrations/*`、`server/app.js` | 代码层成立；生产未只读审计 | 历史 WPS 单向 Pull `/api/wps-grid-sync`（`server/app.js` 挂载、`server/routes/wps-grid-sync.js`）可从 WPS 拉数写 PG，属第二输入源；生产模板 `WPS_GRID_SYNC=false`/`SCHEDULER_ENABLED=false` 已关；`server/sql`/`pending-approval` 未入核心迁移链；旧 H5/Worker 是否独立数据源未盘点 | 生产只读盘点确认 WPS 路由禁用、凭据为空；历史拉数改为一次性审批迁移；生产 schema 审计通过后确认一致 |
| 2 | Express 为统一业务 API | `server/app.js` 路由挂载（`/api/mobile/v1`、`/api/mobile/auth`、`/api/wechat-auth`、`/api/admin/outbox`、PC 域路由、`/api/health`、`/api/postgres/status`） | 代码层成立；FIX06 完整 API 清单静态输出；未生产部署 | 仓库保留 `grid-mobile-cloudflare/` 旧 Worker 与旧 H5 文档；旧 `/api/mobile/*`（非 v1/auth）不在 Express app.js 挂载；FIX06 `deploy/fix06/nginx-hse-production.conf.template` 仅服务新入口，不触碰旧 `h5-mobile.service`；生产 Nginx 未知 | 只读盘点 Nginx 全部 location 与访问日志；新入口优先独立子域；旧 Worker 路由审批下线/隔离 |
| 3 | Vben PC 与小程序共用 Express+PG | 小程序调用矩阵 24/24 映射 `/api/mobile/v1`；`server/routes/mobileV1*.js`→`mobileV1OpsService` 读写 PG；Vben 同源 `/api` | 代码层成立；**FIX06 Vben 生产构建 PASS（本地）**：dist 429 文件，API Base=`/api`；真机/预发未联调 | 小程序生产包是否仍含旧域名/旧 Worker 未扫描验证；Vben 构建未在预发托管加载验证；旧小程序 D 盘目录禁止修改 | 真机+隔离预发验证统一入口；生产切流前用访问日志核对旧路由调用量 |
| 4 | PG 业务事务与 Outbox 同事务 | `server/services/mobileV1OpsService.js`、`activityService.js`、`hazardService.js` 等同一 client 事务写业务表+`pg_sync_outbox`；契约测试 `fix03-hazard-outbox-tx.unit.test.js`、`r04-t0b-pkg1-outbox-tx.unit.test.js`；FIX06 全量 Jest 178/2872 PASS | 代码/测试层成立；生产未验证 | 不能排除旧路由/直写未走 Outbox；`/api/wps-grid-sync` 写 PG 是否应产生 Outbox 需确认 | 对全部写 PG 路由做事务/Outbox 静态契约检查；真实 Worker 联调验证同事务 |
| 5 | Worker 异步幂等同步飞书 | `server/workers/feishuOutboxWorker.js`、`outboxWorkerRuntime.js`、`server/scripts/run-outbox-worker.cjs`；app.js 内嵌 Worker 仅双开关 true 启动（默认关）；`server/config/feishuSyncSchemas.js` fail-closed 字段映射；FIX06 新增独立 `hse-production-worker.service.template`（严格沙箱、`User=ubuntu`） | 代码结构成立；模板静态校验+`systemd-analyze verify` 通过；真实 systemd 启动/飞书同步 **NOT_RUN** | 无真实飞书租户验证幂等/重试/死信/对账；旧 CF Worker 可绕过 Outbox 直写；Worker 独立 systemd 未实机运行 | 测试租户验证幂等/重试/死信/对账；生产默认关闭直到验收；`FEISHU_SYNC_ENABLED` 变更单独审批 |
| 6 | 飞书仅展示副本，不反向覆盖 PG | Outbox 单向 PG→飞书；`/api/wps-grid-sync/push` 固定 410 `REVERSE_WRITE_DISABLED`；FIX06 重跑 `audit-feishu-write-paths.cjs` exit 0（`evidence/fix06-feishu-direct-write-audit.json`）：34 findings，`allowed_production_outbox_writer=1`（`server/services/feishuBitableClient.js`） | **部分成立，有 P0 差距** | **阻断**：`grid-mobile-cloudflare/worker/storage/feishuAdapter.js` 为 `legacy_runtime_direct_writer`（旧运行时直接写飞书，绕过 Outbox/PG）；另有 `legacy_worker_other=3`、`development_tool_only=14`、`test_only=15`；旧 Worker 默认守卫关闭不等于生产 env 已关闭；`production_ready=false` | 只读确认旧 Worker 生产版本/env/路由；审批下线/隔离；撤销其生产飞书写凭据；开发工具/探针禁用于生产；详见 `FEISHU-DIRECT-WRITE-AUDIT.md` |
| 7 | 小程序不直连 PG、不直写飞书 | `miniprogram/` 旧 API 路径矩阵映射 v1；移动端路由走 Express 鉴权；FIX06 未改变小程序与 D 盘原始目录 | 基本成立（代码层）；生产包未扫描 | 小程序生产包是否含旧域名/旧 Worker/硬编码凭据未验证；D 盘原始小程序禁止修改 | 发布前对小程序产物只读域名/路径/密钥扫描；测试 AppID 真机验证；发现凭据立即轮换 |
| 8 | 微信身份绑定公司员工 | `server/middleware/mobileAuth.js`；`server/routes/mobileV1Profile.js` `/me` 未绑定 403 `EMPLOYEE_NOT_BOUND`（本地 JWT 模拟已验证）；`wechat_user_bindings.employee_id` 非空；`/api/wechat-auth` 绑定/解绑 | 代码/本地模拟成立；真实微信绑定 **NOT_RUN** | 真实 AppID/Secret/HTTPS 白名单/测试员工未提供；旧绑定数据质量未知；旧 Worker 可能有旧微信登录路径 | 提供资源后按清单联调登录→绑定→权限→解绑；生产只读审计绑定数据；旧 Worker 登录路径随旧 Worker 下线 |
| 9 | 受控对象存储 + PG 附件元数据 | `server/services/attachmentService.js`、`attachmentGcService.js`、`biz_attachments`、`attachment_storage_gc_tasks`（迁移 005）；支持 local/COS；FIX06 生产模板 `ATTACHMENT_STORAGE_DRIVER=local`，数据目录单独授权 `/var/lib/hse-production/uploads|attachments` | 代码层成立；COS 真实测试 **NOT_RUN** | COS 隔离桶未提供；旧 Worker `STORAGE_BACKEND=feishu` 可能仍把附件存飞书（非受控 COS）；历史附件迁移仅 staging | 隔离 COS 联调通过并审批后切 cos；旧飞书附件只读导出→校验→COS→绑定；旧 Worker 停用 |
| 10 | 旧 H5/旧 Worker 不构成第二写入口 | 生产旧 `h5-mobile.service` 与 CF Worker；FIX06 只在文档中识别并要求隔离，未修改生产 Nginx/TLS/systemd/CF | **未验证（NOT_RUN）** | 未知旧 H5 是否仍有写接口/旧 Worker 是否仍接生产流量；无法确认双写已排除 | 只读盘点生产 Nginx/systemd/CF 部署配置与访问日志，形成旧入口清单；切流前关闭旧写入口或设只读；保留旧路由策略 |
| 11 | 附件/日志/运行数据目录边界（FIX06 新增） | `deploy/fix06/lib/release-permissions.sh`、`server/utils/deployConfig.js` `resolveLogDir`、`server/app.js`/`logger.js` 使用 `LOG_DIR` | 隔离实测 PASS；生产未验证 | 运行账号不能改代码，仅 `/var/lib/hse-production/{uploads,attachments,logs}` 可写；未配置 `LOG_DIR` 保持历史回退（若误用于生产会写只读 release 导致日志失败） | 生产 env 必须设置 `LOG_DIR=/var/lib/hse-production/logs`；部署脚本就绪检查确认日志可写 |

## 2. 关键差距排序

1. **P0（阻断新架构成立）**：旧 Cloudflare Worker `feishuAdapter` 直写飞书能力未下线/隔离；旧 H5/旧 Worker 生产流量未只读盘点。
2. **P0（阻断生产迁移）**：生产 PG 未只读审计；`run-migrations.cjs` 仅允许 test 库；核心表与生产旧库兼容性未知。
3. **P0（阻断统一入口部署）**：生产主机只读盘点、域名/TLS、旧 H5 Nginx 路由边界未确认；Linux 隔离预发真实 Express+PG/systemd/回滚 **NOT_RUN**。
4. **P1（阻断特定能力上线）**：微信真实联调资源缺失；飞书测试租户/映射缺失；COS 隔离测试缺失；（FIX06 已解决）Vben 生产构建产物本地验证完成。
5. **P1（历史迁移范围缺口）**：`r04-legacy-migration.cjs` 仅自动正式写入活动/培训类与附件 staging，员工/组织/用户/微信绑定/巡检/隐患正式表迁移脚本尚未形成并演练。
6. **P1（生产配置一致性）**：`server/.env.example` 的 `WPS_GRID_SYNC=true` 与生产安全模板相反；生产 env 不得照搬示例，WPS 凭证须为空；`LOG_DIR` 必须指向可写数据目录。

## 3. 结论

- 双底座架构在代码主干（Express 统一 API、PG 持久化、同事务 Outbox、Worker 异步推送、附件元数据）**成立**，FIX06 增加部署权限加固与 Vben 生产构建本地证据，但**生产实际部署与真实外部联调未验证**。
- `双底座架构核验 = PASS_WITH_GAPS`；不能给出生产 READY 结论。
- 所有差距须按 `PRODUCTION-GO-LIVE-BLOCKER-MATRIX.md` 逐项关闭后再提交正式生产发布审批。
