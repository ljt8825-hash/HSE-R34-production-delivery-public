# PC-FRONTEND-INVENTORY — PC 前端全量菜单/路由/页面/模块静态清单

- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`
- **基线**：仓库 `ljt8825-hash/HSE`；候选分支 `integration/hse-go-live-acceleration-03`；HEAD `6a8889649e1d0484aa800010bfd473417ada8596`；Tree `75ae5b66c65ed1cd53a1af283094761b604ee0b4`；Parent `f1517b8996484d9effd83282116a7981562f5d5e`。
- **提取脚本**：`scripts/extract-pc-inventory.cjs`；机器可读结果 `evidence/pc-inventory.json`。
- **提取口径**：TS AST 解析 `src/router/routes/modules/*.ts` 与 `core.ts`（23 个路由文件），解析 `src/api/**/*.ts` 的 `requestClient` 定义，解析 `server/app.js` 的 `app.use('/api/...')` 挂载及局部 require 图；页面按钮来自各 `.vue/.tsx/.ts` 模板中的 `<button>` 标签。
- **说明**：本清单是“代码中存在什么”的静态事实，不代表真实交互已通过；真实浏览器结果见 `PC-BROWSER-E2E-REPORT.md` 与 `PC-MODULE-STATUS.md`。

## 1. 自动提取总量

| 对象 | 数量 | 说明 |
|---|---:|---|
| 路由文件 | 23 | `router/routes/modules` 22 个 + `core.ts` |
| 路由叶子记录 | 140 | 含动态参数路由、隐藏路由、移动原型路由 |
| 去重页面组件 | 129 | 同一组件被多路由复用（镜像页/别名页） |
| PC 路由（剔除认证/移动/原型/示例内核后） | 105 | 其中静态可直达 102，带参数 3 |
| 非 PC 路由（认证/移动/原型/示例/关于） | 35 | Authentication 5、MobileRoot 13、MwRoot 12、MobileLogin 1、Demos 3、VbenAbout 1；不计入 PC 首发 |
| 隐藏菜单路由（全部） | 63 | 隐藏仅指 `hideInMenu`，不等于不可访问 |
| 公共忽略鉴权路由（全部） | 13 | `meta.ignoreAccess`，只含明确声明者 |
| 前端 SDK/API 文件（含端点定义） | 59 | 扫描到 requestClient 端点定义 719 条（与后端深度扫描的 719 条一致） |
| 后端挂载（app.use）带路由文件 | 73 | 另有无独立路由文件挂载/兼容路由 |
| 后端局部 require 路由文件 | 72 | 静态局部图能发现的路由文件；深度扫描覆盖 154 个文件/1347 条后端路由（见 `working/static-backend/`） |
| 后端路由（脚本直接提取） | 505 | 仅局部 require 图内可解析部分，不等同后端总数 |
| 全部 Vue 视图 | 185 | `src/views` 下 `.vue/.tsx/.ts` 视图/子组件统计口径见脚本 |
| 未被路由直接引用的 Vue 视图（孤儿/子组件） | 51 | 含页面子组件、弹窗组件及未挂路由页面（如 `views/hse/reports/index.vue`） |

## 2. PC 模块（路由顶层分组）汇总

| 顶层模块 | 中文标题 | PC 叶子路由 | 菜单可见 | 隐藏 | 按钮（静态提取） | API import 引用 |
|---|---|---:|---:|---:|---:|---:|
| HseObjectives | 目标职责 | 27 | 10 | 17 | 216 | 35 |
| HseSite | 现场管理 | 13 | 12 | 1 | 100 | 21 |
| HseOverview | 安全总览 | 8 | 7 | 1 | 40 | 8 |
| HsePersonnel | 人员管理 | 6 | 6 | 0 | 49 | 8 |
| HseStandards | 制度标准 | 6 | 1 | 5 | 44 | 8 |
| HseTraining | 培训考核 | 6 | 4 | 2 | 33 | 9 |
| HseEmergency | 应急管理 | 5 | 4 | 1 | 42 | 5 |
| HseAdvanced | 高级分析 | 3 | 2 | 1 | 4 | 1 |
| HseHazards | 隐患治理 | 3 | 2 | 1 | 39 | 8 |
| InspectionCenter | 检查管理 | 3 | 2 | 1 | 21 | 6 |
| HseInsurance | 保险管理 | 3 | 3 | 0 | 31 | 3 |
| HseSystem | 系统管理 | 3 | 3 | 0 | 21 | 3 |
| LedgerCenter | 台账中心 | 3 | 3 | 0 | 16 | 4 |
| Dashboard | 概览 | 2 | 2 | 0 | 0 | 0 |
| HseRisk | 风险管控 | 2 | 2 | 0 | 14 | 2 |
| CompanyKnowledgeQa | 企业知识问答 | 1 | 1 | 0 | 2 | 1 |
| CompanyExcelAnalysis | Excel 数据分析 | 1 | 1 | 0 | 3 | 1 |
| CompanyDocumentParse | 文档解析 | 1 | 1 | 0 | 3 | 1 |
| CompanyInspectionAnalysis | 检查数据分析 | 1 | 1 | 0 | 2 | 1 |
| CompanyReportGenerate | 报告生成 | 1 | 1 | 0 | 6 | 1 |
| Accidents | 事故管理 | 1 | 1 | 0 | 29 | 1 |
| HseWorkflow | 工作流引擎 | 1 | 0 | 1 | 6 | 1 |
| HseEmployeeImportV2 | 员工花名册导入 | 1 | 0 | 1 | 14 | 1 |
| HseBatchImport | 批量导入 | 1 | 0 | 1 | 12 | 1 |
| HseAlerts | 告警中心 | 1 | 0 | 1 | 8 | 1 |
| HseNotificationsLegacy | 通知中心 | 1 | 0 | 1 | 8 | 1 |
| Profile | 个人中心 | 1 | 0 | 1 | 0 | 0 |

## 3. 用户指定 14 个检查范围在 PC 的实际落地映射

| # | 检查范围 | PC 菜单/路由（实际代码） | 结论 |
|---|---|---|---|
| 1 | 安全总览 | `/overview/safety-overview`（菜单）、`/overview/leader-dashboard`；`/overview/executive-cockpit`（隐藏）、`/overview/bi`、`/overview/driver-risk-center`、`/overview/accident-analysis`、`/overview/assessment-analysis`、`/overview/notifications` 等 | 有页面与部分真实 API；BI/驾驶舱/驾驶员风险中心存在 Schema 500 |
| 2 | 隐患管理 | `/hazards/list`、`/hazards/special-inspection`、`/hazards/...`（详见附表） | 页面/创建/列表/JSON 验证通过；已验收隐患闭环基线未改 |
| 3 | 巡检管理 | `/inspection/plans`、`/inspection/tasks`（检查中心另有镜像/台账页） | 页面/查询/API 可用；表单必填责任人下拉在隔离种子下无选项，写未完成 |
| 4 | 事故管理 | `/accidents` | 页面/创建/列表刷新验证通过 |
| 5 | 三违管理 | `/site/violation/records`、`/site/violation/candidates`、`/site/violation/assessment`、`/site/violation/analysis`、`/ledger/violation` 等 | 记录写到达 PG/列表（POST 状态受 429 干扰）；分析/考核/候选页存在缺表缺列 500 |
| 6 | 培训管理 | `/training/plans`、`/training/records-manage`、`/training/exam-results`、`/training/certificates` 等 | 计划/记录创建→PG→刷新可见；考试/证书仅只读列表 |
| 7 | 应急管理 | `/emergency/plans`、`/emergency/materials`、`/emergency/...` | 物资写入→PG→刷新可见；预案创建表单未完成；演练表缺表 500 |
| 8 | 人员管理 | `/personnel/employee`、`/personnel/profile`、`/personnel/import`、`/personnel/over-age` 等 | 列表/API 可用；员工创建落库但刷新可见未取得证据；第二写路径未验证 |
| 9 | 组织机构管理 | `/personnel/departments`、`/personnel/positions` | 部门树/岗位列表真实；部门创建落库但刷新可见未取得证据；岗位因部门下拉空数据被阻塞 |
| 10 | 任务和待办 | 无独立 PC 菜单/路由；`/workspace` 待办为静态示例；`/inspection/tasks` 属检查业务口径 | PC 前端未接入 `/api/hse/todos`、`/api/hse/tasks`；后端接口存在且部分 500（路由顺序） |
| 11 | 统计分析 | `/overview/bi`、`/overview/executive-cockpit`、`/overview/accident-analysis`、`/overview/assessment-analysis`、`/site/violation/analysis` 等 | 事故/考核/领导看板真实 200；BI、驾驶舱、三违分析部分 500 |
| 12 | 报表及导出 | 无独立报表中心菜单；`views/hse/reports/index.vue` 已实现但未注册路由；`/company/report-generate` 为 AI 报告；导出分散在各页 | 报表中心 API_ONLY + 页面路由隔离；已在规章制度页验证真实 CSV 下载（130B 非空） |
| 13 | 系统管理 | `/system/users`、`/system/roles`、`/system/audit` 等 | 用户/角色创建→PG→刷新可见；审计日志真实有本轮操作记录 |
| 14 | 其他实际存在模块 | 目标职责 HseObjectives（27 叶路由，含考核/预算/安全文化/责任书）、制度标准（6）、保险（3）、台账中心（3）、现场管理（13）、风险管控（2）、工作流（1）、通知告警、批量导入、AI 知识问答等 | 部分有真实写入通过（风险清单、规章制度）；安全文化/预算等存在缺列或页面异常；其余见附表/矩阵 |

## 4. PC 全部路由逐条清单（程序提取）

> 字段：路径 ｜ 中文标题 ｜ 组件 ｜ 菜单 ｜ authority ｜ 模板按钮标签 ｜ 引入的前端 API 模块。按钮为模板中提取的标签，是否真正调用 API/落库须看交互矩阵与 E2E 报告。

| # | 顶层模块 | 路径 | 标题 | 组件 | 菜单 | authority | 按钮（静态） | API 引入 |
|---:|---|---|---|---|---|---|---:|---|
| 1 | Accidents | `/accidents` | 事故管理 | `views/accidents/index.vue` | 可见 | admin,group_admin,hse_manager,township_manager | 查看 / 编辑 / 删除 / 关闭 / 保存 / 开始调查 / 开始处理 / 结案 / 维护调查记录 / 编辑 / 编辑 / 删除 / 上传附件 / 下载 | #/api/hse/accident |
| 2 | CompanyDocumentParse | `/company/document-parse` | 文档解析 | `views/company/document-parse/index.vue` | 可见 | admin,group_admin,grid_inspector,hse_manager,township_manager,viewer | 选择文件（.pdf / .docx / .txt / .md，≤20MB；.do / 开始解析 / 清空 | #/api/company-ai |
| 3 | CompanyExcelAnalysis | `/company/excel-analysis` | Excel 数据分析 | `views/company/excel-analysis/index.vue` | 可见 | admin,group_admin,grid_inspector,hse_manager,township_manager,viewer | 选择文件（.xlsx / .xls / .xlsm / .csv，≤20MB） / 开始分析 / 清空 | #/api/company-ai |
| 4 | CompanyInspectionAnalysis | `/company/inspection-analysis` | 检查数据分析 | `views/company/inspection-analysis/index.vue` | 可见 | admin,group_admin,grid_inspector,hse_manager,township_manager,viewer | 开始分析 / 清空 | #/api/company-ai |
| 5 | CompanyKnowledgeQa | `/company/knowledge-qa` | 企业知识问答 | `views/company/knowledge-qa/index.vue` | 可见 | admin,group_admin,grid_inspector,hse_manager,township_manager,viewer | 提问 / 清空 | #/api/company-ai |
| 6 | CompanyReportGenerate | `/company/report-generate` | 报告生成 | `views/company/report-generate/index.vue` | 可见 | admin,group_admin,grid_inspector,hse_manager,township_manager,viewer | 按报告类型自动 / 自定义章节 / 生成报告 / 清空 / 复制全文 / 下载 Markdown | #/api/company-ai |
| 7 | Dashboard | `/analytics` | 分析页 | `views/dashboard/analytics/index.vue` | 可见 |  |  |  |
| 8 | Dashboard | `/workspace` | 工作台 | `views/dashboard/workspace/index.vue` | 可见 |  |  |  |
| 9 | HseAdvanced | `/hse-advanced/iot` | IoT物联网 | `views/hse/iot/index.vue` | 可见 | admin |  |  |
| 10 | HseAdvanced | `/hse-advanced/risk-profile/:employeeId` | 员工风险画像详情 | `views/hse/risk-profile-detail/index.vue` | 隐藏 | admin,hse_manager | ← 返回 / 日 / 周 / 月 | #/api/hse/risk-profile-detail |
| 11 | HseAdvanced | `/hse-advanced/supply-chain` | 供应链安全 | `views/hse/supply-chain/index.vue` | 可见 | admin |  |  |
| 12 | HseAlerts | `/hse/alerts` | 告警中心 | `views/hse/alerts/index.vue` | 隐藏 | admin | 导出 / 批量处置 / 查看 / 开始处置 / 处置完成 / 取消 / 确认提交复查 / { detailDrawerVisible = false; if (detai | #/api/hse/alerts |
| 13 | HseBatchImport | `/hse/batch-import/tasks` | 导入任务 | `views/hse/batch-import/index.vue` | 隐藏 | admin | 搜索 / 重置 / 详情 / 下载模板 / 开始预检查 / 取消 / 确认执行 / 完成 / 确认执行 / 0 && canRetry" @click="handleRetryAll" > / 重试 | #/api/hse/batch-import |
| 14 | HseEmergency | `/emergency/drills` | 应急演练 | `views/emergency/drills/index.vue` | 可见 | admin,hse_manager | 查看 / 评估/整改 / 编辑 / 删除 / 关闭 / 保存 / 移除 / 添加问题 / 关闭 / 保存 | #/api/hse/emergency |
| 15 | HseEmergency | `/emergency/events` | 应急事件 | `views/emergency/events/index.vue` | 隐藏 | admin,hse_manager | 查看 / 编辑 / 处置 / 归档 / 删除 / 关闭 / 保存 / 取消 / 保存 | #/api/hse/emergency |
| 16 | HseEmergency | `/emergency/materials` | 应急物资 | `views/emergency/materials/index.vue` | 可见 | admin,hse_manager | 查看 / 编辑 / 删除 / 保存 / 取消 / 关闭 / 保存 | #/api/hse/emergency |
| 17 | HseEmergency | `/emergency/plans` | 应急预案 | `views/emergency/plans/index.vue` | 可见 | admin,hse_manager | 查看 / 版本 / 编辑 / 删除 / 关闭 / 保存 / 关闭 / 登记版本 | #/api/hse/emergency |
| 18 | HseEmergency | `/emergency/teams` | 应急队伍 | `views/emergency/teams/index.vue` | 可见 | admin,hse_manager | 一键生成队伍 / 查看 / 编辑 / 删除 / 关闭 / 保存 / 关闭 | #/api/hse/emergency |
| 19 | HseEmployeeImportV2 | `/hse/employee-import-v2/list` | 批次管理 | `views/hse/employee-import-v2/index.vue` | 隐藏 | admin | 从目录导入 / 更多操作 / 重置 / 查看 / 删除 / 刷新 / p.status === 'pending')" @click="handleB / 确认入库 / 审核 / 取消 / 确定 / 刷新列表 / f.imported)" @click="confirmImportAll" > / 导入并入库 | #/api/hse/employee-import-v2 |
| 20 | HseHazards | `/hazards/list` | 隐患清单 | `views/hazards/index.vue` | 可见 | admin,group_admin,hse_manager,production,township_manager,viewer | 统计分析 / 隐患提醒 / 查看 / 编辑 / 整改 / 提交复查 / 复查通过 / 复查不合格 / 正式关闭 / 只读 / 删除 / 关闭 / 保存 / 取消 | #/api/hse/employee<br>#/api/hse/goals<br>#/api/hse/hazard |
| 21 | HseHazards | `/hazards/special-inspection` | 专项检查 | `views/hazards/special-inspection/index.vue` | 可见 | admin,hse_manager | 详情 / 生成任务 / 删除 / 取消 / 创建 | #/api/hse/goals<br>#/api/hse/special-inspection<br>#/api/request |
| 22 | HseHazards | `/hazards/special-inspection/:id` | 专项检查详情 | `views/hazards/special-inspection/detail.vue` | 隐藏 | admin,hse_manager | 返回列表 / 返回 / 生成任务 / 开始 / 完成 / 新增检查记录 / 取消 / 确认完成 / 合格 / 不合格 / 待定 / 不适用 / 取消 / 保存 | #/api/hse/employee<br>#/api/hse/special-inspection |
| 23 | HseInsurance | `/insurance/other` | 其他保险 | `views/insurance/other/index.vue` | 可见 | admin | 导入保单 / 查看 / 编辑 / 查看文档 / 删除 / 关闭 / 保存 / 选择 PDF 文件 / 取消 / 应用到新建 | #/api/hse/insurance |
| 24 | HseInsurance | `/insurance/personnel` | 人员保险 | `views/insurance/personnel/index.vue` | 可见 | admin | 保单管理 / 查看 / 编辑 / 删除 / 上传附件 / 下载 / 删除 / 关闭 / 保存 / 导入保单 / 查看 / 编辑 / 删除 / 选择 PDF 文件 | #/api/hse/insurance |
| 25 | HseInsurance | `/insurance/vehicle` | 车辆保险 | `views/insurance/vehicle/index.vue` | 可见 | admin | 查看 / 编辑 / 删除 / 关闭 / 保存 | #/api/hse/insurance |
| 26 | HseNotificationsLegacy | `/hse/notifications` | 通知中心 | `views/hse/notifications/index.vue` | 隐藏 | admin | 导出 / 全部已读 / 清空通知 / 标为已读 / 查看详情 / 删除 / 标为已读 / 删除 | #/api/hse/notifications |
| 27 | HseObjectives | `/objectives/assessment` | 责任制及考核 | `views/objectives/assessment/index.vue` | 隐藏 | admin | 查看 / 编辑 / 删除 / 取消 / 保存 | #/api/hse/employee<br>#/api/hse/goals |
| 28 | HseObjectives | `/objectives/assessment-cycles` | 考核周期 | `views/hse/assessment-monthly/cycles.vue` | 隐藏 | admin | 自动生成本月周期 / 启动 / 详情 / 删除 / 取消 / 创建 | #/api/hse/assessment-monthly |
| 29 | HseObjectives | `/objectives/assessment-deduction-review` | 扣分审核 | `views/hse/assessment-monthly/deduction-review.vue` | 隐藏 | admin | 批量通过 / 通过 / 驳回 / 恢复自动 / 详情 / 取消 / 取消 / 确定恢复 | #/api/hse/assessment-monthly |
| 30 | HseObjectives | `/objectives/assessment-excel` | Excel导入导出 | `views/hse/assessment-monthly/excel.vue` | 隐藏 | admin | 导出 / 导出考核结果 / 导入 / 下载模板 / 开始导入 | #/api/hse/assessment-monthly |
| 31 | HseObjectives | `/objectives/assessment-freeze` | 结果冻结 | `views/hse/assessment-monthly/freeze.vue` | 隐藏 | admin | 冻结考核结果 / 解冻考核周期 / 刷新状态 / 取消 / 确认解冻 | #/api/hse/assessment-monthly |
| 32 | HseObjectives | `/objectives/assessment-monthly/mirror/driver-monthly` | 驾驶员-月度考核 | `views/site/driver/monthly/index.vue` | 隐藏 | admin | 同步花名册人员 / 查看 / 编辑 / 删除 / 弹窗编辑 / 关闭 / 保存 / 下载不匹配记录 / 关闭 | #/api/hse/employee-profile<br>#/api/hse/site |
| 33 | HseObjectives | `/objectives/assessment-monthly/mirror/grid-ledger` | 网格长巡查台账 | `views/ledger/grid/index.vue` | 隐藏 | admin | 表格清空 / 批量删除 / 退出定位 / 关闭 / 保存 | #/api/hse/site |
| 34 | HseObjectives | `/objectives/assessment-monthly/mirror/grid-mgmt` | 网格长巡查管理 | `views/site/grid/index.vue` | 隐藏 | admin | 批量删除 / 查看 / 编辑 / 删除 / 关闭 / 保存 | #/api/hse/employee<br>#/api/hse/site |
| 35 | HseObjectives | `/objectives/assessment-monthly/mirror/safety-culture` | 安全文化建设 | `views/hse/safety-culture/index.vue` | 隐藏 | admin | 新增台账 / 增加列 / 删除列 / 查看 / 编辑 / 删除 / 关闭 / 开始导入 / 增加活动项 / 删除 / 取消 / 保存 | #/api/hse/safety-culture |
| 36 | HseObjectives | `/objectives/assessment-monthly/mirror/training-records` | 培训记录 | `views/ledger/training/index.vue` | 隐藏 | admin | 查询 / 导入月度台账 / 批量编辑 / 批量删除 / 查看 / 编辑 / 删除 / 关闭 / 保存 / AI 识图 | #/api/hse/training<br>#/api/trainingOcr |
| 37 | HseObjectives | `/objectives/assessment-monthly/mirror/transfer-stations` | 转运站管理 | `views/site/transfer-stations/index.vue` | 隐藏 | admin | 批量删除 / 查看 / 编辑 / 删除 / 编辑 / 关闭 / 保存 | #/api/hse/checkLedger |
| 38 | HseObjectives | `/objectives/assessment-monthly/mirror/violation-analysis` | 三违分析 | `views/analysis/violation/index.vue` | 隐藏 | admin | 0" size="small" type="warning" ghost @cl / 查看 / 关闭 / 开始导入 / 归到该员工 / 确无此人 / 撤销 / 关闭 | #/api/hse/assessment-monthly<br>#/api/hse/sanwei-analysis |
| 39 | HseObjectives | `/objectives/assessment-monthly/mirror/violation-assessment` | 三违管理考核 | `views/hse/violation-assessment/index.vue` | 隐藏 | admin | 保存 / 刷新 / 增加列 / 删除列 | #/api/hse/assessment-monthly<br>#/api/hse/violation-assessment |
| 40 | HseObjectives | `/objectives/assessment-monthly/mirror/violation-ledger` | 三违台账 | `views/ledger/violation/index.vue` | 隐藏 | admin | 刷新 | #/api/hse/site |
| 41 | HseObjectives | `/objectives/assessment-monthly/portal` | 月度考核门户 | `views/hse/assessment-portal/index.vue` | 可见 | admin |  | #/api/hse/assessment-monthly<br>#/api/hse/assessment-rule |
| 42 | HseObjectives | `/objectives/assessment-monthly/workbench` | 考核工作台 | `views/hse/assessment-monthly/index.vue` | 隐藏 | admin |  | #/api/hse/assessment-monthly |
| 43 | HseObjectives | `/objectives/assessment-rule` | 扣分规则库 | `views/hse/assessment-rule/index.vue` | 可见 | admin | 使用说明 / 编辑 / 查看 / 删除 / 保存类别上限 / ＋ 增加行 / 批量删除 / 刷新 / 保存 / 取消 / 编辑 / 删除 / 保存类别上限 / ＋ 增加行 | #/api/hse/assessment-rule |
| 44 | HseObjectives | `/objectives/assessment-scoring` | 自动评分 | `views/hse/assessment-monthly/scoring.vue` | 隐藏 | admin | 增加列 / 删除列 / 导出 / 刷新进度 / 执行评分 / 查看 | #/api/hse/assessment-monthly<br>#/api/hse/assessment-rule<br>#/api/hse/violation-assessment |
| 45 | HseObjectives | `/objectives/assessment-targets` | 考核对象 | `views/hse/assessment-monthly/targets.vue` | 隐藏 | admin | 同步对象 / 移除对象 / 移除 / 取消 / 添加 | #/api/hse/assessment-monthly |
| 46 | HseObjectives | `/objectives/budget/annual` | 年度预算 | `views/objectives/budget/annual-budget/index.vue` | 可见 | admin | 引用价格库 / 导出 |  |
| 47 | HseObjectives | `/objectives/budget/expenditure` | 安全费用支出 | `views/objectives/budget/expenditure/index.vue` | 可见 | admin | 批量删除 / 查看 / 编辑 / 删除 / 取消 / 保存 | #/api/hse/goals |
| 48 | HseObjectives | `/objectives/budget/material-price` | 物资价格库 | `views/objectives/budget/material-price/index.vue` | 可见 | admin | 刷新 / 导出 / 导入物资 / 批量删除 / 增加 / 查看 / 删除 / 元（自动 ÷10000 转为万元） / 万元（直接导入） / 取消 / 确定 / 弹窗编辑 / 关闭 |  |
| 49 | HseObjectives | `/objectives/budget/monthly-plan` | 月度购买计划 | `views/objectives/budget/monthly-plan/index.vue` | 可见 | admin | 从价格库添加 / 取消 / 确定添加 / 新增行 / 预算表 / 安全支出申请表模板 / 一键下载 / 删除 / 上传文件 / 下载 / 删除 | #/api/hse/fileRecords |
| 50 | HseObjectives | `/objectives/committee` | 安全人员及安委会 | `views/objectives/committee/index.vue` | 可见 | admin,hse_manager,township_manager | 查看 / 下载模板 / 导入 / 新增活动 / 查看 / 编辑 / 删除 / 移除 / 上传 PDF / 取消 / 保存 | #/api/hse/employee<br>#/api/hse/goals |
| 51 | HseObjectives | `/objectives/responsibility` | 目标责任书管理 | `views/objectives/responsibility/index.vue` | 可见 | admin,hse_manager,township_manager | 对账差异 / 批量删除 / 列表视图 / 卡片视图 / 查看 / 编辑 / 删除 / 查看 / 删除 / 取消 / 保存 / 下载导入模板 / 选择文件（.xlsx / .xls / .csv） / 关闭 | #/api/hse/goals |
| 52 | HseObjectives | `/objectives/safety-culture` | 安全文化建设 | `views/hse/safety-culture/index.vue` | 可见 | admin | 新增台账 / 增加列 / 删除列 / 查看 / 编辑 / 删除 / 关闭 / 开始导入 / 增加活动项 / 删除 / 取消 / 保存 | #/api/hse/safety-culture |
| 53 | HseObjectives | `/objectives/target-version` | 目标责任书版本管理 | `views/objectives/target-version/index.vue` | 可见 | admin | 详情 / 配置指标 / 编辑 / 生效 / 归档 / 废止 / 删除 / 取消 / 保存 / 取消 / 保存指标 | #/api/hse/target-version |
| 54 | HseOverview | `/overview/accident-analysis` | 事故分析中心 | `views/analysis/accident/index.vue` | 可见 | admin,hse_manager | 刷新数据 / 重置 / 查询 / 导出CSV / 风险画像 / 风险画像 | #/api/hse/accident-analysis |
| 55 | HseOverview | `/overview/assessment-analysis` | 考核分析中心 | `views/analysis/assessment/index.vue` | 可见 | admin,hse_manager | 导出报告 | #/api/hse/assessment-analysis |
| 56 | HseOverview | `/overview/bi` | BI数据看板 | `views/hse/bi/index.vue` | 可见 | admin,group_admin,hse_manager | 刷新数据 / 公司巡查 / 乡镇巡查 | #/api/hse/bi |
| 57 | HseOverview | `/overview/driver-risk-center` | 驾驶员风险中心 | `views/hse/driver-risk-center/index.vue` | 可见 | admin | 重新计算风险快照 | #/api/hse/driver-risk-center |
| 58 | HseOverview | `/overview/executive-cockpit` | 智能分析面板 | `views/analysis/cockpit/index.vue` | 隐藏 | admin,group_admin | 刷新 / 部门 / 中心 / 片区 / 员工风险 / 驾驶风险 / 事故趋势 | #/api/hse/executive-cockpit |
| 59 | HseOverview | `/overview/leader-dashboard` | 领导视角看板 | `views/hse/leader-dashboard/index.vue` | 可见 | admin,group_admin,hse_manager | 角色明细 / 刷新 / 明细 / 原单 / 原单 / 原单 / 原单 | #/api/hse/leader-dashboard |
| 60 | HseOverview | `/overview/notifications` | 通知中心 | `views/hse/notifications/index.vue` | 可见 | admin,hse_manager | 导出 / 全部已读 / 清空通知 / 标为已读 / 查看详情 / 删除 / 标为已读 / 删除 | #/api/hse/notifications |
| 61 | HseOverview | `/overview/safety-overview` | 安全总览 | `views/hse/safety-overview/index.vue` | 可见 | admin,group_admin,hse_manager,production,township_manager,viewer | 重试 / 刷新 / 前往配置 | #/api/hse/safety-overview |
| 62 | HsePersonnel | `/personnel/departments` | 组织管理 | `views/hse/employee/departments.vue` | 可见 | admin | 新增根部门 / 刷新 / 新增子部门 / 编辑 / 删除 / 查看 / 关闭 / 取消 / 保存 | #/api/hse/employee |
| 63 | HsePersonnel | `/personnel/employee` | 员工列表 | `views/hse/employee/index.vue` | 可见 | admin | 批量删除 / 查看 / 编辑 / 删除 / 更多 / 关闭 / 保存 | #/api/hse/employee |
| 64 | HsePersonnel | `/personnel/import` | 花名册导入 | `views/hse/employee-import-v2/index.vue` | 可见 | admin | 从目录导入 / 更多操作 / 重置 / 查看 / 删除 / 刷新 / p.status === 'pending')" @click="handleB / 确认入库 / 审核 / 取消 / 确定 / 刷新列表 / f.imported)" @click="confirmImportAll" > / 导入并入库 | #/api/hse/employee-import-v2 |
| 65 | HsePersonnel | `/personnel/over-age` | 超龄人员 | `views/hse/employee/over-age/index.vue` | 可见 | admin | 批量删除 / 查看 / 编辑 / 删除 / 上传附件 / 下载 / 删除 / 取消 / 保存 | #/api/hse/employee<br>#/api/hse/insurance |
| 66 | HsePersonnel | `/personnel/positions` | 岗位管理 | `views/hse/employee/positions.vue` | 可见 | admin | 查看 / 编辑 / 删除 / 取消 / 确定 | #/api/hse/employee |
| 67 | HsePersonnel | `/personnel/profile` | 员工档案 | `views/hse/employee-profile/index.vue` | 可见 | admin | 批量删除 / 查看 / 编辑 / 删除 | #/api/hse/employee<br>#/api/hse/employee-profile |
| 68 | HseRisk | `/risk/list` | 风险清单 | `views/risk-control/index.vue` | 可见 | admin,group_admin,hse_manager,township_manager | 风险地图 / 批量删除 / 查看 / 编辑 / 删除 / 更多 / 关闭 / 保存 | #/api/risk-control |
| 69 | HseRisk | `/risk/map` | 风险地图 | `views/risk-control/map.vue` | 可见 | admin,group_admin,hse_manager,township_manager | 重试 / 重试 / 重置 / 补录坐标 / 取消 / 保存并留痕 | #/api/hse/risk-map |
| 70 | HseSite | `/site/driver/assessment` | 交通安全档案 | `views/site/driver/assessment/index.vue` | 可见 | admin | syncDrivers()">同步花名册驾驶员 / 生成三违评估 / 按违章记录判定 / 导入违章Excel判定 / 查看 / 编辑 / 删除 / 弹窗编辑 / 关闭 / 保存 / 下载不匹配记录 / 关闭 / 查看 / 取消 | #/api/hse/employee<br>#/api/hse/employee-profile<br>#/api/hse/site |
| 71 | HseSite | `/site/driver/monthly` | 驾驶员月度考核 | `views/site/driver/monthly/index.vue` | 可见 | admin | 同步花名册人员 / 查看 / 编辑 / 删除 / 弹窗编辑 / 关闭 / 保存 / 下载不匹配记录 / 关闭 | #/api/hse/employee-profile<br>#/api/hse/site |
| 72 | HseSite | `/site/driver/violation` | 驾驶员违章记录 | `views/site/driver/violation/index.vue` | 可见 | admin |  |  |
| 73 | HseSite | `/site/fire-facility` | 消防设施管理 | `views/site/fire-facility/index.vue` | 可见 | admin,hse_manager,township_manager | 批量删除 / 查看 / 编辑 / 删除 / 保存 / 取消 / 弹窗编辑 / 关闭 / 保存 / 下载不匹配记录 / 关闭 | #/api/hse/employee<br>#/api/hse/site |
| 74 | HseSite | `/site/grid/attributed` | 已归属记录 | `views/site/grid/attributed/index.vue` | 可见 | admin,hse_manager | 查询 / 重置 / 刷新 / 撤销归属 | #/api/hse/grid-attribution |
| 75 | HseSite | `/site/grid/attribution` | 通道B待归属管理 | `views/site/grid/attribution/index.vue` | 可见 | admin,hse_manager | 刷新 / 人工归属 / 取消 / 确认归属 | #/api/hse/employee<br>#/api/hse/grid-attribution |
| 76 | HseSite | `/site/grid/mgmt` | 网格长巡查管理 | `views/site/grid/index.vue` | 可见 | admin,grid_inspector,group_admin,township_manager | 批量删除 / 查看 / 编辑 / 删除 / 关闭 / 保存 | #/api/hse/employee<br>#/api/hse/site |
| 77 | HseSite | `/site/transfer-stations` | 转运站管理 | `views/site/transfer-stations/index.vue` | 可见 | admin | 批量删除 / 查看 / 编辑 / 删除 / 编辑 / 关闭 / 保存 | #/api/hse/checkLedger |
| 78 | HseSite | `/site/vehicle-checks` | 车辆三检 | `views/site/vehicle-checks/index.vue` | 隐藏 | admin | 批量删除 / 查看 / 编辑 / 删除 / 编辑 / 关闭 / 保存 | #/api/hse/checkLedger |
| 79 | HseSite | `/site/violation/analysis` | 三违分析 | `views/analysis/violation/index.vue` | 可见 | admin,group_admin,hse_manager | 0" size="small" type="warning" ghost @cl / 查看 / 关闭 / 开始导入 / 归到该员工 / 确无此人 / 撤销 / 关闭 | #/api/hse/assessment-monthly<br>#/api/hse/sanwei-analysis |
| 80 | HseSite | `/site/violation/assessment` | 三违管理考核 | `views/hse/violation-assessment/index.vue` | 可见 | admin,hse_manager | 保存 / 刷新 / 增加列 / 删除列 | #/api/hse/assessment-monthly<br>#/api/hse/violation-assessment |
| 81 | HseSite | `/site/violation/candidates` | 三违候选管理 | `views/site/violation/candidates/index.vue` | 可见 | admin,hse_manager | 查询 / 重置 / 刷新 / 详情 / 确认 / 驳回 / 撤销确认 | #/api/hse/grid-violation-candidates |
| 82 | HseSite | `/site/violation/records` | 三违记录管理 | `views/site/violation/index.vue` | 可见 | admin,hse_manager | 统计分析 / 批量删除 / 查看 / 编辑 / 三违记录 / 删除 / 整改 / 复查 / 关闭 / 保存 / 取消 / 提交整改 / 取消 / 提交复查 | #/api/hse/employee<br>#/api/hse/violations |
| 83 | HseStandards | `/standards/clauses` | 标准条款库 | `views/hse/standard/clauses/index.vue` | 隐藏 | admin,hse_manager | 新增 / 编辑 / 新增子项 / 取消 / 保存 | #/api/hse/standard |
| 84 | HseStandards | `/standards/library` | 文件库 | `views/hse/documents/library/index.vue` | 隐藏 | admin,hse_manager | 下载 / 版本 / AI分析 / 删除 / 选择文件 / 取消 / 上传 / 作废 / 选择文件 / 关闭 / 上传新版本 | #/api/hse/documents |
| 85 | HseStandards | `/standards/regulations` | 规章制度 | `views/regulations/index.vue` | 可见 | admin,hse_manager | 查看 / 编辑 / 删除 / 保存 / 取消 / 保存 / 上传附件 / 删除 / 弹窗编辑 | #/api/hse/regulations |
| 86 | HseStandards | `/standards/relation` | 条款资料关联 | `views/hse/standard/relation/index.vue` | 隐藏 | admin,hse_manager | 新增关联 / 确认 / 取消关联 / 取消 / 确认关联 | #/api/hse/documents<br>#/api/hse/standard<br>#/api/hse/standard-relation |
| 87 | HseStandards | `/standards/review` | 文件审核 | `views/hse/documents/review/index.vue` | 隐藏 | admin,hse_manager | 通过 / 驳回 / 详情 / 取消 / 关闭 | #/api/hse/documents |
| 88 | HseStandards | `/standards/suggestions` | 匹配建议 | `views/hse/standard/relation/suggestions.vue` | 隐藏 | admin,hse_manager | 0" type="primary" @click="handleBatchCon / 生成匹配建议 / 确认 / 忽略 / 取消 / 开始生成 | #/api/hse/standard-relation |
| 89 | HseSystem | `/system/audit` | 审计日志 | `views/security/audit/index.vue` | 可见 | admin | 详情 / 关闭 | #/api/hse/audit |
| 90 | HseSystem | `/system/roles` | 角色管理 | `views/system/roles/index.vue` | 可见 | admin | 查看 / 编辑 / 权限配置 / 删除 / 关闭 / 保存 / 重新加载 / 取消 / 保存 | #/api/hse/system |
| 91 | HseSystem | `/system/users` | 用户管理 | `views/system/users/index.vue` | 可见 | admin | 查看 / 编辑 / 重置密码 / 删除 / 关闭 / 保存 / 生成强随机临时密码 / 取消 / 确定重置 | #/api/hse/system |
| 92 | HseTraining | `/training/assessments` | 考核管理 | `views/training/requirements/index.vue` | 隐藏 | admin,hse_manager | 查看 / 编辑 / 删除 / 关闭 / 保存 | #/api/hse/training |
| 93 | HseTraining | `/training/certificates` | 证书管理 | `views/training/certificates/index.vue` | 可见 | admin,hse_manager,production,township_manager | 批量删除 / 查看 / 编辑 / 删除 / 上传附件 / 删除 / 关闭 / 保存 | #/api/hse/training |
| 94 | HseTraining | `/training/comprehensive` | 综合考核 | `views/training/stats/index.vue` | 隐藏 | admin,hse_manager |  | #/api/hse/training |
| 95 | HseTraining | `/training/exam-results` | 考试结果 | `views/training/exam-results/index.vue` | 可见 | admin,hse_manager,production | 详情 / 编辑 / 作废 / 取消 / 保存 | #/api/hse/training<br>#/api/hse/training-assessment |
| 96 | HseTraining | `/training/plans` | 培训计划 | `views/training/plans/index.vue` | 可见 | admin,hse_manager,township_manager | 查看 / 编辑 / 执行培训 / 删除 / 刷新 / 关闭 / 保存 / 取消 / 生成参训记录 | #/api/hse/employee<br>#/api/hse/training |
| 97 | HseTraining | `/training/records-manage` | 培训记录管理 | `views/training/records-manage/index.vue` | 可见 | admin,hse_manager,production,township_manager | 详情 / 编辑 / 删除 / 删除 / 关闭 / 保存 | #/api/hse/training<br>#/api/hse/training-assessment |
| 98 | HseWorkflow | `/hse/workflow` | 工作流引擎 | `views/hse/workflow/index.vue` | 隐藏 | admin | 审批历史 / 通过 / 驳回 / 审批历史 / 取消 | #/api/hse/workflow |
| 99 | InspectionCenter | `/inspection/plans` | 检查计划 | `views/inspection/plans/index.vue` | 可见 | admin,hse_manager | 新建检查计划 / { onSearch(); loadStats(); }">刷新 / 取消 / 创建 | #/api/hse/employee<br>#/api/hse/inspectionCenter |
| 100 | InspectionCenter | `/inspection/tasks` | 检查任务 | `views/inspection/tasks/index.vue` | 可见 | admin,hse_manager,production | 新建检查任务 / { onSearch(); loadStats(); }">刷新 / 取消 / 创建 / 取消 / 确认完成 | #/api/hse/employee<br>#/api/hse/inspectionCenter |
| 101 | InspectionCenter | `/inspection/tasks/detail/:id` | 检查任务详情 | `views/inspection/tasks/detail.vue` | 隐藏 | admin,hse_manager,production | 重试 / 开始任务 / 完成任务 / 录入检查记录 / 重试 / 取消 / 保存 / 取消 / 创建并关联 / 取消 / 确认完成 | #/api/hse/employee<br>#/api/hse/inspectionCenter |
| 102 | LedgerCenter | `/ledger/grid` | 网格长巡查台账 | `views/ledger/grid/index.vue` | 可见 | admin,grid_inspector,township_manager | 表格清空 / 批量删除 / 退出定位 / 关闭 / 保存 | #/api/hse/site |
| 103 | LedgerCenter | `/ledger/training` | 培训记录 | `views/ledger/training/index.vue` | 可见 | admin,hse_manager | 查询 / 导入月度台账 / 批量编辑 / 批量删除 / 查看 / 编辑 / 删除 / 关闭 / 保存 / AI 识图 | #/api/hse/training<br>#/api/trainingOcr |
| 104 | LedgerCenter | `/ledger/violation` | 三违台账 | `views/ledger/violation/index.vue` | 可见 | admin,grid_inspector,hse_manager,township_manager | 刷新 | #/api/hse/site |
| 105 | Profile | `/profile` | 个人中心 | `views/_core/profile/index.vue` | 隐藏 |  |  |  |

## 5. 非 PC 路由（移动/原型/认证/示例，明确不计入 PC 首发）

| 顶层模块 | 路径 | 标题 | 组件 | 性质 |
|---|---|---|---|---|
| Authentication | `/auth/code-login` | 验证码登录 | `views/_core/authentication/code-login.vue` | 框架认证/示例 |
| Authentication | `/auth/forget-password` | 忘记密码 | `views/_core/authentication/forget-password.vue` | 框架认证/示例 |
| Authentication | `/auth/login` | 登录 | `views/_core/authentication/login.vue` | 框架认证/示例 |
| Authentication | `/auth/qrcode-login` | 二维码登录 | `views/_core/authentication/qrcode-login.vue` | 框架认证/示例 |
| Authentication | `/auth/register` | 注册 | `views/_core/authentication/register.vue` | 框架认证/示例 |
| Demos | `/demos/form` | demos.form | `views/demos/form/basic.vue` | Vben 内置演示页 |
| Demos | `/demos/naive` | demos.naive | `views/demos/naive/index.vue` | Vben 内置演示页 |
| Demos | `/demos/table` | demos.table | `views/demos/table/index.vue` | Vben 内置演示页 |
| MobileLogin | `/mobile/login` | 登录 | `views/mobile/login.vue` | 框架认证/示例 |
| MobileRoot | `/mobile/grid` | 我的网格 | `views/mobile/grid/index.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/grid/detail/:id?` | 巡查详情 | `views/mobile/grid/detail.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/grid/ledger` | 巡查台账 | `views/mobile/grid/ledger.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/grid/new` | 新增巡查 | `views/mobile/grid/new.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/grid/rectify/:id` | 补传整改照片 | `views/mobile/grid/rectify.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/index` | 首页 | `views/mobile/index.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/inspection/capture` | 现场取证 | `views/mobile/inspection/capture.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/inspection/issue` | 发现问题 | `views/mobile/inspection/issue.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/inspection/normal` | 提交巡查记录 | `views/mobile/inspection/normal.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/inspection/start` | 开始巡查 | `views/mobile/inspection/start.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/inspection/violation` | 三违记录 | `views/mobile/inspection/violation.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/me` | 我的 | `views/mobile/me.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MobileRoot | `/mobile/violation/new` | 新增三违 | `views/mobile/violation/new.vue` | 移动 H5/小程序原型路由（非 PC 首发） |
| MwRoot | `/mw/home` | 首页 | `views/mw/home.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/login` | 登录 | `views/mw/login.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/record` | 记录详情 | `views/mw/record.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/rectify` | 我的整改 | `views/mw/rectify.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/review` | 我的复查 | `views/mw/review.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/task` | 我的任务 | `views/mw/task.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/behavior` | 选择三违行为 | `views/mw/violation/behavior.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/capture` | 拍现场照片 | `views/mw/violation/capture.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/dispose` | 处置方式 | `views/mw/violation/dispose.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/person` | 选择违章人员 | `views/mw/violation/person.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/rectify` | 整改 | `views/mw/violation/rectify.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| MwRoot | `/mw/violation/transfer` | 转派 | `views/mw/violation/transfer.vue` | 未登录本地 TEST 原型；生产构建剔除 modules/mw.ts 与 /mw 前缀 |
| VbenAbout | `/vben-admin/about` | demos.vben.about | `views/_core/about/index.vue` | 框架认证/示例 |

## 6. 前端 API 文件与端点定义（节选汇总）

| API 文件 | 导出函数数 | 端点定义数 | 端点示例（method path） |
|---|---:|---:|---|
| `api/hse/training.ts` | 51 | 51 | GET /training/plans<br>GET /training/plans/${id}<br>POST /training/plans<br>PUT /training/plans/${id}<br>DELETE /training/plans/${id} |
| `api/hse/emergency.ts` | 44 | 44 | GET /emergency/plans<br>GET /emergency/plans/stats<br>GET /emergency/plans/${id}<br>POST /emergency/plans<br>PUT /emergency/plans/${id} |
| `api/hse/site.ts` | 39 | 39 | GET /site-mgmt/fire-equipment<br>GET /site-mgmt/fire-equipment/${id}<br>POST /site-mgmt/fire-equipment<br>PUT /site-mgmt/fire-equipment/${id}<br>DELETE /site-mgmt/fire-equipment/${id} |
| `api/hse/insurance.ts` | 35 | 35 | GET /insurance/personnel<br>GET /insurance/personnel/${id}<br>POST /insurance/personnel<br>PUT /insurance/personnel/${id}<br>DELETE /insurance/personnel/${id} |
| `api/hse/assessment-monthly.ts` | 33 | 33 | GET /hse/assessment-monthly/health<br>POST /hse/assessment-monthly/cycles<br>POST /hse/assessment-monthly/cycles/auto-generate<br>GET /hse/assessment-monthly/cycles<br>GET /hse/assessment-monthly/cycles/${cycleId} |
| `api/hse/employee.ts` | 29 | 29 | GET /hse/employee/employees<br>GET /hse/employee/employees/stats<br>GET /hse/employee/employees/filter-options<br>POST /hse/employee/employees<br>PUT /hse/employee/employees/${id} |
| `api/hse/goals.ts` | 32 | 29 | GET /objectives/employees/responsibility-status<br>GET /objectives/employees/responsibility-stats<br>GET /objectives/roster-departments<br>GET /objectives/employees/lookup<br>POST /objectives/employees/responsibility |
| `api/hse/accident.ts` | 28 | 28 | GET /accidents<br>GET /accidents/stats<br>GET /accidents/${id}<br>POST /accidents<br>PUT /accidents/${id} |
| `api/hse/warning-center.ts` | 28 | 28 | GET /hse/warning-center/warnings<br>GET /hse/warning-center/warnings/stats<br>GET /hse/warning-center/warnings/${id}<br>POST /hse/warning-center/warnings/scan<br>POST /hse/warning-center/warnings/escalate |
| `api/hse/inspectionCenter.ts` | 25 | 25 | GET /hse/employee/inspection-plans<br>GET /hse/employee/inspection-plans/stats<br>GET /hse/employee/inspection-plans/${id}<br>POST /hse/employee/inspection-plans<br>PUT /hse/employee/inspection-plans/${id} |
| `api/hse/documents.ts` | 22 | 21 | GET /hse/documents/${id}<br>POST /hse/documents/upload<br>PUT /hse/documents/${id}<br>DELETE /hse/documents/${id}<br>DOWNLOAD /hse/documents/${id}/download |
| `api/hse/checkLedger.ts` | 19 | 19 | GET transfer-stations<br>POST transfer-stations<br>PUT transfer-stations/${id}<br>DELETE transfer-stations/${id}<br>DELETE transfer-stations/batch |
| `api/hse/system.ts` | 18 | 18 | GET /core/users<br>GET /core/users/${id}<br>POST /core/users<br>PUT /core/users/${id}<br>DELETE /core/users/${id} |
| `api/hse/hazard.ts` | 19 | 17 | GET /hazards/stats<br>GET /hazards/${id}<br>POST /hazards/${id}<br>DELETE /hazards/${id}<br>DOWNLOAD /hazards/export |
| `api/core/system.ts` | 15 | 15 | GET /core/users<br>GET /core/users/${id}<br>POST /core/users<br>PUT /core/users/${id}<br>DELETE /core/users/${id} |
| `api/risk-control/index.ts` | 15 | 15 | GET /risk-control<br>GET /risk-control/stats/all<br>GET /risk-control/${id}<br>POST /risk-control<br>PUT /risk-control/${id} |
| `api/hse/violations.ts` | 16 | 14 | GET /violations/stats<br>GET /violations/${id}<br>GET /violations/${id}/evidence-chain<br>POST /violations/${id}<br>DELETE /violations/${id} |
| `api/trainingOcr.ts` | 13 | 13 | POST /training-ocr/recognize<br>POST /training-ocr/ai-recognize<br>GET /training-ocr/ai-provider<br>GET /training-ocr/ai-recognize/progress/${encodeURIComponent(jobId)}<br>DOWNLOAD /training-ocr/export |
| `api/hse/employee-import-v2.ts` | 12 | 12 | POST /hse/employee-import/v2/upload<br>GET /hse/employee-import/v2/batches<br>GET /hse/employee-import/v2/batch/${batchId}/preview<br>GET /hse/employee-import/v2/batch/${batchId}/pending<br>POST /hse/employee-import/v2/pending/${id}/resolve |
| `api/hse/target-version.ts` | 12 | 12 | GET /objectives/target-versions<br>GET /objectives/target-versions/${id}<br>POST /objectives/target-versions<br>PUT /objectives/target-versions/${id}<br>PUT /objectives/target-versions/${id}/indicators |
| `api/hse/assessment-rule.ts` | 11 | 11 | GET /hse/assessment-rule<br>GET /hse/assessment-rule/stats<br>GET /hse/assessment-rule/categories<br>GET /hse/assessment-rule/${id}<br>POST /hse/assessment-rule |
| `api/hse/batch-import.ts` | 11 | 11 | POST /hse/batch-import/tasks<br>POST /hse/batch-import/tasks/${taskId}/precheck<br>POST /hse/batch-import/tasks/${taskId}/confirm<br>GET /hse/batch-import/tasks<br>GET /hse/batch-import/tasks/${taskId} |
| `api/hse/reports.ts` | 13 | 11 | GET /hse/report/v2/templates<br>GET /hse/report/v2/templates/${id}<br>POST /hse/report/v2/generate<br>GET /hse/report/v2/${id}/status<br>GET /hse/report/v2/list |
| `api/hse/cockpit.ts` | 7 | 9 | GET /overview/stats<br>GET /overview/stats<br>GET /hse/dashboard/overview<br>GET /hse/dashboard/level-distribution<br>GET /hse/dashboard/risk-type-analysis |
| `api/hse/leader-dashboard.ts` | 9 | 9 | GET /hse/leader-dashboard/centers<br>GET /hse/leader-dashboard/centers/${centerId}/towns<br>GET /hse/leader-dashboard/towns/${townId}/roles<br>GET /hse/leader-dashboard/employees/${employeeId}<br>GET /hse/leader-dashboard/centers/${centerId}/towns/${townId}/trend |
| `api/hse/notifications.ts` | 9 | 9 | GET /hse/notifications<br>GET /hse/notifications/${id}<br>GET /hse/notifications/stats<br>GET /hse/notifications/unread-count<br>PUT /hse/notifications/${id}/read |
| `api/hse/regulations.ts` | 11 | 9 | GET /regulations/stats<br>GET /regulations/${id}<br>POST /regulations/${id}<br>DELETE /regulations/${id}<br>GET /regulations/${id}/attachments |
| `api/hse/special-inspection.ts` | 9 | 9 | GET /hse/employee/special-inspection/overview<br>GET /hse/employee/special-inspection/plans/${id}<br>POST /hse/employee/inspection-plans<br>PUT /hse/employee/inspection-plans/${id}<br>DELETE /hse/employee/inspection-plans/${id} |
| `api/hse/standard-relation.ts` | 11 | 9 | GET /hse/standard/relation/clause/${clauseId}<br>GET /hse/standard/relation/file/${fileId}<br>GET /hse/standard/relation/file/${fileId}/valid<br>POST /hse/standard/relation/${relationId}/confirm<br>POST /hse/standard/relation/batch-confirm |
| `api/hse/grid-violation-candidates.ts` | 8 | 8 | GET /grid-violation-candidates<br>GET /grid-violation-candidates/dry-run<br>POST /grid-violation-candidates/generate<br>GET /grid-violation-candidates/dict<br>GET /grid-violation-candidates/${id} |
| `api/hse/sanwei-analysis.ts` | 8 | 8 | GET /hse/sanwei-analysis/list<br>POST /hse/sanwei-analysis/import<br>GET /hse/sanwei-analysis/admin-roster<br>GET /hse/sanwei-analysis/admin-months<br>POST /hse/sanwei-analysis/continue |
| `api/hse/training-assessment.ts` | 8 | 8 | GET /training-assessment/exam-results<br>GET /training-assessment/exam-results/options<br>GET /training-assessment/exam-results/stats<br>GET /training-assessment/exam-results/training-record/${trainingRecordId}<br>GET /training-assessment/exam-results/${id} |
| `api/hse/ai.ts` | 17 | 7 | GET /hse/ai/provider/status<br>POST /hse/ai/generate-report<br>GET /hse/ai/v2/health<br>GET /hse/ai/v2/providers<br>GET /hse/ai/v2/models |
| `api/hse/alerts.ts` | 7 | 7 | GET /hse/alerts<br>GET /hse/alerts/stats<br>GET /hse/alerts/${id}<br>POST /hse/alerts/${id}/process<br>POST /hse/alerts/${id}/resolve |
| `api/hse/meeting-records.ts` | 7 | 7 | GET /hse/meeting-records<br>GET /hse/meeting-records/stats<br>GET /hse/meeting-records/meetings<br>GET /hse/meeting-records/meetings/${meetingCode}<br>POST /hse/meeting-records |
| `api/hse/standard.ts` | 8 | 7 | GET /hse/standard/tree<br>GET /hse/standard/stats<br>GET /hse/standard/${id}<br>POST /hse/standard/${id}<br>PUT /hse/standard/${id}/status |
| `api/hse/executive-cockpit.ts` | 6 | 6 | GET /hse/executive-cockpit/overview<br>GET /hse/executive-cockpit/org-ranking<br>GET /hse/executive-cockpit/risk-trend<br>GET /hse/executive-cockpit/indicator-completion<br>GET /hse/executive-cockpit/major-risk-warning |
| `api/hse/responsibility-forms.ts` | 6 | 6 | GET /hse/responsibility-forms<br>GET /hse/responsibility-forms/stats<br>POST /hse/responsibility-forms<br>PUT /hse/responsibility-forms/${id}/sign<br>PUT /hse/responsibility-forms/${id} |
| `api/hse/violation-assessment.ts` | 6 | 6 | GET /hse/violation-assessment/list<br>GET /hse/violation-assessment/deductions<br>GET /hse/violation-assessment/unrectified-detail<br>GET /hse/violation-assessment/driver-detail<br>GET /hse/violation-assessment/config |
| `api/hse/workflow.ts` | 6 | 6 | GET /hse/workflow/definitions<br>GET /hse/workflow/instances<br>GET /hse/workflow/tasks<br>POST /hse/workflow/tasks/${data.taskId}/action<br>POST /hse/workflow/tasks/${data.taskId}/action |
| `api/hse/assessment-analysis.ts` | 5 | 5 | GET /hse/assessment-analysis/overview<br>GET /hse/assessment-analysis/department-ranking<br>GET /hse/assessment-analysis/township-ranking<br>GET /hse/assessment-analysis/goals<br>GET /hse/assessment-analysis/deduction |
| `api/hse/driver-risk-center.ts` | 5 | 5 | GET /hse/driver-risk-center/overview<br>GET /hse/driver-risk-center/drivers<br>GET /hse/driver-risk-center/demerit/statistics<br>GET /hse/driver-risk-center/accident/statistics<br>POST /hse/risk-snapshot-admin/rebuild |
| `api/hse/employee-profile.ts` | 6 | 5 | GET /hse/employee/employees/profile/list<br>GET /hse/employee/employees/profile/${id}<br>GET /hse/employee/employees/profile/${id}/assignments<br>GET /hse/employee/employees/profile/${id}/driver-info<br>GET /hse/employee/employees/profile/roster-version?scope=${scope} |
| `api/hse/safety-culture.ts` | 5 | 5 | GET /hse/safety-culture/list<br>POST /hse/safety-culture/import<br>POST /hse/safety-culture/ledger<br>DELETE /hse/safety-culture/ledger/${id}<br>POST /hse/safety-culture/continue |
| `api/hse/accident-analysis.ts` | 4 | 4 | GET /hse/accident-analysis/overview<br>GET /hse/accident-analysis/trend<br>GET /hse/accident-analysis/classification<br>GET /hse/accident-analysis/responsible |
| `api/hse/bi.ts` | 4 | 4 | GET /hse/bi/overview<br>GET /hse/bi/trend<br>GET /hse/bi/ranking<br>GET /hse/bi/map |
| `api/hse/grid-attribution.ts` | 4 | 4 | GET /grid-attribution/pending<br>POST /grid-attribution/attribute<br>DELETE /grid-attribution/revoke<br>GET /grid-attribution/attributed |
| `api/import.ts` | 4 | 4 | DOWNLOAD /import/template/${module}<br>POST /import/upload<br>POST /import/parse<br>POST /import/confirm |
| `api/hse/audit.ts` | 3 | 3 | GET /hse/audit/logs<br>GET /hse/audit/stats<br>DOWNLOAD /hse/audit/export |
| `api/hse/demo-data.ts` | 3 | 3 | GET /demo-data/status<br>POST /demo-data/generate<br>POST /demo-data/clear |
| `api/hse/fileRecords.ts` | 4 | 3 | GET /hse/file-records/upload<br>DOWNLOAD /hse/file-records/download/${id}<br>DELETE /hse/file-records/${id} |
| `api/hse/materialPrice.ts` | 5 | 3 | GET /hse/material-price/batch<br>PUT /hse/material-price/${id}<br>DELETE /hse/material-price/${id} |
| `api/hse/risk-map.ts` | 3 | 3 | GET /risk-control/map/points<br>GET /risk-control/map/points/${id}<br>POST /risk-control/map/points/${id}/coordinates |
| `api/core/auth.ts` | 5 | 2 | POST /auth/login<br>GET /auth/codes |
| `api/hse/risk-profile-detail.ts` | 2 | 2 | GET /hse/risk/profile/${employeeId}<br>GET /hse/risk/profile/${employeeId}/trend |
| `api/core/menu.ts` | 1 | 1 | GET /menu/all |
| `api/core/user.ts` | 1 | 1 | GET /user/info |
| `api/hse/current-employee.ts` | 1 | 1 | GET /current-employee |
| `api/hse/safety-overview.ts` | 1 | 1 | GET /hse/safety-overview/summary |

## 7. 后端挂载点（app.use 自动提取）

| 挂载前缀 | 路由文件 | 该挂载下静态路由条数 |
|---|---|---:|
| `/api` | routes/vben-compat.js | 2 |
| `/api/admin/outbox` | routes/outboxAdmin.js | 5 |
| `/api/auth` | routes/auth.js | 8 |
| `/api/company/ai` | routes/company-ai.js | 7 |
| `/api/core/menus` | routes/menus.js | 6 |
| `/api/core/roles` | routes/roles.js | 6 |
| `/api/core/users` | routes/users.js | 13 |
| `/api/current-employee` | routes/current-employee.js | 1 |
| `/api/dashboard` | routes/dashboard.js | 6 |
| `/api/demo-data` | routes/demo-data.js | 3 |
| `/api/files` | routes/files.js | 3 |
| `/api/grid-attribution` | routes/hse-grid-attribution.js | 4 |
| `/api/grid-violation-candidates` | routes/hse-grid-violation-candidates.js | 8 |
| `/api/hse/accident-analysis` | routes/hse-accident-analysis.js | 4 |
| `/api/hse/ai` | routes/ai.js | 4 |
| `/api/hse/ai/v2` | routes/ai-v2.js | 15 |
| `/api/hse/ai/v2/knowledge` | routes/ai-knowledge.js | 12 |
| `/api/hse/alerts` | routes/alerts.js | 12 |
| `/api/hse/assessment-category` | routes/hse-assessment-category.js | 2 |
| `/api/hse/assessment-rule` | routes/hse-assessment-rule.js | 9 |
| `/api/hse/audit` | routes/audit.js | 5 |
| `/api/hse/audit-records` | routes/hse-audit-records.js | 3 |
| `/api/hse/batch-import` | routes/hse-batch-import.js | 11 |
| `/api/hse/bi` | routes/bi.js | 5 |
| `/api/hse/business-help` | routes/hse-business-help.js | 5 |
| `/api/hse/chain` | routes/hse-chain.js | 4 |
| `/api/hse/documents` | routes/hse-documents.js | 22 |
| `/api/hse/driver-risk-center` | routes/hse-driver-risk-center.js | 4 |
| `/api/hse/dynamic` | routes/hse-dynamic-capability.js | 16 |
| `/api/hse/events` | routes/hse-events.js | 7 |
| `/api/hse/file-records` | routes/file-records.js | 5 |
| `/api/hse/hazard-baseline` | routes/hse-hazard-baseline.js | 5 |
| `/api/hse/import` | routes/hse-import-foundation.js | 3 |
| `/api/hse/iot` | routes/iot.js | 7 |
| `/api/hse/leader-dashboard` | routes/hse-leader-dashboard.js | 9 |
| `/api/hse/material-price` | routes/hse-material-price.js | 5 |
| `/api/hse/meeting-records` | routes/hse-meeting-records.js | 7 |
| `/api/hse/notice` | routes/hse-notice.js | 6 |
| `/api/hse/notifications` | routes/notifications.js | 9 |
| `/api/hse/org-center` | routes/hse-org-center.js | 14 |
| `/api/hse/report` | routes/hse-report.js | 19 |
| `/api/hse/responsibility-forms` | routes/hse-responsibility-forms.js | 6 |
| `/api/hse/risk-profile/employee` | routes/hse-risk-profile-base.js | 2 |
| `/api/hse/risk-profile/employee` | routes/hse-driver-risk.js | 4 |
| `/api/hse/risk-score` | routes/hse-risk-score.js | 7 |
| `/api/hse/risk-snapshot-admin` | routes/risk-snapshot-admin.js | 1 |
| `/api/hse/risk/profile` | routes/hse-risk-profile-detail.js | 2 |
| `/api/hse/safety-culture` | routes/hse-safety-culture.js | 5 |
| `/api/hse/safety-overview` | routes/safety-overview.js | 1 |
| `/api/hse/sanwei-analysis` | routes/hse-sanwei-analysis.js | 8 |
| `/api/hse/standard` | routes/hse-standard.js | 8 |
| `/api/hse/standard/evaluation` | routes/hse-standard-evaluation.js | 9 |
| `/api/hse/standard/relation` | routes/hse-standard-relation.js | 11 |
| `/api/hse/statistics` | routes/hse-statistics.js | 7 |
| `/api/hse/todos` | routes/todos.js | 2 |
| `/api/hse/todos/plans` | routes/todo-plans.js | 6 |
| `/api/hse/violation-assessment` | routes/hse-violation-assessment.js | 6 |
| `/api/hse/workflow` | routes/workflow.js | 11 |
| `/api/mobile/auth` | routes/mobileAuth.js | 1 |
| `/api/mobile/v1` | routes/mobileV1.js | 0 |
| `/api/over-age-personnel` | routes/over-age-personnel.js | 6 |
| `/api/overview` | routes/overview.js | 5 |
| `/api/personnel` | routes/personnel.js | 6 |
| `/api/system-mgmt` | routes/system-mgmt.js | 16 |
| `/api/training-assessment` | routes/training-assessment.js | 20 |
| `/api/transfer-stations` | routes/transfer-stations.js | 11 |
| `/api/user/menu-order` | routes/menu-order.js | 3 |
| `/api/user/visual-layout` | routes/visual-layout.js | 3 |
| `/api/vehicle-checks` | routes/vehicle-checks.js | 10 |
| `/api/vehicles` | routes/vehicles.js | 9 |
| `/api/wechat-auth` | routes/wechatAuth.js | 5 |
| `/api/wps-grid-sync` | routes/wps-grid-sync.js | 8 |
| `/api/wps/dbsheet` | routes/wps-dbsheet.js | 5 |

## 8. 孤儿/未挂路由的 Vue 视图（提示：含页面子组件，不等于全部废弃）

- `views/_core/fallback/coming-soon.vue`
- `views/_core/fallback/forbidden.vue`
- `views/_core/fallback/internal-error.vue`
- `views/_core/fallback/not-found.vue`
- `views/_core/fallback/offline.vue`
- `views/_core/profile/base-setting.vue`
- `views/_core/profile/notification-setting.vue`
- `views/_core/profile/password-setting.vue`
- `views/_core/profile/security-setting.vue`
- `views/analysis/ai/index.vue`
- `views/analysis/assessment/AssessmentOverview.vue`
- `views/analysis/assessment/DeductionAnalysis.vue`
- `views/analysis/assessment/DeductionDetail.vue`
- `views/analysis/assessment/DepartmentRanking.vue`
- `views/analysis/assessment/GoalsAssociation.vue`
- `views/analysis/assessment/IndicatorAnalysis.vue`
- `views/analysis/assessment/TargetProgress.vue`
- `views/analysis/assessment/TownshipRanking.vue`
- `views/analysis/cockpit-dashboard/LevelDistribution.vue`
- `views/analysis/cockpit-dashboard/ManagementExecution.vue`
- `views/analysis/cockpit-dashboard/RiskOverview.vue`
- `views/analysis/cockpit-dashboard/RiskTop.vue`
- `views/analysis/cockpit-dashboard/RiskTrend.vue`
- `views/analysis/cockpit-dashboard/RiskTypeAnalysis.vue`
- `views/analysis/cockpit-dashboard/index.vue`
- `views/dashboard/analytics/analytics-trends.vue`
- `views/dashboard/analytics/analytics-visits-data.vue`
- `views/dashboard/analytics/analytics-visits-sales.vue`
- `views/dashboard/analytics/analytics-visits-source.vue`
- `views/dashboard/analytics/analytics-visits.vue`
- `views/demos/form/modal.vue`
- `views/hse/assessment-monthly/deduction-adjust.vue`
- `views/hse/driver-risk-center/AccidentAnalysis.vue`
- `views/hse/driver-risk-center/DemeritAnalysis.vue`
- `views/hse/driver-risk-center/LevelDistribution.vue`
- `views/hse/driver-risk-center/RiskComposition.vue`
- `views/hse/driver-risk-center/RiskOverview.vue`
- `views/hse/driver-risk-center/TopRanking.vue`
- `views/hse/leader-dashboard/ld-module-grid.vue`
- `views/hse/leader-dashboard/ld-trend-table.vue`
- `views/hse/meeting-records/index.vue`
- `views/hse/overview/index.vue`
- `views/hse/reports/index.vue`
- `views/hse/responsibility-forms/index.vue`
- `views/hse/warning-center/index.vue`
- `views/insurance/over-age/index.vue`
- `views/mw/record-list.vue`
- `views/site/driver/violation/ViolationList.vue`
- `views/system/demo-data/index.vue`
- `views/training/driver/index.vue`
- `views/training/new-employee/index.vue`

## 9. 数据库与迁移（隔离库实测，非生产）

- 隔离库：`127.0.0.1:55437 / test_pcfe_01`（由 `test_recheck_d_fresh` 模板克隆；本轮新建，测试后 DROP）。
- 实测：public Base Table **201** 个，View **13** 个；`schema_migrations` 正式账本 **11** 条：`001, 005, 006, 007, 008, 009, 010, 011, 012, 013, 014`。
- 实测缺口：运行时查询引用了隔离库不存在的表/列（如 `emergency_drills`、`hse_material_price`、`fire_equipment`、`grid_violation_candidates`、`driver_monthly`、`objective_contract_version`、`hse_safety_culture_monthly.is_deleted`、`hse_sanwei_score_monthly.is_deleted`、`hse_inspection_executions.inspector_id` 等，见 `PC-P0-P1-DEFECTS.md`），导致多个页面真实 API 500。

## 10. 方法学与局限

- 菜单/路由/组件/按钮/API 定义来自固定基线源码静态解析，无人工补项；菜单渲染受运行时角色 `authority` 过滤，本表列的是“代码中存在的路由全集”。
- `server/app.js` 的 `app.use` 静态解析只能覆盖局部 require 图，不能替代后端深度路由扫描；后端全量 1347 条路由映射以 `working/static-backend/backend-routes-scanned.json` 为准。
- 静态按钮标签不等于有效交互：必须结合 `PC-MODULE-INTERACTION-MATRIX.md` 与 `PC-BROWSER-E2E-REPORT.md`。
- 未把 `/mobile`、`/mw` 原型、`/demos` 示例、Vben 内核 `/analytics` 计入 PC 业务完成度。
