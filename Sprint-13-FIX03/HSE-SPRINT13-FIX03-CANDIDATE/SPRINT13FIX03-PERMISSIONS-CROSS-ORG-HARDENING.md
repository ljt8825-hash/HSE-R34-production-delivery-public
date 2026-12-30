# SPRINT13 FIX03 · WP-B 监督角色权限与跨组织访问收口（D-1~D-6）验收报告

- **工作分支**：`fix03/wp-b`（worktree `F:\hse-sprint13-fix03-gate\worktrees\wp-b`）
- **基线（Parent，FIX02 候选 HEAD）**：`8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`
- **第 1 轮 Commit**：`a352c99129df8dc5decdc431e2ddac9eeb76d5ed`（Tree `73001422fcc1d39a111be853a4dfa46cd5bbe8d1`，5 文件 +216/-10）
- **第 2 轮（复核补强）Commit**：`7050cfa91b2564a123ca1e639002b821ddb68f13`（Tree `a9740d94c93805c3887c0d058c37feaf85840a1e`，Parent `a352c99…`，19 文件 +331/-50）
- **执行人**：WP-B（子代理）
- **验证环境**：隔离 PG 17.10 @ `127.0.0.1:55435` / 库 `test_hse_fix03_wpb`（trust，空密码）；隔离 Express @ `127.0.0.1:15861`；未连生产 / 5432 / 55432 / 55433 / 55434 / 腾讯云。
- **总体状态**：**PASS_WITH_GAPS**（可确定组织边界的员工域读路径已在服务/SQL 层按本组织子树收敛，未绑定/不可解析归属的监督账号在事故/三违/巡检/员工域均 fail-closed；跨组织可见口径、监督行级收敛等业务决定项仍为 `EXTERNAL_APPROVAL_REQUIRED`，未擅自放宽）。

> 状态词仅使用本报告约定：`PASS` / `PASS_WITH_GAPS` / `FAIL`。业务规则未获书面批准的一律保留 `EXTERNAL_APPROVAL_REQUIRED`，不得读作已批准。

---

## 1. 背景与边界

FIX02（WP-C）已将 7 个员工域宽读端点接入未决闸门（`pendingApprovalGuard`），非监督角色 403 `PERMISSION_PENDING_APPROVAL`。第 1 轮收口了闸门角色拆分、hse_manager 未绑定 fail-closed、D-5 员工历史/组织树接闸门、D-1 township_manager 隐患行级收敛。

第 2 轮复核针对第 1 轮遗留缺口补强：

1. 绑定组织的 `hse_manager` 在员工域宽读端点仅挂载了 `req.hardenedOrgScope`，服务层 SQL 未消费，仍可跨组织全量读取；
2. 事故/三违/巡检/培训记录对 `hse_manager`（含未绑定）维持既有全量，未做归属 fail-closed；
3. D-2/D-3/D-4/D-6 的业务口径（员工域可见字段、监督角色行级收敛、跨组织选人选部门、证件/画像本人或上级可见）未获书面批准。

**本轮红线遵守**：不改前端；不新增大模块/角色；不重写全局 JWT/login/auth；不以隐藏前端按钮代替后端控制；不删除失败记录；不造假；不 push；不改 main/PR#7/其他 worktree；不触达生产库与生产配置；不编造 D-1~D-6 业务决定。

---

## 2. 角色 × 资源 × 读写 × 现网范围 × FIX03 处置矩阵（含 file:line 证据）

### 2.1 角色权限语义分类（现网代码事实）

| 角色 | 语义归类 | 现网权限事实（file:line） | FIX03 处置 |
|---|---|---|---|
| `system_admin` | 全局管理权限 | 权限集 `['*']` 通配（`server/middleware/auth.js:408`）；既有全局口径保持 | 保持既有全局，**不扩大、不做组织行级收敛**（`services/supervisionScope.js:15,42`；`pendingApprovalGuard.js:110`） |
| `admin` | 全局管理权限 | `HSE_MANAGER_PERMISSIONS + SITE_MGMT_WRITE_PERMISSIONS`（`auth.js:411`） | 保持既有全局，**不扩大**（`supervisionScope.js:42`） |
| `hse_manager` | 项目监督权限（公司级监督） | HSE 监督权限集，去掉用户/角色管理码（`auth.js:415`） | **两轮收口**：员工域进入前须解析有效在职组织归属；归属不可解析 → 403 `ORG_SCOPE_UNRESOLVED`；可解析则服务层按本组织子树行级收敛（§3.2）；事故/三违/巡检读路由叠加归属守卫，未绑定/不可解析 fail-closed（§3.3）。绑定后行级 SQL 收敛范围仍受 D-2/D-6 书面口径约束 |
| `grid_inspector`（含 `inspector`） | 本人数据权限 | 本人网格/本人记录（`auth.js:512`）；三违详情/证据链走 `guardOwnInspectedRecord`（`routes/violations/main.js:38,71,74`） | 既有本人记录守卫保持；未决员工域宽读维持 403 |
| `township_manager` | 组织范围权限 | 乡镇管理权限集（`auth.js:455`）；**D-1 隐患**：第 1 轮纳入本乡镇子树行级收敛（`services/hazardService.js:44,61-71`） | 隐患域按组织子树收敛；归属不可解析 fail-closed；员工域未决宽读维持 403 |
| `production` | 组织范围权限（一线员工） | 本单位统计/本人记录（`auth.js:421`）；隐患走 `resolveHazardScope` 组织范围；巡检记录走 `applyProductionScope`（`hse-employee/inspection-center.js:142`） | 既有组织/本人范围保持；员工域未决宽读维持 403 |
| `group_admin` | 组织范围权限 | 班组/公司只读（`auth.js:443`） | 本轮未新增放宽；员工域未决宽读维持 403 |
| `manager` | 组织范围权限（现网待定） | 权限集（`auth.js:479`），业务归属未确认 | 未在本轮闸门放行；保持 fail-closed |
| `viewer` | 只读（现网基础只读） | 只读权限集（`auth.js:503`） | 未决敏感宽读不放行（403） |
| `hr` | 既有角色（培训记录读） | 培训记录/入职培训/培训状态路由 `requireRole('admin','hse_manager','hr')`（`hse-employee/trainings.js:80,83,86,...`） | 既有路由契约保持，本轮未改动；其培训记录组织范围见 §6 缺口 |

### 2.2 资源域 × 读路径 × 现网范围 × FIX03 处置

| 资源域 | 代表读路径（file:line） | 修复前范围 | FIX03 处置 |
|---|---|---|---|
| 员工选择器 | `controllers/hse-selector.js:15,28,42`（`WPC02-EMP-SELECTOR`）；`services/employeeSelectorService.js:8,62,82` | 监督角色全量；其余角色被闸门 403 | **第 2 轮服务层收敛**：受限 scope 按 `ev.org_unit_id ANY($n)` 过滤；越界员工按不存在（`-2`）处理（`employeeSelectorService.js:38-40,74-76,98-100`） |
| 员工档案/花名册 | `controllers/hse-profile-center.js:17,48,63,73`（`WPC02-EMP-PROFILE`）；`services/employeeProfileService.js:8,127,174,196` | 同上 | **第 2 轮服务层收敛**：列表 `ea.org_unit_id ANY($n)`；详情/任职历史/驾驶员信息按在职组织归属校验，越界 `-2`（`employeeProfileService.js:55-57,161-173,176,197`） |
| 部门-员工清单 | `controllers/hse-org-tree.js:38`（`WPC02-EMP-DEPT-EMPLOYEES`）；`services/orgTreeService.js:279` | 同上 | **第 2 轮服务层收敛**：目标组织与本组织子树求交集，交集为空返回空列表（`orgTreeService.js:360-366`） |
| 证件台账 | `controllers/hse-certificates.js:16,40,54`（`WPC02-EMP-CERTIFICATE`）；`services/employeeCertificateService.js:30,128,145` | 同上 | **第 2 轮服务层收敛**：列表 EXISTS 在职指派子树；详情/按员工查询按归属校验，越界 `-2`（`employeeCertificateService.js:69-77,138,146`） |
| 安全画像 | `controllers/hse-safety-profiles.js:15,37`（`WPC02-EMP-SAFETY-PROFILE`）；`services/safetyProfileService.js:68,136` | 同上 | **第 2 轮服务层收敛**：列表 EXISTS 在职指派子树；按员工查询越界 `-2`，且不触发空画像插入（`safetyProfileService.js:99-108,139-145`） |
| 员工历史（D-5） | `controllers/hse-history.js:14`（`WPC02-EMP-HISTORY`）；`services/employeeHistoryService.js:11` | 第 1 轮前仅全局登录 | 第 1 轮接闸门；**第 2 轮服务层收敛**：越界员工历史返回空数组（`employeeHistoryService.js:13-17`） |
| 岗位清单 | `controllers/.../position.js`（`WPC02-POSITION-LIST`，`hseManager='pending'`） | 岗位主数据，无可靠 `hse_org_unit` 归属列 | 无法安全行级收敛 → `hse_manager` 闸门层 fail-closed 403 `PERMISSION_PENDING_APPROVAL`（`pendingApprovalGuard.js:65,118-125`） |
| 岗位培训要求 | `hse-employee/trainings.js`（`WPC02-TRAINING-REQ`，`pending`） | 同上 | 同上 fail-closed |
| 组织树/部门清单（D-5） | `controllers/hse-org-tree.js:27,30`（`WPC02-ORG-TREE`） | 第 1 轮前仅全局登录 | 第 1 轮接闸门；**组织树/扁平清单服务层未裁剪**（department 叶子 ↔ hse_org_unit 子树对齐风险高，列为 §6 缺口）；部门下员工清单已收敛 |
| 隐患列表/详情/导出（D-1） | `services/hazardService.js:475,614,730,788,815,...` | `production` 已收敛；`township_manager` 全量 | 第 1 轮 `township_manager` 纳入本乡镇子树；`hse_manager` 隐患行级收敛 **D-3 待批准**（§6） |
| 三违列表/统计/筛选/详情/证据链 | `routes/violations/main.js:65-67,71,74`（`READ=requireRole('admin','hse_manager')`，`main.js:20`） | 监督角色全量；组织角色 403 | **第 2 轮叠加归属守卫**：未绑定/不可解析 `hse_manager` 403 `ORG_SCOPE_UNRESOLVED`；绑定后行级 SQL 收敛 **D-3 待批准**（§6） |
| 事故列表/详情 | `routes/accidents/main.js:54,62`（`ACCIDENT_READER`，`main.js:47`） | 监督角色全量；组织角色 403 | **第 2 轮叠加归属守卫**（同三违）；绑定后行级 SQL 收敛 **D-3 待批准** |
| 网格/巡检/隐患记录 | `routes/hse-employee/inspection-center.js:79-81` | `production` 按本人范围；监督全量 | **第 2 轮 GET 路由叠加归属守卫**：未绑定/不可解析 `hse_manager` 403；绑定后行级收敛 **D-3 待批准** |
| 培训记录/入职培训/培训状态 | `hse-employee/trainings.js:80-151` | `admin/hse_manager/hr` 可读；服务层组织范围 `resolveDataScope`（production 受限） | 本轮未改；`hse_manager` 培训记录行级收敛 **D-3 待批准** |

---

## 3. 逐项修复（file:line）

### 3.1 第 1 轮：闸门拆分与身份归属判定（`server/middleware/pendingApprovalGuard.js`）

- 引入既有唯一身份链 `resolveIdentityOrgScope`（`pendingApprovalGuard.js:24`），复用 `users.employee_id → employee_assignment(active/current) → hse_org_unit 子树`，不新造身份解析。
- 角色集合拆分：`GLOBAL_MANAGEMENT_ROLES = ['system_admin','admin']`（`pendingApprovalGuard.js:32`）；`SUPERVISION_NON_GLOBAL_ROLES` 剔除全局管理，即仅 `hse_manager`（`39-41`）。
- 注册表共 **9** 个特征码，全部 `approved:false`；其中岗位清单、岗位培训要求标记 `hseManager='pending'`（`pendingApprovalGuard.js:65-66`）。
- 判定顺序（`pendingApprovalGuard.js:82-163`）：无身份 401 → 未登记 503 → 已批准放行 → 全局管理直通 → `hse_manager`（pending 特征码先短路 `PERMISSION_PENDING_APPROVAL`；其余解析归属，不可解析 403 `ORG_SCOPE_UNRESOLVED`，可解析挂载 `hardenedOrgScope`）→ 其余角色 403 `PERMISSION_PENDING_APPROVAL`。

### 3.2 第 2 轮：监督组织范围解析（`server/services/supervisionScope.js`，新增）

- `resolveSupervisionScope(req)`（`supervisionScope.js:36`）：
  - 无 `req.user` → `denied` 401 `UNAUTHORIZED`（`:39`）；
  - 全局管理角色（`admin`/`system_admin`）→ `unrestricted=true`，不追加组织条件（`:15,42`）；
  - `hse_manager` → 复用 `resolveIdentityOrgScope`；`allowed=false` → `denied` 403 `ORG_SCOPE_UNRESOLVED`（`:44-47`）；可解析 → 返回 `orgUnitIds`（本组织子树）（`:49`）；
  - 其余角色（已被闸门拦截）→ `unrestricted=true`，服务层不再分叉（`:52`）。
- `employeeInScope(scope, employeeId)`（`:61`）：受限 scope 下校验员工在职组织归属落在子树内。
- 该模块只读组织数据，不修改业务数据；不新增角色、不扩大权限。

### 3.3 第 2 轮：员工域服务层行级收敛

| 端点 | service 函数 | 收敛实现（file:line） | 越界处理 |
|---|---|---|---|
| 选择器列表 | `listSelector` | `ev.org_unit_id = ANY($n)`（`employeeSelectorService.js:38-40`） | 不返回 |
| 选择器详情 | `getSelectorById` | 归属不在子树 → `-2`（`:74-76`） | `-2 员工不存在` |
| 选择器批量 | `batchSelector` | 应用层按 `org_unit_id` 过滤（`:98-100`） | 不返回 |
| 档案列表 | `getProfileList` | `ea.org_unit_id = ANY($n)`（`employeeProfileService.js:55-57`） | 不返回 |
| 档案详情 | `getProfileDetail` | 在职组织不在子树 → `-2`（`:161-173`） | `-2 员工不存在` |
| 任职历史 | `getProfileAssignments` | `employeeInScopeDb` 校验（`:176`） | `-2` |
| 驾驶员信息 | `getDriverInfo` | `employeeInScopeDb` 校验（`:197`） | `-2` |
| 证件列表 | `listCertificates` | EXISTS 在职指派子树（`employeeCertificateService.js:69-77`） | 不返回 |
| 证件详情 | `getCertificate` | `employeeInScopeDb`（`:138`） | `-2` |
| 证件按员工 | `listCertificatesByEmployee` | `employeeInScopeDb`（`:146`） | 空列表 |
| 画像列表 | `listSafetyProfiles` | EXISTS 在职指派子树（`safetyProfileService.js:99-108`） | 不返回 |
| 画像按员工 | `getEmployeeSafetyProfile` | 越界 `-2`，且不触发空画像 INSERT（`:139-145`） | `-2` |
| 员工历史 | `listEmployeeHistory` | 归属校验，越界空数组（`employeeHistoryService.js:13-17`） | 空数组 |
| 部门下员工 | `listDepartmentEmployees` | 目标组织与子树求交集（`orgTreeService.js:360-366`） | 空列表 |

- 所有 service 函数的 `scope` 均为可选第二参；缺省（`undefined`）时保持既有 Jest 契约不受影响。
- 组织归属反查复用既有 `resolveEmployeeOrgUnitIds(employeeId)`（`services/hazardScope.js:204`）。

### 3.4 第 2 轮：事故/三违/巡检读路由归属守卫（`server/middleware/supervisionScopeGuard.js`，新增）

- `supervisionScopeGuard()` 中间件：调用 `resolveSupervisionScope`；`denied` → 403 `ORG_SCOPE_UNRESOLVED`；解析异常 → 503 fail-closed；通过则挂载 `req.hardenedScope` 并 `next()`。仅对 `hse_manager` 生效，全局管理/其余角色直通。
- 绑定点：
  - 三违：列表/统计/筛选/详情/证据链（`routes/violations/main.js:65,66,67,71,74`）；
  - 事故：列表/详情（`routes/accidents/main.js:54,62`）；
  - 巡检/隐患记录：路由级 GET 统一守卫（`routes/hse-employee/inspection-center.js:79-81`）。
- 守卫只保证「不可解析归属的监督账号被拒绝」；绑定 `hse_manager` 在这些域的服务层行级 SQL 收敛属 D-3 待批口径，本轮未实施（§6）。

### 3.5 单元测试（第 2 轮）

- `server/middleware/pendingApprovalGuard.unit.test.js`（11 例，第 1 轮）：无身份 401、未登记 503、admin/system_admin 放行、hse_manager 归属可解析放行并挂载 `hardenedOrgScope`、归属不可解析 403、身份链异常 503、production/grid_inspector 403、注册表 9 码全 `approved=false`、全局管理集合不含 `hse_manager`。
- `server/__tests__/inspection-production-boundary.unit.test.js`：补齐夹具身份链（员工 1001 在职组织归属 901、`is_active=true`）以匹配新口径；hse_manager 监督复核读路由可达性断言保持 24 例通过。

---

## 4. D-1 ~ D-6 决策表更新（状态仍全部未批准 / `EXTERNAL_APPROVAL_REQUIRED`）

> 本轮仅落地“保守实现/默认态”，不代表业务口径已批准。所有 `approved` 均为 `false`。

| 编号 | 问题（现网观察） | 待批准选项 | 本轮保守实现 / 默认态 | 隔离验证结果 | 状态 |
|---|---|---|---|---|---|
| D-1 | `township_manager` 隐患列表是否仅本乡镇 | A. 全量监督；B. 按本乡镇组织子树收敛 | 选 B 的保守实现：本乡镇子树行级收敛；归属不可解析 fail-closed（§3.1） | 探针：townA 仅见乡镇A 1 条、townB 仅见乡镇B 1 条；跨组织详情越界 403（§5） | **EXTERNAL_APPROVAL_REQUIRED**（B 口径待业务书面确认；未批准前不得放开为全量） |
| D-2 | 员工选择器/档案/证件/画像/岗位/培训要求的非监督角色可见范围与字段 | A. 全量；B. 按组织/部门收敛；C. 本人+上级 | 非监督角色维持闸门 403；`hse_manager` 须有在职组织归属；**选择器/档案/证件/画像/历史/部门员工已按本组织子树 SQL 收敛**；岗位/培训要求无可靠归属列，维持 pending fail-closed；字段级本人/上级规则未实施 | 探针：非监督角色 403；未绑定 hse_manager 403 `ORG_SCOPE_UNRESOLVED`；绑定 hse_manager 列表只见本组织、跨组织详情被 `-2`/空集拦截（§5.2.1） | **EXTERNAL_APPROVAL_REQUIRED**（组织收敛范围与字段级口径待业务书面确认） |
| D-3 | 监督角色（admin/hse_manager）事故/三违/巡检/培训记录是否行级收敛 | A. 全量监督；B. 按区域/组织分权 | 未绑定/不可解析归属的 `hse_manager` 在事故/三违/巡检读路由 fail-closed；**绑定 `hse_manager` 的服务层行级 SQL 收敛未实施**，维持既有监督语义 | 探针：未绑定 hse_manager 三违/事故/巡检 403 `ORG_SCOPE_UNRESOLVED`；绑定/admin 200（§5.2.3） | **EXTERNAL_APPROVAL_REQUIRED** |
| D-4 | 三违被检查人 / 事故责任部门是否允许跨组织选择 | A. 允许跨组织；B. 仅限本组织；C. 按角色 | 本轮未改写路径选择器；既有写权限闸门保持（非监督角色 403） | 探针：production 越权 POST 三违 403；townA 越权 POST 事故 403（§5.2.4） | **EXTERNAL_APPROVAL_REQUIRED** |
| D-5 | 员工历史/部门树是否组织收敛 | A. 全量；B. 按组织子树；C. 本人可见 | 员工历史、组织树/部门清单接入未决闸门；员工历史服务层按子树收敛；部门下员工收敛；**组织树/扁平清单服务层未裁剪**（§6） | 探针：非全局管理角色 403；admin/system_admin/绑定 hse_manager 200（§5） | **EXTERNAL_APPROVAL_REQUIRED** |
| D-6 | 证件/画像明细本人或上级可见规则 | A. 本人可见；B. 上级可见；C. 监督全量 | 证件/画像宽读维持闸门；按员工查询按组织归属收敛；明细本人/上级规则未实现 | 探针：非监督角色 403；未绑定 hse_manager 403；跨组织员工画像/证件不泄露（§5.2.1） | **EXTERNAL_APPROVAL_REQUIRED** |

---

## 5. 隔离验证（真实隔离 PostgreSQL + Express）

### 5.1 环境与数据准备

- PG：`127.0.0.1:55435`，库 `test_hse_fix03_wpb`（可 drop 重建）；恢复模板 `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（`pg_restore --no-owner --no-privileges`，退出码 0，日志 `evidence/wp-b/pg_restore.log`）。
- 按序应用仓库既有迁移（`psql -v ON_ERROR_STOP=1`，均退出码 0）：
  1. `sql/pending-approval/20261229_sprint12_schema_drift.sql`
  2. `sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql`
  3. `sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql`
  4. `sql/pending-approval/20261230_fix01_assessment_event_compensation.sql`
  5. `sql/_131_hse_assessment_standard.sql`
- 种子：`evidence/wp-b/seed-wpb03-permissions.sql`（合成前缀 `WPB03` / `wpb03_`，可重复执行）。夹具覆盖：admin、system_admin、hse_manager(绑定 TOWNA)、hse_manager(未绑定)、grid_inspector、township_manager(A/B)、production(A/B)、未绑定账号、无组织账号、离职账号、禁用账号；另造网格 A/B 记录、隐患 A/B、三违 B、事故 B。
- **夹具 schema 修正（仅隔离库，未改生产 schema/迁移）**：
  - `ALTER TABLE employee ADD COLUMN IF NOT EXISTS employment_relation …`；
  - 补齐档案详情/列表引用的 `roster_department`/`roster_position`/`roster_work_area`（`employee`）与 `dept_name`（`employee_assignment`）为可空；
  - 隔离 dump 中 `v_employee_org_full` 读取 `hse_employee_relation`、身份链/其余服务读取 `employee_assignment`（历史双表并行漂移），种子把 `employee_assignment` 在职指派镜像到 `hse_employee_relation`，使视图组织归属可解析。
- Express：`evidence/wp-b/launch-express.ps1`，端口 **15861**；环境变量进程注入，`server/` 无遗留 `.env`；`HSE_ENABLE_IN_PROCESS_OUTBOX=false`；启动日志 `evidence/wp-b/express-15861.log`。探针结束后已回收进程，端口 15861 无监听。

### 5.2 验证场景 × 断言表（探针 `evidence/wp-b/probe-permissions.js`，结果 `probe-result.json`）

**探针断言汇总（第 2 轮）**：闸门端点 140 例 PASS / 0 FAIL；员工域组织收敛 9 例（5 详情 + 4 列表）PASS / 0 FAIL；隐患详情越界 4 例 PASS / 0 FAIL；巡检/网格记录 8 例 PASS / 0 FAIL；三违/事故读回归 12 例 PASS / 0 FAIL；越权写回归 3 例 PASS / 0 FAIL；指纹 T0→T1 **零变化**。合计 **176 例断言，0 FAIL**。

#### 5.2.1 未决闸门端点（10 端点 × 13 夹具 + NO_TOKEN = 140 例）

| 角色 | 期望 | 实测（10 端点一致） | 结论 |
|---|---|---|---|
| `admin` | 200 | 200（code 0 / -1） | PASS |
| `system_admin` | 200 | 200（code 0 / -1） | PASS |
| `hse_manager`（绑定 TOWNA，org 特征码） | 200 | 200，列表只见本组织 | PASS |
| `hse_manager`（绑定，pending 岗位/培训要求） | 403 `PERMISSION_PENDING_APPROVAL` | 403 `PERMISSION_PENDING_APPROVAL` | PASS |
| `hse_manager`（未绑定，org 特征码） | 403 `ORG_SCOPE_UNRESOLVED` | 403 `ORG_SCOPE_UNRESOLVED` | PASS |
| `hse_manager`（未绑定，pending 特征码） | 403 `PERMISSION_PENDING_APPROVAL` | 403（闸门先短路，同为 fail-closed 403） | PASS |
| `grid_inspector` | 403 `PERMISSION_PENDING_APPROVAL` | 403 | PASS |
| `township_manager` A/B | 403 | 403 | PASS |
| `production` A/B | 403 | 403 | PASS |
| `nobind`（账号未绑员工） | 403 | 403（选择器为上游 403 通用码，其余端点 `PERMISSION_PENDING_APPROVAL`） | PASS |
| `noorg`（有档案无在职指派） | 403 | 403 | PASS |
| `resigned`（离职） | 403 | 403 | PASS |
| `disabled`（is_active=false） | 401 | 401（登录即 403，无 token 下发；后续端点 401） | PASS |
| `NO_TOKEN` | 401 | 401 | PASS |

端点清单：`/employees/selector`、`/employees/profile/list`、`/departments/1/employees`、`/certificates`、`/safety-profiles`、`/positions`、`/position-training-requirements`、`/departments/tree`、`/departments`、`/history/employee/:id`。

#### 5.2.1b 员工域组织收敛（bound hse_manager，9 例）

| 端点 | 本组织员工 | 跨组织员工 | 结论 |
|---|---|---|---|
| 选择器详情 `/employees/selector/:id` | 200 code=0 | 200 code=-2（不存在） | PASS |
| 档案详情 `/employees/profile/:id` | 200 code=0 | 200 code=-2 | PASS |
| 证件按员工 `/certificates/employee/:id` | 200 code=0 | 空列表（不泄露） | PASS |
| 画像按员工 `/safety-profiles/employee/:id` | 200 code=0 | 200 code=-2 | PASS |
| 员工历史 `/history/employee/:id` | 200 code=0 | 空数组（不泄露） | PASS |
| 选择器列表 / 档案列表 / 证件列表 / 画像列表 | 200，行内均为本组织编码 | 乡镇B 员工编码 0 条泄漏 | PASS |

#### 5.2.2 D-1 隐患行级收敛

| 角色 | 列表期望 | 实测列表行数 | 跨组织详情 | 结论 |
|---|---|---|---|---|
| `admin` | 全量（模板 dump 既有隐患 + WPB03） | 全量 | — | PASS |
| `system_admin` | 全量 | 全量 | — | PASS |
| `hse_manager_bound` | 监督既有语义，D-3 待批准（本轮不做全量/行级断言） | 观测记录 | — | 记录（缺口，§6） |
| `hse_manager_unbound` | 隐患域未挂本闸门，既有监督语义（D-3 待批准） | 观测记录 | — | 记录（缺口，§6） |
| `township_manager_orgA` | 仅本乡镇 1 | 1 | 访问乡镇B 隐患详情 → 403 | PASS |
| `township_manager_orgB` | 仅本乡镇 1 | 1 | 访问乡镇A 隐患详情 → 403 | PASS |
| `production_orgA` | 仅本乡镇 1 | 1 | 访问乡镇B 隐患详情 → 403 | PASS |
| `production_orgB` | 仅本乡镇 1 | 1 | 访问乡镇A 隐患详情 → 403 | PASS |

#### 5.2.3 三违 / 事故读回归（第 2 轮叠加归属守卫）

| 端点 | admin | system_admin | hse_manager 绑定 | hse_manager 未绑定 | township_manager | production |
|---|---|---|---|---|---|---|
| `GET /api/violations/` | 200 PASS | 403（既有 `requireRole` 未列 system_admin，见 §6） | 200 PASS | 403 `ORG_SCOPE_UNRESOLVED` PASS | 403 PASS | 403 PASS |
| `GET /api/accidents/` | 200 PASS | 403（同上既有口径） | 200 PASS | 403 `ORG_SCOPE_UNRESOLVED` PASS | 403 PASS | 403 PASS |

> 说明：`system_admin` 在三违/事故路由拿到 403，是既有路由 `requireRole('admin','hse_manager')` 未将 `system_admin` 列入的既有口径（`violations/main.js:20`、`accidents/main.js:47`），与本轮改动无关；本轮不擅自放宽，列为待观察项。

#### 5.2.3b 网格 / 巡检 / 隐患记录（既有 `requireRole` + `applyProductionScope`，第 2 轮叠加归属守卫）

| 角色 | 期望 | 实测 | 结论 |
|---|---|---|---|
| `admin` | 200 | 200 | PASS |
| `system_admin` | 403（既有 `requireRole` 未列 system_admin，同 §5.2.3） | 403 | PASS |
| `hse_manager_bound` | 200 | 200 | PASS |
| `hse_manager_unbound` | 403 `ORG_SCOPE_UNRESOLVED` | 403 `ORG_SCOPE_UNRESOLVED` | PASS |
| `grid_inspector` | 403 | 403 | PASS |
| `township_manager_orgA` | 403 | 403 | PASS |
| `production_orgA` | 200（本人/本单位范围） | 200 | PASS |
| `production_orgB` | 200（本人/本单位范围） | 200 | PASS |

#### 5.2.4 越权写回归（G-3/G-7，DB 零写入）

| 场景 | 期望 | 实测 | 结论 |
|---|---|---|---|
| `grid_inspector` POST `/api/violations/`（入口 fail-closed） | 403 或 200 code=-1 | 200 code=-1（入口被业务闸门拦截） | PASS |
| `production_orgA` POST `/api/violations/` | 403 | 403 | PASS |
| `township_manager_orgA` POST `/api/accidents/` | 403 | 403 | PASS |

#### 5.2.5 数据库指纹（拒绝请求零写入）

- 指纹表：`users, employee, hse_org_unit, employee_assignment, employee_certificate, hazards, violation_records, accidents, grid_inspection_records, wechat_user_bindings, hse_assessment_deduction, token_blacklist, sys_operation_log, pg_sync_outbox`。
- T0（探针前）与 T1（探针后）逐表 `count + md5` 比对：**无变化**（`probe-result.json → fingerprint.noChange = true`），证明被拒绝的读/写请求未造成业务或鉴权表写入。

### 5.3 单元测试（Jest）

在 `worktrees/wp-b/server` 下执行（全量 Jest 由组织者集成后统一跑）：

| 命令 | 套件数 | 用例数 | 退出码 | 日志 |
|---|---|---|---|---|
| 第 1 轮范围相关基线 8 套件 | 8 | 235 | 0 | `evidence/wp-b/jest-scope-baseline.log` |
| 第 1 轮新增闸门单元测试 | 1 | 11 | 0 | `evidence/wp-b/jest-guard-new.log` |
| 第 1 轮隐患/员工身份回归 10 套件 | 10 | 138 | 0 | `evidence/wp-b/jest-targeted.log` |
| 第 2 轮目标回归 10 套件（身份/范围/隐患归属/巡检边界/闸门/证件画像/三违身份） | 10 | 150 | 0 | `evidence/wp-b/jest-targeted2.log` |

第 2 轮目标套件含：`pendingApprovalGuard`、`lineApersonnelRecordsOrgScope`、`w3-data-scope`、`w2-b-employee-profile-identity`、`hazardOrgAttribution`、`hazardResolvedMapping`、`inspection-production-boundary`、`inspectionCenterService`、`legacy-hazard-read-permission-closure`、`employee-violations-lookup`。未为过关放宽任何安全断言；既有 Jest 契约未因本轮守卫改动失败（`inspection-production-boundary` 夹具身份链按新口径补齐，非放宽安全）。

---

## 6. 缺口与未决项（`EXTERNAL_APPROVAL_REQUIRED` / 待办）

### 6.1 本轮已落地

- 非监督角色在员工域未决宽读端点 403；`hse_manager` 未绑定/无在职指派/身份失效 fail-closed 403。
- 选择器/档案/证件/安全画像/员工历史/部门下员工：绑定 `hse_manager` 服务层按本组织子树 SQL 收敛；越界详情按不存在（`-2`）或空集处理，不泄露存在性。
- 事故/三违/巡检（含隐患记录）读路由：未绑定/不可解析归属的 `hse_manager` 403 `ORG_SCOPE_UNRESOLVED`；`admin`/`system_admin` 全局行为不变。
- 岗位清单、岗位培训要求：无可靠 `hse_org_unit` 归属列，`hse_manager` 维持 pending fail-closed。

### 6.2 仍缺口（保持 `EXTERNAL_APPROVAL_REQUIRED`，不假装完成）

1. **D-3 绑定 `hse_manager` 在事故/三违/巡检/隐患记录/培训记录的服务层行级 SQL 收敛未实施**：本轮仅在路由层 fail-closed 不可解析归属者；绑定后这些域仍维持既有全量监督语义。需业务书面确认监督口径（全量 vs 按区域/组织分权）后再落地。
2. **组织树 / 部门扁平清单服务层未裁剪**：`getOrgTree`/`listDepartments` 返回 `hse_org_unit + department` 双树，department 叶子与 `hse_org_unit` 子树的对齐映射在现有数据模型下无法安全收敛，本轮未裁剪；`hse_manager` 经闸门后可见组织树全量（组织名/层级）。部门下员工清单已按子树收敛。
3. **员工域部分次级读路径未纳入行级收敛**：证件临期/过期列表、花名册版本号、各类统计接口（`certificates/stats`、`safety-profiles/stats` 等）未按组织子树过滤；跨组织枚举面较小，列为待补。
4. **D-4 写路径跨组织选人选部门未收敛**：三违被检查人、事故责任部门的选择范围规则未实现；本轮仅保持既有写权限闸门。
5. **D-6 证件/画像本人或上级可见规则未实施**：当前为组织子树收敛，本人/上级字段级口径待业务书面确认。
6. **`system_admin` 在三违/事故路由 403 的既有口径**：路由 `requireRole` 未列 `system_admin`，与 `auth.js` 中 `system_admin:['*']` 通配存在不一致；本轮不擅自改动，建议后续统一（路由层识别 `*` 通配，或显式放行 `system_admin`）。
7. **培训记录/入职培训/培训状态的组织范围**：`hr` 角色及监督角色可见范围未在本轮评估行级收敛。
8. **夹具列漂移（隔离库内适配，非闸门缺陷）**：模板 dump 缺 `employment_relation`/`roster_*`/`dept_name` 等列，隔离库内做了夹具级 `ALTER`；`hse_employee_relation` 与 `employee_assignment` 双表并行，种子做了在职指派镜像。
9. 探针未覆盖：附件对象、导出 CSV 的逐行归属、微信侧/小程序端、离线内存降级模式下的范围（降级模式受限角色已 fail-closed，见 `hazardService.js` 内存分支）。

---

## 7. 改动文件与 diff 统计

### 7.1 第 1 轮（`a352c99…`，5 文件 +216/-10）

| 文件 | 类型 | 改动 |
|---|---|---|
| `server/middleware/pendingApprovalGuard.js` | 修改 | 角色拆分、归属判定、两个新特征码、async |
| `server/middleware/pendingApprovalGuard.unit.test.js` | 新增 | 11 例单元测试 |
| `server/routes/hse-employee/history.js` | 修改 | D-5 闸门绑定 |
| `server/routes/hse-employee/org-tree.js` | 修改 | D-5 闸门绑定 |
| `server/services/hazardService.js` | 修改 | D-1 township_manager 行级收敛 |

### 7.2 第 2 轮（`7050cfa…`，19 文件 +331/-50）

| 文件 | 类型 | 改动 |
|---|---|---|
| `server/services/supervisionScope.js` | 新增 | 监督组织范围解析（全局直通 / hse_manager 归属收敛 / 其余直通） |
| `server/middleware/supervisionScopeGuard.js` | 新增 | 路由归属守卫（denied 403，异常 503） |
| `server/controllers/hse-selector.js` | 修改 | 三 handler 解析 scope 并传入 service |
| `server/controllers/hse-profile-center.js` | 修改 | 列表/详情/任职历史/驾驶员信息接 scope |
| `server/controllers/hse-certificates.js` | 修改 | 列表/详情/按员工接 scope |
| `server/controllers/hse-safety-profiles.js` | 修改 | 列表/按员工接 scope |
| `server/controllers/hse-history.js` | 修改 | 历史接 scope |
| `server/controllers/hse-org-tree.js` | 修改 | 部门下员工接 scope |
| `server/services/employeeSelectorService.js` | 修改 | 列表/详情/批量按子树过滤 |
| `server/services/employeeProfileService.js` | 修改 | 列表/详情/任职历史/驾驶员归属校验 |
| `server/services/employeeCertificateService.js` | 修改 | 列表 EXISTS 子树、详情/按员工归属校验 |
| `server/services/safetyProfileService.js` | 修改 | 列表 EXISTS 子树、按员工归属校验 |
| `server/services/employeeHistoryService.js` | 修改 | 越界历史空数组 |
| `server/services/orgTreeService.js` | 修改 | 部门下员工组织交集 |
| `server/routes/violations/main.js` | 修改 | 列表/统计/筛选/详情/证据链叠加归属守卫 |
| `server/routes/accidents/main.js` | 修改 | 列表/详情叠加归属守卫 |
| `server/routes/hse-employee/inspection-center.js` | 修改 | GET 路由统一叠加归属守卫 |
| `server/middleware/pendingApprovalGuard.js` | 修改 | pending 特征码 hse_manager 短路口径 |
| `server/__tests__/inspection-production-boundary.unit.test.js` | 修改 | 夹具身份链按新口径补齐（24 例通过） |

---

## 8. 边界与合规声明

- 未修改 `main`、PR #7、其他 worktree；未 push、未合并、未部署、未切流。
- 未触碰生产数据库、腾讯云、Cloudflare/Nginx/WPS/飞书；未连 5432 / 55432 / 55433 / 55434。
- 未改前端；未新增大模块/角色；未删除失败记录；未把 `EXTERNAL_APPROVAL_REQUIRED` 写成已批准。
- 隔离 Express 已停止，端口 15861 无监听；`server/` 无遗留 `.env`。
- 本轮结论仅基于隔离环境（PG 55435 + Express 15861）实测；外部真实环境验证、生产准入、生产发布授权为后续独立阶段，本轮不判定。

## 9. 最终状态

**PASS_WITH_GAPS**

- 已落地并验证：闸门拆分全局管理/监督；未绑定 `hse_manager` 员工域与事故/三违/巡检读路由 fail-closed；员工域选择器/档案/证件/画像/历史/部门员工按本组织子树 SQL 收敛；D-1 township_manager 隐患行级收敛；越权写回归 DB 零写入；目标 Jest 套件 150 用例通过。
- 未决：D-2/D-3/D-4/D-6 业务口径、绑定 `hse_manager` 在事故/三违/巡检/培训记录的行级收敛、组织树裁剪、证件/画像本人上级字段规则（见 §6），均保持 `EXTERNAL_APPROVAL_REQUIRED`，待业务书面批准后实施。
