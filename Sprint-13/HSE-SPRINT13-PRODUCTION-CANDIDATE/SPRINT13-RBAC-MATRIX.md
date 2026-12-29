# SPRINT-13 WP-E RBAC 权限矩阵报告（RBAC-MATRIX）

- 配套报告：`SPRINT13-ORG-ISOLATION-AUDIT.md`；证据目录 `F:\hse-sprint13\evidence\wp-e-isolation\`。
- 基线 `eca87301414c00f6e30d76e86b2df281ac950972`；修复分支 `sprint13/wp-e-isolation` @ `b37f99997ae6399b77ee2187ced5547a167337d8`。
- 隔离库 `test_hse_sprint13_iso` @ 127.0.0.1:55432；Express 15834。状态口径：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。

---

## 1. 角色清单与权限基线

| 角色码 | 中文名（种子） | 权限定位（代码口径） |
|---|---|---|
| admin | 管理员 | 特权；`PRIVILEGED_ROLES`；全模块读写；隐患/员工/巡查宽读 |
| system_admin | 系统管理员 | 特权（同 PRIVILEGED_ROLES；本轮无合成账号，按代码口径列入） |
| hse_manager | 安环管理 | 特权；隐患/事故/三违/员工读写；安环部门判定 `isHseDept` |
| township_manager | 乡镇经理 | 非特权；隐患/员工/PC 台账宽读（观察项，未行级收敛）；事故/三违读 403 |
| grid_inspector | 网格巡查员 | 非特权；三违 POST 允许；隐患/事故/员工读 403；巡查仅本人记录 |
| production | 一线员工 | 行级收敛：仅本组织；隐患/员工/巡查/待办按身份链过滤 |
| （未绑/无组织/离职/失效） | 边界账号 | 门禁前置拒绝：绑定/在职/账号状态校验 |

代码常量：`PRIVILEGED_ROLES = {admin, system_admin, hse_manager}`（`mobileV1OpsService.js`）。
事故/三违读门禁 `requireRole('admin','hse_manager')`；三违写门禁 `requireRole('admin','hse_manager','grid_inspector')`（POST），PUT/DELETE/rectify/review 仅 `admin/hse_manager`（`routes/violations/main.js`、`routes/accidents/main.js`）。

---

## 2. 角色 × 端点结果矩阵（HTTP 实测）

图例：✅200 / 🔒403 角色或归属拒绝 / 🔑401 绑定缺失 / ⬜404 无路由 / ⚠️200 空列表（观察） / ❌500（修复前）。

### 2.1 隐患（PC 台账 `/api/hazards`、移动 `/api/mobile/v1/hazard/*`）

| 端点 | admin | hse_manager | inspector | township_mgr(A) | production(A) | production(B) | nobind | noorg | resigned |
|---|---|---|---|---|---|---|---|---|---|
| 隐患列表 | ✅7 | ✅7 | 🔒403 | ✅7(宽) | ✅2(本组织) | ✅3(本组织) | 🔒403 | 🔒403 | 🔒403 |
| 隐患详情(本组织) | ✅ | ✅ | 🔒 | ✅ | ✅ | ✅ | 🔒 | 🔒 | 🔒 |
| 隐患详情(跨组织) | ✅ | ✅ | 🔒 | ✅(宽) | 🔒403 | 🔒403 | 🔒 | 🔒 | 🔒 |
| 隐患详情(空归属) | ✅ | ✅ | 🔒 | ✅(宽) | 🔒403 | 🔒403 | 🔒 | 🔒 | 🔒 |
| 隐患统计 | ✅7 | ✅7 | 🔒403 | ✅7(宽) | ✅2 | ✅3 | 🔒 | 🔒 | 🔒 |
| 指派 assign | ✅ | ✅(hse) | 🔒 | 🔒 | 🔒403 | 🔒403 | 🔒 | 🔑 | 🔒 |
| 整改 rectify | ✅ | ✅(hse) | 🔒 | 🔒 | 🔒(仅被指派) | 🔒(仅被指派) | 🔒 | 🔑 | 🔒 |
| 复核 review | ✅ | ✅(hse) | 🔒 | 🔒 | 🔒403 | 🔒403 | 🔒 | 🔑 | 🔒 |
| 移动待办 todos | ✅2 | ✅2 | ✅0 | ✅0 | ✅0 | ✅2(被指派) | 🔒403 | 🔑401 | ✅0 |
| 移动隐患列表 | ✅0(空范围) | ✅0 | ✅0 | ✅0 | ✅2 | ✅3 | 🔒403 | 🔑401 | ✅0 |

### 2.2 事故 `/api/accidents`、三违 `/api/violations`

| 端点 | admin | hse_manager | inspector | township_mgr | production(A/B) | nobind | noorg | resigned |
|---|---|---|---|---|---|---|---|---|
| 事故列表/详情/统计 | ✅ | ✅ | 🔒403 | 🔒403 | 🔒403 | 🔒403 | 🔒403 | 🔒403 |
| 事故 POST/PUT/DELETE | ✅ | ✅ | 🔒403 | 🔒403 | 🔒403 | 🔒 | 🔑 | 🔒 |
| 三违列表/详情 | ✅ | ✅ | 🔒403 | 🔒403 | 🔒403 | 🔒403 | 🔒403 | 🔒403 |
| 三违 POST | ✅ | ✅ | ✅(角色允许) | 🔒403 | 🔒403 | 🔒 | 🔑 | 🔒 |
| 三违 PUT/DELETE/rectify/review | ✅ | ✅ | 🔒403 | 🔒403 | 🔒403 | 🔒 | 🔑 | 🔒 |

> 事故写入口另有结构就绪闸：结构未探测通过时统一 503 `SCHEMA_NOT_READY`（fail-closed），非角色判断。

### 2.3 员工 `/api/hse/employee/employees`、巡查 `/api/mobile/v1/patrol`、PC 台账 `/api/site-mgmt/grid-records`

| 端点 | admin | hse_manager | inspector | township_mgr(A/B) | production(A) | production(B) | nobind | noorg | resigned |
|---|---|---|---|---|---|---|---|---|---|
| 员工列表 | ✅9(宽) | ✅9(宽) | ✅9(宽) | ✅9(宽) | ✅3(本组织) | ✅2(本组织) | 🔒403 | 🔒403 | 🔒403 |
| 移动巡查列表 | ✅2 | ✅2 | ✅0 | ✅0 | ✅1(本人网格) | ✅1(本人网格) | 🔒403 | 🔑401 | ✅0 |
| 移动巡查详情(own/cross) | ✅/✅ | ✅/✅ | - | - | ✅/🔒403 | 🔒403/✅ | 🔒 | 🔑 | - |
| PC grid-records 列表 | ✅2 | ✅2 | ✅0 | ✅2(宽) | ✅1(本人) | ✅1(本人) | ⚠️200空 | ⚠️200空 | ⚠️200空 |

---

## 3. 边界账号访问边界

| 账号 | 身份特征 | 登录 | 隐患/员工/事故/三违 | 移动待办/巡查 | 结论 |
|---|---|---|---|---|---|
| wpd13_nobind | users.employee_id 为空 | ✅ 可登录 | 🔒403 EMPLOYEE_NOT_BOUND | 🔒403 / 🔒403 | 未绑定不得进入业务数据 |
| wpd13_noorg | 有员工但无 active assignment | ✅ | 🔒403 | 🔑401 WECHAT_BINDING_REQUIRED | 无在职组织，fail-closed |
| wpd13_resigned | assignment 终止/离职 | ✅ | 🔒403 | ✅200 空 / ✅200 空 | 离职不可见业务数据；移动待办/巡查空 |
| wpd13_disabled | users.is_active=false | 🔒403 账户已被禁用 | 不可进入 | 不可进入 | 失效账号登录即拒 |

> 注：`noorg` 在移动 v1 经 `mobileAuthGuard` 返回 401 `WECHAT_BINDING_REQUIRED`；PC 域经组织范围解析返回 403。两者均为拒绝，未放行数据。

---

## 4. 状态词表口径与守卫映射（D3 修复）

### 4.1 规范四态 ↔ legacy 读别名（`hazardStatusVocab.js`，read-only）

| 规范态 canonical | 历史兼容值（读取归一） |
|---|---|
| discovered | 待处理、发现、未完成 |
| processing | 处理中、整改中、**待整改** |
| pending_review | 待复查、**待验收** |
| closed | 已关闭、已整改、已验收、已完成、**已闭环**、completed |

### 4.2 流程守卫（归一后判定）

| 流程 | 允许规范态集合 | 修复前问题 | 修复后 |
|---|---|---|---|
| assign 指派 | discovered / processing / pending_review | 硬编码 legacy `待整改/未完成/待验收`，PC 规范态被误拒 | `ASSIGNABLE_CANONICAL.has(toCanonicalStatus(status))` |
| rectify 整改 | processing | 仅判 `status==='待整改'` | `RECTIFIABLE_CANONICAL` 归一判定 |
| review 复核 | pending_review | 仅判 `status==='待验收'` | `REVIEWABLE_CANONICAL` 归一判定；PC pending_review 记录可复核（200） |
| todos 分组 | processing / pending_review | 非特权参数绑定错误（开放态参数被无条件推入）致 500 | 开放态参数仅在特权/安环作用域推入；分组按规范态归一 |

### 4.3 验证结果
- PC `pending_review` 记录 3 移动复核 200，落库 `已闭环/通过`；`discovered` 记录复核 409 正确拒绝。
- 待办：orgB_emp 见本人被指派 4、5；orgA_emp/inspector/乡镇经理 0；未绑 403、无组织 401、离职空。
- **缺口**：写路径仍持久化 legacy 中文（待整改/待验收/已闭环）；读侧归一已完成，写侧统一见 G-4。

---

## 5. 特权边界与越权检查

### 5.1 管理员/特权是否越权扩张
- 本轮修复未新增任何角色权限、未放宽 `requireRole`/`requirePermission`、未把非特权加入 `PRIVILEGED_ROLES`。
- D1（部门关联读取）仅修正查询列来源（employee 表无 department 列，改经 assignment→org 取 `org_name`），未改变可见范围：非特权 roster/subordinates 仍限定本组织/本人。
- D2（巡查软删列 `deleted_at`）仅修正守卫列名，未改变归属判定。
- D3（规范态守卫）只放宽对**规范态**的误拒，未放开状态外的角色/归属要求。
- 未发现普通角色越权拿到安环/管理操作：assign/rectify/review 对 production 仍 403；事故/三违写对 production 仍 403。

### 5.2 既有宽读观察项（非本轮引入，需业务决策）
- **W-1**：`grid_inspector`、`township_manager` 在隐患/员工/PC 台账为宽读（`restricted=false`），可见跨组织记录。代码注释明确：非 production 不追加组织条件，系整合前既有行为。
- **W-2**：事故/三违模块对特权（admin/hse_manager）无行级组织隔离；inspector 可发起三违。
- 以上均为口径决策项，不属于「本轮应修的越权缺陷」；如要收敛，需独立任务补角色组织判定，不能在本轮以临时放宽方式处理。

### 5.3 越权/缺口清单
| 编号 | 级别 | 项 | 状态 |
|---|---|---|---|
| R-1 | P1 | inspector / township_manager 隐患/员工宽读，未按组织收敛 | 观察待决策（G-1） |
| R-2 | P1 | 事故/三违特权跨组织无行级隔离；inspector 三违归属绑定未验 | 观察待决策（G-2） |
| R-3 | P1 | PC grid-records 未绑/无组织/离职返回 200 空列表，未 fail-closed | 延续缺口（G-3） |
| R-4 | P1 | 培训端点仍读 `employee.department` 可能 500 | 未修，归入培训模块（G-7） |
| R-5 | P2 | PC grid-records 无详情 GET 路由，详情隔离不可测 | 待产品确认（G-5） |
| R-6 | P2 | 派发任务流（mobile_dispatch_tasks 空夹具）未实测 | 补夹具复测（G-8） |

**P0 越权：无。**

---

## 6. 代码修复提交回执

- 分支：`sprint13/wp-e-isolation`（不 push）。
- 提交 SHA：`b37f99997ae6399b77ee2187ced5547a167337d8`；父提交 `eca87301414c00f6e30d76e86b2df281ac950972`。
- 改动文件（2 个）：
  - `server/services/hazardStatusVocab.js`（+3 行 legacy 读别名）
  - `server/services/mobileV1OpsService.js`（部门关联、巡查软删列、规范态守卫、待办参数绑定）
- 提交后工作树干净；未改 mainline / PR#7 / 其他 WP 证据；未触生产库/5432/腾讯云。
