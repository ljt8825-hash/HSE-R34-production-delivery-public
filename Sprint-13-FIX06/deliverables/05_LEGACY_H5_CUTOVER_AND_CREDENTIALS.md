# 05 旧 H5 切换准备与生产凭据只读审计

## 1. 旧 H5（`/opt/h5-mobile`）只读盘点

盘点依据：`logs/cloud-inventory-fix06.log`、`private/h5-readonly/server.mjs`、`worker-deploy.js`、`config.js`、`app.js`、`units.txt`、`envkeys.txt`（源码本地只读副本，不进入公开包）。

### 1.1 部署与入口

- 进程：`h5-mobile.service` active/enabled，`/usr/bin/node /opt/h5-mobile/node/server.mjs`，以 `www-data` 运行，只监听 `127.0.0.1:8787`。
- Nginx 正式站点启用 `/etc/nginx/sites-enabled/h5-mobile`，`server_name njbkxxhpt.cn www.njbkxxhpt.cn`，80/443 终止后 `location / { proxy_pass http://127.0.0.1:8787; }`。
- 前端静态页位于 `/opt/h5-mobile/frontend`：`index.html`、`login.html`、`check.html`、`detail.html`、`records.html`、`patrol.html`，以及 `check.app.js`、`train.app.js`、`app.js`、`config.js`、`sw.js` 等。
- Node 包装器把 `/api/*`、`/wps/*` 请求交给打包的 `worker/deploy.js`（旧 Cloudflare Worker 兼容层），其余静态托管。

### 1.2 实际接口清单

- 认证/身份：`POST /api/mobile/auth/login`（手机号+可推导初始密码/飞书身份表密码哈希）、`POST /api/mobile/auth/logout`、`POST /api/mobile/auth/password`、`GET /api/mobile/me`、`GET /api/mobile/org/subordinates`、`GET /api/mobile/org/towns`、`GET /api/mobile/org/teams`、`GET /api/mobile/roster`、`GET /api/mobile/geo/regeo`。
- 巡查/上传：`GET /api/mobile/patrol/meta`、`POST /api/mobile/patrol/submit`、`POST /api/mobile/patrol/attach`、`GET /api/mobile/patrol/records`、`POST /api/mobile/upload`（飞书 drive media → file_token）、`GET /api/mobile/photo`。
- 隐患：`POST /api/mobile/hazard/submit`、`POST /api/mobile/hazard/ai-fill`、`GET /api/mobile/hazard/list`、`GET /api/mobile/hazard/detail`、`GET /api/mobile/hazard/assignable`、`POST /api/mobile/hazard/assign`、`GET /api/mobile/hazard/todos`、`POST /api/mobile/hazard/rectify`、`POST /api/mobile/hazard/review`。
- 派发/统计/绑定：`POST /api/mobile/assign`、`GET /api/mobile/inbox`、`GET /api/mobile/dispatched`、`GET /api/mobile/summary`、`POST /api/mobile/assign/complete`、`GET /api/mobile/wx/status`、`POST /api/mobile/wx/bind`。
- 培训：`/api/mobile/training/*`（日常培训/入职培训/安环审核相关 handler）。
- 历史代理：`POST /wps/records/create`（仍为飞书主台账 records create 代理；受 `JWT_VERIFY_SECRET` 验签和改密门禁约束）。

### 1.3 数据写入路径判定

- 旧 H5 的 Node 运行时注释明确“不连接 5876 / PostgreSQL，本进程只读飞书”；实际 `worker/deploy.js` 使用飞书适配器（`FS_APP_TOKEN`、表 ID、`FS_APP_SECRET`）向外写飞书多维表格：
  - 巡查/派发写入 `H5员工日常不安全行为台账` 主台账；
  - 隐患 submit/assign/rectify/review 写入飞书隐患表；
  - 上传走飞书 drive media；
  - 改密码写飞书身份表“密码哈希/密码修改时间”列；
  - `/wps/records/create` 写飞书主台账。
- 结论：**旧 H5 仍存在绕过 Express/PG 直写飞书的正式业务路径**，不能作为 PG 正式底座入口；替代入口验证前不得关闭旧 H5。

### 1.4 与 HSE Express 移动端 API 的差异

- 旧 H5 为 `/api/mobile/*`（无 `v1`），Express 移动端为 `/api/mobile/v1/*`（`/api/mobile/v1/me`、`/roster`、`/org/subordinates`、`/org/towns`、`/org/teams`、`/hazard/list`、`/hazard/todos`、`/hazard/submit|assign|rectify|review`、`/patrol/meta`、`/summary`、`/inbox`、`/attachments` 等）。
- 旧 H5 写入目标是飞书；Express 写入腾讯云 PostgreSQL 并在同事务写 `pg_sync_outbox`，Worker 异步同步飞书只读副本。
- 小程序改造需将 `API_BASE` 从旧 H5 域名/`/api/mobile/*` 切换至 Express 正式域名 `/api/mobile/v1/*`，并按已核对合同做接口路径/字段映射；本轮未修改 D 盘小程序源目录。

## 2. 切换与回滚方案（待审批，不执行）

1. **切换前**：完成 Express 生产只读库/正式库基础、备份、`/api/health` 与移动端核心接口回归；保留旧 H5 `h5-mobile.service`、Nginx 配置、`/opt/h5-mobile` 原样。
2. **并行验证**：在隔离环境/候选域名使用小程序测试包对 `/api/mobile/v1/*` 做登录、身份绑定、组织权限、隐患完整闭环、附件上传/取图、Outbox 落库联调；真机微信测试通过前不关闭旧 H5。
3. **切换步骤（需变更审批）**：发布新小程序版本或灰度 `API_BASE`；验证请求只进入 Express 并落 PG（核验 `hazards`/Outbox/审计记录），飞书只读副本由 Worker 异步更新；观察错误率、Outbox 积压与重复提交。
4. **回滚条件/步骤**：若认证绑定、业务写入或权限出现异常，立即将小程序 `API_BASE` 切回旧 H5（保留旧 H5 服务/Nginx 不动），停止进一步放量；不修改生产数据库结构、不删除已写入 PG 数据；记录切换窗口双写/重放风险与补偿清单。
5. **当前状态**：旧 H5 切换准备 `PASS`（只读盘点、差异、验证与回滚方案完成）；实际切换 `NOT_RUN`；旧 H5 保持 active。

## 3. 生产凭据只读审计

审计范围：`/etc/h5-mobile/h5-mobile.env`（key 名称与长度/短指纹，不输出原文）、systemd 单元、`/opt/hse-readonly-api` 文件、仓库与隔离测试配置。

| 凭据/配置 | 是否存在 | 用途 | 权限/风险 |
|---|---|---|---|
| `FS_APP_ID` / `FS_APP_SECRET` | 是（H5 env） | 旧 H5 访问飞书开放平台 | 32 字节应用密钥，读写多维表格；旧 H5 进程以 `www-data` 可读 env；若泄露可操作飞书应用数据；需轮换评估 |
| `FS_APP_TOKEN`、`FS_*_TABLE_ID` | 是（wrangler vars 与 env） | 飞书多维表格 base/table 标识 | 非密钥但指向生产 base，需防测试环境污染 |
| `WORKER_SESSION_SECRET` | 是（H5 env，长度 96） | 旧 H5 移动端 Session 自签名 | 高权限会话密钥；与本地隔离测试 JWT 指纹不匹配（无复用证据）；建议分批轮换 |
| `JWT_VERIFY_SECRET` | 是（H5 env，长度 96） | 旧 H5 `/wps/records/create` 验本地 HSE JWT | 历史代理校验密钥；建议切换前评估停用/轮换 |
| 旧 H5 `WX_APP_TOKEN` | 未配置（注释占位） | 微信推送 | 当前静默降级，无密钥暴露面 |
| `/opt/hse-readonly-api/token`、`signing-key` | 是（0600 ubuntu） | 内部只读代码访问接口 | 仅本机服务使用，权限 600；不在公开报告披露值 |
| 生产数据库账号/连接串 | 未发现 | — | 腾讯云无 PG 环境文件/进程/psql，无法核验生产数据库角色是否复用历史测试口令；列为外部阻断 |
| 仓库/隔离测试凭据 | 本地隔离 secrets（不公开） | 本地 PG/JWT 测试 | 与 H5 env 密钥短指纹均不匹配；未发现复用 |

- 未输出任何 secret 原值；`private/h5-readonly/secret-fingerprints.txt` 仅保存长度与短 SHA256 前缀且不进入公开包。
- 生产凭据审计结论：`PARTIAL — EXTERNAL_BLOCKED`（已盘点云端服务凭据存在性、用途、风险与是否与测试凭据复用；生产 DB 凭据因无只读入口/凭据清单无法核验）。

### 分批轮换建议（未经批准不执行）

1. 先轮换 `JWT_VERIFY_SECRET` / `WORKER_SESSION_SECRET`（影响旧 H5 会话，可选维护窗口；观察旧 H5 登录与 `/wps/records/create`）；
2. 再轮换飞书 `FS_APP_SECRET`（需飞书开放平台管理员审批，影响旧 H5 与现有 Worker/飞书同步；先建新应用密钥/双密钥验证，未通过前不吊销旧密钥）；
3. 若后续发现生产 PG 角色复用历史测试口令：先创建新只读/业务账号、更新候选与正式服务环境、验证连接后轮换旧账号；
4. 所有轮换均需变更记录、影响评估与回滚预案，不得在本轮私自修改生产凭据。
