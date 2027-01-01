# P1-3 角色与行级数据权限 —— HSE-GO-LIVE-ACCELERATION-02

| 项 | 值 |
|---|---|
| 工作线 | HSE-GO-LIVE-ACCELERATION-02 / P1-3（角色与行级数据权限） |
| 候选仓库 | `F:\hse-production-acceleration-02\worktrees\go-live-acceleration-02` |
| 分支 | `integration/hse-go-live-acceleration-02` |
| 基线 HEAD | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` |
| 本机隔离库 | `test_gl_accel02_c`（127.0.0.1:55437，trust，未连生产） |
| 证据 JSON | `evidence\p1-3-role-scope.json` |
| 测试日志 | `TEST-LOGS\goLive02RoleScope.unit.log`、`TEST-LOGS\goLive02RoleScope.integration.log` |
| 执行状态 | **PASS_WITH_GAPS**（本线范围用例通过；全量 Jest / TS / 浏览器 E2E 由主执行线统一跑） |

> 边界声明：本轮未执行 `git add/commit/push/checkout/reset/restore`；未修改 `server/services/mobileV1OpsService.js`、移动端路由、`server/db/migrations/`、`server/sql/`、`deploy/`、`sql/auth_schema.sql`、健康检查/启动入口；未安装新依赖、未连生产。工作树中上述跨线文件的既有改动属其他工作线，本线未触碰。

---

## 1. 现状盘点（代码/配置/测试实际核对，未编造）

### 1.1 现行有效角色（RBAC 映射：`server/middleware/auth.js` `ROLE_PERMISSIONS_MAP`）

| 角色码 | 现行 RBAC 是否在册 | 隐患域服务层范围分类（本轮注册表） | 权限码要点（节选） |
|---|---|---|---|
| `system_admin` | 是 | 公司级（COMPANY） | `['*']` 通配，覆盖全部权限码 |
| `admin` | 是 | 公司级（COMPANY） | 全部 HSE 管理码 + 现场管理生产执行子域写码（SITE_MGMT_WRITE_PERMISSIONS）；含隐患删除/复查/关闭 |
| `hse_manager` | 是（**保留为有效角色，未改名**） | 公司级（COMPANY） | HSE_MANAGER_PERMISSIONS 去掉 `hse:system:users` / `hse:system:roles`；隐患 view/统计/导出/创建/更新/删除/复查/关闭；无现场生产执行写码、无用户/角色管理码 |
| `group_admin` | 是 | 公司级（COMPANY，范围口径） | 公司总览/驾驶舱/经营/告警/风险/隐患/现场/培训/应急/目标/制度只读；无任何写码 |
| `general_manager` | 是（见待决 D-1） | 公司级（COMPANY，范围口径） | **`ROLE_PERMISSIONS_MAP` 中无权限码（空集合）**；路由层因缺码 403，服务层范围口径待裁定 |
| `production` | 是 | 身份链（IDENTITY） | 总览/通知；隐患 view/整改 view/统计/导出/创建/更新；现场/网格 view + 网格 create/update；培训 view/台账 + create/update；检查执行/记录 create。**无 review/close/delete/import/audit** |
| `township_manager` | 是 | 身份链（IDENTITY） | 总览；风险 view/事故 + create/update；隐患 view/列表/整改/告警/统计/create/update/delete/export；现场/网格 create/update/delete（无 purge）；培训/目标部分 create/update。**无 review/close 码** |
| `manager` | 是 | 既有执行角色（LEGACY_EXEC，待裁定 D-3） | 风险/隐患/现场/网格 create/update/delete + 隐患 export；人员/培训/应急只读；网格仅 create/update（无 delete/purge） |
| `viewer` | 是 | 既有只读角色（LEGACY_READONLY，待裁定 D-2） | 总览 view/驾驶舱/通知；隐患 view/列表。纯只读，无统计/导出/写码 |
| `grid_inspector` | 是 | 既有执行角色（LEGACY_EXEC，待裁定 D-3） | 网格 view/create/update；无隐患查看码（隐患域路由层 403） |

**未在册的历史遗留岗位名**（仅存在于 `server/config/hseRules/roles.json` 旧配置，不在现行 RBAC 映射）：
`safety_manager`、`dept_manager`、`safety_officer`、`employee`；以及空角色、脏角色名、`unknown_role`、`ghost_role` 等。现行 `getPermissionsForRole` 对这些角色返回**空集合**（fail-closed，不回落 viewer 只读）；本轮隐患域服务层进一步按 UNKNOWN 拒绝。

### 1.2 身份与组织身份来源（可信身份链，前端不可干预）

1. **认证主体**：`Authorization: Bearer <JWT>` → `server/middleware/auth.js` `authMiddleware` 校验令牌并查 `public.users`（`id/username/role/real_name/is_active`）注入 `req.user`；**角色以数据库 `users.role` 为准**，不信任前端传入的角色/范围参数。
2. **组织身份链（隐患/统计域）**：
   `req.user.id → public.users.employee_id → public.employee_assignment（is_current=TRUE, is_deleted=false, status='active'）→ org_unit_id → public.hse_org_unit`，再按 `parent_id` 递归取本人在职组织**子树**；归属不可解析（未绑员工、无有效在职归属、多条在职归属、DB 断连）一律 fail-closed。
3. **网格身份链（网格域 `gridScope`）**：`users.employee_id → grid_areas.personnel_id` 反查本人负责网格。
4. **三违检查人身份（`violationCheckerScope`）**：`users.employee_id → employee → v_employee_org_full + employment_relation`，公司/乡镇自查口径由规则库 `VIOLATION003` 的 `scope_config.checker_scope` 配置驱动，代码零硬编码人员/岗位；无法可靠判定 → `unknown`，有效值置 null fail-closed。

### 1.3 各域既有行级范围行为（本轮核对结论）

| 域 | 文件 | 既有范围行为 |
|---|---|---|
| 隐患治理 | `services/hazardService.js` | 基线仅 `production`、`township_manager` 走身份链子树；其余角色经 `resolveHazardScope` 不追加组织条件（`restricted=false`）；未识别角色基线亦不收敛，存在静默放宽 |
| 统计域 | `services/statisticsTrustService.js` | 公司级 `admin/system_admin/hse_manager/group_admin/general_manager` 不注入组织条件；其余角色走身份链；解析失败 `unavailable` |
| 人员/监督域 | `services/supervisionScope.js` | `system_admin/admin` 全局；`hse_manager` 身份链；其余角色未纳入（既有） |
| 网格域 | `services/gridScope.js` | 全网格：`system_admin/admin/hse_manager/township_manager`；本人网格：`grid_inspector/manager/production`；其余 `none` |
| 组织中间件 | `middleware/orgScope.js` | 仅 `production` 收敛 |
| 三违检查人 | `services/violationCheckerScope.js` | 规则库配置驱动；`unknown` fail-closed |

> 结论：隐患域基线确实只让 `production`、`township_manager` 进入身份链子树，其余监督/执行角色在隐患服务层不做行级收敛；这正是本轮收口的对象。

---

## 2. 建议权限矩阵（公司级 / 乡镇级 / 单位级 / 网格级 / 只读查看者）

> 说明：以下为**推荐口径**，不新增业务岗位、不臆造组织层级。表内“建议范围”与本轮已落地的注册表分类对照；标注“待裁定”的项目保持既有行为，未在本轮静默放宽。

| 层级 | 推荐角色 | 建议行级范围 | 建议操作权限 | 本轮落地口径 |
|---|---|---|---|---|
| 公司级（跨组织全量只读/监督） | `system_admin`、`admin`、`hse_manager`、`group_admin`、`general_manager` | 不追加组织条件，全量可见 | 按各自权限码；写/复查/关闭/删除由路由权限码独立判定 | 已纳入 COMPANY 注册表；`general_manager` 权限码空缺见 D-1 |
| 乡镇级（本乡镇子树） | `township_manager` | 本人在职组织子树（身份链子树） | 隐患/现场/网格/培训/目标本域内 create/update/delete；复查/关闭需另行授权 | 已纳入 IDENTITY，身份链收敛 |
| 单位级（本单位执行） | `production` | 本人在职组织子树（身份链子树） | 本单位隐患整改/创建/更新/本单位统计与导出；无删除/复查/关闭 | 已纳入 IDENTITY，身份链收敛 |
| 网格级（本人负责网格） | `grid_inspector`、`manager` | 网格域按 `gridScope` 本人网格；隐患域归属待裁定 | 网格巡查 view/create/update；隐患写码按映射 | 隐患域暂列 LEGACY_EXEC（D-3）；网格域既有 own_grid 不变 |
| 只读查看者 | `viewer` | 建议收敛到本人单位只读；**当前先保留既有全量只读**（避免误伤合法用例，待业务书面裁定 D-2） | 仅 `:view` 码；无统计/导出/写 | 暂列 LEGACY_READONLY |
| 未配置/历史遗留角色 | — | **最小安全范围：服务层拒绝（fail-closed）** | 无权限码 → 路由层 403；服务层不提供默认全量 | 已落地 UNKNOWN → 403 |

**矩阵规则（本轮实现遵循）**
- 角色分类与权限码解耦：注册表只决定“行级数据范围”，不授予任何写权限；写权限由 `requirePermission` 路由码独立判定。
- 前端隐藏按钮、前端传入的 `scope`/组织参数**不作为授权依据**。
- 未在注册表显式配置的角色，服务层 fail-closed，不默认全量。
- 既有合法角色（尤其 `hse_manager`）及其合法测试不被误伤。

---

## 3. 本轮代码实现与核心行为变化

### 3.1 修改文件

| 文件 | 变更 |
|---|---|
| `server/services/hazardScope.js` | 新增角色→范围分类注册表 `SCOPE_CLASS` 及导出清单 `COMPANY_LEVEL_ROLES / IDENTITY_SCOPE_ROLES / LEGACY_READONLY_ROLES / LEGACY_EXEC_ROLES`；新增 `classifyHazardRole(roleOrUser)`、`resolveHazardRoleScope(user)`；新增 `MESSAGES.UNKNOWN_ROLE`；隐患域与统计域共用同一口径 |
| `server/services/hazardService.js` | `resolveScopeOrDeny` 改为调用 `resolveHazardRoleScope`；移除服务内局部角色清单 `HAZARD_TOWNSHIP_SCOPE_ROLES`；UNKNOWN 角色返回 403 描述符；公司级/既有只读/既有执行角色行为与基线一致 |
| `server/services/statisticsTrustService.js` | 公司级角色清单改为引用 `hazardScope.COMPANY_LEVEL_ROLES`，消除两处清单漂移；其余角色身份链、解析失败 `unavailable` 口径不变 |
| `server/__tests__/fix09-hazard-safe-closure.unit.test.js` | 测试主体补齐 `role: 'hse_manager'`（服务层调用，原用例主体未带角色） |
| `server/__tests__/hazard-create-idempotency.unit.test.js` | 局部 mock 补齐 `resolveHazardRoleScope` 导出（适配新服务调用） |
| `server/__tests__/hazard-edit-delete-boundary.unit.test.js` | 测试主体补齐 `role: 'hse_manager'` |
| `server/__tests__/hazard-state-guard.unit.test.js` | 测试主体补齐 `role: 'hse_manager'` |
| `server/__tests__/hazardTransitionAudit.unit.test.js` | 测试主体角色由历史遗留 `safety_manager` 改为在册 `hse_manager` |

### 3.2 注册表分类（`hazardScope.js`）

- **COMPANY**：`system_admin, admin, hse_manager, group_admin, general_manager` —— `restricted=false`，不追加组织条件。
- **IDENTITY**：`production, township_manager` —— 身份链子树；解析失败 `allowed=false`。
- **LEGACY_READONLY**：`viewer` —— 既有全量只读行为保留（D-2）。
- **LEGACY_EXEC**：`manager, grid_inspector` —— 既有执行行为保留（D-3）。
- **UNKNOWN**：其余一切角色 —— `restricted=true, allowed=false, reason=UNKNOWN_ROLE`，服务层 403。

### 3.3 关键行为边界（不变项）

- `req.user` 为空（内部调用/未识别身份）不在范围层提前 403，交由各业务动作自身的身份校验处理（未识别复查人/关闭人 → -3，内部调用回退 unknown/0），保持既有服务层契约。
- 身份链解析失败（未绑员工、无在职归属、DB 断连）保持 fail-closed 拒绝。
- 统计域公司级清单与隐患域注册表同源；未配置角色在统计域仍走身份链，不可解析则 `unavailable`，不查业务台账放行。

### 3.4 调用链

路由（`routes/hazards/main.js`）→ `authMiddleware` 注入主体 → `requirePermission(权限码)` 路由层鉴权 → `hazardController` → `hazardService.*` → `resolveScopeOrDeny` → `hazardScope.resolveHazardRoleScope`（分类 + 身份链/子树）→ 行级条件 `scopeClause` 落到 SQL。

---

## 4. 新增越权测试与结果

### 4.1 测试文件

| 文件 | 类型 | 命令 | 退出码 | 通过 | 失败 |
|---|---|---|---|---|---|
| `server/__tests__/goLive02RoleScope.unit.test.js` | 单元/mock（不连库） | `pnpm exec jest goLive02RoleScope.unit.test.js --config jest.config.js --runInBand --ci` | 0 | 27 | 0 |
| `server/__tests__/goLive02RoleScope.integration.test.js` | 真实 Express 路由 + 中间件 + 隔离 PG | `pnpm exec jest goLive02RoleScope.integration.test.js --config jest.integration.config.js --runInBand --ci` | 0 | 30 | 0 |

集成环境变量：`ALLOW_INTEGRATION_TESTS=true, NODE_ENV=test, DB_NAME/DB_DATABASE/R03_TEST_PG_DBNAME=test_gl_accel02_c, DB_HOST=127.0.0.1, DB_PORT=55437, R03_TEST_PG_PORT=55437, DB_USER=postgres`。

### 4.2 覆盖矩阵（集成，真实路由）

| 操作 | 路由 | 覆盖结论 |
|---|---|---|
| 列表 | `GET /api/hazards` | production-A 仅见本单位 A；production-B 仅见 B；township-manager-B 仅见 B；unknown 403；grid_inspector 403（无查看码）；viewer 200（回归）；hse_manager/admin 全量可见（回归） |
| 详情 | `GET /api/hazards/:id` | production 跨单位/无归属 403；本单位 200；unknown 403；hse_manager 跨单位详情 200（不被误伤） |
| 统计 | `GET /api/hazards/stats` | production-A=本单位 3、production-B=本单位 2；viewer/unknown 403；hse_manager 全量 6（回归） |
| 导出 | `GET /api/hazards/export` | production-A CSV 仅含本单位、不含 B/无归属；viewer/unknown 403；hse_manager 含 A 与 B（回归） |
| 更新 | `PUT /api/hazards/:id` | production-A 改他单位 403 且数据不变；本单位 200；unknown 403 |
| 整改 | `PUT /api/hazards/:id/rectify` | 跨单位 403 状态不变；本单位 200；unknown 403 |
| 提交复查 | `PUT /api/hazards/:id/submit-review` | 跨单位 403 状态不变；本单位 200；unknown 403 |
| 复查 | `PUT /api/hazards/:id/review` | production 无复查码 → 路由层 403；unknown 403；hse_manager 复查合格 200 |
| 关闭 | `PUT /api/hazards/:id/close` | production 无关闭码 → 403；unknown 403；hse_manager 复查合格后正式关闭 200 |
| 统计域服务层 | `statisticsTrustService.getDomainStatistics('hazards', …)` | production-A=3、production-B=2；hse_manager=6；unknown `unavailable` fail-closed |

### 4.3 单元用例要点（mock）

- 注册表分类：公司级/身份链/只读/既有执行/UNKNOWN 分类正确；清单互不交叉；`hse_manager` 在公司级清单。
- 权限矩阵不变量：未知角色权限为空；`hse_manager` 保留隐患读取/统计/导出/复查/关闭码；`production` 无删除/复查/关闭；`viewer` 仅 `:view`；`system_admin` 持 `*`。
- 中间件：缺码 403、无主体 401、命中放行；`requireRole` 空清单 fail-closed。
- 统计域：公司级 SQL 不注入组织条件；身份链角色注入 `responsible_dept_id = ANY(...)`；未解析失败 `unavailable`。

### 4.4 回归核对

相关既有单元子集分三批回归，均退出码 0：① 权限门/统计信任/统计范围/矩阵契约/人员与组织范围/路由鉴权等 8 套件 215 通过；② 隐患安全关闭/状态机/履历/编辑删除边界 4 套件 78 通过；③ 隐患合同/检查联动/桥梁等 5 套件 52 通过；明细见 `evidence\p1-3-role-scope.json`。全量 Jest、TypeScript 检查、浏览器 E2E 由主执行线最终统一执行，本线未代跑。

---

## 5. 待决项与推荐方案

| 编号 | 待决项 | 现状 | 推荐方案 | 默认安全姿态 |
|---|---|---|---|---|
| D-1 | `general_manager` 在 RBAC 映射中无权限码，却被统计/隐患域列入公司级 | 路由层因无码 403；服务层按公司级不收敛 | 业务书面确认其是否为在册监督角色；若在册，补齐对应只读权限码；若不在册，从公司级清单移除 | 在裁定前，缺码即 403，不获得任何访问 |
| D-2 | `viewer` 隐患域当前服务层不追加组织条件（全量只读） | 既有行为回归保留 | 确认只读查看者应否收敛到本人单位只读；若需要，将其移入身份链分类 | 未收敛前不授予任何写/统计/导出码 |
| D-3 | `manager`、`grid_inspector` 隐患域行级范围未明确收敛 | 按既有执行角色保留 | 明确二者隐患归属（本单位/本人网格）后再迁入身份链或网格范围分类 | 服务层不新增放宽；写码仍由路由码兜底 |
| D-4 | 历史遗留角色 `safety_manager/dept_manager/safety_officer/employee` | 仅存旧 `roles.json`，不在现行映射 | 清理旧配置或完成到在册角色的迁移；过渡期按未知角色 fail-closed | 未在册即拒绝 |

---

## 6. 局限与 NOT_RUN

- **删除（remove）越权**：新增集成用例未单独覆盖隐患删除跨组织场景；删除边界由既有 `hazard-edit-delete-boundary.unit.test.js` 等单元用例覆盖（NOT_RUN in new integration）。
- **导出接口存在性**：已核对 `GET /api/hazards/export`（`hazardService.exportCsv`）存在并在集成用例实测，非 NOT_RUN。
- **全量 Jest / TS 编译 / 浏览器 E2E**：本线未统一执行，由主执行线收口；本报告不对其结果下结论。
- **跨线文件**：`mobileV1OpsService.js`、移动端路由、迁移、SQL、部署、`auth_schema.sql`、健康检查/启动入口未在本轮范围，未做改动。
- **测试数据**：集成库 `test_gl_accel02_c` 内测试数据带 `GLC02-` 唯一前缀，未使用全局 `MAX(id)`；`afterAll` 按前缀清理，结束后已核验隐患/用户/员工/组织残留均为 0。
- **统计域其余域**（风险、现场、培训、应急等）的跨组织口径本轮未逐一实测，仅核对隐患域与统计信任服务。

## 7. 回执结论

- 修改文件清单：见 §3.1；新增测试：`goLive02RoleScope.unit.test.js`（27 通过）、`goLive02RoleScope.integration.test.js`（30 通过）。
- 角色/权限矩阵结论：现行在册 10 个角色码 + 一类未知角色；`hse_manager` 保留为有效公司级角色；未配置角色服务层 fail-closed；公司级/身份链/只读/既有执行四类口径集中于 `hazardScope.js` 注册表。
- 新增越权测试覆盖：列表、详情、统计、导出、更新、整改、提交复查、复查、关闭，跨单位隔离、未配置角色拒绝、无码 403、`hse_manager` 合法访问不被误伤。
- 遗留待决：D-1 ~ D-4 见 §5；全量 Jest/TS/E2E 待主执行线统一跑。
