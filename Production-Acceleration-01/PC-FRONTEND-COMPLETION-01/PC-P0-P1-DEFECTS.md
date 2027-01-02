# PC-P0-P1-DEFECTS — PC 首发阻断缺陷与分级清单

- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`
- **基线（固定）**：`ljt8825-hash/HSE` / `integration/hse-go-live-acceleration-03` / HEAD `6a8889649e1d0484aa800010bfd473417ada8596` / Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4` / Parent `f1517b8996484d9effd83282116a7981562f5d5e`
- **分级口径**：
  - **P0**：安全、数据完整性、权限或核心流程错误，阻断上线。
  - **P1**：首发核心模块无法正常使用，阻断上线。
  - **P2**：非核心功能不完整，后续版本可完成。
  - **P3**：页面美化、体验优化、非关键细节，上线后处理。
- **判定边界**：仅列本轮隔离环境（`test_pcfe_01`，201 表/13 视图/11 迁移）与真实浏览器/真实 HTTP 已取证的问题；不把 429 并发限流、测试账号未绑定员工导致的初始 403、空库种子数据缺在职关系误记为产品权限漏洞；不把“未测”写成“已证实缺陷”。
- **汇总**：**已证实 P0 = 1 项；P1 = 5 项；P2 = 5 项；P3 未做专项评审。** 另列“发布门禁缺口（未证实缺陷，但不得跳过）”。

## 1. P0（阻断上线）

### P0-01 正式迁移账本的 Schema 与运行时 SQL 要求严重不一致，官方空库初始化后多模块页面/写入直接 500

- **级别**：**P0（数据完整性/核心流程阻断）**
- **现象**：
  - 使用官方 `local-test-bootstrap` 模板 `test_recheck_d_fresh` 克隆出的隔离库 `test_pcfe_01`，实测 **201 张基表、13 个视图、11 条正式迁移账本（001、005–014）**。
  - 真实浏览器冒烟 102 条 PC 静态路由中 **10 条路由**真实接口 500：`/overview/bi`（3 接口）、`/overview/executive-cockpit`（5 接口）、`/overview/driver-risk-center`（2 接口）、`/site/violation/candidates`、`/site/violation/analysis`、`/site/violation/assessment`、`/objectives/safety-culture`（含镜像）、`/objectives/assessment-scoring`（含镜像）、两个 mirror 页（共 10 条去重路由，含镜像）。
  - 真实服务端日志（`logs/express-5800.err.log`，基线代码以隔离库运行）确认缺表/缺列错误，非前端 Mock 或网络问题：
    - 缺表：`emergency_drills`、`hse_material_price`、`fire_equipment`、`grid_violation_candidates`、`driver_monthly`、`driver_violation`、`driver_three_violation`、`driver_assessment`、`hse_assessment_category_limit`、`hse_assessment_model_version`、`objective_contract_version` 等。
    - 缺列：`hse_safety_culture_monthly.is_deleted`、`hse_sanwei_score_monthly.is_deleted`、`violation_records.town`、`employee.roster_department`/`id_card`、`hse_inspection_executions.inspector_id`、`t.expiry_status`、`rlc.color_code`/`rlc.is_deleted`、`commercial_end`、`annual_plan_total` 等。
    - 其它 SQL 口径错误：`date ~~ unknown`（BI trend 查询类型错误）、`invalid input syntax for type bigint`（tasks 路由，另见 P1-02）。
  - 影响面：BI/领导驾驶舱/驾驶员风险中心/三违分析考核候选/安全文化/月度考核评分/预算页面，以及应急演练、消防设施、驾驶员等写入路径；不仅“报表没做”，而是**代码已调用的查询在新库缺对象**。
- **证据**：`evidence/pc-browser-smoke.json`、`evidence/pc-browser-smoke-recheck.json`、`logs/express-5800.err.log`、`evidence/schema-missing-tables-static.json`（静态扫描 113 个候选缺表/别名，含噪声，仅作线索）、`PC-BROWSER-E2E-REPORT.md` §3。
- **为何阻断**：PC 首发依赖的正式空库初始化不能支撑运行时 SQL，生产首次部署/灾备恢复/新环境验证会在多个页面/写入报错；无法证明正式数据库迁移账本可重复、完整。需将运行时依赖的表/列补齐为**正式可重放迁移**并在空库重跑全量冒烟，不得依赖旧生产库历史遗留对象或运行时临时 `CREATE TABLE` 兜底。
- **建议修复（需在独立工作分支）**：以本轮 26+ 实际缺失对象为清单，对照 `server/db/migrations` 与 `server/sql` 建立新正式迁移；对每个缺失对象验证“空库 bootstrap→页面 API 200/写入落库→回滚/重跑”；对 BI/三违查询的 SQL 类型/列名做一致性校验；修复后重跑 102 路由冒烟与核心写 E2E。**本轮未修改代码/迁移**：范围属于 schema 主干，不在仅盘点验收轮擅自大改。

## 2. P1（首发核心模块无法正常使用，阻断上线）

### P1-01 报表中心已实现的页面未注册路由，PC 无可达报表中心（报表及导出模块 API_ONLY）

- **级别**：**P1**（报告/报表是用户指定核心范围；若决策将报表中心移出首发，可降为 P2，但必须从菜单/范围文档明确排除）
- **现象**：`views/hse/reports/index.vue` 已实现列表/模板/生成/确认/归档/删除/HTML·Word 导出并调用 `/hse/report/v2/*`，但未注册到任何路由模块；浏览器直访 `/hse/reports` 显示“页面不存在：/hse/reports”。侧边菜单无“报表中心”，仅有 AI 报告生成页 `/company/report-generate`（初始只发 `/api/user/info`，未触发业务生成）。
- **后端现状（探测）**：`GET /api/hse/report/v2/list`、`/v2/templates`（8 个模板）、`/report/history`、`/v2/self-assessment/list` 返回 200；`/api/hse/reports` 路径返回 404（实际前缀为单数 `/report`）。
- **证据**：`working/e2e-c/REPORT.md` §5；`working/e2e-c/logs/backend-probe.json`；`screenshots/.../hse_reports.jpg`；`working/static-frontend/FRONTEND-STATIC-ANALYSIS.md` 孤儿视图。
- **修复建议**：注册报表中心路由/菜单与权限码，统一 API 前缀，完成模板生成→导出→归档真实 E2E；或经业务确认后正式从首发范围移除。

### P1-02 任务和待办后端接口存在但 PC 完全未接入；且 `/api/hse/tasks/pending|overdue|inspection` 500

- **级别**：**P1**（用户指定核心范围；若确定待办中心不上首发，可降 P2 并显式排除）
- **现象**：
  - PC 源码 `src` 内无任何组件调用 `/api/hse/todos` 或 `/api/hse/tasks`（grep 0 命中）；无专属菜单/路由；`/workspace` 待办是 Vben 硬编码示例；`/inspection/tasks` 属检查业务口径，不是待办中心。
  - 后端 `GET /api/hse/todos?cadence=daily|weekly|monthly` 200（每日返回 4 条：目标责任书未签订/保险未覆盖/培训待办等）、`/api/hse/todos/plans` 200（32 条）、`/api/hse/tasks` 200、`/tasks/stats/overview|ranking` 200。
  - `GET /api/hse/tasks/pending`、`/overdue`、`/inspection` 返回 500：`invalid input syntax for type bigint: "pending"`（静态子路由被 `/:taskId` 路由覆盖，后端路由顺序缺陷）；`/api/hse/todos/export` 需 `sourceCode`，裸调用业务体失败。
- **证据**：`working/e2e-c/REPORT.md` §5；`working/e2e-c/logs/backend-probe.json`；`working/static-backend/BACKEND-STATIC-MAPPING.md`。
- **修复建议**：如纳入首发，接入待办/任务中心页面+权限+真实数据并修复任务静态子路由顺序；如不纳入首发，必须在首发范围文档和菜单中明确隐藏，不得把后端 API 200 当作 PC 完成。

### P1-03 巡检计划/任务新建在官方隔离种子数据下必填责任人/负责人下拉为空，无法提交（巡检管理写链路受阻）

- **级别**：**P1**（巡检管理是 PC 首发核心模块）
- **现象**：`/inspection/plans` 新建表单必填“责任人”下拉无选项；`/inspection/tasks` 必填“负责人”下拉无选项。浏览器实测打开表单但无法提交，`inspection_plan`/`inspection_task` 0 行。原因：页面调用 `GET /api/hse/employee/employees`，默认在职过滤条件使用 `employment_relation`，隔离种子员工该字段为空导致 `list=[] total=0`；对照 `/api/hse/employee/employees/selector` 返回 5 人正常。列表/查询/统计 API 200 正常。
- **证据**：`working/e2e-a/REPORT.md` §2、§3；`logs/plans-result.json`、`logs/tasks-result.json`；截图 `plans-form-*.png`、`tasks-form-*.png`。
- **性质说明**：本轮表现为“官方种子数据与列表默认过滤口径不匹配”的测试前置阻塞；**但首发空库安装后同样无可用在职员工名单，会导致巡检无法创建**。需确认是修种子（补 `employment_relation`）还是改列表默认筛选（selector 口径），并重跑创建/执行/记录真实 E2E。本轮按边界未改种子/业务规则。

### P1-04 组织机构-岗位新增“所属部门”TreeSelect 下拉显示“无数据”，岗位无法创建

- **级别**：**P1**（组织机构是 PC 首发核心模块；若仅批量导入建组织可降 P2）
- **现象**：`/personnel/positions` 岗位列表真实 200（22 行）；点击新增，弹窗“所属部门”NTreeSelect 显示“无数据”，无可选部门节点，无法提交，`position` 无本前缀行。对照 `/api/hse/employee/departments/tree` 组织树查询 200 且有根部门（隔离库 `department` 1 行）。需确认前端 TreeSelect 选项映射（字段名/根节点过滤/异步加载）或后端树响应对齐问题；同时该模块根部门创建 POST 200 且落库，但刷新组织树等待窗口内未显示新节点（可见性待复测）。
- **证据**：`working/e2e-b/REPORT.md` §3.4；`result.json` `org.writes`；截图 `org-dept-*.jpg`（岗位弹窗截图未产出，脚本 `run-e2e-b.cjs` 记录 blockedReason）。
- **修复建议**：复现岗位弹窗下拉数据源，核对 `departments/tree` 响应与组件 props 映射，修复后用浏览器验证岗位创建→PG→刷新可见；部门刷新不回显同样需排查。

### P1-05 空库初始 admin（种子 `qa_admin`）未绑定员工档案，依赖员工绑定的台账/网格接口直接 403 `EMPLOYEE_NOT_BOUND`

- **级别**：**P1**（首发初始化/首个管理员不可用问题；功能权限码本身正常）
- **现象**：本轮自建 admin 用户初始 `users.employee_id` 为空，访问 `/ledger/grid`、`/ledger/violation` 等触发 `GET /api/site-mgmt/grid-records` 返回 **403 `EMPLOYEE_NOT_BOUND`**（“当前登录账号未绑定员工档案，请联系管理员完成绑定。”）；将该测试用户绑定种子员工 20001 后，同接口补测 **200**。查询官方种子 `users`：`qa_admin` 的 `employee_id` 为空（`qa_hse` 6704、`qa_prod_s` 11759、`qa_town` 20003 已绑）。即使用首建的 `qa_admin` 直接登录，网格台账/部分依赖员工绑定的页面会 403。
- **证据**：`scripts/probe-grid-403.cjs` 探测记录；`evidence/pc-browser-smoke.json` 初始 4 条 grid 路由 403；`evidence/pc-browser-smoke-recheck.json` 绑定后 4 条路由 200；`working/e2e-c/REPORT.md` §0.3。
- **建议修复**：初始化脚本为首个 admin 绑定有效员工，或在用户管理增加明确绑定引导/管理员例外策略（需业务确认，不能简单绕过 fail-closed）。

### P1-06（发布门禁缺口，未证实为已发生缺陷）权限/数据范围负向验收未完成

- **级别**：按风险归为 **P1 发布门禁缺口**（若实测发现越权即升级 P0；本轮不宣称存在越权漏洞）
- **事实**：
  - 本轮仅一个 admin 账号真实登录；非管理员角色（`hse_manager`、`production`、`township_manager`、`grid_inspector`、`viewer` 等）的菜单可见性、API 403、跨乡镇/跨组织行级数据范围拒绝：**NOT_VERIFIED / NOT_RUN**。
  - 静态线索：715 条 wired 端点中仅 265（37.1%）检出显式 `requireRole`，191（26.8%）检出数据范围线索，89（12.5%）检出事务，21（2.9%）命中审计/版本表（来源 `working/static-backend/BACKEND-STATIC-MAPPING.md` §4）；其余依赖全局 JWT 或 service 内部过滤，静态无法证明拒绝逻辑有效。
- **门禁要求**：首发前至少完成 4 类负向回归：未登录→401/登录页；低权限角色→403；跨组织/跨乡镇读写→403/空范围；旧移动端写接口保持关闭（本轮实测旧台账 410）。只有完成实测才能把权限从“未验证”改为通过。

## 3. P2（非核心不完整，后续版本）

| 编号 | 问题 | 证据/影响 | 建议 |
|---|---|---|---|
| P2-01 | 3 个预算页 API 200 但渲染时抛出 JS 运行时异常（pageerror `Object`）；年度预算页仅观测到 `material-price` 请求，未命中自有预算列表/统计接口 | `/overview` 冒烟/补测：`/objectives/budget/material-price`、`annual`、`monthly-plan`；截图页面仍显示空态与按钮，但异常可能破坏交互 | 排查空数据响应消费的空值保护与年度预算数据源；补 E2E |
| P2-02 | `/site/grid/mgmt` 三违记录抽屉使用本地 mock 数据池，真实接口 `GET /violations/by-grid` 未实现 TODO | 静态审计 `views/site/grid/index.vue:8-9,500-528,576-584,833-837` | 若现场管理网格页纳入首发，删除 mock/禁用抽屉并接真实接口；否则明确排除 |
| P2-03 | 前后端路径口径不一致/断链：`GET /api/hse/ai/provider/status` 前端调用后端无匹配路由（应走 `/api/hse/ai/v2/providers`、`/v2/health`）；`/api/hse/reports` 404 与 `/report/v2/*` 并存；`/api/hse/tasks/pending` 等 3 个静态子路由 500 | `working/static-backend/BACKEND-STATIC-MAPPING.md` §2；`working/e2e-c/logs/backend-probe.json` | 修前端 API 路径/后端路由顺序；任务中心若变首发则 P1-02 升级处理 |
| P2-04 | 源码标注“开发中/待后续版本/占位”：评估分析导出报告“开发中”；文档库 AI 分析“功能开发中”；专项检查下载模板/导入/导出按钮禁用；考核规则部分指标 `pending_data/no_table`；`/hse-advanced/iot`、`/supply-chain` 占位页；`/analytics` 为 Vben 示例；`/workspace` 待办为硬编码示例 | 静态审计 `working/static-frontend/FRONTEND-STATIC-ANALYSIS.md` §3 | 上线前隐藏未启用入口；上线后逐项补全；不得把占位/示例当完成 |
| P2-05 | 培训共享服务存在“PG 不可用时内存降级态”（`services/trainingShared.js`）；若未显式关闭，可能出现接口成功但重启丢数据的风险 | `working/static-backend/BACKEND-STATIC-MAPPING.md` §0.3、服务摘要；本轮 PG 正常未触发 | 核查生产环境是否 fail-closed；若存在内存写入，应按数据完整性要求关闭降级或明确只读 |

## 4. P3（上线后优化，本轮未专项评审）

- 页面密度/文字截断/表格列宽/移动端适配/暗色主题/图标一致性等纯 UI 体验项本轮未做专项评审，不将其当作首发阻断。
- 重复菜单/镜像页面（月度考核镜像、台账镜像）及隐藏路由可直接访问的导航体验，建议上线后整理信息架构；但隐藏路由若暴露未就绪功能导致 500 的，已在 P0-01 覆盖。

## 5. 缺陷与“首发必需/非首发”映射

| 缺陷 | 是否阻断 PC 首发 | 理由 |
|---|---|---|
| P0-01 Schema/迁移不一致 | **是（P0）** | 空库官方初始化后多模块 500；正式部署、迁移、灾备不可证明 |
| P1-01 报表中心路由未注册 | **是（若报表中心纳入首发）** | 用户指定核心范围；若决策后置须显式移出菜单/范围 |
| P1-02 任务待办未接入+子路由 500 | **是（若待办中心纳入首发）** | 同上；后端存在但用户不可达，不能算完成 |
| P1-03 巡检新建责任人下拉空 | **是** | 巡检是首发核心流程；空库官方种子下无法创建 |
| P1-04 岗位新增部门下拉空 | **是（若组织维护纳入首发）** | 组织机构核心写操作无法提交 |
| P1-05 初始 admin 未绑定员工→403 | **是（初始化门禁）** | 首建管理员不可用部分台账；绑定后恢复，需首启初始化解决 |
| P1-06 权限负向验收缺口 | **是（门禁）** | 未经跨角色/跨组织实测不得宣布生产就绪 |
| P2-01~P2-05 | 否（后置/隐藏入口） | 非核心/占位/未启用；但不得带 500 入口上线，需隐藏或修复 |

## 6. 边界声明

- 本轮**未修改任何业务代码、迁移或配置**；未改 `main`、未合并 PR、未部署生产、未连生产库写、未重启生产、未改旧 H5/小程序、未重做双数据底座。P0/P1 修复建议为后续独立工作分支任务输入；因涉 schema 主干与业务口径（如首个 admin 绑定、待办/报表是否首发），本轮不擅自修复，等待明确任务授权/业务决定。
