# WP-D 小程序适配报告（HSE-PREPRODUCTION-AND-PG-DISCOVERY-02）

## 1. 原项目盘点与复制

- 原始路径：`D:/WeChatProjects/miniprogram-1`（本轮未修改、未覆盖）。
- 复制到独立工作目录：`F:/hse-preproduction-02/worktrees/code/miniprogram-preproduction-02`，并随代码分支 `integration/hse-unified-preproduction-02` 提交。
- 技术栈：原生微信小程序 TypeScript（TS/JS 共 43 个文件经静态转译 0 错）；原页面/组件/UI 保留。
- 原项目 `miniprogram/utils/config.ts` 中 `API_BASE` 指向生产域名（公开证据中已脱敏为 `[REDACTED_PROD_HOST]`）；本轮没有执行任何真实生产 API 请求。

## 2. 已完成的适配

| 文件（复制目录内相对路径） | 修改 |
|---|---|
| `miniprogram/utils/request.ts` | 新增 `toUnifiedApiPath`，把 `/api/mobile/*` 映射到 `/api/mobile/v1/*`（`auth/password` 特判到 `/account/password`，`auth/login` 不映射）；旧页面期望的 `body.data` 顶层字段（`items/records/todos/pending/grids`）展开；上传改为 `/api/mobile/v1/attachments` 并读取 `data.attachmentId`；下载支持数字 ID 签名 URL 与历史 `legacy/:token/url`，对象存储下载不带 Authorization |
| `miniprogram/utils/auth.ts`（新增） | `wechatLogin()` 调 `wx.login` → `/api/wechat-auth/login`；未绑定返回 ticket；`bindEmployee()` 调 `/api/wechat-auth/bind`；`completeLogin()` 保存临时会话后调 `/api/mobile/v1/me` 以服务端员工档案回写会话；不提交角色字段 |
| `miniprogram/pages/login/login.ts` / `login.wxml` | 改为微信一键登录；未绑定步骤展示员工手机号/密码绑定表单 |
| `miniprogram/pages/password/password.ts` | 兼容 v1 改密返回 `data.changed` 而不返回新 token |
| `miniprogram/utils/config.ts` | 新增默认空 `WECHAT_MOCK_LOGIN_CODE`，仅本地预演注入，正式构建必须为空 |

后端配套（同一代码分支）：

- `server/services/wechatBindingService.js`：仅当 `NODE_ENV !== 'production'` 且 `WECHAT_MOCK_LOGIN_ENABLED === 'true'` 且 code 形如 `mock:<openid>` 时返回合成 openid；生产强制忽略 mock，缺真实 secret 返回 503 `WECHAT_CONFIG_MISSING`。
- `server/routes/mobileV1Attachments.js`：新增 `GET /api/mobile/v1/attachments/legacy/:token/url`，按 `legacy_feishu_file_token` 查未删除附件并复用统一下载鉴权；未迁移返回 404 `LEGACY_ATTACHMENT_NOT_MIGRATED`。
- 同步重新生成 `server/db/audit/t3-schema-compat-audit.json`，避免静态审计行号漂移。

## 3. 身份与权限设计

- **微信身份不等于业务权限**：`/api/wechat-auth/login` 只验证微信 code，返回是否已绑定；未绑定必须通过员工手机号/密码调用 `/api/wechat-auth/bind` 绑定真实员工。
- 绑定规则：员工不存在/停用拒绝；已绑定其他 openid 拒绝；绑定关系与账号员工不一致返回冲突；停用员工登录 403。
- 登录成功后用 `/api/mobile/v1/me` 从服务端读取真实员工档案和角色并回写本地会话；客户端不提交 `role`、`userId`、`employeeId` 作为授权依据，服务端 `mobileAuthGuard` 校验 `users.is_active`、员工未软删、绑定 active 一致。
- 小程序仅面向公司内部人员；本轮未开放乡镇/政府/公众注册入口。

## 4. 测试证据

- `tools/miniprogram-static-check.cjs`：10/10 PASS，退出码 0（`evidence/miniprogram-static-check.log`）。
- API 集成中微信/绑定/权限链路：未绑定返回 ticket、错误密码不绑定、正确绑定、停用 403、绑定不一致 409、伪造 actor 不生效、无 token 401（`evidence/preprod-api-integration.log`，36/36 PASS）。
- 真实微信 AppID/Secret 与真实 `wx.login` 联调：**未执行，外部待授权**；不得把 mock 测试写成真机微信通过。

## 5. 未完成/风险

- 真实小程序构建（微信开发者工具）、真机 UI 点击回归、真实 wx.login 联调未做；
- 原项目 `project.config.json` 中 AppID 属项目配置，不是 Secret，公开材料中已对日志/证据脱敏；真实 Secret 从未写入前端或公开证据；
- 统一 `API_BASE` 仍需在发布构建中配置为受控 HTTPS 入口，不能在本轮擅自切换生产域名或小程序正式配置。
