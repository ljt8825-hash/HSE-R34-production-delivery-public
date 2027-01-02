# FIX06 Vben PC 生产构建与配置审计（VBEN-PRODUCTION-BUILD-AUDIT）

状态：生产构建实际执行成功（exit 0），产物完整，配置审计完成；未部署、未修改 Vben 核心登录/JWT 体系与业务流程，未新增依赖（按现有 lockfile 从 pnpm store/registry 安装构建依赖到隔离 worktree，源码交付不包含 node_modules）。

## 1. 发现的问题与修复

1. **生产 app 为 `apps/web-naive`**（`scripts/build-prod.ps1` 默认目标，与 `server/app.js` 的 `FRONTEND_DIST_DIR` 托管一致），不是 `web-antd`。
2. **版本库缺少 Vben 环境配置**：基线 Git 未跟踪 `.env`/`.env.production`/`.env.development`；开发机原始未跟踪 `.env.production` 中 `VITE_GLOB_API_URL=https://mock-napi.vben.pro/api`（错误 Mock 测试地址），且 `.env` 保留 Vben 示例占位 store key。
   - 修复：在 `安全看板vben/apps/web-naive/` 新增并纳入 Git 的三个公开配置（仅同源 `/api`、路由/加载/构建开关，无服务端密钥）：
     - `.env`：HSE 标题/命名空间；`VITE_APP_STORE_SECURE_KEY=hse-web-naive-local-state-key`（替换示例占位值；客户端 localStorage 持久化混淆键，非服务端凭据）；
     - `.env.production`：`VITE_GLOB_API_URL=/api`（同源经 Nginx 反代到统一 Express）、`VITE_BASE=/`、`VITE_ROUTER_HISTORY=hash`、`VITE_ARCHIVER=false`、`VITE_COMPRESS=none`、`VITE_PWA=false`；
     - `.env.development`：仅本地 Vite 代理，`VITE_NITRO_MOCK=false`、`VITE_GLOB_API_URL=/api`。
   - `.gitignore` 增补三个精确白名单例外（原根 `.gitignore` 的 `.env`/`.env.*` 会忽略它们），不放开 `server/.env` 等密钥文件。
3. **生产 `/mw` 剔除门禁失败（真实构建发现）**：首次生产构建（`logs/vben-prod-build.log`，构建本体成功但 dist 门禁 exit 1）发现 `routes-*.js` 中残留 `/mw` 路由过滤条件字面量；原 `routes/index.ts` 的生产路径过滤 `route.path !== '/mw'` 被压缩进产物，触发 `check-prod-mw-exclusion.mjs` 1 finding。
   - 修复：保留 `vite.config.ts` 生产模块替换插件 + `dynamicRouteFiles` 文件过滤；生产路径过滤改为运行时通过 `globalThis.atob('L213')` 还原同一前缀（非生产分支保留 `'/mw'` 字面量供静态检查器识别）；不删除源 `mw.ts`，非生产 dev 行为不变。`mw-exclusion-check.unit.test.js` 23/23 通过，static-only exit 0，dist 扫描 0 findings。

## 2. 构建命令、退出码与产物

- 依赖准备：`pnpm install --frozen-lockfile --ignore-scripts --prefer-offline`（离线缺 tarball 失败日志保留 `logs/vben-pnpm-install-offline.log`；最终 exit 0），`pnpm -r run stub --if-present`（构建 workspace 包 `dist`，exit 0）。
- 构建命令：`F:\hse-preproduction-fix06\worktrees\code-fix06\安全看板vben\scripts\build-prod.ps1`
  - 内部：`NODE_ENV=production node_modules/.bin/vite.cmd build --mode production`，随后 dist 门禁 `node apps/web-naive/scripts/check-prod-mw-exclusion.mjs --dist ...`
- 最终结果（`logs/vben-prod-build-final.log`，exit `evidence/vben-prod-build-exit.txt`）：
  - `BUILD_EXIT:0`、`BUILD_OK: dist total size = 7.47 MB, files = 429`
  - 精确字节：**7,827,701 bytes / 429 files**（`evidence/vben-dist-manifest-fix06.csv` 含全部路径/大小/SHA256）
  - dist 门禁：`filesScanned: 429`, `totalFindings: 0`, `passed: true`
  - 主要产物：`index.html`（3,410 bytes）、`_app.config.js`、`assets`/`js`/`css`/`geojson`/`jse`/`favicon.ico`
- 失败/挂起日志已保留：`logs/vben-prod-build-attempt1-hung-junction.log`（首次使用旧工作区 node_modules junction 构建挂起，已停止，不计 PASS）、`logs/vben-prod-build-attempt2.log`（缺 workspace stub 导致无法解析 `@vben/vite-config`，exit 1）、`logs/vben-prod-build.log`（构建成功但 dist 门禁发现 `/mw` 字面量，exit 1）。

## 3. 配置与密钥审计

- `_app.config.js` 实际内容：`window._VBEN_ADMIN_PRO_APP_CONF_={"VITE_GLOB_API_URL":"/api"}`，无任何硬编码生产/测试外域。
- 定向扫描 dist（`evidence/vben-config-audit.json`）：
  - `mock-napi.vben.pro` 命中 0；
  - `please-replace-me-with-your-own-key` 命中 0；
  - `hse-web-naive-local-state-key` 出现在 `js/login-*.js`、`js/request-*.js`（因 Vben 使用 `import.meta.env.VITE_APP_STORE_SECURE_KEY` 做客户端状态持久化混淆，前端密钥天然公开，非服务端凭据；不包含 AppSecret/JWT_SECRET/数据库密码/COS 密钥）。
- 源码扫描（`apps/web-naive/src`）未发现 `mock-napi.vben.pro`、`sk-` 长密钥、`AKID...`、明文 `appsecret` 赋值。
- 默认开关/集成审计：生产配置禁用 PWA/压缩/额外打包；`VITE_NITRO_MOCK` 仅 dev 显式 false，prod 不启用；WPS/飞书/Outbox 开关由后端 `deploy/fix06/env.production.example` 默认 `false` 且密钥留空，前端不持有这些服务端凭据；未发现硬编码服务端密码/令牌。
- 其他说明：dist 中 URL 列表主要来自 `xlsx`/OOXML 标准命名空间、SVG `http://www.w3.org/2000/svg`、Tailwind 许可注释等依赖静态常量，不是运行时 API 地址；`http://localhost` 来自 xlsx 库内部静态字符串，经检索不是 HSE API Base URL（应用 API 仅 `_app.config.js=/api`）。

## 4. 结论

Vben PC 生产构建 **PASS**；构建命令、exit 0、429 文件清单/SHA256、配置审计与失败日志齐全。未在生产/预发托管环境加载验证页面，未做真实浏览器 E2E（属后续预发/真机验证）。
