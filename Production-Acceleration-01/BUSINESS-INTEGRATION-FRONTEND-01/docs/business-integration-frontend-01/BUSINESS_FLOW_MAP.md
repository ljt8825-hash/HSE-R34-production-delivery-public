# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 业务依赖图与流程地图

- 证据基准：RG03 代码基线 `093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 证据来源：`analysis/business-flow-evidence.md`（文件+行号逐项核查）、`SYSTEM_MODULE_INVENTORY.md`
- 说明：以下为**代码路径证据**，除本轮第一条闭环外，不代表本轮已重跑对应 E2E；所有生产数据均未验证。

## 1. 模块依赖图（数据传递与主要断点）

```mermaid
flowchart LR
  EMP[employee 员工主数据] --> POS[position / employee_assignment]
  POS --> RESP[hse_responsibility_config / hse_responsibility]
  EMP -. employee_id 反查 .-> TRAIN[training_records / assessment_records]
  EMP -. employee_id 反查 .-> VIO[violation_records]
  EMP -. 文本/字段弱关联 .-> VEH[vehicles / vehicle_check_record]
  EMP --> INS_P[人员保险]
  EMP --> ACC[accidents]

  INSP_PLAN[inspection_plan/task] --> INSP_REC[inspection_record]
  INSP_REC --> HR[hazard_record（检查侧上游台账）]
  HR --> RECT_TASK[rectification_task/action/review_record（旧整改台账）]
  HR -. 桥接服务 inspectionHazardBridgeService（方向唯一） .-> HAZ[public.hazards（正式隐患主表）]
  MOBILE[网格巡查 grid_inspection_records] --> DISPATCH[mobile_dispatch_tasks]
  MOBILE --> HAZ
  DISPATCH --> HAZ
  HAZ --> HV[hazard_versions + sys_operation_log]
  HAZ --> ATT[附件/照片]
  HAZ --> STAT[统计 / 驾驶舱 / 风险画像]
  HR --> STAT
  VIO --> STAT
  ACC --> STAT
  TRAIN --> STAT
  STAT -. 多源并行、口径分叉 .-> STAT_T[hse_statistics_* 汇总表]

  VEH --> INS_H[insurance_history.vehicle_id]
  VEH -. plate/vin 文本 .-> VCHECK[vehicle_check_record.driver/plate]
  ACC --> ACC_AUX[accident_investigations / accident_rectifications / accident_versions]
  ACC -. accident_investigations DDL pending-approval .-> PENDING[(待审批)]

  OUTBOX[pg_sync_outbox 默认关闭] -. 单向异步只读副本 .-> FEISHU[飞书]
  HAZ -. 当前未见独立 outbox 入队 .-> OUTBOX
```

**阅读要点**：
- 正式隐患权威表是 `public.hazards`；`hazard_record` 是检查侧上游台账，桥接服务方向固定为 `hazard_record → hazards`，不改写上游状态机。
- 旧整改台账 `rectification_task/action/review_record` 仍挂 `hazard_record`，尚未回挂 `hazards`，属于业务规则待决（G-1）。
- 统计/驾驶舱同时读取 `hazards` 与 `hazard_record` 等多源数据，隐患口径分叉（G-7）。

## 2. 重点流程逐条核查

> 每条流程按“起点页面 / 触发接口 / 后端逻辑 / 涉及表 / 状态变化 / 权限校验 / 审计记录 / 终点页面 / 当前断点 / 测试证据”给出。证据行号来自 `analysis/business-flow-evidence.md`。

### 流程 ① 检查发现隐患 → 隐患登记 → 整改任务 → 整改提交 → 复查 → 关闭

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | PC：`vben/views/hazards/index.vue`、`detail.vue`、`actions.ts`；移动端：`views/mobile/**` 经 `/api/mobile/v1` |
| 触发接口 | `GET/POST /api/hazards`；`PUT /api/hazards/:id/rectify`；`PUT /api/hazards/:id/submit-review`；`PUT /api/hazards/:id/review`；`PUT /api/hazards/:id/close`（`hazard.ts:167,269,274,288,293`；`routes/hazards/main.js:33-92`） |
| 后端逻辑 | `routes/hazards/main.js` → `controllers/hazardController.js:71-77` → `services/hazardService.js`：create `:919`，rectify `:1134`，submitReview `:1223`，review `:1346`，close `:1466`；均先 `resolveScopeOrDeny`/`guardHazardOwnership` |
| 涉及表 | 正式：`hazards`（`sql/unified_schema.sql:374-421`；`010_r04_mobile_v1_operations.sql:28-54`）、`hazard_versions`、`sys_operation_log`、附件表；上游：`inspection_record`、`hazard_record`（桥接） |
| 状态变化 | 正式四态 `hazardStatusVocab.js:12-17`：`discovered →(rectify) processing →(submit-review) pending_review`；`review pass` 保持 `pending_review` 待关闭，`review fail` 回退 `processing`；仅 `pending_review + review_result='pass' + reviewer_id/review_date 完整` 可 `close → closed`（`:1402-1417,1498-1519`） |
| 权限校验 | 路由权限码：create/update/delete/review/close 分离（`main.js:60-69`）；viewer 无写权限；行级范围 `hazardScope.js:65,158,175`，生产角色按 `responsible_dept_id` 组织子树，归属缺失不可访问 |
| 审计记录 | 状态流转全部在 `BEGIN → SELECT FOR UPDATE → UPDATE + hazard_versions + sys_operation_log → COMMIT/ROLLBACK` 事务内（`:1149-1212,1235-1298,1371-1458,1481-1539`）；普通 `auditLog` 不用于状态流转 |
| 终点页面 | 隐患列表/详情显示 `closed`，详情含复查结果、整改结果、履历与操作记录（本轮 E2E 实测） |
| 当前断点 | **PC 正式链完整**；检查中心 `inspection_record → hazard_record → rectification_task` 为另一条旧链，`hazard_record → hazards` 依赖桥接服务；`hazards.hazard_record_id/inspection_record_id` 关联列迁移处于 `pending-approval`（`20261204_hazard_inspection_link.sql`）；移动端 `mobileV1OpsService.js:655,679,681` 直接 UPDATE `hazards`，与 PC service 口径需统一；旧整改台账未回挂 `hazards`（G-1/G-2） |
| 测试证据 | 既有：`hazard-state-guard.unit.test.js`、`fix09-hazard-safe-closure.unit.test.js`、`hazard-edit-delete-boundary.unit.test.js`、`hazardTransitionAudit.unit.test.js`、`w2-hazard-single-path.unit.test.js` 等 14 个隐患单测 154/154（本轮重跑）；前端 5 spec 48/48（本轮重跑）；**本轮新增绑定新 HEAD 的 E2E 3/3**（`server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`） |

### 流程 ② 事故登记 → 事故调查 → 整改措施 → 复查 → 归档

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | `vben/views/accidents/index.vue`；API `vben/api/hse/accident.ts` |
| 触发接口 | `POST /api/accidents`、`POST/PUT /:id/investigations`/`:id/investigation`、`POST /:id/rectifications`（提交/验证）、`POST /:id/close`（`routes/accidents/main.js:49-86`） |
| 后端逻辑 | `controllers/accidentController.js` 薄包装 → `services/accidentService.js`：登记 `:2056`，整改 `:2788,2925-2934,2984-2993`，调查 `:3066,3117`，结案 `:3289`；写入口统一结构门禁 `:25-44`，缺表返回 `503 SCHEMA_NOT_READY` |
| 涉及表 | `accidents`（`unified_schema.sql:429-487`，`vehicle_id`）、`accident_persons:490-509`（`personnel_id`）、`accident_investigations`（pending-approval DDL）、`accident_rectifications`、`accident_attachments`、`accident_versions` |
| 状态变化 | 主状态 `reported → investigating → processing → closed`（`accidentService.js:258,293`）；整改 `pending/rejected → submitted → verified/rejected`（`:270,2917-2993`）；结案需 `processing` + 调查证据 `complete` + 整改全部 `verified`（`:3252-3289`） |
| 权限校验 | `requireRole('admin','hse_manager')`（`main.js:48,63-80`）+ `supervisionScopeGuard()`（`:54,62`）+ 全局 JWT |
| 审计记录 | `withAccidentLock` 行锁事务（`accidentService.js:2714-2739`）；`recordVersion` 写 `accident_versions`（`:342`）；验证动作 `auditLog`（`:3003`） |
| 终点页面 | 事故“已结案”+ 调查/整改/附件/版本留痕 |
| 当前断点 | `accident_investigations` DDL 在 `server/sql/pending-approval/20261229_accident_aux_tables.sql:70` 未审批执行，生产缺表写门禁 503（G-5）；涉事人员 `personnel_id` 与 `employee.id` 映射待核对（G-6）；本轮未绑定新 HEAD 重跑事故 E2E |
| 测试证据 | 既有 `accidentBusinessClosure.*`、`accidentInvestigation*`、`accidentCloseMemory02.unit.test.js`、`finalFixAccidentWriteGate.unit.test.js` 等；本轮仅静态核对 |

### 流程 ③ 培训计划 → 培训实施 → 签到 → 考核 → 培训档案

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | `views/training/plans`、`records-manage`、`exam-results`；API `training.ts`、`training-assessment.ts` |
| 触发接口 | 计划 CRUD + `POST /plans/:id/execute`（`routes/training/main.js:155-162`）；记录 `POST /records`（`:51-53`）；签到识别/确认 `POST /ledger/signin/recognize|confirm`（`:121-122`）；考核 `/training-assessment/rules/*`、`/exam-results`（`:103-161`） |
| 后端逻辑 | `trainingPlanService.js:243-293`（执行计划→解析员工→写 `training_records`→回写 `actual_attendees`）；`trainingRecordService.js:303,385`；`examService.js:432`；`trainingLedgerService.js:244,399` |
| 涉及表 | `training_plans`、`training_records`、`assessment_records`（011 迁移 `:192`）、`hse_training_ledger_monthly`、`hse_untrained_log`；移动端 `training_activity_records`（`mobileV1OpsService.js:785,823`） |
| 状态变化 | 计划状态 `training_plans.status` → executePlan 落地记录并更新 `actual_attendees`；考核结果按 `pass_score` 判定 |
| 权限校验 | 计划读 `admin/hse_manager`；记录写允许 `production`；删除/导出限管理组；考核权限矩阵（`training-assessment.js:76-79`） |
| 审计记录 | 记录附件/版本路由存在（`main.js:136-138`）；计划执行与台账写库（未统一审计证据） |
| 终点页面 | 培训记录档案 + 月度台账 + 考核结果页 |
| 当前断点 | PC `training_records` 与移动端 `training_activity_records` 双表分轨（G-3）；签到 OCR/人脸与考核记录无统一外键；本轮未绑定新 HEAD 重跑培训 E2E |
| 测试证据 | 既有 `trainingBusinessClosure.integration.test.js`、`trainingRecordClosure.unit.test.js`、`trainingAssessmentLink.unit.test.js` 等；本轮仅静态核对 |

### 流程 ④ 日常巡查 → 问题登记 → 责任分派 → 整改 → 复查

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | 移动端 `views/mobile/**`；PC 检查中心 `views/inspection/**`、`views/site/**` |
| 触发接口 | 移动端 `/api/mobile/v1`：`GET /patrol/meta|records`、`POST /patrol/submit`、`POST /assign`、`POST /assign/complete`、`POST /hazard/assign|...`（`mobileV1Legacy.js:50-66`）；PC `routes/hse-employee/inspection-center.js:89-335` |
| 后端逻辑 | `mobileV1OpsService.js:239,272,368,394,567,637`（巡查记录/分派/隐患）；`inspectionCenterService.js:518,534,763`（检查记录→`hazard_record`）；`inspectionHazardBridgeService.js:262-353`（正式隐患桥接） |
| 涉及表 | `grid_inspection_records`、`mobile_dispatch_tasks`（010 `:56-108`）、`hazards`、`inspection_record`、`hazard_record` |
| 状态变化 | 巡查 `submitted → assigned → done`；分派 `pending → done`；隐患进入 `hazards` 四态；PC 检查侧另有 `hazard_record` 状态链 |
| 权限校验 | `mobileAuthGuard`；PC `requireRole`+`requirePermission`+`applyProductionScope`+`requireOwnInspectionTask` |
| 审计记录 | 移动端分派/隐患按 `client_request_id` 幂等防重（`mobileV1OpsService.js:233,363`）；附件走移动端附件路由 |
| 终点页面 | 移动端巡查→分派→隐患可到 `hazards` 复查/关闭；PC 检查中心到 `hazard_record` |
| 当前断点 | PC 检查中心 `hazard_record` 链与移动端/正式 `hazards` 链未归一（G-1/G-2）；移动端直接 UPDATE `hazards` 与 PC service 状态机口径需统一 |
| 测试证据 | 既有 `inspectionHazardClosure03.*`、`inspectionHazardLink02.unit.test.js`、`w4-inspection-hazard-bridge.unit.test.js` 等；本轮仅静态核对 |

### 流程 ⑤ 人员档案 → 岗位职责 → 培训记录 → 安全责任

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | 人员/花名册 `views/company/**`；岗位与责任 `views/objectives/**` |
| 触发接口 | `routes/hse-employee`、`routes/hse-position-responsibility.js:559`（`/api/hse/position-resp`）、`routes/personnel.js` |
| 后端逻辑 | `employeeService.js:558,626`（档案）；`positionService.js:81,109`；`positionResponsibilityService.js:165,320,410,442,572,606` |
| 涉及表 | `employee`、`employee_assignment`、`position`、`hse_position_alias`、`hse_responsibility_config`、`hse_responsibility`；视图 `v_employee_current`、`v_employee_org_full` |
| 状态变化 | 任职 `assignment_status='active'`；员工 `is_deleted` 软删；岗位 `status`；责任配置 `is_configurable`；无自动跨模块流程状态机 |
| 权限校验 | 人员写端点 `hse:personnel:create/update/delete`、全局 JWT、组织范围 |
| 审计记录 | 员工主数据服务写入；未逐条核验统一审计 |
| 终点页面 | 人员档案、任职关系、责任配置/落实记录；培训记录按 `employee_id` 反查（`employeeService.js:363`） |
| 当前断点 | 跨模块为 `employee_id` 字段/文本反查，无统一外键；岗位→责任→培训/考核的自动传导规则分散，需业务确认 |
| 测试证据 | 既有 `hse-employee.permissions.test.js`、`current-employee-authority-chain.unit.test.js`、`w2-b-employee-resolver.unit.test.js` 等；本轮仅静态核对 |

### 流程 ⑥ 车辆档案 → 驾驶员 → 检查记录 → 保险记录

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | 车辆/保险 `views/insurance/**`、`views/site/**` |
| 触发接口 | `/api/vehicles`（`routes/vehicles.js:12-28`）、`/api/vehicle-checks`（`vehicle-checks.js:11-21`）、`/api/insurance/*`（`insurance.js:28-35`） |
| 后端逻辑 | `controllers/vehicles.js`、`controllers/vehicleChecks.js`（台账工厂）、`insuranceVehicleService.js`、`insurancePolicyService.js` |
| 涉及表 | `vehicles`（`unified_schema.sql:51-69`）、`insurance_history`（`:95-110`，`vehicle_id`）、`vehicle_check_record`（`20260831_vehicle_check_record_migration.sql:11`）、`insurance_policies` |
| 状态变化 | `vehicles.status ∈ 在用/停用/报废`；保险 `is_current` 当前有效；三检 `status/record_quality/fire_check_status` 为填报字段 |
| 权限校验 | 三检写 `requireRole('admin','hse_manager')`；车辆/保险读沿用全局 JWT；未见独立车辆权限码 |
| 审计记录 | 台账工厂 create/update/delete 写 `auditLog`（`checkLedgerFactory.js:113,150,173,197`）；导入两段式事务 `:337-350` |
| 终点页面 | 车辆档案 + 保险历史 + 三检台账列表汇总 |
| 当前断点 | 车辆↔驾驶员无 `employee_id`；车辆↔三检按 `plate/vin` 文本弱关联，驾驶员为自由文本（G-4）；跨模块统计无法按员工/车辆 ID 强一致归集 |
| 测试证据 | 既有 `test/vehicles.unit.test.js`、`insurance.test.js`、`insurance-file.unit.test.js` 等；本轮仅静态核对 |

### 流程 ⑦ 各业务数据 → 统计分析与驾驶舱

| 项目 | 证据与结论 |
|---|---|
| 起点页面 | 驾驶舱/总览 `views/dashboard/**`、`views/analysis/**`；首页只读看板 `views/hse/safety-overview` |
| 触发接口 | `routes/bi.js:27-31`（overview/trend/ranking/map/realtime，`hse:overview:reports:view`）；`routes/hse-statistics.js:38-339`（trend/ranking/overview/risk-trend/rectification-trend/hazard-trend/generate）；`hse-executive-cockpit.js`、`leader-dashboard.js`；`/api/hse/safety-overview/summary` |
| 后端逻辑 | `statisticsService.js`、`statisticsTrustService.js`、`executiveCockpitService.js`、`hseDashboardService.js`、`leaderDashboardService.js`、`biService.js`、`safetyOverviewService.js` |
| 涉及表 | `hse_statistics_daily/monthly/yearly`；`hse_events/hse_tasks/hse_rectifications/hse_reviews`；`accidents`、`violation_records`、`risk_score_records`、`hse_employee_risk_snapshot`、`hazard_record`、`hazards` 等 |
| 状态变化 | 只读聚合为主；统计生成批处理写汇总表；无业务状态流转 |
| 权限校验 | BI 有权限码；**`hse-statistics.js` 未见显式角色/权限中间件（G-8）**；首页看板 `authenticate` + `requirePermission('hse:overview:view')` |
| 审计记录 | 统计生成/导出审计未统一核验 |
| 终点页面 | 分析中心、驾驶舱、报表、只读首页；数据源未准备好时显示“暂不可用/未配置”，不得显示虚构业务数据 |
| 当前断点 | 多源并行、legacy 汇总表与新表混用；隐患口径在 `hazards` 与 `hazard_record` 间分叉（G-7）；首页看板生产数据源 `NOT_CONFIRMED`，本轮按“空白/未启用”处理 |
| 测试证据 | 既有 `statisticsTrust.unit.test.js`、`fix07-statistics-scope.unit.test.js`、`leaderDashboard.unit.test.js` 等；本轮未重跑统计专项 E2E |

## 3. 断点与后续联动优先级

| 优先级 | 断点 | 建议后续动作 | 是否本轮处理 |
|---|---|---|---|
| P0（业务确认） | G-1/G-2：旧整改台账挂 `hazard_record`、正式隐患关联列 pending-approval | 业务确认 `rectification_task` 是否回挂 `hazards`、是否执行关联列迁移；确认前不合并表、不改写状态机 | 否，列入 `BUSINESS_RULES_PENDING.md` |
| P0（业务确认） | G-5：事故调查表 DDL 未审批 | 审批并走正式迁移链；缺表时保持 503 fail-closed | 否 |
| P1 | G-3/G-4：培训双表、车辆驾驶员弱关联 | 明确主表/主键与迁移方案；前端档案页按员工/车辆 ID 聚合 | 否 |
| P1 | G-7/G-8：统计口径分叉、统计路由缺显式权限 | 统一隐患统计口径为 `hazards`（或业务确认双口径）；为 `hse-statistics` 增加权限码与测试 | 否，列入待决/后续 |
| P2 | 移动端直接 UPDATE `hazards` | 收口到 `hazardService` 或经过评审的专用服务，统一事务/审计/幂等 | 否 |
| P2 | IoT/供应链占位 | 本轮已清理假数据并标“未启用”；后续若无真实数据源不恢复菜单入口 | 是（页面清理） |
