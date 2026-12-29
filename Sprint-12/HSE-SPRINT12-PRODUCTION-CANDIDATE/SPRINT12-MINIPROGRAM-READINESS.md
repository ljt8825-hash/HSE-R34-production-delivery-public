# Sprint-12 工作线 G「小程序和 H5」就绪报告（MINIPROGRAM-READINESS）

> 状态词表：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。
> 代码通过、单测通过、报告完成均不等于生产 READY；代码状态与生产状态分开报告。
> 本轮未修改 D 盘旧版小程序、未部署、未切流、未改 Cloudflare/Nginx/生产域名配置、未连生产库。

## 0. 基本信息

| 项 | 值 |
| --- | --- |
| 工作线 | Sprint-12 WP-G：小程序与 H5 |
| 候选基线分支 | `sprint12/wp-g-miniprogram`（从 `integration/hse-sprint12-production-candidate` 拉出） |
| 基线 HEAD | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 基线 Tree | `aff69807edd39e8b39105a4085055752ff08d93f` |
| 基线 Parent | `5153ff69ce08e08ec636fe6f524b28551b67924b`（Sprint-11 tip） |
| 隔离 worktree | `F:\hse-sprint12\worktrees\wp-g-miniprogram` |
| 证据目录 | `F:\hse-sprint12\evidence\wp-g-miniprogram\` |
| 报告产物 | `F:\hse-sprint12\deliverables\SPRINT12-MINIPROGRAM-READINESS.md` |
| 后端只读参照 | `server/routes/mobileV1*.js`、`server/routes/wechatAuth.js`、`server/services/attachmentService.js`、`server/services/activityService.js` |
| 前端只读参照 | `miniprogram/miniprogram/`（仓库 v1 收口版） |

### 总体状态

**PASS_WITH_GAPS**：仓库 v1 小程序在静态契约、后端隔离 HTTP 契约、后端单元测试、开发者工具编译打包四个维度具备条件；模拟器运行时与真机链路 **NOT_RUN**；H5 主机侧 **NOT_RUN（未实证）**，生产 H5 外部只读探测可达。生产准入保持 **BLOCKED / NOT_READY**，不得仅凭本报告宣布上线。

## 1. 本轮范围与边界

- 只读复用 `D:\WeChatProjects\miniprogram-1`（D 盘旧版）：未写入、未生成、未覆盖；仅做静态只读比对。
- 仓库内 `miniprogram/`（v1 收口版）为对齐基线；本轮在自有 worktree 内操作，未合并到 `integration/*`、`main`、PR #7。
- 隔离环境：PG `127.0.0.1:55432/test_hse_sprint12_mp`，隔离 Express 端口 `15826`；FEISHU/OUTBOX/WPS 外部写全部关闭。未连 5432 / 腾讯云 / 生产库。
- 真实微信 `code` 需微信环境，离线不可得，按契约级证据记录，不伪造登录结果。

## 2. 后端可提供能力（对照小程序调用面）

| 能力 | 后端实现位置 | 契约要点 | 本轮实测 |
| --- | --- | --- | --- |
| 微信登录（wx.login code 换 token） | `POST /api/wechat-auth/login`（wechatAuth.js） | 入参 `code`；未绑定返回绑定票据；上游 code2Session 失败按 `WECHAT_UPSTREAM_ERROR` 拒绝 | 空 code → 400（离线无法测真实 code 上游，见 §5） |
| 员工绑定 | `POST /api/wechat-auth/bind`、`POST /refresh`；`wechat_user_bindings` 守卫 | 绑定/解绑/刷新写审计；绑定员工快照与 `users.employee_id` 不一致 fail-closed 409 | 缺参 400；非法 refresh 401 |
| 统一移动入口 `/api/mobile/v1/*` | `server/routes/mobileV1.js` → `mobileV1Legacy/Profile/Attachments/Activities` | 全局 JWT + `mobileAuthGuard`；未绑定 401 `WECHAT_BINDING_REQUIRED` | `/me` `/menus` `/hazard/list` `/inbox` 200 |
| 附件上传/下载（attachmentId + 签名 URL） | `POST /api/mobile/v1/attachments/`、`GET /:id/url` | 魔数 + MIME + 扩展名三重校验；staging 仅上传者可读；预签名 600s | 上传 201、取签名 URL 200、不存在 404、无 token 401 |
| 幂等键 | `activityService.js` 按 `clientRequestId` 去重；`utils/idempotency.ts` 前端取键 | 缺省服务端生成 UUID；同键重复提交走幂等返回 | 后端单测覆盖；live 双发未做（见 §5） |
| 身份/权限菜单 | `GET /me`、`GET /menus` | 返回 user/employee/bound/personas/permissions/menus | 200，权限码与 personas 正确返回 |

### 后端 v1 路由清单（仓库静态核对，36 条）

- Profile：`GET /me`、`GET /menus`
- Attachments：`POST /`、`GET /:id/url`
- Legacy（mobileV1Legacy.js）：`POST /account/password`、`GET /roster`、`GET /org/subordinates`、`GET /hazard/detail`、`GET /hazard/list`、`POST /hazard/ai-fill`、`POST /hazard/assign`、`GET /hazard/assignable`、`POST /hazard/rectify`、`POST /hazard/review`、`POST /hazard/submit`、`GET /hazard/todos`、`GET /patrol/meta`、`GET /patrol/records`、`POST /patrol/attach`、`POST /patrol/submit`、`POST /assign`、`POST /assign/complete`、`GET /dispatched`、`GET /summary`、`GET /inbox`、`POST /training/detail`、`POST /training/list`、`POST /training/submit`、`POST /training/summary`、`POST /training/todos`、`POST /training/inspect/candidates`、`POST /training/onboard/candidates`、`POST /training/onboard/submit`、`POST /training/review`
- Activities：`POST /`、`POST /:id/void`

## 3. 分项状态表

| 维度 | 状态 | 证据 | 说明 |
| --- | --- | --- | --- |
| 静态接口契约审计（小程序→v1 路由映射） | **PASS** | `contract-audit.json`（56 条 v1 调用，0 违规、0 告警、0 未解决业务问题，`cutover_ready=true`） | 审计脚本 `server/scripts/audit-miniprogram-mobile-calls.cjs` 对真实仓库源码运行 |
| 后端隔离 HTTP 契约（守卫/校验/附件） | **PASS_WITH_GAPS** | `http-contract-results.json`、`attach-contract-results.json`、`isolated-env-notes.txt` | 守卫 401/400/401、登录 200、`/me` `/menus` `/hazard/list` `/inbox` 200、附件 201/200/404 实测通过；`/summary` 因隔离模板 schema 漂移 500（见 §5） |
| 后端单元测试（微信认证/绑定/附件/幂等/环境隔离/契约审计） | **PASS** | `jest-unit-results.log`（5 套件，78 测试全部通过） | 含 `r03-closure-wechat-auth`、`r03-attachments`、`fix01-idempotency-fingerprint`、`fixup01-miniprogram-env-isolation`、`sprint07-fix05-miniprogram-contract-audit` |
| 开发者工具安装/登录/编译打包 | **PASS** | `devtools-notes.txt`、`preview-info.json`、`preview-qr.txt`、`devtools-weapp-log.log` | 工具 2.02.2609250，`islogin=true`；CLI open + preview 成功，包体 313.4 KB（320876 字节），AppID `wx95fb0d2562b4e5a3` 被接受；未见 TS/LESS/模块解析级编译错误 |
| 模拟器运行时行为 | **NOT_RUN** | `devtools-notes.txt` §4 | 本会话 pageframe webview 未加载完成；GUI 自动化对子代理不可用（`UNSUPPORTED_CAPABILITY`），未截屏读取控制台 |
| 真机联调（登录/绑定/附件/业务流程） | **NOT_RUN** | `devtools-notes.txt` §4 | 无接入真机，未扫码运行预览二维码；未伪造真机截图/日志 |
| H5 生产主机侧核对 | **NOT_RUN** | `h5-host-check.txt`、`h5-production-probe.json` | 可达 VM 为 agent-infra 沙箱，`/opt/h5-mobile` 不存在；生产 H5 主机未在本轮可达范围，结论为仓库口径、未实证 |
| H5 外部只读探测 | **PASS**（只读） | `h5-production-probe.json` | `grid1ns.dpdns.org/check.html` HTTP 200，build `2026-12-23.192`；旧 Worker `/api/mobile/auth/password` 401；新 v1 `/api/mobile/v1/me` 404 |

## 4. D 项目（旧版）与仓库 v1 基线对照差异清单

> 静态只读比对；D 盘 `D:\WeChatProjects\miniprogram-1` 未做任何写操作。对照依据 Sprint-11 证据（`F:\hse-sprint11\evidence\wp-d-org-miniprogram\miniprogram\`）与本轮仓库复核。

| 维度 | D 旧版现状 | 仓库 v1 基线现状 | v1 对齐状态 |
| --- | --- | --- | --- |
| 身份模型 | 手机号 + 密码，旧 `/api/mobile/auth/login` | `wx.login` code → `/api/wechat-auth/login`；未绑定返回 bindTicket → `/bind`；`/refresh` 轮换 | **已实现** |
| 员工绑定 | 无微信绑定概念，令牌直接代表会话 | `wechat_user_bindings` 守卫；`/me` 返回 `bound`/`employee`/`personas`；解绑/停用/软删/快照不一致 fail-closed | **已实现** |
| 附件模型 | `file_token`；`/api/mobile/upload` 上传、`/api/mobile/photo?ft=` 下载 | `attachmentId` + 预签名 URL（`/attachments/` POST、`/:id/url`）；魔数/MIME/扩展名校验；staging 越权 403 | **已实现** |
| 公共层 | 缺 `api/client.ts`、`api/mobileV1.ts`、`utils/idempotency.ts` | 三者齐备；`client.ts` 支持 `idempotencyKey → body.clientRequestId` | **已实现** |
| 配置/域名 | `API_BASE` 硬编码 `njbkxxhpt.cn` | `MP_BUILD_CONFIG` env 门控；生产须 `release` + HTTPS + 主机白名单 + `productionEnabled=true`，否则 fail-closed | **已实现** |
| 页面 API 路径 | 56 处旧调用中 21 类可直接前缀替换，35 类为缺口 | 56 条 v1 调用经审计全部方法+路径+动态参数+业务参数消费匹配 | **已对齐** |
| 页面文件 | 30 页（16 页面目录），141 个源文件 | 30 页（16 页面目录）；共享 `.ts/.wxml` 与 D 旧版不一致（v1 为新契约版） | 页面集合对齐，实现以 v1 为准 |

### 4.1 仓库 v1 相对 D 旧版的补齐项（v1 基线已自带，本轮未新增提交）

- 新增公共层：`api/client.ts`、`api/mobileV1.ts`、`utils/idempotency.ts`。
- 登录/绑定页：`pages/login/login.ts` 走 code → bindTicket → bind → 完整登录态。
- 附件调用：替换 `file_token` 为 `attachmentId` + 签名 URL。
- 配置：env 门控基址与生产白名单校验，去除生产域名硬编码直连。

### 4.2 合并回 D 项目的步骤（需用户批准，本轮不直接改 D 盘）

1. 冻结 D 盘旧版目录，先做只读快照/备份（含 `project.config.json`、`project.private.config.json`、`miniprogram/`）。
2. 以仓库 v1 目录为基线，逐文件替换 D 盘页面/公共层/配置；保留 D 盘可能的本地调试私有配置（`project.private.config.json` 的 `urlCheck` 等）经人工核对后合并。
3. 在开发者工具打开替换后的副本（非 D 盘原目录），先编译通过，再做模拟器与真机冒烟。
4. 对照本报告 §2 的 v1 路由清单逐页核对调用；确认无旧 `/api/mobile/upload`、`/photo?ft=`、`file_token` 残留。
5. 回滚预案：D 盘旧版保留备份目录，任一冒烟不通过即回退备份。
6. **以上替换、合并、发版均需用户显式批准后执行；本轮不触碰 D 盘。**

## 5. 隔离环境验证明细

### 5.1 环境与数据

- 隔离库 `test_hse_sprint12_mp` 由模板 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump` `pg_restore`；测试账号与绑定为隔离合成数据。
- 完整 `app.js` 在本环境启动阻塞（目标小程序相关路由均可正常 require，阻塞点在无关业务路由/服务的顶层加载，见 `_probe_boot.txt`）；改用最小 harness `_harness.cjs` 仅挂载认证与小程序相关路由，监听 `127.0.0.1:15826`。
- 密钥为合成随机值；`FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`；附件存储驱动 mock，签名 URL 回环 host。

### 5.2 HTTP 契约结果

| 请求 | 结果 | 判定 |
| --- | --- | --- |
| `GET /api/mobile/v1/me` 无 token | 401 未提供认证令牌 | 契约符合 |
| `GET /api/mobile/v1/me` 非法 token | 401 无效的令牌 | 契约符合 |
| `POST /api/wechat-auth/login` `{code:''}` | 400 请提供有效的微信登录凭证 code | 校验契约符合 |
| `POST /api/wechat-auth/bind` `{}` | 400 绑定参数不合法 | 校验契约符合 |
| `POST /api/wechat-auth/refresh` 非法 refreshToken | 401 刷新令牌无效 | 契约符合 |
| `POST /api/auth/login`（隔离账号换 JWT） | 200 | 可获受保护路径令牌 |
| `GET /api/mobile/v1/me` 带 token | 200，含 user/employee/bound/personas/permissions/menus | 契约符合 |
| `GET /api/mobile/v1/menus` | 200 | 契约符合 |
| `GET /api/mobile/v1/hazard/list` | 200（空列表） | 契约符合 |
| `GET /api/mobile/v1/inbox` | 200（空） | 契约符合 |
| `POST /api/mobile/v1/attachments/`（1×1 PNG，slot=scene） | 201，`attachmentId=1`，staging，签名 600s，sha256 | 契约符合 |
| `GET /api/mobile/v1/attachments/1/url` | 200，签名 URL + 600s + mimeType/sha256 | 契约符合 |
| `GET /api/mobile/v1/attachments/999999/url` | 404 `ATTACHMENT_NOT_FOUND` | 契约符合 |
| 附件上传无 token | 401 | 契约符合 |
| `GET /api/mobile/v1/summary` | **500** `INTERNAL_SERVER_ERROR` | 隔离模板 schema 漂移：`grid_inspection_records` 缺 `is_deleted` 列；需最新迁移库复跑，**暂不计为后端契约缺陷** |

### 5.3 未实测项

- **真实 wx.code 换 token**：NOT_RUN。离线不可达微信 code2Session 上游；仅验证空 code 400 校验。
- **活动批次同 `clientRequestId` 重复提交幂等**：未 live 双发；由后端 `fix01-idempotency-fingerprint` 单测覆盖。
- **`/summary` 500**：需用含最新迁移的隔离库复跑后再判后端是否健康。

## 6. 开发者工具 / 真机结果

- 工具：`C:\Program Files (x86)\Tencent\微信web开发者工具\`，CLI `cli.bat`，版本 2.02.2609250，`islogin=true`。
- 打开对象：证据目录内的 v1 副本 `F:\hse-sprint12\evidence\wp-g-miniprogram\mp-preview`（未写 D 盘）。
- CLI：`open` √；`preview` √，包体 TOTAL 313.4 KB（320876 字节），AppID `wx95fb0d2562b4e5a3` 被接受；二维码 `preview-qr.txt`。
- **模拟器运行时 NOT_RUN**：pageframe webview 未在本会话加载完成；GUI 自动化对子代理不可用，未读取模拟器控制台。
- **真机 NOT_RUN**：无接入真机，未扫码；登录/绑定/附件/巡查/隐患/培训全流程未在真机验证。

## 7. H5 只读核对

### 7.1 主机侧（云主机 `vm`）

- `/opt` 下无 `/opt/h5-mobile`；`/var/www/app/static` 为沙箱前端资源，`/var/www/html` 为 nginx 默认占位页；nginx/caddy 配置均无 HSE H5 站点。
- 该在线 VM 是 agent-infra 沙箱主机，不是 HSE 生产 Web/H5 主机；**H5 主机侧部署状态未实证**。

### 7.2 仓库与外部只读口径

- H5 为 Cloudflare Pages 静态前端（`grid-mobile-cloudflare/`），自定义入口 `grid1ns.dpdns.org`，Pages 回退 `grid-mobile-cloudflare.pages.dev`；同源 `/api` 反代旧 Cloudflare Worker（Feishu 链路）。
- 生产只读探测：`check.html` 200（build `2026-12-23.192`）；旧 Worker 登录接口 401；新 v1 端点 404（边缘尚未放开 v1 路由）。
- H5 前端仍调用旧 `/api/mobile/*`（`/upload`、`/photo?ft=`、`/me`、`/patrol/submit`、`/roster` 等），未调用 `/api/mobile/v1/*` 或 `/api/wechat-auth/*`；身份为旧 H5 会话模型。

## 8. 阶段化发布方案

### 8.1 第一阶段：统一后端 + PC 先行（小程序 / 旧 H5 不切流）

**目标**：桌面端（PC 看板/管理台）与统一 API 入口、PG 数据底座先行收口；小程序与旧 H5 暂不切流。

**准入条件（全部满足方可进入下一阶段）**：

1. 生产 PG 为唯一正式业务数据底座，Express 为统一业务 API 入口；Outbox 与 PG 同事务写入，Worker 异步幂等同步飞书，飞书仅只读副本。
2. PC 端登录、关键列表/详情、人员保险导入冲突更新、三违创建身份校验、移动端 `/api/mobile/v1/me` 与附件上传在生产冒烟通过。
3. 小程序旧 `/api/mobile/*` 页面未全部迁移到 `/api/mobile/v1/*` 前，不得关闭旧 Worker 或旧域名入口。

### 8.2 第二阶段：小程序灰度上线（在第一阶段稳定后）

**明确前置条件（任一未满足不得发版）**：

1. **微信后台配置**：在小程序管理后台为 AppID `wx95fb0d2562b4e5a3` 配置 request/uploadFile/downloadFile 合法域名（见 §8.3）；确认该 AppID 归属当前登录/运营账号。
2. **真机冒烟通过**：真机完成 `wx.login` code 登录 → 首次绑定 → 刷新令牌 → 员工身份/权限菜单 → 隐患上报/整改/审核 → 巡查提交/附件 → 培训签到/台账全流程；附件上传与预签名下载在真机网络可达。
3. **后端就绪**：生产 PG/COS/预签名域名就绪；v1 边缘路由在 nginx/Worker 对小程序入口放开；旧链路保留回退。
4. **契约复核**：用含最新迁移的隔离库复跑 `/summary` 等读取端点，消除 §5.2 的 500；活动/巡查/隐患提交表单补齐前端幂等键注入（见 §9）。
5. **审核与灰度**：先体验版（trial）小范围灰度，观察登录失败率、附件失败率、越权拦截；无异常再 release。

### 8.3 合法域名清单（发布配置，需用户在微信后台确认）

| 用途 | 域名 | 协议 | 来源 |
| --- | --- | --- | --- |
| 小程序 API（生产） | `njbkxxhpt.cn` | HTTPS 443 | 仓库 `miniprogram/miniprogram/utils/config.ts` `PRODUCTION_API_HOST` |
| 附件下载（预签名） | 同 API 主机 `njbkxxhpt.cn`（生产私有 COS 预签名域名以实际 COS 配置为准，需用户确认） | HTTPS | `attachmentService` 预签名 URL |
| H5 入口（现状，旧链路） | `grid1ns.dpdns.org` | HTTPS | `grid-mobile-cloudflare/tools/deploy-all.sh` `CUSTOM_URL` |

> 决策点：小程序生产 API 域名 `njbkxxhpt.cn` 与 H5 自定义域名 `grid1ns.dpdns.org` 不同；需用户确认生产 API 域名归属、证书与边缘路由，避免小程序与 H5 域名/证书不一致。

### 8.4 发布配置核对项

- `MP_BUILD_CONFIG.env=production`、`productionEnabled=true`；生产基址必须精确等于白名单 `https://njbkxxhpt.cn`、HTTPS、非标准端口拒绝。
- `project.config.json` AppID 与微信后台一致；`libVersion 2.32.3`；上传时带 source map 策略按生产规范。
- 本地/测试环境基址为回环，禁止带入生产包；`urlCheck` 生产态必须开启。

## 9. 未闭环项与风险

| # | 项 | 状态 | 风险/处置 |
| --- | --- | --- | --- |
| 1 | 模拟器运行时行为 | NOT_RUN | 本会话无法加载 webview；需在有 GUI 的环境补模拟器控制台与页面渲染核对 |
| 2 | 真机全流程 | NOT_RUN | 无真机；登录/绑定/附件/业务提交未真机验证，发版前必须补 |
| 3 | 真实 wx.code 上游 | NOT_RUN | 离线不可达 code2Session；需微信环境联调 |
| 4 | `/summary` 隔离 500 | 待复测 | 模板 dump schema 漂移；需最新迁移库复跑，排除后端缺陷 |
| 5 | 提交表单幂等键注入 | 硬化项 | 活动/巡查/隐患提交多走过渡层 `utils/api.ts`，未把前端幂等键注入 `clientRequestId`；后端缺省生成 UUID，重试不重放同键时极端情况下可能重复落单。建议第二阶段前在硬化入口 `client.ts` 链路补齐并补重试用例 |
| 6 | 过渡层切换 | 硬化项 | 页面多调用 `utils/api.ts` 的 `apiGet/apiPost`，硬化入口 `api/client.ts` 未全面切换；不阻塞契约，但建议收口 |
| 7 | H5 主机侧实证 | NOT_RUN | 生产 H5 主机本轮不可达；其部署路径/边缘路由需在主机可达后另起只读核对 |
| 8 | v1 生产边缘路由 | 现状 404 | 生产 H5/边缘尚未放开 `/api/mobile/v1/*`；小程序上线前需在 nginx/Worker 放开并验证 |

## 10. 代码改动与提交

- **本轮未修改仓库 v1 源码**：`git status` 干净，`miniprogram/` 相对基线 `14f7a4c6` 无 diff。
- 分支：`sprint12/wp-g-miniprogram`，HEAD 仍为基线 `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`；**无新增 commit、无新增 commit SHA**。
- 隔离配置 `server/.env` 已被 gitignore，未进入版本库；隔离库/绑定/账号数据均为隔离合成数据。
- 未推送远端、未合并到 `integration/*`、`main`、PR #7。

## 11. 证据索引

| 证据 | 路径 | 内容 |
| --- | --- | --- |
| 静态契约审计报告 | `F:\hse-sprint12\evidence\wp-g-miniprogram\contract-audit.json` | 56 条 v1 调用映射、0 违规/0 告警、`cutover_ready=true` |
| 后端单元测试日志 | `F:\hse-sprint12\evidence\wp-g-miniprogram\jest-unit-results.log` | 5 套件 78 测试通过 |
| 隔离 HTTP 契约结果（身份/守卫/菜单/隐患/收件箱） | `F:\hse-sprint12\evidence\wp-g-miniprogram\http-contract-results.json` | 401/400/401/200 实测 |
| 附件契约结果 | `F:\hse-sprint12\evidence\wp-g-miniprogram\attach-contract-results.json` | 上传 201、签名 URL 200、404、401 |
| 隔离环境说明 | `F:\hse-sprint12\evidence\wp-g-miniprogram\isolated-env-notes.txt` | 库/端口/账号/harness/未实测项 |
| 开发者工具记录 | `F:\hse-sprint12\evidence\wp-g-miniprogram\devtools-notes.txt` | 版本/登录态/编译包体/NOT_RUN 原因 |
| 预览信息 | `F:\hse-sprint12\evidence\wp-g-miniprogram\preview-info.json` | 包体 320876 字节 |
| 预览二维码 | `F:\hse-sprint12\evidence\wp-g-miniprogram\preview-qr.txt` | JPEG 二维码（46747 字节，待真机扫码） |
| 开发者工具日志 | `F:\hse-sprint12\evidence\wp-g-miniprogram\devtools-weapp-log.log` | WeappLog 会话，无源码级编译错误 |
| H5 主机侧核对 | `F:\hse-sprint12\evidence\wp-g-miniprogram\h5-host-check.txt` | VM 只读 ls/readlink/配置核对 |
| H5 生产只读探测 | `F:\hse-sprint12\evidence\wp-g-miniprogram\h5-production-probe.json` | 200/401/404 与构建标签 |
| harness 与探测脚本 | `F:\hse-sprint12\evidence\wp-g-miniprogram\_harness.cjs`、`_probe_http.cjs`、`_probe_attach.cjs`、`_probe_db.cjs`、`_probe_boot.cjs`、`_probe_boot.txt` | 可复现脚本与 require 轨迹 |

## 12. 声明

- 本报告区分实测证据（隔离 HTTP、单元测试、CLI 编译、H5 外部只读探测）、静态比对（D 盘与仓库 v1 只读对照）与说明性材料（仓库部署口径）。
- 未在生产库/生产环境执行任何写入；未伪造截图、日志或登录结果。
- 代码状态：v1 基线静态契约与隔离契约具备条件；生产状态：**BLOCKED / NOT_READY**，模拟器与真机未验证，H5 主机侧未实证。
