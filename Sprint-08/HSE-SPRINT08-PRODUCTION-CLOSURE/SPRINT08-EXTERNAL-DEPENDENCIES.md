# Sprint-08 外部依赖与接口边界清单

> 本清单只做主体系统与双数据底座/外部系统之间的接口适配盘点；本轮**未建设/修改** PostgreSQL 权威 Schema、Outbox、Worker 同步逻辑或飞书同步机制，也未连接生产数据库或外部服务。

## 1. 外部依赖清单

| 编号 | 外部依赖/接口不匹配项 | 位置 | 影响 | 需要谁处理 | 本轮动作 |
| ---: | --- | --- | --- | --- | --- |
| ED-01 | H5 仍调用旧 `/api/mobile/*`，后端仍为飞书多维表格 Cloudflare Worker（含 `STORAGE_BACKEND` 固定飞书、`legacy-write-guard.js` 等） | `grid-mobile-cloudflare/frontend`、`grid-mobile-cloudflare/worker` | 绕过统一 Express/PG 唯一权威，存在飞书直写；不符合双底座边界 | 双底座任务/独立负责人 | 只读识别；未修改，未在本轮迁移 |
| ED-02 | D 盘现有小程序 `D:\WeChatProjects\miniprogram-1` 仍使用旧 `/api/mobile/*` | 本机 D 盘已有项目 | 与候选小程序的 `/api/mobile/v1/*` 不一致；如直接发布该版本会命中旧接口 | 小程序负责人/项目负责人 | 只读识别；未修改、未覆盖；待确认上线使用版本 |
| ED-03 | PC 开发代理默认 `http://127.0.0.1:5800` 与本地 API 默认 `PORT=5666` 不一致 | `安全看板vben/apps/web-antd/vite.config.ts` 第 10–59 行、`server/app.js` | 仅影响本地开发联调；生产由 Nginx 代理，不受此默认值影响 | 前端/后端开发 | 登记；未修改（避免扩大范围） |
| ED-04 | 生产 Nginx 上游原为不存在服务名 `backend:3000` | `deploy/nginx.conf` 第 18 行 vs `deploy/docker-compose.production.yml` 服务 `hse-backend` | Docker 网络内解析失败会导致前端健康检查/API 502 | 工程/运维 | **已修复**为 `hse-backend:3000` 并加静态回归测试；未运行 compose |
| ED-05 | 旧角色命名 `safety_manager` 残留在配置/备份/部分前端文档与历史注释 | `server/config/hseRules/*`、备份文件、部分历史文档/注释 | 非法/无效角色命名风险；合法角色应为 `hse_manager`；`auth-gate.unit.test.js` 已将 `safety_manager` 作为 dirtyRoles 拒绝 | 配置/历史资料所有者 | 未引入；保留合法 `hse_manager`；登记清理项 |
| ED-06 | 飞书应用权限、目标表映射、只读展示副本同步 | 双底座任务；`FEISHU_SYNC_ENABLED`、`FEISHU_SYNC_ALLOWED_TARGETS`、`FEISHU_OUTBOX_TARGET_MAP` | Worker 生产启动 fail-closed，需要真实飞书凭据/映射才可运行；本轮不连接外部服务 | 双底座/飞书管理员 | 仅静态确认 Worker 配置要求；无外部调用 |
| ED-07 | 对象存储（COS）与上传文件 | 生产 compose 目前挂载 `uploads_data` 卷；切 COS 后改只读/闲置；附件元数据在 PG | 影响生产文件存储拓扑与部署配置 | 运维/双底座 | 未改；列入发布前检查 |
| ED-08 | 生产 PostgreSQL 版本/角色/权限、BASE DDL | 生产库/DBA | 无法确认兼容性与最小权限 | DBA | 未连接；沿用只读 SQL 模板与签字要求 |
| ED-09 | 生产备份/恢复/RPO/RTO | 生产运维/DBA | 无法确认真实可恢复性 | DBA/运维 | 未执行；列入审批与发布清单 |
| ED-10 | 测试账号轮换 | 测试管理员 | 存在旧测试账号凭据生命周期风险 | 测试管理员 | 未轮换、未创建/修改账号 |
| ED-11 | 历史文档敏感信息 finding `docs/191副/_index.md:29` | 历史文档/文档所有者 | 历史 finding 未关闭；不得修改历史风险原文、不得降低扫描灵敏度 | 文档所有者 | 保持 OPEN；未输出明文、未修改 |
| ED-12 | 用户逐阶段生产授权与发布窗口 | 用户 | 所有生产部署/迁移/切流/回滚动作前置条件 | 项目用户 | 保持未授权状态；本轮无生产操作 |

## 2. 主体系统调用的数据接口与边界

| 调用侧 | 接口前缀 | 权威后端 | 是否发现绕过统一业务接口的直写 | 结论 |
| --- | --- | --- | --- | --- |
| PC 管理端 | `/api`、`/uploads`、`/ws` | 统一 Express（生产 Nginx 同源代理到 `hse-backend:3000`） | 未发现直接写飞书/PG 的业务代码 | 生产代理已修复；真实浏览器联调 `NOT_RUN` |
| 仓库候选小程序 | `/api/mobile/v1/*` | 统一 Express（`authMiddleware` + `mobileAuthGuard` 后挂载） | 未发现直接写飞书/PG | 静态核验通过；真机联调 `NOT_RUN` |
| D 盘旧小程序 | 旧 `/api/mobile/*` | 旧接口/Worker | 不在候选范围 | 外部待确认，不覆盖 |
| H5 | 旧 `/api/mobile/*` | Cloudflare Worker → 飞书多维表格 | **存在旧 Worker 飞书后端直写路径** | 外部依赖/阻断，需迁移 |
| 双底座 Worker | Outbox → 飞书只读副本 | 双底座任务负责 | 本轮未改 Outbox/Worker/飞书同步实现 | 不重复建设；遵守 PG 唯一权威 |

## 3. 异常处理、接口返回与调用约定（只读检查要点）

- 移动端统一入口先鉴权，返回 401/403 由 `authMiddleware`/`mobileAuthGuard` 处理；本轮未修改认证与返回契约。
- PC 生产经 Nginx 反向代理，同源 `/api` 请求到 `hse-backend:3000`；`deploy/nginx/hse.conf` 为主机部署备选（`127.0.0.1:3000`），本次未修改。
- H5 旧 Worker 与统一 Express 的响应结构、路径前缀、鉴权方式尚未对齐，属于未来双底座迁移的接口适配项，不在本轮修改。
- 本轮未修改 PostgreSQL 权威 Schema、未执行历史数据迁移、未建设 Outbox/Worker/飞书同步机制。

## 4. 责任边界建议

1. H5/Cloudflare Worker 与 D 盘旧小程序的迁移归属需由项目负责人明确分配至双底座或独立任务，不与主体重构混合施工。
2. 生产数据库、备份、测试账号、飞书/COS 等外部项必须由对应责任方提供签字或实测证据后，才允许解除 Sprint-08 阻断。
3. 在外部依赖未关闭前，主体系统保持候选状态，生产准入 `BLOCKED`。