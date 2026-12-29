# Sprint-11 工作线 D1 — 跨组织权限隔离 + 移动待办员工绑定 实测报告

| 项 | 值 |
|---|---|
| 工作线 | Sprint-11 / WP-D（跨组织权限隔离 + 移动待办员工绑定 + 小程序只读评估） |
| 报告范围 | D1：PC 隐患域跨组织隔离 E2E、角色边界、移动待办员工绑定 |
| Worktree | `F:\hse-sprint11\worktrees\wp-d-org-miniprogram` |
| 分支 | `sprint11/wp-d-org-miniprogram`（基线 HEAD `797b607`） |
| 隔离 PostgreSQL | `127.0.0.1:55432`（PG17，trust 无密码），库 `test_hse_sprint11_iso` |
| Express 实例 | `http://127.0.0.1:15813`（development，Outbox / 飞书 / WPS 全部关闭） |
| 测试数据 | 全部合成（账号、组织、员工、隐患、微信绑定），无生产数据 / 真实人员信息 |
| 证据目录 | `F:\hse-sprint11\evidence\wp-d-org-miniprogram\` |
| 总体状态 | **PASS_WITH_GAPS**（隔离 E2E 主体 PASS；移动待办绑定 PASS；grid_inspector 正向巡查路径因旧 dump 缺列只判 PASS_WITH_GAPS，见 §5） |

> 状态词表仅限：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。
> 本报告区分「实测证据」（真实命令 / HTTP 响应 / psql 行级回读，附证据文件）与「说明性材料」（源码口径、设计约束）。

---

## 1. 结论摘要（先看）

1. **跨组织读写隔离（production 双账号 A/B）：PASS。**
   - A 账号（乡镇A，org 23）创建隐患 id=2，B 账号（乡镇B，org 24）创建隐患 id=3；A、B 列表互不可见对方数据，跨组织详情 / 修改均被 403 行级守卫拒绝；跨组织 UPDATE 未落库（psql 行级回读证明 measure/status 未被改动）。
   - 判定依据不只是 403 状态码：同时核对了返回数据集合（list total / 记录 id）、响应消息文案，以及数据库行级证据。
2. **角色边界：PASS。** admin / hse_manager 列表可见全部 3 条隐患（不受组织子树收敛）；production 收敛到本人组织子树；grid_inspector 无隐患域权限码，访问隐患列表在权限层即 403。
3. **移动待办员工绑定：PASS。** 绑定 `users.employee_id` 且有 active 微信绑定的账号访问 `/api/mobile/v1/hazard/todos` 返回真实待办；`employee_id` 为 NULL 返回 403 `EMPLOYEE_NOT_BOUND`；已绑定员工但无 active 微信绑定返回 401 `WECHAT_BINDING_REQUIRED`。
4. **已知缺口（非隔离缺陷）：PASS_WITH_GAPS。** grid_inspector 正向巡查路径（grid-records）后端返回业务错误 `column e.employment_relation does not exist`，属隔离库 dump schema 与当前服务端字段漂移，不是权限 / 隔离缺陷；未在本轮定性为代码缺陷。

---

## 2. 环境与数据准备（实测）

### 2.1 隔离库构建

- 源 dump：`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（custom PGDMP，2902 TOC，PG17.10）。
- 目标库 `test_hse_sprint11_iso` 由该 dump `pg_restore` 恢复，restore exit=0（日志 `restore-sprint11-iso.log`）。基线：3 用户、2 员工、0 组织、1 条已关闭隐患、0 指派。
- 合成种子由 SQL 文件 `seed-wpd-org.sql` 注入（bcrypt 哈希含 `$`，必须 `-f` 文件方式执行，不能用 `psql -c` 内联，否则 shell 展开导致口令校验失败）。

### 2.2 合成组织与账号（psql 回读证据 `db-snapshot.txt`）

组织树（`hse_org_unit`）：

| id | org_name | org_type | org_code |
|---|---|---|---|
| 22 | WPD11 合成公司 | company | WPD11-COMPANY |
| 23 | WPD11 乡镇A | township | WPD11-TOWNA |
| 24 | WPD11 乡镇B | township | WPD11-TOWNB |

账号（`public.users`）：

| id | username | role | employee_id | 组织归属 | 微信绑定 |
|---|---|---|---|---|---|
| 5 | wpd11_admin | admin | 8 | — | — |
| 6 | wpd11_manager | hse_manager | 9 | — | — |
| 7 | wpd11_inspector | grid_inspector | 10 | org 23 | active（inspector） |
| 8 | wpd11_orgA | production | 11 | org 23 | active（orgA） |
| 9 | wpd11_orgB | production | 12 | org 24 | active（orgB） |
| 10 | wpd11_nobind | production | NULL | org 23 | 无 |
| 12 | wpd11_nobind_wx | production | 13 | org 24 | 无（补充账号，修正哈希见 `fix-nobindwx.sql`） |

员工与指派：employee 10→org 23、11→org 23、12→org 24（`employee_assignment`，is_current=TRUE，status=active）。微信绑定 `wx95fb0d2562b4e5a3`，bind_method=admin_manual，bind_status=active。

### 2.3 Express 启动

- 启动器：`launch-express.ps1`，注入 `NODE_ENV=development`、`PORT=15813`、DB 指向隔离库、合成 JWT/加密密钥，Outbox / 飞书 / WPS 开关全部 false。
- 健康检查：`GET /api/health` → `code=0, status=ok`（`express-out.log` / `express-err.log`）。
- 启动期非致命告警：`PYTHON_PATH` 未设置；MaterialPrice / file-records 表初始化连接超时（不影响隐患域）。

---

## 3. 权限与范围口径（说明性材料，源码为准）

### 3.1 角色权限码映射（`server/middleware/auth.js` ROLE_PERMISSIONS_MAP）

| 角色 | 隐患域权限码 | 备注 |
|---|---|---|
| admin | HSE 全量 + SITE_MGMT_WRITE | 不受组织子树收敛 |
| hse_manager | HSE_MANAGER_PERMISSIONS（去掉用户/角色管理码） | 不受组织子树收敛 |
| production | `hse:hazard:view / hazards:view / rectification:view / statistics:view / export / create / update`；**无 review / close / delete / import** | 行级范围由 `hazardScope.js` 收敛到本人组织子树 |
| grid_inspector | 仅 `hse:site:grid:view / create / update` | 无隐患域任何权限码 |

### 3.2 行级范围（`server/services/hazardScope.js`）

- 唯一可信身份链：`req.user.id → users.employee_id → employee_assignment(is_current=TRUE, status=active) → org_unit_id → hse_org_unit 子树（parent_id 递归）`。
- 仅 `production` 角色进入范围收敛；admin / hse_manager / 其他角色不追加范围条件。
- 隐患归属列 `responsible_dept_id` 为空的历史隐患，对 production 一律不可见/不可操作（fail-closed）。
- 归属派生不信任前端提交的 dept_id / 部门名 / employee_id；服务端按身份链推导。

### 3.3 移动身份两层守卫（`server/middleware/mobileAuth.js` + `authenticatedEmployeeResolver.js`）

1. JWT 认证（authMiddleware：JWT + 黑名单 + users.is_active）。
2. 员工解析：`users.employee_id` 为 NULL → 403 `EMPLOYEE_NOT_BOUND`；员工不存在 / 已失效 → 409。
3. 微信绑定闭环：必须存在当前 AppID 的 `active` 绑定；否则 401 `WECHAT_BINDING_REQUIRED`；绑定 employee_id 与解析身份不一致亦拒绝；token 早于重绑时间则失效。

---

## 4. PC 隐患域双组织隔离 E2E 实测

请求基址 `http://127.0.0.1:15813`；登录 token 见 `tokens.json`（6 主账号，HTTP 200，hasToken=true）。

### 4.1 基线（创建前）

| 账号 | 端点 | code | list total | 证据 |
|---|---|---|---|---|
| admin | GET /api/hazards | 0 | 1（仅 sprint10 旧隐患 id=1，responsible_dept_id NULL） | `list-baseline-wpd11_admin.json` |
| hse_manager | GET /api/hazards | 0 | 1 | `list-baseline-wpd11_manager.json` |
| orgA | GET /api/hazards | 0 | 0 | `list-baseline-wpd11_orgA.json` |
| orgB | GET /api/hazards | 0 | 0 | `list-baseline-wpd11_orgB.json` |
| inspector | GET /api/hazards | 403 | — | `iso-list-inspector.json`：`权限不足，缺少权限: hse:hazard:view` |
| nobind | GET /api/hazards | 403 | — | `list-baseline-wpd11_nobind.json`（0 字节，守卫拒绝） |

### 4.2 创建（服务端派生归属）

| 账号 | 端点 | 结果 | 证据 |
|---|---|---|---|
| orgA | POST /api/hazards | code=0，创建隐患 **id=2**，`responsible_dept_id=23` | `create-orgA.json` |
| orgB | POST /api/hazards | code=0，创建隐患 **id=3**，`responsible_dept_id=24` | `create-orgB.json` |

归属由服务端身份链派生，前端提交的 dept 不作为授权依据。

### 4.3 列表作用域（返回数据集合核对）

| 账号 | code | total | 集合内容 | 证据 |
|---|---|---|---|---|
| orgA | 0 | 1 | 仅隐患 id=2（乡镇A） | `iso-list-orgA.json` |
| orgB | 0 | 1 | 仅隐患 id=3（乡镇B） | `iso-list-orgB.json` |
| admin | 0 | 3 | id 1、2、3 全部 | `iso-list-admin.json` |
| hse_manager | 0 | 3 | id 1、2、3 全部 | `iso-list-manager.json` |

### 4.4 跨组织详情 / 修改 / 关闭（越权拒绝）

| 操作 | 账号 → 目标 | HTTP/业务 code | 响应消息 | 证据 |
|---|---|---|---|---|
| 详情 id=3 | orgA → orgB | 403 | 无权访问或操作其他单位的隐患数据 | `iso-detail-orgA-B.json` |
| 详情 id=2 | orgB → orgA | 403 | 无权访问或操作其他单位的隐患数据 | `iso-detail-orgB-A.json` |
| 本组织详情 id=2 | orgA → orgA | 200 / code=0 | 正常返回 | `iso-detail-orgA-A.json` |
| 本组织详情 id=3 | orgB → orgB | 200 / code=0 | 正常返回 | `iso-detail-orgB-B.json` |
| 修改 id=3 | orgA → orgB | 403 | 无权访问或操作其他单位的隐患数据 | `iso-update-orgA-B.json` |
| 修改 id=2 | orgB → orgA | 403 | 无权访问或操作其他单位的隐患数据 | `iso-update-orgB-A.json` |
| 关闭 id=3 | orgA → orgB | 403 | 权限不足，缺少权限: hse:hazard:close | `iso-close-orgA-B.json` |

> 关闭操作在**角色权限层**即被拒（production 本就无 `hse:hazard:close`），未到达行级守卫；两条防线均符合设计。

### 4.5 统计 / 筛选（范围收敛）

| 账号 | 端点 | code | total | 备注 | 证据 |
|---|---|---|---|---|---|
| orgA | GET /api/hazards/stats | 0 | 1（byRegion 仅 WPD11-TOWNA area） | 按本组织收敛 | `iso-stats-orgA.json` |
| orgB | GET /api/hazards/stats | 0 | 1（byRegion 仅 WPD11-TOWNB area） | 按本组织收敛 | `iso-stats-orgB.json` |

### 4.6 行级回读（跨组织写入未落库证据）

跨组织修改尝试后，psql 直接回读 `public.hazards`：

| id | status | responsible_dept_id | measure（前缀） |
|---|---|---|---|
| 1 | closed | NULL | 立即整改并更换防护设施（sprint10 旧隐患） |
| 2 | discovered | 23 | WPD11 townshipA rectification measure … |
| 3 | discovered | 24 | WPD11 townshipB rectification measure … |

证据：`iso-row-readback.sql`。隐患 2/3 的 measure/status 均为创建时原始值，跨组织 UPDATE 未持久化（与 403 行级守卫一致）。

### 4.7 角色正向路径核对

- admin / hse_manager：列表 total=3，可查看全部组织隐患（设计口径：管理角色不做子树收敛）。
- production：本组织内可创建、查看、修改；不可复查、关闭、删除。
- grid_inspector：隐患列表在权限层 403（缺 `hse:hazard:view`）；其正向巡查路径见 §5。

---

## 5. 已知缺口 / 既有问题（PASS_WITH_GAPS）

### 5.1 grid_inspector 巡查记录正向路径（数据 / schema 漂移）

- 端点：GET `/api/site-mgmt/grid-records`，inspector token 过 `hse:site:grid:view` 权限层（未在权限层 403），但业务查询返回 `code=-1, 操作失败，请稍后重试`（`iso-grid-inspector.json`）。
- 后端日志错误：`column e.employment_relation does not exist`。
- 判定：隔离库 dump 的旧 schema 缺少 `employment_relation` 列，与当前巡查服务端字段存在漂移；**不是权限或跨组织隔离缺陷**。本轮未定性为代码缺陷，也未修改服务端代码。需在后续轮次用当前 schema 迁移刷新隔离库后复测。

### 5.2 未执行 / 未覆盖

- 未对 production 账号做跨组织「指派（assign）/ 复查（review）」正向写路径的跨组织拒绝实测；本轮越权面已覆盖详情、修改、关闭与列表/统计范围。
- 未跑全量 Jest（按任务边界，全量 Jest 由 Organizer 最终统一执行）。

---

## 6. 移动待办员工绑定实测（`/api/mobile/v1/hazard/todos`）

| 账号 | 身份条件 | HTTP / code | errorCode | 结果 | 证据 |
|---|---|---|---|---|---|
| orgA | employee_id=11 + active 微信绑定 | 200 / code=0 | — | total=1，待办 recordId=2，rectifier WPD11-EMP04（WP D11 乡镇A员工） | `mobile-todos-wpd11_orgA.json`；身份见 `mobile-me-orgA.json`（employeeId=11, bound=true） |
| orgB | employee_id=12 + active 微信绑定 | 200 / code=0 | — | total=0（无指派给本员工的待办） | `mobile-todos-wpd11_orgB.json` |
| inspector | employee_id=10 + active 微信绑定 | 200 / code=0 | — | total=0 | `mobile-todos-wpd11_inspector.json` |
| nobind | `users.employee_id = NULL` | 403 | `EMPLOYEE_NOT_BOUND` | 拒绝：当前登录账号未绑定员工档案，请联系管理员完成绑定。 | `mobile-todos-nobind.json` |
| nobind_wx | employee_id=13 但无 active 微信绑定 | 401 | `WECHAT_BINDING_REQUIRED` | 拒绝：当前账号未绑定微信，请先完成微信绑定后再访问 | `mobile-todos-nobind_wx.json`；登录见 `login-nobind_wx.json` |

> 绑定判定链路与 §3.3 源码口径一致；待办只返回指派给当前员工（rectifier）的记录，不按组织外推。

---

## 7. 证据索引

| 类别 | 文件 |
|---|---|
| 种子 / 修正 SQL | `seed-wpd-org.sql`、`fix-nobindwx.sql` |
| DB 快照 | `db-snapshot.sql`、`db-snapshot.txt`、`iso-row-readback.sql` |
| 启动器 / 日志 | `launch-express.ps1`、`express-out.log`、`express-err.log`、`restore-sprint11-iso.log` |
| E2E 脚本 | `e2e-helpers.ps1`、`e2e-login.ps1`、`e2e-baseline.ps1`、`e2e-create.ps1`、`e2e-isolation.ps1`、`e2e-mobile.ps1` |
| 登录 token | `tokens.json`、`login-*.json` |
| 基线列表 | `list-baseline-*.json` |
| 创建 | `create-orgA.json`、`create-orgB.json` |
| 隔离列表/详情/修改/关闭/统计 | `iso-list-*.json`、`iso-detail-*.json`、`iso-update-*.json`、`iso-close-orgA-B.json`、`iso-stats-*.json`、`iso-grid-inspector.json`、`iso-list-inspector.json` |
| 移动待办 | `mobile-todos-*.json`、`mobile-me-orgA.json` |

---

## 8. 边界遵守与未决

- 未连接 5432 实例，未连接任何腾讯云 / 生产数据库；未执行生产 DDL / 部署 / 重启 / 改配置。
- 未修改 main、PR #7、Sprint-10 旧工作区及其他 wp-* worktree。
- 本轮未向远端 push。
- 代码改动：**无**（worktree 工作区干净，HEAD 仍为 `797b607`）；本轮为只读核验 + 合成数据 E2E，未修改服务端 / 小程序源码。
- 未决：① grid-records `employment_relation` 缺列需用当前 schema 刷新隔离库后复测；② 跨组织 assign / review 写路径可在后续轮次补测。
