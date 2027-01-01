# WP-D PC 与小程序交互验收报告

## 1. 已真实验证：隐患主链路（同一 Express + PG）

证据：`evidence/fix01-miniprogram-release-e2e-report.json`，36/36 PASS：

- 小程序提交隐患 → 数据库写入 → PC `/api/auth/login` 后 `GET /api/hazards/:id`、`GET /api/hazards?keyword=...` 可查询，记录 ID 一致、状态 closed。
- 小程序第二条隐患提交/指派/整改 → PC `PUT /api/hazards/:id/review` Pass、`PUT /api/hazards/:id/close` → DB closed；PC 详情 closed；小程序 `GET /api/mobile/v1/hazard/detail` 返回 `已闭环`/`canonicalStatus=closed`。
- 权限一致：小程序伪造角色被忽略，普通员工 assign/review 403；PC 使用管理员权限；服务端统一鉴权。
- 操作日志一致：隐患 1 生命周期 `sys_operation_log` 4 条动作、`hazard_versions` 4 个版本、Outbox 4 条不同 revision；隐患 2 PC review/close 同表记录。
- 附件：小程序上传元数据写 `biz_attachments`、授权 URL 仅本地；PC 对附件 URL 的权限访问未做独立 E2E，标记未验证。
- 无双主写：小程序只经 Express 写 PG；PC 与小程序共用 hazards/versions/outbox/audit 表，未发现任一端直写飞书。

## 2. 隐患之外业务真实完成度

| 业务 | 小程序侧 | PC 侧 | 跨端交互 | 结论 |
|---|---|---|---|---|
| 巡查 | 提交落 `grid_inspection_records`、照片关联 attachment；列表/meta/summary/inbox/dispatched 200 | PC 端存在巡查/台账路由代码，但本轮未调用 PC API 查询该记录 | 未进行 PC↔小程序同一巡查记录查询/更新 E2E | 小程序侧 IMPLEMENTED_AND_TESTED；PC 跨端 NOT_TESTED |
| 培训 | 8 个页面均真实调 `/api/mobile/v1/training/*`；list/todos/summary E2E 200；submit/review/onboard/inspect 仅代码/Jest | PC 有 `/api/training`、`/api/hse/todos` 等路由，但未做 PC UI/API 跨端测试 | 未验证同一培训记录两端状态/权限一致 | 小程序读接口部分验证，写/跨端 NOT_TESTED |
| 任务/指派 | 页面调 `/assign`、`/assign/complete`；E2E 仅验证隐患 assign 路径 | PC 有 `/api/hse/workflow/tasks`、`/api/hse/todos` 路由 | 未验证 PC 处理任务后小程序回读 | 部分 IMPLEMENTED_NOT_TESTED |
| 附件权限 | 上传/授权 URL/legacy token E2E PASS | PC 访问同一附件授权未 E2E | 未验证 | 小程序 PASS；PC 跨端 NOT_TESTED |
| 操作审计 | 隐患 audit 7 条（2 隐患：4+3）核验 | PC 同库查询隐患 | 隐患一致；其他业务未核验 | 隐患 PASS，其余未验证 |

## 3. 边界

未运行 Vben PC 浏览器 UI 自动化/构建；未在真实微信端运行；未验证生产环境。以上未测试项不得按“接口存在”视为已完成跨端验收。
