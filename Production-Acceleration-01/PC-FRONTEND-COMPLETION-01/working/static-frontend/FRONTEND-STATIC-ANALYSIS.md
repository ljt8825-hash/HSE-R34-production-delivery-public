# HSE-PC-FRONTEND-COMPLETION-01 · PC 前端静态完成度审计报告

- 审计时间（本机）: 2027-01-02 20:34:01
- 基线仓库: ljt8825-hash/HSE
- 基线分支: integration/hse-go-live-acceleration-03
- 基线 HEAD: `6a8889649e1d0484aa800010bfd473417ada8596`
- 基线 Tree: `75ae5b66c65ed1cd53a1af283094761b604ee0b4`
- 基线 Parent: `f1517b8996484d9effd83282116a7981562f5d5e`
- 审计对象: `安全看板vben/apps/web-naive/src`（固定基线 worktree，只读分析，未改仓库、未启动服务、未连数据库）
- 数据来源: `evidence/pc-inventory.json`（路由/组件/按钮/API 清单）+ 逐文件静态扫描源码

## 0. 审计口径与方法学局限

### 0.1 判定口径（verdict）

| verdict | 含义（静态推断） |
|---|---|
| `wired` | 组件文件真实导入 `#/api/*` 请求，或经本地共享 composable / 子组件间接引用 `#/api/*`；页面具备真实数据接线（静态层面）。 |
| `ui_only` | 页面可渲染，但文件内未引用任何 `#/api/*`，按钮/交互仅停留在本地状态、路由跳转、提示或静态展示。 |
| `placeholder` | 页面为“未启用/待接入/敬请期待”占位告警页，无 API 调用，无业务数据。 |
| `static_demo` | 页面主体为硬编码示例数组 / Mock 数据 / 演示选项，且未接真实 API。 |
| `missing_file` | 路由登记的组件文件在基线源码中不存在。 |

### 0.2 按钮识别口径

- 按钮清单来自清单文件 `pc-inventory.json` 的 `buttons` 字段（模板内 `@click` 文本与内联表达式抽取，本身为粗粒度）。
- 按钮 handler 分类：`api`=处理函数体内直接引用了已导入的 API 函数；`ui`=已定位处理函数但函数体未直接出现 API 调用（可能经嵌套函数/composable/子组件间接取数，需浏览器复验）；`empty`=清单中 handler 为空（动作可能绑定在子组件/弹出确认框内，静态未解析）；`unknown`=静态未能在文件内定位到处理函数定义。后三类均**不能据此判定为死按钮**。
- 静态分析只能识别“源码中是否存在 API 引用 / 处理函数绑定”，**不能代替浏览器真实交互**：未发起请求、权限拦截、运行时报错、子组件真实行为、接口契约是否对齐，均需在可运行环境中用浏览器/E2E 复验。
- `staticDataHits` 多为表单选项枚举、表格列定义、分类常量等硬编码结构，**不等于**伪造业务数据；是否为演示业务数据已在第 3 节逐条人工标注。
- 否定式注释（“无 mock / 禁 mock / 不展示模拟数据”）不计为 Mock 证据。

## 1. 总览统计

| 判定 | 全量路由数 | 其中 PC |
|---|---|---|
| `placeholder` | 2 | 2 |
| `static_demo` | 3 | 1 |
| `ui_only` | 9 | 1 |
| `wired` | 126 | 100 |

- 路由分桶: PC=104，/mobile=14，/mw=12，/demos=3，框架内核(_core/auth/profile)=7；全量合计 140 条。
- PC 按钮（清单口径）: 可见/登记按钮合计 **763**；静态识别到接 API 的处理函数 **215**；仅 UI/空体 **545**；静态未解析（unknown，需浏览器复验）**3**。
- 说明: `api` 为保守口径（仅统计函数体直接出现的 API 引用）；`ui`/`empty` 不代表未接线——可能经嵌套函数、共享 composable 或子组件取数，须结合浏览器事件/网络面板复验。

## 2. PC 全量路由静态完成度表（104 条）

| # | 路径 | 标题 | 判定 | 组件文件 | API 文件 | API 引用点 | 按钮 总/API/UI·空/未解析 | 标记 |
|---:|---|---|---|---|---|---:|---|---|
| 1 | `/accidents` | 事故管理 | `wired` | `src\views\accidents\index.vue` | hse/accident | 92 | 29/4/25/0 | 静态结构×10 |
| 2 | `/analytics` | 分析页 | `ui_only` | `src\views\dashboard\analytics\index.vue` | — | 0 | 0/0/0/0 |  |
| 3 | `/company/document-parse` | 文档解析 | `wired` | `src\views\company\document-parse\index.vue` | company-ai | 6 | 3/1/2/0 | 静态结构×2 |
| 4 | `/company/excel-analysis` | Excel 数据分析 | `wired` | `src\views\company\excel-analysis\index.vue` | company-ai | 6 | 3/1/2/0 | 静态结构×3 |
| 5 | `/company/inspection-analysis` | 检查数据分析 | `wired` | `src\views\company\inspection-analysis\index.vue` | company-ai | 7 | 2/1/1/0 | 静态结构×9 |
| 6 | `/company/knowledge-qa` | 企业知识问答 | `wired` | `src\views\company\knowledge-qa\index.vue` | company-ai | 5 | 2/1/1/0 | 静态结构×1 |
| 7 | `/company/report-generate` | 报告生成 | `wired` | `src\views\company\report-generate\index.vue` | company-ai | 10 | 6/1/5/0 | 静态结构×2 |
| 8 | `/emergency/drills` | 应急演练 | `wired` | `src\views\emergency\drills\index.vue` | hse/emergency | 39 | 10/3/7/0 | 静态结构×9 |
| 9 | `/emergency/events` | 应急事件 | `wired` | `src\views\emergency\events\index.vue` | hse/emergency | 26 | 9/3/6/0 | 静态结构×4 |
| 10 | `/emergency/materials` | 应急物资 | `wired` | `src\views\emergency\materials\index.vue` | hse/emergency | 22 | 7/1/6/0 | 静态结构×3 |
| 11 | `/emergency/plans` | 应急预案 | `wired` | `src\views\emergency\plans\index.vue` | hse/emergency | 28 | 8/2/6/0 | 静态结构×4 |
| 12 | `/emergency/teams` | 应急队伍 | `wired` | `src\views\emergency\teams\index.vue` | hse/emergency | 25 | 8/3/5/0 | 静态结构×4 |
| 13 | `/hazards/list` | 隐患清单 | `wired` | `src\views\hazards\index.vue` | hse/hazard, hse/goals, hse/employee | 65 | 20/3/17/0 | 静态结构×15 |
| 14 | `/hazards/special-inspection` | 专项检查 | `wired` | `src\views\hazards\special-inspection\index.vue` | request, hse/special-inspection, hse/goals | 17 | 5/2/3/0 | 静态结构×2 |
| 15 | `/hazards/special-inspection/:id` | 专项检查详情 | `wired` | `src\views\hazards\special-inspection\detail.vue` | hse/employee, hse/special-inspection | 16 | 14/4/10/0 | 静态结构×2 |
| 16 | `/hse-advanced/iot` | IoT物联网 | `placeholder` | `src\views\hse\iot\index.vue` | — | 0 | 0/0/0/0 | 占位×4 |
| 17 | `/hse-advanced/risk-profile/:employeeId` | 员工风险画像详情 | `wired` | `src\views\hse\risk-profile-detail\index.vue` | hse/risk-profile-detail | 10 | 4/0/4/0 |  |
| 18 | `/hse-advanced/supply-chain` | 供应链安全 | `placeholder` | `src\views\hse\supply-chain\index.vue` | — | 0 | 0/0/0/0 | 占位×4 |
| 19 | `/hse/alerts` | 告警中心 | `wired` | `src\views\hse\alerts\index.vue` | hse/alerts | 24 | 8/3/5/0 | 静态结构×4 |
| 20 | `/hse/batch-import/tasks` | 导入任务 | `wired` | `src\views\hse\batch-import\index.vue` | hse/batch-import | 34 | 12/6/6/0 | 静态结构×9 |
| 21 | `/hse/employee-import-v2/list` | 批次管理 | `wired` | `src\views\hse\employee-import-v2\index.vue` | hse/employee-import-v2 | 37 | 14/4/10/0 | 静态结构×9 |
| 22 | `/hse/notifications` | 通知中心 | `wired` | `src\views\hse\notifications\index.vue` | hse/notifications | 20 | 8/3/5/0 | 静态结构×5 |
| 23 | `/hse/workflow` | 工作流引擎 | `wired` | `src\views\hse\workflow\index.vue` | hse/workflow | 20 | 6/3/3/0 | 静态结构×5 |
| 24 | `/inspection/plans` | 检查计划 | `wired` | `src\views\inspection\plans\index.vue` | hse/inspectionCenter, hse/employee | 17 | 4/2/2/0 | 静态结构×2 |
| 25 | `/inspection/tasks` | 检查任务 | `wired` | `src\views\inspection\tasks\index.vue` | hse/inspectionCenter, hse/employee | 23 | 6/3/3/0 | Mock×1；静态结构×2 |
| 26 | `/inspection/tasks/detail/:id` | 检查任务详情 | `wired` | `src\views\inspection\tasks\detail.vue` | hse/inspectionCenter, hse/employee | 24 | 11/6/5/0 | 静态结构×5 |
| 27 | `/insurance/other` | 其他保险 | `wired` | `src\views\insurance\other\index.vue` | hse/insurance | 26 | 10/2/8/0 | 静态结构×4 |
| 28 | `/insurance/personnel` | 人员保险 | `wired` | `src\views\insurance\personnel\index.vue` | hse/insurance | 47 | 16/3/13/0 | 静态结构×9；TODO×1 |
| 29 | `/insurance/vehicle` | 车辆保险 | `wired` | `src\views\insurance\vehicle\index.vue` | hse/insurance | 14 | 5/1/4/0 | 静态结构×3 |
| 30 | `/ledger/grid` | 网格长巡查台账 | `wired` | `src\views\ledger\grid\index.vue` | hse/site | 18 | 5/3/2/0 | 占位×1；静态结构×3 |
| 31 | `/ledger/training` | 培训记录 | `wired` | `src\views\ledger\training\index.vue` | hse/training, trainingOcr | 31 | 10/1/9/0 | 静态结构×5 |
| 32 | `/ledger/violation` | 三违台账 | `wired` | `src\views\ledger\violation\index.vue` | hse/site | 4 | 1/0/0/1 | 占位×2；静态结构×1 |
| 33 | `/objectives/assessment` | 责任制及考核 | `wired` | `src\views\objectives\assessment\index.vue` | hse/goals, hse/employee | 19 | 5/1/4/0 | 静态结构×2 |
| 34 | `/objectives/assessment-cycles` | 考核周期 | `wired` | `src\views\hse\assessment-monthly\cycles.vue` | hse/assessment-monthly | 18 | 6/4/2/0 | 占位×1；静态结构×2 |
| 35 | `/objectives/assessment-deduction-review` | 扣分审核 | `wired` | `src\views\hse\assessment-monthly\deduction-review.vue` | hse/assessment-monthly | 23 | 9/3/6/0 | 静态结构×3 |
| 36 | `/objectives/assessment-excel` | Excel导入导出 | `wired` | `src\views\hse\assessment-monthly\excel.vue` | hse/assessment-monthly | 10 | 5/1/4/0 | 静态结构×3 |
| 37 | `/objectives/assessment-freeze` | 结果冻结 | `wired` | `src\views\hse\assessment-monthly\freeze.vue` | hse/assessment-monthly | 14 | 5/2/3/0 | 静态结构×1 |
| 38 | `/objectives/assessment-monthly/mirror/driver-monthly` | 驾驶员-月度考核 | `wired` | `src\views\site\driver\monthly\index.vue` | hse/site, hse/employee-profile | 42 | 9/1/8/0 | 静态结构×5 |
| 39 | `/objectives/assessment-monthly/mirror/grid-ledger` | 网格长巡查台账 | `wired` | `src\views\ledger\grid\index.vue` | hse/site | 18 | 5/3/2/0 | 占位×1；静态结构×3 |
| 40 | `/objectives/assessment-monthly/mirror/grid-mgmt` | 网格长巡查管理 | `wired` | `src\views\site\grid\index.vue` | hse/site, hse/employee | 34 | 6/2/4/0 | Mock×12；静态结构×6；TODO×3 |
| 41 | `/objectives/assessment-monthly/mirror/safety-culture` | 安全文化建设 | `wired` | `src\views\hse\safety-culture\index.vue` | hse/safety-culture | 5 | 12/3/9/0 | 静态结构×12 |
| 42 | `/objectives/assessment-monthly/mirror/training-records` | 培训记录 | `wired` | `src\views\ledger\training\index.vue` | hse/training, trainingOcr | 31 | 10/1/9/0 | 静态结构×5 |
| 43 | `/objectives/assessment-monthly/mirror/transfer-stations` | 转运站管理 | `wired` | `src\views\site\transfer-stations\index.vue` | hse/checkLedger | 35 | 7/2/5/0 | 静态结构×4 |
| 44 | `/objectives/assessment-monthly/mirror/violation-analysis` | 三违分析 | `wired` | `src\views\analysis\violation\index.vue` | hse/sanwei-analysis, hse/assessment-monthly | 37 | 8/4/4/0 | 静态结构×10 |
| 45 | `/objectives/assessment-monthly/mirror/violation-assessment` | 三违管理考核 | `wired` | `src\views\hse\violation-assessment\index.vue` | hse/violation-assessment, hse/assessment-monthly | 13 | 4/0/4/0 | 静态结构×4 |
| 46 | `/objectives/assessment-monthly/mirror/violation-ledger` | 三违台账 | `wired` | `src\views\ledger\violation\index.vue` | hse/site | 4 | 1/0/0/1 | 占位×2；静态结构×1 |
| 47 | `/objectives/assessment-monthly/portal` | 月度考核门户 | `wired` | `src\views\hse\assessment-portal\index.vue` | hse/assessment-monthly, hse/assessment-rule | 10 | 0/0/0/0 | 静态结构×4 |
| 48 | `/objectives/assessment-monthly/workbench` | 考核工作台 | `wired` | `src\views\hse\assessment-monthly\index.vue` | hse/assessment-monthly | 9 | 0/0/0/0 | 静态结构×3 |
| 49 | `/objectives/assessment-rule` | 扣分规则库 | `wired` | `src\views\hse\assessment-rule\index.vue` | hse/assessment-rule | 39 | 31/8/23/0 | 静态结构×12；TODO×1 |
| 50 | `/objectives/assessment-scoring` | 自动评分 | `wired` | `src\views\hse\assessment-monthly\scoring.vue` | hse/assessment-monthly, hse/assessment-rule, hse/violation-assessment | 45 | 6/4/2/0 | 静态结构×7 |
| 51 | `/objectives/assessment-targets` | 考核对象 | `wired` | `src\views\hse\assessment-monthly\targets.vue` | hse/assessment-monthly | 21 | 5/2/3/0 | 静态结构×5 |
| 52 | `/objectives/budget/annual` | 年度预算 | `wired` | `src\views\objectives\budget\annual-budget\index.vue` | — | 0 | 2/0/2/0 | 间接接线 |
| 53 | `/objectives/budget/expenditure` | 安全费用支出 | `wired` | `src\views\objectives\budget\expenditure\index.vue` | hse/goals | 22 | 6/2/4/0 | 静态结构×3 |
| 54 | `/objectives/budget/material-price` | 物资价格库 | `wired` | `src\views\objectives\budget\material-price\index.vue` | — | 0 | 13/0/12/1 | 静态结构×2；间接接线 |
| 55 | `/objectives/budget/monthly-plan` | 月度购买计划 | `wired` | `src\views\objectives\budget\monthly-plan\index.vue` | hse/fileRecords | 22 | 11/3/8/0 | 静态结构×4；间接接线 |
| 56 | `/objectives/committee` | 安全人员及安委会 | `wired` | `src\views\objectives\committee\index.vue` | hse/employee, hse/goals | 27 | 11/3/8/0 | 静态结构×2 |
| 57 | `/objectives/responsibility` | 目标责任书管理 | `wired` | `src\views\objectives\responsibility\index.vue` | hse/goals | 37 | 16/9/7/0 | 静态结构×3 |
| 58 | `/objectives/safety-culture` | 安全文化建设 | `wired` | `src\views\hse\safety-culture\index.vue` | hse/safety-culture | 5 | 12/3/9/0 | 静态结构×12 |
| 59 | `/objectives/target-version` | 目标责任书版本管理 | `wired` | `src\views\objectives\target-version\index.vue` | hse/target-version | 42 | 11/4/7/0 | 静态结构×3 |
| 60 | `/overview/accident-analysis` | 事故分析中心 | `wired` | `src\views\analysis\accident\index.vue` | hse/accident-analysis | 16 | 8/0/8/0 | 静态结构×14 |
| 61 | `/overview/assessment-analysis` | 考核分析中心 | `wired` | `src\views\analysis\assessment\index.vue` | hse/assessment-analysis | 10 | 1/0/1/0 | 占位×1；静态结构×1；间接接线 |
| 62 | `/overview/bi` | BI数据看板 | `wired` | `src\views\hse\bi\index.vue` | hse/bi | 19 | 4/0/4/0 | 静态结构×3 |
| 63 | `/overview/driver-risk-center` | 驾驶员风险中心 | `wired` | `src\views\hse\driver-risk-center\index.vue` | hse/driver-risk-center | 15 | 1/0/1/0 | 静态结构×1；间接接线 |
| 64 | `/overview/executive-cockpit` | 智能分析面板 | `wired` | `src\views\analysis\cockpit\index.vue` | hse/executive-cockpit | 12 | 7/0/7/0 | 静态结构×9 |
| 65 | `/overview/leader-dashboard` | 领导视角看板 | `wired` | `src\views\hse\leader-dashboard\index.vue` | hse/leader-dashboard | 19 | 7/0/7/0 | 静态结构×1 |
| 66 | `/overview/notifications` | 通知中心 | `wired` | `src\views\hse\notifications\index.vue` | hse/notifications | 20 | 8/3/5/0 | 静态结构×5 |
| 67 | `/overview/safety-overview` | 安全总览 | `wired` | `src\views\hse\safety-overview\index.vue` | hse/safety-overview | 1 | 4/0/4/0 | 静态结构×2 |
| 68 | `/personnel/departments` | 组织管理 | `wired` | `src\views\hse\employee\departments.vue` | hse/employee | 40 | 9/2/7/0 | Mock×1；静态结构×7 |
| 69 | `/personnel/employee` | 员工列表 | `wired` | `src\views\hse\employee\index.vue` | hse/employee | 34 | 7/2/5/0 | 静态结构×7 |
| 70 | `/personnel/import` | 花名册导入 | `wired` | `src\views\hse\employee-import-v2\index.vue` | hse/employee-import-v2 | 37 | 14/4/10/0 | 静态结构×9 |
| 71 | `/personnel/over-age` | 超龄人员 | `wired` | `src\views\hse\employee\over-age\index.vue` | hse/employee, hse/insurance | 29 | 9/4/5/0 | 静态结构×10 |
| 72 | `/personnel/positions` | 岗位管理 | `wired` | `src\views\hse\employee\positions.vue` | hse/employee | 18 | 5/1/4/0 | 静态结构×5 |
| 73 | `/personnel/profile` | 员工档案 | `wired` | `src\views\hse\employee-profile\index.vue` | hse/employee-profile, hse/employee | 14 | 5/4/1/0 | 静态结构×3 |
| 74 | `/risk/list` | 风险清单 | `wired` | `src\views\risk-control\index.vue` | risk-control | 32 | 8/2/6/0 | 静态结构×3；间接接线 |
| 75 | `/risk/map` | 风险地图 | `wired` | `src\views\risk-control\map.vue` | hse/risk-map | 18 | 6/1/5/0 | 静态结构×13 |
| 76 | `/site/driver/assessment` | 交通安全档案 | `wired` | `src\views\site\driver\assessment\index.vue` | hse/site, hse/employee, hse/employee-profile | 58 | 18/5/13/0 | 静态结构×21 |
| 77 | `/site/driver/monthly` | 驾驶员月度考核 | `wired` | `src\views\site\driver\monthly\index.vue` | hse/site, hse/employee-profile | 42 | 9/1/8/0 | 静态结构×5 |
| 78 | `/site/driver/violation` | 驾驶员违章记录 | `wired` | `src\views\site\driver\violation\index.vue` | — | 0 | 0/0/0/0 | 间接接线 |
| 79 | `/site/fire-facility` | 消防设施管理 | `wired` | `src\views\site\fire-facility\index.vue` | hse/site, hse/employee | 32 | 11/2/9/0 | 静态结构×5 |
| 80 | `/site/grid/attributed` | 已归属记录 | `wired` | `src\views\site\grid\attributed\index.vue` | hse/grid-attribution | 8 | 4/1/3/0 | 静态结构×2 |
| 81 | `/site/grid/attribution` | 通道B待归属管理 | `wired` | `src\views\site\grid\attribution\index.vue` | hse/employee, hse/grid-attribution | 9 | 4/1/3/0 | 静态结构×3 |
| 82 | `/site/grid/mgmt` | 网格长巡查管理 | `wired` | `src\views\site\grid\index.vue` | hse/site, hse/employee | 34 | 6/2/4/0 | Mock×12；静态结构×6；TODO×3 |
| 83 | `/site/transfer-stations` | 转运站管理 | `wired` | `src\views\site\transfer-stations\index.vue` | hse/checkLedger | 35 | 7/2/5/0 | 静态结构×4 |
| 84 | `/site/vehicle-checks` | 车辆三检 | `wired` | `src\views\site\vehicle-checks\index.vue` | hse/checkLedger | 28 | 7/2/5/0 | 静态结构×2 |
| 85 | `/site/violation/analysis` | 三违分析 | `wired` | `src\views\analysis\violation\index.vue` | hse/sanwei-analysis, hse/assessment-monthly | 37 | 8/4/4/0 | 静态结构×10 |
| 86 | `/site/violation/assessment` | 三违管理考核 | `wired` | `src\views\hse\violation-assessment\index.vue` | hse/violation-assessment, hse/assessment-monthly | 13 | 4/0/4/0 | 静态结构×4 |
| 87 | `/site/violation/candidates` | 三违候选管理 | `wired` | `src\views\site\violation\candidates\index.vue` | hse/grid-violation-candidates | 20 | 7/3/4/0 | 静态结构×4 |
| 88 | `/site/violation/records` | 三违记录管理 | `wired` | `src\views\site\violation\index.vue` | hse/violations, hse/employee | 57 | 15/5/10/0 | 静态结构×14；TODO×1 |
| 89 | `/standards/clauses` | 标准条款库 | `wired` | `src\views\hse\standard\clauses\index.vue` | hse/standard | 25 | 6/1/5/0 | 静态结构×4 |
| 90 | `/standards/library` | 文件库 | `wired` | `src\views\hse\documents\library\index.vue` | hse/documents | 36 | 11/3/8/0 | 占位×1；静态结构×7 |
| 91 | `/standards/regulations` | 规章制度 | `wired` | `src\views\regulations\index.vue` | hse/regulations | 34 | 10/2/8/0 | 静态结构×6 |
| 92 | `/standards/relation` | 条款资料关联 | `wired` | `src\views\hse\standard\relation\index.vue` | hse/standard, hse/standard-relation, hse/documents | 25 | 5/3/2/0 | 静态结构×4 |
| 93 | `/standards/review` | 文件审核 | `wired` | `src\views\hse\documents\review\index.vue` | hse/documents | 16 | 6/3/3/0 | 静态结构×2 |
| 94 | `/standards/suggestions` | 匹配建议 | `wired` | `src\views\hse\standard\relation\suggestions.vue` | hse/standard-relation | 15 | 6/2/4/0 | 静态结构×2 |
| 95 | `/system/audit` | 审计日志 | `wired` | `src\views\security\audit\index.vue` | hse/audit | 10 | 2/0/2/0 | 静态结构×4 |
| 96 | `/system/roles` | 角色管理 | `wired` | `src\views\system\roles\index.vue` | hse/system | 23 | 9/4/5/0 | 静态结构×4 |
| 97 | `/system/users` | 用户管理 | `wired` | `src\views\system\users\index.vue` | hse/system | 21 | 10/3/7/0 | 静态结构×4 |
| 98 | `/training/assessments` | 考核管理 | `wired` | `src\views\training\requirements\index.vue` | hse/training | 15 | 5/1/4/0 | 静态结构×3 |
| 99 | `/training/certificates` | 证书管理 | `wired` | `src\views\training\certificates\index.vue` | hse/training | 42 | 8/1/7/0 | 静态结构×9 |
| 100 | `/training/comprehensive` | 综合考核 | `wired` | `src\views\training\stats\index.vue` | hse/training | 2 | 0/0/0/0 | 静态结构×1 |
| 101 | `/training/exam-results` | 考试结果 | `wired` | `src\views\training\exam-results\index.vue` | hse/training, hse/training-assessment | 28 | 5/2/3/0 | 静态结构×4 |
| 102 | `/training/plans` | 培训计划 | `wired` | `src\views\training\plans\index.vue` | hse/training, hse/employee | 37 | 9/2/7/0 | 静态结构×6 |
| 103 | `/training/records-manage` | 培训记录管理 | `wired` | `src\views\training\records-manage\index.vue` | hse/training, hse/training-assessment | 43 | 6/2/4/0 | 静态结构×6 |
| 104 | `/workspace` | 工作台 | `static_demo` | `src\views\dashboard\workspace\index.vue` | — | 0 | 0/0/0/0 | 静态结构×1 |

## 3. UI_ONLY / 占位 / Mock / 假按钮 / 演示数据候选清单（附文件:行号）

### 3.1 占位页（未启用 / 待接入，无业务数据）

| 路径 | 标题 | 文件 | 证据（行号:内容） |
|---|---|---|---|
| `/hse-advanced/iot` | IoT物联网 | `src\views\hse\iot\index.vue` | 3: * IoT物联网（未启用）；<br>16: description="模块未启用：当前无已确认数据源，不展示模拟业务数据"；<br>19: <NAlert type="warning" title="IoT 物联网模块尚未启用">；<br>20: 本模块暂未接入已确认的物联网数据源与正式接口。页面不展示设备数量、在线率、告警数等模拟统计，待业务确认数据源与接口后另行排期。 |
| `/hse-advanced/supply-chain` | 供应链安全 | `src\views\hse\supply-chain\index.vue` | 3: * 供应链安全（未启用）；<br>16: description="模块未启用：当前无已确认数据源，不展示模拟业务数据"；<br>19: <NAlert type="warning" title="供应链安全模块尚未启用">；<br>20: 本模块暂未接入已确认的供应商主数据、安全评估接口与审批流程。页面不展示供应商数、合格率、风险供应商等模拟统计，待业务确认规则与数据源后另行排期。 |

### 3.2 仅页面骨架 / 无真实 API 接线（UI_ONLY）

| 路径 | 标题 | 文件 | 说明 |
|---|---|---|---|
| `/analytics` | 分析页 | `src\views\dashboard\analytics\index.vue` | 文件内未引用 `#/api/*`，属框架自带示例/静态展示页，需浏览器复验。 |

### 3.3 硬编码示例 / Mock 数据 / 演示面板（含接 API 页面内的局部演示子面板）

| 路径 | 文件 | 类型 | 证据（行号:内容） |
|---|---|---|---|
| `/workspace` | `src\views\dashboard\workspace\index.vue` | 静态示例待办 | 第128行 `const todoItems = ref<WorkbenchTodoItem[]>([...])` 硬编码待办；第259行渲染 `<WorkbenchTodo :items="todoItems" title="待办事项" />`，无 API 拉取。 |
| `/site/grid/mgmt`（及镜像 `/objectives/assessment-monthly/mirror/grid-mgmt`） | `src\views\site\grid\index.vue` | 局部 Mock 演示面板 | 第8-9行注释“三违记录…数据源为 mock（演示 UI）…不请求 GET /violations/by-grid（未实现 TODO）”；第500行起 mock 区块；第526-528行 `getMockViolations` 与 mock 数据池；第576/580/584行写入 `violationList`；第833-837行抽屉标题“演示数据 / 示例数据（未入库）”。其余网格管理主体仍接真实 API。 |

### 3.4 未实现 / 仅提示的按钮（“开发中 / 演示 / 未接入真实流程”）

| 路径 | 文件:行号 | 按钮/动作 | 证据 |
|---|---|---|---|
| `/overview/assessment-analysis` | `views/analysis/assessment/index.vue:83` | 导出报告 | `message.info` 提示“报告导出功能开发中”；导出动作未接真实文件/接口。 |
| `/standards/library`（文件库，隐藏路由） | `views/hse/documents/library/index.vue:298` | AI 分析 | `handleAiAnalysis` → `message.info(...（功能开发中）)`。 |
| `/hazards/special-inspection` | `views/hazards/special-inspection/index.vue:325-330` | 下载模板 / 导入 / 导出 | 注释“未实现操作明确标记禁用（导入/导出/下载模板待后续版本）”，`downloadTemplate/import/export` 置 `disabled: true`。 |
| `/hse/assessment-rule` | `views/hse/assessment-rule/index.vue:559-574` | 未接入指标的自动扣分 | `PENDING_HINT` 提示“暂不会自动扣分”；`pending_data/no_table` 状态为来源待完善/表待建设，相关指标未接入真实扣分链路（页面其余规则 CRUD 已接线）。 |
| （孤儿示例页，未挂路由） | `views/hse/overview/index.vue:60-71,274` | 下载模板/导入/导出/新增 | 离散 message 演示动作，注释“仅用于演示动作状态，非真实业务数据”，按钮均为“演示，未接入真实…”提示；该组件不在 `pc-inventory.json` 路由表内。 |

### 3.5 框架自带示例 / 演示页（非业务模块，不计入业务完成度）

- `/analytics`（`views/dashboard/analytics/index.vue`）: Vben 自带分析页，图表子组件均为本地示例，无 `#/api`。
- `/workspace`（`views/dashboard/workspace/index.vue`）: Vben 自带工作台，待办/项目为硬编码示例（见 3.3）。
- `/demos/naive`、`/demos/table`、`/demos/form`: 框架演示页（`/demos/form` 仅调用菜单示例 API 做表单演示）。
- `_core` 内核: `/auth/login`（含 `MOCK_USER_OPTIONS` 演示账号选项，`views/_core/authentication/login.vue:16`）、验证码/二维码/忘记密码/注册、`/profile` 均为框架外壳，业务登录以 `#/api/core/auth` 为准；这些不属于 14 类业务模块。

## 4. 用户点名 14 类模块 × PC 路由覆盖对照

| # | 用户模块 | PC 菜单/路由 | 覆盖结论 | 对应路由（节选） |
|---:|---|---|---|---|
| 1 | 安全总览 / 看板 | 有 PC 页面 | 已覆盖（含总览、领导看板、BI、驾驶风险中心等） | /overview/safety-overview；/overview/leader-dashboard；/overview/bi；/overview/executive-cockpit(隐藏)；/overview/driver-risk-center；/overview/accident-analysis |
| 2 | 隐患管理 | 有 PC 页面 | 已覆盖（清单 + 专项检查 + 详情） | /hazards/list；/hazards/special-inspection；/hazards/special-inspection/:id(隐藏) |
| 3 | 巡检管理（检查任务/计划/网格巡查） | 有 PC 页面 | 已覆盖（检查任务/计划 + 网格巡查管理/归属/台账） | /inspection/tasks；/inspection/plans；/inspection/tasks/detail/:id(隐藏)；/site/grid/mgmt；/site/grid/attribution；/site/grid/attributed；/ledger/grid |
| 4 | 事故管理 | 有 PC 页面 | 已覆盖（事故台账 + 事故分析中心） | /accidents；/overview/accident-analysis |
| 5 | 三违管理 | 有 PC 页面 | 已覆盖（候选/记录/分析/考核/台账）；注意网格页三违记录抽屉为本地 Mock（见 3.3） | /site/violation/candidates；/site/violation/records；/site/violation/analysis；/site/violation/assessment；/ledger/violation |
| 6 | 培训管理 | 有 PC 页面 | 已覆盖（计划/记录/考试结果/证书/考核/台账）；部分考核子页隐藏 | /training/plans；/training/records-manage；/training/exam-results；/training/certificates；/training/assessments(隐藏)；/training/comprehensive(隐藏)；/ledger/training |
| 7 | 应急管理 | 有 PC 页面 | 已覆盖（预案/演练/物资/队伍/事件）；事件页隐藏 | /emergency/plans；/emergency/drills；/emergency/materials；/emergency/teams；/emergency/events(隐藏) |
| 8 | 人员管理 | 有 PC 页面 | 已覆盖（员工/档案/花名册导入/超龄人员） | /personnel/employee；/personnel/profile；/personnel/import；/personnel/over-age |
| 9 | 组织机构管理 | 有 PC 页面 | 已覆盖（组织/部门、岗位） | /personnel/departments；/personnel/positions |
| 10 | 任务和待办 | **无独立 PC 菜单/路由** | **缺失（PC 侧）**：无“待办中心/我的任务”业务页面。`/workspace` 待办为框架硬编码示例；`/inspection/tasks` 是检查任务业务页；`/mw/task`、`/mobile/*` 为移动原型，不计 PC。 | —（无对应 PC 业务路由） |
| 11 | 统计分析 | 有 PC 页面 | 已覆盖（三违/事故/考核/指标/驾驶风险等分析看板） | /site/violation/analysis；/overview/accident-analysis；/overview/assessment-analysis；/overview/executive-cockpit；/overview/bi；/objectives/assessment-scoring |
| 12 | 报表及导出 | **无独立“报表中心/导出报表”PC 菜单** | **部分缺失**：无通用报表台账/报表中心页面；导出动作分散在各 CRUD 页内（列表/明细按钮），`/company/report-generate` 为 AI 报告生成，`/objectives/assessment-excel` 为隐藏的 Excel 导入导出；部分导出按钮仍为“开发中/演示”（见 3.4）。 | （无独立报表路由；导出散见各业务页） |
| 13 | 系统管理 | 有 PC 页面 | 已覆盖（用户/角色/审计日志；制度标准另立模块） | /system/users；/system/roles；/system/audit；/standards/regulations；/standards/library(隐藏)；/standards/review(隐藏) |
| 14 | 其他实际存在模块 | 有 PC 页面 | 已存在：保险(人员/车辆/其他)、目标责任书与考核、风险分级管控(清单/地图)、站点(消防设施/转运站/车辆三检/驾驶员)、标准条款库、企业 AI 助手、通知/告警中心、文档库、安全文化、费用预算等 | /insurance/*；/objectives/*；/risk/list；/risk/map；/site/fire-facility；/site/transfer-stations；/site/vehicle-checks；/site/driver/*；/standards/*；/company/*；/hse/alerts；/hse/notifications |

### 4.1 缺失/仅原型/仅后端侧提示

- **任务和待办（PC）**: 无独立业务菜单与路由；现有待办仅 `/workspace` 硬编码示例，真实待办/任务中心在 PC 侧未落地。
- **报表及导出（PC）**: 无独立报表中心/报表台账路由；未见通用报表配置/批量导出菜单；导出为各页面内联按钮，且个别按钮标注“开发中/演示未接入”。
- **移动/隐藏原型**: `/mobile/*`（14 条）、`/mw/*`（12 条）为移动端/WPS 原型，按任务要求排除出 PC 完成度统计，仅在此注明存在；其中 `/mw/rectify`、`/mw/review`、`/mw/task` 经 `record-list.vue` 子组件间接接 `#/api/mw`，`/mobile/me` 仅退出登录，`/mobile/inspection/start|capture|issue` 等静态程度需在移动端另行复验。
- **后端接口未全部上 PC**: 清单含后端路由 505 条（含 `/api/admin/outbox/*` 等运维管理接口），并非都有对应 PC 菜单；本报告仅对前端静态可见性负责，后端接口→页面的逐一映射不在本次静态审计范围。

## 5. 产物路径与复核建议

- 结构化结果: `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-frontend\\frontend-static-analysis.json`
- 本报告: `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-frontend\\FRONTEND-STATIC-ANALYSIS.md`
- 分析脚本（只读扫描）: `working\\static-frontend\\analyze.ps1`；报告生成脚本: `working\\static-frontend\\build-report.ps1`

### 5.1 静态分析不能替代的复验项

1. 每个 `wired` 页面需在可运行环境登录后，逐条复验查询/筛选/分页/刷新/新增/编辑/删除/导出是否真实发起请求并落库。
2. `unknown` 按钮（静态未解析）需结合浏览器事件面板与网络面板确认是否真实接线，不得据本报告判为死按钮。
3. 权限码/行级数据范围、空库装配、并发防重、导入导出真实文件链路需在 E2E/接口层复验。
4. 3.3/3.4 标注的 Mock、演示面板、开发中按钮，需产品确认是否在首发范围内下线或替换为真实接口。


