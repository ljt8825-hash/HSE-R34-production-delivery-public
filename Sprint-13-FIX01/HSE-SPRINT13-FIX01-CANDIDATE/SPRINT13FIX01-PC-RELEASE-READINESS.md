# SPRINT13FIX01-PC-RELEASE-READINESS — PC 管理端发布前收口（WP-E）

## 0. 基线与隔离环境

- 仓库：`ljt8825-hash/HSE`；本地裸仓库 `F:\hse-sprint07\repo.git`
- 基线：`integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`）
- 工作 worktree：`F:\hse-sprint13-fix01\worktrees\wp-e-pc`；分支 `fix01/wp-e-pc`
- 工程目录：`安全看板vben/apps/web-naive`（未改用 web-antd；未改 Vben 核心；未引入新 UI 库）
- 本轮提交 HEAD：`9790e56c323215320a535b961517a26c081bbf83`，父提交 `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`
- 隔离 PG：`127.0.0.1:55432`（PG17，user postgres，trust），库 `test_hse_fix01_pc`，由 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（166 表/553 行基线）经 `pg_restore` 创建；未连 5432 / 腾讯云 / 生产库。
- Express 隔离端口 `15843`；Vite 开发/预览 `5193`；Chrome CDP `9343`（独立 profile `F:\hse-sprint13-fix01\tools\chrome-profile-9343`）。
- 边界：未 push、未合并、未改 main / PR#7；未碰其他 WP 的 worktree / 进程 / 文件；未部署、未切流、未扩大授权。

## 1. 收口状态总表

| # | 任务项 | 状态 | 实测命令 / 证据 | 结果摘要 |
|---:|---|---|---|---|
| 1 | 生产构建 | PASS | `pnpm run build:naive`（= `pnpm run build --filter=@vben/web-naive` → `vite build --mode production`） | exit=0；`Tasks: 11 successful, 11 total`；`dist` 429 文件 / 7,825,276 字节（js 363、css 63、html 1、ico 1、geojson 1）；日志 `logs/wp-e-build-naive.log` |
| 2 | 构建产物密钥 / 测试地址扫描 | PASS_WITH_GAPS | `tools/wp-e-pc/06-scan-dist.ps1`；`evidence/wp-e-pc/dist-secret-scan.json` | 无 `127.0.0.1:15843`、无 `15843` 端口串；`5193` 两处命中均为 SVG 路径坐标（误报）；`http://localhost` 一处为 vben 全局 URL 兜底（非接口地址）；`admin123`/`admin1234` 各 1 处，位于用户管理弱口令**拒绝字典**，非默认凭据；详见 `SPRINT13FIX01-PC-TYPECHECK-AND-PRODUCT.md` |
| 3 | 真实浏览器登录（真实滑块拖动） | PASS | CDP `Input.dispatchMouseEvent` 按下→26 步拖动→松开，未调用组件内部 `checkPass()`；脚本 `tools/wp-e-pc/10-browser-login.cjs`；证据 `net/login-admin-login-result.json`、`ui/login-admin-0{1,2,3}-*.png` | admin 登录成功，localStorage accessToken 落库，跳转 `/overview/safety-overview`，标题「安全总览 - HSE安全管理系统」 |
| 4 | 错误口令 / 匿名访问分支 | PASS | `tools/wp-e-pc/04-probe-api.ps1`；`net/probe-api-summary.json` | 错误口令 `POST /api/auth/login` → 401；匿名 `GET /api/core/menus` → 401 |
| 5 | 隐患闭环（登记→整改→复核→关闭，刷新持久化，DB 回读） | PASS | `tools/wp-e-pc/07-api-closure.cjs`；`net/api-closure.json`；`db/db-readback.json`；浏览器 `ui/verify-hazard-list.png` | 隐患 #3：create/rectify/submit-review/review/close 全部 200，DB 终态 `closed`；浏览器隐患清单刷新后记录仍在，状态已关闭、动作为只读 |
| 6 | 事故闭环（登记→调查→措施→提交→验证→结案） | PASS | 同上；`net/api-closure.json`；`db/db-readback.json`；浏览器 `ui/verify-accident-list.png` | 事故 #2：create/investigation/rectification/submit/verify/close 全部 200，DB 终态 `已结案`，调查台账 1 条、整改措施 `已通过`（verified_by=admin）；浏览器事故列表刷新后记录仍在 |
| 7 | 三违闭环（登记→整改→复核→关闭） | PASS | `tools/wp-e-pc/08-violation-fix.cjs`；`net/violation-closure-fix.json`；`db/db-readback.json`；浏览器 `ui/verify-violation-list.png` | 三违 #2：create/rectify(handlerId=2)/review(合格) 全部 200 code=0，DB 终态 `已关闭`、review_result `合格`；浏览器三违记录刷新后记录仍在 |
| 8 | 不同角色权限差异 | PASS_WITH_GAPS | `net/probe-api-summary.json`、`net/users-admin.json`、`net/users-manager.json`、`net/menus-admin.json`、`net/menus-manager.json` | admin `GET /api/core/users` 200；hse_manager（sprint10_manager）同接口 **403**「权限不足，无法执行此操作」；两角色菜单码均为 32 条（后端角色强校验为准） |
| 9 | 上传文件关联业务记录 | PASS | `tools/wp-e-pc/09-attachment.cjs`；`net/attachment-result.json`；`db/db-readback.json`；磁盘 `tmp/wp-e/uploads/documents/1798582789393_t1n0n3xli.doc`（100 字节） | 隐患 #3 附件 #1：DB `hazard_id=3`、原始名 `wp-e-hazard-attachment.doc`、file_size 100、uploaded_by=系统管理员（取自认证身份）、is_latest=true；本地磁盘存储模式（COS 关闭）；私有静态访问需鉴权 |
| 10 | TypeScript 类型检查 | PASS_WITH_GAPS | `tools/wp-e-pc/15-typecheck-summary.cjs`；日志 `logs/wp-e-typecheck-pre.log`、`wp-e-typecheck-post.log`；证据 `evidence/wp-e-pc/typecheck-summary.json` | 修前 229 / 修后 229，exit=2；本轮改动文件（bootstrap.ts、login.vue）0 条类型错误；剩余为 Sprint-13 基线历史类型债，未改 tsconfig、未大范围改无关模块 |
| 11 | 代码提交 | PASS | `git show --stat` | 提交 `9790e56`，2 文件 +6/-3；未 push；跟踪文件干净；未提交 t3 审计 JSON |
| 12 | 进程 / 端口清理 | PASS | `tools/wp-e-pc/16-cleanup.ps1`；`logs/wp-e-cleanup.log` | 仅停止本轮启动的 Express(32544)/Vite(32856)/Chrome(40964)；清理后 15843/5193/9343 均无监听，三个 PID 均不存在 |

> 状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED；NOT_RUN 不计为 PASS。

## 2. 本轮总体判定

- 整体状态：**PASS_WITH_GAPS**。
- 闭环链路（隐患 / 事故 / 三违）在隔离 Express + 隔离 PG 上完成真实写入与 DB 回读，终态与页面一致；生产构建 exit=0；登录真实滑块通过；角色越权访问被后端 403 拦截；附件与业务记录关联一致。
- 主要缺口（见第 5 节）：三类记录的创建与流转主要经与 PC 前端同一套隔离 Express/API 完成，浏览器侧完成了真实滑块登录、清单刷新持久化与截图核验；未在浏览器表单中逐点驱动建单；COS 预签名未使用（本地磁盘模式）；移动端/H5/小程序不在本轮 WP-E PC 范围。

## 3. 证据与日志索引

- 证据目录：`F:\hse-sprint13-fix01\evidence\wp-e-pc\`
  - `net/`：登录、探测、闭环、附件、权限 API 响应 JSON
  - `ui/`：登录与三清单关键截图
  - `db/`：DB 回读汇总 `db-readback.json`
- 日志目录：`F:\hse-sprint13-fix01\logs\wp-e-*`
  - `wp-e-typecheck-pre.log` / `wp-e-typecheck-post.log`
  - `wp-e-build-naive.log`
  - `wp-e-backend-out.log` / `wp-e-backend-err.log`
  - `wp-e-frontend-out.log` / `wp-e-frontend-err.log`
  - `wp-e-cleanup.log`
- 工具脚本：`F:\hse-sprint13-fix01\tools\wp-e-pc\`（01~17，编号见各节引用）

## 4. 未完成 / 阻断项

- 无 EXTERNAL_BLOCKED。
- 浏览器表单级逐字段建单未驱动（API 闭环已覆盖真实写入与回读），详见 `SPRINT13FIX01-PC-E2E-CLOSURE.md` 第 4 节说明。

## 5. 边界声明

- 未修改 main、PR#7、其他集成分支；未 push 远端；未操作生产数据库、Cloudflare、Nginx、飞书、G 盘及 D 盘原始小程序；未安装新软件、未改动既有 PG 服务与数据目录。
- 隔离 DB 做了一处**纯数据库**的环境适配：`menus` 表补加 `is_deleted boolean NOT NULL DEFAULT false`（sprint10 dump 缺该列，而当前菜单服务查询该列）；未改动后端源码。
