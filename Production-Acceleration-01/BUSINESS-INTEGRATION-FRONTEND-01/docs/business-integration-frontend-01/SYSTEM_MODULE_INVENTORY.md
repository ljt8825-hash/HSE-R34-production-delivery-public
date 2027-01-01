# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 全系统模块盘点

- 盘点基线：`integration/hse-production-acceleration-01` 的 RG03 代码提交 `093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 本轮工作分支：`integration/hse-business-integration-frontend-01`
- 盘点方式：全仓库只读扫描 + 证据抽样，覆盖 `server/`、`安全看板vben/apps/web-naive/src/`、`server/db/migrations/`、`sql/unified_schema.sql`、`server/__tests__/`、`server/tests/`、`server/test/`
- **重要口径**：页面存在、接口存在、表结构存在、前端构建成功均不等于业务流程已打通。本盘点对每个模块分别给证据，不用文件名推断闭环。
- 原始盘点产物（本次交付证据目录 `analysis/`）：
  - `analysis/backend-module-inventory.json`：后端 19 个聚合模块、1226 个带文件/行号/权限证据的端点、153 个 controller/service 文件、214 条表引用、187 条模块级测试文件关联
  - `analysis/frontend-page-api-inventory.json`：170 条路由、185 个 Vue 页面、29 个前端聚合模块、15 个前端 spec 文件
  - `analysis/business-flow-evidence.md`：7 条重点业务流程逐项代码证据与断点 G-1~G-8

## 1. 全系统规模总览

| 维度 | 数量/事实 | 证据 |
|---|---:|---|
| 后端路由挂载 | 109 条 `app.use` 挂载（含启停开关、健康/就绪探针、受控静态目录） | `server/app.js`；`analysis/backend-module-inventory.json` |
| 后端业务路由文件 | 156 个（排除 `.bak` / `.test`） | `server/routes/**` |
| 后端 controller / service | 52 / 215 个文件 | `server/controllers`、`server/services` |
| 迁移账本 | 001~014 共 11 个 SQL 文件（部分版本合并） | `server/db/migrations/**` |
| 前端路由 | 170 条（含 PC 菜单、`/mobile`、`/mw` 本地测试壳层） | `安全看板vben/apps/web-naive/src/router/routes/**` |
| 前端页面组件 | 185 个 `.vue`（含移动端、框架页、占位页） | `安全看板vben/apps/web-naive/src/views/**` |
| 自动化测试文件 | 后端 224 个（`__tests__` 216、`tests` 5、`test` 3）；前端 15 个 spec | `server/__tests__`、`server/tests`、`server/test`、`src/**/__tests__` |
| 统一权限入口 | JWT 前置 `/api` + 路由 `requireRole`/`requirePermission` + `hazardScope` 等数据范围 | `server/middleware/auth.js:207,298,550`；`server/app.js:253` |

## 2. 前端菜单/路由与页面结构

前端技术栈保持 Vben `5.7.0` + Vue `3.5.34` + Naive UI，未修改 Vben 核心。路由模块按层级挂载：

- `router/routes/modules/hse.ts`：HSE 主业务路由（人员、隐患、检查、培训、车辆、保险、考核、目标、应急、风险、统计、用户等）
- `router/routes/modules/hse-hazards.ts`：`/hazards`、`/hazards/list` 等隐患路由；`/hazards` 允许角色 `admin/group_admin/hse_manager/production/township_manager/viewer`
- `router/routes/modules/hse-advanced.ts`：`/hse-advanced/iot`、`/hse-advanced/supply-chain`、风险画像、工作流；父级 `hideInMenu`
- `router/routes/modules/mw.ts`：`/mw` 本地测试适配壳层（`ignoreAccess`），走 `src/api/mw` `LocalTestTransport` + localStorage/IndexedDB，种子 `isTestData=true`；不是生产业务数据源，也未作为正式菜单入口
- `router/routes/modules/mobile.ts`：`/mobile` 移动端路由；已迁移页面与未迁移页面必须区分，未完成迁移页面不得宣称可用
- 框架页/模板页：`dashboard`、`demos` 等页面存在但不是 HSE 业务证据；不计入首发业务范围

### 2.1 统一页面组件采用情况（本轮改造前）

既有 `src/components/hse` 已提供 `HsePageLayout`、`HseActionBar`、`HseSearchPanel`、`HseDataGrid`、`HseAsyncNotice`、`HseStatusTag`、`HseImportDialog`、`useLedgerCrud`。重点业务页面大多已采用统一布局/表格/搜索/状态标签，但存在：

1. 页面间进度可视化不一致（无统一业务流转进度组件）；
2. 详情抽屉固定像素宽度，手机 H5 会超出视口；
3. `hse/iot`、`hse/supply-chain` 直接展示硬编码设备数/在线率/供应商指标；
4. `views/system/demo-data` 为未挂路由的演示数据管理页面（非生产入口），`views/hse/overview` 为未挂路由的演示总览；
5. 列表/表单/弹窗的细粒度样式仍分散在各页面，需按 `FRONTEND_REFACTOR_PLAN.md` 渐进收敛。

## 3. 重点业务模块逐项盘点（26 个业务模块）

> 状态枚举严格使用：`IMPLEMENTED_AND_TESTED`、`IMPLEMENTED_NOT_E2E`、`PARTIAL`、`PAGE_ONLY`、`API_ONLY`、`SCHEMA_ONLY`、`NOT_IMPLEMENTED`、`BUSINESS_RULE_PENDING`、`PRODUCTION_DATA_NOT_VERIFIED`。
> “页面存在”只说明 Vue 文件存在，“API 存在”只说明路由/接口存在，“结构存在”以迁移或基座 SQL 为依据；均不单独作为闭环结论。

| # | 模块 | 前端页面（代表路径） | 前端 API / 路由 | 后端入口（代表路径） | 主要表/迁移 | 权限/数据范围 | 状态 | 关键证据/说明 |
|---|---|---|---|---|---|---|---|---|
| 1 | 人员管理（员工主数据/花名册） | `views/company/employee/**`、`hse/employee-import-v2`、`batch-import` | `api/hse/employee.ts` 等 `/hse/employee*` | `routes/hse-employee`、`routes/personnel.js`；`employeeService.js` | `employee`、`employee_assignment`、`v_employee_current`、`v_employee_org_full` | 全局 JWT + 人员权限码；组织数据范围 | `IMPLEMENTED_NOT_E2E` | `analysis/backend-module-inventory.json` 模块1；`business-flow-evidence.md:206-227`；跨模块以 `employee_id` 字段反查，非统一外键 |
| 2 | 组织/岗位/安全责任 | `views/objectives/**`、岗位责任页 | `responsibility-forms.ts`、`goals.ts`、`/hse/position-responsibility` | `routes/hse-position-responsibility.js:559`；`positionService.js`、`positionResponsibilityService.js` | `position`、`hse_position_alias`、`hse_responsibility_config`、`hse_responsibility`、`hse_org_unit` | 全局 JWT + 权限码；生产角色组织子树 | `IMPLEMENTED_NOT_E2E` | `business-flow-evidence.md:206-227`；岗位→责任映射规则散落服务，需业务确认 |
| 3 | 隐患排查（正式 `hazards`） | `views/hazards/index.vue`、`detail.vue`、`actions.ts` | `api/hse/hazard.ts` BASE `/hazards`；`GET/POST /hazards` | `routes/hazards/main.js:33-92` → `hazardController` → `hazardService.js:919` | `hazards`（`sql/unified_schema.sql:374-421`、`010_r04_mobile_v1_operations.sql:28-54`）、`hazard_versions`、`sys_operation_log`、附件表 | `hse:hazard:view/create/update/delete`；`hazardScope.resolveHazardScope/canAccessHazard`；生产角色按 `responsible_dept_id` 子树 | `IMPLEMENTED_AND_TESTED` | 本轮第一条闭环；`hazardService` 唯一正式写路径；新增幂等键并完成 E2E（见 `FIRST_E2E_WORKFLOW.md`）；`w2-hazard-single-path.unit.test.js` |
| 4 | 隐患整改（旧 `hazard_record` 整改台账） | 检查/整改相关页（`views/inspection/**`、`site/**` 复用） | `/hse/hazard-rectification*` | `routes/hse-hazard-rectification/main.js` → `hazardRectificationService.js` | `hazard_record`（历史扩展脚本 `server/sql/hse_employee_master_v64_extension.sql:269-312`，非 001-014 正式迁移基座）、`rectification_task/action/review_record` | 路由权限 + 组织范围 | `BUSINESS_RULE_PENDING` | `rectification_task.hazard_id` 仍关联 `hazard_record`（`hazardRectificationService.js:174,256,432,517-521,535,556`），与正式 `hazards` 双轨；不得擅自迁移/合并，待业务决策 |
| 5 | 复查验收与关闭 | `views/hazards/index.vue`、详情/履历/审计 | `hazard.ts:288 review`、`:293 close`、`:274 submit-review` | `routes/hazards/main.js:66-69`；`hazardService.js:1223-1612` | `hazards`、`hazard_versions`、`sys_operation_log` | `hse:hazard:review` / `hse:hazard:close` 分离，`review` 与 `close` 不得互相替代；行锁 + 事务 | `IMPLEMENTED_AND_TESTED` | 状态机：`pending_review --pass--> pending_review(待关闭)`，`--fail--> processing`，仅 `pass + reviewer_id + review_date` 可 `closed`；本轮 E2E 3/3 覆盖权限、并发、回滚、审计 |
| 6 | 安全事故 | `views/accidents/index.vue` | `api/hse/accident.ts` `/accidents` | `routes/accidents/main.js:49-86`；`accidentService.js:2056,2788,3066,3289` | `accidents`、`accident_persons`、`accident_investigations`（pending-approval DDL）、`accident_rectifications`、`accident_attachments`、`accident_versions` | `requireRole('admin','hse_manager')` + `supervisionScopeGuard()`；缺表写门禁 503 | `IMPLEMENTED_NOT_E2E` | 闭环代码成立，但 `accident_investigations` 台账 DDL 在 `server/sql/pending-approval/20261229_accident_aux_tables.sql:70`，生产缺表写入口 503；涉事人员 `personnel_id` 待核对（G-5/G-6） |
| 7 | 三违管理 | `views/site/violation/index.vue` 等 | `api/hse/violations.ts` `/violations` | `routes/violations.js`（业务路由）→ service | `violation_records`（`011_legacy_core_schema.sql`）、考核关联 | 路由角色/权限 + 组织范围 | `IMPLEMENTED_NOT_E2E` | 本轮已接入统一 `HseWorkflowSteps` 并改响应式详情宽度；未在本轮绑定候选 HEAD 重跑三违 E2E |
| 8 | 安全培训 | `views/training/plans`、`records-manage`、`exam-results` 等 | `api/hse/training.ts`、`training-assessment.ts` | `routes/training/main.js:47-169`、`routes/training-assessment.js`；`trainingPlanService.js:274`、`trainingRecordService.js:303`、`examService.js:432` | `training_plans`、`training_records`、`assessment_records`、`hse_training_ledger_monthly`、`hse_untrained_log`；移动端 `training_activity_records` | 计划读限 `admin/hse_manager`；记录写允许 `production`；考核权限矩阵 | `PARTIAL` | 计划→记录→考核有 ID 关联，但 PC 台账与移动端活动台账分表（G-3），签到/考核统一外键未闭环 |
| 9 | 日常检查 / 检查中心 | `views/inspection/tasks`、`plans`、`detail`；`views/hazards/special-inspection` | `api/hse/inspectionCenter.ts`、`inspection.ts` 等 | `routes/hse-employee/inspection-center.js:89-335`；`inspectionCenterService.js:518,534,763` | `inspection_plan/task/record`、`hazard_record`、`inspection_record` | `requireRole` + `requirePermission` + `applyProductionScope` + `requireOwnInspectionTask` | `PARTIAL` | 检查任务→记录→隐患（`hazard_record`）成立；到正式 `hazards` 依赖桥接服务与 pending-approval 关联列（G-1/G-2），双链未归一 |
| 10 | 网格巡查 | `views/mobile/**`、`views/site/**` | 移动端 `/api/mobile/v1`；`grid.ts`/`patrol` | `routes/mobileV1.js:12-16`、`mobileV1Legacy.js:61-66`；`mobileV1OpsService.js:239,272,368,394,567,637` | `grid_inspection_records`、`mobile_dispatch_tasks`、`hazards` | `mobileAuthGuard`；移动端按登录员工/组织范围 | `PARTIAL` | 移动端巡查→分派→隐患可成链；移动端 `mobileV1OpsService.js:655,679,681` 直接 UPDATE `hazards`，与 PC `hazardService` 状态机需进一步统一；PC 检查中心另走双轨 |
| 11 | 车辆管理 | `views/insurance/**`（车辆页）、`views/site/**` | `api/hse/insurance.ts`、`checkLedger.ts` 等 | `routes/vehicles.js:12-28`、`routes/vehicle-checks.js:11-21`；`controllers/vehicles.js`、`vehicleChecks.js` | `vehicles`（`unified_schema.sql:51-69`）、`vehicle_check_record`、`insurance_history` | 三检写 `requireRole('admin','hse_manager')`；车辆主路由以全局 JWT 为主 | `PARTIAL` | 车辆↔保险为 `vehicle_id` 关联；车辆↔驾驶员/三检按 `plate/vin`/文本弱关联，无驾驶员 `employee_id` 外键（G-4） |
| 12 | 保险管理 | `views/insurance/personnel/**`、`insurance/**` | `api/hse/insurance.ts` | `routes/insurance.js:28-35`；`insuranceVehicleService.js`、`insurancePolicyService.js`、`insurancePersonnelService.js` | `insurance_history`、`insurance_policies`、人员险/其他险相关表 | 全局 JWT + 路由权限 | `IMPLEMENTED_NOT_E2E` | 车辆保险历史按 `vehicle_id` 关联；人员险/其他险独立表；本轮未重跑 E2E |
| 13 | 乡镇/月度安全履职考核 | `views/assessment/**` 等 | 考核相关 API | 考核路由组；规则/扣分/审核/版本/分析中心 service | 24 张相关表（规则、扣分、审核、版本、统计） | 角色/组织/乡镇数据范围 | `IMPLEMENTED_NOT_E2E` | 后端 84 个端点、3 个测试文件；前端 19 页但含 12 个占位/待完善页面，需在后续批次逐页做实 |
| 14 | 安全目标/责任 | `views/objectives/**` | `api/hse/goals.ts` 等 | 目标责任书/指标/安委会/预算/责任考核路由；`hse_target_contracts`、`hse_target_indicators` | 目标、指标、预算、责任考核表 | 全局 JWT + 角色/组织 | `IMPLEMENTED_NOT_E2E` | 目标指标有 API/表/页面；责任书与责任落实的自动传导规则需业务确认 |
| 15 | 统计分析与驾驶舱 | `views/dashboard/**`、`views/analysis/**` | `api/hse/cockpit.ts`、`leader-dashboard.ts`、`bi.ts`、`reports.ts` | `routes/bi.js:27-31`、`routes/hse-statistics.js:38-339`、`hse-executive-cockpit.js`、`leader-dashboard.js` | `hse_statistics_daily/monthly/yearly`、`hse_events/hse_tasks/hse_rectifications/hse_reviews`、`accidents`、`violation_records`、`risk_score_records`、`hazard_record` | BI 有 `hse:overview:reports:view`；**`hse-statistics.js` 未见显式权限中间件（G-8）** | `PARTIAL` | 多源并行聚合；隐患口径在 `hazards` 与 `hazard_record` 分叉（G-7）；首页只读看板另行核验（见 RG03 报告，生产数据源 `NOT_CONFIRMED`） |
| 16 | 应急管理 | `views/emergency/plans/drills/materials/teams/events` | `api/hse/emergency.ts` 等 | 应急预案/演练/物资/队伍/事件路由组 | 9 张应急相关表 | `admin`/`hse_manager`（部分事件路由另配） | `IMPLEMENTED_NOT_E2E` | 页面与 API 一一对应；本轮未重跑应急 E2E；事件路由权限需逐条复核 |
| 17 | 附件与照片 | `views/hse/attachments`、公共上传组件；各业务详情附件区 | `api/hse/attachment.ts`、业务附件 API | `routes/attachments`、业务路由附件端点 | `file_records` 等附件表；`hazard_versions` 可含附件元数据 | 业务权限 + 上传鉴权；COS 对象存储配置 | `IMPLEMENTED_NOT_E2E` | 通用附件存储/版本/GC 路由存在；首发范围**不包含**旧 H5 附件双写；附件与 COS 联调未在本轮真实环境验证 |
| 18 | 用户/组织/角色/菜单权限 | `views/system/**`、登录/个人中心 | `/api/auth`、`/api/user/info`、用户/组织/角色/菜单 API | `routes/auth.js`、`routes/users.js`、`routes/org*`、`routes/roles.js`、`middleware/auth.js` | `users`、角色/权限映射、组织表、菜单表、`login_attempts` | JWT；`requireRole`/`requirePermission`；`ROLE_PERMISSIONS_MAP` 9 角色；组织子树/监督范围/隐患范围等多层数据范围 | `IMPLEMENTED_NOT_E2E` | 权限框架真实存在并在本轮 E2E 验证 viewer 403；生产账号/角色/权限基线仍待只读采集 |
| 19 | 风险分级管控 | `views/hse/risk-profile-detail`、`views/risk/**` | `api/hse/risk.ts` 等 | 风险点/风险等级/管控/风险画像路由 service | `risk_sources`、`risk_score_records`、`risk_level_records`、`hse_employee_risk_snapshot` 等 | 全局 JWT + 角色/组织 | `IMPLEMENTED_NOT_E2E` | 6 个前端页面含 3 个占位/待完善；风险画像与事故/隐患/三违关联存在但口径分散 |
| 20 | 制度/标准/法规/文件 | `views/standards/**`、资料中心 | `api/hse/regulations.ts`、`standards.ts` 等 | 法规/标准/资料中心/评价路由组 | 12 张制度/标准相关表 | 全局 JWT + 角色权限 | `IMPLEMENTED_NOT_E2E` | 后端 101 端点、1 个测试文件；前端 4 页已接 28 API；本轮未重跑相关 E2E |
| 21 | 预警/通知/流程审批/AI 能力 | `views/hse/alerts`、`notifications`、`hse/workflow`、AI 页面 | `api/hse/alerts.ts`、`notifications.ts`、`workflow.ts`、`ai.ts` 等 | 预警中心/通知/待办/工作流/AI 路由组 | 27 张相关表（含 `hse_events`、通知、待办、工作流） | 全局 JWT + 角色/权限；部分 AI 能力依赖转置/外部服务 | `PARTIAL` | 前端有占位页面/本地模板（公司AI助手 6 页含 2 占位）；预警/通知部分接口与驾驶舱联动但未完成端到端生产验证；不能把 AI 页面当正式业务闭环 |
| 22 | 公司 AI 助手 | `views/company/knowledge-qa`、`excel-analysis`、`document-parse`、`inspection-analysis`、`report-generate` | `api/ai` 等 | AI 路由/服务（具体模型与密钥配置不在本轮范围） | 无独立正式业务主表证据（部分依赖附件/知识库配置） | 菜单角色可访问；AI 服务依赖外部配置 | `PARTIAL` | 6 页中 2 页占位；未做真实模型联调；本轮未启用/未验证生产密钥与外部调用 |
| 23 | 报表管理 | `views/reports/**` | `api/hse/reports.ts` | 报表路由/service | 统计汇总/导出来源表 | 权限 + 数据范围 | `IMPLEMENTED_NOT_E2E` | 前端 1 页接 10 API；导出/报表与统计数据口径同受累于多源聚合（G-7） |
| 24 | 现场设施管理 | `views/site/**` 相关设施页 | `api/hse/site.ts` 等 | 设施/站点台账路由 service | 现场设施/站点台账表 | 角色/组织 | `PARTIAL` | 2 页含 2 个占位，已接 17 API；设施与检查/隐患关联需进一步核对 |
| 25 | IoT 物联网 | `views/hse/iot/index.vue` | 无正式业务 API | 无正式后端业务路由 | 无正式迁移表 | 路由 `meta.authority: ['admin']`（隐藏菜单） | `NOT_IMPLEMENTED` | **本轮清理**：删除硬编码设备/在线率/告警模拟统计，页面明确“模块未启用、不展示模拟业务数据”；无真实数据源 |
| 26 | 供应链安全 | `views/hse/supply-chain/index.vue` | 无正式业务 API | 无正式后端业务路由 | 无正式迁移表 | 路由 `meta.authority: ['admin']`（隐藏菜单） | `NOT_IMPLEMENTED` | **本轮清理**：删除硬编码供应商/合格率/风险模拟统计，页面明确“模块尚未启用”；无真实接口/数据源 |

### 3.1 非业务模块/测试适配层（不计入上述 26 个业务模块）

| 对象 | 证据 | 结论 |
|---|---|---|
| MW 本地模拟适配层 | `src/api/mw/transports/index.ts:26-33` 默认 `LocalTestTransport`；`local.ts:103-264` localStorage/IndexedDB + seed，`isTestData=true`；`/mw` 路由 `ignoreAccess` | 仅本地 TEST 演示，不是生产业务数据源；不得用 MW 页面展示冒充正式前端接口已联通 |
| 演示数据管理页 | `views/system/demo-data/index.vue`，API 3 个，但未挂正式路由 | 未路由的演示数据管理页面，非首发/生产入口；后续清理或严格隔离，不改动既有测试引用前先评审 |
| 框架演示/模板页 | `views/dashboard/analytics`、`workspace`、`demos/**`，11 页 | Vben 模板页，不是 HSE 业务证据；不计入业务模块状态 |
| 移动端正式链路 | `views/mobile/**`，4 页接 7 API，其中 1 页占位 | 部分页面已接 `/api/mobile/v1`，未完成迁移页面不得宣称可用；本轮未扩大移动端范围 |
| 首页只读看板 | `views/hse/safety-overview` 与 `safetyOverviewService.js` | 仅 GET `/api/hse/safety-overview/summary`，纯 SELECT/COUNT，不读飞书、无 Mock；生产数据源就绪性 `NOT_CONFIRMED`，按“空白/未启用”处理（沿用 RG03 核验结论） |

## 4. 权限、审计、Outbox 与附件总览

- **认证/权限**：`server/app.js:253` 对 `/api` 挂载 JWT 中间件；`middleware/auth.js:409` 角色权限映射（`system_admin/admin/hse_manager/production/group_admin/township_manager/manager/viewer/grid_inspector`）；路由级 `requirePermission` 采用 fail-closed；数据范围由 `hazardScope.js`、`applyProductionScope`、`supervisionScopeGuard`、`requireOwnInspectionTask` 等按业务实现。
- **审计**：隐患正式状态流转在事务内写 `sys_operation_log` 与 `hazard_versions`（`hazardService.js:1362-1390`）；本轮 E2E 核验 `create` 仅一次（幂等）、`rectify/submit_review/review/close` 各一条且事务回滚不提前记账；其他模块审计多走 `auditLog()`（失败不阻断），审计完整性需按模块复核。
- **Outbox/Worker/Feishu**：`pg_sync_outbox` + Worker 默认双开关关闭；当前入队聚合类型仅 `activity`（`training_activity_records`）与 `induction_ledger`（`employee_induction_records`），**其他业务服务未见独立入队**；飞书为异步只读副本，PG 为唯一正式权威源；本轮未开启同步、未调用真实飞书 API。
- **附件**：统一附件/版本/上传静态访问/GC 路由存在；首发范围不包含旧 H5 附件双写；本机未配置真实 COS，未做真实对象存储联调。

## 5. 数据表与迁移核对（关键点）

- 正式迁移链 `server/db/migrations/001..014` 与 `server/db/migrations/schema-contract.json` 定义正式基座；`public.hazards` 在 `010_r04_mobile_v1_operations.sql` 中创建/登记账本，`schema-contract.json` 约束 `hazards` 为正式隐患表之一；`hazard_record` 定义在历史扩展脚本 `server/sql/hse_employee_master_v64_extension.sql`，不在 001-014 迁移链内。
- `server/sql/pending-approval/` 下 7 个 SQL 为待批准脚本（含 `20261204_hazard_inspection_link.sql`、`20261229_accident_aux_tables.sql` 等），**本轮未执行、未改写，不得视为生产已落地**。
- 本机仅连接隔离 PostgreSQL `127.0.0.1:55437` 的合成 `test_*` 库（本轮新建 `test_bif_01_hazard_e2e_v2` 用于 E2E）；未连接生产库、未读取/写入生产数据。

## 6. 盘点结论

1. 前端/后端/表结构均存在大量业务模块，**但不能据此认为全部闭环**：本次识别出 23/26 个业务模块具备页面→API→后端的真实连接（含部分链路），另有 1 个旧整改台账处于业务规则待决、2 个模块仅清理为“未启用”。
2. 本机绑定本轮候选 HEAD 的端到端验证仅覆盖 **1 条业务闭环**：正式隐患 `hazards` 登记→整改→提交复查→复查→关闭；其余模块保留为 `IMPLEMENTED_NOT_E2E` 或 `PARTIAL`，不得写成已验证生产可用。
3. 盘点发现的高风险链路断点为：旧整改台账挂 `hazard_record`、检查中心双轨、事故调查 pending DDL、培训 PC/移动分表、车辆驾驶员弱关联、统计口径分叉及统计路由缺显式权限。均记录于 `BUSINESS_RULES_PENDING.md` 与 `BUSINESS_GAP_REPORT.md`，不在本轮擅自补规则或改数据结构。
