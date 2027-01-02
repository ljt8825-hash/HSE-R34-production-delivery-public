# PC-BROWSER-E2E-REPORT — PC 全量浏览器冒烟 + 核心模块真实交互验收

- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`
- **基线**：`ljt8825-hash/HSE` / `integration/hse-go-live-acceleration-03` / HEAD `6a8889649e1d0484aa800010bfd473417ada8596` / Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4` / Parent `f1517b8996484d9effd83282116a7981562f5d5e`
- **环境（本机隔离，非生产）**：Vite `http://127.0.0.1:5299`（从固定基线 worktree 启动）；Express `http://127.0.0.1:5800`；PostgreSQL `127.0.0.1:55437`，隔离库 `test_pcfe_01`（由官方 bootstrap 模板 `test_recheck_d_fresh` 克隆，本轮新建；测试后 DROP）。
- **测试账号**：`pcfe20270102a_admin`（admin，本轮在隔离库自建；为验证依赖员工绑定的接口，绑定种子员工 20001，随后 `grid-records` 由 403 转为 200）。
- **浏览器**：Google Chrome（headless，Playwright Core 1.61.1），视口 1440×900，真实 UI 登录（含滑块验证），真实页面点击/填写。
- **原始证据**：全量冒烟 `evidence/pc-browser-smoke.json`（102 路由逐条）、补测 `evidence/pc-browser-smoke-recheck.json`；日志 `logs/pc-browser-smoke.log`、`logs/pc-browser-smoke-recheck.log`、`logs/express-5800.err.log`；截图 `screenshots/smoke/`（102 张 JPEG）+ 各模块 `working/e2e-{a,b,c}/screenshots/`。

## 1. 本轮实测结论摘要

1. **PC 静态路由全部可打开**：102 条无参数 PC 路由逐条真实登录后访问，0 条导航失败、0 条被踢回登录、0 条空白无 API；另有 3 条带参数详情路由需业务 ID，本轮未做独立冒烟（见 §5）。
2. **但“能打开”不等于“能交互/数据正确”**：原样冒烟有 17 条路由出现真实接口 ≥400，其中 7 条为本轮测试前置/并发限流造成（4 条 `grid-records` 403 因测试账号未绑定员工，绑定后补测 200；3 条 `/api/user/info` 429 并发限流，复测 200），**其余 10 条为真实 500**（见 §3）。另有 3 条预算页面渲染时抛出 JS 运行时异常（Object），页面可见但交互健壮性存疑。
3. **核心模块真实写入闭环**（浏览器填写/点击→真实 API→隔离 PG 行→刷新可见→清理）：
   - 通过：隐患、事故、培训计划/培训记录、系统用户、系统角色、规章制度、风险清单。
   - 部分完成：三违记录（到达 PG 与列表/详情，但并发 429 下未干净捕获 POST 200 状态）、应急物资（通过）与应急预案（未完成）、员工（PG 落库但刷新可见性未取得证据）、部门（PG 落库但刷新可见性未取得证据）。
   - 被阻塞/未驱动：巡检计划/任务（必填责任人下拉空）、岗位（所属部门下拉无数据）。
4. **未发现可用性通过但数据伪造**：本轮每条 PASS 都以隔离 PG 实际行和刷新为证；没有用 API-only、单元测试或静态页面代替浏览器交互。
5. **未做全模块全部按钮**：全量 102 页冒烟覆盖页面/真实加载接口/按钮静态存在；逐按钮、逐状态流转（编辑/删除/退回/关闭/复查/导出）只有部分模块实测，未测项在 `PC-MODULE-STATUS.md` 明确标 NOT_RUN/PARTIAL。

## 2. 全量冒烟结果（102 条 PC 静态路由）

| 指标 | 数值 |
|---|---:|
| 访问路由 | 102 |
| 成功打开（无导航错误/未跳登录/非空白） | 102 |
| 初始含 API ≥400 的路由 | 17 |
| 其中经补测证明为测试前置/限流（403 未绑定 4 + 429 并发 3） | 7 |
| 真实 API 500 路由（最终仍失败） | 10 |
| API 200 但渲染时抛出 JS 运行时异常（Object） | 3 |
| 最终干净路由（无 4xx/5xx、无 pageerror） | 89 |

> 429 说明：多个验收 worker 共用同一出口 IP，触发 `/api` 限流（500/15min 与 `/api/user/info` 429）；这属于本轮测试并发前置，不计为产品缺陷。补测采用单会话、间隔 2.5 秒并遇 429 等 20 秒重试。

## 3. 真实失败/降级路由清单

| 路由 | 页面标题 | 失败接口（method status path） | 根因（服务端日志证据） | 分级 |
|---|---|---|---|---|
| `/overview/bi` | BI 分析 | GET 500 /api/hse/bi/overview、/bi/trend、/bi/map?type=emergencies | 隔离库 Schema 缺表/列（`emergency_drills`、`driver_monthly`、`date ~~ unknown` 等） | P1 |
| `/overview/executive-cockpit` | 领导驾驶舱 | GET 500 /api/hse/executive-cockpit/overview、major-risk-warning、management-performance、risk-trend、indicator-completion | 缺表/列：`hse_assessment_model_version`、`objective_contract_version` 等 | P1 |
| `/overview/driver-risk-center` | 驾驶员风险中心 | GET 500 /drivers、/overview | `driver_monthly` / `roster_department` / `d.org_unit_id` 等缺表缺列 | P1 |
| `/site/violation/candidates` | 三违候选 | GET 500 /api/grid-violation-candidates | `grid_violation_candidates` 表不存在 | P1 |
| `/site/violation/analysis` | 三违分析 | GET 500 /api/hse/sanwei-analysis/list | `hse_sanwei_score_monthly.is_deleted` 列不存在 | P1 |
| `/site/violation/assessment` | 三违考核 | GET 500 /api/hse/violation-assessment/list | `violation_records.town` 列不存在 | P1 |
| `/objectives/safety-culture（含 mirror）` | 安全文化建设 | GET 500 /api/hse/safety-culture/list | `hse_safety_culture_monthly.is_deleted` 列不存在 | P1 |
| `/objectives/assessment-scoring（含 mirror）` | 月度考核评分 | GET 500 /api/hse/violation-assessment/list | `violation_records.town` 列不存在 | P1 |
| `/objectives/assessment-monthly/mirror/violation-analysis` | 三违分析镜像 | GET 500 /api/hse/sanwei-analysis/list | 同上 `hse_sanwei_score_monthly.is_deleted` | P1 |
| `/objectives/assessment-monthly/mirror/safety-culture` | 安全文化镜像 | GET 500 /api/hse/safety-culture/list | 同上 `hse_safety_culture_monthly.is_deleted` | P1 |
| `/objectives/budget/material-price` | 物资价格库 | API 200 但 pageerror（Object） | 空数据下渲染/响应消费存在未捕获异常（截图页面仍显示分类与空态） | P2 |
| `/objectives/budget/annual` | 年度预算 | API 200 但 pageerror（Object）；仅观测到 material-price 请求 | 同上；且自有预算列表/统计接口未命中，需确认是否漏接 | P2 |
| `/objectives/budget/monthly-plan` | 月度购买计划 | API 200 但 pageerror（Object） | 同上 | P2 |

> 另有服务端日志确认、但在本轮页面冒烟中未直接触发或页面可降级的缺表缺列（来自应急/消防/驾驶员写入或初始化）：`emergency_drills`、`hse_material_price`、`fire_equipment`、`hse_assessment_category_limit`、`driver_violation`、`driver_three_violation`、`driver_assessment`、`driver_monthly`、`objective_contract_version`、`hse_assessment_model_version`、`employee.id_card`、`rlc.color_code`、`t.expiry_status`、`emp.id_card`、`commercial_end`、`annual_plan_total`、`system_settings` 等；详见 `PC-P0-P1-DEFECTS.md`。

## 4. 核心模块真实交互 E2E（浏览器操作→API→Express→Service→隔离 PG→刷新/清理）

### 4.1 汇总矩阵

| 模块 | 子页面/操作 | 浏览器真实操作 | API 证据 | PG 表/行 | 刷新可见 | 清理后本前缀残留 | 本轮状态 | 责任 worker 证据 |
|---|---|---|---|---|---|---|---|---|
| 隐患管理 | `/hazards/list` 新增+查询+刷新+详情 | 填写隐患类型/风险等级/位置/检查时间/描述/整改措施并保存 | `POST /api/hazards` 200 code=0 | `public.hazards` 1 行 | 是（按描述查询命中） | 0（DB 兜底删本前缀） | PASS | `working/e2e-a/REPORT.md` |
| 巡检-检查计划 | `/inspection/plans` 列表/新建 | 打开新建表单；必填责任人下拉无选项，未提交 | `GET`/统计/列表 200；写未触发 | `inspection_plan` 0 | — | 0 | PARTIAL | `e2e-a/REPORT.md` §2 |
| 巡检-检查任务 | `/inspection/tasks` 列表/新建 | 打开新建表单；负责人下拉无选项，未提交 | 列表/统计 200；写未触发 | `inspection_task` 0 | — | 0 | PARTIAL | `e2e-a/REPORT.md` §3 |
| 事故管理 | `/accidents` 新增+查询+刷新 | 填写事故标题/时间/当事人/描述并保存 | `POST /api/accidents` 200 code=0 | `public.accidents` 1 行 | 是 | 0 | PASS | `e2e-a/REPORT.md` §4 |
| 三违记录 | `/site/violation/records` 新增+列表+详情抽屉 | 填写类型/等级/来源/日期/描述并保存 | POST 到达后端并落库；并发 429 干扰未干净捕获 200 响应 | `public.violation_records` 1 行 | 是 | 0（DB 兜底删本前缀） | PARTIAL | `e2e-a/REPORT.md` §5 |
| 培训计划/记录 | `/training/plans`、`/training/records-manage` 新增+刷新 | 填写并保存计划与记录 | `POST /api/training/plans` 200；`POST /api/training/records` 200 | `training_plans`、`training_records` 各 1 行 | 是 | 0（DB 按前缀硬删除） | PASS | `e2e-b/REPORT.md` |
| 培训考试/证书 | `/training/exam-results`、`/training/certificates` 列表查询 | 真实打开/查询/筛选，未写入 | `GET /api/training-assessment/exam-results`、`GET /api/training/records` 200 | `assessment_records`、`certificates` | 列表真实渲染 | — | PARTIAL（只读） | `e2e-b/REPORT.md` |
| 应急-物资 | `/emergency/materials` 新增+刷新+删除 | 填写物资并保存 | `POST /api/emergency/materials` 200 | `emergency_materials` 1 行 | 是 | 0（UI 软删 + DB 硬删） | PASS（子项） | `e2e-b/REPORT.md` |
| 应急-预案 | `/emergency/plans` 列表/新建 | 打开创建弹窗；未成功持久化 | 未取得 POST 2xx | 0 行 | — | 0 | BLOCKED（子项） | `e2e-b/result.json` |
| 人员管理 | `/personnel/employee` 新增；profile/import/over-age 只读 | 填写员工并保存 | `POST /api/hse/employee/employees` 200 | `employee` 1 行(id 20005) | 否（等待窗口内列表未显示） | 0 | PARTIAL | `e2e-b/REPORT.md` |
| 组织机构 | `/personnel/departments` 新增；`/positions` 查询/新增 | 新建根部门；岗位部门下拉无数据无法提交 | `POST /api/hse/employee/departments` 200 | `department` 1 行 | 否（组织树等待窗口未显示新节点） | 0 | PARTIAL | `e2e-b/REPORT.md` |
| 系统-用户/角色 | `/system/users`、`/system/roles` 新增+刷新 | 填写用户、角色并保存 | `POST /api/core/users` 201；`POST /api/core/roles` 200 | `users` 1 行、`roles` 1 行 | 是 | 0 | PASS | `e2e-b/REPORT.md` |
| 系统-审计 | `/system/audit` 列表 | 真实打开/查询 | `GET /api/hse/audit/logs` 200 | `sys_operation_log` 10 行 | 是（含本轮 create 记录） | 审计流水保留至隔离库 DROP | PASS（只读） | `e2e-b/REPORT.md` |
| 安全总览 | `/overview/safety-overview` 只读+刷新 | 真实打开/刷新 | `GET /api/hse/safety-overview/summary?year=2027` 200 | `public.hazards` 统计对照（0） | 一致 | — | PASS（只读） | `e2e-c/REPORT.md` §2 |
| 统计分析 | `/overview/leader-dashboard`、accident-analysis、assessment-analysis | 真实打开/刷新；空库渲染 | 真实 API 200（leader centers/accident overview/...） | `accidents`/`hse_org_unit` 等 | 是 | — | PASS（只读） | `e2e-c/REPORT.md` §3 |
| 统计分析 | `/overview/bi`、`/overview/executive-cockpit`、`/site/violation/analysis` | 真实打开/刷新 | 部分 500（见 §3） | — | 部分失败 | — | PARTIAL | `e2e-c/REPORT.md` §3 |
| 规章制度 | `/standards/regulations` 新增+查询+筛选+导出+删除 | 填写保存；搜索 `PCFEC`；点击导出下载 CSV | `POST /api/regulations` 200；`GET ...keyword=PCFEC` 200；`DELETE /api/regulations/1` 200 | `regulations` 1 行 | 是 | 0（活动，软删行随隔离库 DROP） | PASS | `e2e-c/REPORT.md` §4 |
| 风险清单 | `/risk/list` 新增+搜索+刷新+删除 | 填写保存；列表搜索命中 | `POST /api/risk-control` 200；`DELETE /api/risk-control/1` 200 | `risk_sources` 1 行 | 是 | 0（活动，软删行随隔离库 DROP） | PASS | `e2e-c/REPORT.md` §4 |
| 其他关联页 | 转运站、责任书、保险、培训台账、工作流、消防、驾驶员、网格等 20+ 页 | 真实打开/列表查询；写入未驱动 | 主要列表 API 200（部分 500 已单列） | 对应各表 | 列表真实 | — | PARTIAL | `e2e-c/REPORT.md` §4 |
| 任务和待办 | 无 PC 页面 | 无入口可点；`/workspace` 待办是硬编码示例 | 后端 `/api/hse/todos`、`/tasks` 200；`/tasks/pending|overdue|inspection` 500 | — | — | — | API_ONLY | `e2e-c/REPORT.md` §5 |
| 报表中心 | 无注册路由；`views/hse/reports/index.vue` 未挂路由 | 直访 `/hse/reports` 显示“页面不存在” | 后端 `/api/hse/report/v2/*` 200；`/api/hse/reports` 404 | — | — | — | API_ONLY（视图孤立） | `e2e-c/REPORT.md` §5 |

### 4.2 测试数据与清理

- 唯一 RUN_ID：`PCFEA_20270102`（A）、`PCFEB_20270102`（B）、`PCFEC_20270102`（C）。所有写入均用此前缀。
- 各 worker 收尾计数：A 各表本前缀 0；B 目标表 `prefixActive=0`，基线 total 恢复为 department=1 / position=22 / employee=5 / users=10 / roles=3；C 活动残留 0（软删行与 version/event/audit 快照仍存在）。
- 全库前缀扫描：`evidence/test-data-residual.json`（清理后仍有软删/版本/事件/审计/登录尝试等 204 条命中，分布在 8 张表），因此最终通过 **DROP 本轮新建隔离库 `test_pcfe_01`** 达成全库无残留；见 `evidence/DB-CLEANUP.md`。

## 5. 未运行 / 未覆盖（NOT_RUN）

- 3 条带参数详情路由：`/hse-advanced/risk-profile/:employeeId`、`/hazards/special-inspection/:id`、`/inspection/tasks/detail/:id` 未做独立浏览器冒烟（需先有真实 ID 的业务列表进入；巡检详情因写阻塞未生成任务）。
- 全模块逐按钮/逐状态操作（编辑、删除、审核、退回、整改、关闭、导出）未逐一验证；仅执行了上表列出的操作。
- 非管理员角色（production/township_manager/grid_inspector/viewer 等）的真实登录、菜单可见性、API 403 与行级数据范围拒绝：**NOT_VERIFIED/NOT_RUN**；本轮只有 admin 账号实际登录，权限结论仅来自“未登录重定向”与源码静态线索。
- 生产库、生产部署、生产迁移、生产重启/切流/回滚：NOT_RUN（明确禁止）。
- 浏览器真实导出：仅规章制度 CSV 实测（130 字节、非空），其余页面导出按钮未逐一实测。

## 6. 全量冒烟逐路由明细（102 条，按模块）

> “初始”列是首轮冒烟观测；“最终”列已结合补测修正 403/429 测试前置并标注真实 500/JS 异常。rows=页面可识别表格行数（非 Naive 卡片表格可能为 0）；按钮=可见按钮标签数；API=路径以 `/api/` 开头的真实后端请求数（已剔除 `/src/api/*.ts` 模块请求）。

### CompanyKnowledgeQa（企业知识问答）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/company/knowledge-qa` | 企业知识问答 - Vben Admin | 1(0) | OK | 3 | 0 | 337 |  | `screenshots/smoke/001-company_knowledge_qa.jpg` |

### CompanyExcelAnalysis（Excel 数据分析）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/company/excel-analysis` | Excel 数据分析 - Vben Admin | 1(0) | OK | 4 | 0 | 392 |  | `screenshots/smoke/002-company_excel_analysis.jpg` |

### CompanyDocumentParse（文档解析）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/company/document-parse` | 文档解析 - Vben Admin | 1(0) | OK | 4 | 0 | 428 |  | `screenshots/smoke/003-company_document_parse.jpg` |

### CompanyInspectionAnalysis（检查数据分析）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/company/inspection-analysis` | 检查数据分析 - Vben Admin | 1(0) | OK | 3 | 0 | 504 | 无数据 | `screenshots/smoke/004-company_inspection_analysis.jpg` |

### CompanyReportGenerate（报告生成）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/company/report-generate` | 报告生成 - Vben Admin | 1(0) | OK | 3 | 0 | 805 |  | `screenshots/smoke/005-company_report_generate.jpg` |

### Dashboard（概览）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/analytics` | 分析页 - Vben Admin | 1(0) | OK | 3 | 0 | 292 |  | `screenshots/smoke/006-analytics.jpg` |
| `/workspace` | 工作台 - Vben Admin | 1(0) | OK | 1 | 0 | 1027 |  | `screenshots/smoke/007-workspace.jpg` |

### HseEmergency（应急管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/emergency/plans` | 应急预案 - Vben Admin | 3(0) | OK | 15 | 0 | 371 | 暂无数据/无数据 | `screenshots/smoke/008-emergency_plans.jpg` |
| `/emergency/drills` | 应急演练 - Vben Admin | 4(0) | OK | 15 | 0 | 406 | 暂无数据/无数据 | `screenshots/smoke/009-emergency_drills.jpg` |
| `/emergency/materials` | 应急物资 - Vben Admin | 3(0) | OK | 13 | 0 | 362 | 暂无数据/无数据 | `screenshots/smoke/010-emergency_materials.jpg` |
| `/emergency/teams` | 应急队伍 - Vben Admin | 3(0) | OK | 14 | 0 | 375 | 暂无数据/无数据 | `screenshots/smoke/011-emergency_teams.jpg` |
| `/emergency/events` | 应急事件 - Vben Admin | 3(0) | OK | 13 | 0 | 357 | 暂无数据/无数据 | `screenshots/smoke/012-emergency_events.jpg` |

### Accidents（事故管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/accidents` | 事故管理 - Vben Admin | 5(0) | OK | 16 | 0 | 471 | 暂无数据/无数据 | `screenshots/smoke/013-accidents.jpg` |

### HseAdvanced（高级分析）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse-advanced/iot` | IoT物联网 - Vben Admin | 1(0) | OK | 1 | 0 | 328 |  | `screenshots/smoke/014-hse_advanced_iot.jpg` |
| `/hse-advanced/supply-chain` | 供应链安全 - Vben Admin | 1(0) | OK | 1 | 0 | 339 |  | `screenshots/smoke/015-hse_advanced_supply_chain.jpg` |

### HseWorkflow（工作流引擎）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse/workflow` | 工作流引擎 - Vben Admin | 2(0) | OK | 10 | 0 | 348 | 暂无数据/无数据 | `screenshots/smoke/016-hse_workflow.jpg` |

### HseEmployeeImportV2（员工花名册导入）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse/employee-import-v2/list` | 批次管理 - Vben Admin | 2(0) | OK | 14 | 0 | 377 | 暂无数据/无数据 | `screenshots/smoke/017-hse_employee_import_v2_list.jpg` |

### HseBatchImport（批量导入）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse/batch-import/tasks` | 导入任务 - Vben Admin | 2(0) | OK | 12 | 0 | 398 | 暂无数据/无数据 | `screenshots/smoke/018-hse_batch_import_tasks.jpg` |

### HseAlerts（告警中心）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse/alerts` | 告警中心 - Vben Admin | 3(0) | OK | 12 | 0 | 380 | 暂无数据/无数据 | `screenshots/smoke/019-hse_alerts.jpg` |

### HseNotificationsLegacy（通知中心）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hse/notifications` | 通知中心 - Vben Admin | 2(0) | OK | 13 | 0 | 380 | 暂无数据/无数据 | `screenshots/smoke/020-hse_notifications.jpg` |

### HseHazards（隐患治理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/hazards/list` | 隐患清单 - Vben Admin | 3(0) | OK | 17 | 0 | 458 | 暂无数据/无数据 | `screenshots/smoke/021-hazards_list.jpg` |
| `/hazards/special-inspection` | 专项检查 - Vben Admin | 3(0) | OK | 8 | 0 | 406 |  | `screenshots/smoke/022-hazards_special_inspection.jpg` |

### InspectionCenter（检查管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/inspection/tasks` | 检查任务 - Vben Admin | 4(0) | OK | 5 | 1 | 481 | 无数据 | `screenshots/smoke/023-inspection_tasks.jpg` |
| `/inspection/plans` | 检查计划 - Vben Admin | 3(0) | OK | 7 | 2 | 535 |  | `screenshots/smoke/024-inspection_plans.jpg` |

### HseInsurance（保险管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/insurance/personnel` | 人员保险 - Vben Admin | 4(0) | OK | 16 | 0 | 456 | 暂无数据/无数据 | `screenshots/smoke/025-insurance_personnel.jpg` |
| `/insurance/vehicle` | 车辆保险 - Vben Admin | 3(0) | OK | 8 | 0 | 502 | 暂无数据/无数据 | `screenshots/smoke/026-insurance_vehicle.jpg` |
| `/insurance/other` | 其他保险 - Vben Admin | 3(0) | OK | 16 | 0 | 477 | 暂无数据/无数据 | `screenshots/smoke/027-insurance_other.jpg` |

### HseObjectives（目标职责）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/objectives/responsibility` | 目标责任书管理 - Vben Admin | 5(0) | OK | 33 | 15 | 1032 |  | `screenshots/smoke/028-objectives_responsibility.jpg` |
| `/objectives/target-version` | 目标责任书版本管理 - Vben Admin | 4(0) | OK | 15 | 0 | 652 | 暂无数据/无数据 | `screenshots/smoke/029-objectives_target_version.jpg` |
| `/objectives/committee` | 安全人员及安委会 - Vben Admin | 3(0) | OK | 10 | 0 | 487 | 暂无数据/无数据 | `screenshots/smoke/030-objectives_committee.jpg` |
| `/objectives/assessment` | 责任制及考核 - Vben Admin | 2(0) | OK | 14 | 0 | 454 | 暂无数据/无数据 | `screenshots/smoke/031-objectives_assessment.jpg` |
| `/objectives/budget/material-price` | 物资价格库 - Vben Admin | 2(0) | OK+JS_EXCEPTION | 6 | 0 | 567 | ；pageerror:Object | `screenshots/smoke/032-objectives_budget_material_price.jpg` |
| `/objectives/budget/expenditure` | 安全费用支出 - Vben Admin | 3(0) | OK | 16 | 0 | 755 | 暂无数据/无数据 | `screenshots/smoke/033-objectives_budget_expenditure.jpg` |
| `/objectives/budget/annual` | 年度预算 - Vben Admin | 2(0) | OK+JS_EXCEPTION | 3 | 0 | 611 | 暂无数据/无数据；pageerror:Object | `screenshots/smoke/034-objectives_budget_annual.jpg` |
| `/objectives/budget/monthly-plan` | 月度购买计划 - Vben Admin | 4(0) | OK+JS_EXCEPTION | 7 | 0 | 663 | 暂无数据/无数据；pageerror:Object | `screenshots/smoke/035-objectives_budget_monthly_plan.jpg` |
| `/objectives/safety-culture` | 安全文化建设 - Vben Admin | 2(1) | FAIL(API 500) | 11 | 0 | 592 | 暂无数据/无数据 | `screenshots/smoke/036-objectives_safety_culture.jpg` |
| `/objectives/assessment-monthly/portal` | 月度考核门户 - Vben Admin | 3(0) | OK | 1 | 0 | 753 |  | `screenshots/smoke/037-objectives_assessment_monthly_portal.jpg` |
| `/objectives/assessment-monthly/workbench` | 考核工作台 - Vben Admin | 3(0) | OK | 2 | 0 | 522 |  | `screenshots/smoke/038-objectives_assessment_monthly_workbench.jpg` |
| `/objectives/assessment-monthly/mirror/safety-culture` | 安全文化建设 - Vben Admin | 2(1) | FAIL(API 500) | 11 | 0 | 562 | 暂无数据/无数据 | `screenshots/smoke/039-objectives_assessment_monthly_mirror_safety_culture.jpg` |
| `/objectives/assessment-monthly/mirror/violation-analysis` | 三违分析 - Vben Admin | 2(1) | FAIL(API 500) | 5 | 0 | 586 | 暂无数据/无数据 | `screenshots/smoke/040-objectives_assessment_monthly_mirror_violation_analysis.jpg` |
| `/objectives/assessment-monthly/mirror/violation-ledger` | 三违台账 - Vben Admin | 3(1) | OK（补测修正） | 4 | 0 | 545 | ；初测403/429为测试前置 | `screenshots/smoke/041-objectives_assessment_monthly_mirror_violation_ledger.jpg` |
| `/objectives/assessment-monthly/mirror/violation-assessment` | 三违管理考核 - Vben Admin | 2(0) | OK | 7 | 0 | 593 | 暂无数据/无数据 | `screenshots/smoke/042-objectives_assessment_monthly_mirror_violation_assessment.jpg` |
| `/objectives/assessment-monthly/mirror/driver-monthly` | 驾驶员-月度考核 - Vben Admin | 5(0) | OK | 9 | 0 | 614 | 暂无数据/无数据 | `screenshots/smoke/043-objectives_assessment_monthly_mirror_driver_monthly.jpg` |
| `/objectives/assessment-monthly/mirror/transfer-stations` | 转运站管理 - Vben Admin | 2(0) | OK | 9 | 0 | 579 | 暂无数据/无数据 | `screenshots/smoke/044-objectives_assessment_monthly_mirror_transfer_stations.jpg` |
| `/objectives/assessment-monthly/mirror/grid-mgmt` | 网格长巡查管理 - Vben Admin | 4(0) | OK | 15 | 6 | 827 |  | `screenshots/smoke/045-objectives_assessment_monthly_mirror_grid_mgmt.jpg` |
| `/objectives/assessment-monthly/mirror/grid-ledger` | 网格长巡查台账 - Vben Admin | 3(1) | OK（补测修正） | 17 | 0 | 726 | 暂无数据/无数据；初测403/429为测试前置 | `screenshots/smoke/046-objectives_assessment_monthly_mirror_grid_ledger.jpg` |
| `/objectives/assessment-monthly/mirror/training-records` | 培训记录 - Vben Admin | 5(0) | OK | 17 | 0 | 574 | 暂无数据/无数据 | `screenshots/smoke/047-objectives_assessment_monthly_mirror_training_records.jpg` |
| `/objectives/assessment-cycles` | 考核周期 - Vben Admin | 3(0) | OK | 13 | 0 | 546 | 暂无数据/无数据 | `screenshots/smoke/048-objectives_assessment_cycles.jpg` |
| `/objectives/assessment-targets` | 考核对象 - Vben Admin | 3(0) | OK | 14 | 0 | 562 | 暂无数据/无数据 | `screenshots/smoke/049-objectives_assessment_targets.jpg` |
| `/objectives/assessment-scoring` | 自动评分 - Vben Admin | 8(1) | FAIL(API 500) | 7 | 0 | 564 | 暂无数据/无数据 | `screenshots/smoke/050-objectives_assessment_scoring.jpg` |
| `/objectives/assessment-deduction-review` | 扣分审核 - Vben Admin | 3(0) | OK | 12 | 0 | 574 | 暂无数据/无数据 | `screenshots/smoke/051-objectives_assessment_deduction_review.jpg` |
| `/objectives/assessment-freeze` | 结果冻结 - Vben Admin | 3(0) | OK | 4 | 0 | 699 |  | `screenshots/smoke/052-objectives_assessment_freeze.jpg` |
| `/objectives/assessment-excel` | Excel导入导出 - Vben Admin | 2(0) | OK | 10 | 6 | 995 |  | `screenshots/smoke/053-objectives_assessment_excel.jpg` |
| `/objectives/assessment-rule` | 扣分规则库 - Vben Admin | 5(0) | OK | 13 | 0 | 827 | 暂无数据/无数据 | `screenshots/smoke/054-objectives_assessment_rule.jpg` |

### HsePersonnel（人员管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/personnel/employee` | 员工列表 - Vben Admin | 4(0) | OK | 16 | 0 | 677 | 暂无数据/无数据 | `screenshots/smoke/055-personnel_employee.jpg` |
| `/personnel/departments` | 组织管理 - Vben Admin | 2(0) | OK | 3 | 0 | 594 |  | `screenshots/smoke/056-personnel_departments.jpg` |
| `/personnel/positions` | 岗位管理 - Vben Admin | 3(0) | OK | 60 | 20 | 2004 |  | `screenshots/smoke/057-personnel_positions.jpg` |
| `/personnel/profile` | 员工档案 - Vben Admin | 3(0) | OK | 13 | 0 | 670 | 暂无数据/无数据 | `screenshots/smoke/058-personnel_profile.jpg` |
| `/personnel/import` | 花名册导入 - Vben Admin | 2(0) | OK | 14 | 0 | 662 | 暂无数据/无数据 | `screenshots/smoke/059-personnel_import.jpg` |
| `/personnel/over-age` | 超龄人员 - Vben Admin | 4(0) | OK | 15 | 0 | 722 | 暂无数据/无数据 | `screenshots/smoke/060-personnel_over_age.jpg` |

### HseSite（现场管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/site/violation/candidates` | 三违候选管理 - Vben Admin | 2(1) | FAIL(API 500) | 11 | 0 | 825 | 暂无数据/无数据 | `screenshots/smoke/061-site_violation_candidates.jpg` |
| `/site/violation/records` | 三违记录管理 - Vben Admin | 4(0) | OK | 17 | 0 | 874 | 暂无数据/无数据 | `screenshots/smoke/062-site_violation_records.jpg` |
| `/site/violation/analysis` | 三违分析 - Vben Admin | 2(1) | FAIL(API 500) | 5 | 0 | 776 | 暂无数据/无数据 | `screenshots/smoke/063-site_violation_analysis.jpg` |
| `/site/violation/assessment` | 三违管理考核 - Vben Admin | 4(1) | FAIL(API 500) | 7 | 0 | 859 | 暂无数据/无数据 | `screenshots/smoke/064-site_violation_assessment.jpg` |
| `/site/fire-facility` | 消防设施管理 - Vben Admin | 5(0) | OK | 16 | 0 | 796 | 暂无数据/无数据 | `screenshots/smoke/065-site_fire_facility.jpg` |
| `/site/transfer-stations` | 转运站管理 - Vben Admin | 2(0) | OK | 9 | 0 | 731 | 暂无数据/无数据 | `screenshots/smoke/066-site_transfer_stations.jpg` |
| `/site/vehicle-checks` | 车辆三检 - Vben Admin | 2(0) | OK | 16 | 0 | 763 | 暂无数据/无数据 | `screenshots/smoke/067-site_vehicle_checks.jpg` |
| `/site/grid/mgmt` | 网格长巡查管理 - Vben Admin | 4(0) | OK | 15 | 6 | 1012 |  | `screenshots/smoke/068-site_grid_mgmt.jpg` |
| `/site/grid/attribution` | 通道B待归属管理 - Vben Admin | 2(0) | OK | 2 | 0 | 741 | 暂无数据/无数据 | `screenshots/smoke/069-site_grid_attribution.jpg` |
| `/site/grid/attributed` | 已归属记录 - Vben Admin | 2(0) | OK | 11 | 0 | 767 | 暂无数据/无数据 | `screenshots/smoke/070-site_grid_attributed.jpg` |
| `/site/driver/assessment` | 交通安全档案 - Vben Admin | 7(0) | OK | 12 | 0 | 888 | 暂无数据/无数据 | `screenshots/smoke/071-site_driver_assessment.jpg` |
| `/site/driver/violation` | 驾驶员违章记录 - Vben Admin | 4(0) | OK | 10 | 0 | 915 | 暂无数据/无数据 | `screenshots/smoke/072-site_driver_violation.jpg` |
| `/site/driver/monthly` | 驾驶员月度考核 - Vben Admin | 5(0) | OK | 9 | 0 | 893 | 暂无数据/无数据 | `screenshots/smoke/073-site_driver_monthly.jpg` |

### HseStandards（制度标准）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/standards/regulations` | 规章制度 - Vben Admin | 3(0) | OK | 15 | 0 | 759 | 暂无数据/无数据 | `screenshots/smoke/074-standards_regulations.jpg` |
| `/standards/library` | 文件库 - Vben Admin | 4(0) | OK | 12 | 0 | 744 | 暂无数据/无数据 | `screenshots/smoke/075-standards_library.jpg` |
| `/standards/review` | 文件审核 - Vben Admin | 3(0) | OK | 11 | 0 | 733 | 暂无数据/无数据 | `screenshots/smoke/076-standards_review.jpg` |
| `/standards/clauses` | 标准条款库 - Vben Admin | 3(0) | OK | 7 | 0 | 910 |  | `screenshots/smoke/077-standards_clauses.jpg` |
| `/standards/relation` | 条款资料关联 - Vben Admin | 3(0) | OK | 1 | 0 | 916 |  | `screenshots/smoke/078-standards_relation.jpg` |
| `/standards/suggestions` | 匹配建议 - Vben Admin | 3(0) | OK | 10 | 0 | 735 | 暂无数据/无数据 | `screenshots/smoke/079-standards_suggestions.jpg` |

### HseSystem（系统管理）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/system/users` | 用户管理 - Vben Admin | 2(0) | OK | 60 | 20 | 1654 |  | `screenshots/smoke/080-system_users.jpg` |
| `/system/roles` | 角色管理 - Vben Admin | 2(0) | OK | 24 | 6 | 933 |  | `screenshots/smoke/081-system_roles.jpg` |
| `/system/audit` | 审计日志 - Vben Admin | 2(0) | OK | 23 | 10 | 1386 |  | `screenshots/smoke/082-system_audit.jpg` |

### HseTraining（培训考核）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/training/plans` | 培训计划 - Vben Admin | 3(0) | OK | 15 | 0 | 802 | 暂无数据/无数据 | `screenshots/smoke/083-training_plans.jpg` |
| `/training/records-manage` | 培训记录管理 - Vben Admin | 5(0) | OK | 13 | 0 | 915 |  | `screenshots/smoke/084-training_records_manage.jpg` |
| `/training/exam-results` | 考试结果 - Vben Admin | 6(0) | OK | 13 | 0 | 904 |  | `screenshots/smoke/085-training_exam_results.jpg` |
| `/training/assessments` | 考核管理 - Vben Admin | 2(0) | OK | 15 | 0 | 775 | 暂无数据/无数据 | `screenshots/smoke/086-training_assessments.jpg` |
| `/training/certificates` | 证书管理 - Vben Admin | 5(0) | OK | 16 | 0 | 949 | 暂无数据/无数据 | `screenshots/smoke/087-training_certificates.jpg` |
| `/training/comprehensive` | 综合考核 - Vben Admin | 2(0) | OK | 3 | 0 | 889 | 暂无数据/无数据 | `screenshots/smoke/088-training_comprehensive.jpg` |

### HseOverview（安全总览）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/overview/safety-overview` | 安全总览 - Vben Admin | 2(0) | OK | 10 | 0 | 1537 |  | `screenshots/smoke/089-overview_safety_overview.jpg` |
| `/overview/leader-dashboard` | 领导视角看板 - Vben Admin | 2(0) | OK | 2 | 0 | 804 |  | `screenshots/smoke/090-overview_leader_dashboard.jpg` |
| `/overview/executive-cockpit` | 智能分析面板 - Vben Admin | 7(5) | FAIL(API 500) | 8 | 8 | 1824 |  | `screenshots/smoke/091-overview_executive_cockpit.jpg` |
| `/overview/bi` | BI数据看板 - Vben Admin | 7(3) | FAIL(API 500) | 2 | 0 | 965 |  | `screenshots/smoke/092-overview_bi.jpg` |
| `/overview/driver-risk-center` | 驾驶员风险中心 - Vben Admin | 5(2) | FAIL(API 500) | 2 | 0 | 1023 | 暂无数据/无数据 | `screenshots/smoke/093-overview_driver_risk_center.jpg` |
| `/overview/accident-analysis` | 事故分析中心 - Vben Admin | 5(0) | OK | 5 | 0 | 1149 | 暂无数据/无数据 | `screenshots/smoke/094-overview_accident_analysis.jpg` |
| `/overview/assessment-analysis` | 考核分析中心 - Vben Admin | 6(0) | OK | 2 | 0 | 1314 | 无数据 | `screenshots/smoke/095-overview_assessment_analysis.jpg` |
| `/overview/notifications` | 通知中心 - Vben Admin | 2(0) | OK | 13 | 0 | 894 | 暂无数据/无数据 | `screenshots/smoke/096-overview_notifications.jpg` |

### LedgerCenter（台账中心）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/ledger/training` | 培训记录 - Vben Admin | 5(0) | OK | 17 | 0 | 877 | 暂无数据/无数据 | `screenshots/smoke/097-ledger_training.jpg` |
| `/ledger/violation` | 三违台账 - Vben Admin | 3(1) | OK（补测修正） | 4 | 0 | 922 | ；初测403/429为测试前置 | `screenshots/smoke/098-ledger_violation.jpg` |
| `/ledger/grid` | 网格长巡查台账 - Vben Admin | 3(1) | OK（补测修正） | 17 | 0 | 1047 | 暂无数据/无数据；初测403/429为测试前置 | `screenshots/smoke/099-ledger_grid.jpg` |

### HseRisk（风险管控）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/risk/list` | Vben Admin | 1(1) | OK（补测修正） | 0 | 0 | 12 | ；初测403/429为测试前置 | `screenshots/smoke/100-risk_list.jpg` |
| `/risk/map` | Vben Admin | 1(1) | OK（补测修正） | 0 | 0 | 12 | ；初测403/429为测试前置 | `screenshots/smoke/101-risk_map.jpg` |

### Profile（个人中心）

| 路由 | 标题 | 初始API(失败) | 最终 | 按钮 | 行 | 文本长度 | 空态/备注 | 截图 |
|---|---|---|---|---:|---:|---:|---|---|
| `/profile` | Vben Admin | 1(1) | OK（补测修正） | 0 | 0 | 12 | ；初测403/429为测试前置 | `screenshots/smoke/102-profile.jpg` |

