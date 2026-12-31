# WP-E：D 盘微信小程序现有成果盘点与复用评估

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 盘点时间：2026-12-31（UTC+8）
- 盘点对象：`D:\WeChatProjects\miniprogram-1`
- 操作边界：**只读盘点；未修改、未覆盖、未重建该目录，未修改正式小程序配置，未上传/发布小程序。**
- 原始证据：`evidence/WP-E-miniprogram-inventory-raw.log`（采集退出码 0）

## 1. 项目概况（VERIFIED）

| 项 | 实际值 |
|---|---|
| 根目录 | `D:\WeChatProjects\miniprogram-1` |
| 文件数 / 总大小 | `157` 个文件 / `1,329,792` bytes |
| 主要扩展名 | `.ts` 52、`.json` 38、`.less` 33、`.wxml` 32、`.md` 2 |
| 技术栈 | 微信小程序原生 + TypeScript + Less；`project.config.json` 启用 `typescript`/`less` 编译插件；库版本 `2.32.3`；`miniprogram-api-typings` devDependency |
| 目录 | `miniprogram/`（源码）、`spec/`、`typings/`；根 `package.json` 为 `miniprogram-ts-less-quickstart`，无运行依赖、无构建脚本 |
| 页面数 | `app.json` 注册 **30** 个页面 |
| 实际功能域 | 登录/改密、首页汇总、巡查上报、记录台账、隐患全流程（列表/登记/AI 填充/派发/待办/整改/复核）、任务派发、培训（首页/上报/入职/乡镇/管理员/列表/详情/待办/检查）、个人中心/统计/三违/人员/无权限 |
| 导航 | 底部 4 tab：首页、巡查、台账、我的；窗口标题“昼巡日课本” |
| AppID | `project.config.json` 中有 AppID（公开材料不复述具体值）；无 `app_secret` 等敏感配置 |

页面清单（30）：`pages/home/home`、`pages/check/check`、`pages/records/records`、`pages/me/me`、`pages/login/login`、`pages/password/password`、`pages/detail/detail`、`pages/stat/stat`、`pages/vio/vio`、`pages/person/person`、`pages/confirm/confirm`、`pages/rectify/rectify`、`pages/done/done`、`pages/noperm/noperm`、`pages/hazard/{list,form,detail,assign,todos,rectify,review}`、`pages/training/{home,form,onboard,towns,admins,list,detail,todos,inspect}`。

## 2. 已有接口、请求封装与身份认证（VERIFIED）

### 2.1 接口基址与请求封装

- `miniprogram/utils/config.ts`：`API_BASE = 'https://njbkxxhpt.cn'`；`APP_VERSION='1.0.0'`；`MAX_PHOTOS=3`。
- `miniprogram/utils/request.ts`：统一封装 `wx.request`，默认携带 `Authorization: Bearer <session.token>`；`auth:false` 用于公开登录；401 清理会话并 `reLaunch` 登录页；`uploadPhoto` 使用 `wx.uploadFile` 访问 `/api/mobile/upload`，`downloadPhoto` 访问 `/api/mobile/photo?ft=`。
- `miniprogram/utils/session.ts`：会话存本地存储 `hse_mp_session`；保存 token、expiresAt、mustChangePassword、employee（employee_code/name/department/position/grid_level/role/superior/env）；`requireSession()` 无会话时跳登录页。
- `miniprogram/utils/api.ts`：对 `request` 薄封装，统一 `res.status===200 && body.success` 判定与错误文案。

### 2.2 登录与身份

- `pages/login/login.ts`：手机号 + 密码调用 `POST /api/mobile/auth/login`（`auth:false`）；成功后保存 token/employee，支持强制改密；错误码 401/429/403 有业务提示。
- `app.ts` 注释明确：**“不做 wx.login 自动换 token：当前版本使用手机号 + 密码登录，后续接入微信一键登录时在此处补充 openid 绑定流程。”**
- 全局扫描 `wx.login|openid|unionid|getUserProfile|getPhoneNumber|cloud.callFunction` 只在 `app.ts` 注释中命中，**不存在真实 `wx.login` 调用或 OpenID 绑定实现**。
- 权限判断主要在小程序端按 `session.employee.role`/`department` 决定页面入口和按钮（如 `role === '公司管理' || role === '经理'` 派发角色；`role === '管理员'` 等）；**客户端角色字段不可作为安全边界，必须由后端实时身份与数据权限强制校验。**
- 小程序只供公司内部人员使用：当前没有公开注册页，登录依赖已有员工手机号/密码；但 **微信身份与公司员工身份的可靠绑定尚未建立**，不能把“拥有手机号密码”当作微信实名身份。

### 2.3 当前小程序使用的 `/api/mobile/*` 端点（38 个去重路径模板，含查询串形式）

```
/api/mobile/auth/login
/api/mobile/auth/password
/api/mobile/me
/api/mobile/summary
/api/mobile/inbox
/api/mobile/assign
/api/mobile/assign/complete
/api/mobile/dispatched
/api/mobile/roster
/api/mobile/org/subordinates
/api/mobile/patrol/meta
/api/mobile/patrol/submit
/api/mobile/patrol/attach
/api/mobile/patrol/records
/api/mobile/hazard/submit
/api/mobile/hazard/ai-fill
/api/mobile/hazard/list
/api/mobile/hazard/detail
/api/mobile/hazard/assignable
/api/mobile/hazard/assign
/api/mobile/hazard/todos
/api/mobile/hazard/rectify
/api/mobile/hazard/review
/api/mobile/training/detail
/api/mobile/training/list
/api/mobile/training/submit
/api/mobile/training/summary
/api/mobile/training/todos
/api/mobile/training/inspect/candidates
/api/mobile/training/onboard/candidates
/api/mobile/training/onboard/submit
/api/mobile/training/review
/api/mobile/upload
/api/mobile/photo?ft=
```

（实际去重计数为 38 个字符串模板，含 `?scope=all`、`?q=`、`?id=` 等查询变体。）

### 2.4 当前数据写入目标

- 小程序所有请求基址是 `https://njbkxxhpt.cn`；生产该域名当前由 Nginx 443 反代到 `127.0.0.1:8787` 的旧 H5/Worker（见 WP-B/WP-D）；
- 因此当前小程序的业务数据（巡查、隐患、培训、附件 token、任务等）**经旧 Worker 写入飞书多维表格**，不是 HSE Express，也不是 PostgreSQL；
- 小程序 `request.ts` 里直接上传到 `/api/mobile/upload`，返回 `file_token`（飞书 file_token 语义）；附件 token 随业务提交到旧 Worker/飞书。

## 3. 硬编码密钥、测试账号与越权风险（VERIFIED / RISK）

- 关键词扫描：`app_secret=0`、`tenant_access_token=0`、`secret=0`、`AKIA=0`、`sk-=0`；`Bearer ` 仅作为 `request.ts`/`request` 拼接的认证头模板出现 4 处；未发现硬编码应用密钥、飞书 tenant token、云厂商 AK/SK、外部 API 密钥。
- 未发现硬编码测试账号/默认密码；登录表单无预填密码。
- `project.private.config.json` 中 `urlCheck: false`、`compileHotReLoad: true` 等为本地开发者工具设置（非生产运行时密钥），但说明本地开发侧未强制域名校验；上线前应按正式微信后台合法域名配置核验。
- 风险：
  1. **客户端角色/权限判断可被篡改**：如 `isDispatchRole`、`trainingEnabled` 等只影响 UI；必须依赖后端按 `req.employee` 实时校验（候选 Express 的 `mobileAuthGuard` 已做员工/账号状态实时校验，但旧 Worker 侧未统一）。
  2. **旧 Worker 自签会话**：手机号 + 密码换旧 Worker Session JWT；旧 Worker 与 Express 的 JWT 受众、权限模型、账号状态校验不同，存在迁移窗口双令牌/双权限风险。
  3. **无微信 OpenID 绑定**：当前无法证明“操作者=微信绑定员工”，存在账号共享/密码转交风险；也不能满足候选 Express `/api/mobile/v1` 的 active 微信绑定守卫。
  4. **旧 H5 曾保存记住密码到 localStorage**（不属本小程序，但同一旧链路）；小程序本身只存 session token，不存明文密码。
  5. **员工、网格长、项目管理人员权限**：当前只按 employee.role/department 在前端做显示级控制；后端旧 Worker 是否逐接口校验项目/乡镇/部门范围未在本轮逐接口证明；收口/迁移前必须做真实负向权限测试（越权访问、跨乡镇、跨部门、离职员工、未绑定微信）。

## 4. 与候选 Express API 的接口差异（基于 `c0f23a18` 工作树）

候选 `server/app.js`（第 430-434 行）已挂载：

- `/api/mobile/auth`（`routes/mobileAuth.js`）：手机号 + 密码登录、改密；**普通 PC 同构 JWT**；生产环境按手机号锁定，失败锁定 15 分钟。
- `/api/wechat-auth`（`routes/wechatAuth.js`）：R03 微信 OpenID 绑定相关入口。
- `/api/mobile/v1`（`routes/mobileV1.js`）：统一移动端契约；`router.use(mobileAuthGuard)` 后挂载 profile/legacy/attachments/activities。
- `/api/admin/outbox`：Outbox 管理与重放（仅 admin/system_admin）。

### 4.1 候选 `/api/mobile/v1` 路由清单（`routes/mobileV1*.js`）

| 模块 | 路由 |
|---|---|
| `mobileV1Profile.js` | `GET /me`、`GET /menus` |
| `mobileV1Legacy.js` | `POST /account/password`、`GET /roster`、`GET /org/subordinates`；隐患：`GET /hazard/detail`、`GET /hazard/list`、`POST /hazard/ai-fill`、`POST /hazard/assign`、`GET /hazard/assignable`、`POST /hazard/rectify`、`POST /hazard/review`、`POST /hazard/submit`、`GET /hazard/todos`；巡查：`GET /patrol/meta`、`GET /patrol/records`、`POST /patrol/attach`、`POST /patrol/submit`；任务：`POST /assign`、`POST /assign/complete`、`GET /dispatched`、`GET /summary`、`GET /inbox`；培训：`POST /training/{detail,list,submit,summary,todos,inspect/candidates,onboard/candidates,onboard/submit,review}` |
| `mobileV1Attachments.js` | `POST /attachments`（上传，COS）、`GET /attachments/:id/url`（获取访问 URL） |
| `mobileV1Activities.js` | `POST /activities`（活动批次提交）、`POST /activities/:id/void` |

### 4.2 迁移缺口对照表

| 小程序当前调用 | 候选对应接口 | 结论 |
|---|---|---|
| `POST /api/mobile/auth/login` | `POST /api/mobile/auth/login`（候选同路径，但身份链为 `users.phone → users.employee_id → employee`；JWT 为 Express JWT） | 路径相同，**响应/令牌结构与旧 Worker 不同**，需联调 |
| `POST /api/mobile/auth/password` | `POST /api/mobile/v1/account/password` | 路径不同，需要客户端改造 |
| `GET /api/mobile/me` | `GET /api/mobile/v1/me` | 路径不同，且返回契约需适配 |
| `/api/mobile/roster`、`org/subordinates` | `/api/mobile/v1/roster`、`org/subordinates` | 有对应但需改基址/字段契约定制 |
| `/api/mobile/org/towns`、`/api/mobile/org/teams` | 候选 `mobileV1Legacy` 中未发现对应路由（可能由 `/menus`/其他数据替代） | **缺口，需补齐或客户端适配** |
| `/api/mobile/geo/regeo` | 候选 `mobileV1Legacy` 未发现对应路由 | **缺口，需补齐** |
| 巡查/任务/汇总/待办/培训/隐患端点 | `/api/mobile/v1/...` 同名子路径（不含 `/api/mobile` 前缀） | 大部分有对应，但需逐字段契约测试 |
| `POST /api/mobile/upload` | `POST /api/mobile/v1/attachments`（multipart，slot, COS） | 协议/返回 ID 体系不同（飞书 file_token → COS 附件 id），需改造上传组件 |
| `GET /api/mobile/photo?ft=` | `GET /api/mobile/v1/attachments/:id/url` | 同上，需改造下载/预览 |
| 旧 `/api/mobile/auth/password` 等 | 候选的 `/api/mobile/v1/account/password` | 需客户端改造 |
| 未实现 `wx.login` / OpenID 绑定 | 候选 `/api/mobile/v1` 强制 `mobileAuthGuard`：必须存在当前 AppID 的 **active `wechat_user_bindings`** 记录，且 token iat 不早于绑定时间 | **关键阻断：D 盘小程序直接接入会 401 `WECHAT_BINDING_REQUIRED`** |

### 4.3 身份绑定可靠性结论

- 当前 D 盘小程序：**无微信 OpenID 绑定实现**；`app.ts` 明确以手机号+密码为当前登录方式。
- 候选 Express：
  - 手机号+密码登录生成 JWT，但 `/api/mobile/v1` 的 `mobileAuthGuard` 会实时查 `public.wechat_user_bindings`，要求 active 绑定，并校验 `users.employee_id`、员工未软删、账号未锁定、token iat 与绑定时间一致；
  - 未绑定用户访问 `/api/mobile/v1` 会 401；绑定员工不一致会 409；旧 token 早于绑定时间会 401。
- 因此当前 D 盘小程序**不能直接切换**到候选 Express `/api/mobile/v1`；需新增 `/api/wechat-auth` 绑定流程、微信 `wx.login`/code 换 OpenID、绑定票据与会话刷新（具体实现按候选 R03 契约），并完成内部员工身份/角色映射验证。

## 5. 已有成果复用建议

| 类别 | 可直接复用/可保留 | 需适配 |
|---|---|---|
| 页面与业务交互（30 页 TS/WXML/Less） | 结构、表单、列表、照片网格、培训/隐患流程 UI 可保留作为参考/基础 | API base、path、请求响应结构、错误码、登录态/改密流程 |
| 请求封装（request.ts） | 401 处理、超时、上传/下载封装模式可保留 | 改为统一 API base + `/api/mobile/v1` 路径；上传/下载换成 COS 附件协议；兼容新旧会话 |
| 登录页 | 手机号+密码 UI 可复用 | 增加微信绑定/一键登录入口（`wx.login` → code → 后端换 OpenID/绑定票据 → 刷新 token） |
| 角色显示 | 现有 role/department 展示逻辑可复用 | 权限必须以后端 `employeeIdentity` 返回为准；补齐网格长/项目管理人员内部权限测试 |
| 旧实现隔离 | 保留 D 盘原项目不动 | 新版本在独立分支/新项目目录开发；未经测试不覆盖 `D:\WeChatProjects\miniprogram-1` |

## 6. WP-E 结论

```
MINIPROGRAM_REUSE_BASE = EXISTING_157_FILES_30_PAGES_38_ENDPOINTS
CURRENT_WRITE_TARGET = LEGACY_WORKER -> FEISHU (NOT EXPRESS / NOT PG)
HARDCODED_SECRETS = NONE_FOUND
WECHAT_OPENID_BINDING = NOT_IMPLEMENTED (phone+password only)
DIRECT_SWITCH_TO_CANDIDATE_EXPRESS_V1 = NO (endpoint & binding gaps)
```

**建议**：不要把 D 盘小程序直接当作“可切换到统一 Express”的现成客户端；先把 API 差异和微信绑定作为独立适配任务，完成内部人员权限负向测试后再纳入统一上线；本任务不修改原小程序目录。
