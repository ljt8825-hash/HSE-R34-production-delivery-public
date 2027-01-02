# P0 权限与 PC 隐患闭环只读审计报告（第三轮基线）

## 0. 审计元信息

| 项 | 值 |
|---|---|
| 审计类型 | STATIC_CODE_AUDIT（只读静态代码审计，未运行需要真实 PG/生产连接的命令，未改源码/测试/配置/Git 状态） |
| 工作区 | `F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03` |
| Baseline HEAD | `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`（已用 `git rev-parse HEAD` 核验，与任务给定基线一致） |
| Baseline Tree | `08baef8bf2644ca02e237fa1b21f5485a71d834a` |
| Parent | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` |
| Git 状态 | `git status --short` 无输出，工作区干净（未产生修改） |
| 审计日期 | 2027-01-02（UTC+8） |
| 证据 JSON | `F:\HSE-GO-LIVE-ACCELERATION-03\evidence\permission-hazard-audit.json` |

### 证据分级口径（全文统一）

- **[STATIC]**：本轮在基线代码上直接阅读源码得出的结论，附 `文件:行号`。
- **[PRIOR]**：引用上一轮/既有报告或测试用例说明，**第三轮尚未重跑**，不作为本轮实测通过证据。
- **[NOT_RUN]**：本轮未执行、也未在代码中验证其运行结果的事项。
- 所有“通过/通过”类判断在本轮仅为**静态代码结论**；端到端、并发、真实库行为须按第 7 节清单重跑后才能转为实测 PASS。

### 总体结论建议

**建议状态：PASS_WITH_GAPS（静态审计层面）**。

- PC 隐患主链路（上报→整改→提交复查→复查→关闭）在代码上具备状态机守卫、事务 + 行锁、事务内履历/审计、行级组织范围与权限码分层；移动端四个隐患写入口在代码层硬关闭且无环境开关可放开。
- 残留缺口集中在：遗留双台账（`hazard_record` 系列）与主表 `hazards` 的收口、统计域角色口径与隐患域不完全同源、部分旁路/占位路由的鉴权、任务完成路径缺事务与行锁、以及本轮全部集成/E2E/并发用例尚未在第三轮基线重跑。

---

## 1. PC 隐患完整闭环（STATIC_CODE_AUDIT）

### 1.1 链路与挂载

- 全局鉴权：`server/app.js:260` `app.use('/api', authMiddleware)`（JWT + 黑名单 + users.is_active，见 `middleware/auth.js:207-268`）。
- PC 隐患路由挂载：`server/app.js:525` `app.use('/api/hazards', hazardsRoutes)`。
- 路由聚合：`server/routes/hazards.js:7` → `server/routes/hazards/main.js`（路由层只绑定路径/中间件/controller，见 `main.js:1-18` 注释）。
- Controller 为薄层：`server/controllers/hazardController.js:71-77`，业务规则与 SQL 全在 `services/hazardService.js`。

### 1.2 路由端点 → 权限码（`server/routes/hazards/main.js`）

| 业务动作 | 端点 | 行号 | 权限码 | Service 入口（`hazardController.js`） |
|---|---|---|---|---|
| 列表 | `GET /` | `main.js:33` | `hse:hazard:view` | `ctl.list` (`controller:62`) |
| 统计 | `GET /stats` | `main.js:34` | `hse:hazard:statistics:view` | `ctl.stats` (`controller:63`) |
| 详情 | `GET /:id` | `main.js:58` | `hse:hazard:view` | `ctl.detail` (`controller:70`) |
| 上报（建档） | `POST /` | `main.js:60` | `hse:hazard:create` | `ctl.create` (`controller:71`) |
| 普通编辑 | `PUT /:id` | `main.js:61` | `hse:hazard:update` | `ctl.update` (`controller:72`) |
| 删除 | `DELETE /:id` | `main.js:62` | `hse:hazard:delete` | `ctl.remove` (`controller:73`) |
| 整改提交 | `PUT /:id/rectify` | `main.js:65` | `hse:hazard:update` | `ctl.rectify` (`controller:74`) |
| 提交复查 | `PUT /:id/submit-review` | `main.js:66` | `hse:hazard:update` | `ctl.submitReview` (`controller:75`) |
| 复查 | `PUT /:id/review` | `main.js:68` | `hse:hazard:review`（独立高危码） | `ctl.review` (`controller:76`) |
| 正式关闭 | `PUT /:id/close` | `main.js:69` | `hse:hazard:close`（独立高危码） | `ctl.close` (`controller:77`) |
| 导出 | `GET /export` | `main.js:55` | `hse:hazard:export` | `ctl.exportCsv` (`controller:67`) |
| 附件/版本/提醒/规则 | 见 `main.js:73-92` | — | `hse:hazard:view` / `hse:hazard:statistics:view` | `controller:80-98` |

> 静态结论：复查（review）与正式关闭（close）已从普通编辑权限 `hse:hazard:update` 中分离，使用独立权限码（`main.js:67-69` 注释，`middleware/auth.js:350-352`）。

### 1.3 状态机与允许转移

标准四态定义于 `server/services/hazardStatusVocab.js:12-17`：`discovered / processing / pending_review / closed`；该词表仅用于读取归一，写路径不得写入历史别名值（`hazardStatusVocab.js:8-9`）。

静态核对到的合法转移（均在 `hazardService.js`）：

| 转移 | 触发入口 | 代码证据 | 前置状态校验 |
|---|---|---|---|
| `discovered → processing`（整改提交） | `rectify` | `hazardService.js:1177-1256`；更新语句 `1210-1219` | 锁后重校 `status === discovered`，否则拒绝 `1205-1208` |
| `processing → pending_review`（提交复查） | `submitReview` | `hazardService.js:1266-1342`；更新语句 `1296-1305` | 锁后重校 `status === processing`，否则拒绝 `1291-1294` |
| `pending_review → pending_review`（复查合格，待关闭） | `review` | `hazardService.js:1389-1502`；下一态计算 `1445-1447` | 锁后重校 `status === pending_review`，否则拒绝 `1431-1434` |
| `pending_review → processing`（复查不合格，回退重新整改） | `review` | `hazardService.js:1445-1447`、更新语句 `1451-1460` | 同上 |
| `pending_review → closed`（正式关闭） | `close` | `hazardService.js:1509-1604`；更新语句 `1556-1562` | 必须 `pending_review` 且 `review_result='pass'` 且复查人/日期完整 `1541-1552` |

### 1.4 非法状态跳跃防护（STATIC）

- **建档不得指定状态/复查字段**：`create` 收到 `status / isResolved / reviewerId / reviewResult / reviewDate` 任一即拒绝（`hazardService.js:858-864`，字段清单 `993`）；隐患一律以 `discovered` 创建（`866`）。
- **通用编辑不得夹带状态或复查字段**：`update` 拒绝状态/复查字段（`1011-1014`），拒绝整改专属字段 `rectification/rectifyDate/correctorId`（`1015-1018`，清单 `1002`）。
- **普通编辑状态受限**：仅 `discovered/processing` 可编辑，`pending_review/closed/异常状态` 只读（`1001`、内存分支 `1056-1057`、DB 分支 WHERE 条件 `1087,1097`、兜底报错 `1107`）。
- **删除仅限 discovered**：`remove` DB 条件 `status = discovered`（`1140-1152`），其余状态保守拒绝（`1160`）。
- **复查不可重复/不可回退**：已 `pass` 的待关闭记录禁止重复复查（`1436-1439`）；历史异常 `review_result`（非 pass/fail/null）拒绝待业务裁决（`1440-1443`）。
- **关闭不可跳跃**：close 要求复查合格 + 复查人 + 复查日期三要素齐全，缺一即拒绝（`1545-1552`）；已关闭再次调用走 `1541-1543` 拒绝。
- **历史绕行端点已废弃**：`PATCH /api/dashboard/alerts/:id/status` 返回 410 `ENDPOINT_DEPRECATED`（`server/routes/dashboard.js:667-680`），不再直写状态。
- **告警中心只推进不关闭**：`alerts.js:580-607`（process → `rectify`）、`613-646`（resolve → `submitReview`）、`659-689`（batch-resolve 逐条 `submitReview`，串行 `672-673`）；注释明确不提供 close（`alerts.js:522-528, 623, 631-632`）。

### 1.5 待整改/待复查守卫与越权、跨组织范围

- 范围解析：`hazardService.js:55-61` `resolveScopeOrDeny` → `hazardScope.resolveHazardRoleScope`；受限角色解析失败返回 403 描述符（`57-58`）。
- 单条归属预检：`guardHazardOwnership`（`hazardService.js:67-76`），先查记录 `responsible_dept_id`，归属不符 `canAccessHazard` 为假即 403（`74`）。
- UPDATE 语句把范围条件下沉到 WHERE，消除“先查后改”并发窗口：`update`（`1089-1094`）、`remove`（`1147,1150`）、四个正式流转入口的 `FOR UPDATE` 查询都带 `scopeClause`（`1196-1199`、`1282-1285`、`1418-1423`、`1528-1533`）。
- 建档归属由服务端落定：受限角色多组织归属无法唯一确定即 403（`871-875`），不接受请求体指定部门作为授权依据。
- 越权修改防护：复查人身份必须取自登录态，请求体 `reviewerId` 与当前登录用户不一致即拒绝冒用（`1409-1412`）；close 操作人身份同样取自 `req.user`（`1519-1522`）。

### 1.6 复查权限（权限码与角色）

- 权限码：复查 `hse:hazard:review`、关闭 `hse:hazard:close`（`main.js:68-69`；`middleware/auth.js:350-352`）。
- 角色-权限映射（`middleware/auth.js` `ROLE_PERMISSIONS_MAP`）：
  - `system_admin`：`['*']` 通配（`411`），`requirePermission` 命中 `*` 直接放行（`auth.js:563-565`）。
  - `hse_manager`：继承 `HSE_MANAGER_PERMISSIONS`，含 `hse:hazard:review`、`hse:hazard:close`（`418-420`，权限项 `352`）。
  - `production`：隐患域仅 `view/statistics:view/export/create/update`，**不含** review/close/delete（`424-435`）。
  - `township_manager`：含 create/update/delete，**不含** review/close（`458-467`）。
  - `group_admin`：只读，无任何写/review/close（`446-455`）。
  - 未知角色：`getPermissionsForRole` 返回空集合（`auth.js:538-542`），`requirePermission` 403（`568-574`）。
- 旧遗留整改子路由（`/api/hse/hazard-rectification`）写端点用 `requireRole('admin','hse_manager')`（`routes/hse-hazard-rectification/main.js:17,20,25,26,27,31,32,33,38,39`）。

### 1.7 审计记录、履历写入点与事务边界

| 写入对象 | 写入点 | 事务边界 | 证据 |
|---|---|---|---|
| `hazard_versions`（履历） | 正式四动作：`writeHazardVersionInTx` | 与状态更新**同一事务**，失败即整体 ROLLBACK | `hazardService.js:1348-1354`；调用点 `1222-1231`（rectify）、`1308-1317`（submitReview）、`1463-1472`（review）、`1565-1572`（close） |
| `sys_operation_log`（审计） | 正式四动作：`writeAuditInTx` | 同一事务，失败抛错回滚 | `hazardService.js:1356-1372`；调用点 `1232-1245`、`1318-1331`、`1473-1486`、`1575-1588` |
| `sys_operation_log`（创建/编辑/删除） | 旁路 `auditLog` | **不在事务内**，且写入失败不阻断业务（吞错仅记日志） | `routes/audit.js:42-71`；调用点 `hazardService.js:984`（create）、`1123`（update）、`1162`（remove） |
| `hse_events`（统一事件表） | `syncHazard` | create 后**异步 fire-and-forget**，不在业务事务内；失败仅记日志 | `hseEventSyncService.js:83-171`；调用点 `hazardService.js:976-978`（`.catch` 吞错 `977`） |
| 风险点联动 | `syncRiskOnHazardResolve` | close 事务内执行，联动失败整体回滚 | `hazardService.js:1590-1591`（注释与调用） |

事务/行锁模式（正式四动作一致）：`BEGIN → SELECT ... FOR UPDATE（hazards 单表）→ 锁后重校验存在性/软删/状态 → 同事务 UPDATE + 履历 + 审计 → COMMIT；任一步失败 ROLLBACK 并抛出`（`hazardService.js:1169-1175`、`1192-1255`、`1278-1340`、`1414-1501`、`1524-1603`）。

> 静态观察（非缺陷定性，供 ChatGPT 复核）：create/update/remove 的 `sys_operation_log` 为旁路非阻塞写入；若业务要求“创建/编辑/删除”也必须保证履历/审计不丢失，需另行评审是否纳入事务（当前为既有行为，本轮未改动）。

---

## 2. 移动端四个隐患写入口（STATIC_CODE_AUDIT）

### 2.1 路由挂载

- 移动端统一路由：`app.js:543` `app.use('/api/mobile/v1', require('./routes/mobileV1'))`；`routes/mobileV1.js:12` 先经 `mobileAuthGuard`，再聚合 `mobileV1Legacy`（`mobileV1.js:13-15`）。
- 四个隐患写端点（`routes/mobileV1Legacy.js`）：

| 端点 | 行号 | Service 方法 |
|---|---|---|
| `POST /hazard/submit` | `mobileV1Legacy.js:57` | `svc.submitHazard` |
| `POST /hazard/assign` | `mobileV1Legacy.js:53` | `svc.assignHazard` |
| `POST /hazard/rectify` | `mobileV1Legacy.js:55` | `svc.rectifyHazard` |
| `POST /hazard/review` | `mobileV1Legacy.js:56` | `svc.reviewHazard` |

### 2.2 硬关闭实现

- 关闭错误码与消息：`services/mobileV1OpsService.js:44-45`；拒绝描述符 `403 + MOBILE_HAZARD_WRITE_DISABLED`（`51-53`）。
- `submitHazard`：首行检查内部旁路标志，未置位即拒绝（`640-641`）。
- `assignHazard`：首行无条件 `return denyMobileHazardWrite()`（`779-782`）；其后旧逻辑为不可达死代码，标注 `/* istanbul ignore next */`（`783-799`）。
- `rectifyHazard`：首行无条件拒绝（`802-804`）；旧逻辑不可达（`805-819`）。
- `reviewHazard`：首行无条件拒绝（`822-824`）；旧逻辑不可达（`825-847`）。

### 2.3 旁路与环境开关核对

- **无环境变量开关**：全仓（排除 `__tests__`）grep `HAZARD_WRITE / HAZARD_MOBILE / WRITE_DISABLED / hazardWriteEnabled`，未发现可重新放开隐患写入口的环境变量；`FEISHU_SYNC_ENABLED` 仅控制 Outbox/Worker，与隐患写门禁无关（`app.js:745-750`、`workers/outboxWorkerRuntime.js:72-73`）。
- **唯一内部旁路**：模块级布尔 `hazardWriteTestBypass`（`mobileV1OpsService.js:49`），仅由 `submitHazardForTest` 在 `NODE_ENV === 'test'` 时临时置位（`725-732`），且 `finally` 复位（`731`）；路由层只调用 `submitHazard`，从不调用 `submitHazardForTest`（`mobileV1Legacy.js:57`）。
- **测试 helper 不可在生产/开发触达**：`submitHazardForTest` 首行校验 `process.env.NODE_ENV !== 'test'` 即拒绝（`726`）；生产/开发环境 helper 自身也返回硬关闭。
- 错误响应归一：`mobileV1Legacy.js:11-24`，业务失败按 `result.status`（403）返回，错误码 `errorCode` 取 `result.code`（`13-18`）。

### 2.4 静态结论与残余风险

- **静态结论**：四个隐患写入口在代码层 fail-closed，未发现生产可触达的 bypass 路径；错误码 `MOBILE_HAZARD_WRITE_DISABLED` 与既有设计一致。
- **残余风险（需 ChatGPT 复核）**：
  1. 移动端**培训**相关写入口（`/training/submit`、`/training/onboard/submit`、`/training/review`，`mobileV1Legacy.js:74,79,80`）**不在**本隐患硬关闭范围内，其并发/事务/权限边界本轮未纳入加固（见第 5.4 节）。
  2. `submitHazard` 内部幂等实现（含跨用户 409 冲突判定 `656-665`、`704-714`）虽然被旁路保护，但代码仍保留；若未来放开门禁，须先完成与 PC 主链路状态机/履历/审计对齐（见 D-7，本轮不展开为已实施事项）。
  3. 死代码（assign/rectify/review 旧逻辑）仅作静态契约证据保留；建议在后续轮次确认是否删除，避免误读为可执行路径。

---

## 3. 角色与数据范围（STATIC_CODE_AUDIT）

### 3.1 注册表（`services/hazardScope.js`）

- 范围分类枚举 `SCOPE_CLASS`：`company / identity / legacy_readonly / legacy_exec / unknown`（`hazardScope.js:49-55`）。
- 角色清单：
  - 公司级 `COMPANY_LEVEL_ROLES`：`system_admin, admin, hse_manager, group_admin, general_manager`（`58-64`）。**`hse_manager` 仍为有效公司级角色，未被移除。**
  - 身份链角色 `IDENTITY_SCOPE_ROLES`：`production, township_manager`（`67`）。
  - 只读 `LEGACY_READONLY_ROLES`：`viewer`（`70`）。
  - 既有执行 `LEGACY_EXEC_ROLES`：`manager, grid_inspector`（`73`）。
- 分类函数 `classifyHazardRole`：空角色/未知角色归入 `UNKNOWN`（`80-90`）。
- `resolveHazardRoleScope`：COMPANY 全量不收敛（`107-109`）；IDENTITY 走身份链解析（`110-121`）；LEGACY_* 保持既有行为不收敛（`122-123`）；其余 `denied(UNKNOWN_ROLE)`（`125`）。无登录主体时不在此提前 403，交由业务动作自身身份校验（`103-105`）。

### 3.2 身份链与子树

可信身份链（`hazardScope.js:177-235` `resolveIdentityOrgScope`）：
1. `users.id` → `users.employee_id`（`183`），并校验 `is_active === true`（`184-186`）；employee_id 为空拒绝（`187-190`）。
2. `employee_assignment`：`is_current = TRUE AND COALESCE(is_deleted,false)=FALSE AND status='active' AND org_unit_id IS NOT NULL`（`193-202`）。
3. `hse_org_unit` 按 `parent_id` 递归求子树（`209-217`），不依赖 `org_path` 文本。
- 归属判定 `canAccessHazard`：受限角色下 `responsible_dept_id` 为 NULL/空/非数值一律拒绝（`252-260`）。
- SQL 范围条件 `scopeClause` / `scopeClauseFor`：受限且允许时 `responsible_dept_id = ANY($n::bigint[])`；解析失败生成 `1 = 0`（`269-286`）。

### 3.3 网格域与统计域同源性

- 网格域 `gridScope.js`：身份纽带为 `users.employee_id → grid_areas.personnel_id → grid_areas.id`（注释 `8-9`）；`own_grid` 由 employeeId 反查网格（`55-90`）；`org_grid` 因 `grid_areas.township` 大量 NULL 本阶段 DEFERRED（`18`）。
- 统计域复用隐患域公司级角色清单：`statisticsTrustService.js:36,43` 从 `hazardScope` 导入 `COMPANY_LEVEL_ROLES`；`resolveStatisticsScope`（`125-137`）公司级不注入组织条件，其余角色走 `resolveIdentityOrgScope`（`136`）；范围不可用返回空域 fail-closed（`116-118`、`297-300`）。
- **同源性观察（供复核）**：隐患域把 `viewer/manager/grid_inspector` 归为 LEGACY_* 不收敛（`hazardScope.js:122-123`），而统计域 `resolveStatisticsScope` 对**所有非公司级**角色一律走身份链解析（`statisticsTrustService.js:126-136`），两侧对 legacy 角色的处理口径不完全一致；需 ChatGPT 确认这是有意保守还是待收口分叉。

### 3.4 跨项目 / 跨组织隔离

- 隐患域 SQL 只按组织子树（`responsible_dept_id`）过滤，未见独立“项目(project)”字段参与授权；跨项目隔离依赖组织模型。本轮静态代码中未见前端传入 `department_id/responsible_dept` 参与授权判定的路径（`hazardScope.js:9-11` 注释明确禁止姓名/前端部门参数推断）。
- 只读核验：本轮**未**对真实库做跨组织账号联调（[NOT_RUN]），隔离效果须由第 7 节集成/ E2E 用例重跑验证。

### 3.5 既有测试覆盖（只读查看，本轮未执行）

- [PRIOR] `__tests__/goLive02RoleScope.unit.test.js`：注册表分类、UNKNOWN fail-closed、权限码矩阵不变量、requirePermission/requireRole 边界、统计范围同源。
- [PRIOR] `__tests__/w3-data-scope.unit.test.js`、`fix07-statistics-scope.unit.test.js`、`statisticsTrust.unit.test.js`：数据范围与统计口径。
- [PRIOR] `__tests__/hazardOrgAttribution.unit.test.js`、`hazardProductionScope.integration.test.js`：隐患归属与 production 跨单位隔离（集成，需隔离库）。

---

## 4. D-1 ~ D-4 待决业务规则（仅供裁决，未实施）

> 以下均为 **PENDING_DECISION**：本轮**未**修改任何代码/DDL/DML，也不声称已实现。推荐方案仅为建议，须由项目负责人（ChatGPT 独立验收）裁定后再排期。依据基线文件 `docs/business-integration-frontend-01/BUSINESS_RULES_PENDING.md:9-12`。

### D-1 正式隐患唯一权威表与旧整改台账如何收口

- **问题描述**：正式写路径与桥接方向为 `public.hazards`；但遗留整改子模块仍挂 `hazard_record` / `rectification_task` / `review_record`。
- **当前代码行为**：
  - 遗留模块写 `hazard_record`：确认 `hazardRectificationService.js:76-78`；任务创建后置 `hazard_record.status='processing'`（`189`）；任务完成回写 `pending_review`（`237`）。
  - 遗留复查 `createReview` 写 `review_record`，`pass` 直接把 `hazard_record` 置 `closed`（`432-459`）；`review_result` 允许 `pass/fail/partial`（`436-437`），复查人 ID 取自请求体（`426-429`，未强制绑定登录态）。
  - 与主表 `hazards` 的状态机、`hazard_versions`、`sys_operation_log` 不同源。
- **推荐方案（建议，非已实施）**：优先评估方案 A——旧整改台账停止新增并回挂 `hazards`；过渡期内明确 `hazard_record` 仅作检查/历史源，禁止其 `closed` 语义对外作为正式隐患闭环口径。
- **业务影响 / 风险**：双轨并存时，统计与驾驶舱可能把两张表重复计为隐患；遗留复查可独立结案，造成与主链路闭环状态分叉。
- **需负责人裁定**：旧台账是停新增回挂主表、还是保留双轨并划定只读/归档边界；历史数据是否迁移、由谁对账。

### D-2 `hazards.hazard_record_id / inspection_record_id` 关联列是否批准迁移

- **问题描述**：检查隐患 → 正式隐患的稳定外键关联是否落正式列。
- **当前代码行为**：桥接服务在有关联列时回填 `hazard_record_id/inspection_record_id`（`inspectionHazardBridgeService.js:328-335`）；无列时退化为 `hazard_source` 标记追溯（`356-369`）。候选迁移 `server/sql/pending-approval/20261204_hazard_inspection_link.sql` 标注 `EXTERNAL_APPROVAL_REQUIRED`，未执行（文件头 `1-15`）。
- **推荐方案（建议）**：方案 A——审批后走正式迁移链、回填存量并加唯一部分索引防重复生成；若业务接受，方案 B——保持 `hazard_source` 文本追溯，但须确认统计/查询不依赖缺失列。
- **业务影响 / 风险**：不迁移则检查记录与正式隐患只能靠文本标记关联，历史数据溯源与去重可靠性弱。
- **需负责人裁定**：是否批准该 pending DDL；回填口径与无法解析的历史行如何处理。

### D-3 `accident_investigations` 事故调查台账 DDL 是否批准执行

- **问题描述**：事故调查附属表结构是否随正式迁移启用。
- **当前代码行为**：候选 `server/sql/pending-approval/20261229_accident_aux_tables.sql`（`1-15` 标注 `EXTERNAL_APPROVAL_REQUIRED`）；缺表时事故接口 503 `SCHEMA_NOT_READY` fail-closed（注释 `5-10`），本轮未执行该迁移。
- **推荐方案（建议）**：方案 A——审批并在隔离库 apply→rollback→apply 验证后走正式迁移；方案 B——明确事故调查台账不纳入首发，相关接口保持 503/只读。
- **业务影响 / 风险**：与隐患闭环同属“结构缺失即拒绝”策略；若首发范围含事故模块，此为阻断项。
- **需负责人裁定**：事故调查台账是否进入本轮/下一批准入范围。

### D-4 事故涉事人员 `personnel_id` 与员工 `employee.id` 的映射规则

- **问题描述**：事故人员关联走 `personnel_id`，与员工主表 `employee.id` 的绑定/对账规则未定。
- **当前代码行为**：既有 schema 使用 `personnel_id`（见 pending 清单 `BUSINESS_RULES_PENDING.md:12`）；本轮未改字段，统计也不宣称跨表闭环。
- **推荐方案（建议）**：方案 A——统一绑定 `employee_id`；方案 B——保留独立人员表并定义明确的映射与对账规则。
- **业务影响 / 风险**：映射不清会导致事故人员与花名册/考核无法贯通。
- **需负责人裁定**：人员主数据以哪张表为准、历史数据如何对账。

> 说明：任务范围聚焦隐患与权限，D-3/D-4 属事故域，本轮仅按清单登记现状与待决事项，未深入事故服务代码。

---

## 5. 幂等与并发代码审计

### 5.1 隐患路径（STATIC）

- 主表创建幂等：`hazardService.js:843-856`（键格式/长度/字符集校验）、`950-957`（`ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`）、冲突后回查区分本人幂等返回 / 跨用户占用 / 已删除占用（`959-972`；跨用户返回 err(-4) 冲突 `968-970`）。
- 移动端隐患建档（被门禁保护的底层实现）：`mobileV1OpsService.js:648-665`（本人返回/跨用户 409 `CLIENT_REQUEST_ID_CONFLICT` `662`）、`683-715`（ON CONFLICT `689`，回查 `695-714`）。
- 正式流转并发防护：四动作均 `SELECT ... FOR UPDATE` 行锁 + 事务 + 锁后重校验（见 1.7 节）。
- 非唯一 DB 错误不被吞：隐患/巡查/任务路径均只对明确唯一冲突做幂等处理，其余 DB 错误向上抛出（`mobileV1OpsService.js:681-682` 注释、`282-283` 注释；路由层 `wrap` catch 转 500 `mobileV1Legacy.js:32-35`）。

### 5.2 巡查路径（STATIC）

- `submitPatrol`：幂等键校验 `239-240`；本人占用幂等返回 `242-249`；跨用户 409 `250-258`；INSERT `ON CONFLICT DO NOTHING` `284-290`；回查兜底 `298-317`。
- 附件 `attachPatrol`：归属校验（本人/同部门/特权）`328-335`。

### 5.3 任务路径（STATIC）

- `createTask`：幂等键回查 `430-446`，跨用户 409 `441-442`；INSERT `ON CONFLICT DO NOTHING` `448-453`；回查兜底 `456-472`。
- `completeTask`（**静态识别到的加固缺口**）：
  - 仅校验接收人或特权角色 `488-490`；状态守卫只有 `done` 幂等返回 `491`，**对其他非法状态未给 409/状态校验**。
  - 两次 UPDATE（任务表 `495-498`、巡查记录表 `499`）**未包在同一事务，也未 FOR UPDATE 加行锁**；并发完成/重复提交下存在状态与照片合并分叉风险。
  - 本轮未对该路径补事务/锁（超出本轮只读审计边界），列入缺口。

### 5.4 培训模块（仅风险确认，不扩建）

- 静态看到部分登记/台账路径已有 `ON CONFLICT`：`trainingLedgerService.js:247`、`trainingLedgerAutoInitScheduler.js:93,129`、`trainingOcrService.js:883`、`trainingRegisterService.js:402`；培训记录写/改在 `trainingShared.js:573,643` 使用 `FOR UPDATE`。
- **尚未加固点（未本轮处理）**：移动端培训提交/入职/复查写入口不在隐患门禁内；培训记录与移动活动台账双表主从关系未定（D-8）；本轮未逐行核对培训并发与状态守卫，**不宣称培训路径并发安全已闭环**。

---

## 6. 其他旁路 / 占位路由静态核对（STATIC）

- `/api/hse/hazard-baseline`：`routes/hse-hazard-baseline.js` 为**占位路由**，POST/PUT/DELETE 直接 echo 请求体返回成功（`13-23`），不写库，但路由层**未挂权限码/角色守卫**；仅靠全局 `authMiddleware` 要求登录。建议 ChatGPT 确认生产环境是否应下线或加 admin 守卫。
- `/api/demo-data`：`routes/demo-data.js` 含 `INSERT INTO hazards`（`271`）与 `/generate`、`/clear`（`530,609`），路由层未见角色/权限守卫；挂载 `app.js:585`。需确认生产环境该种子/清理接口是否应禁用或收紧为管理员专用。
- 遗留 `hazard_record` 双轨风险见 D-1。

---

## 7. 第三轮主执行线后续必须重跑的最小测试清单

> 以下为本轮**建议**重跑清单；本轮**全部 NOT_RUN_THIS_ROUND**，不得把上一轮结果记为第三轮实测通过。命令基于 `server/jest.config.js`（单元，仅 `*.unit.test.js`）、`jest.integration.config.js`（隔离库集成，门控 `ALLOW_INTEGRATION_TESTS=true` + NODE_ENV=test）、`jest.r03-pg.config.js`（r03-pg 专属库）。

### 7.1 单元测试（不连库，建议 `npm test`）

| Suite 文件 | 覆盖点 |
|---|---|
| `__tests__/hazard-state-guard.unit.test.js` | 四态合法/非法转移、通用编辑状态字段拦截 |
| `__tests__/hazardTransitionAudit.unit.test.js` | 四动作事务内履历 + 审计、失败回滚、操作人对应 |
| `__tests__/fix09-hazard-safe-closure.unit.test.js` | 复查/关闭安全：非法关闭、身份冒用、行锁、重复关闭、异常历史值 |
| `__tests__/goLive02RoleScope.unit.test.js` | 注册表、UNKNOWN fail-closed、权限码矩阵、中间件 401/403、统计同源 |
| `__tests__/gl-accel02-mobile-write.gate.unit.test.js` | 四写入口硬关闭、无开关可绕过、test-only helper、ON CONFLICT、非幂等错误抛出 |
| `__tests__/hazard-create-idempotency.unit.test.js` | 创建幂等键契约与 service 行为 |
| `__tests__/hazard-edit-delete-boundary.unit.test.js` | 普通编辑/删除边界 |
| `__tests__/w2-hazard-single-path.unit.test.js` | 单一路径静态扫描 + 旧端点 410 负向 |
| `__tests__/hazardOrgAttribution.unit.test.js`、`hazard-ac-integration-contract.unit.test.js`、`hazardResolvedMapping.unit.test.js` | 归属、契约、状态归一 |
| `__tests__/statisticsTrust.unit.test.js`、`fix07-statistics-scope.unit.test.js`、`w3-data-scope.unit.test.js` | 统计范围与口径 |
| `__tests__/w4-inspection-hazard-bridge.unit.test.js` | 检查→隐患桥接只读/关联 |

### 7.2 集成 / E2E（隔离库，建议 `npm run test:integration`，满足门控）

| Suite 文件 | 覆盖点 |
|---|---|
| `__tests__/hazardProductionScope.integration.test.js` | production 跨单位/无归属/第三单位隔离、未绑定/无在职组织账号 |
| `__tests__/goLive02RoleScope.integration.test.js` | 角色-范围真实库集成核验 |
| `__tests__/hazardBusinessLoop.e2e.test.js` | 上报→整改→提交复查→复查→关闭闭环 E2E |
| `__tests__/e2e/hazard-alert-flow.test.js` | 告警处置只推进不关闭 |
| `__tests__/legacy-hazard-read-permission-closure.test.js` | 旧隐患只读权限码闭环 |
| `__tests__/inspectionHazardClosure03.integration.test.js`、`lineB-special-inspection-hazard-chain.unit.test.js` | 检查隐患链 |

### 7.3 命令建议（须在隔离库/测试环境执行，禁止连生产）

- 单元：在 `server/` 下 `npm test`（收集 `**/*.unit.test.js`）。
- 集成：`ALLOW_INTEGRATION_TESTS=true NODE_ENV=test npm run test:integration`（globalSetup 门控仅允许回环 `test_*` 隔离库）。
- r03-pg 专属组：按 `scripts/run-r03-pg-suite.cjs` 分 G1–G9 串行执行。
- 并发专项（跨用户 409、同键并发多轮、跨键抢指针拒绝）：现有脚本 `scripts/verify-inspection-hazard-concurrency.js`、`verify-inspection-hazard-persistence.js` 可作背景，第三轮须在隔离库重跑并留痕。

### 7.4 上一轮证据（PRIOR，待第三轮重跑）

- [PRIOR] 上一轮（HSE-GO-LIVE-ACCELERATION-02）关于移动端隐患写门禁、角色范围、幂等竞态的既有结论与用例，仅作为背景；第三轮基线 `3b8e90b1` 上的行为以本轮重跑结果为准。

---

## 8. 剩余缺口清单（供 ChatGPT 审查）

1. **GAP-1 遗留双台账**：`hazard_record / rectification_task / review_record` 与主表 `hazards` 未收口（D-1）；遗留复查可独立 `closed`，复查人取自请求体、接受 `partial`，与主链路口径不一致。
2. **GAP-2 任务完成并发**：`completeTask` 无事务、无行锁、缺非法状态守卫（`mobileV1OpsService.js:479-501`）。
3. **GAP-3 统计/隐患角色口径分叉**：legacy 角色在隐患域不收敛、在统计域走身份链（`hazardScope.js:122-123` vs `statisticsTrustService.js:126-136`）。
4. **GAP-4 占位/演示路由鉴权**：`/api/hse/hazard-baseline` 占位写端点、`/api/demo-data` 生成/清理端点未见角色守卫。
5. **GAP-5 旁路审计非事务**：create/update/remove 的 `sys_operation_log` 为非阻塞旁路写入；`hse_events` 异步同步不在业务事务内。
6. **GAP-6 培训路径**：移动培训写入口未纳入隐患门禁；培训双表/并发/状态守卫本轮未加固（D-8 相关）。
7. **GAP-7 pending DDL 未执行**：D-2/D-3 关联列与事故附属表迁移待审批，未在生产/本基线执行核验。
8. **GAP-8 本轮未重跑**：所有集成、E2E、真实库并发与跨组织隔离用例本轮 NOT_RUN；静态结论不能替代实测 PASS。

## 9. 给 ChatGPT 的重点审查点

1. 复查/关闭权限码分离是否与前端菜单、角色授权表完全对齐；`hse_manager` 是否应同时持有 review 与 close（当前静态为是）。
2. 遗留 `hazard_record` 模块是否应在首发前收口或下线其写能力；其 `reviewer_id` 取自请求体是否需要改为绑定登录态。
3. 统计域对 legacy 角色走身份链是否为有意保守；如非有意，需与隐患域 `hazardScope` 统一口径。
4. `completeTask` 是否纳入下一轮事务 + FOR UPDATE + 状态守卫加固。
5. 生产环境是否下线/禁用 `hazard-baseline` 占位路由与 `demo-data` 种子/清理端点，或收紧为 admin 专用。
6. D-1~D-4 裁决结果回写后，再决定是否放开移动端隐患写门禁、是否执行 pending DDL。
7. 第三轮上线门禁前，须按第 7 节清单在隔离库完成单元 + 集成 + E2E + 并发重跑，回执区分 STATIC / PRIOR / NOT_RUN，不得把上一轮证据计为第三轮实测。
