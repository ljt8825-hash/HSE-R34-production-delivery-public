# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 模块实现矩阵

- 代码基线：RG03 代码提交 `093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 证据来源：`SYSTEM_MODULE_INVENTORY.md`、`analysis/backend-module-inventory.json`、`analysis/frontend-page-api-inventory.json`、`analysis/business-flow-evidence.md`
- 状态枚举：`IMPLEMENTED_AND_TESTED` / `IMPLEMENTED_NOT_E2E` / `PARTIAL` / `PAGE_ONLY` / `API_ONLY` / `SCHEMA_ONLY` / `NOT_IMPLEMENTED` / `BUSINESS_RULE_PENDING` / `PRODUCTION_DATA_NOT_VERIFIED`

## 1. 状态统计（26 个业务模块）

| 状态 | 数量 | 模块 |
|---|---:|---|
| `IMPLEMENTED_AND_TESTED` | 2 | 隐患排查（正式 `hazards`）；复查验收与关闭（正式 `hazards`） |
| `IMPLEMENTED_NOT_E2E` | 13 | 人员管理；组织/岗位/安全责任；安全事故；三违管理；保险管理；乡镇/月度考核；安全目标；应急管理；附件与照片；用户/组织/角色/菜单权限；风险分级管控；制度/标准/法规/文件；报表管理 |
| `PARTIAL` | 8 | 安全培训；日常检查/检查中心；网格巡查；车辆管理；统计分析与驾驶舱；预警/通知/流程审批/AI 能力；公司 AI 助手；现场设施管理 |
| `PAGE_ONLY` | 0 | — |
| `API_ONLY` | 0 | — |
| `SCHEMA_ONLY` | 0 | — |
| `BUSINESS_RULE_PENDING` | 1 | 隐患整改（旧 `hazard_record` 整改台账 `rectification_task/action/review_record`） |
| `NOT_IMPLEMENTED` | 2 | IoT 物联网；供应链安全 |
| `PRODUCTION_DATA_NOT_VERIFIED` | 0 | 生产数据就绪性统一在报告/阻断中标注，不重复计为模块实现状态 |
| **合计** | **26** | |

**说明**：`IMPLEMENTED_AND_TESTED` 仅表示本机绑定本轮候选代码的自动化验证通过（含本轮 E2E），**不代表生产数据/生产环境已验证**；所有模块的生产数据就绪性均为 `NOT_CONFIRMED`。

## 2. 模块实现矩阵

| # | 模块 | 页面真实存在 | API 真实存在 | 数据库结构存在（静态+本机模板核对） | 前后端连接 | 权限有效（代码/本轮验证） | 真实状态流转 | 审计记录 | 自动化测试（既有文件/本轮结果） | 本轮 E2E | 模拟/静态/占位数据 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 人员管理（员工主数据/花名册） | 是（9 页，3 页待完善） | 是（141 端点含组织/岗位） | 是（`employee`、`employee_assignment`、视图） | 是（API 65 调用） | 是（JWT+权限码+组织范围，代码证据） | 档案 CRUD/软删/任职状态；非流程闭环 | `auditLog`/服务审计（未逐条核验） | 后端 13 测试文件；本轮未重跑人员专项 | 未做 | 导入/批量页面含待完善 | `IMPLEMENTED_NOT_E2E` |
| 2 | 组织/岗位/安全责任 | 是 | 是 | 是（`position`、`hse_position_alias`、`hse_responsibility_config`、`hse_responsibility`） | 是 | 是（角色/组织范围，代码证据） | 责任配置→责任落实为配置/记录关系，自动传导规则待确认 | 服务审计 | 岗位/责任相关单测；本轮未重跑 | 未做 | 部分页面骨架 | `IMPLEMENTED_NOT_E2E` |
| 3 | 隐患排查（正式 `hazards`） | 是（`views/hazards/index.vue` 等） | 是（`/api/hazards`） | 是（`public.hazards`，010/基座 SQL；本机模板核对列存在） | 是 | 是（权限码 + `hazardScope`；本轮 viewer 403 实测） | 是：`discovered → processing → pending_review → closed` | 是：事务内 `hazard_versions` + `sys_operation_log`；本轮实测 | 14 个隐患单元测试 154/154；前端 5 spec 48/48；本轮新增单测 7/7 | **是：3/3 PASS** | 页面无 Mock；MW 层独立非生产 | `IMPLEMENTED_AND_TESTED` |
| 4 | 隐患整改（旧 `hazard_record` 台账） | 检查/整改页面存在 | 是（`/hse/hazard-rectification`） | 是（历史扩展脚本；非正式迁移链） | 是（连接 `hazard_record`） | 是（路由权限） | 旧 `assign/complete/review/close` 自成一套 | 服务审计 | `hse-hazard-rectification.test.js`；本轮未改 | 未做 | 无 | `BUSINESS_RULE_PENDING` |
| 5 | 复查验收与关闭（正式 `hazards`） | 是 | 是（`review`/`close`/`submit-review`） | 是（`hazards.review_*`、`hazard_versions`） | 是 | 是（`hse:hazard:review` 与 `hse:hazard:close` 分离；viewer 403 实测） | 是（pass 留待关闭、fail 回退整改、仅 pass 可关闭） | 是（同事务、行锁、回滚实测） | 同上 + `fix09-hazard-safe-closure` 等 | **是：3/3 PASS** | 无 | `IMPLEMENTED_AND_TESTED` |
| 6 | 安全事故 | 是（`views/accidents/index.vue`） | 是（35 端点） | 主表/整改/附件/版本存在；`accident_investigations` DDL 在 pending-approval | 是 | 是（`admin/hse_manager` + 监督范围） | 是（reported→investigating→processing→closed；缺表 503 fail-closed） | 版本+审计（`auditLog` 部分） | 多个事故单测/集成测试；本轮未重跑 | 未做 | 无 | `IMPLEMENTED_NOT_E2E` |
| 7 | 三违管理 | 是 | 是（37 端点） | 是（`violation_records` 等） | 是 | 是（角色/组织范围） | 是三违整改/复查/关闭；本轮仅做 UI 进度与响应式 | `auditLog` | 3 个测试文件；本轮未重跑后端三违测试 | 未做 | 4 页待完善 | `IMPLEMENTED_NOT_E2E` |
| 8 | 安全培训 | 是 | 是（70 端点） | 是（计划/记录/考核/台账） | 是 | 是（计划/记录/考核权限矩阵） | 计划→执行生成记录→考核；PC/移动分表 | 版本/附件/台账 | 12+ 单测/集成；本轮未重跑 | 未做 | 1 页待完善 | `PARTIAL` |
| 9 | 日常检查/检查中心 | 是 | 是（59 端点） | 是（计划/任务/记录/`hazard_record`） | 是 | 是（角色+权限+生产范围+任务归属） | 检查→记录→`hazard_record`；到正式 `hazards` 经桥接，双轨 | 服务审计 | 多测试文件；本轮未重跑 | 未做 | 无 | `PARTIAL` |
| 10 | 网格巡查 | 是（移动端/PC 站点） | 是（56 端点 + mobile v1） | 是（`grid_inspection_records`、`mobile_dispatch_tasks`、`hazards`） | 是 | 是（`mobileAuthGuard` 等） | 移动端提交→分派→隐患整改；直接 UPDATE hazards 需统一 | 移动端幂等/审计部分 | 7 测试文件；本轮未重跑 | 未做 | 6 页待完善 | `PARTIAL` |
| 11 | 车辆管理 | 是 | 是（38 端点） | 是（`vehicles`、`vehicle_check_record`） | 是 | 三检写角色限制；车辆主路由权限待细化 | 车辆档案/三检记录；驾驶员文本弱关联 | 三检台账审计 | 测试文件；本轮未重跑 | 未做 | 无 | `PARTIAL` |
| 12 | 保险管理 | 是 | 是（50 端点） | 是（`insurance_history`、`insurance_policies` 等） | 是 | 是（JWT+路由权限） | 车辆↔保险 ID 关联；人员/其他险台账 | 审计部分 | 4 测试文件；本轮未重跑 | 未做 | 无 | `IMPLEMENTED_NOT_E2E` |
| 13 | 乡镇/月度考核 | 是（19 页，12 页待完善） | 是（84 端点） | 是（24 表） | 是 | 是（角色/组织/乡镇范围） | 规则引擎/扣分/审核/版本流程代码存在 | 审核/版本记录 | 3 测试文件；本轮未重跑 | 未做 | 12 页占位/待完善 | `IMPLEMENTED_NOT_E2E` |
| 14 | 安全目标 | 是 | 是（84 端点） | 是（目标/指标/安委会/预算/责任考核） | 是 | 是（角色/组织） | 目标制定/指标/考核；传导规则待确认 | 审计部分 | 3 测试文件；本轮未重跑 | 未做 | 1 页待完善 | `IMPLEMENTED_NOT_E2E` |
| 15 | 统计分析与驾驶舱 | 是（21 页，17 页模板/占位） | 是（76 端点 + 统计路由） | 是（统计汇总 + 多业务源表） | 是 | **部分：`hse-statistics.js` 缺显式权限中间件（G-8）** | 只读聚合/批处理生成；非业务状态闭环 | 统计生成日志/审计待核 | 10+ 测试文件；本轮未重跑 | 未做 | 驾驶舱/模板含占位；首页只读看板生产数据 `NOT_CONFIRMED` | `PARTIAL` |
| 16 | 应急管理 | 是（5 页） | 是（52 端点） | 是（9 表） | 是 | 是（`admin/hse_manager` 等） | 预案/演练/物资/队伍/事件台账；事件闭环规则待核 | 审计部分 | 2 测试文件；本轮未重跑 | 未做 | 无 | `IMPLEMENTED_NOT_E2E` |
| 17 | 附件与照片 | 是 | 是（15 通用端点 + 业务附件端点） | 是（附件/文件记录等） | 是 | 是（业务鉴权+上传鉴权） | 上传/版本/GC；无独立业务状态机 | 附件元数据/业务审计 | 6 测试文件；本轮未重跑 | 未做 | 无 Mock；COS 未联调 | `IMPLEMENTED_NOT_E2E` |
| 18 | 用户/组织/角色/菜单权限 | 是（3 页） | 是（66 端点） | 是（用户/角色/组织/菜单/登录尝试） | 是 | 是（本轮 E2E 实测 viewer 403；生产权限基线待采集） | 登录/账号状态/角色权限；非业务闭环 | 登录尝试/操作日志 | 19 测试文件；本轮新增 E2E 覆盖 403 | 部分（权限用例） | 1 页待完善 | `IMPLEMENTED_NOT_E2E` |
| 19 | 风险分级管控 | 是（6 页，3 页待完善） | 是（21 API 调用） | 是（风险源/评分/等级/画像快照） | 是 | 是（JWT+角色/组织） | 风险评分/画像快照；与隐患/事故关联为聚合口径 | 服务审计 | 测试文件；本轮未重跑 | 未做 | 3 页占位 | `IMPLEMENTED_NOT_E2E` |
| 20 | 制度/标准/法规/文件 | 是（4 页） | 是（101 端点） | 是（12 表） | 是 | 是（JWT+权限） | 资料/标准/评价台账；评价流程规则待核 | 审计部分 | 1 测试文件；本轮未重跑 | 未做 | 无 | `IMPLEMENTED_NOT_E2E` |
| 21 | 预警/通知/流程审批/AI 能力 | 是（3+1+AI 页） | 是（170 端点） | 是（27 表） | 是（部分页面模板/占位） | 是（JWT+角色/权限） | 通知/待办/工作流/预警规则；非全链路 E2E | 部分审计 | 33 测试文件；本轮未重跑 | 未做 | 存在模板/占位与 MW 测试层 | `PARTIAL` |
| 22 | 公司 AI 助手 | 是（6 页，2 页占位） | 是（13 API 调用） | 无独立正式业务主表证据 | 是（调用 AI API） | 是（菜单角色） | 非业务流程；依赖外部 AI 配置 | 部分 | 本轮未重跑/未真实联调 | 未做 | 2 页占位；外部模型未验证 | `PARTIAL` |
| 23 | 报表管理 | 是（1 页） | 是（10 API 调用） | 是（统计/导出来源表） | 是 | 是（权限/范围） | 只读报表/导出；非状态闭环 | 导出审计待核 | 本轮未重跑 | 未做 | 无 | `IMPLEMENTED_NOT_E2E` |
| 24 | 现场设施管理 | 是（2 页，2 页待完善） | 是（17 API 调用） | 是（设施/站点表） | 是 | 是（角色/组织） | 设施台账 CRUD；与检查联动待核 | 审计部分 | 本轮未重跑 | 未做 | 2 页占位 | `PARTIAL` |
| 25 | IoT 物联网 | 是（清理后提示页） | 否（无正式 API） | 否（无正式表） | 否 | 路由隐藏，仅 admin | 否 | 否 | 无 | 未做 | **已清理硬编码模拟指标；页面标“未启用”** | `NOT_IMPLEMENTED` |
| 26 | 供应链安全 | 是（清理后提示页） | 否（无正式 API） | 否（无正式表） | 否 | 路由隐藏，仅 admin | 否 | 否 | 无 | 未做 | **已清理硬编码模拟指标；页面标“未启用”** | `NOT_IMPLEMENTED` |

## 3. 联动与 E2E 统计

| 指标 | 数值 | 定义 |
|---|---:|---|
| 业务模块总数 | 26 | 见上表；另有测试适配/MW/演示模板不纳入业务模块计数 |
| 具备页面→真实 API→后端→数据库静态连接 | 23 | 26 − 旧整改台账（规则待决）− IoT − 供应链；`PARTIAL` 模块存在局部双链/弱关联，不因此宣称完全闭环 |
| `IMPLEMENTED_AND_TESTED` 模块 | 2 | 正式隐患排查、正式复查验收与关闭，均由本轮同一 E2E 闭环覆盖 |
| 本轮绑定候选 HEAD 已完成端到端流程 | 1 | 正式隐患登记→整改→提交复查→复查→关闭 |
| 本轮前端真实改造页面/组件 | 5 文件 | `HseWorkflowSteps.vue`（新）、`hazards/index.vue`、`site/violation/index.vue`、`hse/iot/index.vue`、`hse/supply-chain/index.vue` |
| 本轮新增自动化测试 | 3 文件 | 后端单测 7 tests、后端 E2E 3 tests、前端契约 7 tests；另全量 Jest 回归与前端构建 |

## 4. 明确不作为“已实现/已打通”的事项

- `PARTIAL` 模块的页面存在或 API 返回不等于跨模块闭环；尤其培训 PC/移动分表、日常检查双轨、车辆弱关联、统计口径分叉均需后续批次与业务决策。
- `IMPLEMENTED_NOT_E2E` 模块只有代码/测试文件/静态证据，本轮未以绑定新 HEAD 的 E2E 逐条验证，不得写成生产可用。
- 所有模块生产真实数据就绪性均 `NOT_CONFIRMED`；不得把本机合成数据结果表述为生产数据已验证或生产上线批准。
