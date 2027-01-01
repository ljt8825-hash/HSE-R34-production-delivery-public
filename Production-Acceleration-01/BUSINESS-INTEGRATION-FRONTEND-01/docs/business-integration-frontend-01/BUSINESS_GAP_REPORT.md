# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 业务断点与缺口报告

- 依据：全仓只读盘点 + 7 条重点流程核查 + 本轮代码/E2E 结果
- 结论性质：静态证据与本地隔离合成库证据；除第一条闭环外，不代表已重跑 E2E，不表示生产已验证。

## 1. 本轮已关闭/修正的缺口

| 编号 | 缺口（本轮修复前） | 本轮处理 | 证据/验证 |
|---|---|---|---|
| FIX-1 | 正式隐患新增无前端幂等键；重复点击/网络重试可能产生重复记录；虽 010 迁移已有 `hazards.client_request_id` 唯一部分索引但桌面接口未使用 | 后端 schema/service 增加可选 `clientRequestId`；PG `ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`，冲突后查询已有记录并校验数据范围；重复请求返回同记录、不重复审计/同步；前端每次打开新增弹窗生成唯一键，失败重试复用，成功后清空 | `server/schemas/hazards.js`、`server/services/hazardService.js:930-1000`、`src/api/hse/hazard.ts`、`src/views/hazards/index.vue`；单测 7/7；E2E 并发同键 2 请求→1 条记录、仅 1 条 create 审计 |
| FIX-2 | 前端缺少统一业务流转进度组件，各页面状态展示方式不统一 | 新增 `HseWorkflowSteps.vue`（纯展示、无状态机、无新依赖），桌面横向/手机纵向响应式；接入正式隐患详情与三违详情；详情抽屉宽度改为 `min(760px, 100vw)` / `min(560px, 100vw)` | 新增组件 + `views/hazards/index.vue`、`views/site/violation/index.vue`；Vitest 5 个 spec 48/48 |
| FIX-3 | `hse/iot`、`hse/supply-chain` 直接展示硬编码设备/在线率/供应商等模拟指标，容易被误认为真实业务数据 | 移除硬编码指标与 `NStatistic`，页面明确提示“模块未启用 / 无已确认数据源 / 不展示模拟统计”，不改动 Vben 核心 | `views/hse/iot/index.vue`、`views/hse/supply-chain/index.vue`；Vitest 契约断言通过 |
| FIX-4 | PC 正式隐患闭环缺少绑定本轮候选 HEAD 的专门 E2E（既有 RG03 旧 E2E 不绑定新代码） | 新增真实 Express→PG 集成 E2E，覆盖完整四态、权限 403、并发幂等、并发整改竞态、异常回滚、履历/审计/列表回显 | `server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`，在隔离库 `test_bif_01_hazard_e2e_v2` 3/3 PASS |

## 2. 未关闭的业务链路断点（证据驱动）

| 编号 | 严重度 | 断点 | 涉及模块/流程 | 证据 | 影响 | 本轮为何不处理 |
|---|---|---|---|---|---|---|
| G-1 | 高 | 旧整改台账 `rectification_task/action/review_record` 的 `hazard_id` 仍挂 `hazard_record`，未回挂正式 `hazards` | 隐患整改、复查验收、日常检查 | `server/services/hazardRectificationService.js:174,256,432,517-521,535,556` | 同一隐患在旧整改台账与正式 `hazards` 两套状态/统计可能不一致；不能宣称全链路统一 | 涉及业务权威表/历史数据处置，任务禁止擅自迁移/合并表结构；列入业务决策 |
| G-2 | 高 | `hazards.hazard_record_id` / `inspection_record_id` 关联列迁移在 pending-approval，未正式落地 | 检查→隐患桥接 | `server/sql/pending-approval/20261204_hazard_inspection_link.sql:4,15-33`；`inspectionHazardBridgeService.js:11-15,216-222,328-335` | 检查来源与正式隐患只能靠 `hazard_source='inspection_record:<id>'` 标记，关联查询弱；生产不可假定关联列存在 | 迁移处于待审批；本轮不执行生产迁移/DDL |
| G-3 | 中 | PC `training_records` 与移动端 `training_activity_records` 双表；签到 OCR/人脸与考核记录无统一外键 | 安全培训 | `mobileV1OpsService.js:785,823`；`trainingRecordService.js:303`；`examService.js:432` | 培训档案/考核统计在 PC 与移动端可能口径不一 | 需业务确认移动活动台账与 PC 记录的归并规则；本轮不扩大范围 |
| G-4 | 中 | 车辆无驾驶员 `employee_id` 外键；`vehicle_check_record` 按 `plate/vin` 文本匹配、驾驶员自由文本 | 车辆管理、保险 | `sql/unified_schema.sql:51-69`；`controllers/vehicleChecks.js:8,13,23,44,64` | 车辆档案→驾驶员→检查记录无法强一致按员工归集；安全责任/考核关联弱 | 需业务确认驾驶员主数据与车辆绑定规则、历史数据映射；不擅自加列/迁移 |
| G-5 | 高 | `accident_investigations` 台账 DDL 位于 pending-approval，未审批执行；缺表时写入口 503 | 安全事故 | `server/sql/pending-approval/20261229_accident_aux_tables.sql:70`；`accidentService.js:83`、`range` 503 门禁 | 生产无表时事故调查写链路被 fail-closed 阻断 | 需审批和正式迁移；本轮不执行生产迁移 |
| G-6 | 中 | 事故涉事人员挂 `personnel_id`，与员工主数据 `employee.id` 的映射未直接绑定 | 安全事故、人员 | `sql/unified_schema.sql:490-509` | 事故统计分析按员工归集需额外映射 | 业务字段语义待确认 |
| G-7 | 高 | 统计/驾驶舱多源并行，隐患口径在 `hazards` 与 `hazard_record` 分叉；legacy 汇总表与新表混用 | 统计分析、驾驶舱、首页 | `statisticsService.js:38-85`；`executiveCockpitService.js:958`；`hseDashboardService.js:170,391` | 驾驶舱数字可能与正式隐患台账不一致；无法证明单一权威聚合 | 需业务明确每个指标权威口径；本轮不擅自定义统计规则 |
| G-8 | 高 | `hse-statistics.js` 各端点未见显式 `requireRole`/`requirePermission` 中间件（BI 路由有权限码） | 统计分析 | `server/routes/hse-statistics.js:38-339` 对比 `routes/bi.js:27-31` | 任意已登录用户可能访问部分统计接口（仅 JWT 前置），权限边界弱 | 属安全加固任务，需确认预期权限码/角色映射后统一修改并补测试；本轮不扩展 |
| G-9 | 中 | 移动端 `mobileV1OpsService.js` 直接 `UPDATE hazards` 状态/整改列，绕过 PC `hazardService` 状态机/事务/履历 | 网格巡查、隐患 | `mobileV1OpsService.js:655,679,681`；对比 `hazardService.js` 事务写履历/审计 | 同一正式表存在第二条写路径，履历/审计可能不完整；与 PC 状态规则不一致 | 需先确认移动端状态机口径与过渡方案；本轮不扩大移动端范围 |
| G-10 | 中 | 前端 `views/system/demo-data`（未挂路由，API 3）、`views/hse/overview`（未挂路由）等演示页面仍存在；`/mw` 本地模拟层随构建存在 | 前端治理 | `src/api/mw/transports/index.ts:26-33`；`src/router/routes/modules/mw.ts` | 若误暴露/误用有演示数据混淆风险；不能作为生产数据源 | 本轮仅清理 IoT/供应链明显假数据；未删除有测试/历史引用的页面，列入后续清理计划 |
| G-11 | 中 | 部分重点页面仍为占位/待完善（乡镇考核 12 页、统计驾驶舱 17 页、三违 4 页、风险 3 页、现场设施 2 页等） | 多模块 | `frontend-page-api-inventory.json` 各模块 `placeholderPages` | 菜单数量掩盖真实可用页面；必须避免当作已交付业务功能 | 本轮按最小首条闭环优先，不扩大前端重写；按 `FRONTEND_REFACTOR_PLAN.md` 分批 |
| G-12 | 中 | 除 `activity`/`induction_ledger` 外，多数业务服务未见 `pg_sync_outbox` 入队；飞书同步默认关闭 | Outbox/Feishu | `analysis/backend-module-inventory.json` `outboxSummary` | 正式隐患等业务变更不会自动同步飞书；PG-only 首发需接受同步关闭与后续补入队计划 | 本轮禁止开启真实飞书同步，不扩展集成 |
| G-13 | 中 | 首页只读看板生产数据源就绪性 `NOT_CONFIRMED`；读取 `hazards/accident/training/...` 多表，缺表/空数据需保持“暂不可用/空白”语义 | 统计、首发范围 | RG03 只读看板核验；`safetyOverviewService.js` | 生产数据未确认前不能把空/0 当真实业务数据，也不能把旧飞书数据误报为 PG 实时数据 | 需生产只读证据与业务确认；本轮不连接生产库 |

## 3. 风险定级与处理建议

1. **阻断正式生产审批的链路缺口**：G-1、G-2、G-5、G-7、G-8（以及生产数据未确认 G-13）。在业务规则、迁移审批、统计权限未收口前，不得将多模块业务整体宣布为生产可用。
2. **首发范围控制**：本轮沿用最小首发范围（登录/身份认证/角色与数据权限/经确认的只读首页看板）；三违与网格现场写入、旧 H5 附件双写、Outbox→飞书、未确认业务与未迁移小程序页面继续排除。
3. **后续批次建议**：
   - Batch 1（规则确认后）：隐患单源收口（G-1/G-2/G-9），统一 `hazards` 写路径与统计口径（G-7/G-8）。
   - Batch 2：事故调查 DDL 审批与事故全链回归；培训 PC/移动台账归并；车辆驾驶员主数据绑定。
   - Batch 3：前端统一改造第二批（列表/表单/弹窗/附件体验），逐步清理占位页面/G-10/G-11。
   - Batch 4：Outbox 业务入队与飞书同步（需显式授权与真实 API 测试）。
