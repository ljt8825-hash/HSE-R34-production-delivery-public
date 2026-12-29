# SPRINT13-PC-RELEASE-READINESS — PC 管理端发布前收口（WP-D）

- 分支：`sprint13/wp-d-pc`（worktree `F:\hse-sprint13\worktrees\wp-d-pc`）
- 基线 HEAD：`eca87301414c00f6e30d76e86b2df281ac950972`（Sprint-12 最终）
- 应用：`安全看板vben/apps/web-naive`（未改用 web-antd；未改 Vben 核心；未引入新 UI 库）
- 隔离环境：PG `127.0.0.1:55432/test_hse_sprint13_pc`（PG17, trust）；Express `15833`；Vite `5191`；Chrome CDP `9341`（独立 profile `F:\hse-sprint13\tools\chrome-profile-9341`）。
- 边界：未连 5432/腾讯云/生产库；未部署、未切流、未 push、未合并；未碰 main/PR#7/其他 worktree。

## 1. 收口状态总表

| # | 任务项 | 状态 | 实测命令 / 证据 | 结果摘要 |
|---:|---|---|---|---|
| 1 | TypeScript 类型债收口 | PASS_WITH_GAPS | `pnpm --dir apps/web-naive run typecheck` | 修前 229 / 修后 229，exit=2；明细见 `SPRINT13-PC-TYPECHECK-CLOSURE.md` |
| 2 | 生产构建 | PASS | `pnpm run build:naive` | exit=0，11/11 tasks，`dist` 429 文件；`logs/pc-build-naive.log` |
| 3 | 生产环境配置/密钥/调试开关审计 | PASS_WITH_GAPS | 源码 + `dist` 检索 | 无测试地址/密钥入产物；演示账号默认口令随包（F1）；详见 `SPRINT13-PC-AUTH-SECURITY.md` |
| 4 | 登录验证链路（真实滑块拖动） | PASS | CDP `Input.dispatchMouseEvent` 真实拖动滑块 | admin 登录成功，跳转 `/overview/safety-overview`，token 落库；未用 `checkPass()` 替代 |
| 5 | 登录失败 / 验证码失败分支 | PASS | API 错误口令 401 | 错误口令 → 401 `用户名或密码错误`；匿名访问受保护接口 401 |
| 6 | 角色菜单 / 数据权限 | PASS_WITH_GAPS | `/api/core/menus`、`/api/core/users` | admin 200/200；hse_manager 菜单 200、用户列表 **403**；两角色菜单树一致（观察项） |
| 7 | 核心业务浏览器闭环（隐患/事故/三违 新增→流转→刷新持久化） | NOT_RUN | API 列表 200 + DB 回读 | 列表接口三类各 200；DB 种子计数 hazards 1 / violation_records 1 / accidents 1；浏览器新增与流转本轮未执行 |
| 8 | 代码提交 | PASS | `git status --porcelain` | 跟踪文件干净，本轮无源码改动；无 commit（基线 HEAD 不变） |

> 状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED；NOT_RUN 不计为 PASS。

## 2. 生产构建与产物检查

- 命令：`pnpm run build:naive`（=`pnpm run build --filter=@vben/web-naive`，`vite build --mode production`）。
- 结果：exit=0；`Tasks: 11 successful, 11 total`；产物 `apps/web-naive/dist` 429 文件（css/geojson/js/jse、`_app.config.js`、`index.html`、favicon）。
- 产物检索：`dist/**/*.js` 未命中 `127.0.0.1:15833/5191/5881`；`_app.config.js` 为空配置对象。
- 构建告警：部分 chunk >500 kB（vxe-table/echarts/xlsx 等），仅体积提示，不阻断。

## 3. 登录验证链路（真实滑块）

- 驱动方式：CDP 浏览器级 `Target.attachToTarget` + `Input.dispatchMouseEvent`（mousePressed → 26 步 mouseMoved → mouseReleased），手柄选择器 `div[name="captcha-action"]` / `.cursor-move`；**未调用组件内部 `checkPass()`**。
- 实测结果（`net/admin-login-result.json`）：
  - 表单填充：用户名 `admin`，口令长度 8。
  - 滑块手柄几何：44×38，轨道 446×40；拖动后 `handleLeft=402px`（拖到底）。
  - 提交后跳转 `http://127.0.0.1:5191/overview/safety-overview`，标题 `安全总览 - HSE安全管理系统`，localStorage accessToken 存在。
  - 网络：`/api/auth/login` 200、`/api/user/info` 200、`/api/auth/codes` 200、`/api/hse/safety-overview/summary?year=2026` 200。
- 截图：`ui/admin-01-login-page.png`、`admin-02-after-slider.png`、`admin-03-after-login.png`。
- 失败分支：错误口令 `POST /api/auth/login` → 401；匿名 `GET /api/core/menus` → 401。
- 代码位置：滑块组件 `packages/effects/common-ui/src/components/captcha/slider-captcha/index.vue`（内部 `actionRef` 已绑定到 `slider-captcha-action.vue`，手柄 `name="captcha-action"`）；登录表单 `apps/web-naive/src/views/_core/authentication/login.vue`。本轮未改动该组件（属 Vben 核心，不改）。

## 4. 角色 / 菜单 / 数据权限

| 接口 | anon | admin | sprint10_manager（hse_manager） |
|---|---|---|---|
| `GET /api/core/menus` | 401 | 200 / 32 条 | 200 / 32 条 |
| `GET /api/core/users` | 401 | 200 | 403 |
| `POST /api/auth/login` 错误口令 | 401 | — | — |

- 隔离库用户：admin(admin)、sprint10_admin(admin)、sprint10_manager(hse_manager)；manager 口令已在隔离库对齐为 admin123（仅测试库）。
- 观察项：两角色 `/api/core/menus` 返回权限集合一致；授权差异在接口级（用户列表 403）。前端菜单按角色隐藏规则未在本轮复核。
- 证据：`net/menus-admin.json`、`net/menus-manager.json`、`net/users-admin.json`、`net/users-manager.json`、`net/me-admin.json`。

## 5. 核心业务复核（隔离库）

- API 列表（admin）：`/api/hazards` 200、`/api/violations` 200、`/api/accidents` 200（`net/business-lists-admin.json`）。
- DB 回读（`db/readback-baseline.txt`）：`hazards=1`、`violation_records=1`、`accidents=1`，与 API 列表计数一致；为本轮 v2 dump 种子数据，未新增记录。
- 未闭环：浏览器侧「列表 → 新增 → 关键流转 → 刷新持久化」本轮 NOT_RUN（未填写业务表单、未发起流转、未回读新增行）。

## 6. 本轮未做的事 / Gaps

1. 类型债 229 条本轮 0 条落地（详见 TYPECHECK-CLOSURE §4/§6）；不阻断运行，但集中在隐患/事故/考核视图。
2. 业务浏览器闭环（隐患/事故/三违新增与流转）NOT_RUN；仅完成列表可达性与 DB 基线计数回读。
3. token 过期自动刷新、退出登录、附件上传经隔离后端的端到端实测 NOT_RUN（代码链路已核）。
4. 菜单树角色差异化未在前端渲染层复核。
5. 隔离库为 v2 dump 恢复；WP-B 01/02 候选脚手架表（event_log / metric_rule / sanwei_monthly 等）0 行，未回填业务评分数据。

## 7. 提交与工作树状态

- `git status --porcelain`：空（无跟踪文件改动）；`.env`、`dist/`、内部 stub 构建产物均为 gitignored。
- 本轮无源码 commit；`sprint13/wp-d-pc` 仍指向基线 `eca87301414c00f6e30d76e86b2df281ac950972`。
- 未提交审计 JSON（按主线要求，审计文件由 Organizer 统一重生成）。

## 8. 证据清单

- 日志：`F:\hse-sprint13\logs\`（`pc-typecheck-pre.log`、`pc-typecheck-post.log`、`pc-build-naive.log`、`pc-backend-out.log`、`pc-backend-err.log`、`pc-frontend-out.log`、`pc-frontend-err.log`）
- 网络/结果：`F:\hse-sprint13\evidence\wp-d-pc\net\`（login-admin-resp、menus/users admin+manager、admin-login-result、business-lists-admin）
- 截图：`F:\hse-sprint13\evidence\wp-d-pc\ui\admin-01/02/03-*.png`
- DB 回读：`F:\hse-sprint13\evidence\wp-d-pc\db\readback-baseline.txt`
- 类型债明细：`evidence/wp-d-pc/typecheck-pre.json`、`typecheck-post.json`
- 工具脚本：`F:\hse-sprint13\tools\wp-d-pc\`（后端/前端/Chrome 启动、API 探测、滑块登录 CDP 脚本）

## 9. 残留进程与端口（收尾记录）

见回执：本轮自起的 Express(15833) / Vite(5191) / Chrome(9341) 进程在报告落盘后按 §收尾 停止并释放端口；其他会话既有 node 进程未触碰。
