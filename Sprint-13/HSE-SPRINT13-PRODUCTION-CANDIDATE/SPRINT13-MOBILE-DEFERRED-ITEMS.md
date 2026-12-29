# SPRINT13-MOBILE-DEFERRED-ITEMS — 小程序 / H5 延后项与后续独立发布条件（WP-G）

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13 WP-G：移动端隔离、契约/安全边界复核、延后清单与独立发布条件 |
| 候选基线 | `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`） |
| 本 WP worktree | `F:\hse-sprint13\worktrees\wp-g-scope`，分支 `sprint13/wp-g-scope`；本轮未删/覆盖/重建小程序成果，未写 D 盘，未改源码 |
| 证据目录 | `F:\hse-sprint13\evidence\wp-g-scope\` |
| 总体状态 | **PASS_WITH_GAPS**：静态契约、隔离契约、后端单测、开发者工具编译（沿用 Sprint-12）具备条件；模拟器/真机/真实 wx.code/H5 主机侧 **NOT_RUN**；生产准入 **BLOCKED / NOT_READY** |

> 状态词表：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED。`NOT_RUN` 不计 PASS。本报告不把隔离/静态结果宣称为生产 READY；未启动微信开发者工具/真机，未连生产环境。

---

## 1. 复核范围与边界

- 只读复核仓库内 `miniprogram/`（v1 收口版，79 个 `.ts/.js/.json` 源文件，不含 `typings/`）与移动后端：`server/routes/mobileV1.js`、`mobileV1Profile.js`、`mobileV1Legacy.js`、`mobileV1Attachments.js`、`mobileV1Activities.js`、`wechatAuth.js`、`mobileAuth.js`、`server/middleware/mobileAuth.js`、`server/services/{wechatBindingService,attachmentService,activityService,mobileV1OpsService}.js`。
- 与 Sprint-12 基线 `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` 的移动前端/后端代码 diff：**空**（`git diff --stat 14f7a4c6 eca8730 -- miniprogram/ server/routes/mobileV1*.js wechatAuth.js mobileAuth.js` 无输出）。
- 隔离复测：仅对 Sprint-13 WP-F 隔离库 `test_hse_sprint13_gate` 做 SELECT 只读核对；未写库、未 DROP、未重建其他 WP 的库；未启动 Express / PG 进程；未连 5432 / 腾讯云 / 生产库。
- D 盘 `D:\WeChatProjects\miniprogram-1`（旧版）只读参考，未写入、未生成、未覆盖。

## 2. v1 契约复核（Sprint-12 的 56 条在 Sprint-13 代码是否仍成立）

### 2.1 本轮复跑结果（审计脚本 `server/scripts/audit-miniprogram-mobile-calls.cjs`）

| 指标 | Sprint-13 复跑 | Sprint-12 记录 | 判定 |
| --- | --- | --- | --- |
| Express v1 路由数 | 36 | 36 | 一致 |
| 小程序 v1 调用行 | 56 | 56 | 一致 |
| 去重 v1 路径 | 33 | 33 | 一致 |
| 旧 `/api/mobile/*`（非 v1）调用行 | 0 | 0 | 一致 |
| 未匹配调用 | 0 | 0 | 一致 |
| 契约违规 | 0 | 0 | 一致 |
| 参数告警 | 0 | 0 | 一致 |
| 未解决业务问题 | 0 | 0 | 一致 |
| 迁移矩阵 | `ok=true`，24 项，0 缺失 | `ok=true` | 一致 |
| `cutover_ready` | **true** | true | 成立 |

**结论**：Sprint-12 的 56 条 v1 调用契约（方法 + 路径 + 动态参数 + 业务参数消费）在 Sprint-13 基线 `eca8730` 代码上**仍全部成立**；无新增旧链路调用、无未解决业务问题。证据：`contract-audit-sprint13.json`。

### 2.2 后端单测复核（5 套件，沿用 Sprint-12 范围）

| 套件 | 结果 |
| --- | --- |
| `r03-closure-wechat-auth.unit.test.js`（微信绑定身份与移动端认证闭环） | PASS |
| `r03-attachments.unit.test.js`（附件授权/存储/签名/校验） | PASS |
| `fix01-idempotency-fingerprint.unit.test.js`（幂等键指纹/重放/并发） | PASS |
| `fixup01-miniprogram-env-isolation.unit.test.js`（小程序 API 环境隔离） | PASS |
| `sprint07-fix05-miniprogram-contract-audit.unit.test.js`（接口契约门禁） | PASS |

**合计 78 测试全部 PASS**（日志 `F:\hse-sprint13\logs\wp-g-jest-unit.log`，exit 0）。与 Sprint-12 记录一致。

## 3. 安全边界审查发现

| 维度 | 状态 | 发现与证据坐标 |
| --- | --- | --- |
| 硬编码密钥/令牌 | **PASS** | 小程序与移动后端未检出 appSecret / apiKey / `sk-` 密钥 / Bearer 长令牌 / 明文密码；微信 secret 由 `process.env.WX_MINIPROGRAM_SECRET || WX_MINIPROGRAM_APPSECRET` 注入，缺失时 code2Session 抛 503 `WECHAT_CONFIG_MISSING`（fail-closed，不回退 mock）。`wechatBindingService.js:47-50` |
| 硬编码域名/IP | **PASS_WITH_GAPS** | 小程序源码 URL 仅含 config.ts 生产白名单常量 `njbkxxhpt.cn`、local/test 回环 `127.0.0.1:3000/3100`、sitemap 微信文档链接；未出现旧 H5 域名 `grid1ns.dpdns.org`、`workers.dev` 直连或公网 IP。生产域名归属/证书/边缘路由需用户在微信后台与生产侧确认。`utils/config.ts:37-50` |
| 调试开关/控制台 | **PASS** | 小程序源码未检出 `console.log/debug`、`enableDebug`、`debug=true`；后端仅 `console.warn/error` 诊断，附件内部异常不回传 SQL/堆栈/密钥原文。`mobileV1Attachments.js:30-35` |
| 身份认证边界 | **PASS** | 全局 `authMiddleware`(JWT+黑名单+`users.is_active`) 后再经 `mobileAuthGuard`：实时 `resolveAuthenticatedEmployee`，拒停用/软删；未绑定 401 `WECHAT_BINDING_REQUIRED`；非 active 绑定 401 `WECHAT_BINDING_REVOKED`；员工快照与 `users.employee_id` 不一致 409 `EMPLOYEE_MISMATCH`；token iat 早于 `bound_at` 401 `WECHAT_TOKEN_BEFORE_BINDING`；近 15 分钟失败 ≥5 → 423 锁定。`middleware/mobileAuth.js` |
| 绑定/解绑边界 | **PASS** | bind：验 bindTicket 签名+appid+openid、bcrypt 比对、事务 `FOR UPDATE` 行锁；openid/账号冲突 409；唯一冲突 23505 兜底映射 409；unbind 强制 JWT+当前密码，access/refresh jti 入黑名单；admin/unbind 强制 admin 角色并写审计。`wechatAuth.js:169-461` |
| 会话/令牌边界 | **PASS** | refresh 验签 `type=refresh`、jti 黑名单、active 绑定、员工一致、token-before-binding 校验；旧 jti 拉黑后轮换；openid 仅存 12 位哈希；session_key 在 code2Session 返回后显式丢弃。`wechatBindingService.js:82-86` |
| 附件签名 URL 边界 | **PASS** | 5MB 上限；魔数+MIME+扩展名三重校验；staging 仅上传者本人可读/可绑定，他人 403；bound 按业务关系+权限可见；预签名 600s，返回 `expiresInSeconds/expiresAt/mimeType/sha256`；对象键防穿越、不含原文件名；前端 `assertDownloadUrlAllowed` 强制生产公网 HTTPS、local/test 仅回环/私网。`attachmentService.js:543-593`、`config.ts:226-249` |
| 幂等 | **PASS_WITH_GAPS** | 后端 `clientRequestId` 非空 ≤64，缺省服务端 UUID；同键按请求指纹（业务字段+附件集合）重放，同内容返回原记录 `idempotentReplay=true`，不同内容/跨用户/附件集合变化 409；并发 23505 兜底核对归属与指纹。**GAP**：页面写表单多数仍走过渡层 `utils/api.ts`（`apiGet/apiPost` 26 处引用），硬化入口 `api/client.ts` 仅 4 处；`getFormIdempotencyKey` 仅 3 个调用点；未全面经 client.ts 注入 `body.clientRequestId`。后端缺省生成 UUID，重试不重放同键时极端情况下可能重复落单（硬化项，随移动端第二阶段收口）。 |
| 旧 Worker 隔离 | **PASS** | `client.ts` 仅放行 `/api/mobile/v1` 与 `/api/wechat-auth`；旧 `/api/mobile/*`（非 v1）本地返回 `LEGACY_WORKER_FORBIDDEN/NON_V1_PATH_FORBIDDEN`，不发 `wx.request`、不携 Express JWT 到旧 Worker；`buildApiUrl` 拒绝绝对 URL/协议相对/反斜杠/空白/`..` 穿越。`api/client.ts:28-72` |

### 3.1 残留硬化项（不阻塞 PC 首批；移动端独立阶段收口）

1. 过渡层 `utils/api.ts` 全面切换到 `api/client.ts`。
2. 全部写表单经硬化入口注入幂等键，并补重试/重放/并发用例。
3. 生产侧 `WX_MINIPROGRAM_SECRET`、COS 凭证、合法域名、预签名域名配置上线前核对（环境/运维项）。

## 4. `/api/mobile/v1/summary` 500 复测结论

| 项 | 结论 |
| --- | --- |
| 复测方式 | 隔离库 `test_hse_sprint13_gate`（WP-F，SELECT 只读）执行 `getSummary` 巡检查询；未启动 Express harness |
| 复现错误 | `ERROR: column "is_deleted" does not exist`（`grid_inspection_records` 缺 `is_deleted`），psql exit 1 |
| 隔离库现状列 | `grid_inspection_records`：`created_at/deleted_at/department/status/submitter_employee_id/town`，**无 `is_deleted`**；`hazards`：`is_deleted/status/submitter_dept/township` 齐全；`mobile_dispatch_tasks`：`assigner/assignee/created_at/status` 齐全 |
| Schema 事实 | 迁移 010 仅当表不存在时新建 `grid_inspection_records`（新建表带 `is_deleted`）；既有表 ADD COLUMN 清单只补 `deleted_at` 等列，**未补 `is_deleted`**；权威生产只读口径（`sprint07-prod-schema-readonly-check.sql:135-145`）该表软删标记为 `deleted_at`；后续迁移无 `ADD COLUMN is_deleted` |
| 判定 | **不能定性为「仅旧模板 dump 漂移」**：既有/遗留表部署路径下迁移 010 不会补 `is_deleted`，而 `getSummary` 仍按新建表口径引用该列（`mobileV1OpsService.js:444`）。归属 WP-A 权威 Schema / WP-B 迁移链列对齐决策；WP-G 不改后端代码 |
| 未实证 | 未在隔离库 `test_hse_sprint13_mp` 跑 live HTTP `/summary`；未在全新空库跑 001→010 全链迁移后复测；HTTP 500 `INTERNAL_SERVER_ERROR` 结论沿用 Sprint-12 隔离实测。上线前须在含最新迁移的隔离库复跑 `/summary` 并消除缺列 |

证据：`summary-500-retest.json`。

## 5. H5 只读复核结果（2026-12-29）

| 探测项 | 结果 | 解释 |
| --- | --- | --- |
| `GET https://grid1ns.dpdns.org/check.html` | **200**（127801 字节，build `2026-12-23.192`） | 静态页可达；与 Sprint-12 探测一致，线上边缘版本未变 |
| `GET /api/mobile/v1/me`（同源 `/api`） | **404** | Express v1 端点仍未在生产 H5 边缘（Worker/Pages）放开 |
| `POST /api/mobile/auth/password`（空体） | **401** | 旧 Worker 在线，未授权被拒绝；与 Sprint-12 一致 |
| 前端静态核对 | 旧 `/api/mobile/*` **71 处**；v1 / wechat-auth **0 处** | 前端仍全量旧路径：`/upload`、`/photo?ft=`、`/me`、`/auth/login`、`/auth/password`、`/patrol/submit`、`/roster`、`/hazard/*`、`/dispatched`、`/inbox`、`/summary`、`/assign*` 等 |
| 身份模型 | 旧 H5 会话（`/api/mobile/auth/login`、`/auth/password`），非 wx.login code 绑定 | 未调用 `/api/wechat-auth/*` |
| H5 主机侧 | **NOT_RUN** | 生产 H5 主机本轮不可达；`/opt/h5-mobile` 部署路径、边缘路由、Worker 会话密钥配置未在主机实证（沿用 Sprint-12 `h5-host-check.txt`） |

证据：`h5-probe-sprint13.json`。

## 6. 小程序延后项清单（不删成果、不改代码；除必须在首批前修的安全缺陷外不做改动）

| # | 延后项 | 现状 | 处置 |
| --- | --- | --- | --- |
| MP-1 | 模拟器运行时行为 | **NOT_RUN**（Sprint-12 pageframe webview 未加载完成；GUI 自动化对子代理不可用） | 独立阶段在有 GUI 环境补模拟器控制台与页面渲染核对 |
| MP-2 | 真机全流程 | **NOT_RUN**（无接入真机；登录/绑定/附件/巡查/隐患/培训未真机验证） | 真机冒烟通过后再谈灰度/release |
| MP-3 | 真实 `wx.code` 上游联调 | **NOT_RUN**（离线不可达 code2Session；仅验证空 code 400 校验） | 微信环境联调 code→token→绑定→刷新全链路 |
| MP-4 | `/summary` 缺列 500 | 隔离库 SQL 层复现；遗留表 schema 对齐缺口 | 归属 WP-A/B 决策；上线前含最新迁移隔离库复跑并消除 |
| MP-5 | 写表单幂等键注入 | 过渡层未全量切硬化入口；部分表单未注入 `clientRequestId` | 硬化入口收口 + 重放/并发用例 |
| MP-6 | 过渡层切换 | `utils/api.ts` 未全面切 `api/client.ts` | 收口后回归 v1 契约审计 |
| MP-7 | 生产边缘 v1 路由 | 生产 `/api/mobile/v1/*` 404 | 边缘（nginx/Worker/Pages）放开 v1 并验证 |
| MP-8 | 生产 COS 与预签名域名 | 未核查线上桶/权限/生命周期/预签名域名 | 隔离桶用例 + 安全复核 |
| MP-9 | 合法域名 / AppID / 证书 | AppID `wx95fb0d2562b4e5a3`（`project.config.json`，libVersion `2.32.3`）；生产 API 域名 `njbkxxhpt.cn` 归属/证书待确认 | 微信后台配置 request/uploadFile/downloadFile 合法域名并核对归属 |
| MP-10 | 旧链路回退 | 旧 Worker/旧域名在小程序全量迁移前不得关闭 | 保留回退；新链路灰度稳定后再评估下线 |

### 6.1 小程序后续独立发布条件（任一未满足不得发版）

1. **微信后台配置**：为 AppID `wx95fb0d2562b4e5a3` 配置 request/uploadFile/downloadFile 合法域名（生产 API 主机与预签名下载主机）；确认 AppID 归属当前运营账号；HTTPS 443、证书有效；`urlCheck` 生产态开启。
2. **真机全流程冒烟通过**：`wx.login` code 登录 → 首次绑定（账密 + bindTicket）→ 刷新令牌 → 员工身份/权限菜单 → 隐患上报/整改/审核 → 巡查提交/附件 → 培训签到/台账；附件上传与预签名下载在真机网络可达；无 401/403/越权拦截异常。
3. **后端与数据就绪**：生产 PG/COS/预签名域名就绪；v1 边缘路由对小程序入口放开；旧链路保留回退；`/summary` 等读取端点在含最新迁移的隔离库复跑通过，消除缺列；活动/巡查/隐患提交表单补齐前端幂等键注入。
4. **契约复核**：复跑 `audit-miniprogram-mobile-calls.cjs` 保持 `cutover_ready=true`、0 违规；后端相关套件单测 PASS；附件/绑定/越权用例在隔离环境通过。
5. **配置与包体**：`MP_BUILD_CONFIG.env=production`、`productionEnabled=true`、生产基址精确等于白名单、`envVersion=release`；本地/测试回环地址不带入生产包；记录包体与 source map 策略。
6. **审核与灰度**：先体验版（trial）小范围灰度，观察登录失败率、附件失败率、越权拦截；无异常再 release；灰度期保留旧链路回退。

## 7. H5 延后项清单与后续独立发布条件

| # | 延后项 | 现状 | 处置 |
| --- | --- | --- | --- |
| H5-1 | 前端迁移 v1 | 71 处旧 `/api/mobile/*`，0 处 v1/wechat-auth | 与小程序同一 Express v1 契约重写，或明确 H5 退役下线方案 |
| H5-2 | 身份模型切换 | 旧 H5 会话（账密 `/auth/login`、`/auth/password`） | 切换到 wx.login code 绑定 + 绑定/刷新/解绑闭环，或随 H5 退役一并处理 |
| H5-3 | 生产边缘 v1 放开 | v1 `/me` 404 | 边缘路由放开 v1 并验证；旧 Worker 401 现状记录在案 |
| H5-4 | 主机侧实证 | **NOT_RUN** | 主机可达后只读核对部署路径、边缘路由、会话密钥配置、版本与构建标签 |
| H5-5 | 附件/旧 file_token 模型 | 旧 `/upload` + `/photo?ft=` file_token | 迁移到 attachmentId + 预签名 URL 模型（与小程序 v1 对齐） |

### 7.1 H5 后续独立发布条件（任一未满足不得切流）

1. 前端完成 v1 迁移：全部调用走 Express `/api/mobile/v1/*` 与 `/api/wechat-auth/*`，旧 `/api/mobile/*` 调用清零；身份切换到微信绑定会话或明确退役方案。
2. 生产边缘（Pages Functions/Worker/nginx）放开 v1 路由并实测 `/me`、`/menus`、业务读取/提交端点可达；旧 Worker 链路保留回退。
3. H5 主机侧部署路径、版本构建标签、会话密钥/证书在主机只读实证；记录边缘配置与回退预案。
4. 附件迁移到 attachmentId + 600s 预签名 URL；旧 file_token 链路下线前完成数据/对象对账。
5. 灰度验证：登录、列表、详情、巡查/隐患提交、附件上传下载、权限范围在 H5 真机浏览器与桌面浏览器通过；无越权、无 404 边缘缺口。
6. 决策点：H5 自定义域名 `grid1ns.dpdns.org` 与小程序生产 API 域名 `njbkxxhpt.cn` 不同；上线前需确认域名归属、证书与边缘路由一致性，避免双端域名/证书不一致。

## 8. Gaps / NOT_RUN / 未决项汇总

| 类别 | 项 | 状态 |
| --- | --- | --- |
| NOT_RUN | 小程序模拟器运行时、真机全流程、真实 wx.code 上游、H5 主机侧部署实证 | 不计 PASS；独立阶段补测 |
| NOT_RUN | 隔离库 `test_hse_sprint13_mp` live Express `/summary` HTTP 复测；空库全链迁移后复测 | 本轮仅 SQL 层只读复现；未启动 harness/进程 |
| PASS_WITH_GAPS | 幂等键前端注入与过渡层收口；生产 COS 最小权限/生命周期/预签名域名核查；线上配置一致性 | 硬化/运维项 |
| 归属外部决策 | 权威 DDL/BASE 身份表/指纹/账本/清单/成文契约（D1–D8）；候选迁移 01/02 审批入账本 | EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED |
| 未发现现存反向写 | 飞书客户端无 PG 业务回写；WPS pull 单向双闸 fail-closed（沿用 WP-A §3 静态扫描） | 待 D6 契约固化 |

## 9. 代码改动与提交声明

- 本轮**未修改** `miniprogram/` 与移动后端源码；未删/覆盖/重建小程序成果；未写 D 盘旧版小程序。
- 未在自有分支外提交；无新增 commit、无 commit SHA；未 push、未上传；未合并到 `integration/*`、`main`、PR #7。
- 本轮未启动 Express/PG 长期进程；未监听 15836/15826 等隔离端口；自起测试进程（Jest worker）随测试结束退出，无残留监听。

## 10. 证据索引

| 证据 | 路径 | 内容 |
| --- | --- | --- |
| 契约审计（本轮复跑） | `F:\hse-sprint13\evidence\wp-g-scope\contract-audit-sprint13.json` | 56 调用 / 33 路径 / 36 路由，0 违规，`cutover_ready=true` |
| 安全边界扫描 | `F:\hse-sprint13\evidence\wp-g-scope\security-boundary-scan.json` | 密钥/域名/调试/认证/绑定/签名 URL/幂等/旧链路隔离 |
| `/summary` 复测 | `F:\hse-sprint13\evidence\wp-g-scope\summary-500-retest.json` | 缺列复现、schema 事实、未实证项与归属 |
| H5 只读探测 | `F:\hse-sprint13\evidence\wp-g-scope\h5-probe-sprint13.json` | 200/401/404、前端 71 处旧路径、旧会话模型 |
| 后端单测日志 | `F:\hse-sprint13\logs\wp-g-jest-unit.log` | 5 套件 78 测试 PASS |
| Sprint-12 参照 | `F:\hse-sprint12\deliverables\SPRINT12-MINIPROGRAM-READINESS.md`、`F:\hse-sprint12\evidence\wp-g-miniprogram\` | 56 条契约、隔离 HTTP/附件/编译、NOT_RUN 项与 H5 探测基线 |

## 11. 声明

- 本轮区分实测证据（本轮复跑契约审计、78 单测、隔离库 SELECT 只读 SQL、H5 只读 GET/空体 POST）、静态核对（仓库前端/后端源码、配置与文档）与沿用证据（Sprint-12 隔离 HTTP、开发者工具编译包体、H5 主机侧未实证结论）。
- 未在生产库/生产环境执行写入；未伪造截图、日志、登录或真机结果；未连 5432/腾讯云/生产库。
- 小程序与 H5 保持延后；PC 首批审批准备不被移动端未真机验证阻塞，但移动端限制已在 §3、§6、§7 与配套范围报告中如实披露。
