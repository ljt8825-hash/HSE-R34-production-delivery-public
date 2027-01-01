# WP-B 微信登录与企业员工身份绑定验证报告

## 1. 结论

- **技术链路已实现并在本地隔离 PG 上验证通过（mock 微信 code）**；真实微信 AppID/Secret/测试账号联调为 `EXTERNAL_BLOCKED`。
- OpenID 不直接获得业务权限：首次 `POST /api/wechat-auth/login` 返回 `bindTicket`，必须用真实员工账号密码完成 `POST /api/wechat-auth/bind`；绑定成功后 `wechat_user_bindings.employee_id` 与 `users.employee_id` 必须一致。
- 停用员工、未绑定 token、员工身份不一致均被服务端拒绝；角色与数据权限完全由服务端下发和校验。

## 2. 代码位置

| 能力 | 代码 |
|---|---|
| 登录/绑定/刷新/解绑路由 | `server/routes/wechatAuth.js`（login:104, bind:169, refresh:464, unbind:302） |
| 移动端统一鉴权守卫 | `server/middleware/mobileAuth.js` → `mobileAuthGuard` |
| `/me` 身份与权限下发 | `server/routes/mobileV1Profile.js:19` |
| 小程序登录/绑定 API | `miniprogram/miniprogram/api/mobileV1.ts:94-154` |
| 小程序会话/菜单/权限 | `miniprogram/miniprogram/utils/session.ts`、`mapMeToEmployee/applyMeToSession` |
| 绑定表与员工表 | `wechat_user_bindings`、`users`、`employees`、`login_attempts` |

## 3. 本地隔离 E2E 结果（真实 Express + 本地 PG）

测试脚本：`server/scripts/fix03-miniprogram-release-e2e.cjs`；报告：`evidence/fix03-miniprogram-release-e2e-report.json`；原始日志：`logs/fix03-miniprogram-release-e2e.log`；总结果 **35/35 PASS，exit 0**。

| 场景 | 期望 | 实测 |
|---|---|---|
| 未绑定微信 code 登录 | 返回 bindTicket，不发业务 JWT | PASS |
| 错误密码绑定 | 401，不生成绑定 | PASS |
| 正确员工密码绑定 | 200，绑定 employee 9203 与 users.employee_id 一致 | PASS |
| 已绑定再次登录 | 直接发 access/refresh token | PASS |
| `/api/mobile/v1/me` | 服务端返回员工身份与 grid_inspector 6 项权限 | PASS |
| 无 token 访问 v1 | 401 | PASS |
| 未绑定密码 token 访问 v1 | 拒绝 `WECHAT_BINDING_REQUIRED` | PASS |
| 停用员工登录 | 403 拒绝 | PASS |
| 员工身份与绑定关系不一致 | 409 拒绝 | PASS |
| 客户端伪造 role/user_id 提交隐患 | 被忽略，业务 actor/DB changed_by 为真实员工 9203 | PASS |
| 普通员工执行指派/复核 | 403 | PASS |

测试数据全部为合成账号 9201–9205（手机号 13900009201–9205），位于一次性隔离库 `test_hse_fix03_e2e`，密码/JWT 密钥仅测试进程内随机或测试固定值，不涉及生产员工。

## 4. 换绑/解绑/重复绑定现状

- 重复绑定、换绑、解绑、管理员解绑路由与单测存在（`wechatAuth.js`、`r03-wechat-binding` 等 Jest suites 本轮全 PASS）。
- 本地 E2E 覆盖首次绑定、已绑定登录、停用、身份不一致和未绑定 token 拒绝；换绑/解绑/管理员解绑未纳入本轮 35 项 E2E，由既有 Jest 覆盖，属于可在真机联调阶段复测项（不影响本地链路结论）。
- 小程序登录页与 `utils/request.ts` 已实现 401 单飞 refresh 与失败清会话；未见把 AppSecret/Token 写入前端的代码。

## 5. 真实微信联调（EXTERNAL_BLOCKED）

缺少并需项目所有者提供/授权：

1. 可合法使用的微信小程序 AppID（项目配置已有字面量，但未获授权用于登录/编译）与对应 AppSecret（只存服务端环境变量，不入库、不入日志、不进证据包）。
2. 微信公众平台配置的合法 request/uploadFile/downloadFile 域名与 HTTPS 证书（内部试用至少需测试域名/IP 白名单方案）。
3. 用于开发版/体验版的测试微信号，不可是生产员工真实账号。
4. 微信开发者工具登录态与 CLI 服务端口开启授权，用于真实编译日志。

上述缺口未满足前，真实微信端可用性只能判定 `EXTERNAL_BLOCKED`，不能写成“微信联调通过”。
