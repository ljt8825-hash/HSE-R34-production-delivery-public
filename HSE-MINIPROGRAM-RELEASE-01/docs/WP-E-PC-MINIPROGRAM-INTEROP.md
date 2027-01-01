# WP-E PC 与小程序数据互通报告

## 1. 结论

PC Vben 与小程序共用 HSE Express API 与 PostgreSQL 正式表；本地隔离 E2E 已验证**双向互通**：

- 小程序提交的隐患记录，PC 通过 `POST /api/auth/login` 取得管理员 token 后，`GET /api/hazards/:id` 与 `GET /api/hazards?keyword=...` 均可查询，记录 ID 与状态一致（`closed`）。
- PC 对小程序提交的第二条隐患执行 `PUT /api/hazards/:id/review`（`reviewResult:'pass'`）与 `/close` 后，数据库状态 `closed`；PC 详情为 closed；小程序 `GET /api/mobile/v1/hazard/detail` 返回展示状态 `已闭环`、`canonicalStatus=closed`。

证据：`logs/fix03-miniprogram-release-e2e.log`、`evidence/fix03-miniprogram-release-e2e-report.json`（35/35 PASS，exit 0）。

## 2. 对应关系

| 业务 | 小程序页面 | 小程序 API | PC API | 共用正式表 |
|---|---|---|---|---|
| 隐患列表 | `pages/hazard/list`、`pages/hazard/todos` | `GET /api/mobile/v1/hazard/list`、`/hazard/todos` | `GET /api/hazards` | `hazards`、`hazard_versions` |
| 隐患详情 | `pages/hazard/detail` | `GET /api/mobile/v1/hazard/detail` | `GET /api/hazards/:id` | `hazards`、`hazard_versions`、`biz_attachments` |
| 隐患上报 | `pages/hazard/form` | `POST /api/mobile/v1/hazard/submit` | 创建接口同表 | `hazards`、`hazard_versions`、`outbox`、`audit_logs` |
| 指派/整改/复核/关闭 | `pages/hazard/{assign,rectify,review}` | `/hazard/assign`、`/hazard/rectify`、`/hazard/review` | `PUT /api/hazards/:id/review`、`/close` | 同上 |
| 巡查记录 | `pages/check`、`records`、`detail`、`stat` | `/patrol/meta`、`/patrol/submit`、`/patrol/records` | PC 巡查台账接口 | `grid_inspection_records`、`biz_attachments`、`outbox` |
| 身份与权限 | `pages/login`、`me` | `/api/wechat-auth/*`、`/api/mobile/v1/me` | `/api/auth/login`、`/api/mobile/v1/me` 同源用户/角色 | `users`、`employees`、`wechat_user_bindings`、roles |

## 3. 一致性修复

发现并修复 P0：`mobileV1OpsService.js` 隐患状态仅识别旧中文状态，导致 PC 关闭后小程序仍显示 `待整改`。修复后统一 canonical 状态与展示状态映射，列表筛选兼容历史值，并新增 9 项回归测试（PASS）。

## 4. 边界

- 本轮未执行 Vben PC 浏览器端构建/UI 自动化；互通证据来自真实 Express 的 PC HTTP API 与小程序 API 同库查询。
- 权限与数据范围由服务端统一控制，不存在 PC 写 PG、小程序写飞书的双轨路径；小程序不直连 PG。
- 未验证生产环境。
