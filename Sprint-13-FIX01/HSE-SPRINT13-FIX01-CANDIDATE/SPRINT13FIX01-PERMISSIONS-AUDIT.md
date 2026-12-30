# SPRINT13FIX01-PERMISSIONS-AUDIT — WP-D 首批上线权限缺口集中收口（HSE-Sprint-13-FIX01）

## 0. 基线与交付坐标

| 项 | 值 |
|---|---|
| 仓库 | `ljt8825-hash/HSE`（本地裸仓库 `F:\hse-sprint07\repo.git`） |
| 工作 worktree | `F:\hse-sprint13-fix01\worktrees\wp-d-permissions` |
| 分支 | `fix01/wp-d-permissions` |
| 固定基线 HEAD | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| 本轮提交 HEAD | `d6c30cb41ae460964a95524e6b3257170c050b33` |
| 提交父提交 | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225` |
| 提交 tree | `1582331409b71445e0908dc49a8702cb4ca9cea1` |
| 改动文件 | 5 个（+112 / -15），`git status --porcelain` 干净 |
| 未 push / 未合并 / 未触碰 main、PR #7、其他 WP worktree 与进程 | 是 |

> 本轮只在 `fix01/wp-d-permissions` 提交；未做生产部署、切流、扩大授权；未改 JWT / login / auth 主体。

## 1. 隔离环境（证据化）

| 项 | 值 |
|---|---|
| 隔离 PG | `127.0.0.1:55432`（PG17，user `postgres`，trust；二进制 `D:\PostgreSQL\17\bin\`） |
| 本轮专用库 | `test_hse_fix01_perm`（由 `test_hse_fix01_base` 克隆；模板 dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`） |
| Express 隔离端口 | `15842`（自己启动、自己停止；结束时核验端口释放、PID 不存在） |
| 种子 | `F:\hse-sprint13-fix01\evidence\wp-d-permissions\seed-wpd01-permissions.sql`（合成账号 / 组织 / 指派 / 微信绑定 / 网格与巡查夹具；前缀 `WPD01` / `wpd01_`，可重复执行） |
| 证据目录 | `F:\hse-sprint13-fix01\evidence\wp-d-permissions\` |
| 日志目录 | `F:\hse-sprint13-fix01\logs\wp-d\`（`express-out.log` / `express-err.log`） |
| 启动脚本 | `F:\hse-sprint13-fix01\tools\wp-d-permissions\launch-express.ps1` |

- 未连接 `5432` / 腾讯云 / 生产；所有测试库仅 `test_hse_fix01_*`；未 DROP 其他 WP 的库。
- 模板 dump（sprint10）早于 `employee.employment_relation` 列；种子内 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS employment_relation` 仅为本隔离库夹具适配，不构成代码改动。
- 本轮合成账号（口令统一 `IsoTest#2026`）：

| username | role | employee_id | 边界特征 |
|---|---|---:|---|
| wpd01_admin | admin | 13 | 特权，active 绑定 |
| wpd01_manager | hse_manager | 14 | 特权，active 绑定 |
| wpd01_inspector | grid_inspector | 15 | 网格巡查，active 绑定，无网格负责人记录 |
| wpd01_orgA_admin | township_manager | 16 | 乡镇A，active 绑定 |
| wpd01_orgA_emp | production | 17 | 乡镇A，active 绑定 |
| wpd01_orgB_admin | township_manager | 18 | 乡镇B，active 绑定 |
| wpd01_orgB_emp | production | 19 | 乡镇B，active 绑定 |
| wpd01_nobind | production | NULL | 账号未绑定员工档案 |
| wpd01_noorg | production | 20 | 绑定档案，无 active current 指派 |
| wpd01_resigned | production | 21 | 指派已终止（非 current / terminated），微信 active 绑定 |
| wpd01_disabled | production | 22 | `is_active=false` |

## 2. 测试与命令

### 2.1 受影响 Jest 套件（未跑全量；组织者统一全量）

命令（在 `server\` 下）：

```
node node_modules\jest\bin\jest.js <paths>
```

- 批次 A（站点授权闭环 + 隐患状态 + 三违身份 + 培训组织范围）：
  `site-mgmt-write-authorization-closure.unit.test.js`、`specialHazardStatus.unit.test.js`、`hazard-state-guard.unit.test.js`、`hazardResolvedMapping.unit.test.js`、`w2-b-violation-identity.unit.test.js`、`lineATrainingOrgScope.unit.test.js`、`lineBTrainingIsolation.unit.test.js`、`trainingRecordClosure.unit.test.js`
  → **Test Suites: 8 passed, 8 total；Tests: 121 passed, 121 total；退出码 0**。
- 批次 B（隐患状态映射 / 培训台账闭环 / 三违身份等 12 个套件）：184 tests passed，退出码 0（详见历史运行记录；不重复计入本轮回归）。
- 语法检查：`node --check` 对 `mobileV1OpsService.js`、`siteMgmtService.js`、`siteMgmtController.js`、`site-mgmt/main.js` 全部退出码 0。

> 本轮未提交 t3 审计 JSON（组织者统一重生成）。

### 2.2 HTTP + DB 双验证

- E2E 汇总：`F:\hse-sprint13-fix01\evidence\wp-d-permissions\e2e-wpd-results.json`
- 网格列表/详情矩阵：`F:\hse-sprint13-fix01\evidence\wp-d-permissions\verify-grid-detail-matrix.json`
- 基线探针矩阵（修复前）：`F:\hse-sprint13-fix01\evidence\wp-d-permissions\baseline-probe-matrix.json`
- DB 指纹：`db-fp-grid-before.txt` / `db-fp-grid-after.txt`（网格台账 2 条、submitted 2 条，前后一致）。

验证原则：越权拒绝必须同时满足 **HTTP 非 200（401/403/409）+ DB 无新增/变更**；同组织授权操作 HTTP 200 且 DB 正确落库。

## 3. G-1 ~ G-8 逐项结论

### G-1 非特权角色（inspector / township_manager）宽读口径
- **现状**：WP-E 已记录 `grid_inspector`、`township_manager` 未被行级组织收敛，可见全部隐患 / 员工 / 台账；属既有验收口径，非本轮引入。
- **本轮处理**：**未改代码、未扩大权限**。任务书要求"在不扩大权限前提下按业务口径收敛；对宽读口径给出代码内收敛或明确裁定+记录"。是否对 inspector / township_manager 补组织行级收敛属业务口径决策，本轮不擅自收窄（避免改变既有验收契约）。
- **验证**：基线探针（`baseline-probe-matrix.json`）观察到 admin/manager/township_manager 宽读；inspector 对隐患/事故/三违 PC 端点 403（角色门禁）。
- **状态**：**NOT_RUN**（收敛待业务裁定；本轮记录为观察项，未通过扩大管理员权限或放宽门禁处理）。
- **剩余风险**：若业务要求 inspector / township_manager 按组织可见，需另立任务补组织行级 WHERE 与对应矩阵。

### G-2 事故 / 三违特权角色行级隔离；inspector 三违归属绑定
- **现状**：事故、三违为角色门禁模块（`requireRole('admin','hse_manager')`）；特权角色跨组织可见全部记录，模块内无行级组织隔离（WP-E G-2 既有设计口径）。inspector 可发起三违记录。
- **本轮处理**：
  - 保留既有角色门禁，未新增管理员越权旁路。
  - 代码核验三违归属：`violationService.violationCreate` 中 `inspector_id` 由正式身份链 `checkerScope.employeeId`（req.user → users.employee_id → employee）回填，客户端传入的 `inspector_id` 被覆盖（`fields.inspector_id = checkerScope.ok ? checkerScope.employeeId : null`），不存在前端指定检查人身份的通道。
  - 特权跨组织行级隔离 **未在本轮重构**（任务书允许"按现有组织范围/数据权限模型行级过滤或明确规则"；现状为既有设计口径，需业务确认是否收窄）。
- **验证**：基线探针 inspector / production 对 `/api/violations`、`/api/accidents` 403；admin/hse_manager 200。
- **状态**：**PASS_WITH_GAPS**。
  - 已闭环：三违检查人身份服务端绑定 actor，不接受前端传参。
  - 未闭环：特权角色跨组织无行级组织过滤；inspector 三违当事人（violator）组织归属未做跨组织 403 校验（见 G-6）。

### G-3 PC grid-records 列表身份异常 fail-closed（本轮修复）
- **现状（修复前）**：未绑定 / 无组织 / 离职账号对 `GET /api/site-mgmt/grid-records` 返回 **HTTP 200 空列表**，未 fail-closed（WP-E G-3，Sprint-12 延续缺口）。
- **修复**：`server/services/siteMgmtService.js` 新增 `resolveGridAccess()`：
  1. 经 `authenticatedEmployeeResolver` 正式身份链解析（users.employee_id → employee.id，禁姓名兜底）；未绑定 / 账号停用 / 档案失效 → 返回身份错误描述符（401/403/409）。
  2. `own_grid` 角色再要求一条在职 current 组织指派（`employee_assignment.is_current=TRUE AND status='active' AND 未软删`，关联 `hse_org_unit` 未软删）；无组织 / 离职 → 403 `EMPLOYEE_NO_ACTIVE_ORG`。
  3. 列表 SQL 范围条件复用既有 `buildScopeSqlCondition`，未在 Node 内全量拉取过滤。
- **验证（HTTP + DB）**：

| 账号 | 修复前 | 修复后 HTTP | code | DB 变化 |
|---|---|---:|---|---|
| wpd01_nobind | 200 空 | 403 | EMPLOYEE_NOT_BOUND | 无 |
| wpd01_noorg | 200 空 | 403 | EMPLOYEE_NO_ACTIVE_ORG | 无 |
| wpd01_resigned | 200 空 | 403 | EMPLOYEE_NO_ACTIVE_ORG | 无 |
| wpd01_orgA_emp | 200 | 200 | 0（仅见记录 3） | 只读 |
| wpd01_orgB_emp | 200 | 200 | 0（仅见记录 4） | 只读 |
| admin / manager / 乡镇A/B 负责人 | 200 | 200 | 0（全量） | 只读 |

  DB 指纹前后：网格台账 2 条、submitted 2 条（`db-fp-grid-before.txt` = `db-fp-grid-after.txt`）。
- **状态**：**PASS**。
- **剩余风险**：own_grid 角色无网格负责人记录（如 wpd01_inspector）仍返回空列表（既有 fail-closed 语义，1=0），未单独 403。

### G-4 写接口旧中文组织词表归一（本轮部分修复）
- **现状（修复前）**：移动端隐患写路径持久化 legacy 中文状态（`待整改` / `待验收` / `已闭环`）；读侧归一 Sprint-13 已完成，写侧未改契约。
- **修复**：`server/services/mobileV1OpsService.js` 隐患写路径全部落规范态枚举（`HAZARD_STATUS.DISCOVERED / PROCESSING / PENDING_REVIEW / CLOSED`），不再写中文：
  - 上报隐患（submit）：`discovered`；
  - 指派（assign）：`processing`；
  - 提交整改（rectify）：`pending_review`；
  - 复核通过（review pass）：`closed`；复核退回（review reject）：`processing`。
  - 同步修正了上报 INSERT 的占位序号（status 插入后 checker/responsible_dept 复用序号随参数平移，避免 `inconsistent types deduced for parameter`）。
- **核验**：PC `hazardService.js` 写路径本就使用 `HAZARD_STATUS.*` 规范常量（1146/1232/1387/1492 行），无需改动。
- **E2E**：`POST /api/mobile/v1/hazard/submit`（orgA_emp）HTTP 200，DB 回读 `id=2, status='discovered', submitter_employee_id=17, submitter_dept='乡镇A'`（`e2e-wpd-results.json` G4）。
- **状态**：**PASS_WITH_GAPS**。
  - 已闭环：移动端隐患上报/指派/整改/复核写侧落规范态。
  - 未闭环：其余业务域（非隐患）历史写路径词表、以及库内既有 legacy 中文存量数据的回填/迁移，属后续独立任务；读侧归一继续兼容存量。

### G-5 PC grid-records 单条详情 GET 路由（本轮补齐）
- **现状（修复前）**：`/grid-records/:id` 仅注册 PUT/POST/DELETE，无 GET 详情；详情级组织隔离无对应端点可验（WP-E G-5）。
- **修复**：
  - 路由 `server/routes/site-mgmt/main.js`：新增 `GET /grid-records/:id`（`requirePermission('hse:site:grid:view')`，固定路径 `filter-options` 先于参数路由注册）。
  - 控制器 `server/controllers/siteMgmtController.js`：新增 `gridRecordDetail`。
  - 服务 `server/services/siteMgmtService.js`：新增 `gridRecordDetail(id, ctx)`，复用 `resolveGridAccess` 身份链与同一行级范围；`own_grid` 仅可见本人负责网格记录或本人提交记录，越权 / 不存在返回 not-found 描述符。
  - 配套：站点授权闭环单测 mock 清单补 `gridRecordDetail`。
- **验证（HTTP + DB）**：

| 账号 | 详情 3（乡镇A） | 详情 4（乡镇B） |
|---|---|---|
| wpd01_orgA_emp | 200 / code 0 | code -2（跨组织不可见） |
| wpd01_orgB_emp | code -2（跨组织不可见） | 200 / code 0 |
| wpd01_admin / manager | 200 / 0 | 200 / 0 |
| wpd01_nobind | 403 EMPLOYEE_NOT_BOUND | 403 |
| wpd01_noorg | 403 EMPLOYEE_NO_ACTIVE_ORG | 403 |
| wpd01_resigned | 403 EMPLOYEE_NO_ACTIVE_ORG | 403 |

  只读操作，DB 无变更。
- **状态**：**PASS**。
- **剩余风险**：跨组织详情返回 not-found（code -2）而非显式 403；语义上不可见，但对外不区分"不存在"与"无权限"，属既有脱敏口径。

### G-6 员工 / 三违 inspector 归属与写路径跨组织隔离（部分核验）
- **现状**：事故 / 三违 / 员工写路径跨组织 403 此前仅按角色门禁验证，行级写隔离未逐字段展开。
- **本轮处理**：
  - 派发任务流（G-8 相关）完成行级归属核验：仅任务接收人（或特权角色）可完成整改；非接收人 403 且 DB 不变。
  - 三违检查人身份服务端绑定 actor（见 G-2）。
  - 员工创建 / 编辑 / 调岗、事故写路径的逐字段行级隔离未在本轮展开。
- **状态**：**PASS_WITH_GAPS**。
- **剩余风险**：员工写路径、事故写路径的字段级跨组织校验需后续任务补矩阵；本轮不扩大特权、不放宽门禁。

### G-7 培训端点 `employee.department` 缺列 500（本轮修复）
- **现状（修复前）**：培训候选 / 提交 / 入职相关查询直接 `SELECT employee.department`；`employee` 表无 `department` 列，触发 500（WP-E G-7）。
- **修复**：`server/services/mobileV1OpsService.js` 全部改走 `employee_assignment → hse_org_unit` 取 `org_name AS department`（复用既有 `EMP_DEPT_JOIN`，与 PC employeeService / resolveAssignee 同口径）：
  - `submitTraining`（提交培训）：actor 部门改 join 查询；
  - `submitOnboard`（入职提交）：候选人部门改 join；
  - `inspectCandidates`（检查候选）、`onboardCandidates`（入职候选）：部门改 join，排序随 `ou.org_name`。
- **验证**：
  - `POST /api/mobile/v1/training/inspect/candidates`（wpd01_manager）HTTP 200，返回候选及组织部门（`e2e-wpd-results.json` G7）。
  - `POST /api/mobile/v1/training/onboard/candidates`（wpd01_manager）HTTP 200。
  - 培训组织范围 / 台账闭环单元测批次通过（见 §2.1）。
- **状态**：**PASS**（培训直接路径）。
- **剩余风险**：`insurancePersonnelService` / `assessmentScoringEngine` 等非培训直接路径仍存在对象属性 `dept.department` 读法（多为视图别名，非 employee 表直读），未在本轮展开；如复现 500 归入对应模块修复任务。

### G-8 派发任务流夹具与真实记录验证（本轮实测）
- **现状**：WP-E 时 `mobile_dispatch_tasks` 为空，派发 / 完成任务流未用真实记录验证。
- **本轮处理**：用种子真实巡查记录（id 3 = 乡镇A、id 4 = 乡镇B）跑通 `POST /api/mobile/v1/assign`、`POST /api/mobile/v1/assign/complete`、`GET /dispatched` / `GET /inbox`。
- **E2E（HTTP + DB）**：
  1. 乡镇A 负责人（16）派发巡查记录 3 → 接收人乡镇A员工（17）：HTTP 200，task_id=1。
  2. 乡镇B 员工（19）越权完成记录 3：HTTP **403** `TASK_FORBIDDEN`，DB 任务状态未变。
  3. 乡镇A 员工（17）本人完成记录 3：HTTP 200；DB `mobile_dispatch_tasks` id=1：assigner=16、assignee=17、status=`done`。
- **状态**：**PASS**。
- **剩余风险**：跨组织派发（指派给非本人组织接收人）的业务校验未单独展开；`/dispatched`、`/inbox` 列表读取随身份链收敛，未做跨组织行级断言矩阵。

## 4. 未闭环 / NOT_RUN 缺口汇总

| 编号 | 状态 | 缺口 | 建议后续 |
|---|---|---|---|
| G-1 | NOT_RUN | inspector / township_manager 宽读未按组织收敛 | 业务裁定口径后补组织 WHERE 与矩阵 |
| G-2 | PASS_WITH_GAPS | 特权（admin/hse_manager）跨组织无行级组织过滤；三违当事人跨组织未 403 | 业务确认是否收窄特权可见范围 |
| G-4 | PASS_WITH_GAPS | 非隐患域写侧词表、存量 legacy 中文数据回填未迁移 | 后续写侧迁移任务 |
| G-6 | PASS_WITH_GAPS | 员工/事故写路径字段级行级隔离未逐字段展开 | 后续补写路径矩阵 |
| G-7 | PASS_WITH_GAPS | 保险/考核等非培训直接路径 dept 读法待复核 | 复现 500 时归对应模块 |
| G-8 | PASS_WITH_GAPS | 跨组织派发业务校验、dispatched/inbox 行级断言未展开 | 后续补矩阵 |

## 5. 隔离与边界声明

- 本轮未修改 `main`、`PR #7`、Wave2 集成分支；未 push、未部署、未切流。
- 未连接生产库 / 腾讯云 / 5432；未操作 Cloudflare、Nginx、WPS、飞书、G 盘及 D 盘原始小程序。
- 未扩大管理员权限绕过；未大范围重构 JWT / login / auth；身份解析仍复用既有 `authenticatedEmployeeResolver`。
- 测试库 `test_hse_fix01_perm` 为隔离合成数据，含 WPD01 前缀夹具；不代表生产真实组织或人员。
