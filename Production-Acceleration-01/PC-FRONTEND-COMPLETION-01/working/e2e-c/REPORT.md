# HSE-PC-FRONTEND-COMPLETION-01 核心模块 C — 真实浏览器 E2E 报告

- **RUN_ID**：`PCFEC_20270102`
- **任务**：安全总览 / 统计分析 / 其他 PC 业务模块 / 任务待办·报表导出缺口核验
- **环境**：Vite `http://127.0.0.1:5299`，Express `http://127.0.0.1:5800`，隔离 PG `127.0.0.1:55437 / test_pcfe_01`，账号 `pcfe20270102a_admin`（admin）
- **生成时间**：2027-01-02（Asia/Shanghai）
- **配套机器可读结果**：`result.json`（同目录）

## 0. 口径与免责（务必先读）

1. **429 并发限流**：本轮多 worker 共用同一 IP，出现过 429 `请求过于频繁`。**429 属于并发限流，不计为产品缺陷**；只读页面按等待 10–20s 重试口径处理。本轮采集结果中未把 429 计入失败。
2. **空库口径**：隔离库业务表基本为空，多数列表/台账为空数据。
   - 只读模块 **PASS** 口径：页面可渲染 + 真实业务 API 返回 200 + 刷新后数据一致（无加载失败/占位）。
   - 写入模块 **PASS** 口径：真实浏览器操作 + 真实写入 API + 隔离 PG 落行 + 刷新后可读 + 清理后活动残留 0。
3. **账号前置问题**：此前观测到的 `/api/site-mgmt/grid-records` 返回 403 `EMPLOYEE_NOT_BOUND`，原因是测试账号 `users.employee_id` 为空（未绑定员工）；绑定种子员工 `20001` 后实测 200。**该 403 为测试前置问题，不作为产品权限缺陷**。
4. 本轮未修改业务仓库、main、PR #7，未重启/停止 5800/5299/Postgres，未连生产。写入数据全部使用 `PCFEC_20270102` 前缀并已清理（软删除，活动记录残留 0）。
5. 状态枚举：`PASS / PARTIAL / UI_ONLY / API_ONLY / BLOCKED / NOT_RUN`。本轮未出现 BLOCKED、NOT_RUN 的已访问页面。

## 1. 执行摘要

| 状态 | 数量 | 说明 |
|---|---:|---|
| PASS | 8 | 真实 API + 页面渲染/写入链路完整 |
| PARTIAL | 20 | 页面与部分真实 API 可用，但存在聚合 500、空数据或写入未驱动 |
| UI_ONLY | 2 | 页面/视图存在但无可达业务 API（报表中心视图被路由隔离；AI 报告生成初始未触发业务请求） |
| API_ONLY | 1 | 后端/接口存在，PC 仅部分接入（工作流引擎） |

**两条完整写入链路（浏览器操作 → API → PG → 刷新可读 → 清理残留）**：

| 模块 | 写入 API | PG 表 | 落行 | 刷新可读 | 清理 | 活动残留 |
|---|---|---|---|---|---|---:|
| 规章制度 | `POST /api/regulations` 200 | `regulations` | id=1 | 是（搜索命中） | `DELETE /api/regulations/1` 200 | 0 |
| 风险清单 | `POST /api/risk-control` 200 | `risk_sources` | id=1 | 是（搜索命中） | `DELETE /api/risk-control/1` 200 | 0 |

**关键缺口结论**：

- **待办/任务**：后端 `/api/hse/todos`、`/api/hse/todos/plans`、`/api/hse/tasks`、`/api/hse/tasks/stats/*` 存在并 200；但 **PC 前端源码无任何组件调用 todos/tasks 接口**，侧边菜单无专属“待办/任务中心”。最接近的可达 PC 页是 `/inspection/tasks`、`/inspection/plans`，使用的是 `employee/inspection-*` 口径，**并非** `/api/hse/todos`、`/api/hse/tasks`。
- **报表/导出**：后端 `/api/hse/report/v2/list`、`/v2/templates`、`/history`、`/v2/self-assessment/list` 200；PC 已实现完整“报表中心”视图 `views/hse/reports/index.vue`，但**未注册到路由模块**，浏览器直接访问 `/hse/reports` 渲染“页面不存在”。侧边菜单仅有 AI 报告生成页 `/company/report-generate`。规章制度模块已验证真实浏览器导出（CSV，非空）。

## 2. 任务 1 — 安全总览 `/overview/safety-overview`

**状态：PASS（只读）**

- 真实 API：`GET /api/hse/safety-overview/summary?year=2027` → **200**（另 `GET /api/user/info`）。
- 页面：9 张统计卡渲染，文本长度 1010，无“加载失败/请求失败/无权限”等错误词；刷新后一致。
- **PG 对照（采集时刻快照，隔离库）**：`public.hazards` 活动记录 `hazardsActive = 0`；接口隐患域 `cumulative.total = 0 / open = 0 / closed = 0 / overdue = 0`，与 PG 一致。接口 `source` 标注隐患统计仅来自 `public.hazards`（PC 首发隐患唯一权威台账）。
- 并发说明：隔离库基本为空，且本轮未发现其他 worker 同时插入隐患；对照以采集时刻快照为准。
- 证据：截图 `screenshots/overview_safety_overview.jpg`；聚合响应 `logs/aggregate-bodies.json`；PG 快照 `logs/pg-snapshot-initial.json`、`logs/final-residual.json`。

## 3. 任务 2 — 统计分析逐页

| 路由 | 状态 | 真实 API（status + path） | 备注 |
|---|---|---|---|
| `/overview/bi` | PARTIAL | 200：`/api/hse/bi/map?type=accidents`、`/map?type=hazards`、`/bi/ranking`；**500**：`/bi/trend`、`/bi/map?type=emergencies`、`/bi/overview` | 隔离库 Schema 与后端查询口径不一致（缺列/缺表），见 `express-5800.err.log`；页面 5 卡渲染，部分聚合失败 |
| `/overview/leader-dashboard` | PASS（只读） | 200：`/api/hse/leader-dashboard/centers` | 返回真实组织树：3 中心、12 乡镇；页面渲染 |
| `/overview/executive-cockpit` | PARTIAL | 200：`/api/hse/executive-cockpit/org-ranking`；**500**：`/overview`、`/major-risk-warning`、`/management-performance`、`/risk-trend`、`/indicator-completion` | 隐藏路由直接访问可达；500 含 `i.inspector_id` 缺列等隔离库 Schema 问题；页面 8 行渲染 |
| `/overview/accident-analysis` | PASS（只读） | 200：`/api/hse/accident-analysis/overview`、`/responsible`、`/trend`、`/classification` | 空数据，页面渲染 |
| `/overview/assessment-analysis` | PASS（只读） | 200：`/township-ranking`、`/goals`、`/department-ranking`、`/overview`、`/deduction` | 目标配置与实际值真实返回，实际值多为 0（空库） |
| `/site/violation/analysis` | PARTIAL | **500**：`/api/hse/sanwei-analysis/list?page=1&page_size=500` | 根因：`hse_sanwei_score_monthly` 缺 `is_deleted` 列；列表无法加载，仅页面框架渲染 |

- **筛选交互（规章制度列表实测）**：输入关键词 `PCFEC` 点击“查询”，捕获到 `GET /api/regulations?page=1&pageSize=20&keyword=PCFEC`（200），请求参数 `keyword` 真实带上；当前活动记录 0 条。证据 `logs/interaction-filter-export.json`、`screenshots/regulations-filter.png`。
- **导出交互（规章制度列表实测）**：点击“导出”触发真实浏览器下载，文件 `regulations_2027-01-02.csv`，**130 字节、非空、扩展名 `.csv`**；内容为表头（空数据）。证据 `downloads/regulations_2027-01-02.csv`、`logs/interaction-filter-export.json`。
- 其余分析页的筛选/导出按钮本轮未逐一点击；BI/驾驶舱的 500 未通过降低标准判 PASS。

## 4. 任务 3 — 其他 PC 业务模块

### 4.1 主模块（写入 / 列表核验）

| 路由 | 状态 | API 证据 | PG / 备注 |
|---|---|---|---|
| `/risk/list` | **PASS** | 列表 `GET /api/risk-control?page=1&pageSize=20` 200、`/api/risk-control/stats/all` 200；写入 `POST /api/risk-control` 200 | PG `risk_sources` 落行 id=1；刷新/搜索命中；`DELETE /api/risk-control/1` 200；活动残留 0。详见 `logs/write-risk.json` |
| `/standards/regulations` | **PASS** | 列表 `GET /api/regulations` 200、`/stats` 200；写入 `POST /api/regulations` 200 | PG `regulations` 落行 id=1；刷新/搜索命中；`DELETE /api/regulations/1` 200；活动残留 0。详见 `logs/write-regulation.json` |
| `/site/transfer-stations` | PARTIAL | `GET /api/transfer-stations?page=1&pageSize=200` 200，空数据 | 源码含新增/编辑/删除弹窗与 `POST /api/transfer-stations`；本轮未驱动表单写入 |
| `/objectives/responsibility` | PARTIAL | `GET /api/objectives/roster-departments`、`/employees/responsibility-status`、`/employees/responsibility-stats` 200 | 15 行员工花名册真实返回；批量签订/签署动作未驱动 |
| `/insurance/personnel` | PARTIAL | `GET /api/insurance/personnel/departments`、`/personnel`、`/personnel/stats` 200，空数据 | `POST /insurance/personnel` 存在，依赖员工绑定，本轮未驱动写入 |
| `/ledger/training` | PARTIAL | `GET /training/ledger/training-type-options`、`/plan-content-options`、`/months`、`/personnel-summary` 200，空数据 | `POST /training/ledger` 存在，本轮未驱动写入 |
| `/hse/workflow` | API_ONLY | `GET /api/hse/workflow/tasks?page=1&pageSize=10&status=pending` 200 | 隐藏路由直接访问可达；definitions/instances 未在本页加载；前端 API 无写入入口，只读工作流引擎 |

### 4.2 关联页面（真实 API 200 与页面内容核验）

| 路由 | 状态 | 业务 API（200） | 备注 |
|---|---|---|---|
| `/risk/map` | PARTIAL | `/api/risk-control/map/points` | 空数据，地图页渲染 |
| `/site/fire-facility` | PARTIAL | `/site-mgmt/fire-equipment`、`/hse/employee/departments/tree`、`/hse/employee/employees`、`/site-mgmt/stats` | 空列表；含新增/编辑后端接口，未写入 |
| `/site/grid/attribution` | PARTIAL | `/api/grid-attribution/pending` | 空数据 |
| `/objectives/budget/material-price` | PARTIAL | `/api/hse/material-price` | 价格库 |
| `/objectives/budget/expenditure` | PARTIAL | `/api/objectives/safety-budget/stats`、`/safety-budget` | 费用支出 |
| `/objectives/budget/annual` | PARTIAL | 仅观测到 `/api/hse/material-price` | 未命中年度预算自有统计/列表接口，页面部分渲染，需后续核验 |
| `/objectives/budget/monthly-plan` | PARTIAL | `/api/hse/material-price`、`/hse/file-records?module=monthly-plan` | 月度购买计划 |
| `/site/driver/violation` | PARTIAL | `/hse/employee/employees/profile/roster-version`、`/profile/list`、`/site-mgmt/driver-violations` | 驾驶员违章 |
| `/site/driver/monthly` | PARTIAL | `/site-mgmt/driver-monthly`、`/profile/roster-version`、`/profile/list` | 驾驶员月度考核 |
| `/site/grid/mgmt` | PARTIAL | `/site-mgmt/grid-areas`、`/grid-areas/filter-options`、`/site-mgmt/stats` | 6 行网格区域 |
| `/site/grid/attributed` | PARTIAL | `/api/grid-attribution/attributed` | 空数据 |

> 标注口径：上述关联页面均“真实 API 200 + 页面有内容”，但因空库/写入未驱动，统一记 PARTIAL；未发现 UI 纯占位/演示数据页面（`/objectives/budget/annual` 除外，需后续确认其自有接口是否未接入）。

## 5. 任务 4 — 缺口核验：任务待办 与 报表导出

### 5.1 后端接口探测（admin token，GET）

完整明细见 `logs/backend-probe.json`。

**待办 / 任务**

| 接口 | 状态 | 响应结构 / 备注 |
|---|---:|---|
| `GET /api/hse/todos?cadence=daily` | 200 | `data.list[4]` + `summary`；条目含 `target_responsibility_unsigned / insurance_uncovered / training_pending` 等，`link` 指向 `/objectives/responsibility`、`/insurance`、`/training` |
| `GET /api/hse/todos?cadence=weekly` | 200 | 同上 |
| `GET /api/hse/todos?cadence=monthly` | 200 | 同上 |
| `GET /api/hse/todos/plans` | 200 | `data.list[32]` + `meta`，考核计划条目 |
| `GET /api/hse/todos/export` | 200 | 业务体 `{"code":-1,"message":"缺少 sourceCode"}`：需 `sourceCode` 参数，裸调用不可用 |
| `GET /api/hse/tasks` | 200 | `data.list=[]`、total=0 |
| `GET /api/hse/tasks/stats/overview` | 200 | 各状态计数 + `completion_rate`，均 0 |
| `GET /api/hse/tasks/stats/ranking` | 200 | `data=[]` |
| `GET /api/hse/tasks/pending` | **500** | `invalid input syntax for type bigint: "pending"` |
| `GET /api/hse/tasks/overdue` | **500** | `invalid input syntax for type bigint: "overdue"` |
| `GET /api/hse/tasks/inspection` | **500** | `invalid input syntax for type bigint: "inspection"` |

> **后端路由缺陷（待确认）**：`/api/hse/tasks/pending|overdue|inspection` 返回 500，原因是静态子路由被 `/:taskId` 路由覆盖，把 `pending/overdue/inspection` 当作 bigint 任务ID 解析。属后端路由顺序问题，非隔离库 Schema 问题。

**报表 / 导出**

| 接口 | 状态 | 响应结构 / 备注 |
|---|---:|---|
| `GET /api/hse/report/v2/list?page=1&pageSize=20` | 200 | `data.list=[]`、total=0 |
| `GET /api/hse/report/v2/templates` | 200 | `data[8]`，8 个可用模板 |
| `GET /api/hse/report/history` | 200 | `data.list=[]`、total=0 |
| `GET /api/hse/report/v2/self-assessment/list` | 200 | `data.list=[]` |
| `GET /api/hse/reports`（复数） | **404** | `API路径不存在: /api/hse/reports` |

### 5.2 PC 前端接入核验

- **源码 grep**：`web-naive/src` 内**无任何组件调用** `/api/hse/todos` 或 `/api/hse/tasks`（0 命中）。
- **侧边菜单**：无专属“待办/任务中心”“报表中心”菜单；近似入口：
  - `/inspection/tasks`（检查任务）：`employee/inspection-records/stats`、`inspection-tasks/stats`、`inspection-tasks` 200，空列表。
  - `/inspection/plans`（检查计划）：`inspection-plans`、`stats` 200，2 行。
  - `/company/report-generate`（AI 报告生成）：初始仅 `user/info`，“生成报告”动作未触发，未观测到业务 API。
- **报表中心视图被隔离**：`views/hse/reports/index.vue` 已完整实现并调用 `/hse/report/v2/*`（列表/模板/生成/确认/归档/删除/HTML·Word 导出），但**未注册到路由模块**；浏览器直接访问 `/hse/reports` 渲染“页面不存在：/hse/reports”，仅 `user/info` 请求。证据 `screenshots/hse_reports.jpg`、`logs/cluster4.json`。

### 5.3 三层结论（后端存在 / PC 有页面 / 真实交互通过）

| 能力 | 后端接口存在 | PC 可达页面 | 真实交互通过 |
|---|---|---|---|
| 待办/任务（hse todos/tasks 口径） | 部分存在（tasks 静态子路由 500） | **否**（无专属页面，前端未接入） | **否** |
| 检查任务/计划（inspection 口径，近似） | 是 | 是（`/inspection/tasks`、`/inspection/plans`） | 列表/统计 200，新增/执行动作未驱动 |
| 报表中心（hse report/v2 口径） | 是 | **否**（视图已实现但路由隔离，访问 404） | **否** |
| AI 报告生成 | 后端未在初始加载触发 | 是（`/company/report-generate`） | 生成动作未触发 |
| 报表导出（规章制度） | 是 | 是 | **是**：浏览器真实下载 CSV 130B 非空 |

## 6. 已识别问题清单（如实记录，未夸大）

1. **隔离库 Schema 不一致导致多个聚合 500**：BI（trend/map-emergencies/overview）、领导驾驶舱 5 个接口、三违分析列表；根因含缺列（`i.inspector_id`、`is_deleted` 等）/缺表。需在具备完整迁移的库复核；本轮不在隔离库修补 Schema。
2. **tasks 静态路由被 `/:taskId` 覆盖**：`/pending`、`/overdue`、`/inspection` 500（bigint 解析失败）。
3. **报表中心前端视图未接路由**：完整实现但不可达，PC 无专属报表中心页面。
4. **待办/任务前端未接入**：后端 todos/tasks 接口存在，但 PC 无对应调用组件与菜单。
5. **年度预算页自有接口未观测到**：`/objectives/budget/annual` 仅命中 `material-price`，需后续确认是否漏接。

## 7. 证据索引（绝对路径）

**脚本**（`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-c\scripts\`）

- `login-check.cjs` 登录与菜单枚举
- `run-pages.cjs` 通用页面遍历（含 429 重试、登录重试）
- `probe-backend.cjs` 后端接口探测
- `fetch-aggregate.cjs` 聚合响应抓取
- `write-regulation.cjs` 规章制度写入/清理链路
- `write-risk.cjs` 风险清单写入/清理链路
- `interaction-filter-export.cjs` 筛选与导出交互
- `db-schema-probe.cjs`、`pg-snapshot.cjs`、`final-residual.cjs` PG 只读核验
- `aggregate.cjs`、`build-result.cjs` 结果汇总

**日志 / 结果**（`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-c\logs\`）

- `result.json` 已由脚本生成于上级目录 `working\e2e-c\result.json`
- `cluster1.json` / `cluster2.json` / `cluster3.json` / `cluster4.json` 逐页 API 与页面指标
- `backend-probe.json` 后端接口探测明细
- `write-regulation.json` / `write-risk.json` 写入链路证据
- `interaction-filter-export.json` 筛选参数与导出文件
- `aggregate-bodies.json` 聚合接口响应体
- `pg-snapshot-initial.json` / `final-residual.json` PG 对照与残留核验
- `db-schema.json` 隔离库表结构

**截图**（`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-c\screenshots\`）：37 张，覆盖全部已访问页面与两条写入链路表单/检索结果。

**下载物**（`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-c\downloads\`）：`regulations_2027-01-02.csv`（130 字节）。

## 8. 未完成 / 未覆盖项

- 规章制度、风险清单以外的写入模块（转运站、责任书、保险、培训台账、工作流）本轮**未驱动表单写入**，记 PARTIAL/API_ONLY，未以列表 200 冒充完整交互。
- 分析页的筛选/导出仅在规章制度列表完成实测；BI、驾驶舱、事故/考核/三违分析页的筛选交互未逐一点击。
- 隔离库 Schema 缺失导致的 500 未在本轮修补或重放；需在完整迁移库复核。
- 后端 tasks 静态路由 500、报表中心路由隔离、年度预算接口漏接等待后续任务确认。
