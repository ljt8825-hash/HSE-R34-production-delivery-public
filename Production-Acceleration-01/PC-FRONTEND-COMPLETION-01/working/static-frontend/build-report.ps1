$ErrorActionPreference = 'Stop'
$jsonPath = 'F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-frontend\frontend-static-analysis.json'
$mdPath   = 'F:\HSE-PC-FRONTEND-COMPLETION-01\working\static-frontend\FRONTEND-STATIC-ANALYSIS.md'
$j = Get-Content -LiteralPath $jsonPath -Raw | ConvertFrom-Json
$routes = $j.routes
$pc = @($routes | Where-Object { $_.bucket -eq 'pc' })

function Esc($s) { if ($null -eq $s) {return ''}; return ($s -replace '\|','\|') }

$sb = New-Object System.Text.StringBuilder
function Add($line) { [void]$sb.AppendLine($line) }

Add '# HSE-PC-FRONTEND-COMPLETION-01 · PC 前端静态完成度审计报告'
Add ''
Add ('- 审计时间（本机）: ' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))
Add ('- 基线仓库: ' + $j.summary.baseline.repo)
Add ('- 基线分支: ' + $j.summary.baseline.branch)
Add ('- 基线 HEAD: `' + $j.summary.baseline.head + '`')
Add ('- 基线 Tree: `' + $j.summary.baseline.tree + '`')
Add ('- 基线 Parent: `' + $j.summary.baseline.parent + '`')
Add '- 审计对象: `安全看板vben/apps/web-naive/src`（固定基线 worktree，只读分析，未改仓库、未启动服务、未连数据库）'
Add '- 数据来源: `evidence/pc-inventory.json`（路由/组件/按钮/API 清单）+ 逐文件静态扫描源码'
Add ''

# ---------- 0. 口径与方法学 ----------
Add '## 0. 审计口径与方法学局限'
Add ''
Add '### 0.1 判定口径（verdict）'
Add ''
Add '| verdict | 含义（静态推断） |'
Add '|---|---|'
Add '| `wired` | 组件文件真实导入 `#/api/*` 请求，或经本地共享 composable / 子组件间接引用 `#/api/*`；页面具备真实数据接线（静态层面）。 |'
Add '| `ui_only` | 页面可渲染，但文件内未引用任何 `#/api/*`，按钮/交互仅停留在本地状态、路由跳转、提示或静态展示。 |'
Add '| `placeholder` | 页面为“未启用/待接入/敬请期待”占位告警页，无 API 调用，无业务数据。 |'
Add '| `static_demo` | 页面主体为硬编码示例数组 / Mock 数据 / 演示选项，且未接真实 API。 |'
Add '| `missing_file` | 路由登记的组件文件在基线源码中不存在。 |'
Add ''
Add '### 0.2 按钮识别口径'
Add ''
Add '- 按钮清单来自清单文件 `pc-inventory.json` 的 `buttons` 字段（模板内 `@click` 文本与内联表达式抽取，本身为粗粒度）。'
Add '- 按钮 handler 分类：`api`=处理函数体内直接引用了已导入的 API 函数；`ui`=已定位处理函数但函数体未直接出现 API 调用（可能经嵌套函数/composable/子组件间接取数，需浏览器复验）；`empty`=清单中 handler 为空（动作可能绑定在子组件/弹出确认框内，静态未解析）；`unknown`=静态未能在文件内定位到处理函数定义。后三类均**不能据此判定为死按钮**。'
Add '- 静态分析只能识别“源码中是否存在 API 引用 / 处理函数绑定”，**不能代替浏览器真实交互**：未发起请求、权限拦截、运行时报错、子组件真实行为、接口契约是否对齐，均需在可运行环境中用浏览器/E2E 复验。'
Add '- `staticDataHits` 多为表单选项枚举、表格列定义、分类常量等硬编码结构，**不等于**伪造业务数据；是否为演示业务数据已在第 3 节逐条人工标注。'
Add '- 否定式注释（“无 mock / 禁 mock / 不展示模拟数据”）不计为 Mock 证据。'
Add ''

# ---------- 1. 总览统计 ----------
Add '## 1. 总览统计'
Add ''
$vc = $routes | Group-Object verdict
Add '| 判定 | 全量路由数 | 其中 PC |'
Add '|---|---|---|'
foreach ($g in ($vc | Sort-Object Name)) {
  $pcN = @($pc | Where-Object { $_.verdict -eq $g.Name }).Count
  Add ('| `' + $g.Name + '` | ' + $g.Count + ' | ' + $pcN + ' |')
}
Add ''
$bc = $j.summary.bucketCounts
Add ('- 路由分桶: PC=' + $bc.pc + '，/mobile=' + $bc.mobile + '，/mw=' + $bc.mw + '，/demos=' + $bc.demo + '，框架内核(_core/auth/profile)=' + $bc.core + '；全量合计 ' + $routes.Count + ' 条。')
$bt = ($pc | Measure-Object buttonsTotal -Sum).Sum
$ba = ($pc | Measure-Object buttonsApi -Sum).Sum
$bu = ($pc | Measure-Object buttonsUi -Sum).Sum
$bk = ($pc | Measure-Object buttonsUnknown -Sum).Sum
Add ('- PC 按钮（清单口径）: 可见/登记按钮合计 **' + $bt + '**；静态识别到接 API 的处理函数 **' + $ba + '**；仅 UI/空体 **' + $bu + '**；静态未解析（unknown，需浏览器复验）**' + $bk + '**。')
Add '- 说明: `api` 为保守口径（仅统计函数体直接出现的 API 引用）；`ui`/`empty` 不代表未接线——可能经嵌套函数、共享 composable 或子组件取数，须结合浏览器事件/网络面板复验。'
Add ''

# ---------- 2. PC 全量路由完成度表 ----------
Add '## 2. PC 全量路由静态完成度表（104 条）'
Add ''
Add '| # | 路径 | 标题 | 判定 | 组件文件 | API 文件 | API 引用点 | 按钮 总/API/UI·空/未解析 | 标记 |'
Add '|---:|---|---|---|---|---|---:|---|---|'
$i = 0
foreach ($r in ($pc | Sort-Object path)) {
  $i++
  $marks = @()
  if ($r.placeholderHits.Count) { $marks += '占位×' + $r.placeholderHits.Count }
  if ($r.mockHits.Count) { $marks += 'Mock×' + $r.mockHits.Count }
  if ($r.staticDataHits.Count) { $marks += '静态结构×' + $r.staticDataHits.Count }
  if ($r.todoHits.Count) { $marks += 'TODO×' + $r.todoHits.Count }
  if ($r.indirectApi.Count) { $marks += '间接接线' }
  $btn = $r.buttonsTotal.ToString() + '/' + $r.buttonsApi + '/' + $r.buttonsUi + '/' + $r.buttonsUnknown
  $api = if ($r.apiFiles.Count) { ($r.apiFiles -join ', ') } else { '—' }
  Add ('| ' + $i + ' | `' + (Esc $r.path) + '` | ' + (Esc $r.title) + ' | `' + $r.verdict + '` | `' + (Esc $r.file) + '` | ' + (Esc $api) + ' | ' + $r.apiCallsCount + ' | ' + $btn + ' | ' + (Esc ($marks -join '；')) + ' |')
}
Add ''

# ---------- 3. 问题候选清单 ----------
Add '## 3. UI_ONLY / 占位 / Mock / 假按钮 / 演示数据候选清单（附文件:行号）'
Add ''

Add '### 3.1 占位页（未启用 / 待接入，无业务数据）'
Add ''
Add '| 路径 | 标题 | 文件 | 证据（行号:内容） |'
Add '|---|---|---|---|'
foreach ($r in ($pc | Where-Object { $_.verdict -eq 'placeholder' })) {
  $ev = ($r.placeholderHits | ForEach-Object { [string]$_.line + ': ' + $_.text }) -join '；<br>'
  Add ('| `' + $r.path + '` | ' + (Esc $r.title) + ' | `' + (Esc $r.file) + '` | ' + (Esc $ev) + ' |')
}
Add ''

Add '### 3.2 仅页面骨架 / 无真实 API 接线（UI_ONLY）'
Add ''
Add '| 路径 | 标题 | 文件 | 说明 |'
Add '|---|---|---|---|'
foreach ($r in ($pc | Where-Object { $_.verdict -eq 'ui_only' })) {
  Add ('| `' + $r.path + '` | ' + (Esc $r.title) + ' | `' + (Esc $r.file) + '` | 文件内未引用 `#/api/*`，属框架自带示例/静态展示页，需浏览器复验。 |')
}
Add ''

Add '### 3.3 硬编码示例 / Mock 数据 / 演示面板（含接 API 页面内的局部演示子面板）'
Add ''
Add '| 路径 | 文件 | 类型 | 证据（行号:内容） |'
Add '|---|---|---|---|'
# workspace
$ws = $pc | Where-Object { $_.path -eq '/workspace' }
Add ('| `/workspace` | `' + (Esc $ws.file) + '` | 静态示例待办 | 第128行 `const todoItems = ref<WorkbenchTodoItem[]>([...])` 硬编码待办；第259行渲染 `<WorkbenchTodo :items="todoItems" title="待办事项" />`，无 API 拉取。 |')
# grid mock
$grid = $pc | Where-Object { $_.path -eq '/site/grid/mgmt' }
Add ('| `/site/grid/mgmt`（及镜像 `/objectives/assessment-monthly/mirror/grid-mgmt`） | `' + (Esc $grid.file) + '` | 局部 Mock 演示面板 | 第8-9行注释“三违记录…数据源为 mock（演示 UI）…不请求 GET /violations/by-grid（未实现 TODO）”；第500行起 mock 区块；第526-528行 `getMockViolations` 与 mock 数据池；第576/580/584行写入 `violationList`；第833-837行抽屉标题“演示数据 / 示例数据（未入库）”。其余网格管理主体仍接真实 API。 |')
Add ''

Add '### 3.4 未实现 / 仅提示的按钮（“开发中 / 演示 / 未接入真实流程”）'
Add ''
Add '| 路径 | 文件:行号 | 按钮/动作 | 证据 |'
Add '|---|---|---|---|'
Add '| `/overview/assessment-analysis` | `views/analysis/assessment/index.vue:83` | 导出报告 | `message.info` 提示“报告导出功能开发中”；导出动作未接真实文件/接口。 |'
Add '| `/standards/library`（文件库，隐藏路由） | `views/hse/documents/library/index.vue:298` | AI 分析 | `handleAiAnalysis` → `message.info(...（功能开发中）)`。 |'
Add '| `/hazards/special-inspection` | `views/hazards/special-inspection/index.vue:325-330` | 下载模板 / 导入 / 导出 | 注释“未实现操作明确标记禁用（导入/导出/下载模板待后续版本）”，`downloadTemplate/import/export` 置 `disabled: true`。 |'
Add '| `/hse/assessment-rule` | `views/hse/assessment-rule/index.vue:559-574` | 未接入指标的自动扣分 | `PENDING_HINT` 提示“暂不会自动扣分”；`pending_data/no_table` 状态为来源待完善/表待建设，相关指标未接入真实扣分链路（页面其余规则 CRUD 已接线）。 |'
Add '| （孤儿示例页，未挂路由） | `views/hse/overview/index.vue:60-71,274` | 下载模板/导入/导出/新增 | 离散 message 演示动作，注释“仅用于演示动作状态，非真实业务数据”，按钮均为“演示，未接入真实…”提示；该组件不在 `pc-inventory.json` 路由表内。 |'
Add ''

Add '### 3.5 框架自带示例 / 演示页（非业务模块，不计入业务完成度）'
Add ''
Add '- `/analytics`（`views/dashboard/analytics/index.vue`）: Vben 自带分析页，图表子组件均为本地示例，无 `#/api`。'
Add '- `/workspace`（`views/dashboard/workspace/index.vue`）: Vben 自带工作台，待办/项目为硬编码示例（见 3.3）。'
Add '- `/demos/naive`、`/demos/table`、`/demos/form`: 框架演示页（`/demos/form` 仅调用菜单示例 API 做表单演示）。'
Add '- `_core` 内核: `/auth/login`（含 `MOCK_USER_OPTIONS` 演示账号选项，`views/_core/authentication/login.vue:16`）、验证码/二维码/忘记密码/注册、`/profile` 均为框架外壳，业务登录以 `#/api/core/auth` 为准；这些不属于 14 类业务模块。'
Add ''

# ---------- 4. 14 类模块覆盖对照 ----------
Add '## 4. 用户点名 14 类模块 × PC 路由覆盖对照'
Add ''
Add '| # | 用户模块 | PC 菜单/路由 | 覆盖结论 | 对应路由（节选） |'
Add '|---:|---|---|---|---|'
$map = @(
  @('1','安全总览 / 看板','有 PC 页面','已覆盖（含总览、领导看板、BI、驾驶风险中心等）','/overview/safety-overview；/overview/leader-dashboard；/overview/bi；/overview/executive-cockpit(隐藏)；/overview/driver-risk-center；/overview/accident-analysis'),
  @('2','隐患管理','有 PC 页面','已覆盖（清单 + 专项检查 + 详情）','/hazards/list；/hazards/special-inspection；/hazards/special-inspection/:id(隐藏)'),
  @('3','巡检管理（检查任务/计划/网格巡查）','有 PC 页面','已覆盖（检查任务/计划 + 网格巡查管理/归属/台账）','/inspection/tasks；/inspection/plans；/inspection/tasks/detail/:id(隐藏)；/site/grid/mgmt；/site/grid/attribution；/site/grid/attributed；/ledger/grid'),
  @('4','事故管理','有 PC 页面','已覆盖（事故台账 + 事故分析中心）','/accidents；/overview/accident-analysis'),
  @('5','三违管理','有 PC 页面','已覆盖（候选/记录/分析/考核/台账）；注意网格页三违记录抽屉为本地 Mock（见 3.3）','/site/violation/candidates；/site/violation/records；/site/violation/analysis；/site/violation/assessment；/ledger/violation'),
  @('6','培训管理','有 PC 页面','已覆盖（计划/记录/考试结果/证书/考核/台账）；部分考核子页隐藏','/training/plans；/training/records-manage；/training/exam-results；/training/certificates；/training/assessments(隐藏)；/training/comprehensive(隐藏)；/ledger/training'),
  @('7','应急管理','有 PC 页面','已覆盖（预案/演练/物资/队伍/事件）；事件页隐藏','/emergency/plans；/emergency/drills；/emergency/materials；/emergency/teams；/emergency/events(隐藏)'),
  @('8','人员管理','有 PC 页面','已覆盖（员工/档案/花名册导入/超龄人员）','/personnel/employee；/personnel/profile；/personnel/import；/personnel/over-age'),
  @('9','组织机构管理','有 PC 页面','已覆盖（组织/部门、岗位）','/personnel/departments；/personnel/positions'),
  @('10','任务和待办','**无独立 PC 菜单/路由**','**缺失（PC 侧）**：无“待办中心/我的任务”业务页面。`/workspace` 待办为框架硬编码示例；`/inspection/tasks` 是检查任务业务页；`/mw/task`、`/mobile/*` 为移动原型，不计 PC。','—（无对应 PC 业务路由）'),
  @('11','统计分析','有 PC 页面','已覆盖（三违/事故/考核/指标/驾驶风险等分析看板）','/site/violation/analysis；/overview/accident-analysis；/overview/assessment-analysis；/overview/executive-cockpit；/overview/bi；/objectives/assessment-scoring'),
  @('12','报表及导出','**无独立“报表中心/导出报表”PC 菜单**','**部分缺失**：无通用报表台账/报表中心页面；导出动作分散在各 CRUD 页内（列表/明细按钮），`/company/report-generate` 为 AI 报告生成，`/objectives/assessment-excel` 为隐藏的 Excel 导入导出；部分导出按钮仍为“开发中/演示”（见 3.4）。','（无独立报表路由；导出散见各业务页）'),
  @('13','系统管理','有 PC 页面','已覆盖（用户/角色/审计日志；制度标准另立模块）','/system/users；/system/roles；/system/audit；/standards/regulations；/standards/library(隐藏)；/standards/review(隐藏)'),
  @('14','其他实际存在模块','有 PC 页面','已存在：保险(人员/车辆/其他)、目标责任书与考核、风险分级管控(清单/地图)、站点(消防设施/转运站/车辆三检/驾驶员)、标准条款库、企业 AI 助手、通知/告警中心、文档库、安全文化、费用预算等','/insurance/*；/objectives/*；/risk/list；/risk/map；/site/fire-facility；/site/transfer-stations；/site/vehicle-checks；/site/driver/*；/standards/*；/company/*；/hse/alerts；/hse/notifications')
)
foreach ($m in $map) {
  Add ('| ' + $m[0] + ' | ' + $m[1] + ' | ' + $m[2] + ' | ' + $m[3] + ' | ' + $m[4] + ' |')
}
Add ''
Add '### 4.1 缺失/仅原型/仅后端侧提示'
Add ''
Add '- **任务和待办（PC）**: 无独立业务菜单与路由；现有待办仅 `/workspace` 硬编码示例，真实待办/任务中心在 PC 侧未落地。'
Add '- **报表及导出（PC）**: 无独立报表中心/报表台账路由；未见通用报表配置/批量导出菜单；导出为各页面内联按钮，且个别按钮标注“开发中/演示未接入”。'
Add '- **移动/隐藏原型**: `/mobile/*`（14 条）、`/mw/*`（12 条）为移动端/WPS 原型，按任务要求排除出 PC 完成度统计，仅在此注明存在；其中 `/mw/rectify`、`/mw/review`、`/mw/task` 经 `record-list.vue` 子组件间接接 `#/api/mw`，`/mobile/me` 仅退出登录，`/mobile/inspection/start|capture|issue` 等静态程度需在移动端另行复验。'
Add '- **后端接口未全部上 PC**: 清单含后端路由 505 条（含 `/api/admin/outbox/*` 等运维管理接口），并非都有对应 PC 菜单；本报告仅对前端静态可见性负责，后端接口→页面的逐一映射不在本次静态审计范围。'
Add ''

# ---------- 5. 产物与复核 ----------
Add '## 5. 产物路径与复核建议'
Add ''
Add '- 结构化结果: `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-frontend\\frontend-static-analysis.json`'
Add '- 本报告: `F:\\HSE-PC-FRONTEND-COMPLETION-01\\working\\static-frontend\\FRONTEND-STATIC-ANALYSIS.md`'
Add '- 分析脚本（只读扫描）: `working\\static-frontend\\analyze.ps1`；报告生成脚本: `working\\static-frontend\\build-report.ps1`'
Add ''
Add '### 5.1 静态分析不能替代的复验项'
Add ''
Add '1. 每个 `wired` 页面需在可运行环境登录后，逐条复验查询/筛选/分页/刷新/新增/编辑/删除/导出是否真实发起请求并落库。'
Add '2. `unknown` 按钮（静态未解析）需结合浏览器事件面板与网络面板确认是否真实接线，不得据本报告判为死按钮。'
Add '3. 权限码/行级数据范围、空库装配、并发防重、导入导出真实文件链路需在 E2E/接口层复验。'
Add '4. 3.3/3.4 标注的 Mock、演示面板、开发中按钮，需产品确认是否在首发范围内下线或替换为真实接口。'
Add ''

Set-Content -LiteralPath $mdPath -Value $sb.ToString() -Encoding UTF8
Write-Output ('MD written: ' + $mdPath)
Write-Output ('PC routes: ' + $pc.Count + '; total routes: ' + $routes.Count)
