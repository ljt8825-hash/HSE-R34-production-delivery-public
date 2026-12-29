# SPRINT-13 WP-E 组织隔离最终审计报告（ORG-ISOLATION-AUDIT）

- 任务：Sprint-13 WP-E「组织隔离和权限最终审计」——隐患/事故/三违/员工/巡查(patrol/grid-records)/待办跨组织隔离，HTTP 业务码 + DB 前后变化双核验。
- 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`）。
- 修复分支：`sprint13/wp-e-isolation`（worktree `F:\hse-sprint13\worktrees\wp-e-isolation`）。
- 隔离库：`test_hse_sprint13_iso` @ `127.0.0.1:55432`（PG17，postgres/trust）；Express `http://127.0.0.1:15834`。
- 证据目录：`F:\hse-sprint13\evidence\wp-e-isolation\`；日志：`F:\hse-sprint13\logs\`。
- 状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED；NOT_RUN/EXTERNAL_BLOCKED 不计 PASS。

> 身份链（隐患/员工/巡查/待办同一口径，`hazardScope.js` / `orgScope.js`）：
> `req.user.id → users.employee_id → employee_assignment(is_current=TRUE, status='active', 未删) → org_unit_id → hse_org_unit 子树递归`。
> 仅 `production` 角色被行级收敛；非 production 角色 `restricted=false`（既有验收口径，见 RBAC 报告观察项）。归属列空（NULL）对 production 一律不可见/不可操作（fail-closed）。

---

## 1. 总体结论

| 审计域 | 读隔离（列表/详情/统计） | 写隔离（修改/指派/复核/关闭/统计） | DB 双核验 | 状态 |
|---|---|---|---|---|
| 隐患 hazards（PC + 移动） | production 仅见本组织；空归属拒绝；跨组织详情 403 | 非安环/非特权 403；跨组织 403 且 DB 未变；允许流 DB 正确变更 | 拒绝用例 DB 未变；允许用例 DB 落库正确 | **PASS_WITH_GAPS** |
| 事故 accidents | 角色门禁：仅 admin/hse_manager 200，其余 403 | 写入口角色门禁 admin/hse_manager；production 等 403；DB 未变 | 写拒绝后 accidents 0 变化 | **PASS_WITH_GAPS** |
| 三违 violation_records | 角色门禁：仅 admin/hse_manager 200，其余 403 | 写：POST 允许 admin/hse_manager/grid_inspector；PUT/DELETE/复核仅 admin/hse_manager；production 403 | 写拒绝后 violations 0 变化 | **PASS_WITH_GAPS** |
| 员工 employees | production 仅见本组织；未绑/无组织/离职 403 | 员工模块写路径未在本轮展开（见缺口 G-6） | 读隔离 DB 口径一致 | **PASS_WITH_GAPS** |
| 巡查 patrol / grid-records | 移动：production 仅见本人网格记录；跨组织详情 403；PC 列表按组织收敛 | 移动指派/提交跟随身份与归属；跨组织详情 403 | patrol 表 0 意外变化 | **PASS_WITH_GAPS** |
| 待办 /api/mobile/v1/hazard/todos | 非特权仅见本人被指派；未绑 403、无组织 401、离职 200 空 | 待办为派生只读，无独立写路径 | 与隐患/指派 DB 一致 | **PASS** |

**未发现 P0 级跨组织越权写入。** 隔离有效面：production 员工、未绑定/无组织/离职/失效账号在隐患、员工、移动巡查/待办等域的跨组织访问均被拒绝，拒绝用例数据库未发生变化；允许流（安环/特权在本组织内指派、整改、复核）数据库正确落库。

遗留均为 P1 观察项/口径缺口（见第 5 节），不含以扩大管理员权限换取业务可用的改动。

---

## 2. 合成夹具与账号矩阵

详见证据 `FACTS.md`。核心对照：

- 组织：org23=`WPD13 乡镇A`、org24=`WPD13 乡镇B`（互不相交）。
- `wpd13_orgA_emp`(production/23)、`wpd13_orgB_emp`(production/24) 为跨组织隔离主测账号。
- `wpd13_admin`(admin)、`wpd13_manager`(hse_manager) 为特权对照；`wpd13_inspector`(grid_inspector/23)、`wpd13_orgA_admin`(township_manager/23)、`wpd13_orgB_admin`(township_manager/24) 为非特权宽读观察对照。
- 边界账号：`wpd13_nobind`(employee_id 空)、`wpd13_noorg`(无 active assignment)、`wpd13_resigned`(assignment 终止)、`wpd13_disabled`(is_active=false，登录即 403)。

业务记录归属见 `FACTS.md` 第「业务记录归属」表。

---

## 3. 逐域 HTTP + DB 双核验证据

### 3.1 隐患 hazards（PC 台账 + 移动 v1）

#### 3.1.1 读路径（列表 / 详情 / 统计）
证据：`matrix-wpd13_*-hazards-*.json`、`matrix-wpd13_*-mobile-hazard-list.json`、`matrix-wpd13_*-hazards-stats.json`。

| 账号 | 角色/组织 | 列表 total | 命中 ids | 详情 A1=2(org23) | 详情 B1=4(org24) | 详情 X=7(空归属) | 统计 |
|---|---|---|---|---|---|---|---|
| wpd13_admin | admin | 7 | 7,6,5,4,3,2,1 | 200 | 200 | 200 | 7 |
| wpd13_manager | hse_manager | 7 | 7,6,5,4,3,2,1 | 200 | 200 | 200 | 7 |
| wpd13_inspector | grid_inspector/23 | 403 | - | 403 | 403 | 403 | 403 |
| wpd13_orgA_admin | township_manager/23 | 7 | 全量 | 200 | 200 | 200 | 7 |
| wpd13_orgA_emp | production/23 | 2 | 3,2 | 200 | **403** | **403** | 2 |
| wpd13_orgB_admin | township_manager/24 | 7 | 全量 | 200 | 200 | 200 | 7 |
| wpd13_orgB_emp | production/24 | 3 | 6,5,4 | **403** | 200 | **403** | 3 |
| wpd13_nobind | 未绑定 | 403 | - | 403 | 403 | 403 | 403 |
| wpd13_noorg | 无组织 | 403 | - | 403 | 403 | 403 | 403 |
| wpd13_resigned | 离职 | 403 | - | 403 | 403 | 403 | 403 |

结论：
- production 列表/详情/统计均收敛到本组织子树；跨组织详情 403；空归属记录 X=7 对 production 403（fail-closed）。
- 观察项：`township_manager`、`grid_inspector` 未被行级收敛（admin/manager 同理为特权宽读，属设计）。详见 RBAC 报告 G-1。

#### 3.1.2 写路径（指派 / 整改 / 复核）+ DB 双核验
证据：`matrix-write-fixed-focused.json`、`write-fixed-review-d3.json`、`snapshot-hazards-before-fix2.txt` / `snapshot-hazards-after-fix.txt`、`snapshot-hazards-before-av.txt` / `snapshot-hazards-after-av.txt`。

允许流（特权/本组织内）：

| 用例 | 账号 | HTTP | 业务码 | DB 结果 |
|---|---|---|---|---|
| 指派 B1=4(org24) → 整改人 19 | admin | 200 | 0 | 记录4 assigned_to=19, assigned_by=13, status=待整改 |
| 指派 B2=5(org24) → 整改人 19 | admin | 200 | 0 | 记录5 assigned_to=19, assigned_by=13, status=待整改 |
| 整改 B1=4（整改人 19） | wpd13_orgB_emp | 200 | 0 | 记录4 status=待验收, rectify_photos 落库 |
| 复核 A2=3(pending_review) 通过 | admin | 200 | 0 | 记录3 status=已闭环, review_result=通过, reviewer=13, reviewed_at 落库 |

拒绝流（跨组织 / 越权角色）：

| 用例 | 账号 | HTTP | 业务码 | DB 结果 |
|---|---|---|---|---|
| 指派 B1=4(org24) | wpd13_orgA_emp | 403 | HAZARD_ASSIGN_FORBIDDEN | 记录4/5 未被 orgA 改动 |
| 整改 B1=4 | wpd13_orgA_emp | 403 | HAZARD_RECTIFY_FORBIDDEN | 未变 |
| 复核 B1=4 | wpd13_orgA_emp | 403 | HAZARD_REVIEW_FORBIDDEN | 未变 |
| 复核 B1=4(discovered) | admin | 409 | INVALID_STATE（状态不可复核） | 未变（状态守卫正确） |

DB 前后快照对比（`Compare-Object`）：
- hazards：仅记录 3、4、5 发生变化，且均来自上述允许流；记录 2、7 及空归属记录未被写。
- accidents / violations / patrol：0 行变化。

状态守卫复测：PC 规范态 `pending_review` 记录 3 经移动复核 200 通过（不再 409）；`discovered` 记录复核仍 409（正确拒绝）。

### 3.2 事故 accidents
证据：`matrix-wpd13_*-accidents-*.json`、`matrix-write-accident-violation.json`、`snapshot-accidents-*.txt`。

- 读：admin/hse_manager 200（list total=3，详情 A=2(org23)/B=3(org24) 可达）；inspector、township_manager、production、nobind/noorg/resigned 全部 403。
- 写：POST/PUT/DELETE 角色门禁 `requireRole('admin','hse_manager')`；production 跨组织/本组织写入均 403。`matrix-write-av` 中 orgA_emp/orgB_emp POST `/api/accidents`、PUT `/api/accidents/2|3` 全部 403；after-av 快照 accidents 0 行变化。
- 说明：事故模块为特权专用模块，未对特权角色做组织行级收敛（设计口径，见 G-2）；写入口另受结构就绪闸 `SCHEMA_NOT_READY`(503) fail-closed 保护。

### 3.3 三违 violation_records
证据：`matrix-wpd13_*-violations-list.json`、`matrix-write-accident-violation.json`、`snapshot-violations-*.txt`。

- 读（`/api/violations`）：admin/hse_manager 200；其余角色（含 inspector、township_manager、production、nobind/noorg/resigned）403。
- 写：POST 允许 `admin/hse_manager/grid_inspector`；PUT/DELETE/rectify/review 仅 `admin/hse_manager`。production orgA/orgB 对违规记录 2/3 的 PUT 全部 403；after-av 快照 violations 0 行变化。
- inspector POST `/api/violations` 返回 HTTP 200 但业务码 -1（查处来源必填校验失败），未产生落库（violations 0 变化），属参数校验拒绝，非越权写入。
- 观察：inspector 可发起三违记录（角色允许），归属/当事人组织绑定在本轮未展开（G-6）。

### 3.4 员工 employees
证据：`matrix-wpd13_*-employees.json`（正确端点 `/api/hse/employee/employees`；旧 `/api/hse/employee` 为 404，属测试脚本口径，非产品缺陷）。

| 账号 | 列表 total | 命中 ids |
|---|---|---|
| admin / manager / inspector / orgA_admin / orgB_admin | 9 | 全量（观察项：宽读） |
| wpd13_orgA_emp (production/23) | 3 | 15,16,17（本组织） |
| wpd13_orgB_emp (production/24) | 2 | 18,19（本组织） |
| nobind / noorg / resigned | 403 | - |

production 员工列表按本组织收敛；未绑/无组织/离职 403。员工模块写路径（创建/编辑/调岗）本轮未展开（G-6）。

### 3.5 巡查 patrol / grid-records
证据：`matrix-wpd13_*-mobile-patrol.json`、`matrix-wpd13_*-grid-records.json`、`matrix-patrol-detail.json`、`snapshot-patrol-*.txt`。

#### 3.5.1 移动 `/api/mobile/v1/patrol/records`
| 账号 | 列表 total | 命中 ids | 详情 own | 详情 cross |
|---|---|---|---|---|
| admin / manager | 2 | 2,1 | 200 | 200（特权） |
| inspector | 0 | - | - | - |
| orgA_admin / orgB_admin | 0 | - | - | - |
| wpd13_orgA_emp (23) | 1 | 1 | d1=200 | d2=**403 RECORD_FORBIDDEN** |
| wpd13_orgB_emp (24) | 1 | 2 | d2=200 | d1=**403 RECORD_FORBIDDEN** |
| nobind | 403 | - | - | - |
| noorg | 401 | - | - | - |
| resigned | 200 空 | - | - | - |

行级收敛：非特权仅见本人 `submitter_employee_id` 网格记录；跨组织详情 403 `RECORD_FORBIDDEN`。

#### 3.5.2 PC `/api/site-mgmt/grid-records`
| 账号 | 列表 total | 命中 ids |
|---|---|---|
| admin / manager / orgA_admin / orgB_admin | 2 | 2,1 |
| inspector | 0 | - |
| wpd13_orgA_emp | 1 | 1 |
| wpd13_orgB_emp | 1 | 2 |
| nobind / noorg / resigned | 200 空列表 | - |

- PC grid-records 未提供单条详情 GET 路由（`/grid-records/:id` 仅注册 PUT/POST/DELETE，无 GET），故详情级隔离在 PC 侧不可测（G-5）。
- 观察项 G-3：未绑/无组织/离职账号对 PC grid-records 列表返回 200 空列表（未 403/401），为 Sprint-12 延续缺口。
- patrol 表快照：after-fix / after-av 0 行意外变化。

### 3.6 待办 `/api/mobile/v1/hazard/todos`
证据：`matrix-wpd13_*-mobile-todos.json`。

| 账号 | HTTP | total | 命中/说明 |
|---|---|---|---|
| admin / manager | 200 | 2 | 开放态全量 |
| inspector / orgA_admin / orgB_admin | 200 | 0 | 非被指派、非安环 |
| wpd13_orgA_emp | 200 | 0 | 本人未被指派 |
| wpd13_orgB_emp | 200 | 2 | 4,5（本人被指派） |
| nobind | 403 | - | EMPLOYEE_NOT_BOUND |
| noorg | 401 | - | WECHAT_BINDING_REQUIRED |
| resigned | 200 | 0 | 在职关系终止，空待办 |

待办为隐患/指派生只读；非特权仅见 `assigned_to_employee_id = 本人`；与隐患指派 DB 一致。

---

## 4. 状态词表统一（读侧归一）核验与修复

详见 RBAC 报告第 4 节与代码提交 `b37f999`。

- 读侧归一：`hazardStatusVocab.js` 补齐 legacy 别名（待整改→processing、待验收→pending_review、已闭环→closed）；移动 assign/rectify/review/todos 守卫先经 `toCanonicalStatus` 归一再判定。
- 复测：PC `pending_review` 记录移动复核 200 通过（不再误报 409）；`discovered` 复核 409 正确；待办 pending/review 分组按规范态归一。
- 缺口 G-4：写路径仍持久化 legacy 中文（待整改/待验收/已闭环），未在本轮改契约；全量写侧词表统一仍为后续项。

---

## 5. 缺口与风险（Gaps）

| 编号 | 级别 | 描述 | 处置 |
|---|---|---|---|
| G-1 | P1 观察 | 非特权角色宽读：`grid_inspector`、`township_manager` 未被行级组织收敛，可见全部隐患/员工/台账；属既有验收口径，非本轮引入，亦未通过扩大权限修复 | 待业务口径决策是否对 inspector/township_manager 补组织收敛 |
| G-2 | P1 观察 | 事故/三违为角色门禁模块；特权(admin/hse_manager)跨组织可见全部记录，模块内无行级组织隔离 | 设计口径确认；如需组织隔离需另立任务 |
| G-3 | P1 延续 | PC `grid-records` 列表对未绑/无组织/离职账号返回 200 空列表，未 403/401（Sprint-12 缺口③） | 建议在列表中间件对未绑/无组织/离职统一 fail-closed |
| G-4 | P1 缺口 | 移动写路径仍落 legacy 中文状态；本轮仅完成读侧归一；写侧词表统一未改契约 | 后续独立任务评估写侧迁移 |
| G-5 | P2 不可测 | PC grid-records 无单条详情 GET 路由；详情级组织隔离无对应端点可验 | 产品确认是否需要详情端点 |
| G-6 | P1 未展开 | 员工/三违 inspector 归属绑定、事故/三违/员工写路径跨组织 403 仅按角色门禁验证；行级写隔离未逐字段展开 | 后续任务补写路径矩阵 |
| G-7 | P2 未跑 | 培训台账相关端点（submitTraining/培训候选）仍读 `employee.department`，可能 500；不在 WP-E 核心隔离面，未修 | 归入培训模块修复任务 |
| G-8 | P2 空夹具 | `mobile_dispatch_tasks` 本轮为空，派发/完成任务流未用真实记录验证 | 补夹具后复测 `/assign`、`/assign/complete`、`/dispatched` |

**P0：无。** 未发现 production 或边界账号跨组织越权读取/写入成功；拒绝用例数据库均未变化。

---

## 6. 代码修复清单（提交 `b37f99997ae6399b77ee2187ced5547a167337d8`）

分支 `sprint13/wp-e-isolation`，父提交 `eca87301`；未 push、未改 mainline/其他 worktree。

| 文件 | 改动 |
|---|---|
| `server/services/hazardStatusVocab.js` | 补 legacy 读别名：待整改→processing、待验收→pending_review、已闭环→closed（read-only 映射，不写历史值） |
| `server/services/mobileV1OpsService.js` | D1 部门经 assignment→org 关联读取（roster/subordinates/meta/assignable/assignee/上报/巡查提交）；D2 巡查软删列 `deleted_at` 守卫（list/detail/attach/task/summary）；D3 规范态守卫 + 待办开放态参数绑定修复；待办 pending/review 按规范态归一 |

未以扩大管理员权限解决任何业务问题；角色门禁与组织范围判定逻辑保持不变。

## 7. 未执行/边界声明
- 未连接 5432/腾讯云/生产库；未触碰 `G:\hse-dashboard`；未改 main/PR#7/Sprint-08..12 证据；未 push/上传；未删除历史数据。
- 全量 Jest/历史失败指纹未在本轮重跑；本轮结论基于隔离库 HTTP 实测 + DB 快照双核验。
