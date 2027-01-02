# PC-MODULE-STATUS — PC 各业务模块真实完成状态清单

- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`
- **基线**：`ljt8825-hash/HSE` / `integration/hse-go-live-acceleration-03` / HEAD `6a8889649e1d0484aa800010bfd473417ada8596` / Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4` / Parent `f1517b8996484d9effd83282116a7981562f5d5e`
- **状态枚举**：`PASS` / `PARTIAL` / `UI_ONLY` / `API_ONLY` / `BLOCKED` / `NOT_RUN`（模块整体状态用前四类及 BLOCKED/NOT_RUN；子项可为 BLOCKED/NOT_RUN）
- **证据**：`PC-FRONTEND-INVENTORY.md`、`PC-MODULE-INTERACTION-MATRIX.md`、`PC-BROWSER-E2E-REPORT.md`、`PC-P0-P1-DEFECTS.md`、`working/e2e-{a,b,c}/REPORT.md` 与 `result.json`、`evidence/pc-browser-smoke*.json`。
- **重要口径**：
  - `PASS` = 本轮至少一条核心「浏览器操作→真实 API→隔离 PG→刷新可见/清理」闭环 + 未发现该模块阻断性失败；**不等于全部按钮/全部状态流转完成**。
  - 本轮仅 admin 实际登录；非管理员角色权限拒绝 **NOT_VERIFIED/NOT_RUN**。
  - 429 并发限流、测试账号未绑定员工导致的 403、空库测试种子缺在职关系：均按测试前置记录，不当作产品功能缺陷（但“初始管理员未绑定员工会 403”作为上线注意事项列入缺陷报告）。

## 1. 状态汇总

| 状态 | 模块数 | 模块编号 |
|---|---:|---|
| PASS | **6** | M01 安全总览主页面、M02 隐患管理、M04 事故管理、M06 培训管理、M13 系统管理、M16 风险管控 |
| PARTIAL | **12** | M03 巡检管理、M05 三违管理、M07 应急管理、M08 人员管理、M09 组织机构管理、M11 统计分析、M14 目标职责与月度考核、M15 制度标准、M17 现场管理、M18 保险管理、M19 台账中心、M20 工作流/通知/批量导入/AI 工具 |
| API_ONLY | **2** | M10 任务和待办、M12 报表及导出（报表中心） |
| UI_ONLY | **1** | M21 高级分析占位页（IoT、供应链） |
| BLOCKED（模块级） | 0 | 子项 BLOCKED：应急预案创建、岗位创建等，归入对应 PARTIAL 模块 |
| NOT_RUN（模块级） | 0 | 子项 NOT_RUN：3 条带参详情页、全模块逐按钮/逐状态、非管理员越权测试等 |
| **合计** | **21** | 覆盖用户指定 14 个检查范围 + 实际存在的其他 PC 模块 |

## 2. 各模块状态与依据

| 编号 | 模块 | 状态 | 已证实完成（本轮证据） | 未完成/缺口/未测（如实） | 依据文件 |
|---|---|---|---|---|---:|
| M01 | 安全总览（主页面） | **PASS** | `/overview/safety-overview` 真实登录可开；`GET /api/hse/safety-overview/summary?year=2027` 200；9 张统计卡；与隔离库 `public.hazards` 活动数 0 一致；刷新一致（只读） | 隐藏驾驶舱/BI/驾驶员风险中心等拆在 M11，另有 500；未测筛选/导出（本页无写入） | `working/e2e-c/REPORT.md` §2；`screenshots/smoke/` |
| M02 | 隐患管理 | **PASS** | `/hazards/list` 新增→`POST /api/hazards` 200→`public.hazards` 1 行→列表查询命中→详情抽屉→清理本前缀 0；未登录访问被重定向；旧台账写旁路两条返回 410 `LEGACY_HAZARD_WRITE_DISABLED` | 本轮未重新走完整整改→复查→关闭状态机（上一轮已验收基线未改）；编辑/删除 UI 按钮自动化未稳定命中，清理走 DB；专项检查详情 `/hazards/special-inspection/:id` NOT_RUN；`special-inspection` 下载模板/导入/导出按钮源码标记禁用/后续版本 | `working/e2e-a/REPORT.md` §1、§2、§4；`logs/hazards-result.json`、`logs/verify-result.json` |
| M03 | 巡检管理 | **PARTIAL** | `/inspection/plans`、`/inspection/tasks` 页面/列表/查询/刷新正常；列表/统计 API 200；旧隐患写关闭守卫实测 410 | 新建计划/任务必填责任人/负责人下拉无选项（隔离种子 `/api/hse/employee/employees` 返回空，默认在职过滤；`/selector` 正常 5 人），未提交、PG 0 行；未验证计划→任务→执行→记录完整链路；任务详情带参路由 NOT_RUN | `working/e2e-a/REPORT.md` §2、§3、§4；`logs/plans-result.json`、`logs/tasks-result.json` |
| M04 | 事故管理 | **PASS** | `/accidents` 新增填写→`POST /api/accidents` 200→`public.accidents` 1 行→按标题/描述查询命中→DB 清理本前缀 0 | 仅验证创建+查询+刷新；编辑/关闭/删除/附件/导出按钮未逐一实测；`accidents` 表无独立 `title` 列（标题兜底存 `description`） | `working/e2e-a/REPORT.md` §4；`logs/accidents-result.json` |
| M05 | 三违管理 | **PARTIAL** | `/site/violation/records` 新增填写→写入到达 `public.violation_records` 1 行→刷新列表出现→详情抽屉可见→清理 0；`/site/violation/candidates` 只读可开（0 行） | POST 200 状态被并发 429 干扰未干净捕获；`/site/violation/candidates` 500（`grid_violation_candidates` 缺表）；`/site/violation/analysis` 500（`hse_sanwei_score_monthly.is_deleted` 缺列）；`/site/violation/assessment` 500（`violation_records.town` 缺列）；未测处理/整改/删除/导出 | `working/e2e-a/REPORT.md` §5；`PC-BROWSER-E2E-REPORT.md` §3 |
| M06 | 培训管理 | **PASS** | `/training/plans` 创建→`POST /api/training/plans` 200→`training_plans` 1 行→刷新可见；`/training/records-manage` 创建→`POST /api/training/records` 200→`training_records` 1 行→刷新可见；考试/证书/记录页真实列表查询 200；清理后前缀活动 0 | 考试结果/证书管理只读，未验证写操作；未验证培训计划→执行→记录→考试→证书完整业务状态链路；导出/导入未测；培训共享服务存在 PG 不可用时内存降级分支（静态发现，本轮未触发） | `working/e2e-b/REPORT.md`、`result.json` `training` |
| M07 | 应急管理 | **PARTIAL** | `/emergency/materials` 新增→`POST /api/emergency/materials` 200→`emergency_materials` 1 行→刷新可见→UI 删除（软删）+DB 清理 0；`/emergency/plans` 页面/列表 API 200 | 应急预案创建未持久化（本轮尝试字段误判/未重新提交，POST 2xx 与 PG 行均未取得）；服务端日志显示 `emergency_drills` 表不存在、演练相关接口/写入会 500；预案版本/演练/队伍/事件未测 | `working/e2e-b/REPORT.md`、`result.json` `emergency`；`logs/express-5800.err.log` |
| M08 | 人员管理 | **PARTIAL** | `/personnel/employee`、`profile`、`import`、`over-age` 四页真实列表/统计/API 200；新增员工→`POST /api/hse/employee/employees` 200→`employee` 1 行(id=20005)→DB 清理 0 | 员工创建后刷新列表在等待窗口内未显示该行（刷新可见性未取得证据）；编辑/删除/第二写路径未测；导入 v2 仅列表查询未验证上传/导入/回滚；大列表/筛选/分页交互未逐一实测 | `working/e2e-b/REPORT.md`、`result.json` `personnel` |
| M09 | 组织机构管理 | **PARTIAL** | `/personnel/departments` 组织树真实 200；`/personnel/positions` 真实 200（基线 22 行）；新增根部门→`POST /api/hse/employee/departments` 200→`department` 1 行→清理 0 | 部门创建后刷新组织树等待窗口未显示新节点；岗位新增被“所属部门”TreeSelect 下拉“无数据”阻塞，未提交；机构层级/岗位编辑删除/数据范围未测 | `working/e2e-b/REPORT.md`、`result.json` `org` |
| M10 | 任务和待办 | **API_ONLY** | 后端 `/api/hse/todos`（daily/weekly/monthly 均 200，返回 4 条：目标责任书未签订/保险未覆盖/培训待办等）、`/todos/plans` 200、`/tasks` 200、`/tasks/stats/overview|ranking` 200 | PC 无专属菜单/路由；前端源码无组件调用 todos/tasks（0 命中）；`/workspace` 待办为硬编码示例；`/api/hse/tasks/pending|overdue|inspection` 500（静态子路由被 `/:taskId` 覆盖）；`/api/hse/todos/export` 带 `sourceCode` 才可用，裸调用业务体失败 | `working/e2e-c/REPORT.md` §5；`logs/backend-probe.json` |
| M11 | 统计分析 | **PARTIAL** | `/overview/leader-dashboard`（真实 3 中心/12 乡镇）、`/overview/accident-analysis`、`/overview/assessment-analysis` 等真实 API 200 且页面渲染；空库下数据为 0 | `/overview/bi` 3 个聚合 500；`/overview/executive-cockpit` 5 个接口 500；`/overview/driver-risk-center` 2 个接口 500；`/site/violation/analysis` 500；根因含缺表/缺列；分析页筛选/导出未逐页实测 | `working/e2e-c/REPORT.md` §3；`PC-BROWSER-E2E-REPORT.md` §3 |
| M12 | 报表及导出 | **API_ONLY** | 后端 `/api/hse/report/v2/list`、`/v2/templates`（8 模板）、`/report/history`、`/v2/self-assessment/list` 200；各业务列表页导出接口存在；规章制度页真实下载 CSV（130B 非空）通过 | PC 无注册“报表中心”路由/菜单；`views/hse/reports/index.vue` 已实现但未挂路由，直访 `/hse/reports` 显示“页面不存在”；`/api/hse/reports` 404；AI 报告生成页初始仅 `/api/user/info`，未触发业务生成；其余页面导出按钮未逐一实测 | `working/e2e-c/REPORT.md` §4、§5；`screenshots/.../hse_reports.jpg` |
| M13 | 系统管理 | **PASS** | `/system/users` 新增→`POST /api/core/users` 201→`users` 1 行→刷新可见；`/system/roles` 新增→`POST /api/core/roles` 200→`roles` 1 行→刷新可见；`/system/audit` `GET /api/hse/audit/logs` 200（10 行，含本轮 create 流水）；清理后 users=10/roles=3 与基线一致 | 未修改内置 admin 角色；用户编辑/禁用/重置密码/角色授权/菜单权限配置未测；非管理员访问用户/角色管理 403 未实测（静态 admin-only 线索） | `working/e2e-b/REPORT.md`、`result.json` `system` |
| M14 | 目标职责与月度考核 | **PARTIAL** | `/objectives/responsibility` 花名册/责任书状态/统计真实 200（15 行员工）；责任书/预算等页面真实打开；部分列表/统计接口 200 | `/objectives/safety-culture` 500（缺 `hse_safety_culture_monthly.is_deleted`）；`/objectives/assessment-scoring` 及镜像 500（`violation_records.town` 缺列）；`/objectives/assessment-analysis` 等镜像三违分析 500；3 个预算页有 JS 运行时异常（Object），年度预算页未观测到自有预算接口；服务端日志另见 `hse_assessment_category_limit`、`hse_assessment_model_version`、`objective_contract_version`、`hse_material_price` 缺失；未驱动本模块写入/考核审核/扣分冻结链路 | `working/e2e-c/REPORT.md` §3、§4；`PC-BROWSER-E2E-REPORT.md` §3；`logs/express-5800.err.log` |
| M15 | 制度标准 | **PARTIAL** | `/standards/regulations` 新增→`POST /api/regulations` 200→`regulations` 1 行→搜索/刷新命中→导出真实 CSV（130B 非空）→`DELETE /api/regulations/1` 200；活动残留 0；标准/条款/文档库页面冒烟可开、真实 API 200 | 仅规章制度 CRUD/筛选/导出实测；文档库 AI 分析按钮静态显示“功能开发中”；标准条款/关系/评估/文档上传/版本/导出未驱动；文档 AI 生成/导入等未测 | `working/e2e-c/REPORT.md` §4；§7 证据；`working/static-frontend/FRONTEND-STATIC-ANALYSIS.md` §3 |
| M16 | 风险管控 | **PASS** | `/risk/list` 新增→`POST /api/risk-control` 200→`risk_sources` 1 行→搜索/刷新命中→`DELETE /api/risk-control/1` 200；活动残留 0；`/risk/map` 真实 API 200（空库） | 仅风险清单 CRUD+地图只读；风险等级配置/分类/导出/导入/员工风险画像详情（带参 NOT_RUN）未测 | `working/e2e-c/REPORT.md` §4；`logs/write-risk.json` |
| M17 | 现场管理 | **PARTIAL** | 网格台账/三违台账（绑定员工后）/转运站/消防设施/网格归属/驾驶员违章/驾驶员月度考核等页面真实 API 200 且有内容；网格 mgmt 6 行、消防/转运等空库渲染；`/site/transfer-stations` 列表 `GET /api/transfer-stations` 200 | 未驱动任何写入（转运站/消防/网格/驾驶员/三违等表单本轮未写）；`/site/violation/candidates` 500（`grid_violation_candidates` 缺表）；`fire_equipment`、`driver_violation`、`driver_three_violation`、`driver_monthly`、`driver_assessment` 等服务端日志缺表/缺列；`/site/grid/mgmt` 三违抽屉使用本地 mock 数据（`GET /violations/by-grid` TODO，静态发现）；`/overview/driver-risk-center` 500 | `working/e2e-c/REPORT.md` §4；`logs/express-5800.err.log`；静态审计 |
| M18 | 保险管理 | **PARTIAL** | `/insurance/personnel` 部门/人员/统计真实 API 200（空库）；3 个保险页面可打开 | 列表只读验证，写入（人员/车辆/超龄/保单/其他/附件）未驱动；编辑/删除/导出/导入未测；隔离库空数据无法验证业务统计口径 | `working/e2e-c/REPORT.md` §4.1 |
| M19 | 台账中心 | **PARTIAL** | `/ledger/grid`、`/ledger/violation`（绑定员工后）真实列表/统计 200；`/ledger/training` 选项/月度/统计 API 200；台账页面渲染正常 | 未驱动台账写入/导出/导入；绑定员工前 `grid-records` 403 `EMPLOYEE_NOT_BOUND`（数据范围前置，不是功能权限码问题）；跨乡镇/网格行级过滤未做跨角色实测；培训台账空数据 | `working/e2e-c/REPORT.md` §4；`PC-BROWSER-E2E-REPORT.md` §2、§3；`evidence/pc-browser-smoke-recheck.json` |
| M20 | 工作流/通知/告警/批量导入/AI 工具 | **PARTIAL** | `/hse/workflow` 隐藏路由可达，`GET /api/hse/workflow/tasks` 200；通知/告警/批量导入/AI 工具页冒烟可打开；`/api/hse/todos` 等只读接口 200（属 M10） | `/hse/workflow` 仅只读任务列表（前端 API 无写入入口）；通知/告警/批量导入未驱动真实写/导入/导出；`/company/report-generate` 初始未触发业务 API；前端存在 1 条断链 `GET /hse/ai/provider/status`（应迁移 `/v2/providers`、`/v2/health`）；AI 生成/知识库问答未验证真实结果；`/hse/advanced` 风险画像详情带参 NOT_RUN | `working/static-backend/BACKEND-STATIC-MAPPING.md` §2-3；`working/e2e-c/REPORT.md` §4-5；`working/static-frontend/FRONTEND-STATIC-ANALYSIS.md` |
| M21 | 高级分析占位页 | **UI_ONLY** | 两页真实打开有占位告警/未启用界面；属于代码存在的页面 | `/hse-advanced/iot`、`/hse-advanced/supply-chain` 无真实业务数据/交互；无对应业务 API/Service；不计入首发 | `working/static-frontend/FRONTEND-STATIC-ANALYSIS.md` §1、§3；`PC-FRONTEND-INVENTORY.md` |

## 3. 全量页面与核心模块的子项补充

### 3.1 模块级不能覆盖、但必须明确报告的页面级事实

| 页面/组件 | 类型 | 证据 |
|---|---|---|
| `/analytics` | Vben 自带示例分析页，`ui_only`，无业务 API | 静态审计 `frontend-static-analysis.json` |
| `/workspace` | 待办卡片为硬编码示例（静态演示数据）；不作为“任务和待办”页面计入 | 静态审计；`e2e-c` 报告 |
| `/hse-advanced/iot`、`/hse-advanced/supply-chain` | 未启用占位页 | 静态审计；冒烟截图 |
| `/site/grid/mgmt` 三违记录抽屉 | 本地 mock 数据池，真实接口 `GET /violations/by-grid` TODO | 静态审计 `views/site/grid/index.vue:8-9,500-528,576-584,833-837` |
| `/overview/assessment-analysis` 导出报告 | 源码“开发中”提示 | 静态审计 `views/analysis/assessment/index.vue:83` |
| `/standards/library` AI 分析 | 源码“功能开发中”提示 | 静态审计 `views/hse/documents/library/index.vue:298` |
| `/hazards/special-inspection` 下载模板/导入/导出 | 按钮源码禁用待后续版本 | 静态审计 `…/special-inspection/index.vue:325-330` |
| `/hse/assessment-rule` 部分指标 | `pending_data/no_table` 未接入真实扣分链路 | 静态审计 `…/assessment-rule/index.vue:559-574` |
| `views/hse/reports/index.vue` | 已实现报表中心视图但未注册路由（孤儿页），`/hse/reports` 页面不存在 | `e2e-c/REPORT.md` §5；`PC-FRONTEND-INVENTORY.md` §8 |
| `views/hse/overview/index.vue` | 未挂路由孤儿示例页，按钮为演示提示 | 静态审计 |

### 3.2 用户指定 14 个检查范围逐项回答（状态口径）

| # | 检查范围 | 本轮模块状态 | 一句话结论 |
|---:|---|---|---|
| 1 | 安全总览 | M01 **PASS**（主页面只读）；M11 PARTIAL | 主安全总览真实 API/数据一致；驾驶舱/BI/驾驶员风险子页 500 |
| 2 | 隐患管理 | M02 **PASS** | 新增/列表/详情/清理真实闭环；旧台账写旁路 410 保持；完整状态机为上一轮已验收 |
| 3 | 巡检管理 | M03 **PARTIAL** | 列表/查询真实；新建被责任人下拉空阻塞；旧写旁路 410 |
| 4 | 事故管理 | M04 **PASS** | 创建/查询/刷新真实闭环；其余状态操作未测 |
| 5 | 三违管理 | M05 **PARTIAL** | 记录写入到达 PG/列表/详情；分析/考核/候选页 500；POST 状态受 429 干扰 |
| 6 | 培训管理 | M06 **PASS** | 计划/记录创建→PG→刷新可见；考试/证书只读 |
| 7 | 应急管理 | M07 **PARTIAL** | 物资闭环通过；预案创建未完成；演练缺表 |
| 8 | 人员管理 | M08 **PARTIAL** | 列表/员工创建落库；刷新可见性未证实；第二写路径未测 |
| 9 | 组织机构管理 | M09 **PARTIAL** | 组织树/岗位列表真实；部门创建落库后刷新可见性未证实；岗位创建被下拉空阻塞 |
| 10 | 任务和待办 | M10 **API_ONLY** | 后端 todos/tasks 存在且部分 500；PC 无页面、无前端接入 |
| 11 | 统计分析 | M11 **PARTIAL** | 领导看板/事故/考核分析 200；BI/驾驶舱/三违分析 500 |
| 12 | 报表及导出 | M12 **API_ONLY** | 报表接口 200/模板 8 个；报表中心视图未挂路由；规章制度 CSV 导出实测通过 |
| 13 | 系统管理 | M13 **PASS** | 用户/角色创建→PG→刷新可见；审计列表真实；未改内置 admin |
| 14 | 其他实际存在模块 | M14–M21：M16 **PASS**，M15/M14/M17/M18/M19/M20 **PARTIAL**，M21 **UI_ONLY** | 风险/制度核心写入闭环通过；目标职责/现场/保险/台账等多数只读或部分 500；占位页不纳入首发 |
