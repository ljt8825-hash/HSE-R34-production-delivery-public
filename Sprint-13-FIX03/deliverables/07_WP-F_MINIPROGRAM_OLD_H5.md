# 07 WP-F 微信小程序与旧 H5 入口盘点及安全过渡

## 1. 微信小程序（只读盘点，未修改）

路径：`D:\WeChatProjects\miniprogram-1`（资产保留，未覆盖、未写入）。

- 类型：TypeScript 微信小程序快速开始项目（`miniprogram-ts-less-quickstart`，依赖仅 `miniprogram-api-typings`），非从零新建。
- 目录：`miniprogram/pages/` 下有 `login、home、check、confirm、detail、done、hazard（含 assign/detail/form/list/rectify/review/todos）、me、password、person、records、rectify、stat、training、vio、noperm` 等页面，已有较完整业务页面。
- 接口面：统一走 `/api/mobile/*`，如 `/api/mobile/auth/login`、`/api/mobile/patrol/meta|submit|records|attach`、`/api/mobile/hazard/submit|list|detail|assign|rectify|review|todos|ai-fill`、`/api/mobile/org/*`、`/api/mobile/roster`、`/api/mobile/upload`、`/api/mobile/photo` 等。
- **关键阻断**：`miniprogram/utils/config.ts` 的 `API_BASE` 指向现有旧 H5 公网域名（旧 H5 Nginx → 127.0.0.1:8787 worker），不是 HSE Express 候选入口；这说明小程序当前依赖旧 H5/旧 Worker 链路。公开包不披露该域名。
- 代码未发现直连 PostgreSQL 的客户端连接；当前通过旧 H5 域名间接触达飞书体系（旧 Worker 直读写飞书）。
- 下一步（需 ChatGPT 主导/审批）：先盘点并补齐 Express `/api/mobile/v1/*` 与旧 `/api/mobile/*` 路径映射及功能对齐，在隔离环境回放小程序接口，再切换 `API_BASE` 到 HSE Express 正式入口；不在本轮修改 D 盘项目，不贸然关闭旧 H5。

## 2. 旧 H5 / 旧 Worker（云端只读盘点，未修改）

### 2.1 运行事实
- systemd `h5-mobile.service`：active running，`/usr/bin/node /opt/h5-mobile/node/server.mjs`，工作目录 `/opt/h5-mobile`。
- `server.mjs`：127.0.0.1:8787 本地服务，静态资源 + `/api/*`、`/wps/*` 代理给 `worker/deploy.js` 的 `worker.fetch(request, env, ctx)`（与 Cloudflare Worker 兼容入口），由 Nginx 443 站点反代 `/` 到 8787。
- `/opt/h5-mobile/worker/` 含 `index.js`、`storage/feishuAdapter.js`、`deploy.js`、`wrangler.toml`；Feishu 适配器导出 `getFsToken/scanRecords/getRecord/searchRecords/createRecords/updateRecord/batchDelete/listFields/ensureField/listTables/uploadMedia/downloadMedia` 等读写方法。
- `/home/ubuntu/h5-mobile.env` 含飞书应用/多维表格/旧 Session/JWT 等配置键名；注释表明其为飞书应用读写多维表格凭据。**本轮仅检查键名，不读取/不输出任何值。**
- 访问活跃度旁证：最近 24 小时 `h5-mobile.service` journal 约 3558 行，其中包含约 337 行含 POST/PUT/DELETE/PATCH 方法或写路径日志；证明旧入口仍承担活跃业务，不能贸然关闭。
- `/opt/hse-readonly` 是旧 `main` 提交 `33c820a2ccca0a1d738546cfc0ade9da475c7cf3`（2026-12-05）的只读 Git 镜像，不是线上 FIX02/FIX03 正式 HSE；`/opt/hse-readonly-api` 仅 127.0.0.1:8790 只读代码 API；云端未发现 HSE 候选部署、未发现生产 PostgreSQL 实例。

### 2.2 旧 H5 直写入口判断：存在且仍在线（P0 风险）
- Worker 写路由清单（只读源码可见）包括：`/api/mobile/patrol/submit`、`/api/mobile/patrol/attach`、`/api/mobile/assign`、`/api/mobile/assign/complete`、`/api/mobile/wx/bind`、`/wps/records/create`、`/api/mobile/hazard/submit|assign|rectify|review`、`/api/mobile/training/submit|onboard/submit|review`、`/api/mobile/upload` 等。
- 其数据落点为飞书多维表格（Feishu adapter `createRecords/updateRecord/uploadMedia`），不是 HSE Express/腾讯云 PG。因此**旧 H5 是当前仍活跃的绕过 Express 直接写飞书入口**，与“飞书仅展示/协作副本、PG 唯一正式底座”目标冲突。
- 未验证替代入口与回滚前，按指令不关闭、不改配置。当前关闭状态：`NOT_RUN / 禁止在替代验证前执行`。

## 3. 安全过渡/关闭方案（待 ChatGPT 审核，生产高风险操作需用户授权）

阶段 0（已完成，只读）：确认旧 H5 运行、写路由、配置键名、活跃度；确认小程序基址依赖旧域名；确认云端无 HSE 候选部署与无生产 PG。
阶段 1（需开发/隔离）：Express 补齐 `/api/mobile/*` 或 `/api/mobile/v1/*` 全量接口与身份/数据范围；用隔离 PG 回放小程序全部页面请求；准备旧 H5 与 Express 读一致性对账（双读比对，不双写）。
阶段 2（需授权/窗口）：切换小程序 `API_BASE` 至 HSE Express 正式入口并发布体验/审核版本；旧 H5 保留只读或停止新写入；Nginx 观察请求日志确认无新写请求。
阶段 3（需 ChatGPT 审核 + 用户生产高风险授权）：在维护窗口关闭旧 H5 写路由或停 `h5-mobile.service`，保留旧代码与配置备份以便回滚；验证小程序/H5 新入口登录、巡查、隐患、三违、上传、统计可用。
回滚：恢复 Nginx 配置/systemd 旧服务/小程序回退旧版本；旧环境文件与代码备份保留；任何关闭前先做记录与回滚演练。

## 4. 结论

- 小程序资产完整且可复用；本轮保持原样。
- 旧 H5 直写入口仍在线且活跃，是生产上线 P0 风险，也是旧 H5 关闭的硬前置；本轮未关闭、未改生产，需后续按上述阶段推进。