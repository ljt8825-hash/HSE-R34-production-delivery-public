# FIX05 未验证项清单（UNVERIFIED-ITEMS）

说明：以下项目本轮**未执行或未取得真实证据**，不得在最终回执/上线审批中表述为通过。

| 编号 | 未验证项 | 状态 | 原因/缺口 | 需要什么才能验证 | 当前替代证据（仅辅助，不等于真实验证） |
|---|---|---|---|---|---|
| U01 | 生产腾讯云 PostgreSQL 只读审计/兼容性 | NOT_RUN | 无生产只读账号/网络/DBA 窗口；禁止未授权连接 | 只读数据库账号、堡垒机/网络、DBA 执行窗口 | 本地隔离 PG 双库（有表/空库）验证 `PRODUCTION-PG-READONLY-AUDIT.sql` 41 条语句均可只读执行（`readonly-audit-sql-validation.json`） |
| U02 | 生产库迁移执行与回滚演练 | NOT_RUN（且禁止） | 生产迁移未审批；执行器只允许 test 库；无生产备份/PITR 验证 | DBA 审批、生产只读审计、隔离预演、备份/PITR 演练 | 本地 `run-migrations.cjs --status` 只读输出（测试库 9 条账本记录，但含额外测试表导致 structuralCheck.ok=false，仅证明只读状态工具可运行） |
| U03 | 生产服务部署、systemd 加载、重启、切流 | NOT_RUN（且禁止） | 无生产主机操作授权/SSH；Windows 环境无法验证 Linux systemd | 生产主机只读盘点权限 + 预发 Linux 主机 + 部署审批 | 模板静态校验 `deploy-template-validation.json` exit 0；本地 Windows 真实 Express 启动验证（`local-express-readiness.json`） |
| U04 | Nginx 实机配置、`nginx -t`、TLS 证书链、旧 H5 路由共存 | NOT_RUN（且禁止修改） | 无生产 Nginx 配置读取权限；新域名/证书未定 | 只读盘点 `/etc/nginx` 全量配置、证书路径、旧路由清单；独立预发环境 | Nginx 草案模板仅静态检查；未应用 |
| U05 | 腾讯云 PG TLS 真实连接（CA/证书校验） | NOT_RUN | 无生产 DB/CA；本地 PG 为 trust 无 SSL | 提供 CA 证书路径与测试 TLS 端口/账号 | 单元测试覆盖 `buildSslConfig` 的 CA 读取、`rejectUnauthorized` 默认 true、显式关闭分支；未做真实 TLS 握手 |
| U06 | 生产备份恢复与 PITR 演练 | NOT_RUN | 无生产备份/WAL/恢复实例权限 | DBA 提供备份与隔离恢复环境 | 方案见 `PG-MIGRATION-ROLLBACK-PLAN.md` 第 8 节 |
| U07 | 微信真实登录/code2session/绑定/解绑/真机 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 缺 AppID/AppSecret/HTTPS 白名单/测试员工 | 微信测试资源（见外部资源清单） | 本地 JWT 模拟 `/api/mobile/v1/me` 无 token 401、未绑定 403 `EMPLOYEE_NOT_BOUND`；不是真实微信联调 |
| U08 | 飞书真实租户 Outbox 同步/限流/重试/死信/对账 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 缺飞书测试租户、表副本、应用权限、业务字段映射 | 飞书测试资源 + 审批 | 静态审计 34 findings、Worker 配置 fail-closed 契约单元测试（既有 Jest）；未调用真实飞书 API |
| U09 | 旧 Cloudflare Worker 生产实际部署/环境变量/下线状态 | NOT_RUN | 无 Cloudflare 账号/只读权限；本轮禁止外部变更 | Cloudflare 只读盘点 + 下线/隔离审批 | 仓库静态审计确认 `feishuAdapter.js` 具直写能力且默认守卫关闭；不代表生产环境变量已确认关闭 |
| U10 | 旧 H5 / 旧只读 API 生产实际路由与写入口 | NOT_RUN | 无生产主机/Nginx/访问日志权限 | 生产只读盘点与访问日志统计 | 仓库文档记录旧 `h5-mobile.service` 与旧目录；仅文档事实，未经本轮核实 |
| U11 | COS 真实上传/下载/签名 URL/过期/越权/GC | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 缺隔离测试桶与最小权限子账号 | COS 测试桶与子账号（见外部资源清单） | 本地存储与附件相关既有单测通过；非真实 COS |
| U12 | 历史数据真实来源导出、行数、字段字典、全量/抽样对账 | NOT_RUN（且禁止向正式 PG 写入） | 无飞书/旧 H5/旧 Worker 只读权限；真实导出未生成 | 来源只读导出授权与迁移方案审批 | `r04-legacy-migration.cjs` 代码审查与矩阵静态 24/24；`HISTORICAL-DATA-MIGRATION-MAP.md` 映射为方案 |
| U13 | 员工/组织/用户/微信绑定/巡检/隐患正式表迁移自动化 | 未实现/NOT_RUN | 现有 `r04-legacy-migration.cjs` 正式写入仅覆盖活动/培训与附件 staging；其余实体仅控制面 staging | 新增并审批各实体映射脚本、隔离库演练与对账 | 代码事实审查；不得将路由矩阵 v1 全覆盖误认为历史数据已迁移 |
| U14 | 生产日志脱敏/监控告警实际配置 | 未验证 | 无生产部署/监控账号；代码日志未做全量敏感信息扫描 | 生产只读配置盘点 + 日志抽样审查 | 模板规定 journald/告警建议；未验证 |
| U15 | Vben PC 生产构建产物与同源托管 | 未验证 | 未生成/校验 release 内 `web/` 构建产物 | 前端构建产物 + 校验哈希 + 预发访问 | `SERVE_DIST/FRONTEND_DIST_DIR` 逻辑已审查；本地验证未带完整前端 dist 做真实页面回归 |
| U16 | `TRUST_PROXY`/代理层数、限流、上传上限实际行为 | 未验证 | 依赖生产 Nginx 层数与业务附件大小审批 | 生产只读盘点与预发压测 | 模板注释说明不设 `TRUST_PROXY="1"`；未做生产反代联调 |
| U17 | 全量 Jest 之外的集成/E2E 全量套件 | `r03-pg` 单测运行了 schema-status 但专用库名/夹具不匹配，结果不计 PASS；完整 integration/E2E 未全套执行 | 需要专用 `test_*` 数据库夹具与时间；本轮重点为静态准备和全量单元测试 | 在隔离 fixture 库运行既有 integration/E2E 套件并留存原始日志 | 见 `TEST-RESULTS.md`；失败日志保留，不覆盖 |

## 结论

未验证项主要集中在**生产真实环境只读盘点、外部账号联调、真实历史数据迁移和 Linux/网络/TLS 实机部署**。这些均为外部授权/资源依赖，不是本地代码或测试可以替代的；最终状态不得宣布生产 READY。
