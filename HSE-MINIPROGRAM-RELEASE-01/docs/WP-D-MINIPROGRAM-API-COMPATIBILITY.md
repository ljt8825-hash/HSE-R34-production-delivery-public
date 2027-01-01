# WP-D 小程序 API 兼容矩阵（34 个旧路径 + 4 个统一新增端点 = 38 项）

## 口径说明

原项目 `D:/WeChatProjects/miniprogram-1` 全量扫描实际得到 **34 个唯一 `/api/mobile/*` 路径**（不是 38 个旧路径）。本轮按任务口径把“38 个端点”拆成：34 个旧路径逐项 + 4 个统一新增端点（微信登录、员工绑定、附件上传、附件授权下载），共 38 行，不虚构不存在的旧路径。

状态定义：

- **可直接兼容**：候选 v1 已有同语义处理，旧页面在统一 `request.ts` 做路径映射与顶层响应展开后即可工作；
- **需要请求适配**：接口存在但上传/下载/登录响应结构或流程需要适配，已在复制的候选小程序中修改；
- **需要后端补充**：候选无后端能力（本轮无）；
- **暂不支持**：明确不可迁移（本轮无）。

## 38 项完整清单

| # | 原旧端点（来自原小程序扫描） | 候选目标 / 适配 | 状态 | 说明 |
|---:|---|---|---|---|
| 1 | `POST /api/mobile/assign` | `/api/mobile/v1/assign` | 可直接兼容 | 统一 request 映射 + data 顶层展开 |
| 2 | `POST /api/mobile/assign/complete` | `/api/mobile/v1/assign/complete` | 可直接兼容 | 同上 |
| 3 | `POST /api/mobile/auth/login` | `POST /api/wechat-auth/login`（未绑定再 `/api/wechat-auth/bind`） | 需要请求适配 | 改为微信登录 + 员工绑定；不信任客户端角色 |
| 4 | `POST /api/mobile/auth/password` | `/api/mobile/v1/account/password` | 需要请求适配 | v1 返回 `data.changed` 不返回新 token，已改页面 |
| 5 | `GET /api/mobile/dispatched` | `/api/mobile/v1/dispatched` | 可直接兼容 | 统一 request 映射 |
| 6 | `POST /api/mobile/hazard/ai-fill` | `/api/mobile/v1/hazard/ai-fill` | 可直接兼容 | 统一 request 映射 |
| 7 | `POST /api/mobile/hazard/assign` | `/api/mobile/v1/hazard/assign` | 可直接兼容 | 统一 request 映射 |
| 8 | `GET /api/mobile/hazard/assignable` | `/api/mobile/v1/hazard/assignable` | 可直接兼容 | 服务端权限控制 |
| 9 | `GET /api/mobile/hazard/detail?id=` | `/api/mobile/v1/hazard/detail?id=` | 可直接兼容 | 查询参数保留 |
| 10 | `GET /api/mobile/hazard/list` | `/api/mobile/v1/hazard/list` | 可直接兼容 | 含 `scope=all` 等查询参数 |
| 11 | `POST /api/mobile/hazard/rectify` | `/api/mobile/v1/hazard/rectify` | 可直接兼容 | 统一 request 映射 |
| 12 | `POST /api/mobile/hazard/review` | `/api/mobile/v1/hazard/review` | 可直接兼容 | 统一 request 映射 |
| 13 | `POST /api/mobile/hazard/submit` | `/api/mobile/v1/hazard/submit` | 可直接兼容 | 服务端 actor 覆盖客户端字段 |
| 14 | `GET /api/mobile/hazard/todos` | `/api/mobile/v1/hazard/todos` | 可直接兼容 | 顶层展开 `items/todos` |
| 15 | `GET /api/mobile/inbox` | `/api/mobile/v1/inbox` | 可直接兼容 | 顶层展开 |
| 16 | `GET /api/mobile/me` | `/api/mobile/v1/me` | 可直接兼容 | 绑定后回写服务端员工档案/角色 |
| 17 | `GET /api/mobile/org/subordinates` | `/api/mobile/v1/org/subordinates` | 可直接兼容 | 含 `under=` 查询参数 |
| 18 | `POST /api/mobile/patrol/attach` | `/api/mobile/v1/patrol/attach` | 可直接兼容 | 附件 ID 由上传接口返回 |
| 19 | `GET /api/mobile/patrol/meta` | `/api/mobile/v1/patrol/meta` | 可直接兼容 | 统一 request 映射 |
| 20 | `GET /api/mobile/patrol/records` | `/api/mobile/v1/patrol/records` | 可直接兼容 | 含 `id=`/`offset=` 查询参数 |
| 21 | `POST /api/mobile/patrol/submit` | `/api/mobile/v1/patrol/submit` | 可直接兼容 | 支持附件 ID |
| 22 | 原 `/api/mobile/photo`（照片下载） | `/api/mobile/v1/attachments/:id/url`；历史 token 用 `/api/mobile/v1/attachments/legacy/:token/url` | 需要请求适配 | 数字 ID 或历史飞书 token 先换签名 URL，再下载且不带 Authorization 到对象存储 |
| 23 | `GET /api/mobile/roster` | `/api/mobile/v1/roster` | 可直接兼容 | 含 `q=` 查询参数 |
| 24 | `GET /api/mobile/summary` | `/api/mobile/v1/summary` | 可直接兼容 | 顶层展开 |
| 25 | `POST /api/mobile/training/detail` | `/api/mobile/v1/training/detail` | 可直接兼容 | 统一 request 映射 |
| 26 | `POST /api/mobile/training/inspect/candidates` | `/api/mobile/v1/training/inspect/candidates` | 可直接兼容 | 统一 request 映射 |
| 27 | `POST /api/mobile/training/list` | `/api/mobile/v1/training/list` | 可直接兼容 | 顶层展开 |
| 28 | `POST /api/mobile/training/onboard/candidates` | `/api/mobile/v1/training/onboard/candidates` | 可直接兼容 | 统一 request 映射 |
| 29 | `POST /api/mobile/training/onboard/submit` | `/api/mobile/v1/training/onboard/submit` | 可直接兼容 | 统一 request 映射 |
| 30 | `POST /api/mobile/training/review` | `/api/mobile/v1/training/review` | 可直接兼容 | 服务端审核权限 |
| 31 | `POST /api/mobile/training/submit` | `/api/mobile/v1/training/submit` | 可直接兼容 | 统一 request 映射 |
| 32 | `POST /api/mobile/training/summary` | `/api/mobile/v1/training/summary` | 可直接兼容 | 顶层展开 |
| 33 | `POST /api/mobile/training/todos` | `/api/mobile/v1/training/todos` | 可直接兼容 | 顶层展开 |
| 34 | `POST /api/mobile/upload` | `POST /api/mobile/v1/attachments` | 需要请求适配 | 改为 `data.attachmentId`，业务提交引用附件 ID |
| 35 | —（统一新增） | `POST /api/wechat-auth/login` | 新增统一能力，已接入 | 返回绑定 ticket 或会话；生产禁用 mock |
| 36 | —（统一新增） | `POST /api/wechat-auth/bind` | 新增统一能力，已接入 | 员工手机号/密码绑定真实员工账号，停用员工拒绝 |
| 37 | —（统一新增） | `POST /api/mobile/v1/attachments` | 新增统一能力，已接入 | 私有对象存储上传，需登录；slot/文件校验 |
| 38 | —（统一新增） | `GET /api/mobile/v1/attachments/:id/url` + `GET /api/mobile/v1/attachments/legacy/:token/url` | 新增统一能力，已接入 | 服务端鉴权后返回签名 URL；历史 token 未迁移返回 404 |

## 差异与未闭环

- 旧小程序路径中 `photo/upload` 已被统一附件模型替换；旧 `auth/login` 替换为微信绑定登录。除上述 5 个需请求适配的入口外，其余 29 个旧路径映射后由候选 v1 处理器覆盖（统一 `request.ts` 完成路径映射与旧响应 `body.data` 顶层展开）。
- 真实微信 AppID/Secret 未取得，`wx.login` 真实换取 openid 的联调未执行，属于 `EXTERNAL_APPROVAL_REQUIRED`；当前仅用本地 mock 登录验证接口与权限。
- 历史 `file_token` 若未在 `biz_attachments.legacy_feishu_file_token` 完成迁移映射，会返回 `LEGACY_ATTACHMENT_NOT_MIGRATED`，需先完成 WP-E 的真实迁移与对账。

## FIX03 复核补充（2027-01-01）

- FIX02/FIX03 候选小程序已整体迁移到 `/api/mobile/v1/*` 与 `/api/wechat-auth/*`，历史 38 项兼容矩阵仍逐项适用；本轮未改 D 盘原始小程序。
- 本地隔离 Express+PG E2E 35/35 覆盖登录/绑定、附件、隐患全生命周期、巡查、培训列表/待办/汇总、PC↔小程序互通；AI fill 明确返回 503，不伪造结果。
- 真实微信/真实飞书联调标记 `EXTERNAL_BLOCKED`；未把统一 v1 路由存在等同于生产验证通过。
