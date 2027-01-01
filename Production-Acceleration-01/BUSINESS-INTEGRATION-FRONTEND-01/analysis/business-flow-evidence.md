# 重点业务流程只读代码证据核查报告

- **核查仓库（worktree）**：`F:\hse-production-acceleration-01\worktrees\business-integration-frontend-01`
- **输出文件**：`F:\hse-local-test\business-integration-frontend-01\analysis\business-flow-evidence.md`
- **核查方式**：只读静态代码扫描（路由 / controller / service / SQL 迁移 / schema / 前端 API 层 / 自动化测试文件名）。**未连接数据库、未访问网络、未修改仓库任何文件**。
- **证据性质**：本报告所有结论均为**代码静态证据**（文件路径 + 行号 / 符号），不含数据库实测、不含运行结果；凡推断性判断均明确标注。
- **路径前缀约定**：`server/` = `server/`；`vben/` = `安全看板vben/apps/web-naive/src/`；`sql/` = 仓库根 `sql/`。
- **基线提醒**：仓库内含大量 `.bak-*`、`_*.sql`、`_*.py`、`docs-*.md`、`server/sql/` 历史扩展脚本与公开报告；本报告以当前生效的 `server/routes`、`server/controllers`、`server/services`、`server/db/migrations`、`sql/unified_schema.sql` 为准，历史脚本仅作旁证。

---

## 一、结论速览（先看这里）

| # | 流程 | 后端是否成链 | 权威表 | 主要断点 / 风险 |
|---|------|--------------|--------|----------------|
| ① | 隐患登记→整改→复查→关闭 | **PC 端成链（hazards 正式状态机）**；移动端另走 hazards 列更新 | `hazards`（正式隐患主表） | 检查侧 `hazard_record` 与正式 `hazards` 双轨并存；整改任务台账 `rectification_task` 仍挂在 `hazard_record` 上，未回挂 `hazards` |
| ② | 事故登记→调查→整改→复查→归档 | **成链**；缺表时写入口 503 fail-closed | `accidents`（主）+ `accident_investigations`/`accident_rectifications`/`accident_attachments`/`accident_versions` | `accident_investigations` 台账 DDL 在 pending-approval（未审批执行）；涉事人员用 `personnel_id`，未直接挂 `employee_id` |
| ③ | 培训计划→实施→签到→考核→档案 | **成链**；计划/台账/考核三段分别落不同表 | `training_plans`、`training_records`、`assessment_records` | 签到（OCR/人脸）落 `training_activity_records`（移动端），与 PC 台账 `training_records` 分表；考核记录经 `training_plan_id`/`training_record_id`/`employee_id` 关联 |
| ④ | 日常巡查→问题登记→分派→整改→复查 | **移动端成链**；PC 另有检查中心链 | `grid_inspection_records`（巡查）+ `mobile_dispatch_tasks`（分派）+ `hazards`（隐患） | 巡查→隐患在移动端直接写 `hazards`；PC 检查中心走 `inspection_record`→`hazard_record`，两条链未完全归一 |
| ⑤ | 人员档案→岗位职责→培训记录→安全责任 | **关联存在**，但为弱关联/视图关联 | `employee` + `employee_assignment` + `position` + `hse_responsibility` | 培训记录、隐患、事故、三违均按 `employee_id` 文本/字段反查；岗位-责任配置在 `hse_responsibility_config`，责任落实在 `hse_responsibility` |
| ⑥ | 车辆档案→驾驶员→检查记录→保险记录 | **车辆↔保险成链；车辆↔驾驶员/检查记录为弱关联** | `vehicles`（主）+ `insurance_history`（保险）+ `vehicle_check_record`（三检台账） | `vehicles` 无驾驶员 `employee_id` 外键；三检台账按 `plate/vin` 文本关联，驾驶员为自由文本字段；无强外键约束 |
| ⑦ | 业务数据→统计分析与驾驶舱 | **多口径并行**；不是单一数据底座聚合 | 读取侧：`hazards`/`accidents`/`violation_records`/`hazard_record`/`rectification_task`/`risk_score_records` 等多源 | `hse-statistics` 路由**未见显式角色/权限中间件**；统计源混用 legacy `hse_events/hse_tasks/hse_rectifications/hse_reviews` 与新表；驾驶舱口径与隐患正式表不完全对齐 |

### 特别核实 1：`hazards` 与 `hazard_record` 哪个是权威业务表

**结论：当前正式隐患业务主表是 `public.hazards`；`hazard_record` 是现场检查侧的“检查隐患”台账（上游来源/副本），不是正式隐患主表。** 证据如下（按 migration / service / route / 文档 / 测试分类）：

| 证据类别 | 文件:行号 | 事实 |
|----------|-----------|------|
| Migration（正式基座） | `server/db/migrations/010_r04_mobile_v1_operations.sql:28-54` | 仅在 `to_regclass('public.hazards')` 为空时创建 `public.hazards`，并登记来源账本；`hazards` 是 R04 迁移内正式补齐的业务表 |
| Migration（基座 schema） | `sql/unified_schema.sql:374-421` | `hazards` 建表 + 编号/日期/状态/复查人等列 + 索引，注释为“隐患排查治理表” |
| Service（正式写路径唯一收口） | `server/services/hazardService.js:919`（`INSERT INTO hazards …`）、`:1054`/`:1106`/`:1167`/`:1253`/`:1409`/`:1513`（UPDATE hazards 状态流转） | 正式隐患的创建、整改、提交复查、复查、关闭全部写 `hazards`；全仓静态测试约束“除 hazardService.js 外不得存在直接 `UPDATE hazards SET … status`”（见测试 `w2-hazard-single-path.unit.test.js:7-46`） |
| Service（状态机唯一口径） | `server/services/hazardStatusVocab.js:12-17` | 正式四态：`discovered / processing / pending_review / closed`，由 hazardService 状态机承载 |
| Route（正式隐患端点收口） | `server/routes/hazards/main.js:33-92` | `/api/hazards/*` 的 CRUD、`rectify/submit-review/review/close`、附件、版本、规则全部绑定到 `controllers/hazardController` → `hazardService` |
| 桥接服务（明确文字口径） | `server/services/inspectionHazardBridgeService.js:7-15` | 注释明确：“正式隐患记录仍由 hazardService.create 创建，状态 discovered，后续整改/复核/关闭全部走 hazardService 正式四态状态机；检查侧 `hazard_record` 保持‘统一隐患主数据目标方向’的既有链路，本服务只负责建立稳定关联、去重与追溯，不改写其状态机” |
| 桥接服务（数据方向） | `inspectionHazardBridgeService.js:188-202`（读 `hazard_record`）、`:262-353`（`hazardService.create` 生成正式隐患，再回写 `hazards.hazard_record_id/inspection_record_id`） | 方向为 **hazard_record → hazards**（上游台账 → 正式主表），不是反向 |
| `hazard_record` 定义来源 | `server/sql/hse_employee_master_v64_extension.sql:269-312` | `hazard_record` 建表在历史扩展脚本（非 `db/migrations/001-014` 正式基座、非 `unified_schema.sql`），列含 `task_id/record_id/employee_id/position_id` 等检查上下文字段 |
| 现存双轨现象 | `server/services/hazardRectificationService.js:174`、`:256`、`:432`、`:517-521`、`:535`、`:556` | 隐患整改台账模块 `rectification_task / rectification_action / review_record` 的 `hazard_id` 仍关联 `hazard_record`，统计口径也按 `hazard_record.status`，**未与 `hazards` 正式表对齐**（属待收口缺口，见下文断点 G-1） |
| 驾驶舱/统计仍读 hazard_record | `server/services/executiveCockpitService.js:958`、`server/services/hseRiskProfileService.js`、`server/services/warningCenterService.js` 等 | 部分画像/预警/驾驶舱仍以 `hazard_record` 为隐患计数来源，与正式表 `hazards` 存在口径分叉 |

> 说明：仓库内部分公开 `.md`（如 `server/sql/Sprint6.1员工风险画像开发设计说明.md:16,126`、`server/sql/风险指标计算规则.md:88`）把 `hazard_record` 标注为“隐患记录”，属**历史设计文档口径**，与当前后端正式写路径不一致；本次核查以生效代码链路为准。

### 特别核实 2：inspection / training / vehicle 是否真正跨模块关联

| 领域 | 关联对象 | 代码证据 | 判定 |
|------|----------|----------|------|
| inspection（检查中心） | `inspection_record` ↔ `hazard_record` ↔ `employee/position` | `inspectionCenterService.js:518` INSERT `inspection_record`；`:534`/`:763` INSERT `hazard_record`（带 `employee_id/department_id/position_id/responsible_id`）；`:1089-1108` 事务内锁 `inspection_record` 并写 `hazard_record` | **表内关联成立**（检查任务→记录→隐患，挂员工/岗位字段）；但再向正式隐患 `hazards` 归一仅靠桥接服务 `inspectionHazardBridgeService`，且关联列迁移尚未在生产执行（见断点 G-2） |
| training（培训） | `training_plans` ↔ `training_records` ↔ `assessment_records` ↔ `employee` | `trainingPlanService.js:274` INSERT `training_records`（带 `training_plan_id/employee_id`）；`examService.js:432-434` INSERT `assessment_records`（带 `training_plan_id/training_record_id/employee_id`）；`trainingRecordService.js:303` INSERT `training_records`（带 `employee_id`） | **跨表关联成立**（计划→参训记录→考核结果，均经员工/计划 ID 串联）；移动端 `training_activity_records`（`mobileV1OpsService.js:785,823`）为另一套活动台账，与 PC 培训记录分表（见断点 G-3） |
| vehicle（车辆） | `vehicles` ↔ `insurance_history` ↔ `vehicle_check_record` ↔ 驾驶员 | `sql/unified_schema.sql:51-69` `vehicles` 仅 `plate/vin/engine_no/owner…`，**无驾驶员 `employee_id` 列**；`:95-110` `insurance_history.vehicle_id` 关联车辆；`controllers/vehicleChecks.js:8` 台账表 `vehicle_check_record`，搜索列 `plate/vin/driver/department`，`driver` 为自由文本字段（`:23,44,64`）；`vehicles.js` controller `:408-422` 保险历史按 `vehicle_id` 维护 | **车辆↔保险为 ID 关联（成立）；车辆↔驾驶员、车辆↔三检记录为车牌/车架号文本弱关联，无强外键、无员工 ID 绑定**（见断点 G-4） |

---

## 二、证据索引表（文件 ↔ 作用 ↔ 关键行号）

| 模块 | 前端页面（vben） | 前端 API（vben/api/hse） | 后端 route | controller | service | 主要表 |
|------|------------------|---------------------------|------------|------------|---------|--------|
| 隐患 | `views/hazards/index.vue`、`detail.vue`、`actions.ts` | `hazard.ts:167` BASE `/hazards`；`:269 rectify`；`:274 submit-review`；`:288 review`；`:293 close` | `routes/hazards/main.js` | `controllers/hazardController.js:71-77` | `services/hazardService.js`；`hazardStatusVocab.js`；`hazardScope.js`；`inspectionHazardBridgeService.js` | `hazards`、`hazard_versions`、`sys_operation_log`、附件表；上游 `hazard_record`/`inspection_record` |
| 事故 | `views/accidents/index.vue` | `accident.ts:333 list`、`:350 create`、`:460 rectify/submit`、`:478 close` | `routes/accidents/main.js:49-86` | `controllers/accidentController.js`（薄封装） | `services/accidentService.js` | `accidents`、`accident_persons`、`accident_investigations`、`accident_rectifications`、`accident_attachments`、`accident_versions` |
| 培训 | `views/training/**` | `training.ts:103/115 plans`、`:187/193 ledger`、`:563/579 records`、`training-assessment.ts` 口径 | `routes/training/main.js:47-169`；`routes/training-assessment.js` | `controllers/trainingController.js`；`controllers/trainingOcrController.js` | `trainingPlanService.js`、`trainingRecordService.js`、`examService.js`、`trainingLedgerService.js`、`trainingRegisterService.js` | `training_plans`、`training_records`、`assessment_records`、`hse_training_ledger_monthly`、`hse_untrained_log`；移动端 `training_activity_records` |
| 巡查/分派 | `views/site/**`、`views/mobile/**` | （移动端走 `/api/mobile/v1`，见 `mobile-transport.ts`） | `routes/mobileV1.js:12-16`；`mobileV1Legacy.js:61-68` | （service 内 wrap） | `services/mobileV1OpsService.js` | `grid_inspection_records`、`mobile_dispatch_tasks`、`hazards` |
| 人员/岗位/责任 | `views/company/**`、`views/objectives/**` | `employee.ts`、`responsibility-forms.ts`、`goals.ts` | `routes/hse-employee`、`routes/hse-position-responsibility.js`、`routes/personnel.js` | `controllers/hse-employee.js`、`controllers/hse-position.js`、`controllers/positionResponsibilityController.js` | `employeeService.js`、`positionService.js`、`positionResponsibilityService.js` | `employee`、`employee_assignment`、`position`、`hse_position_alias`、`hse_responsibility_config`、`hse_responsibility` |
| 车辆/保险 | `views/insurance/**`、`views/site/**` | `insurance.ts`、`checkLedger.ts` | `routes/vehicles.js:12-28`、`routes/vehicle-checks.js:11-21`、`routes/insurance.js:28-35` | `controllers/vehicles.js`、`controllers/vehicleChecks.js` | `insuranceVehicleService.js`、`insurancePolicyService.js`、`insuranceOtherService.js` | `vehicles`、`insurance_history`、`insurance_policies`、`vehicle_check_record` |
| 统计/驾驶舱 | `views/dashboard/**`、`views/analysis/**` | `cockpit.ts`、`leader-dashboard.ts`、`bi.ts`、`reports.ts` | `routes/hse-statistics.js:38-339`、`routes/bi.js:27-31`、`routes/hse-executive-cockpit.js`、`routes/hse-dashboard.js` | `controllers/biController.js`、`controllers/leaderDashboardController.js` 等 | `statisticsService.js`、`statisticsTrustService.js`、`executiveCockpitService.js`、`hseDashboardService.js`、`leaderDashboardService.js` | `hse_statistics_daily/monthly/yearly`、`hse_events/hse_tasks/hse_rectifications/hse_reviews`、`risk_score_records`、`risk_level_records`、`hse_employee_risk_snapshot` 等 |

---

## 三、分流程证据核查

> 每条流程按统一字段展开：起点页面 / 前端 API / 触发接口 / 后端 route-controller-service / 涉及表与迁移 / 状态字段与允许流转 / 权限校验 / 事务·审计·附件 / 终点页面或缺口 / 自动化测试 / 当前断点。

### 流程 ① 检查发现隐患 → 隐患登记 → 整改任务 → 整改提交 → 复查 → 关闭

- **起点页面**：PC 隐患列表 `vben/views/hazards/index.vue`；隐患详情 `detail.vue`；操作在 `actions.ts`。移动端隐患上报/整改在 `views/mobile/**`（经 `/api/mobile/v1`）。
- **前端 API 调用**：
  - 列表/详情：`hazard.ts` BASE `/hazards`（`hazard.ts:167`）。
  - 整改提交：`PUT /hazards/:id/rectify`（`hazard.ts:269`）。
  - 提交复查：`PUT /hazards/:id/submit-review`（`hazard.ts:274`）。
  - 复查：`PUT /hazards/:id/review`（`hazard.ts:288`）。
  - 关闭：`PUT /hazards/:id/close`（`hazard.ts:293`）。
- **触发接口（后端 route）**：`routes/hazards/main.js`
  - 登记：`POST /`（`:60`，权限码 `hse:hazard:create`，`validateBody(createHazardSchema)`）。
  - 整改：`PUT /:id/rectify`（`:65`，`hse:hazard:update`）。
  - 提交复查：`PUT /:id/submit-review`（`:66`，`hse:hazard:update`）。
  - 复查：`PUT /:id/review`（`:68`，`hse:hazard:review`，专用高危权限码）。
  - 关闭：`PUT /:id/close`（`:69`，`hse:hazard:close`，与复查权限分离）。
  - 只读：列表 `:33`、统计 `:34`、详情 `:58`、附件 `:79-81`、版本 `:82`；规则 `:86-92`。
- **controller → service**：`controllers/hazardController.js:71-77`（薄封装，仅 req 解析 + 调 service + 响应包装）→ `services/hazardService.js`：
  - `create`：`hazardService.js:919` `INSERT INTO hazards`。
  - `rectify`：`:1134`；状态准入 `:1162`（仅 `discovered` 可整改）。
  - `submitReview`：`:1223`；准入 `:1248`（仅 `processing` 可提交复查）。
  - `review`：`:1346`；准入 `:1388`（仅 `pending_review` 可复查）。
  - `close`：`:1466`；准入 `:1498-1509`（仅 `pending_review` 且 `review_result='pass'`、复查人/日期完整才可关闭）。
- **涉及表 / 迁移**：
  - 主表 `hazards`：`sql/unified_schema.sql:374-421`；列扩展 `server/db/migrations/010_...sql:117-137`（`submitter_employee_id/assigned_to_employee_id/rectify_note/rectify_photos/review_result/reviewer_employee_id` 等）。
  - 履历：`hazard_versions`（`hazardService.js:1307` INSERT）；审计：`sys_operation_log`（`:1317` INSERT）。
  - 上游来源：`hazard_record`、`inspection_record`（经桥接，见特别核实 1）。
- **状态字段与允许流转**：
  - 标准四态 `hazardStatusVocab.js:12-17`：`discovered → processing → pending_review → closed`。
  - `rectify`：`discovered → processing`（`hazardService.js:1167-1176`）。
  - `submitReview`：`processing → pending_review`，并清空上一轮复查痕迹（`:1253-1259`）。
  - `review`：`pending_review --pass--> pending_review`（待关闭）；`--fail--> processing`（回退整改）（`:1402-1417`）。
  - `close`：`pending_review + review_result='pass'` → `closed`（`:1513-1519`）。
  - 普通编辑仅允许 `discovered/processing`；`pending_review/closed` 只读（`:1064`、`:1098`）。历史中文态仅读取归一，禁止写回（`hazardStatusVocab.js:19-34`）。
- **权限校验**：
  - 全局：`app.js:253` `app.use('/api', authMiddleware)`（JWT 注入 `req.user`，`middleware/auth.js:207`）。
  - 路由层权限码：`main.js:28-30` 定义 view / statistics:view / export；写端点 `:60/:61/:62/:65/:66/:68/:69` 分别绑定 create/update/delete/review/close 权限码。
  - 角色/权限码解析：`middleware/auth.js:298 requireRole`、`:550 requirePermission`、`:538 getPermissionsForRole`、`:409 ROLE_PERMISSIONS_MAP`。
  - 行级数据范围：`services/hazardScope.js:65 resolveHazardScope`、`:158 canAccessHazard`、`:175 scopeClause`；`production` 角色按 `responsible_dept_id` 收敛到本单位组织子树，归属缺失视为不可访问（`hazardScope.js:15-18`）。
- **事务 / 审计 / 附件**：
  - 事务化 + 行锁：`rectify/submitReview/review/close` 均 `BEGIN → SELECT … FOR UPDATE → 锁后重校验 → 同事务更新 + 履历 + 审计 → COMMIT/ROLLBACK`（`hazardService.js:1149-1212`、`:1235-1298`、`:1371-1458`、`:1481-1539`）。
  - 审计只在事务内 `writeAuditInTx` 写一条权威记录，无 COMMIT 后旁路 `auditLog`（`:1131-1132`、`:1313-1329`）。
  - 附件：`POST /:id/attachments`（`main.js:80`，`uploadDocument.single('file')`），service `uploadAttachment`；附件表由 `file_records`/附件服务承载（`services/attachmentService.js`、`attachmentStorage.js`）。
- **终点页面 / 缺口**：闭环终点为隐患“已关闭”状态 + 履历/审计留痕；列表与详情页回显。**缺口**：
  - G-1：隐患整改台账 `rectification_task/rectification_action/review_record` 仍挂 `hazard_record`（见流程 ④ 与特别核实 1），未与 `hazards` 正式表同链路收口。
  - G-2：检查隐患 → 正式隐患的关联列 `hazards.hazard_record_id/inspection_record_id` 迁移处于 pending-approval（`server/sql/pending-approval/20261204_hazard_inspection_link.sql:4,15-33`，标注 EXTERNAL_APPROVAL_REQUIRED）；当前回落 `hazard_source='inspection_record:<id>'` 标记关联（`inspectionHazardBridgeService.js:11-15,216-222,328-335`）。
- **自动化测试**：`__tests__/hazard-state-guard.unit.test.js`、`fix09-hazard-safe-closure.unit.test.js`、`hazard-edit-delete-boundary.unit.test.js`、`hazardTransitionAudit.unit.test.js`、`hazardResolvedMapping.unit.test.js`、`hazardOrgAttribution.unit.test.js`、`hazardProductionScope.integration.test.js`、`legacy-hazard-read-permission-closure.test.js`、`w2-hazard-single-path.unit.test.js`、`hazards.test.js`、`hse-hazard-rectification.test.js`；前端 `views/hazards/*.spec.ts`（ac-integration-contract / edit-delete-boundary / fix09-permission-boundary / ui-boundary）。
- **当前断点**：PC 正式状态机完整可走通；移动端 `mobileV1OpsService.js:655,679,681` 直接 UPDATE `hazards` 状态（`rectify_note/rectify_photos/status`、复查通过/不通过），与 PC service 状态机口径需再核对一致性；`hazard_record` 侧另有一套独立 assign/complete/review/close 端点（见流程 ④）。

### 流程 ② 事故登记 → 事故调查 → 整改措施 → 复查 → 归档

- **起点页面**：`vben/views/accidents/index.vue`；前端 API `vben/api/hse/accident.ts`。
- **前端 API 调用**：列表 `accident.ts:333`、统计 `:340`、登记 `POST /accidents`（`:350`）、整改提交 `:460`、结案 `POST /accidents/:id/close`（`:478`）、导出 `:532`。
- **触发接口（后端 route）**：`routes/accidents/main.js`
  - 写入口统一结构门禁：`:25-44`，缺表时写方法返回 `503 SCHEMA_NOT_READY`（fail-closed）。
  - 登记：`POST /`（`:63`，`requireRole('admin','hse_manager')` + `validateBody(createAccidentSchema)`）。
  - 调查：`POST /:id/investigations`（`:76`）、`PUT /:id/investigation`（`:79`）。
  - 整改措施：`POST /:id/rectifications`（`:69`）、提交 `:72`、验证 `:73`。
  - 结案：`POST /:id/close`（`:80`）。
  - 只读：列表/详情/调查/整改/附件/版本 `:49-86`，读角色 `ACCIDENT_READER = requireRole('admin','hse_manager')`（`:48`）。
- **controller → service**：薄 controller `controllers/accidentController.js` → `services/accidentService.js`。
  - 事故登记：`accidentService.js:2056` `INSERT INTO accidents`。
  - 调查记录：`:3066` `INSERT INTO accident_investigations`；更新 `:3117`。
  - 整改措施：`:2788` `INSERT INTO accident_rectifications`；提交 `:2925-2934`；验证 `:2984-2993`。
  - 结案：`:3289` `UPDATE accidents SET status='已结案'`。
- **涉及表 / 迁移**：
  - `accidents`：`sql/unified_schema.sql:429-487`（含 `vehicle_id` 关联车辆，`:438,484`）。
  - `accident_persons`：`:490-509`（`personnel_id` 关联涉事人员，非 `employee_id`）。
  - `accident_investigations`：`server/sql/pending-approval/20261229_accident_aux_tables.sql:70`（待审批迁移）。
  - `accident_rectifications` / `accident_attachments` / `accident_versions`：`accidentService.js:2788`、`:2620`、`:342` INSERT。
- **状态字段与允许流转**：
  - 事故主状态：`reported / investigating / processing / closed`（`accidentService.js:258` `STATUS_EN_TO_CN`）；中文/英文双向归一 `:293 normalizeStatus`。
  - 整改状态：`pending / submitted / verified / rejected`（`:270 RECT_STATUS`）；流转：`pending/rejected → submitted(待验证) → verified(已通过)/rejected(已驳回)`（`:2917-2993`）。
  - 结案门禁：必须 `processing` 状态 + 调查证据 `complete` + 整改措施全部 `verified`（`:3252-3289`）；已结案不可再改（`:2784,2820,2873,2910,3113,3133,3172,3247` 各写入口先判 closed）。
- **权限校验**：路由层 `requireRole('admin','hse_manager')`（`main.js:48,63,64,65,69-80,84`）；列表/详情叠加 `supervisionScopeGuard()`（`:54,62`）；全局 JWT 前置。
- **事务 / 审计 / 附件**：
  - 事故行锁 `withAccidentLock`（`accidentService.js:2714-2739`，`SELECT … FOR UPDATE`），调查/整改/结案均在锁内事务。
  - 版本履历 `recordVersion`（`:342` `INSERT accident_versions`）；验证动作写 `auditLog`（`:3003`）。
  - 附件：`POST /:id/attachments`（`main.js:84`，`uploadDocument.single`）。
- **终点页面 / 缺口**：归档终点为事故“已结案”+ 调查/整改/附件/版本留痕。**缺口**：
  - G-5：`accident_investigations` 台账 DDL 位于 pending-approval（未审批执行），生产缺表时写门禁 503。
  - G-6：涉事人员挂 `personnel_id`（`unified_schema.sql:504`），与员工主数据 `employee.id` 的对应关系需另行核对。
- **自动化测试**：`__tests__/accidentBusinessClosure.integration/unit.test.js`、`accidentCloseMemory02.unit.test.js`、`accidentInvestigation02.unit.test.js`、`accidentInvestigationCloseGuard02.integration/unit.test.js`、`lineC-accident-schema-degradation.unit.test.js`、`finalFixAccidentWriteGate.unit.test.js`、`accidents.test.js`、`test/accident-rca-flow.test.js`。
- **当前断点**：后端闭环完整；调查完整性由 `computeInvestigationStatus`（`accidentService.js:904-1036`）按结构化字段 + 摘要填充度推导，不接受前端传入结论字段（`:923` 注释）。

### 流程 ③ 培训计划 → 培训实施 → 签到 → 考核 → 培训档案

- **起点页面**：`vben/views/training/**`；前端 API `vben/api/hse/training.ts`、`training-assessment.ts`。
- **前端 API 调用**：计划列表 `training.ts:103`、新建计划 `:115`；台账/实施记录 `:187/193`；参训记录 `:563/579`；考核规则 `training-assessment.ts`（`/training-assessment/rules/*`、`/exam-results`）。
- **触发接口（后端 route）**：`routes/training/main.js`
  - 计划：`GET/POST /plans`（`:155,159`）、`PUT /plans/:id`（`:160`）、`DELETE /plans/:id`（`:161`）、执行 `POST /plans/:id/execute`（`:162`）。
  - 实施/参训记录：`POST /records`（`:51`，角色 `admin/hse_manager/production`）、更新 `:52`、删除 `:53`。
  - 签到识别/确认：`POST /ledger/signin/recognize`（`:121`）、`POST /ledger/signin/confirm`（`:122`）。
  - 考核结果：`routes/training-assessment.js:103` list、`:141` create、`:152` update、`:161` delete（权限 `EXAM_READER/CREATOR/UPDATER/DELETER`，`:76-79`）。
- **controller → service**：`controllers/trainingController.js` → `trainingPlanService.js`（计划）、`trainingRecordService.js`（记录）、`trainingLedgerService.js`（台账）、`examService.js`（考核）、`trainingRegisterService.js`（登记）。
- **涉及表 / 迁移**：
  - `training_plans`：`trainingPlanService.js:110 INSERT`、`:153 UPDATE`。
  - `training_records`：`trainingRecordService.js:303 INSERT`、`:385 UPDATE`；`unified_schema.sql:302` 建表；`training_roster` `:345`。
  - `assessment_records`：`examService.js:432 INSERT`；基座迁移 `server/db/migrations/011_legacy_core_schema.sql:192`。
  - 台账/未参训：`hse_training_ledger_monthly`（`trainingLedgerService.js:244`）、`hse_untrained_log`（`:399`）。
  - 移动端活动台账：`training_activity_records`（`mobileV1OpsService.js:785,823`）。
- **状态字段与允许流转**：
  - 计划状态走 `training_plans.status`；执行 `executePlan` 将计划落地为参训记录（`trainingPlanService.js:243-293`：读计划 → 解析员工 → 写 `training_records` → 回写 `actual_attendees`）。
  - 考核结果 `assessment_records` 含 `score/result`，按 `pass_score` 判定合格（`examService.js` 口径；规则由 `/training-assessment/rules/assessment-pass-rule` 提供）。
- **权限校验**：计划读取限 `admin/hse_manager`（`main.js:154 TRAINING_PLAN_READER`）；记录写入允许 `production`（`:51`）；删除与导出限管理组（`:53,48,108`）；考核端点按角色权限矩阵（`training-assessment.js:76-79`）。
- **事务 / 审计 / 附件**：计划执行与台账落库走 service；附件 `POST /records/:id/attachments`（`main.js:136`）；版本 `GET /records/:id/versions`（`:138`）。
- **终点页面 / 缺口**：档案终点为 `training_records` + 月度台账汇总 + 考核结果归档。**缺口**：
  - G-3：PC 台账 `training_records` 与移动端 `training_activity_records` 分表，签到/活动闭环与培训档案的一致性需核对。
  - 签到 OCR/人脸识别链路在 `training-ocr` 路由（`app.js:450`）与 `trainingOcrService.js`，与考核记录的直接串联在代码中未见统一外键约束。
- **自动化测试**：`__tests__/training.test.js`、`trainingBusinessClosure.integration.test.js`、`trainingRecordClosure.unit.test.js`、`trainingStatsClosure.unit.test.js`、`lineB-training-record-persistence.unit.test.js`、`lineBTrainingIsolation.unit.test.js`、`trainingAssessmentLink.unit.test.js`、`lineATrainingOrgScope.unit.test.js`、`lineAtrainingSubroutesOrgScope.unit.test.js`、`b10-employee-training-closure.unit.test.js`、`test/d-training-api.test.cjs`、`test/fix05-training-export.test.cjs`；前端 `exam-results-page.spec.ts`、`statsDisplay.spec.ts`。
- **当前断点**：计划→记录→考核的 ID 关联成立；月度台账由调度器 `trainingLedgerAutoInitScheduler.js` 自动初始化（`app.js:94`），属后台批处理链路。

### 流程 ④ 日常巡查 → 问题登记 → 责任分派 → 整改 → 复查

- **起点页面**：移动端巡查上报（`vben/views/mobile/**`）；PC 检查中心 `vben/views/inspection/**`、`views/site/**`。
- **前端 API 调用**：移动端经 `/api/mobile/v1`（`mobileV1.js:13-16` 挂载 Profile/Legacy/Attachments/Activities）；巡查元数据 `mobileV1Legacy.js:61`、巡查记录 `:62`、提交 `:64`、问题登记/隐患 `:50-58`、分派 `:65`、完成 `:66`。
- **触发接口（后端 route）**：
  - 巡查：`GET /patrol/meta`、`GET /patrol/records`、`POST /patrol/submit`（`mobileV1Legacy.js:61-64`）。
  - 分派：`POST /assign`、`POST /assign/complete`（`:65-66`）；隐患分派 `POST /hazard/assign`（`:53`）、整改 `:55`、复查 `:56`、提交 `:57`。
  - PC 检查中心：`routes/hse-employee/inspection-center.js:89-335`（计划/任务/记录/隐患台账/清单模板）。
- **controller → service**：移动端由 `services/mobileV1OpsService.js` 处理；PC 由 `inspectionCenterService.js`、`specialInspectionService.js`。
- **涉及表 / 迁移**：
  - `grid_inspection_records`：`mobileV1OpsService.js:239 INSERT`、`:272/373/397 UPDATE`；基座扩展 `010_...sql:56-83`。
  - `mobile_dispatch_tasks`：`:368 INSERT`、`:394 UPDATE`；结构见 `010_...sql:85-108`（`record_type ∈ ('patrol','hazard')`，`status ∈ ('pending','done')`）。
  - `hazards`：`:567 INSERT`、`:637/655/679/681 UPDATE`。
  - PC 链：`inspection_plan`、`inspection_task`、`inspection_record`、`hazard_record`（`specialInspectionService.js:61-222`、`inspectionCenterService.js:518/534/763`）。
- **状态字段与允许流转**：
  - 分派任务：`pending → done`（`mobile_dispatch_tasks.status`，`010_...sql:97`）。
  - 巡查记录状态：`submitted → assigned → done`（`mobileV1OpsService.js:272,373,397`）。
  - 隐患状态回到 hazards 正式四态（见流程 ①）。
- **权限校验**：移动端 `mobileAuthGuard`（`mobileV1.js:12`）；PC 检查中心 `requireRole` + `requirePermission` + `applyProductionScope` + `requireOwnInspectionTask`（`inspection-center.js:117,123,135,138,163,171`）。
- **事务 / 审计 / 附件**：移动端分派/隐患创建按 `client_request_id` 幂等防重（`mobileV1OpsService.js:233,363`）；附件经 `mobileV1Attachments.js`。
- **终点页面 / 缺口**：巡查→分派→整改→复查在移动端可闭环到 hazards；**缺口**：PC 检查中心的 `hazard_record` 链与移动端/正式 `hazards` 链未完全归一（G-1/G-2）。
- **自动化测试**：`__tests__/inspectionCenterService.unit.test.js`、`inspectionCenterService.fix03.unit.test.js`、`inspectionHazardClosure03.integration/unit.test.js`、`inspectionHazardLink02.unit.test.js`、`lineB-special-inspection-hazard-chain.unit.test.js`、`specialInspectionService.unit.test.js`、`specialInspectionBusinessClosure.integration.test.js`、`w4-inspection-hazard-bridge.unit.test.js`、`inspection-production-boundary.unit.test.js`。
- **当前断点**：两条巡查/隐患链路并存，归一化依赖桥接服务与 pending-approval 关联列迁移。

### 流程 ⑤ 人员档案 → 岗位职责 → 培训记录 → 安全责任

- **起点页面**：人员/花名册 `vben/views/company/**`；岗位与责任 `vben/views/objectives/**`、`responsibility-forms.ts`。
- **前端 API 调用**：`employee.ts`、`goals.ts`、`responsibility-forms.ts`。
- **触发接口（后端 route）**：`routes/hse-employee`（人员）、`routes/hse-position-responsibility.js:559`（挂载 `/api/hse/position-resp`）、`routes/personnel.js`。
- **controller → service**：`employeeService.js`（档案）、`positionService.js`（岗位字典）、`positionResponsibilityService.js`（岗位别名/责任配置/责任落实）。
- **涉及表 / 迁移**：
  - `employee`：`employeeService.js:558 INSERT`、`:626 UPDATE`。
  - `employee_assignment`：在岗任职关系（`employeeService.js:46,236,333,700`；`positionService.js:120` 按 `position_id` 统计在岗）。
  - `position`：`positionService.js:81 INSERT`、`:109 UPDATE`；`positionResponsibilityService.js:165 INSERT`。
  - `hse_position_alias`：`positionResponsibilityService.js:320 INSERT`。
  - `hse_responsibility_config`：`:410/442`；`hse_responsibility`：`:572 INSERT`、`:606 UPDATE`。
- **跨模块关联（证据）**：
  - 培训记录按 `employee_id` 反查：`employeeService.js:363`（`training_records WHERE employee_id=$1`）。
  - 隐患/事故/应急/三违按员工反查：`:360 hazards(checker_id/fixer_id)`、`:361 accidents.handler_id`、`:362 emergency_plans.responsible_person_id`、`:364 violation_records.violator_id`。
  - 视图口径：`v_employee_current`、`v_employee_org_full`（`employeeService.js:139,290`、`trainingRegisterService.js:42`）。
- **状态字段与允许流转**：任职关系 `assignment_status='active'`；员工 `is_deleted` 软删；岗位 `status`；责任配置可配置标记 `is_configurable`。
- **权限校验**：人员/岗位写端点挂 `hse:personnel:create/update/delete` 权限码（见 inspection-center 同款权限族）；全局 JWT 前置。
- **事务 / 审计 / 附件**：员工主数据创建/更新走 service；附件由通用附件服务承载。
- **终点页面 / 缺口**：人员档案→岗位→培训→安全责任以“员工主数据 + 任职关系 + 责任落实记录”串联；**缺口**：跨模块统计为字段反查（`employee_id` 文本/字段），未见统一外键约束；责任配置与责任落实两张表的业务映射需结合 `hse_responsibility_config` 核对。
- **自动化测试**：`__tests__/hse-employee.permissions.test.js`、`hse-employee.roster-position.test.js`、`fix01-employee-status.unit.test.js`、`employee-violations-lookup.unit.test.js`、`current-employee-authority-chain.unit.test.js`、`w2-b-employee-profile-identity.unit.test.js`、`w2-b-employee-resolver.unit.test.js`。
- **当前断点**：人员为全链路主数据锚点；岗位-责任-考核的自动传导规则分散在责任模型与考核服务中。

### 流程 ⑥ 车辆档案 → 驾驶员 → 检查记录 → 保险记录

- **起点页面**：车辆/保险 `vben/views/insurance/**`、`views/site/**`；前端 API `insurance.ts`、`checkLedger.ts`。
- **前端 API 调用**：车辆列表/详情/创建/更新 `routes/vehicles.js:12-28`；三检台账 `routes/vehicle-checks.js:11-21`；保险子域 `routes/insurance.js:28-35`（vehicle/personnel/overage/attachments/other/policies/stats/policy-read）。
- **触发接口（后端 route）**：
  - 车辆：`GET /vehicles`、`POST /vehicles`、`PUT /:id`、`DELETE /:id`、到期提醒 `/expiring`、导出 `/export`。
  - 三检：`GET /vehicle-checks`、`POST`、`PUT /:id`、删除、导入预览/确认。
  - 保险：`insurance/vehicle`、`insurance/personnel`、`insurance/other`、`insurance/policies`、`insurance/stats`。
- **controller → service**：`controllers/vehicles.js`、`controllers/vehicleChecks.js`（台账工厂 `checkLedgerFactory.js`）、`insuranceVehicleService.js`、`insurancePolicyService.js`、`insurancePersonnelService.js`、`insuranceOtherService.js`。
- **涉及表 / 迁移**：
  - `vehicles`：`unified_schema.sql:51-69`；`insuranceVehicleService.js:208/225/358/434` INSERT/UPDATE。
  - `insurance_history`：`unified_schema.sql:95-110`；`controllers/vehicles.js:278/422/678/703` INSERT/UPDATE；`insuranceVehicleService.js:530` 车辆删除连带保险历史软删。
  - `vehicle_check_record`：`controllers/vehicleChecks.js:8`；DDL `server/sql/20260831_vehicle_check_record_migration.sql:11`。
  - `insurance_policies`：`insurancePolicyService.js:87 INSERT`（保单模板/档案）。
- **关联强度（核实）**：
  - 车辆 ↔ 保险：`insurance_history.vehicle_id` BIGINT 关联 `vehicles.id`（`unified_schema.sql:97,113,123`），有索引，属 ID 关联。
  - 车辆 ↔ 三检记录：按 `plate`/`vin` 文本匹配（`vehicleChecks.js:13 searchCols`），表内无 `vehicle_id` 列。
  - 车辆 ↔ 驾驶员：`vehicles` 无驾驶员 `employee_id` 列；三检台账 `driver` 为自由文本（`vehicleChecks.js:23,44,64`），未绑定员工主数据。
- **状态字段与允许流转**：`vehicles.status ∈ 在用/停用/报废`（`unified_schema.sql:64,83`）；保险 `is_current` 标记当前有效保单（`:103`）；三检 `status/record_quality/fire_check_status` 为台账填报字段。
- **权限校验**：三检写端点 `requireRole('admin','hse_manager')`（`vehicle-checks.js:13,14,17,19,20,21`）；车辆/保险读路径沿用全局 JWT；未见独立权限码在车辆主路由层。
- **事务 / 审计 / 附件**：台账工厂 create/update/delete 后写 `auditLog`（`checkLedgerFactory.js:113,150,173,197`）；导入两段式事务 `importConfirm`（`:337-350`）；保险附件经 `insurance/attachments` 路由。
- **终点页面 / 缺口**：车辆档案 + 保险历史 + 三检台账在列表侧可汇总；**缺口 G-4**：车辆与驾驶员、车辆与三检记录为弱关联，跨模块统计无法按员工/车辆 ID 强一致归集。
- **自动化测试**：`test/vehicles.unit.test.js`、`__tests__/insurance.test.js`、`insurance-file.unit.test.js`、`insurance-other-export.unit.test.js`、`personnel-insurance.unit.test.js`。
- **当前断点**：事故关联车辆 `accidents.vehicle_id`（`unified_schema.sql:438`）可回查车辆；驾驶员风险画像另由 `hse-driver-risk` 域独立建模。

### 流程 ⑦ 业务数据 → 统计分析与驾驶舱

- **起点页面**：驾驶舱/总览 `vben/views/dashboard/**`、`views/analysis/**`；前端 API `cockpit.ts`、`leader-dashboard.ts`、`bi.ts`、`reports.ts`。
- **前端 API 调用**：BI `bi.js:27-31`（overview/trend/ranking/map/realtime，权限码 `hse:overview:reports:view`）；统计 `hse-statistics.js:38 /trend`、`:71 /ranking`、`:115 /overview`、`:241 /risk-trend`、`:269 /rectification-trend`、`:300 /hazard-trend`、`:339 /generate`；驾驶舱 `hse-executive-cockpit.js`、`hse-dashboard.js`。
- **触发接口（后端 route）**：见上；`app.js:499 hse-statistics`、`:503 hse-dashboard`、`:626 hse-executive-cockpit`、`:630 leader-dashboard`、`:515 bi`。
- **controller → service**：`statisticsService.js`、`statisticsTrustService.js`、`executiveCockpitService.js`、`hseDashboardService.js`、`leaderDashboardService.js`、`biService.js`。
- **读取数据源（核实，多源并行）**：
  - `statisticsService.js:38 hse_events`、`:51 hse_tasks`、`:62 hse_rectifications`、`:73 hse_reviews`、`:85 risk_sources`；落库 `hse_statistics_daily/monthly/yearly`（`:101,264,455`）。
  - `executiveCockpitService.js:159 accidents`、`:168 violation_records`、`:178 rectification_task`、`:199 hse_employee_risk_snapshot`、`:958 hazard_record`。
  - `hseDashboardService.js:145 violation_records`、`:153 hse_incident_records`、`:170 v_training_records`、`:233/246/251 risk_score_records`、`:391 hse_grid_inspection_records`、`:494 risk_level_config`。
- **状态字段与口径**：统计口径含时效状态（由 service 运行时计算，不进 SQL WHERE）；统计可信度由 `statisticsTrustService.js` 归一隐患状态（复用 `hazardStatusVocab.js`）。
- **权限校验（缺口）**：
  - BI 路由有 `requirePermission('hse:overview:reports:view')`（`bi.js:27-31`）。
  - **`hse-statistics.js` 各端点（`:38-339`）未见显式 `requireRole`/`requirePermission` 中间件**，仅受全局 JWT 前置约束（`app.js:253`）——属权限收口缺口。
- **事务 / 审计 / 附件**：统计聚合 `generate` 批处理写入日/月/年汇总表；驾驶舱多为只读聚合，缓存 `cacheMiddleware`（`bi.js:17`）。
- **终点页面 / 缺口**：驾驶页/分析页呈现趋势、排名、地图、实时指标；**缺口**：
  - G-7：统计源混用 legacy 汇总表（`hse_events/hse_tasks/hse_rectifications/hse_reviews`）与新业务表，隐患口径在 `hazards` 与 `hazard_record` 之间分叉（见特别核实 1）。
  - G-8：`hse-statistics` 路由缺独立角色/权限码校验，需确认是否有意沿用总览读权限。
- **自动化测试**：`__tests__/statisticsTrust.unit.test.js`、`fix07-statistics-scope.unit.test.js`、`bStatisticsTrendFallback.unit.test.js`、`leaderDashboard.unit.test.js`、`w2-b-dashboard-identity.unit.test.js`、`test/hse-statistics-test.js`、`test/hse-dashboard-test.js`、`test/w1-statistics-consistency.js`。
- **当前断点**：多口径并行；未见单一“业务数据 → 权威事实表 → 驾驶舱”的统一聚合链路。

---

## 四、断点与缺口清单（汇总）

| 编号 | 断点/缺口 | 涉及流程 | 证据 | 性质 |
|------|-----------|----------|------|------|
| G-1 | 隐患整改台账 `rectification_task/action/review_record` 挂 `hazard_record`，未回挂正式表 `hazards` | ① ④ | `hazardRectificationService.js:174,256,432,517-521,535,556` | 链路未归一 |
| G-2 | `hazards.hazard_record_id/inspection_record_id` 关联列迁移处于 pending-approval（未审批执行），当前回落 `hazard_source` 标记 | ① ④ | `20261204_hazard_inspection_link.sql:4,15-33`；`inspectionHazardBridgeService.js:11-15,216-222,328-335` | 迁移未落地 |
| G-3 | PC 培训记录 `training_records` 与移动端活动台账 `training_activity_records` 分表，一致性待核对 | ③ | `mobileV1OpsService.js:785,823`；`trainingRecordService.js:303` | 双轨 |
| G-4 | 车辆无驾驶员 `employee_id` 外键；三检/驾驶员按车牌、文本弱关联 | ⑥ | `unified_schema.sql:51-69`；`vehicleChecks.js:8,13,23,44,64` | 弱关联 |
| G-5 | `accident_investigations` 台账 DDL 在 pending-approval，未审批执行；缺表时写门禁 503 | ② | `20261229_accident_aux_tables.sql:12,70`；`accidentService.js:83` | 迁移未落地 |
| G-6 | 事故涉事人员挂 `personnel_id`，未直接挂 `employee_id` | ② | `unified_schema.sql:490-509` | 关联待核对 |
| G-7 | 统计/驾驶舱多源聚合，隐患口径在 `hazards` 与 `hazard_record` 间分叉；legacy 汇总表与新业务表混用 | ⑦ | `statisticsService.js:38-85`；`executiveCockpitService.js:958`；`hseDashboardService.js:170,391` | 口径分叉 |
| G-8 | `hse-statistics` 路由未见显式角色/权限码中间件 | ⑦ | `hse-statistics.js:38-339`（对比 `bi.js:27-31`） | 权限收口待补 |

---

## 五、核查边界与未决事项

- 本报告未连接 PostgreSQL，**未验证**上述表在生产/本地库的真实存在性、列完整性、索引有效性与数据一致性；所有“表存在/字段存在”判断基于静态 SQL 与 service 引用。
- 未访问网络，未核对前端运行时请求是否真实到达对应后端端点；前端页面与后端端点的对应基于 API 路径静态比对。
- 仓库内 `.bak-*`、历史 `server/sql/` 扩展脚本、公开 `.md` 报告不作为生效实现依据；如后续需要，可单独核对历史文档口径与当前代码的偏差清单。
- 未执行任何测试命令；测试文件清单来自文件名静态枚举，其通过/失败状态未在本轮验证。
- 未修改仓库任何文件；本次仅在 `F:\hse-local-test\business-integration-frontend-01\analysis\` 下新增本报告文件。
