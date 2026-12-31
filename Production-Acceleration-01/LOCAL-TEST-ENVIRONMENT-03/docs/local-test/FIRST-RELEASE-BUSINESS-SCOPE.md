# HSE 首发业务真实范围核验（HSE-LOCAL-TEST-ENVIRONMENT-03 / Task A）

- 基线：分支 `integration/hse-production-acceleration-01`，起始 HEAD `a254a6e2a2fa1ddacaf0471f72941ebabab5cfc7`（父：Task02 代码提交 `4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`，其父 `ebb41f820c97d1fa55fe2941b102eeca90850fc9`）。
- 方法：以当前前端实际页面/API 引用为入口，追踪 `页面 → API → Express 路由 → Controller → Service → SQL → PostgreSQL`，不按旧测试文件名判断业务是否废弃。
- 证据文件：`F:\hse-local-test\logs\r3-frontend-endpoint-refs.txt`、`F:\hse-local-test\logs\r3-api-probe-2.json`、`F:\hse-local-test\logs\r3-e2e-first.out.log`、`F:\hse-local-test\logs\r3-e2e-second.out.log`、`F:\hse-local-test\logs\r3-e2e-runner\*`。

## 1. 首发范围总表

| 业务域 | 前端真实页面/调用证据 | 后端正式路由 → Service → PostgreSQL | 结论 |
|---|---|---|---|
| 登录/身份认证 | `web-naive` 登录调用 `/api/auth/login`、`/api/auth/refresh`、`/api/auth/logout`、`/api/auth/current-user` | `routes/auth.js` → `users`、`login_attempts`；生产模式 5 次失败锁定 15 分钟（HTTP 423） | 首发必须支持（PASS，见 C1） |
| 角色与数据权限 | 前端路由按角色/权限码渲染；`middleware/auth.js`、`requirePermission`、组织范围守卫 | admin/hse_manager/production/grid_inspector/viewer 分权；未绑定员工 fail-closed；跨组织拒绝 | 首发必须支持（PASS，见 C1） |
| 安全隐患 | `web-naive/src/views/hazards/index.vue` 调用 `/api/hazards`、`/api/hazards/:id/{rectify,submit-review,review,close}`、`/stats` | `routes/hazards.js` → `hazardService` → `hazards`、`hazard_versions` | 首发必须支持（PASS，见 C2；本轮补强表单校验） |
| 三违管理 | `web-naive` 三违页面调用 `/api/violations`、`/:id/rectify`、`/:id/review`、统计接口 | `routes/violations/main.js` → `violationController` → `violationService` → `violation_records`、`hse_assessment_rule` | 首发必须支持（本轮发现 `hse_assessment_rule` 缺列 P0，已迁移 014 修复，C3 PASS） |
| 事故管理 | 前端事故页调用 `/api/accidents`、`/:id`、`/investigations`、`/rectifications`、`/:id/close` | `routes/accidents.js` → `accidentService` → `accidents`、`accident_rectifications`、`accident_versions` | 首发必须支持（PASS，见 C4；直接改状态为已结案被业务规则拒绝属正确守卫） |
| 检查计划/任务/记录 | 检查中心页面调用 `/api/hse/employee/inspection-plans`、`/inspection-tasks`、`/inspection-records` | `routes/hse-employee*.js` + `inspectionCenterService` → `inspection_plan`、`inspection_task`、`inspection_records` 等 | 首发必须支持（PASS；`inspectionHazardClosure03.integration.test.js` 15/15 通过） |
| 培训计划/记录/统计 | 培训页面调用 `/api/training/plans`、`/records`、`/ledger`、`/stats` | `routes/training.js` → `trainingRecordService` / `trainingPlanService` → `training_records` 等 | 首发必须支持（PASS，见 C5；本轮修复空姓名服务端校验缺口） |
| 附件上传/下载/权限 | 附件组件调用 `/api/hse/file-records/upload`、`/`、`/:id`、`/download/:id` | `routes/file-records.js` → `file_records` + 磁盘对象；非管理角色仅本人可读 | 首发必须支持（PASS，见 C6；本轮修复上传目录不存在导致 500） |
| 数据导入日志 | 导入页面调用 `/api/import/logs`、`/api/import/logs?moduleType=...&status=...` | `routes/import.js` → `importQueryService` → `import_logs` LEFT JOIN `file_records` | 首发必须支持（本轮修复 SQL 列歧义 P0，C5 回归 PASS） |
| Outbox + Feishu 异步同步 | 移动端 v1 提交后 PG 同事务写 `pg_sync_outbox`，Worker 消费并 Mock 飞书记录 | `routes/mobileV1Legacy.js` → `feishuOutboxWorker` → `pg_sync_outbox` / `external_record_map` | 首发必须支持（`sprint05-pg-outbox-chain.test.js` 3/3 通过；真实飞书 API 未验证，仅本地 Mock） |
| 首页/HSE 管理端看板 | `web-naive` 首页调用 `/api/dashboard/metrics`、`/api/overview/summary`、`/api/health` | `routes/dashboard.js`、`routes/overview.js`、`app.js` health → PostgreSQL | 首发必须支持（真实 PG 探针 HTTP 200；`/api/health` 新响应 `code=0,data.status=ok`） |
| 告警中心 | 当前前端调用 `/api/hse/alerts` | `routes/hse-alerts.js` → `hse_alerts` 等 | 首发必须支持（旧 `/api/alerts` 已被替代） |
| 通知中心 | 当前前端调用 `/api/hse/notifications` | `routes/hse-notifications.js` | 首发必须支持（旧 `/api/notifications` 已被替代） |
| 工作流 | 当前前端调用 `/api/hse/workflow/*` | `routes/hse-workflow.js` | 首发必须支持（旧 `/api/workflow/*` 已被替代） |
| 应急管理 | 当前前端按子模块调用 `/api/emergency/plans`、`/drills` 等 | `routes/emergency.js` 子路由 | 首发必须支持子模块；旧 `/api/emergency` 根列表不再使用（`DEPRECATED_API_CONFIRMED`） |
| 风险地图/专项检查/外委记录等 | 现有专项页面与专项套件 | 现有业务路由与对应表 | 首发暂不开放新增强制电子流程；已有专项套件通过，历史接口保留现状 |
| 目标责任契约旧接口 | 当前前端调用 `/api/objectives/employees/responsibility` 等新接口 | 旧 `/api/objectives/contract` 已不在当前前端调用 | 已由新接口替代（`DEPRECATED_API_CONFIRMED`） |
| 危险作业 site-mgmt | 当前前端与后端均未检出 `/api/site-mgmt/hazardous-work` 正式引用 | 无当前正式路由 | 历史功能待确认 / 非首发范围（`OUT_OF_FIRST_RELEASE_SCOPE_CONFIRMED`） |
| AI 生成记录 | 不在首发核心闭环；当前无 `ai_%` 表初始化 | 旧 AI 辅助测试依赖 `ai_generation_records` | 历史功能待确认（AI 仅辅助建议、人工确认；非首发阻断） |

## 2. 首发业务链路核验结论

1. 首发核心业务 `登录认证 → 隐患/三违/事故闭环 → 检查/培训 → 附件 → Outbox/Worker → 看板` 均存在当前前端真实调用、Express 正式路由、Service 与 PostgreSQL 持久化，不是“只有测试文件”。
2. 旧 `/api/alerts`、`/api/notifications`、`/api/workflow/*`、`/api/objectives/contract`、`/api/emergency` 根路径已被 `/api/hse/*` 或子路由替代；旧测试使用旧路径的失败不能简单等同首发缺陷，但必须保留 `DEPRECATED_API_CONFIRMED` 证据。
3. `site-mgmt/hazardous-work` 与 `ai_generation_records` 属于当前首发未使用的历史能力；未删除代码、未恢复旧双写、未扩大到首发范围，后续由项目负责人确认归档/移除计划。
4. 本轮实测发现并修复的首发缺陷：
   - `hse_assessment_rule` 缺 `adapter_key/integration_status/...` → 三违列表在真实 PG 报 `42703 column "integration_status" does not exist`；新增正式迁移 `014_rule_engine_observability_columns.sql`。
   - `importQueryService.js` JOIN `file_records` 后 `module_type/status` 列歧义 → 已限定 `l.module_type/l.status`。
   - 培训记录空姓名服务端接受 → 已补 `trainingRecordService` 必填校验（与前端一致）。
   - `web-naive` 隐患表单缺 `measure/checkDate` 必填校验与默认日期 → 已补默认今日与提交校验。
   - 附件上传目录不存在导致首次上传 500 → `routes/file-records.js` 已按需 `mkdirSync(..., {recursive:true})`。
5. 未自行改变业务方向、未开放任何权限、自动考核保持默认关闭；真实飞书 API 仍未验证，仅本地 Mock 验证 Outbox/Worker 幂等、重试、失败记录和断连恢复。
