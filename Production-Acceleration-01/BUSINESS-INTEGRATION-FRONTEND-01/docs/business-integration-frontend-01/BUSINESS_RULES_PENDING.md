# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 待业务决策规则清单

> 以下规则只能由业务负责人确认，**本轮不得擅自补全、迁移数据结构或扩大首发范围**。标记 `PENDING_DECISION` 的项在确认前保持保守实现/只读/fail-closed。

## 1. 必须决策（阻断生产与后续联动）

| 编号 | 待决问题 | 现状/证据 | 可选方案（仅列选项，不代表已选） | 影响模块 | 当前处理 |
|---|---|---|---|---|---|
| D-1 | 正式隐患唯一权威表与旧整改台账如何收口 | 正式写路径/桥接方向为 `hazards`；但 `rectification_task/action/review_record` 仍挂 `hazard_record`（`hazardRectificationService.js:174,256,432,517-521,535,556`） | A. 旧整改台账停止新增并回挂 `hazards`；B. 明确 `hazard_record` 仅作检查源、任务表迁移到 `hazards` 外键（需正式迁移与历史数据方案）；C. 保留双轨但明确只读/归档边界 | 隐患整改、复查验收、日常检查、统计 | 本轮不迁移/不合并；`hazard_record` 旧链标 `BUSINESS_RULE_PENDING` |
| D-2 | `hazards.hazard_record_id/inspection_record_id` 关联列是否批准迁移 | `server/sql/pending-approval/20261204_hazard_inspection_link.sql` 待审批；当前靠 `hazard_source` 标记 | A. 审批后走正式迁移链并回填存量；B. 保持 `hazard_source` 追溯、不新增列（需确认查询/统计可接受） | 检查→隐患桥接、统计 | 不执行 pending DDL；桥接保持来源标记 |
| D-3 | `accident_investigations` 台账 DDL 是否批准执行 | `server/sql/pending-approval/20261229_accident_aux_tables.sql:70` 待审批；缺表写入口 503 | A. 审批并执行正式迁移；B. 暂不启用调查台账并明确首发排除范围 | 安全事故 | 保持 503 fail-closed；不执行迁移 |
| D-4 | 事故涉事人员 `personnel_id` 与员工 `employee.id` 的映射规则 | `unified_schema.sql:490-509` 使用 `personnel_id` | A. 统一绑定 `employee_id`；B. 保留独立人员表并定义映射/对账规则 | 安全事故、人员统计 | 不擅自改字段；统计按现状不宣称跨表闭环 |
| D-5 | 统计/驾驶舱隐患口径以哪张表为准 | 统计同时读取 `hazards`、`hazard_record`、legacy 汇总表（G-7） | A. 统一 `hazards` 为正式隐患口径并废弃 legacy 统计；B. 按业务分别定义“检查发现数/正式隐患数”双指标并明示口径 | 驾驶舱、统计、报表、首页 | 不擅自定义/改写口径；本轮只读看板生产状态 `NOT_CONFIRMED` |
| D-6 | `hse-statistics` 路由应使用的角色/权限码 | 现有路由仅全局 JWT，BI 有 `hse:overview:reports:view`（G-8） | A. 复用 `hse:overview:reports:view`；B. 新增统计读权限码并映射角色 | 统计分析、权限安全 | 未修改权限映射；列入安全加固待批 |
| D-7 | 移动端直接 UPDATE `hazards` 的过渡策略 | `mobileV1OpsService.js:655,679,681` 直接写状态/整改列，绕开 PC 状态机履历/审计 | A. 收口到统一服务；B. 为移动端保留专用事务服务并补履历/审计；C. 暂停移动端该写入口（需业务确认） | 网格巡查、隐患闭环 | 本轮不扩大移动端范围；未修改移动链路 |

## 2. 业务规则待确认（影响后续分批，不阻断本轮最小闭环）

| 编号 | 待决问题 | 证据 | 当前处理 |
|---|---|---|---|
| D-8 | PC 培训记录 `training_records` 与移动活动台账 `training_activity_records` 的主从/归档关系 | `mobileV1OpsService.js:785,823`；`trainingRecordService.js:303` | 分表保持，不合并；培训标 `PARTIAL` |
| D-9 | 培训签到 OCR/人脸与考核记录如何绑定（统一外键/场次 ID） | `examService.js:432`；`trainingOcrService.js` | 不新增外键；后续确认后设计迁移 |
| D-10 | 车辆驾驶员主数据绑定规则（`employee_id` / 车牌历史） | `vehicles` 无驾驶员外键；`vehicleChecks.js` 自由文本 driver | 不擅自加列；车辆/驾驶员弱关联保持并标注 |
| D-11 | 岗位责任配置→责任落实→培训/考核的自动传导规则 | `hse_responsibility_config`、`hse_responsibility`、岗位责任服务 | 不虚构自动规则；仅保留现有配置/记录 |
| D-12 | 事故/隐患/巡查/考核等剩余模块的正式首发范围与优先级 | 26 模块盘点；最小首发仅登录/认证/角色数据权限/只读首页看板 | 未确认前不进入首发，不把页面存在当可用 |
| D-13 | 旧 H5/小程序接口与页面迁移范围、历史数据对账口径 | 未完成迁移页面/接口；旧 H5 继续写飞书主台账风险（见 RG03 P0-3） | 继续排除未迁移页面；不开启双写；不宣称小程序可用 |
| D-14 | 旧 `views/system/demo-data`、`/mw` 本地模拟层是否保留为开发测试专用及隔离方式 | `demo-data` 未挂路由；`/mw` 测试适配 + localStorage 种子 | 本轮不删除；后续由业务/研发确认保留/清理边界 |
| D-15 | 预警/通知/流程审批/AI 助手的真实数据源、模型与外部服务边界 | 前端有占位页；后端 AI 能力依赖外部配置 | 不启用真实外部服务、不宣称 AI 业务闭环 |

## 3. 本轮明确“不决策/不补全”的边界

1. 不擅自把 `hazard_record` 数据合并进 `hazards`，不新增 DDL/DML 到迁移链；
2. 不擅自改变隐患四态、事故结案、培训考核、车辆状态等既有规则；
3. 不擅自把 `hazards` 写路径迁移到移动端或第三方系统（PG 仍唯一正式权威源）；
4. 不擅自启用 `FEISHU_SYNC_ENABLED`、自动考核、D-1~D-6、真实飞书/COS/生产数据库连接；
5. 不擅自扩大首发范围或把待确认模块/页面写成可用。

## 4. 建议决策顺序

1. **先 D-1/D-2/D-5/D-6**：决定隐患单源、关联迁移、统计口径与统计权限，这是多模块联动和驾驶舱可信度的前置。
2. **再 D-3/D-4**：决定事故调查 DDL 与人员映射，之后补事故全链 E2E。
3. **再 D-7/D-8/D-9/D-10**：收口移动隐患写路径、培训双表、车辆驾驶员主数据。
4. **最后 D-12~D-15**：确认后续首发范围、旧系统迁移/对账、演示层与 AI/外部服务边界。
