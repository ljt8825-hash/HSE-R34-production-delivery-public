# FIX05 跨端目标架构一致性检查与差距报告

状态：静态代码核对完成；生产实际部署/旧 Worker/旧 H5 流量未核验（`NOT_RUN`）
目标架构：腾讯云 PostgreSQL 为唯一正式业务数据源；HSE Express 为统一业务 API；Vben PC 与微信小程序共用 Express+PG；PG 业务事务与 Outbox 同事务提交；独立 Worker 幂等异步同步飞书；飞书仅展示副本；小程序不直连 PG、不直接写飞书；微信身份必须绑定公司员工；受控对象存储 + PG 附件元数据。

## 1. 逐项一致性判定

| # | 架构要求 | 实际代码位置/证据 | 判定 | 差距/风险 | 修复建议（不能只写原则） |
|---|---|---|---|---|---|
| 1 | 腾讯云 PG 是唯一正式业务数据源 | `server/config/db.js`、`server/utils/deployConfig.js`；`server/db/migrations/*`；`server/app.js` 统一使用 PG 连接池 | **基本成立（代码层）**，但生产库未只读审计 | ① 历史 WPS 单向 Pull 路由 `/api/wps-grid-sync`（`server/app.js:428`、`server/routes/wps-grid-sync.js`）仍可从 WPS 拉数写 PG，形成“第二输入源”；② 生产模板 `WPS_GRID_SYNC=false`、`SCHEDULER_ENABLED=false` 已关闭；③ `server/sql/pending-approval` 与 `server/sql` 存在未入核心迁移链对象；④ 旧 H5/CF Worker 是否仍持独立数据源未盘点 | 确认 `/api/wps-grid-sync/pull` 等写路径在生产被禁用（不配置 WPS 凭证/开关 false），后续将历史拉数改为一次性审批迁移；生产只读审计通过后再确认核心 schema 一致 |
| 2 | HSE Express 是统一业务 API | `server/app.js` 挂载：`/api/mobile/v1`（`:436`）、`/api/mobile/auth`（`:432`）、`/api/wechat-auth`（`:434`）、`/api/admin/outbox`（`:438`）、`/api/wps/*`、PC 域路由、`/api/health`、`/api/postgres/status`；静态盘点 107 挂载/544 路由 | **代码层成立**；生产部署未执行 | 仓库仍保留 `grid-mobile-cloudflare/` 旧 Worker 与旧 H5 文档；生产旧 API 是否仍服务流量未只读盘点；旧 `/api/mobile/*`（非 v1/auth）不在 Express app.js 挂载（`Select-String` 仅见 v1/auth/wechat-auth），若旧站点同域需 Nginx 保留旧上游 | 生产只读盘点 Nginx 全部 location 与访问日志；新入口优先独立子域；旧 Cloudflare Worker 路由审批下线/隔离；禁止旧 `/api/mobile/*` 流量无说明地落到新入口或反之 |
| 3 | 微信小程序与 Vben PC 共用 Express 与 PG | 小程序调用矩阵 24/24 映射到 `/api/mobile/v1`（`server/config/legacyToV1MigrationMatrix.json`）；`server/routes/mobileV1*.js` 服务 `mobileV1OpsService` 直接读写 PG；Vben PC 走同源 Express API | **代码层成立**；真实设备/前端构建未联调 | 真实小程序是否已全部切到新域名/新路径未验证（矩阵是静态扫描，不是线上流量）；Vben 构建产物未在 release 中验证；旧小程序如仍调旧 `/api/mobile/*` 需要旧上游或迁移 | 在隔离/预发环境用真机与 Vben 构建产物验证统一入口；生产切流前用访问日志核对旧路由调用量；保留矩阵契约测试 |
| 4 | PG 业务事务与 Outbox 同事务提交 | `server/services/mobileV1OpsService.js`、`activityService.js`、`hazardService.js` 等使用同一 `client/pool` 事务写业务表 + `pg_sync_outbox`；有 `fix03-hazard-outbox-tx.unit.test.js`、`r04-t0b-pkg1-outbox-tx.unit.test.js` 等契约测试 | **代码层成立（既有测试覆盖）**，生产未验证 | 不能排除某些旧路由/直写路径未走 Outbox（需全量路由审计）；`/api/wps-grid-sync` 拉数写入是否产生 Outbox/是否应产生需单独确认 | 对每个写 PG 的路由运行事务/Outbox 契约检查（已有静态 API 清单可辅助）；WPS 若仅历史导入不应作为日常正式写入；真实 Worker 联调时验证 outbox 与业务记录同事务 |
| 5 | Worker 异步幂等同步飞书 | `server/workers/feishuOutboxWorker.js`、`server/workers/outboxWorkerRuntime.js`、`server/scripts/run-outbox-worker.cjs`；`server/app.js` 内嵌 Worker 仅双开关同时 true 启动（默认关）；字段映射 fail-closed `server/config/feishuSyncSchemas.js` | **代码结构成立**；真实同步未联调 | 无真实飞书租户验证幂等/重试/死信；旧 CF Worker 可绕过 Outbox 直写；Worker 独立 systemd 模板未实机运行 | 按 `WECHAT-FEISHU-COS-EXTERNAL-RESOURCE-CHECKLIST.md` 在测试租户验证幂等/重试/死信/对账；生产默认关闭 Worker 直到验收；`FEISHU_SYNC_ENABLED` 变更单独审批 |
| 6 | 飞书仅展示副本，不允许反向覆盖 PG | 架构设计：Outbox 单向 PG→飞书；`/api/wps-grid-sync/push` 固定返回 410 `REVERSE_WRITE_DISABLED`；`server/scripts/audit-feishu-write-paths.cjs` 只识别 `feishuBitableClient.js` 为允许生产写端 | **部分成立，有高危差距** | **阻断项**：`grid-mobile-cloudflare/worker/storage/feishuAdapter.js` 是旧运行时直接写飞书适配器（虽然默认守卫关闭，但旧 Worker 不经过 PG Outbox，违反“飞书只读展示副本/单向”）；另有 3 个旧探针、14 个开发脚本、15 个测试脚本具访问能力；WPS `wps-dbsheet` 虽非飞书但存在外部直写/删 | 运维只读确认旧 CF Worker 生产版本/环境变量；审批下线或隔离旧 Worker；不向其提供生产飞书写凭据；开发工具/探针不得在生产执行；上线前复核 `FEISHU_DIRECT_WRITE_AUDIT` 阻断项关闭 |
| 7 | 小程序不直连 PG、不直接写飞书 | `miniprogram/` 内旧 API 路径矩阵映射到 v1；移动端路由均走 Express 鉴权；未发现小程序直连 PG 的正常架构路径（本轮未做全量小程序密钥/域名硬编码审计） | **基本成立（需线上复核）** | 小程序生产包是否仍含旧域名/旧 Worker 地址/硬编码凭据未验证；D 盘原始小程序禁止修改，只读比对须经批准 | 发布前对小程序产物做只读域名/路径/密钥扫描，确认只访问新 HTTPS 统一入口；用测试 AppID 真机验证；发现硬编码凭据立即轮换 |
| 8 | 微信身份必须绑定公司员工身份 | `server/middleware/mobileAuth.js`；`server/routes/mobileV1Profile.js` `/me` 未绑定返回 403 `EMPLOYEE_NOT_BOUND`（本地 JWT 模拟已验证）；`wechat_user_bindings.employee_id` 非空；`/api/wechat-auth` 绑定/解绑接口 | **代码与本地模拟成立**；真实微信绑定未联调 | 真实 AppID/AppSecret/HTTPS 白名单/测试员工未提供；旧绑定数据质量（D04/D05）未知；旧 Worker 可能仍有旧微信绑定/登录路径 | 提供微信测试资源后按清单联调登录→绑定→权限→解绑；生产只读审计 D04/D05；旧 Worker 登录路径随旧 Worker 一起下线/隔离 |
| 9 | 附件使用受控对象存储，PG 保存元数据 | `server/services/attachmentService.js`、`attachmentGcService.js`、`biz_attachments`、`attachment_storage_gc_tasks`（迁移 005）；支持 local/COS 驱动 | **代码层成立**；COS 真实测试未执行 | 生产模板用 `local`；COS 隔离桶未提供；旧 Worker `STORAGE_BACKEND=feishu` 可能仍把附件存飞书（非受控 COS）；`r04-legacy-migration` 附件仅 staging 不伪造 bound/COS；旧附件对象迁移路径未实测 | 隔离 COS 联调通过并审批后再切 `ATTACHMENT_STORAGE_DRIVER=cos`；旧飞书附件只读导出→校验→COS 写入→绑定；生产只读审计 D11/D12/D21；旧 Worker 停用 |
| 10 | 旧 H5 只读 API / 旧 Worker 不构成第二写入口 | 生产文档记录旧 `h5-mobile.service` 与 CF Worker；本轮未连接生产 | **未验证（NOT_RUN）** | 未知旧 H5 是否仍有写接口/旧 Worker 是否仍接生产流量；无法确认双写已排除 | 只读盘点生产 Nginx/systemd/CF 部署配置与访问日志，形成旧入口清单；切流前关闭旧写入口或设只读；应用新 Nginx 前保留/隔离旧路由策略 |

## 2. 关键差距排序（对生产上线的影响）

1. **P0（阻断新架构成立）**：旧 Cloudflare Worker `feishuAdapter` 直写飞书能力未下线/隔离；真实生产实际部署与旧入口流量未只读盘点。
2. **P0（阻断生产迁移）**：生产 PG 未只读审计；`run-migrations.cjs` 只允许 test 库；核心指纹 199 表与生产旧库兼容性未知。
3. **P0（阻断统一入口部署）**：生产主机只读盘点、域名/TLS、旧 H5 Nginx 路由边界未确认；本地验证不等于生产部署。
4. **P1（阻断特定能力上线）**：微信真实联调资源缺失；飞书测试租户/映射缺失；COS 隔离测试缺失；Vben 生产构建产物未在 release 中验证。
5. **P1（历史迁移范围缺口）**：`r04-legacy-migration.cjs` 仅自动正式写入活动/培训类与附件 staging，员工/组织/用户/微信绑定/巡检/隐患正式表迁移脚本尚未形成并演练；不能把“矩阵 v1 全覆盖”当作“历史数据已可全量迁移”。
6. **P1（生产配置一致性）**：`server/.env.example` 的 `WPS_GRID_SYNC=true` 与生产安全模板相反；WPS `integration-test`/`cleanup` 具外部写删能力；上线前必须核验生产 env 不照搬示例且 WPS 凭证为空。

## 3. 结论

- 目标架构在**代码主干**（Express 统一 API、PG 持久化、同事务 Outbox、Worker 异步推送、附件元数据）上基本成立，并有既有测试覆盖。
- 但在**外部资源、旧运行时隔离、生产只读盘点、迁移工具覆盖范围**上存在实质差距；本轮未连接生产，不能给出生产 READY 结论。
- 所有差距必须按 `PRODUCTION-GO-LIVE-BLOCKER-MATRIX.md` 逐项关闭后再提交正式生产发布审批。
