# HSE-Sprint-10-FIX03 浏览器 E2E 报告

- 日期：2026-12-29
- 环境：本机 Windows；Chrome + Playwright(headless)；候选 Vben 静态构建（最终增量构建与干净构建产物校验一致）；候选 Express `E:\hse-sprint10-fix03\server` 端口 15812；静态代理端口 5174；隔离 PostgreSQL `127.0.0.1:55432/test_hse_fix01_e2e`。
- 账号：admin `sprint10_admin`，hse_manager `sprint10_manager`（测试隔离凭据，仅用于隔离 E2E）。
- 结果文件：`evidence/browser-e2e-result.json`、`evidence/browser-fault-e2e-result.json`、`evidence/browser-timeout-e2e-result.json`
- 原始日志：`evidence/browser-e2e-6.log`（主流程）；`evidence/browser-fault-e2e-2.log`（服务不可用/恢复）；`evidence/browser-timeout-e2e-2.log`（真实超时/恢复）；此前失败轮次日志亦保留在 evidence 目录。
- 截图：`evidence/browser-*.png`、`evidence/fault-*.png`、`evidence/timeout-*.png`

## 一、主流程（真实候选 Express + 隔离 PG）

测试脚本：`evidence/browser-e2e.cjs`

| 用例 | 内容 | 结果 | 关键证据 |
|---|---|---|---|
| A1-admin-login | admin 登录进入安全总览 | PASS | 登录成功，URL `/#/overview/cockpit` |
| A2-admin-menu | admin 菜单包含系统管理 | PASS | 菜单文本含用户/角色/审计 |
| A3-users-list | 用户列表与新增用户按钮 | PASS | 列表含 `sprint10_manager`，`adminNewUserButton=true` |
| A4-roles-list | 角色列表 | PASS | 角色 admin/manager/viewer |
| A2b-overview-cards-degraded | `/api/overview/cards` 降级 200 | PASS | HTTP 200，`degraded=true`，`missingObjects=['public.hse_dashboard_card_config']`，页面无“数据库表不存在” |
| A5-hazard-create | 隐患登记 | PASS | 新增行出现，状态“发现” |
| A6-hazard-rectify | 整改反馈 | PASS | 状态“整改中”，内容“已立即整改完成” |
| A7-hazard-submit-review | 提交复查 | PASS | 状态“待复查” |
| A8-hazard-review-pass | 复查通过 | PASS | 出现“关闭”按钮 |
| A8b-hazard-close | 关闭 | PASS | 状态“已完成” |
| A9-hazard-refresh-persist | 刷新持久化 | PASS | 刷新后行仍在且“已完成” |
| A10a-accident-empty-reporter-blocked | 事故空报告人阻止提交 | PASS | 弹窗保持打开，显示“选择报告人 请输入报告人” |
| A10-accident-create-with-reporter | 选择报告人并创建事故 | PASS | 选择 “Sprint10 Admin”，事故总数 8→9，行可检索 |
| A11-accident-detail-investigate-entry | 详情调查入口 | PASS | 抽屉含“事故详情/开始调查/填写调查信息” |
| A11b-accident-start-investigation | 开始调查 | PASS | 状态“调查中” |
| A11c-accident-investigation-submit-read | 调查信息提交与读取 | PASS | 记录含“FIX03调查员/调查过程/调查发现/调查结论” |
| A11d-accident-investigation-refresh-persist | 刷新持久化 | PASS | 刷新重开后调查记录仍在 |
| A12-violation-create-list | 三违登记与列表 | PASS | 新增三违成功，行数 10 |
| A13-violation-refresh-persist | 三违刷新持久化 | PASS | 刷新后仍在 |
| A14-admin-logout | admin 退出 | PASS | 回到 `/#/auth/login` |
| A15-manager-login | hse_manager 登录 | PASS | 进入 `/#/overview/cockpit`，无 403 |
| A16-manager-menu-diff | manager 菜单权限 | PASS | manager 菜单无“系统管理/用户管理/角色管理” |
| A17a-manager-direct-url-blocked | 直接访问用户管理 | PASS | URL `/#/403?from=%252Fsystem%252Fusers`，页面“访问被拒绝” |
| A17b-manager-refresh-url-blocked | 403 页刷新 | PASS | 刷新仍为 403 |
| A19-api-403-manager-admin-endpoint | manager 访问管理 API | PASS | `GET /api/core/users` HTTP 403 |
| A18-api-401-no-token | 无 token 访问业务 API | PASS | `GET /api/hazards` HTTP 401 |
| A20-admin-user-management-unaffected | admin 管理功能不受影响 | PASS | admin 可进用户管理并见“新增用户/用户列表” |

## 二、权限四层验证

| 层 | admin | hse_manager | 结果 |
|---|---|---|---|
| 菜单 | 显示系统管理 | 不显示系统管理 | PASS |
| 直接 URL | 可访问 `/system/users` | 拦截至 `/#/403` | PASS |
| 按钮 | 显示“新增用户”等 | 不渲染管理页面/按钮 | PASS |
| API | 200 | `/api/core/users` 403 | PASS |

未通过降低后端权限或删除权限校验制造 PASS。

## 三、服务不可用与恢复（真实故障）

脚本：`evidence/browser-fault-e2e.cjs`，结果：`evidence/browser-fault-e2e-result.json`

1. F1 基线：admin 登录进入隐患列表，页面显示隐患数据。PASS
2. F2 真实服务不可用：强制停止候选 Express 进程（真实进程终止），静态代理对 `/api/user/info` 返回 HTTP 502（网关连接拒绝 `ECONNREFUSED 127.0.0.1:15812`）；浏览器页面顶部显示 toast `proxy error: connect ECONNREFUSED 127.0.0.1:15812`；截图 `fault-service-unavailable-502.png`。PASS（记录实际为 502，不伪称 503）
3. 登录态：故障期间 localStorage 中 token 保留（7 个 key，未清空登录态）。PASS
4. F3 恢复：重启真实候选 Express，`/api/health` 返回 200；刷新隐患列表，登录状态保持，页面重新加载隐患总数 13 与列表数据；截图 `fault-service-recovered.png`。PASS

## 四、真实接口超时与恢复

脚本：`evidence/browser-timeout-e2e.cjs`，结果：`evidence/browser-timeout-e2e-result.json`

1. T1 在隔离 PG 中开启事务并 `LOCK TABLE hazards IN ACCESS EXCLUSIVE MODE`，持锁 45 秒；真实候选 Express 的 `/api/hazards` 查询被数据库阻塞；浏览器刷新隐患列表，约 11.3 秒后请求被中断（`net::ERR_ABORTED`），页面显示“请求超时，请稍后再试。”；截图 `timeout-hazards-lock-timeout.png`。PASS
2. T2 释放数据库锁后刷新页面：`/api/hazards`、`/api/hazards/stats` 返回 200，登录状态保持，页面恢复显示隐患总数 13 与列表数据；截图 `timeout-hazards-after-timeout-recovery.png`。PASS

## 五、说明与限制

- 任务文本提到“真实触发 503/服务不可用”；当前候选前端静态代理的对上游连接失败固定返回 502，未产生 503；报告如实记录真实状态码 502，不通过 Mock 或改写代理伪造 503。
- 主流程 E2E 最终全 25 项 PASS；故障脚本 F1-F3 PASS；超时脚本 T1-T2 PASS。
- 所有写操作均在隔离数据库进行；未写入生产数据库。