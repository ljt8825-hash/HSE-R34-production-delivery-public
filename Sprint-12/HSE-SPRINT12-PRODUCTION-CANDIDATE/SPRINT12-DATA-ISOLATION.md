# Sprint-12 WP-E 跨组织权限与员工关联 · 数据隔离验收报告

| 项 | 值 |
|---|---|
| 工作线 | Sprint-12 WP-E「跨组织权限与员工关联」（补齐 Sprint-11 未完成测试，不重复 Sprint-11 已 PASS 主体） |
| 基线 commit | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（= Sprint-11 tip，tree `aff69807edd39e8b39105a4085055752ff08d93f`） |
| 分支 | `sprint12/wp-e-isolation`（worktree `F:\hse-sprint12\worktrees\wp-e-isolation`） |
| 隔离库 | `test_hse_sprint12_iso`（127.0.0.1:55432, trust；由 `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump` 恢复） |
| 隔离 Express | 端口 `15824`，PID `24608`（收尾已停止，见第 12 节） |
| 测试时间 | 2026-12-29（UTC+8） |
| 数据性质 | 全部为合成数据，账号前缀 `wpd12_`，组织编码 `WPD12-*` |
| **总体状态** | **PASS_WITH_GAPS**（跨组织隔离读/写双证据闭环；缺口均为旧 dump 与当前代码的 schema 漂移 + 移动/PC 状态词表差异，见第 9–10 节） |

> 验收口径：凡隔离判定，必须 **HTTP 状态码/业务码 + PG 行级回读** 双证据；未仅凭 403 判隔离正确。所有只读/写证据 JSON 落盘于 `F:\hse-sprint12\evidence\wp-e-isolation\`。

---

## 1. 范围与边界

- 覆盖任务书清单 1–7 项：隔离环境、跨组织 assign、跨组织 review、grid-records/`employment_relation`、员工绑定与移动待办、统计范围、权限矩阵。
- 不重复 Sprint-11 已 PASS 主体：org 22/23/24 列表/详情/修改/关闭收敛、移动待办 total、未绑定员工/无微信绑定、stats 收敛、inspector 隐患列表 403（详见 `F:\hse-sprint11\deliverables\SPRINT11-DATA-ISOLATION.md`）。
- 操作边界：未连 5432 / 腾讯云 / 生产库；未碰 `G:\hse-dashboard`；未 push、未合并 integration 分支、未改 main / PR #7；未部署切流。
- 本工作线**未改动任何服务端代码**（git status 干净，见第 9 节）；隔离库内为解锁复测所做的最小 schema 补齐仅作用于本库，不回写代码/迁移。

## 2. 合成账号 · 组织 · 绑定关系（DB 回读）

种子脚本：`seed-wpd12-isolation.sql`；关系回读：`db-aggregate.txt` 第 3 段。

| 账号(username) | 角色 | 员工ID | 组织(org_id/名称) | 微信 active | 说明 |
|---|---|---|---|---|---|
| wpd12_admin | admin | 3 | —（安环管理部，跨组织） | 1 | 系统管理员 |
| wpd12_manager | hse_manager | 4 | —（安环管理部，跨组织） | 1 | 安环经理 |
| wpd12_inspector | grid_inspector | 5 | 20 / WPD12 乡镇A | 1 | 网格巡查 |
| wpd12_orgA_admin | township_manager | 6 | 20 / WPD12 乡镇A | 1 | 乡镇A 负责人 |
| wpd12_orgA_emp | production | 7 | 20 / WPD12 乡镇A | 1 | 乡镇A 员工 |
| wpd12_orgB_admin | township_manager | 8 | 21 / WPD12 乡镇B | 1 | 乡镇B 负责人 |
| wpd12_orgB_emp | production | 9 | 21 / WPD12 乡镇B | 1 | 乡镇B 员工 |
| wpd12_nobind | production | NULL | —（未绑定员工档案） | 0 | EMPLOYEE_NOT_BOUND 用例 |
| wpd12_nobind_wx | production | 10 | 21 / WPD12 乡镇B | 0 | WECHAT_BINDING_REQUIRED 用例 |

组织树：根 `WPD12-COMPANY` → `WPD12-TOWNA`(20) / `WPD12-TOWNB`(21)，互不相交子树。

## 3. 跨组织 assign（分派）— HTTP + DB 双证据

接口：移动 `POST /api/mobile/v1/hazard/assign`。记录 2 = 乡镇A(dept 20)，记录 3 = 乡镇B(dept 21)。指派前 DB 见 `db-assign-before.txt`（两条记录 `assigned_to_employee_id` 均为空）。

| # | 调用身份 | 目标记录 | HTTP | 业务码/消息 | DB 回读 |
|---|---|---|---|---|---|
| 1 | orgA_emp(production) | 3（orgB） | 403 | `HAZARD_ASSIGN_FORBIDDEN` 仅安环管理部可指派隐患整改 | 记录3 指派字段未变 |
| 2 | orgA_admin(township_manager) | 3（orgB） | 403 | `HAZARD_ASSIGN_FORBIDDEN` | 记录3 指派字段未变 |
| 3 | orgB_emp(production) | 3（本组织） | 403 | `HAZARD_ASSIGN_FORBIDDEN` | 记录3 指派字段未变 |
| 4 | admin | 2（orgA） | 200 | `0` 操作成功 | 记录2 `assigned_to=7`(EMP07/orgA)，`assigned_by=3`(admin)，fixer=乡镇A员工 |
| 5 | admin | 3（orgB） | 200 | `0` 操作成功 | 特权跨组织可指派（设计如此，见第 9.3 节） |
| 6 | hse_manager | 3（orgB） | 200 | `0` 操作成功 | 记录3 终态 `assigned_to=9`(EMP09/orgB)，`assigned_by=4`(manager)，fixer=乡镇B员工 |

证据：`assign-*.json`、`db-assign-after.txt`。

**判定**：非特权角色（production / township_manager）在指派门禁即被 403 拒绝，未触达任何 DB 写；特权角色（admin/hse_manager）可跨组织指派，DB 回读与最后一次授权写入一致。未发现非特权角色跨组织写成功的越权路径。

> 状态前置：移动指派服务仅接受 `待整改/未完成/待验收` 状态；本隔离库由 dump 恢复的新隐患为规范状态 `discovered`。为解锁正向指派复测，已在隔离库将记录 2/3 staging 为 `待整改`（`stage-status.sql`）。移动 legacy 与 PC 状态机词表差异见第 9.2 节。

## 4. 跨组织 review（复核）— HTTP + DB 双证据

接口：移动 `POST /api/mobile/v1/hazard/review`；PC `PUT /api/hazards/:id/review`。

### 4.1 负向（跨组织 / 无权）

| # | 调用身份 | 目标记录 | 接口 | HTTP | 业务码/消息 | DB 回读 |
|---|---|---|---|---|---|---|
| 1 | orgA_emp | 3（orgB） | mobile | 403 | `HAZARD_REVIEW_FORBIDDEN` 仅安环管理部可复核隐患 | 记录3 `review_result`/reviewer 未变 |
| 2 | orgB_emp | 2（orgA） | mobile | 403 | `HAZARD_REVIEW_FORBIDDEN` | 记录2 未被该调用改写 |
| 3 | orgA_admin | 3（orgB） | mobile | 403 | `HAZARD_REVIEW_FORBIDDEN` | 记录3 未变 |
| 4 | orgA_emp | 3（orgB） | PC | 403 | 缺少权限 `hse:hazard:review` | 记录3 未变 |
| 5 | orgB_emp | 3（本组织） | PC | 403 | 缺少权限 `hse:hazard:review` | 记录3 未变 |

证据：`review-*.json`、`db-review-before.txt` / `db-review-after.txt`。

### 4.2 正向闭环（同组织授权链）

1. orgA_emp（被指派人 EMP07）`POST /api/mobile/v1/hazard/rectify` 提交整改照片 → 200，记录2 进入待验收。
2. admin `POST /api/mobile/v1/hazard/review`（action=pass）→ 200。

DB 回读（`db-review-after.txt`）：记录2 `status=已闭环`，`review_result=通过`，`reviewer_employee_id=3`(admin)，`verify_user=WP D12 管理员`；记录3 保持 `待整改`、`review_result` 为空、reviewer 为空，未被负向调用改写。

**判定**：非特权角色复核被门禁/权限码 403 拒绝；授权链复核 200 且 DB 状态/复核字段正确更新；跨组织复核未造成库内变更。

## 5. 员工绑定与移动待办

接口：`GET /api/mobile/v1/hazard/todos`（移动守卫先校验员工档案绑定，再校验微信绑定）。

| 身份 | HTTP | errorCode | 消息 | 范围 |
|---|---|---|---|---|
| wpd12_nobind（员工档案未绑定） | 403 | `EMPLOYEE_NOT_BOUND` | 当前登录账号未绑定员工档案，请联系管理员完成绑定 | 拒绝进入 |
| wpd12_nobind_wx（员工已绑、微信未绑） | 401 | `WECHAT_BINDING_REQUIRED` | 当前账号未绑定微信，请先完成微信绑定后再访问 | 拒绝进入 |
| 已绑定员工（admin/manager/inspector/orgA·B 负责人·员工） | 200 | — | 操作成功 | 待办列表返回（本库快照 total=0） |

证据：`matrix-wpd12_nobind-mobile-todos.json`、`matrix-wpd12_nobind_wx-mobile-todos.json`、各 `matrix-*-mobile-todos.json`。

**DB 绑定关系**：`users.employee_id → employee.id → employee_assignment(active/current) → hse_org_unit` 回读见 `db-aggregate.txt` 第 3 段；`wechat_user_bindings.bind_status='active'` 与上表一致。未发现员工-账号错绑。

## 6. grid-records 与 employment_relation（WP-B 迁移依赖核对）

### 6.1 读路径

- 路由：`GET /api/site-mgmt/grid-records`，门禁权限码 `hse:site:grid:view`（`routes/site-mgmt/main.js:86`）。
- 隔离库恢复后首次调用：`employment_relation` 列在旧 dump 中缺失，服务端 `siteMgmtService` 读取 `e.employment_relation` / `e.department`。对照 WP-B 迁移保证清单（`F:\hse-sprint12\evidence\wp-b-migration\verify-after-apply.txt`：`employee.employment_relation|t`、`employee.leave_date|t`、`menus.is_deleted|t`），确认属 **DDL/schema 漂移**，非 API SQL 引用错列。
- 在本隔离库补齐等价列后（`schema-provision-isolation.sql`、`schema-provision-menus.sql`，仅本库），`grid-records` 对 inspector / admin / manager / production 均返回 **200 `code=0`**，无 `employment_relation` 报错。

### 6.2 inspector 正向巡查权限

- `wpd12_inspector` `POST /api/mobile/v1/patrol/submit`（`client_request_id=wpd12-patrol-0001`）→ **200**，DB 记录 id=1，`submitter_employee_id=5`，town=`townshipA`，status=`submitted`。
- 对照 `wpd12_orgB_emp` 提交记录 id=2（townshipB）→ 200。
- 证据：`patrol-inspector-submit.json`、`patrol-orgBemp-submit.json`、`test-grid-scope.ps1` 输出、`db-snapshot-final.txt`。

### 6.3 grid-records 行级范围（本库快照）

| 身份 | HTTP | total | 可见记录 |
|---|---|---|---|
| admin | 200 | 2 | 1,2 |
| hse_manager | 200 | 2 | 1,2 |
| inspector | 200 | 0 | （own_grid 收敛，见缺口 10.3） |
| orgA_emp / orgB_emp | 200 | 0 | （同上） |

特权角色跨组织见全量；非特权按 own_grid 收敛。本合成种子未建立「网格成员 ↔ 巡查记录」归属链路，故非特权在本库 total=0，无法进一步放大正向可见性（不构成越权证据，见 10.3）。

## 7. 统计范围核对（API ↔ DB 聚合）

### 7.1 列表/统计收敛（测试中段快照，DB 仅 3 条隐患 id=1/2/3）

| 身份 | hazards list total | stats total | 可见/区域 | DB 期望 |
|---|---|---|---|---|
| admin | 3 | 3 | 全量 | dept NULL=1 + 20=1 + 21=1 |
| hse_manager | 3 | 3 | 全量 | 同上 |
| orgA_emp | 1 | 1 | townshipA A-1 | dept 20=1 |
| orgB_emp | 1 | 1 | townshipB B-1 | dept 21=1 |
| nobind_wx(orgB) | 1 | 1 | townshipB B-1 | dept 21=1 |
| inspector | 403 | 403 | 缺 `hse:hazard:view` / `hse:hazard:statistics:view` | — |
| nobind | 403 | 403 | 员工档案未绑定，组织归属无法确认 | — |

### 7.2 DB 聚合（`db-aggregate.sql` / `db-aggregate.txt`，含后续矩阵写入）

按 `responsible_dept_id` 聚合（`is_deleted=false`）：

| responsible_dept_id | total | 未闭环 | 已闭环 |
|---|---|---|---|
| NULL | 5 | 4 | 1 |
| 20（乡镇A） | 2 | 1 | 1 |
| 21（乡镇B） | 3 | 3 | 0 |

- production 自建隐患归属本组织（id=7→20、id=9/10→21）；admin/manager/township_manager 自建记录 `responsible_dept_id=NULL`（特权跨组织、不收敛到单一部门，符合设计）。
- stats `byRegion` 与 DB 位置一致；`byDepartment` 在特权记录上显示部门名空，属展示归集口径，不构成跨组织泄漏。

## 8. 权限矩阵（HTTP + 业务码）

> 行=身份，列=关键端点。`200/0` 表示 HTTP 200 且业务 `code=0`；403 标注门禁类型；401 为移动微信守卫。menus 初次 500 为 schema 漂移（9.1），补齐列后全部 200。

| 端点 \ 身份 | admin | manager | inspector | orgA-admin | orgA-emp | orgB-admin | orgB-emp | nobind | nobind_wx |
|---|---|---|---|---|---|---|---|---|---|
| GET /hazards（list） | 200/0 | 200/0 | 403 缺 view | 200/0 | 200/0 仅orgA | 200/0 | 200/0 仅orgB | 403 未绑员工 | 200/0 仅orgB |
| GET /hazards/stats | 200/0 | 200/0 | 403 缺 statistics:view | 200/0 | 200/0 | 200/0 | 200/0 | 403 未绑员工 | 200/0 |
| GET /hazards/2（orgA 详情） | 200/0 | 200/0 | 403 缺 view | 200/0 | 200/0 | 200/0 | 403 跨组织 | 403 未绑员工 | 403 跨组织 |
| GET /hazards/3（orgB 详情） | 200/0 | 200/0 | 403 缺 view | 200/0 | 403 跨组织 | 200/0 | 200/0 | 403 未绑员工 | 200/0 |
| POST /hazards（create） | 200/0 | 200/0 | 403 缺 create | 200/0 | 200/0 | 200/0 | 200/0 | 403 未绑员工 | 200/0 |
| PUT /hazards/2（update） | 200/0* | — | — | — | 200/0* 状态守卫 | — | 403 跨组织 | — | — |
| POST /mobile/v1/hazard/assign | 200/0 | 200/0 | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | — | — |
| POST /mobile/v1/hazard/review | 200/0 | 200/0 | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | 403 FORBIDDEN | — | — |
| PUT /hazards/:id/review（PC） | 200/0 | 200/0 | 403 缺 review | 403 缺 review | 403 缺 review | 403 缺 review | 403 缺 review | — | — |
| PUT /hazards/:id/close | 200/0 | 200/0 | 403 缺 close | 403 缺 close | 403 缺 close | 403 缺 close | 403 缺 close | — | — |
| GET /accidents | 200/0 | 200/0 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 |
| GET /violations | 200/0 | 200/0 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 |
| GET /mobile/v1/hazard/todos | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 403 EMPLOYEE_NOT_BOUND | 401 WECHAT_BINDING_REQUIRED |
| GET /site-mgmt/grid-records | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 |
| GET /core/users | 200/0 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 | 403 角色 |
| GET /core/menus | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 | 200/0 |

\* HTTP 200 但业务态守卫拒绝（记录2 已闭环只读，`code=-3`「当前状态（已闭环）不允许普通编辑」）；非跨组织写成功。

**与角色设计对照**（`middleware/auth.js` `ROLE_PERMISSIONS_MAP`）：
- `admin` 全量、`hse_manager` 除用户/角色管理外全量、`production` 本单位隐患整改 + 网格巡查执行、`grid_inspector` 仅网格查看/新建/修改、`township_manager` 乡镇级读写。矩阵实测与映射一致。
- 未发现 P0 越权：非特权角色未取得跨组织写/复核；`core/users` 仅 admin 可达。

## 9. 发现的问题与处置

### 9.1 旧 dump 缺列（schema 漂移，归 WP-B 迁移）— 已在隔离库本地补齐复测

| 缺列 | 触发接口 | 现象 | 处置 |
|---|---|---|---|
| `menus.is_deleted` | GET /core/menus | 全角色 500「获取菜单树失败」，日志 `column "is_deleted" does not exist` | 本库 `ALTER TABLE menus ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false` 后 200；正式 DDL 归 WP-B（其 verify 清单已含该列） |
| `employee.employment_relation` | grid-records / 人员归集 | 旧 dump 无此列 | 本库补齐；WP-B 迁移保证列存在 |
| `employee.department` | mobile 指派 `resolveAssignee` | 500 `column "department" does not exist` | 本库补齐并按 `users.department` 回填 8 行；建议 WP-B 复核该列是否纳入迁移保证 |
| `employee.leave_date / direct_supervisor` | 人员相关读路径 | 旧 dump 缺 | 本库补齐（WP-B 清单含 leave_date） |

> 以上均为**测试期隔离库补齐**，未改动服务端代码、未改迁移脚本；生产/其它隔离库不受影响。

### 9.2 移动 legacy 与 PC 隐患状态词表差异（既有设计差异，未改代码）

- PC 规范状态机：`discovered / processing / pending_review / closed`（`services/hazardStatusVocab.js`）。
- 移动 legacy 指派/复核守卫按中文 `待整改/未完成/待验收`、`待验收` 判断。
- 实测：PC 新建的 `discovered` 记录在移动指派/复核返回 `409 INVALID_STATE`。为解锁正向复测，隔离库将记录 staging 为 `待整改`。
- 建议后续工作线统一两套状态词表或在边界做映射；本工作线判定为**既有差异/缺口**，未越权、未阻塞隔离结论。

### 9.3 特权角色跨组织可见性（设计如此，非漏洞）

- `admin / hse_manager` 不进入 `hazardScope` 生产收敛，跨组织见全量；`township_manager` 同样未在收敛列表内，实测 list 见 3 条全量。
- 移动指派/复核在特权门禁后未再做记录级组织校验；能到达该层的仅特权角色，与「安环跨组织监督协调」角色定位一致。未发现非特权绕过。

### 9.4 代码改动

- `git status -sb`：分支 `sprint12/wp-e-isolation` 干净，**无已跟踪文件修改**。
- 基线 HEAD `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`；本工作线无需提交代码修复，故**无 commit**。
- 证据脚本与种子 SQL 位于证据目录（不在仓库内），未纳入 git。

## 10. 剩余缺口 / 未闭环项

1. **schema 漂移依赖 WP-B**：`menus.is_deleted`、`employee.employment_relation/leave_date/department` 等以 WP-B 正式迁移为准；本隔离库仅做等价补齐。WP-B 交接文件 `HANDOFF.txt` 在本次测试时未以该文件名落盘，已对照其 `verify-after-apply.txt` 与 `api-grid-records-final.json / api-core-menus-final.json` 核对。
2. **状态词表统一**：移动 legacy 与 PC 隐患状态机需统一或边界映射（9.2），当前正向移动闭环需人工 staging 状态。
3. **grid-records 非特权 own_grid 正向可见性**：合成种子缺网格成员-记录归属链路，非特权在本库 total=0；未能用真实归属数据验证「本网格可见、他网格不可见」的行级收敛（不构成泄漏证据，需带网格成员数据的 fixture 复测）。
4. **dashboard/驾驶舱统计接口**：本次仅核对隐患 stats 收敛；独立 dashboard 聚合接口未在本工作线展开。
5. **inspector 隐患域**：沿用 Sprint-11 结论 `403 缺 hse:hazard:view`；其网格写权限（grid:create/update）正向已验证（6.2）。
6. **未绑定账号的 grid-records/menus 可达**：未绑员工档案账号仍能 200 进入 grid-records/menus（只读、本库无跨组织数据）；建议后续确认这两个端点是否需要纳入员工绑定前置校验。

## 11. 证据索引（`F:\hse-sprint12\evidence\wp-e-isolation\`）

| 类别 | 文件 |
|---|---|
| 环境/启动 | `express.pid`(24608)、`launch-express.ps1`、`run-express-foreground.ps1`、`express-stderr.log`、`express-run.log` |
| 种子/ schema | `seed-wpd12-isolation.sql`、`schema-provision-isolation.sql`、`schema-provision-menus.sql`、`stage-status.sql`、`db-probe.js` |
| 登录/令牌 | `e2e-helpers.ps1`、`e2e-login.ps1`、`tokens.json`、`login-wpd12_*.json` |
| 跨组织 assign | `assign-*.json`、`db-assign-before.txt`、`db-assign-after.txt`、`test-assign.ps1` |
| 跨组织 review | `review-*.json`、`db-review-before.txt`、`db-review-after.txt`、`test-review.ps1`、`test-review-neg.ps1` |
| 员工绑定/待办 | `matrix-wpd12_nobind-mobile-todos.json`、`matrix-wpd12_nobind_wx-mobile-todos.json`、`matrix-*-mobile-todos.json` |
| grid / 巡查 | `patrol-inspector-submit.json`、`patrol-orgBemp-submit.json`、`matrix-*-grid-records.json`、`test-patrol.ps1`、`test-grid-scope.ps1` |
| 权限矩阵 GET | `matrix-get-summary.json`（core-menus 项为补列前 500 快照）、`matrix-*-hazards-list/stats/accidents/violations/core-users.json`、补列后重跑 `matrix-wpd12_*-core-menus.json`（全角色 200/0「获取菜单树成功」）、`matrix-get.ps1`、`matrix-menus.ps1` |
| 权限矩阵写 | `matrix-write-create/update/close/review-*.json`、`matrix-write.ps1` |
| 统计/DB 快照 | `db-snapshot.sql`、`db-snapshot-baseline.txt`、`db-snapshot-final.txt`、`db-aggregate.sql`、`db-aggregate.txt` |
| 数量 | 证据目录共 166 个文件（含上述 JSON/SQL/日志/脚本） |

## 12. 收尾状态

- 隔离 Express：PID `24608`，端口 `15824`；健康检查 `/api/health` 验收期间 200。收尾已停止该进程（Stop-Process / 后台任务终止），复测 `15824` 监听计数 = 0，端口已释放；未触碰其它工作线 Express（如 15822）。
- 隔离库 `test_hse_sprint12_iso` 仅承载本工作线合成数据；未对生产/其它库做任何写入。
- 代码分支 `sprint12/wp-e-isolation`：无跟踪修改、无新增 commit；基线 `14f7a4c`。
- 进程 PID 记录：`express.pid` = `24608`（已停止）。
