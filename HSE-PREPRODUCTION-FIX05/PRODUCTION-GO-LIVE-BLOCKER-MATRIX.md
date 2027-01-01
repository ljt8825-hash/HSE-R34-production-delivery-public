# FIX05 生产上线阻断矩阵（PRODUCTION-GO-LIVE-BLOCKER-MATRIX）

最终状态口径：`CODE_STATUS` / `LOCAL_TEST_STATUS` / `PRODUCTION_READINESS` / `EXTERNAL_APPROVAL_REQUIRED` / `GO_LIVE_DECISION` 分别报告，**不因本地测试通过宣布生产 READY**。

## 1. 阻断矩阵

| ID | 阻断项 | 级别 | 当前状态 | 现有证据/缺口 | 解除条件（最小动作） | 责任方 | 解除后可推进 |
|---|---|---|---|---|---|---|---|
| B01 | 生产 PG 未做只读审计，兼容性未知 | P0 | OPEN / NOT_RUN | 无生产只读账号/网络；审计 SQL 已在本地双库验证 | 提供只读 DB 账号与网络，执行 `PRODUCTION-PG-READONLY-AUDIT.sql` 并保存结果；逐项处理 A7/A7B/A7C/A8/A9/A10/D 组异常 | DBA/云管理员 + 研发 | 形成真实兼容性判定；决定是否需要前置兼容迁移 |
| B02 | 生产迁移执行路径未获批；现有执行器拒绝生产库名 | P0 | OPEN / NOT_RUN | `run-migrations.cjs` 仅允许 `test_*/*_test`；生产数据重、无回滚演练 | DBA 审批生产迁移窗口与执行方案（含备份/PITR 演练）；在隔离库完整预演 000–011 | DBA + 发布负责人 | 迁移执行审批；空库/现有库迁移实施 |
| B03 | 生产主机/Nginx/systemd/旧 H5/旧 Worker 未只读盘点；部署未执行 | P0 | OPEN / NOT_RUN | Windows 本地仅静态模板校验+本地 Express 验证；无生产主机访问 | 提供生产主机只读盘点权限；确认现有服务/Nginx/证书/旧路由/旧 Worker 部署；Linux 预发演练 systemd+Nginx+回滚 | 运维 | 应用生产部署变更/申请新域名 TLS |
| B04 | 旧 Cloudflare Worker `feishuAdapter.js` 仍具直接写飞书能力，绕过 Outbox | P0 | OPEN / 外部授权 | 静态审计 finding：legacy_runtime_direct_writer；默认守卫关闭不等于生产已关闭 | Cloudflare 只读确认生产部署与环境变量；审批下线或隔离旧 Worker/撤销生产飞书写凭据；确认旧写路由不可达 | 运维/飞书管理员/业务 | 飞书只读展示副本架构成立；才允许进入真实飞书联调后的开启审批 |
| B05 | 真实飞书测试租户/表副本/应用权限/字段映射未提供 | P0（阻断同步能力上线） | OPEN / EXTERNAL_APPROVAL_REQUIRED | 无真实联调；字段映射未配置（fail-closed） | 提供独立测试租户、表副本、最小权限 App、业务确认字段映射；验证幂等/重试/死信/对账；审批生产目标映射 | 飞书管理员 + 业务负责人 | Worker 才可申请开启；否则 FEISHU_SYNC_ENABLED 保持 false |
| B06 | 微信真实登录/绑定未联调：缺 AppID/AppSecret/HTTPS 白名单/测试员工 | P0（阻断小程序生产上线） | OPEN / EXTERNAL_APPROVAL_REQUIRED | 仅本地 JWT 模拟；真实真机未跑 | 提供测试资源并按清单跑登录→绑定→权限→解绑→审计 | 小程序管理员 + 业务 + 运维 | 小程序生产入口可申请切流/发布 |
| B07 | 域名/TLS/新入口规划未定 | P0（阻断部署与真机） | OPEN / EXTERNAL_APPROVAL_REQUIRED | Nginx 模板未应用，域名/证书占位符未替换 | 确定独立子域（优先）或同域路由方案，申请/确认 TLS 证书与 DNS 变更审批 | 业务/运维/域名管理员 | 配置 Nginx TLS 并预发验证 |
| B08 | 历史数据真实来源/映射/迁移脚本覆盖不足 | P1（阻断历史数据迁移） | OPEN / NOT_RUN | 无真实只读导出；`r04-legacy-migration` 正式写入只覆盖活动/培训与附件 staging | 提供只读导出；补齐员工/组织/用户/绑定/巡检/隐患正式表迁移脚本并在隔离库演练；建立全量/抽样对账 | 业务 + 研发 + DBA | 历史数据迁移实施与新入口切流 |
| B09 | COS 隔离测试未做，生产模板保持 local | P1（仅阻断 COS 驱动上线，不阻断 local 候选） | OPEN / EXTERNAL_APPROVAL_REQUIRED | 无隔离桶/子账号；本地仅 local/既有单测 | 提供隔离 COS 桶与最小权限子账号，跑上传/下载/签名 URL/过期/越权/GC/生命周期 | 云管理员 + 研发 | 附件使用 COS 驱动上线审批 |
| B10 | Vben PC 生产构建产物未校验/未纳入 release | P1（阻断 PC 生产体验验收） | OPEN | 仅检查 `SERVE_DIST` 逻辑；无 release `web/` 产物 | 构建并校验 Vben 产物，放入隔离 release，在预发与本地/真机验证页面与 API | 前端/发布负责人 | PC 端上线验收 |
| B11 | 生产 TLS 真实连接未验证（本地 PG trust） | P1 | OPEN / NOT_RUN | 本地无 TLS；单元测试覆盖配置逻辑 | 提供 CA/测试 TLS 端点，验证 `DB_SSL=true` + `DB_SSL_CA_PATH` 握手与证书校验 | DBA/云管理员 | 启用生产 TLS 连接 |
| B12 | 备份恢复/PITR 未演练 | P0（迁移前置） | OPEN / NOT_RUN | 无生产备份/恢复实例权限 | DBA 提供备份与隔离恢复演练记录（RTO/RPO/时间点） | DBA | 迁移窗口审批 |
| B13 | 完整 integration/E2E 未全量执行；专用 fixture 库未齐 | P1（证据完整性） | OPEN / 部分 NOT_RUN | 全量 Jest 单元已跑；schema-status 集成因数据库夹具不匹配失败（日志保留）；外部联调未跑 | 在专用 `test_*` 夹具库运行所需集成/E2E 并保留日志 | 研发/测试 | 本地证据完整度提升（不替代生产真实验证） |
| B14 | 生产配置与示例漂移/WPS 外部写路由 | P0（若误配置） | OPEN / 部署前检查 | `server/.env.example` 含 `WPS_GRID_SYNC=true`；`/api/wps/dbsheet/integration-test|cleanup` 具外部写删；模板默认关闭且 WPS 凭证空 | 上线前只读检查生产 env 与进程环境：WPS 关闭/凭证为空；不使用示例值；必要时后续代码层移除/禁用该管理写路由（本轮不重构） | 运维 + 研发 | 防止误启 WPS 外部写与第二数据源 |
| B15 | 日志脱敏/监控告警实际配置未验证 | P2 | OPEN / NOT_RUN | 仅模板建议，无生产监控配置 | 预发验证日志不含密钥/token；接入 systemd/journal/health/DB 就绪告警 | 运维 + 研发 | 生产可观测性验收 |
| B16 | 生产切换旧入口关闭/回滚方案未演练 | P0（切流前置） | OPEN / NOT_RUN | 旧 H5/旧 Worker 实际依赖未盘点；无切流演练 | 只读盘点旧入口调用；准备旧入口只读/关闭与回退脚本/公告窗口并演练 | 运维 + 业务 | 正式切流审批 |

## 2. 哪些阻断已通过代码或隔离环境证据解决？

| 已缓解项 | 证据 | 边界 |
|---|---|---|
| 生产只读审计 SQL 替代不安全历史草案 | `PRODUCTION-PG-READONLY-AUDIT.sql` 41 条语句/40 个 check_id；本地满库+空库只读执行通过，静态 0 违规（`readonly-audit-sql-validation.json`） | 仅工具可用性；**未执行生产审计**，B01 仍 OPEN |
| Express 忽略 `HOST` 始终监听 0.0.0.0 | `server/app.js` 修复 + 本地真实启动验证 `HOST=127.0.0.1` 仅回环监听（`local-express-readiness.json`） | 本地验证；生产部署未执行（B03 OPEN） |
| 连接池参数硬编码、DB TLS 不支持 | `server/utils/deployConfig.js` + `server/config/db.js`；4 单测通过；Worker 连接池同步支持 SSL | 真实 TLS 握手未验证（B11） |
| Health scheduler 硬编码启用、生产调度器误启风险 | `isHealthCheckSchedulerEnabled` 可通过 env 关闭；生产模板关闭调度器/WPS/飞书/Outbox | 模板未在生产应用；需部署时核验（B14） |
| 匿名 `/api/health` 被误当 DB 就绪探针的风险 | 本地实测 DB 不可达时匿名 health 仍 200；部署脚本要求管理员 JWT `/api/postgres/status` HTTP 200 且 `online=true` | 脚本未在 Linux 实机执行 |
| 仅有静态 API 清单、旧/新路由边界不清 | 自动盘点 107 挂载/544 唯一路由，人工核验关键链路（`EXPRESS-API-INVENTORY.md`） | 生产实际 Nginx/流量未盘点（B03/B16） |
| 飞书直接写入路径审计 | 静态审计 34 findings，唯一允许生产写端 `feishuBitableClient.js`；旧 Worker 直写列阻断 | 旧 Worker 下线/隔离未执行（B04 OPEN）；真实租户未联调（B05 OPEN） |
| 部署模板/脚本默认安全 | `validate-deploy-templates.cjs` 通过；默认 PLAN_ONLY、调度/同步默认关闭、密钥空值 | 未实机部署（B03/B07） |
| 历史迁移映射初稿 | `HISTORICAL-DATA-MIGRATION-MAP.md`、矩阵 24/24、`r04` 代码事实审查 | 真实数据未导出/未迁移；多实体自动化未实现（B08 OPEN） |

## 3. 仍依赖真实外部资源的事项

- 生产只读 PG 审计（B01）与 DBA 迁移/回滚/备份 PITR 审批（B02/B12）；
- 生产主机/Nginx/systemd 只读盘点与部署窗口（B03/B07/B16）；
- 旧 Cloudflare Worker 只读确认与下线/隔离（B04）；
- 微信测试 AppID/AppSecret/HTTPS 白名单/测试员工（B06）；
- 飞书测试租户/表副本/最小权限应用/字段映射（B05）；
- 隔离 COS 桶/MIN 权限子账号（B09）；
- 生产 CA/TLS 测试端点（B11）。

## 4. 当前状态判定（不得自行宣布 READY）

- `CODE_STATUS`: **PASS_WITH_GAPS**（代码/模板/脚本与本地验证完成；评审发现并修复了 HOST、TLS/连接池、scheduler、部署模板等本地上线准备缺口；无生产部署/迁移代码执行）
- `LOCAL_TEST_STATUS`: 见 `TEST-RESULTS.md`（全量 Jest 与专项本地验证结果；首轮失败日志保留，重跑日志单独保留）
- `PRODUCTION_READINESS`: **NOT_READY**（P0 阻断 B01–B08、B12、B14、B16 等未关闭）
- `EXTERNAL_APPROVAL_REQUIRED`: **YES**（生产只读账号/主机盘点/DBA 窗口/旧 Worker 下线/微信/飞书/COS/域名证书）
- `GO_LIVE_DECISION`: **NO_GO（NOT_READY）** — 仅可进入 ChatGPT 独立验收；不得部署、迁移、切流或宣布生产 READY。
