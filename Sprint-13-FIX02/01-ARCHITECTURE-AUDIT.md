# 01-ARCHITECTURE-AUDIT — WP-A 候选架构闭环审计

审计对象：`integration/hse-sprint13-fix02-release-candidate @ a585862f3b0b275b8f7bcd4ae52072dafd94230c`
结论：**架构达到候选冻结条件（CODE_CANDIDATE_READY = PASS）**；数据库权威与生产运维外部阻断未关闭。

## 1. 统一入口与数据底座

| 核查项 | 结论 | 证据/说明 |
| --- | --- | --- |
| Express 为统一业务 API 入口 | PASS | 服务端 `server/app.js` 挂载统一 `/api/*`；前端请求统一走配置的 API 基址；小程序业务请求收敛 `/api/mobile/v1/*`（FIX01 迁移与路由证据） |
| PC Vben 与小程序共用 API | PASS | Vben `request.ts` 使用统一 baseURL 配置；小程序请求指向 Express `/api/mobile/v1` 或统一 API，不直连 PG、不写飞书 |
| 腾讯云 PostgreSQL 为唯一正式业务数据底座 | PASS（设计/代码） / BLOCKED（权威证明） | 服务端 `server/config/db.js` 连接池为唯一业务持久化；本机 PG17 隔离库完成真实写入回读。正式腾讯云 PG 的 DDL/指纹/账本未交付，见 `03-DB-AUTHORITY-AND-MIGRATION.md` |
| 飞书仅展示/协作副本 | PASS（代码边界） / EXTERNAL（生产权限） | 服务端业务写入口唯一允许 `feishuBitableClient`，由 Outbox Worker 适配器调用；反向写开关默认关闭；全量 Jest 中 `r04-feishu-write-governance.unit.test.js` 通过，验证唯一允许的写入者与旧 Cloudflare 直写入口显式阻断 |
| 旧入口绕过 Express 直接写飞书 | PASS（代码检测） / REQUIRED（生产关闭） | 代码层 `REVERSE_WRITE_ENABLED` 不启用时写路由 410/拒绝；旧 Cloudflare Worker 直写入口为切换前显式阻断项；生产 Nginx/旧 H5/旧 Worker 实际关闭需运维执行并留证 |

## 2. Outbox / Worker / 附件 / 审计

- Outbox：业务主表与 Outbox 同事务写入，状态机包含 `pending/processing/applied/failed`、重试次数、下次重试时间、stale processing 收复、幂等与对账查询（FIX01 `ASSESSMENT-*`、全量 Jest 中 outbox 相关套件通过）。
- Worker：允许重试与死信/失败记录；本轮 `FEISHU_SYNC_ENABLED=false`，未连接真实飞书，**真实飞书消费/失败重试/死信验证 NOT_RUN**（FIX01 已有单元与模拟覆盖，生产真实租户不冒充通过）。
- 附件：业务表 + 元数据 + 受控存储；本轮 `ATTACHMENT_STORAGE=mock`，**真实 COS put/get/签名/删除 NOT_RUN**。
- 审计：API 闭环创建/整改/复查/结案，服务端存在 `sys_operation_log` 写入逻辑；本轮 API 返回与 DB 状态回读通过，未把审计条数缺失当作通过（响应中 `audit` 字段按实际记录）。

## 3. 身份、角色、数据范围与核心流程

- 认证：`/api/auth/login` 成功签发 access/refresh token，匿名访问受保护接口 401；禁用账户返回 403；JWT 缺省密钥启动 fail-closed（隔离启动日志 `[DB]` 前无不设密钥启动）。
- 授权：本轮 HTTP 实测 admin 访问 `/api/core/users` 200，`hse_manager` 合成签名访问同一接口 403；FIX01 已完成 RBAC 矩阵、跨组织读、越权写、本人任务等验证，沿用其 PASS；仍有 B-13 业务口径余量。
- 隐患：创建→整改→提交复查→复查→关闭全链 HTTP 200/200/200/200/200，数据库 `hazards.id=3, status=closed`；关闭权限码与普通编辑分离（FIX01 证据）。
- 事故：创建（报告人必填约束）→调查→整改提交/验证→结案全链 HTTP 通过；数据库 `accidents.id=3, status=已结案, close_date=2026-12-30`，调查记录落库。
- 三违：创建→整改→复核关闭通过；数据库 `violation_records.id=2, status=已关闭`；自动扣分仍为分步补偿模型（见 P1 B-10），自动考核不纳入首批开放。

## 4. 问题分级

### P0（阻断生产上线，均非本轮新增代码缺陷）

1. **P0-DATA-01**：腾讯云正式 PG 权威 DDL / BASE 身份表定义 / Schema 指纹 / 迁移账本 / 表字段约束索引清单未交付（责任：DBA+数据架构）→ `EXTERNAL_BLOCKED`。
2. **P0-DEPLOY-01**：Docker/Compose 运行态未验证（本机无 Docker；责任：运维/发布）→ `NOT_RUN`。
3. **P0-OPS-01**：生产主机只读盘点、Nginx/HTTPS/systemd/端口/配置注入/旧 H5 直写入口关闭未授权执行（责任：运维+发布审批）→ `EXTERNAL_BLOCKED`。
4. **P0-INTEG-01**：真实飞书租户 Worker 消费/重试/死信、真实 COS 对象读写与签名未验证（责任：后端+安全+运维）→ `NOT_RUN`。
5. **P0-APPROVAL-01**：生产凭据注入方式与旧凭据在其他环境是否复用未证明（责任：DBA+运维+安全）→ `EXTERNAL_APPROVAL_REQUIRED`。

### P1（影响首批，可用范围限制暂缓）

- 三违自动扣分非单事务（B-10）：保持自动考核关闭/隔离，首批只开放手动三违登记与闭环。
- 权限口径余量（B-13）：admin/hse_manager 跨组织行级、inspector/township_manager 宽读、非隐患域写侧词表等需业务书面裁定。
- 自动考核依赖台账 `driver_three_violation/driver_monthly` 未交付（B-12）。
- COS/附件生产存储未验证（B-15）；API/Outbox/文件存储正式契约未成文（B-14）。
- 秘密扫描 629 条 FIX01 分类待逐条签字（B-16）；本轮新增交付另做扫描，见 `11-SECURITY-SCAN.md`。
- 事故报告人规则、三违查处来源、隐患关闭权限、数据范围规则需业务负责人书面确认（`06-BUSINESS-CONFIRMATION.md`）。

### P2（上线后）

- PC typecheck 229 条历史类型债（B-17）；PITR/异地备份/APM（B-18）；生产规模迁移耗时锁（B-19）；小程序真机、旧 H5 全量迁移、旧 Worker 迁移（B-20，后置）。

## 5. 冻结结论

未为追求架构完美扩大改造；本轮不新增功能、不修改源码。候选架构层面无新增 P0 代码缺陷，满足 `CODE_CANDIDATE_READY`；正式上线仍受数据库权威、运维审批、真实集成验证约束。