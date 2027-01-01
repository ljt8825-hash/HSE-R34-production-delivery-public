# WP-A 小程序现状完整盘点报告

- 任务：HSE-MINIPROGRAM-RELEASE-01
- 代码基线：FIX02 `0107203b96ad2d610e3111429bb763d93af38d30`
- 候选分支：`integration/hse-preproduction-fix03-candidate`
- 盘点对象：仓库内 `miniprogram/`（FIX02 已有候选小程序），未修改 `D:\WeChatProjects\miniprogram-1`
- 盘点时间：2027-01-01（Asia/Shanghai）
- 原始扫描证据：`evidence/miniprogram-static-inventory.json`（144 个小程序文件，47 条 `/api/` 字面量命中，含路由守卫字符串）

## 1. 结论摘要

1. 当前 `miniprogram/` 已经是一套运行在统一 `/api/mobile/v1/*` 与 `/api/wechat-auth/*` 上的候选小程序，**不是仍需从零改 38 个旧接口的原始版本**；历史原项目 34 个旧 `/api/mobile/*` 路径 + 4 个统一新增端点共 38 项的兼容对照见 `WP-D-MINIPROGRAM-API-COMPATIBILITY.md`。
2. 共 30 个页面（`app.json` 注册），覆盖登录/绑定、巡查、隐患上报—指派—整改—复查、培训、人员组织、统计和个人中心。页面模板、TS 逻辑与请求封装均存在，未发现空目录或缺失页面文件。
3. 统一公共入口 `api/client.ts` 只放行 `/api/mobile/v1/*`，对旧 `/api/mobile/*`、绝对 URL、路径穿越本地拒绝；`utils/api.ts` 的 `apiGet/apiPost` 是既有过渡封装，仍允许任意同源路径，属于潜在绕过面（P2，已在页面调用中排查）。
4. 环境隔离默认 `env='local'`、`productionEnabled=false`、`localApiBase=http://127.0.0.1:3000`；生产地址 `https://njbkxxhpt.cn` 仅在显式 production 构建且运行时 `envVersion=release` 时启用，未发现默认误连生产。
5. 源码未发现直写飞书、直连 PostgreSQL、硬编码 AppSecret/Token 或绕过 Express 的请求；唯一底层 `wx.request` 在 `utils/request.ts`，唯一 `wx.uploadFile` 在 `api/client.ts`/`utils/request.ts`。`project.config.json` 含项目 AppID 字面量（非密钥），但本轮未获授权使用该 AppID 与测试账号做真实微信编译/登录，真实端验收标记 `EXTERNAL_BLOCKED`。
6. 静态类型检查：项目自身 TS 源 0 错误；`tsc --noEmit` 因 vendored 微信声明 `typings/types/wx/lib.wx.app.d.ts(265,57)` 报 1 条第三方库错误，exit 2，日志见 `logs/miniprogram-tsc.log`。

## 2. 目录、配置与登录流

- 页面：30 个；`tabBar`：首页、巡查、台账、我的。
- 请求链路：页面 → `api/client.ts` 或 `utils/api.ts` → `utils/request.ts` → `buildApiUrl()` → Express HSE API。
- 会话：`utils/session.ts` 保存 token/refreshToken/employee/permissions/menus；401 单飞刷新，刷新失败清理会话并跳登录。
- 微信认证：`api/mobileV1.ts` 调 `POST /api/wechat-auth/login`；未绑定时返回 `bindTicket`，页面以员工账号密码调 `POST /api/wechat-auth/bind`；已绑定直接发会话；`/api/mobile/v1/me` 下发服务端身份、personas、permissions、menus，前端不按角色字符串自行推导权限。
- 角色边界：后端 `mobileAuthGuard` 实时校验 `users.is_active`、员工未软删、微信绑定 active 与员工一致性；业务角色和操作权限由 Express Service 判断。E2E 已验证客户端伪造 `role`/`user_id` 被忽略、普通员工指派/复核返回 403。

## 3. 静态风险扫描结果

| 检查项 | 结果 | 说明 |
|---|---|---|
| 页面/文件完整性 | PASS | 30 页面均有 `.ts/.json/.wxml`；共 144 个小程序文件 |
| 默认生产地址 | PASS | 默认 local；production fail-closed 规则见 `utils/config.ts` |
| 旧 `/api/mobile/*` 调用 | PASS（运行时入口） | `api/client.ts` 显式拒绝；扫描命中的旧路径均为注释/拒绝逻辑字面量；`utils/request.ts:373` 为 legacy 附件兼容映射，需在页面层继续禁止直接调用 |
| 直写飞书 / 直连 PG | PASS | 源码未发现 `feishu`、`bitable`、`pg` 连接或 SQL 直连 |
| 硬编码 Secret/Token | PASS | 未发现 AppSecret/Token 值；仅发现 `secret` 关键字注释/配置说明 |
| 真实外部 URL | PASS（受控） | 仅 `utils/config.ts` 的 production 常量 `https://njbkxxhpt.cn` 与 sitemap 文档链接；默认不启用 |
| `wx.request` 直调 | PASS（集中） | 仅 `utils/request.ts` 三处底层调用 |
| `wx.uploadFile` | PASS（集中） | `api/client.ts` 统一 v1 附件；`utils/request.ts` 保留过渡上传封装（P2 收口项） |
| AppID | EXTERNAL_BLOCKED | `project.config.json` 有 AppID 字面量，未获授权测试账号/真机编译许可，未执行真实 CLI 编译 |

## 4. 页面 → API → Express → Service → PostgreSQL → 权限 → 证据矩阵

完整逐页矩阵见同目录 `WP-A-PAGE-API-MATRIX.csv`（30 行，覆盖全部 `app.json` 页面）。状态统计：

- `IMPLEMENTED_AND_TESTED`：隐患列表/表单/详情/待办/指派/整改/复查、首页、巡查、台账、统计、登录、我的等核心链路由本地隔离 Express+PG E2E 与 Jest 验证（API 级，不等于真实微信 UI 编译验收）。
- `IMPLEMENTED_NOT_TESTED`：密码修改、部分培训提交/审核/到岗/检查、人员组织等仅有代码和/或单测，无本轮端到端业务证据。
- `FRONTEND_ONLY`：`done`、`noperm` 为纯结果/无权限提示页，无业务 API。
- `MOCK_OR_PLACEHOLDER` / `BROKEN` / `NOT_FOUND`：本轮静态盘点未发现整页占位、假按钮或找不到后端路由；`hazard/ai-fill` 后端明确返回 503 `AI_PROVIDER_NOT_CONFIGURED`，属于外部 AI 能力未配置而非假成功。
- `EXTERNAL_BLOCKED`：真实微信开发者工具编译、真实微信登录、真机体验（缺授权 AppID/Secret/测试账号）。

## 5. 已知缺口与后续

- 真实微信端编译/登录/真机验收需合法 AppID+测试账号授权；本轮不拿 `project.config.json` 中 AppID 做未授权登录测试。
- 培训、密码、人员组织的页面级端到端尚需在真机/模拟器补齐；当前仅证明 API 200/代码存在，不宣称全部功能可用。
- 过渡封装 `utils/api.ts` 与 `utils/request.ts` 旧路径映射建议后续统一收口到 `api/client.ts`，消除 P2 绕过面。
