# Sprint-11 工作线 D2 — 小程序只读评估与发布就绪报告

| 项 | 值 |
|---|---|
| 工作线 | Sprint-11 / WP-D（小程序只读评估） |
| 被评估对象（D 盘旧版，**全程只读，未做任何写操作**） | `D:\WeChatProjects\miniprogram-1` |
| 对照基线（仓库 v1 收口版） | `F:\hse-sprint11\worktrees\wp-d-org-miniprogram\miniprogram\miniprogram\` |
| 后端 v1 路由基准 | `server/routes/mobileV1*.js`（Express `/api/mobile/v1/*`、`/api/wechat-auth/*`） |
| 证据目录 | `F:\hse-sprint11\evidence\wp-d-org-miniprogram\miniprogram\` |
| 总体状态 | **PASS_WITH_GAPS**：静态端点映射与文件级缺口已核对完毕；真机 / 开发者工具联调 **NOT_RUN**（工具存在但未启动、无真机）；H5 运行时核对 **NOT_RUN**（本机无该目录）。 |

> 状态词表仅限：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。
> 本轮仅对 D 盘小程序做静态只读检查（读源码、列清单、grep 端点、比对文件哈希），**未修改 D 盘任何文件、未上传、未覆盖、未在开发者工具中打开/编译 D 项目**。

---

## 1. 结论摘要

1. **页面清单与仓库 v1 基线一致**：D 侧与仓库 `app.json` 的 30 个页面完全相同，无页面级缺口。
2. **业务端点路径 1:1 可映射到 v1**：D 侧 56 处 `/api/mobile/*` 调用，除身份登录、改密、附件上传/下载外，均可机械替换为 `/api/mobile/v1/*`；仓库 v1 后端路由已逐一对应（§3）。
3. **核心缺口集中在身份模型、附件模型、请求公共层与环境配置**（§4），不是单纯改 URL 就能收口：
   - 身份：D 为手机号+密码换 token；仓库为 `wx.login` code → 会话 + refreshToken + 微信绑定闭环。
   - 附件：D 用飞书 `file_token`；仓库用私有附件 `attachmentId` + 短时签名 URL。
   - 公共层：D 缺 `api/client.ts`、`api/mobileV1.ts`、`utils/idempotency.ts`。
   - 配置：D 硬编码生产域名、无环境隔离/fail-closed；仓库有 local/test/production 三套环境与运行时校验。
4. **联调状态：NOT_RUN。** 本机已安装微信开发者工具，但按边界未对 D 项目启动；无真机，未做真机联调。
5. **建议分阶段发布**：首批 PC + 统一后端（Express + PG）先行；小程序作为第二阶段，待身份闭环、附件收口、v1 全量回归与真机验收通过后再放开（§7）。

---

## 2. 静态核对范围与方法

### 2.1 D 侧清单（只读）

- 小程序根：`D:\WeChatProjects\miniprogram-1\miniprogram\`；`project.config.json`：appid `wx95fb0d2562b4e5a3`，`miniprogramRoot=miniprogram/`，`libVersion=2.32.3`，TS + less 编译。
- 端点抓取：对 D 侧 `*.ts/*.js` grep `/api/...`，结果存 `d-side-api-calls.txt`（56 行，含文件:行号:源码）。
- 配置：`utils/config.ts` `API_BASE='https://njbkxxhpt.cn'`；`project.private.config.json` `urlCheck=false`。
- 密钥扫描：D 侧源码与配置未发现内嵌 appsecret、AccessKey、生产口令或其他后端域名（grep 命中仅为页面输入框变量 `oldPassword/newPassword/confirmPassword` 与会话标志位）。

### 2.2 仓库 v1 基线

- 端点抓取：仓库 `miniprogram/miniprogram` grep v1 / wechat-auth / auth 调用，存 `repo-v1-api-calls.txt`（74 行）。
- 文件级差异：`diff-files.txt`（仅 D / 仅仓库 / SHA256 不一致清单）；比对脚本 `diff-files.ps1`。
- 后端路由基准：`server/routes/mobileV1Legacy.js`（业务）、`mobileV1Profile.js`（me/menus）、`mobileV1Attachments.js`（附件）、`mobileV1Activities.js`（活动）、`mobileV1.js`（挂载）。

### 2.3 环境与工具探测

| 项 | 结果 |
|---|---|
| 微信开发者工具 | 已安装：`C:\Program Files (x86)\Tencent\微信web开发者工具\微信开发者工具.exe`、`cli.bat`（未启动，未打开 D 项目） |
| 真机 | 本轮无真机接入 |
| H5 `/opt/h5-mobile` | 本机 Windows 不存在（`C:\opt`、`D:\opt`、`/opt` 均无）；仓库内无 h5-mobile 目录 |

---

## 3. D 旧端点 → v1 仓库端点映射表

> 判定口径：以仓库 `server/routes/mobileV1*.js` 实际注册路由为准。"v1 后端已注册"列核对该路由在 `mobileV1Legacy.js` / `mobileV1Profile.js` / `mobileV1Attachments.js` 中存在。

### 3.1 巡查 / 台账 / 隐患 / 组织（路径直接前缀替换）

| D 旧端点（`/api/mobile/*`） | v1 仓库端点（`/api/mobile/v1/*`） | v1 后端已注册 | 备注 |
|---|---|---|---|
| GET /patrol/meta | GET /patrol/meta | ✅ | 巡查元数据 |
| GET /summary | GET /summary | ✅ | 首页汇总 |
| POST /patrol/submit | POST /patrol/submit | ✅ | 巡查提交 |
| GET /patrol/records | GET /patrol/records | ✅ | 台账记录列表/详情（id 或 record_id） |
| POST /patrol/attach | POST /patrol/attach | ✅ | 巡查整改附件 |
| GET /hazard/detail | GET /hazard/detail | ✅ | 隐患详情 |
| GET /hazard/assignable | GET /hazard/assignable | ✅ | 可指派人员 |
| POST /hazard/assign | POST /hazard/assign | ✅ | 隐患指派 |
| POST /hazard/review | POST /hazard/review | ✅ | 隐患复查（仅有权限角色） |
| POST /hazard/ai-fill | POST /hazard/ai-fill | ✅ | AI 辅助填写 |
| POST /hazard/submit | POST /hazard/submit | ✅ | 隐患上报 |
| GET /hazard/list | GET /hazard/list | ✅ | 隐患列表（scope=all 由后端权限/范围约束） |
| POST /hazard/rectify | POST /hazard/rectify | ✅ | 隐患整改 |
| GET /hazard/todos | GET /hazard/todos | ✅ | 个人待办（mobile 守卫，见 D1 报告 §6） |
| GET /inbox | GET /inbox | ✅ | 收件箱 |
| GET /org/subordinates | GET /org/subordinates | ✅ | 下属组织/人员 |
| GET /roster | GET /roster | ✅ | 人员名册（q 搜索） |
| GET /dispatched | GET /dispatched | ✅ | 已派发任务 |
| POST /assign/complete | POST /assign/complete | ✅ | 任务完成 |
| POST /assign | POST /assign | ✅ | 新建指派 |

### 3.2 培训域（路径直接前缀替换）

| D 旧端点 | v1 仓库端点 | v1 后端已注册 |
|---|---|---|
| POST /training/list | POST /training/list | ✅ |
| POST /training/detail | POST /training/detail | ✅ |
| POST /training/review | POST /training/review | ✅ |
| POST /training/submit | POST /training/submit | ✅ |
| POST /training/summary | POST /training/summary | ✅ |
| POST /training/todos | POST /training/todos | ✅ |
| POST /training/inspect/candidates | POST /training/inspect/candidates | ✅ |
| POST /training/onboard/candidates | POST /training/onboard/candidates | ✅ |
| POST /training/onboard/submit | POST /training/onboard/submit | ✅ |

### 3.3 身份 / 个人资料 / 改密 / 附件（模型有差异，非纯前缀替换）

| D 旧端点 | v1 仓库等价 | 差异说明 | 后端已注册 |
|---|---|---|---|
| POST /api/mobile/auth/login（手机号 + 密码） | 无 v1 等价；由 `POST /api/wechat-auth/login`（`wx.login` code）+ `POST /api/wechat-auth/bind`（bindTicket + 账号密码绑定）替代 | **身份模型变更**：D 用账号密码直换 token；仓库走微信 code 登录，未绑定走绑定工单，refreshToken 续期 | ✅ wechat-auth/login、/bind |
| GET /api/mobile/me | GET /api/mobile/v1/me | 返回结构含 user / employee / permissions / personas / menus；权限只来自后端下发 | ✅ |
| POST /api/mobile/auth/password | POST /api/mobile/v1/account/password | 改密端点改名；参数兼容 old/new/confirm | ✅ |
| 退出登录（D 侧无独立调用） | POST /api/auth/logout（带 refreshToken，吊销 access/refresh jti） | 仓库 `mobileV1.ts` logoutWechat；会话清理按 sessionId 精确匹配 | ✅ |
| 上传 `/api/mobile/upload`（返回 `file_token`） | POST `/api/mobile/v1/attachments`（201 成功，返回 `attachmentId`） | **附件模型变更**：飞书 file_token → 私有附件 ID；PG 存元数据，COS/mock 存对象 | ✅ |
| 下载 `/api/mobile/photo?ft=<file_token>` | GET `/api/mobile/v1/attachments/:id/url`（先取短时签名 URL，再校验域名白名单后下载） | 不再由前端拼接直链；下载授权地址经后端业务权限校验 | ✅ |
| —（D 无） | POST /api/wechat-auth/refresh | refreshToken 单飞刷新，401 同会话内重试一次 | ✅ |
| —（D 无） | POST /api/wechat-auth/unbind | 解绑微信（密码校验，401 不误清会话） | ✅ |

### 3.4 未映射 / 需注意

- D 侧 `pages/training/*` 的 `kind=daily / onboard` 分支在 v1 后端 `training/detail`、`onboard/candidates`、`onboard/submit` 中分别对应，迁移时按 kind 分流保持不变。
- D 侧 `hazard/list?scope=all` 仅前端传参；v1 后端是否允许查看全量由角色权限码与行级范围决定（见 D1 报告 §3.2），前端不得自行放大范围。

---

## 4. 缺口清单（D 侧相对 v1 基线）

### 4.1 缺失公共模块（`diff-files.txt`：仅仓库存在）

| 模块 | 作用 |
|---|---|
| `api/client.ts` | 统一业务请求入口：仅放行 `/api/mobile/v1/*`，本地拒绝旧 Worker 路径 / 绝对 URL / 路径穿越；统一响应包络 `buildApiResult`；401 单飞刷新；附件上传固定走 v1 |
| `api/mobileV1.ts` | 微信认证与个人资料/权限菜单类型化封装（login/bind/refresh/unbind/me/logout/权限判定） |
| `utils/idempotency.ts` | 幂等键工具；非 GET 请求注入 `clientRequestId`，防重复提交 |

### 4.2 身份与登录态模型差异

| 维度 | D 旧版 | 仓库 v1 基线 | 风险 |
|---|---|---|---|
| 登录方式 | 手机号 + 密码，`/api/mobile/auth/login` | `wx.login` code → `/api/wechat-auth/login`；未绑定走 bind | 旧登录接口在 Express v1 口径下不是移动端主路径；直连将走不通身份闭环 |
| 会话字段 | `token`、`expiresAt`、`mustChangePassword`、`employee` 快照 | 增加 `sessionId`、`refreshToken`、`permissions`、`personas`、`menus`、`user` | 旧快照结构无法承载刷新与权限下发 |
| 权限来源 | 前端按中文 role / 部门判断入口 | 权限只来自 `me.permissions`，前端不推断 | 旧前端存在越权入口展示风险 |
| 401 处理 | 直接清会话跳登录页 | 同会话单飞刷新一次，失败再清会话；unbind 密码错误不误清 | 旧实现刷新链路缺失 |

### 4.3 附件模型差异

| 维度 | D 旧版 | 仓库 v1 基线 |
|---|---|---|
| 上传端点 | `/api/mobile/upload`，字段 `file`，返回 `file_token` | `/api/mobile/v1/attachments`，可带 `slot`，返回 `attachmentId`，201 判成功 |
| 下载端点 | `/api/mobile/photo?ft=` 直链下载 | `/api/mobile/v1/attachments/:id/url` 取签名 URL，再经 `assertDownloadUrlAllowed` 域名/环境校验 |
| 存储口径 | 飞书 file_token（只读展示副本链路） | PG 存附件元数据与业务关联，COS/mock 存对象；不允许飞书反向覆盖 |

### 4.4 环境与域名配置差异

| 维度 | D 旧版 | 仓库 v1 基线 |
|---|---|---|
| 基址 | 硬编码 `https://njbkxxhpt.cn` | `MP_BUILD_CONFIG` 分 local / test / production；默认 local 指向回环 |
| fail-closed | 无 | 环境值未知、基址缺失/非法、主机不匹配、运行时 envVersion 不符一律抛错拒绝启动 |
| 生产约束 | 无显式约束 | production 必须 env=production + productionEnabled=true + release envVersion + HTTPS + 白名单主机精确匹配 |
| 下载 URL 校验 | 无 | local/test 禁公网/生产域名；production 必须公网 HTTPS |

### 4.5 响应包络与错误码

- D 侧：`{ success, data }`，401/429 前端分支判断。
- v1：`{ code, success, message, errorCode?, data }`；业务错误码如 `EMPLOYEE_NOT_BOUND`、`WECHAT_BINDING_REQUIRED`、`LEGACY_WORKER_FORBIDDEN`、`NON_V1_PATH_FORBIDDEN`。迁移时页面需按 v1 包络与 errorCode 提示。

### 4.6 其余文件级差异（SHA256 不一致，`diff-files.txt`）

`app.ts`、各页面 `.ts/.wxml`、`utils/api.ts / config.ts / request.ts / session.ts` 等 35 个共享文件哈希不一致，主体为上述公共层、身份、附件、配置改造的连带差异；页面业务流程（巡查、隐患上报/整改/复查、培训、待办、人员名册）在 v1 基线中保留。

---

## 5. 微信开发者工具 / 真机联调状态：NOT_RUN

- 工具探测：本机已安装微信开发者工具（`cli.bat` 与主程序存在）。
- 未执行：未在工具中打开 D 项目、未编译、未上传预览、未勾选/修改任何 D 项目配置；本轮无真机接入。
- 结论：**小程序真机与模拟器联调 NOT_RUN**。上述端点映射、缺口与包络结论均为静态只读比对结果，未经运行时验证。

## 6. H5 边界核对

- `/opt/h5-mobile` 为 Linux 路径，本机 Windows 不存在；仓库内亦无独立 h5-mobile 目录。**H5 运行时核对 NOT_RUN**。
- 仓库内旧 H5/Worker 目录 `grid-mobile-cloudflare`：只读核对 `frontend/config.js`，`API_BASE=''`（同源 Pages Functions 反代，不直连 workers.dev），配置注释明确记录 workers.dev 国内被墙与无 `WORKER_SESSION_SECRET` 的教训；未发现硬编码生产写入后端域名。
- 本轮未对 Cloudflare Pages / Worker 做任何部署、改配置或写入操作。

---

## 7. 分阶段发布方案

### 7.1 第一阶段：PC + 统一后端（Express + PostgreSQL）

**目标**：桌面端（PC 看板 / 管理台）与统一 API 入口、PG 数据底座先行收口，小程序与旧 H5 暂不切流。

**前置条件**：
- Express 作为唯一业务 API 入口；PG 为唯一正式业务数据底座；Outbox 同事务写入、Worker 异步幂等同步飞书，飞书仅只读副本。
- PC 端全部业务请求进入 Express `/api/...`；隐患主表 `public.hazards` 唯一；无新旧接口并行写入。
- D1 报告中的隔离、角色边界、员工绑定在隔离库回归通过；生产准入门禁单独评审，不以代码通过/合并代替生产 READY。

**验收清单（第一阶段）**：
1. PC 登录、隐患上报/查询/整改/复查/关闭、统计、人员与组织查询在 Express + PG 上走通，数据落 PG。
2. 跨组织行级隔离在生产账号体系下复核（admin/hse_manager 不受限、production 收敛子树、越权读写拒绝且未落库）。
3. 附件元数据落 PG、对象落 COS/mock；无飞书反向覆盖。
4. 配置与密钥扫描通过：无生产密钥/个人信息硬编码；环境隔离 fail-closed。

### 7.2 第二阶段：小程序（v1 收口版）

**前置条件（满足后再放开小程序）**：
1. **身份闭环**：以仓库 v1 的 `wx.login` code + wechat-auth login/bind/refresh/unbind 替换旧手机号密码登录；会话带 sessionId/refreshToken/permissions；权限只来自后端 `me.permissions`。
2. **附件收口**：上传改 `/api/mobile/v1/attachments`（attachmentId），下载改 `/api/mobile/v1/attachments/:id/url` 签名链路；下线 `/api/mobile/upload`、`/api/mobile/photo?ft=` 与 file_token 透传。
3. **公共层落地**：补齐 `api/client.ts`、`api/mobileV1.ts`、`utils/idempotency.ts`；全部业务请求经 client 放行 v1，本地拒绝旧 Worker 路径。
4. **配置隔离**：采用 v1 `MP_BUILD_CONFIG` local/test/production fail-closed；生产基址白名单精确匹配；下载 URL 域名校验生效。
5. **端点迁移**：按 §3 映射表逐页替换；培训 daily/onboard 分流、`scope=all` 由后端权限约束保持不变。
6. **回归证据**：v1 全量 Jest 通过；隔离库双组织 E2E 复跑；待办员工绑定三类（绑定/未绑员工/未绑微信）回归通过。

**验收清单（第二阶段，真机 + 模拟器）**：
1. 微信开发者工具可编译 v1 项目；local 环境连回环、test 连私网，不触达生产域名。
2. 真机：微信 code 登录 → 绑定 → 待办/隐患上报/整改/附件上传下载/培训流程走通；401 刷新与退出登出符合预期。
3. 权限矩阵：production 只见本单位；无权限入口不展示、不可直达；grid_inspector 仅巡查域。
4. 附件：上传返回 attachmentId，下载走签名 URL；旧 file_token 链路不再被调用。
5. 弱网/重复提交：幂等键生效，不产生重复隐患/待办/培训记录。
6. 生产发布前：envVersion=release、HTTPS、白名单主机、隐私与域名清单在小程序后台配置完成。

### 7.3 不在本轮范围

- 不修改 D 盘旧版小程序；不对其做编译、预览或上传。
- 不部署、不切流、不改 Cloudflare / Nginx / 生产域名配置。
- H5（`/opt/h5-mobile`）待其代码目录在本机可访问后，另起只读核对与迁移评估。

---

## 8. 证据索引

| 文件 | 内容 |
|---|---|
| `miniprogram/d-side-api-calls.txt` | D 侧全部 `/api/...` 调用（文件:行号:源码，56 条） |
| `miniprogram/repo-v1-api-calls.txt` | 仓库 v1 / wechat-auth / auth 调用清单（74 条） |
| `miniprogram/d-side-file-list.txt` | D 侧文件清单 |
| `miniprogram/d-side-config.txt` | D 侧配置（API_BASE、appid、urlCheck） |
| `miniprogram/diff-files.txt` | 仅 D / 仅仓库 / SHA256 不一致清单 |
| `miniprogram/diff-files.ps1` | 文件比对脚本 |
| `miniprogram/server-v1-routes.txt` | 后端 v1 注册路由清单 |
