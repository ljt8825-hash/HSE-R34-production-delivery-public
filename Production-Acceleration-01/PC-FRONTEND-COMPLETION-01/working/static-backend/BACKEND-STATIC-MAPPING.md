# HSE PC 前端 — 静态后端链路全量映射报告

> 任务：HSE-PC-FRONTEND-COMPLETION-01（只读静态分析）。
> 本报告及配套 JSON 仅基于源码静态扫描（正则 / 字符串读取），**未启动服务、未连接数据库、未发起任何真实网络请求**；“路由存在 / 代码存在”不等同于“真实交互通过”。

## 0. 基线与产物

- 仓库：ljt8825-hash/HSE
- 分支：integration/hse-go-live-acceleration-03
- HEAD：`6a8889649e1d0484aa800010bfd473417ada8596`
- Tree：`75ae5b66c65ed1cd53a1af283094761b604ee0b4`
- Parent：`f1517b8996484d9effd83282116a7981562f5d5e`
- 基线 worktree：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`

### 0.1 总体统计

| 指标 | 数值 |
| --- | ---: |
| 前端端点定义（api/*.ts 解析） | 719 |
| wired（匹配到后端路由） | 715 |
| frontend_missing_route（断链） | 1 |
| mock / 演示 / 占位 | 3 |
| unknown（信息不足） | 0 |
| 后端路由（源码扫描枚举） | 1347 |
| 后端路由文件扫描数 | 154 |
| API_ONLY 后端端点合计 | 697 |
| — PC 候选（非排除大类、非 mock） | 605 |
| — mock / 占位 | 25 |
| — 排除大类（移动/微信/运维/WPS/IoT） | 67 |
| 扫描到的 SQL 迁移文件 | 180 |

## 0.2 方法学

1. **前端端点**：从 `evidence/pc-inventory.json.frontendApis` 读取各 `api/*.ts` 中 `requestClient.get/post/put/delete/download` 定义的方法与 URL；模板变量 `${id}` 统一归一化为 `{}`。
2. **后端路由**：独立脚本 `scan-backend.cjs` 只读解析 `server/app.js` 的挂载表（含变量 `require` 与内联 `require` 两种形式），递归展开聚合子路由 `router.use('/', require(...))`，抽取 `router.METHOD('path', …)` 的方法、路径、行号、`requireRole` 角色、handler 标识符、controller/service 依赖与 SQL 表名。
3. **匹配**：前端 `baseURL=/api`（见 `安全看板vben/apps/web-naive/src/api/request.ts:146` 与 `vite.config.ts` 代理注释）；前端 URL 兼容带/不带 `/api` 前缀。`DOWNLOAD` 按 `GET` 匹配。先精确匹配方法+归一化路径，再做子路径前缀匹配。
4. **表 / 迁移**：从路由文件及其引用的 controller/service 文本中正则抽取 `FROM/INTO/UPDATE/JOIN` 后的表名，再与 `server/sql`、`server/db`、`sql` 下 `CREATE TABLE` 的迁移文件反查。
5. **权限线索**：`requireRole(...)` 参数在路由行内解析；全局 `authMiddleware` 见 `server/app.js:260`。

## 0.3 方法学局限（务必结合阅读）

- **路由工厂**：部分 CRUD 由服务层工厂生成（如 `services/trainingShared.js:420/475/548/632` 的 `createTrainingSubRoute`，挂载于 `/api/training/{ledger,new-employees,driver,taihang}`），静态正则无法枚举；本报告已用源码证据补录该工厂端点，标注 `generation=service-factory`。
- **表名为路由级而非端点级**：一张表可能在该路由文件的多个端点中出现，本报告把文件级表集合挂到每个端点上；端点具体读写了哪些表需结合 service/SQL 人工复核。
- **噪声表名**：`age`、`position`、`v_employee_current`（视图）等列名/视图名可能被误判为表；迁移反查同理。
- **数据范围（行级权限）**：乡镇 / 部门 / 网格行级过滤多在 service 或 scope-guard 中间件中实现，静态扫描只能给出“是否检出线索”，不能证明该端点已做严格行级隔离。
- **事务 / 审计**：`BEGIN/COMMIT/ROLLBACK` 与审计表线索来自路由/service 文本正则；跨表写是否在单事务内、是否写审计版本表，需人工复核。
- **API_ONLY 不等于未使用**：后端端点未匹配到前端 `api/*.ts` 的端点定义，可能是被组件直接调用、经通用封装调用，或前端 URL 动态拼接；“存在但无完整前端接入”需二次人工核对。
- **匿名放行端点**：全局 authMiddleware 内置 PUBLIC_ROUTES 白名单（server/middleware/auth.js:103-116，含 login/refresh/logout/health 等），这些端点不要求有效 JWT；映射中 auth=public(匿名放行) 与全局 JWT 已做区分。
- 本报告不评价生产可用性、不代表 E2E 通过。

## 1. 覆盖的 PC 模块及 API 链摘要

| 模块 | 前端 API 文件 | 端点 | wired | 断链 | mock | 主要后端挂载 | 主要 Controller / Service | 主要 PG 表 |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | --- |
| HseObjectives | api/hse/assessment-monthly.ts<br>api/hse/assessment-rule.ts<br>api/hse/checkLedger.ts<br>api/hse/employee-profile.ts<br>api/hse/fileRecords.ts<br>api/hse/safety-culture.ts<br>api/hse/sanwei-analysis.ts<br>api/hse/site.ts<br>api/hse/target-version.ts<br>api/hse/training.ts<br>api/hse/violation-assessment.ts<br>api/trainingOcr.ts | 205 | 205 | 0 | 0 | /api/hse/assessment-monthly<br>/api/hse/assessment-rule<br>/api/hse/assessment-category<br>/api/transfer-stations<br>/api/vehicle-checks<br>/api/hse/employee<br>/api/hse/file-records<br>/api/hse/safety-culture<br>/api/hse/sanwei-analysis<br>/api/site-mgmt<br>/api/objectives/target-versions<br>/api/training<br>/api/training-assessment<br>/api/hse/violation-assessment<br>/api/training-ocr | assessmentMonthlyController<br>transferStations<br>vehicleChecks<br>hse-profile-center<br>assessmentMonthlyCycleService<br>assessmentMonthlyTargetService<br>assessmentMonthlyMetricService<br>assessmentMonthlyScoringService | hse_assessment_cycle, hse_org_unit, v_employee_org_full, grid_areas, hse_training_ledger_monthly, hse_assessment_deduction, hse_assessment_rule, employee |
| Unknown | api/core/auth.ts<br>api/core/menu.ts<br>api/core/system.ts<br>api/core/user.ts<br>api/hse/ai.ts<br>api/hse/cockpit.ts<br>api/hse/materialPrice.ts<br>api/hse/meeting-records.ts<br>api/hse/reports.ts<br>api/hse/responsibility-forms.ts<br>api/hse/warning-center.ts<br>api/import.ts<br>api/risk-control/index.ts | 109 | 108 | 1 | 0 | /api/auth<br>/api<br>/api/core/users<br>/api/core/roles<br>/api/core/menus<br>/api/hse/ai<br>/api/hse/ai/v2<br>/api/overview<br>/api/hse/dashboard<br>/api/hse/material-price<br>/api/hse/meeting-records<br>/api/hse/report<br>/api/hse/responsibility-forms<br>/api/hse/warning-center<br>/api/import<br>/api/risk-control | aiEnhancedController<br>aiV2Controller<br>aiAnalysisTaskController<br>hseDashboardController<br>aiService<br>aiEnhancedService<br>errors<br>aiGateway | login_attempts, users, menus, roles, user_role, role_menu, hazards, accidents |
| HseHazards | api/hse/employee.ts<br>api/hse/goals.ts<br>api/hse/hazard.ts<br>api/hse/special-inspection.ts | 84 | 84 | 0 | 0 | /api/hse/employee<br>/api/objectives<br>/api/hse/assessment<br>/api/hazards | hse-employee<br>hse-import<br>hse-org-tree<br>hse-position<br>employeeService<br>employeeImportService<br>orgTreeService<br>supervisionScope | employee_assignment, v_employee_current, employee, hse_operation_unit, age, hse_org_unit, position, hazards |
| HseStandards | api/hse/documents.ts<br>api/hse/regulations.ts<br>api/hse/standard-relation.ts<br>api/hse/standard.ts | 46 | 46 | 0 | 0 | /api/hse/documents<br>/api/regulations<br>/api/hse/standard/relation<br>/api/hse/standard | regulationsController<br>documentService<br>documentAiService<br>notificationService<br>regulationsService | document_files, document_categories, document_tag_relation, document_tags, document_versions, notifications, document_ai_analysis, regulations |
| HseEmergency | api/hse/emergency.ts | 44 | 44 | 0 | 0 | /api/emergency | emergencyController<br>emergencyService | emergency_drills, emergency_events, emergency_plan_versions, emergency_plans, emergency_materials, emergency_teams, emergency_team_members, emergency_plan_attachments |
| HseInsurance | api/hse/insurance.ts | 35 | 35 | 0 | 0 | /api/insurance | hse-insurance<br>insuranceShared<br>insuranceVehicleService<br>insurancePersonnelService<br>insuranceOverageService | personnel_insurance, employee, v_employee_current, emp_piv, inj_piv, vehicles, accidents, insurance_history |
| HseOverview | api/hse/accident-analysis.ts<br>api/hse/assessment-analysis.ts<br>api/hse/bi.ts<br>api/hse/driver-risk-center.ts<br>api/hse/executive-cockpit.ts<br>api/hse/leader-dashboard.ts<br>api/hse/safety-overview.ts | 34 | 34 | 0 | 0 | /api/hse/accident-analysis<br>/api/hse/assessment-analysis<br>/api/hse/bi<br>/api/hse/driver-risk-center<br>/api/hse/risk-snapshot-admin<br>/api/hse/executive-cockpit<br>/api/hse/leader-dashboard<br>/api/hse/safety-overview | hseAssessmentAnalysisController<br>biController<br>executiveCockpitController<br>leaderDashboardController<br>hseAssessmentAnalysisService<br>biService<br>services/riskSnapshotService.js<br>executiveCockpitService | accidents, accident_date, employee, employee_assignment, position, hse_org_unit, violation_records, training_records |
| Accidents | api/hse/accident.ts | 28 | 28 | 0 | 0 | /api/accidents | accidentController<br>accidentService | accident_versions, hse_org_unit, hse_operation_unit, employee_assignment, v_employee_current, accidents, accident_date, accident_rectifications |
| HseSite | api/hse/grid-attribution.ts<br>api/hse/grid-violation-candidates.ts<br>api/hse/violations.ts | 26 | 26 | 0 | 0 | /api/grid-attribution<br>/api/grid-violation-candidates<br>/api/violations | violationController<br>gridAttributionService<br>gridScope<br>gridViolationCandidateService<br>violationService | grid_inspection_records, audit_record, employee, grid_areas, users, v_employee_org_full, hse_assessment_rule, grid_violation_candidates |
| InspectionCenter | api/hse/inspectionCenter.ts | 25 | 25 | 0 | 0 | /api/hse/employee | hse-inspection-center<br>legacyHazardWriteClosure<br>inspectionHazardBridgeService<br>inspectionCenterService | inspection_plan, employee, department, inspection_task, inspection_record, hazard_record, inspection_checklist_template, inspection_checklist_item |
| HseSystem | api/hse/audit.ts<br>api/hse/system.ts | 21 | 21 | 0 | 0 | /api/hse/audit<br>/api/core/users<br>/api/core/roles<br>/api/core/menus | —<br>— | sys_operation_log, users, roles, user_role, role_menu, menus |
| HseEmployeeImportV2 | api/hse/employee-import-v2.ts | 12 | 12 | 0 | 0 | /api/hse/employee-import/v2 | employeeImportV2Controller<br>employeeImportV2Service | employee_import_mapping_rule, hse_org_unit, hse_operation_unit, employee_position_mapping_rule, position, employee, employee_import_skip_rule, v_employee_current |
| HseBatchImport | api/hse/batch-import.ts | 11 | 11 | 0 | 0 | /api/hse/batch-import | —<br>batchImportService<br>notificationService | sys_operation_log, hse_batch_import_tasks, hse_batch_import_items, users, notifications |
| HseNotificationsLegacy | api/hse/notifications.ts | 9 | 9 | 0 | 0 | /api/hse/notifications | —<br>— | notifications |
| HseTraining | api/hse/training-assessment.ts | 8 | 8 | 0 | 0 | /api/training-assessment | —<br>examService | hse_org_unit, assessment_records, training_records |
| HseAlerts | api/hse/alerts.ts | 7 | 7 | 0 | 0 | /api/hse/alerts | —<br>wsServer<br>hazardService<br>hazardScope<br>hseEventSyncService | hazards, hse_org_unit, risk_sources, employee_assignment, position, hazard_versions, sys_operation_log, v_employee_current |
| HseWorkflow | api/hse/workflow.ts | 6 | 6 | 0 | 0 | /api/hse/workflow | —<br>notificationService | workflows, workflow_instances, workflow_history, workflow_tasks, notifications |
| ExcludedPrototype | api/hse/demo-data.ts | 3 | 0 | 0 | 3 | /api/demo-data | —<br>— | system_settings, employee, training_records, violation_records, hazards, accidents, regulations, emergency_plans |
| HseRisk | api/hse/risk-map.ts | 3 | 3 | 0 | 0 | /api/risk-control/map | —<br>riskMapService | risk_sources, risk_versions |
| HseAdvanced | api/hse/risk-profile-detail.ts | 2 | 2 | 0 | 0 | /api/hse/risk/profile | —<br>— | employee, employee_assignment, hse_org_unit, hse_operation_unit, position, hse_employee_risk_snapshot, risk_level_config, violation_records |
| MobileRoot | api/hse/current-employee.ts | 1 | 1 | 0 | 0 | /api/current-employee | —<br>currentEmployeeContext | v_employee_current, employee |

> 注：`ExcludedPrototype` 为 mw/原型与 demo 前端；`Unknown` 为未被已注册 PC 路由经 `apiImports` 反查到的 API 文件（多为组件直接调用或通用封装），其端点仍按后端匹配结果给出状态。

## 2. 断链清单（前端调用但后端无匹配路由）

| 前端文件 | 方法 | URL | 模块 | 后端证据 | 说明 |
| --- | --- | --- | --- | --- | --- |
| api/hse/ai.ts | GET | `/hse/ai/provider/status` | Unknown | — | 后端 `/api/hse/ai` 仅 risk-predict/classify/anomaly-detect/qa；Provider 健康状态已迁移至 `/api/hse/ai/v2/providers`、`/api/hse/ai/v2/health`（见 routes/ai-v2.js:21），旧 `/hse/ai/provider/status` 无对应路由。 |

## 3. 后端存在但 PC 前端未接入的 API 大类（API_ONLY）

### 3.1 按后端挂载分组（PC 候选，不含 mock/排除大类）

| 后端挂载 | 未接入端点数 | 代表端点（方法 路径） |
| --- | ---: | --- |
| `/api/hse/employee` | 104 | GET /hse/employee/employees/batch<br>POST /hse/employee/employees/batch<br>GET /hse/employee/events<br>GET /hse/employee/employees/:id/profile<br>GET /hse/employee/employees/:id/hazards |
| `/api/objectives` | 43 | GET /objectives/rules<br>GET /objectives/employees/responsibility-template<br>GET /objectives/:bizType/:id/attachments<br>POST /objectives/:bizType/:id/attachments<br>DELETE /objectives/:bizType/:id/attachments/:aid |
| `/api/standards` | 40 | GET /standards/rules<br>GET /standards/:bizType/:id/attachments<br>POST /standards/:bizType/:id/attachments<br>DELETE /standards/:bizType/:id/attachments/:aid<br>GET /standards/regulations/stats |
| `/api/hse/position-resp` | 21 | GET /hse/position-resp/position/list<br>GET /hse/position-resp/position/all<br>GET /hse/position-resp/position/:id<br>POST /hse/position-resp/position<br>PUT /hse/position-resp/position/:id |
| `/api/hse/analysis-center` | 21 | GET /hse/analysis-center/risk-trend<br>GET /hse/analysis-center/risk-trend/:target_type/:target_id<br>GET /hse/analysis-center/accident-trend<br>GET /hse/analysis-center/accident-repeat<br>GET /hse/analysis-center/rectification-analysis |
| `/api/insurance` | 19 | POST /insurance/vehicle/import<br>GET /insurance/vehicle/export<br>POST /insurance/personnel/sync-from-roster<br>GET /insurance/personnel/job-type-stats<br>GET /insurance/personnel/expiring-soon |
| `/api/hse/hazard-rectification` | 18 | POST /hse/hazard-rectification/confirm<br>GET /hse/hazard-rectification/tasks<br>GET /hse/hazard-rectification/tasks/:id<br>POST /hse/hazard-rectification/tasks<br>PUT /hse/hazard-rectification/tasks/:id |
| `/api/system-mgmt` | 16 | GET /system-mgmt/rules<br>POST /system-mgmt/password/validate<br>GET /system-mgmt/users/stats<br>GET /system-mgmt/users<br>POST /system-mgmt/users |
| `/api/hse/dynamic` | 16 | GET /hse/dynamic/rules<br>GET /hse/dynamic/rules/:id<br>POST /hse/dynamic/rules<br>PUT /hse/dynamic/rules/:id<br>DELETE /hse/dynamic/rules/:id |
| `/api/emergency` | 13 | GET /emergency/plans/export<br>GET /emergency/drills/export<br>GET /emergency/stats/overview<br>GET /emergency/stats<br>GET /emergency/materials/export |
| `/api/hazards` | 12 | GET /hazards<br>GET /hazards/:id/inspection-source<br>GET /hazards/export<br>PUT /hazards/:id<br>GET /hazards/analysis/repeated |
| `/api/hse/tasks` | 12 | GET /hse/tasks<br>GET /hse/tasks/:taskId<br>PUT /hse/tasks/:taskId/status<br>POST /hse/tasks<br>DELETE /hse/tasks/:taskId |
| `/api/hse/ai/v2/knowledge` | 12 | GET /hse/ai/v2/knowledge/sources<br>POST /hse/ai/v2/knowledge/sources<br>POST /hse/ai/v2/knowledge/sources/:id/enable<br>POST /hse/ai/v2/knowledge/sources/:id/disable<br>GET /hse/ai/v2/knowledge/documents |
| `/api/hse/assessment-monthly` | 11 | POST /hse/assessment-monthly/scoring/backfill<br>POST /hse/assessment-monthly/scoring/recalculate<br>GET /hse/assessment-monthly/deductions/:id<br>POST /hse/assessment-monthly/deductions<br>PUT /hse/assessment-monthly/deductions/:id |
| `/api/risk-control` | 10 | GET /risk-control/stats/level<br>GET /risk-control/stats/type<br>GET /risk-control/export<br>POST /risk-control/import<br>GET /risk-control/rules/levels |
| `/api/hse/ai/v2` | 10 | POST /hse/ai/v2/stream<br>POST /hse/ai/v2/analyze/data<br>POST /hse/ai/v2/analysis-tasks<br>GET /hse/ai/v2/analysis-tasks/:id<br>GET /hse/ai/v2/analysis-tasks |
| `/api/training-assessment` | 9 | GET /training-assessment/rules/assessment-types<br>GET /training-assessment/rules/assessment-pass-rule<br>GET /training-assessment/rules/certificate-types<br>GET /training-assessment/rules/certificate-status<br>GET /training-assessment/rules/expiry |
| `/api/vehicles` | 9 | GET /vehicles/expiring<br>GET /vehicles/export<br>GET /vehicles/type-stats<br>POST /vehicles/import<br>GET /vehicles/:id |
| `/api/hse/ai` | 9 | POST /hse/ai/risk-predict<br>POST /hse/ai/classify<br>POST /hse/ai/anomaly-detect<br>POST /hse/ai/qa<br>POST /hse/ai/root-cause |
| `/api/hse/standard/evaluation` | 9 | GET /hse/standard/evaluation<br>POST /hse/standard/evaluation<br>GET /hse/standard/evaluation/:taskId<br>DELETE /hse/standard/evaluation/:taskId<br>POST /hse/standard/evaluation/:taskId/start-ai |
| `/api/hse/report` | 8 | POST /hse/report/generate<br>GET /hse/report/history<br>GET /hse/report/:id<br>GET /hse/report/templates<br>GET /hse/report/v2/:id/export/html |
| `/api/auth` | 7 | POST /auth/debug-login<br>POST /auth/logout<br>POST /auth/register<br>GET /auth/current-user<br>PUT /auth/change-password |
| `/api/hse/events` | 7 | GET /hse/events<br>GET /hse/events/:id<br>GET /hse/events/stats<br>POST /hse/events/sync<br>POST /hse/events/batch-sync |
| `/api/hse/statistics` | 7 | GET /hse/statistics/trend<br>GET /hse/statistics/ranking<br>GET /hse/statistics/overview<br>GET /hse/statistics/risk-trend<br>GET /hse/statistics/rectification-trend |
| `/api/company/ai` | 7 | GET /company/ai/skills<br>GET /company/ai/skills/:id<br>POST /company/ai/skills/SK-005/answer<br>POST /company/ai/skills/SK-001/analyze<br>POST /company/ai/skills/SK-002/parse |
| `/api/hse` | 7 | POST /hse/roster-import/upload<br>POST /hse/roster-import/confirm<br>GET /hse/roster-import/pending<br>GET /hse/import-mapping-rules/list<br>POST /hse/import-mapping-rules |
| `/api/hse/risk-profile` | 7 | GET /hse/risk-profile/list<br>GET /hse/risk-profile/:employeeId<br>GET /hse/risk-profile/:employeeId/score<br>GET /hse/risk-profile/risk-stats/overview<br>GET /hse/risk-profile/score-config |
| `/api/hse/risk-score` | 7 | GET /hse/risk-score/employee/:employeeId/level<br>POST /hse/risk-score/employee/:employeeId/calculate<br>GET /hse/risk-score/employee/:employeeId/detail<br>GET /hse/risk-score/employee/:employeeId/history<br>GET /hse/risk-score/weights |
| `/api/hse/todos/plans` | 6 | GET /hse/todos/plans<br>GET /hse/todos/plans/nodes<br>POST /hse/todos/plans<br>PUT /hse/todos/plans/:id<br>POST /hse/todos/plans/:id/activate |
| `/api/site-mgmt` | 6 | GET /site-mgmt/violations<br>GET /site-mgmt/violations/:id<br>POST /site-mgmt/violations<br>PUT /site-mgmt/violations/:id<br>DELETE /site-mgmt/violations/:id |
| `/api/dashboard` | 6 | GET /dashboard/metrics<br>GET /dashboard/trend<br>GET /dashboard/alerts<br>GET /dashboard/history<br>GET /dashboard/export |
| `/api/hse/alerts` | 6 | GET /hse/alerts/statistics<br>GET /hse/alerts/trend<br>GET /hse/alerts/export<br>PUT /hse/alerts/:id/process<br>PUT /hse/alerts/:id/resolve |
| `/api/core/users` | 6 | PUT /core/users/profile<br>POST /core/users/change-password<br>GET /core/users/roles/options<br>GET /core/users/depts/tree<br>GET /core/users/export |
| `/api/personnel` | 6 | GET /personnel<br>GET /personnel/:id<br>POST /personnel<br>PUT /personnel/:id<br>DELETE /personnel/:id |
| `/api/over-age-personnel` | 6 | GET /over-age-personnel<br>GET /over-age-personnel/:id<br>POST /over-age-personnel<br>PUT /over-age-personnel/:id<br>DELETE /over-age-personnel/:id |
| `/api/hse/workflow` | 6 | GET /hse/workflow/definitions/:id<br>POST /hse/workflow/definitions<br>PUT /hse/workflow/definitions/:id<br>DELETE /hse/workflow/definitions/:id<br>POST /hse/workflow/instances |
| `/api/hse/risk-profile/employee` | 6 | GET /hse/risk-profile/employee/:employeeId<br>GET /hse/risk-profile/employee/:employeeId/risks<br>GET /hse/risk-profile/employee/:employeeId/driver-risk<br>POST /hse/risk-profile/employee/driver-risk/license-demerit<br>POST /hse/risk-profile/employee/driver-risk/inspection |
| `/api/import` | 5 | POST /import/rollback<br>GET /import/logs<br>GET /import/config<br>GET /import/template/:module<br>GET /import/stats |
| `/api/hse/assessment` | 5 | GET /hse/assessment/overview<br>GET /hse/assessment/ranking<br>GET /hse/assessment/indicator-analysis<br>GET /hse/assessment/target-progress<br>GET /hse/assessment/deduction-detail |
| `/api/hse/business-help` | 5 | GET /hse/business-help/list<br>GET /hse/business-help/:menuCode<br>POST /hse/business-help<br>PUT /hse/business-help/:id<br>DELETE /hse/business-help/:id |
| `/api/overview` | 4 | GET /overview/summary<br>GET /overview/cards<br>GET /overview/stats/:module<br>GET /overview/alerts |
| `/api/training` | 4 | GET /training/records/export<br>POST /training/activities/:id/void<br>GET /training/ledger/export<br>GET /training/ledger/personnel-summary/export |
| `/api/accidents` | 4 | GET /accidents/stats/all<br>GET /accidents/stats/yearly<br>GET /accidents/unsettled<br>GET /accidents/export |
| `/api/hse/chain` | 4 | GET /hse/chain/:eventId<br>POST /hse/chain/link<br>GET /hse/chain/view<br>GET /hse/chain/risk/:riskSourceId |
| `/api/files` | 3 | POST /files/upload/multi<br>POST /files/delete<br>GET /files/download/:type/:filename |
| `/api/hse/file-records` | 3 | POST /hse/file-records/upload<br>GET /hse/file-records/download/:id<br>GET /hse/file-records/:id |
| `/api/regulations` | 3 | GET /regulations<br>GET /regulations/export<br>PUT /regulations/:id |
| `/api/violations` | 3 | GET /violations<br>PUT /violations/:id<br>GET /violations/statistics/overview |
| `/api/hse/audit` | 3 | GET /hse/audit/export<br>GET /hse/audit/operators<br>GET /hse/audit/action-types |
| `/api/user/visual-layout` | 3 | GET /user/visual-layout<br>POST /user/visual-layout<br>DELETE /user/visual-layout |
| `/api/user/menu-order` | 3 | GET /user/menu-order<br>POST /user/menu-order<br>DELETE /user/menu-order |
| `/api/hse/standard/relation` | 3 | POST /hse/standard/relation<br>DELETE /hse/standard/relation/:relationId<br>PUT /hse/standard/relation/:relationId/confirm |
| `/api/transfer-stations` | 3 | GET /transfer-stations/template<br>GET /transfer-stations/export<br>GET /transfer-stations/:id |
| `/api/vehicle-checks` | 3 | GET /vehicle-checks/template<br>GET /vehicle-checks/export<br>GET /vehicle-checks/:id |
| `/api/hse/import` | 3 | GET /hse/import/batches<br>GET /hse/import/batches/:id<br>GET /hse/import/batches/:id/errors |
| `/api/hse/audit-records` | 3 | GET /hse/audit-records/records<br>GET /hse/audit-records/records/:id<br>GET /hse/audit-records/stats |
| `/api/hse/todos` | 2 | GET /hse/todos<br>GET /hse/todos/export |
| `/api/hse/material-price` | 2 | POST /hse/material-price<br>POST /hse/material-price/batch |
| `/api/training-ocr` | 2 | GET /training-ocr/export<br>GET /training-ocr/export-signin |
| `/api/hse/documents` | 2 | GET /hse/documents<br>GET /hse/documents/:id/download |
| `/api/core/menus` | 1 | GET /core/menus/:id |
| `/api/hse/notifications` | 1 | GET /hse/notifications/export |
| `/api/hse/bi` | 1 | GET /hse/bi/realtime |
| `/api/hse/standard` | 1 | PUT /hse/standard/:id |
| `/api` | 1 | GET /access/codes |

### 3.2 排除大类（不计入 PC 接入缺口，单列备查）

- **iot**：7 个端点
- **mobile/miniprogram**：42 个端点
- **ops-admin**：5 个端点
- **thirdparty-wps**：13 个端点

### 3.3 mock / 占位 / 内存数据路由

后端标注为 mock/占位的挂载共 25 个端点（含 /api/demo-data、hse-notice、hse-hazard-baseline、hse-org-center 等）。前端侧另有 3 个 demo-data 端点（见第 1 节 ExcludedPrototype）。

另有 **内存降级态** 需单独留意：`services/trainingShared.js` 同时包含 PG 持久化与内存降级态（`memoryPlans / memoryRecords / memoryTrainingAttachments / memoryTrainingVersions` 等，见该文件头部注释）；PG 不可用时部分 CRUD 回退到进程内内存态，该部分不持久化。培训子实体（ledger/new-employees/driver/taihang）工厂链路的主数据落库情况需逐条核对。

## 4. 权限 / 数据范围 / 事务 / 审计 实现缺口

| 维度 | 有线索端点数 | 占 wired | 说明 |
| --- | ---: | ---: | --- |
| 显式 requireRole 角色约束 | 266 | 37.2% | 其余 449 个端点仅依赖全局 JWT（app.js:260），未在路由行检出附加角色门禁。 |
| 检出数据范围线索 | 191 | 26.7% | 命中 scope-guard 中间件 / req.user 范围字段 / 范围列；行级隔离是否严密需 service 层复核。 |
| 检出事务使用 | 89 | 12.4% | 路由/service 文本检出 BEGIN；跨表写原子性与回滚需人工复核。 |
| 命中审计/版本/历史表 | 21 | 2.9% | 关联 audit/log/version/history 命名表；完整操作留痕需逐条核对。 |

### 4.1 主要角色门禁组合（wired）

| 允许角色 | 端点数 |
| --- | ---: |
| `admin|hse_manager` | 209 |
| `admin|hse_manager|production` | 13 |
| `admin|hse_manager|group_admin` | 13 |
| `admin` | 11 |
| `admin|production` | 6 |
| `admin|hse_manager|safety_officer` | 5 |
| `admin|hse_manager|safety_officer|group_admin` | 4 |
| `admin|hse_manager|department_manager|township_manager|area_manager|administrator` | 2 |
| `admin|hse_manager|department_manager|township_manager` | 2 |
| `admin|hse_manager|grid_inspector` | 1 |

### 4.2 缺口关注点（静态线索，需人工复核）

- **JWT-only 端点较多**：未检出附加 `requireRole` 的 wired 端点占比偏高；需确认其是否应限缩到特定角色，尤其是写操作与导出操作。
- **行级数据范围**：部分列表/详情端点未检出范围过滤线索，存在跨乡镇/跨组织查看风险；需核对 service 中是否按 `req.user` 的组织/乡镇/网格做 WHERE 约束。
- **事务一致性**：隐患/事故/三违等多表写入链路，需确认主表、版本表、关联表在同一事务内提交，失败可回滚。
- **审计留痕**：考核扣分、状态流转、附件上传等写动作，需核对是否写入操作日志或版本表（如 `sys_operation_log`、`hazard_versions`、`accident_versions` 等）。
- **越权拒绝**：模板参数 `/:id` 端点需确认存在资源归属校验，防止通过遍历 ID 访问他人数据。

## 5. 产物路径与复算脚本

| 文件 | 说明 |
| --- | --- |
| `F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-backend\backend-mapping.json` | 主映射：每个前端端点一条记录（module/apiName/frontendFile/method/url/mount/routeFile/handler/controller/service/tables/migrations/auth/permission/dataScope/txAuditNotes/status），含 `broken`、`apiOnly`、`summary`。 |
| `F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-backend\backend-routes-scanned.json` | 源码扫描得到的后端全量路由清单（方法/挂载/文件/行号/角色/controller/service/表）。 |
| `F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-backend\scan-backend.cjs` | 后端路由只读扫描脚本。 |
| `F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-backend\build-mapping.cjs` | 前端↔后端匹配、表/迁移反查、缺口统计脚本。 |
| `F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-backend\generate-md.cjs` | 本报告生成脚本。 |

复算：`node scan-backend.cjs` → `node build-mapping.cjs` → `node generate-md.cjs`（均为只读，不修改仓库、不连库）。
