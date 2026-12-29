# SPRINT13-PC-AUTH-SECURITY — PC 管理端发布前安全/认证/配置审计

- 分支：`sprint13/wp-d-pc` @ `eca87301414c00f6e30d76e86b2df281ac950972`
- 隔离环境：PG `127.0.0.1:55432/test_hse_sprint13_pc`；Express `127.0.0.1:15833`；Vite `127.0.0.1:5191`；Chrome CDP `9341`（独立 profile）。
- 未连接 5432 / 腾讯云 / 生产库；未部署、未切流。

## 1. 结论状态表

| 审计项 | 状态 | 实测命令 / 证据 | 结果摘要 |
|---|---|---|---|
| 生产构建产物 | PASS | `pnpm run build:naive`（`logs/pc-build-naive.log`） | exit=0，11/11 tasks，`dist` 429 文件 |
| 产物硬编码测试地址 | PASS | `dist/**/*.js` 检索 `127.0.0.1:(15833|5191|5881)` | 命中 0；`_app.config.js` 为空配置对象 |
| 产物内测试账号/口令 | PASS_WITH_GAPS | `dist/**/*.js` 检索 `admin123` | 命中 2 个 chunk：登录页演示账号默认口令 + 弱口令黑名单（见 §3-F1/F3），非服务端旁路 |
| 401 未认证访问受保护接口 | PASS | `GET /api/core/menus` 无 token | HTTP 401（`net/menus-admin.json` 对照匿名请求） |
| 口令错误分支 | PASS | `POST /api/auth/login` 错误口令 | HTTP 401，`用户名或密码错误` |
| 角色授权（403） | PASS | `hse_manager` 调 `/api/core/users` | HTTP 403（`net/users-manager.json`）；admin 200 |
| 401 刷新 token / 退出链路 | PASS_WITH_GAPS | 代码 `src/api/request.ts` | 存在 `authenticateResponseInterceptor`、`refreshTokenApi` 401 重试、失效 `authStore.logout()`；浏览器侧过期刷新实测 NOT_RUN |
| 滑块验证客户端链路 | PASS | 真实 CDP 鼠标拖动（见 RELEASE-READINESS §3） | 拖动到底 → 放行登录；未以 `checkPass()` 调用作为通过依据 |
| 调试开关 / devAutoLogin | PASS_WITH_GAPS | `src/bootstrap.ts:63` | devAutoLogin 由 `import.meta.env.DEV` 守卫；生产构建不调用；源码保留 `admin/admin123` 兜底（见 §3-F2） |
| 文件上传隔离后端实测 | NOT_RUN | — | 本轮未发起附件上传；上传代理 `/uploads` → 15833 配置已在 vite.config 确认 |
| 敏感密钥进入前端产物 | PASS | 源码/产物检索 | 前端不含 JWT/DB/飞书/WPS 密钥；合成密钥仅在隔离后端 `.env`（gitignored） |

## 2. 认证与错误处理链路（代码位置）

- `apps/web-naive/src/api/request.ts`
  - `authenticateResponseInterceptor(...)`（L102）统一处理 401；token/refresh 失效时 `authStore.logout()`（L52）。
  - 401 先尝试 `refreshTokenApi()` 刷新并重放请求（L61、L76）；刷新失败回到登录。
  - 403 / 404 走 warn 提示，不与操作错误混淆（L123–124）。
- `server/routes/auth.js:266` `POST /api/auth/login`：bcrypt 比对 `password_hash`；未激活/不存在/口令错误均 401；生产环境启用锁定，开发环境跳过（L290）。
- 隔离后端 `.env`（gitignored）：`FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`、`WPS_GRID_SYNC=false`、`WPS_GRID_DATA_SOURCE=false`；JWT/加密密钥为合成随机值。

## 3. 发现项（按优先级）

### F1〔中〕登录页演示账号选择器与默认口令进入生产产物
- 位置：`apps/web-naive/src/views/_core/authentication/login.vue:16–29`（`MOCK_USER_OPTIONS`：vben/admin/jack）、L59–62 选中后 `password` 预填 `admin123`。
- 产物：`dist/js/login--620umSP.js` 含 `admin123`。
- 影响：前端演示便利入口；服务端仍校验口令，不构成鉴权旁路，但生产包不应携带演示账号与预填口令。
- 建议：生产构建剔除 `selectAccount` 演示下拉与默认口令；或按 `import.meta.env.PROD` 条件隐藏。

### F2〔低〕devAutoLogin 源码保留明文兜底口令
- 位置：`apps/web-naive/src/bootstrap.ts:115–119`，`VITE_DEV_USERNAME || 'admin'`、`VITE_DEV_PASSWORD || 'admin123'`；哨兵值 `__auto_login_disabled__` 可禁用。
- 现状：调用被 `import.meta.env.DEV`（L63）守卫，生产构建不触发；本轮隔离验收已设 `VITE_DEV_USERNAME=__auto_login_disabled__`。
- 建议：生产构建移除明文兜底口令，/dev 兜底也走环境变量。

### F3〔低〕弱口令黑名单常量含示例口令
- 位置：`apps/web-naive/src/views/system/users/index.vue:263–264`（`admin123`、`admin1234` 等）为临时密码强度校验黑名单，属良性常量，非默认口令。

### F4〔信息〕产物与配置核查通过
- `dist` 未命中 `127.0.0.1:15833/5191/5881`；`_app.config.js` 仅 `window._VBEN_ADMIN_PRO_APP_CONF_={}`，无注入地址。
- 代理配置 `apps/web-naive/vite.config.ts:106–131`：`/api`、`/uploads` 目标由 `VITE_PROXY_TARGET` / `VITE_UPLOADS_PROXY_TARGET` 覆盖为本轮 15833；默认值 5882/5876 仅开发兜底。

## 4. 权限/数据范围复核（API 层）

| 接口 | anon | admin | hse_manager |
|---|---|---|---|
| `GET /api/core/menus` | 401 | 200（32 条） | 200（32 条，与 admin 同树） |
| `GET /api/core/users` | 401 | 200 | **403** |
| `POST /api/auth/login` 错误口令 | 401 | — | — |

- 证据：`net/menus-admin.json`、`net/menus-manager.json`、`net/users-admin.json`、`net/users-manager.json`、`net/admin-login-resp.json`。
- 观察：`/api/core/menus` 返回给 admin 与 hse_manager 的菜单权限集合一致（32 条相同）；角色差异体现在接口级授权（`/api/core/users` 403）。菜单树按角色差异化属待观察项（Gaps）。

## 5. Gaps / 未完成

1. 浏览器侧 token 过期 → 自动刷新 → 重放链路未实测（代码路径存在；NOT_RUN）。
2. 文件上传经隔离后端的端到端实测未执行（附件上传、`/uploads` 回读 NOT_RUN）。
3. 退出登录浏览器实测未单独截图（代码链路 `authStore.logout()` 已核）。
4. 菜单树角色差异化：本轮 API 层两角色菜单一致，未在前端菜单渲染层复核隐藏规则。

## 6. 证据与日志

- `F:\hse-sprint13\logs\pc-build-naive.log`
- `F:\hse-sprint13\evidence\wp-d-pc\net\`（登录/菜单/用户/业务列表 JSON）
- `F:\hse-sprint13\evidence\wp-d-pc\ui\admin-0*.png`（登录页/滑块后/登录后看板）
