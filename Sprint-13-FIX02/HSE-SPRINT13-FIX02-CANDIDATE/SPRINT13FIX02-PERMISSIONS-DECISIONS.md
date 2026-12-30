# SPRINT13 FIX02 · WP-C 权限未决项收口 · 决策表（PERMISSIONS-DECISIONS）

- 任务：HSE-Sprint-13-FIX02 WP-C「权限未决项与首批访问边界」
- 分支 / 工作树：`fix02/wp-c` @ `F:\hse-sprint13-fix02-gate\worktrees\wp-c`
- 基线 HEAD：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`（tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，源自 `integration/hse-sprint13-fix01-release-candidate`）
- 本轮代码提交：`d57c361cc0c5f47c3d733585e570ddabedfec3ad`（tree `e47ac655ccc97fb45357e4ce090fdc2e085b373b`，parent 即基线），分支 `fix02/wp-c`，未推送远端
- 日期：2026-12-30
- 隔离环境：PG `127.0.0.1:55434` / `test_hse_fix02_wpc`；Express `127.0.0.1:15854`（15854–15856 段内）
- 证据目录：`F:\hse-sprint13-fix02-gate\evidence\wp-c\`
- 验证报告：`SPRINT13FIX02-PERMISSIONS-VERIFY.md`（同目录）

> 状态口径（沿用 FIX01）：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `NOT_READY`。
> 本报告中的「未决」一律指**尚未取得业务负责人书面确认**；本轮未自行猜测 inspector / township_manager / admin / hse_manager 的业务授权范围，未扩大管理员权限，未重构全局认证。

---

## 1. 红线与边界（本轮严格遵守）

1. 不 push、不合并、不改 main / PR #7 / FIX01 候选 worktree；只在 `fix02/wp-c` 提交（`fix(fix02-wp-c): ...`）。
2. 未获业务负责人书面确认的敏感跨组织读取，后端代码层**保守拒绝（fail-closed）**；不默认放开。
3. 不新增角色、不扩大 admin / system_admin / hse_manager 既有权限；不改 JWT / login / 认证主体。
4. 不触碰 5432、55432、55433 端口，不连接腾讯云；不操作生产库、Cloudflare、Nginx、飞书、WPS。
5. 决策表内所有「批准」状态均为 `未批准（待业务书面确认）`；不存在 AI 伪造的业务批准。

---

## 2. 逐项结论概览

| 未决项 | FIX01 状态 | 本轮 WP-C 处置 | 本轮状态 |
| --- | --- | --- | --- |
| G-1 inspector / township_manager / 特权角色跨组织可见范围口径 | NOT_RUN（待业务裁定） | 未决敏感跨组织读取端点加保守关闭闸门；已闭环契约不动；隐患列表乡镇管理员现状可见性如实记录为待决观察项 | PASS_WITH_GAPS（闸门已 fail-closed，业务口径待裁定） |
| G-2 特权角色跨组织行级收敛 / 三违被检查人跨组织可见 | PASS_WITH_GAPS | 复用 FIX01 既有角色/权限闸门；回归复测非监督角色 403；特权角色行级收敛留待决策表 | PASS_WITH_GAPS |
| G-6 员工域 / 事故域写路径字段级跨组织归属 | PASS_WITH_GAPS | 写路径既有 requireRole/requirePermission 不变；员工域宽读端点纳入闸门；字段级归属规则留待决策表 | PASS_WITH_GAPS |
| G-3 403 fail-closed（已闭环） | PASS | 不改动；纳入回归复测 | PASS（回归保持） |
| G-5 隐患/事故/三违/网格读范围（已闭环） | PASS | 不改动；观察项记录现状 | PASS（回归保持） |
| G-7 越权写 403（已闭环） | PASS | 回归复测 production / 乡镇经理 403；inspector 入口沿用 MOBILE-05 权威 fail-closed | PASS（回归保持） |
| G-8 越权 403 且 DB 不变（已闭环） | PASS | 本轮 T0/T1 指纹比对证明拒绝请求前后无写入 | PASS（回归保持） |

---

## 3. 未决权限项逐项梳理（角色 · 接口 · 数据范围 · 读写 · 现有证据）

### 3.1 G-1：inspector / township_manager / 特权角色跨组织可见范围口径

**涉及角色**：`grid_inspector`、`township_manager`、`production`、`group_admin`、`manager`、`viewer`；监督角色 `admin` / `system_admin` / `hse_manager`（既有监督视角，不在本轮变更）。

**涉及接口与数据范围（本轮纳入保守闸门的员工域宽读端点）**：

| 特征码 | 接口（方法 / 路径） | 数据范围（现网 SQL 口径） | 读写 | 现有验证证据（FIX01 / 现状） |
| --- | --- | --- | --- | --- |
| WPC02-EMP-SELECTOR | `GET /api/hse/employee/employees/selector`；`GET /api/hse/employee/employees/selector/:id`；`POST /api/hse/employee/employees/selector/batch` | 员工选择器全量选人清单（精简字段，支持关键词/组织/岗位/驾驶员筛选），服务端无身份组织行级收敛 | 读 | FIX01 基线探针：非监督角色 200（宽读开放）；本轮闸门后非监督角色 403，见 VERIFY §4 |
| WPC02-EMP-PROFILE | `GET /api/hse/employee/employees/profile/list`；`/roster-version`；`/:id`；`/:id/assignments`；`/:id/driver-info` | 员工档案 / 花名册列表、详情、任职历史、驾驶员信息，无身份组织行级收敛 | 读 | FIX01 基线探针：非监督角色 200；本轮闸门后 403（隔离 dump 内两条服务查询存在既有列漂移，见 VERIFY §6） |
| WPC02-EMP-DEPT-EMPLOYEES | `GET /api/hse/employee/departments/:id/employees` | 部门下员工挂接清单 | 读 | FIX01 未单列；本轮纳入闸门 |
| WPC02-EMP-CERTIFICATE | `GET /api/hse/employee/certificates`；`/stats`；`/:id`；`/employee/:employeeId`；`/expiring/:days`；`/expired/list` | 员工证件台账宽读 | 读 | 既有写端点受 requireRole+requirePermission；读端点此前无角色/组织守卫，本轮纳入闸门 |
| WPC02-EMP-SAFETY-PROFILE | `GET /api/hse/employee/safety-profiles`；`/stats`；`/employee/:employeeId`；`/position-safety-profiles`；`/stats`；`/:id`；`/position/:positionId` | 一人一档 / 岗位安全画像宽读 | 读 | 既有画像评估写端点受守卫；读端点此前无守卫，本轮纳入闸门 |
| WPC02-POSITION-LIST | `GET /api/hse/employee/positions` | 岗位清单宽读 | 读 | 既有岗位写端点受守卫；读端点此前无守卫，本轮纳入闸门 |
| WPC02-TRAINING-REQ | `GET /api/hse/employee/position-training-requirements`；`/stats`；`/:id`；`/position/:positionId` | 岗位培训要求宽读 | 读 | 既有培训写端点受守卫；读端点此前无守卫，本轮纳入闸门 |

**隐患列表（未改，留作 G-1 现状观察项）**：`GET /api/hazards`。FIX01 `hazardScope` 仅对 `production` 按组织收敛；`township_manager` 持 `hse:hazard:view`，观察探针仍可见全量 3 条（隔离夹具）。该跨组织可见行为**本轮未擅自收窄**，列入决策表 D-1。

**现有 FIX01 证据（只读引用）**：
- `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-PERMISSIONS-AUDIT.md`（G-1 节）
- `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-PERMISSIONS-RBAC-MATRIX.md`
- `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-PERMISSIONS-VERIFY.md`
- `F:\hse-sprint13-fix01\evidence\wp-d-permissions\baseline-probe-matrix.json`

### 3.2 G-2：特权角色跨组织行级收敛 / 三违被检查人跨组织可见

**涉及角色**：`admin`、`hse_manager`（既有全量监督语义）；`grid_inspector`（仅可读本人为检查人记录，既有行级守卫 `guardOwnInspectedRecord`）；`township_manager`、`production`（三违/事故列表非监督角色 403）。

**涉及接口**：
- `GET /api/violations/`、`GET /api/violations/:id`、`GET /api/violations/:id/evidence-chain`（三违列表/详情/证据链）
- `GET /api/accidents/`、`GET /api/accidents/:id`（事故列表/详情）
- 写：`POST /api/violations/`、`POST /api/accidents/`（既有 requireRole `admin`/`hse_manager`）

**数据范围 / 读写**：
- 读：非监督角色 403（既有）；监督角色全量；inspector 限本人检查记录。
- 写：非监督角色 403；inspector 依 MOBILE-05 可进入三违提交入口，但服务端权威身份/检查来源 fail-closed（未通过权威校验不产生写入）。
- 待决：特权角色在跨组织事故/三违记录上是否需要行级收敛；三违被检查人（violator）跨组织可见口径。

**本轮处置**：未改动既有角色/权限/行级守卫；回归复测见 VERIFY §5。

### 3.3 G-6：员工域 / 事故域写路径字段级跨组织归属

**涉及角色**：写路径监督角色 `admin` / `hse_manager`；普通角色 `production` / `grid_inspector` / `township_manager`。

**涉及接口**：员工域（员工新增/调岗/状态/导入）、证件、画像、岗位、培训要求等写端点；事故域 `POST /api/accidents/` 等。

**数据范围 / 读写**：写端点由既有 `requireRole('admin','hse_manager') + requirePermission(...)` 守护；字段级跨组织归属（如被检查人/责任部门/组织挂接是否允许跨组织选择）尚无书面业务规则。

**本轮处置**：写路径守卫不变；员工域宽读已纳入 §3.1 闸门；字段级归属规则列入决策表 D-4。

---

## 4. 保守拒绝实现（后端代码层）

### 4.1 闸门中间件

- 文件：`server/middleware/pendingApprovalGuard.js`
- 行为（fail-closed）：
  1. 无有效 `req.user` → `401`；
  2. 特征码未登记 → `503 PENDING_APPROVAL_GATE_MISCONFIGURED`（配置错误保守拒绝，不匿名放行）；
  3. 决策表已书面批准（`approved === true`）→ 放行；
  4. 既有监督角色 `admin` / `system_admin` / `hse_manager` → 放行（不扩大其权限）；
  5. 其余角色 → `403 PERMISSION_PENDING_APPROVAL`，body 携带 `feature` 与 `basis`。
- 注册表：`PENDING_APPROVAL_REGISTRY`（`pendingApprovalGuard.js:32-47`），7 个特征码当前全部 `approved: false`。
- 监督角色清单：`pendingApprovalGuard.js:25`。

### 4.2 路由绑定位置（file:line）

| 文件 | 闸门绑定 |
| --- | --- |
| `server/routes/hse-employee/selector.js` | `:15` 引入；`:18` selectorGate；`:17/:20/:23` 三端点 |
| `server/routes/hse-employee/profile-center.js` | `:19` 引入；`:22` profileGate；`:21/:24/:27/:30/:33` 五端点 |
| `server/routes/hse-employee/org-tree.js` | `:12` 引入；`:31` `GET /departments/:id/employees` |
| `server/routes/hse-employee/certificates.js` | `:11` 引入；`:26` certGate；`:25/:28/:31/:34/:46/:49` 六读端点 |
| `server/routes/hse-employee/safety-profiles.js` | `:11` 引入；`:30` safetyGate；`:29/:32/:35/:47/:50/:53/:56` 七读端点 |
| `server/routes/hse-employee/position.js` | `:11` 引入；`:20` `GET /positions` |
| `server/routes/hse-employee/trainings.js` | `:10` 引入；`:47` trainingReqGate；`:46/:49/:52/:55` 四读端点 |

### 4.3 关闭入口 / 恢复条件 / 验证方法

**关闭入口**：上述闸门中间件即唯一关闭入口；未决端点在闸门关闭态下非监督角色不可达。

**恢复（解除保守关闭）条件（全部满足后方可解除）**：
1. 业务负责人对对应特征码出具书面确认（含可见角色集合、组织范围、允许字段）；
2. 在决策表对应行登记批准人、批准时间、决策版本；
3. 将 `PENDING_APPROVAL_REGISTRY[featureCode].approved` 置为 `true`（或替换为已批准的角色/组织策略）；
4. 补充该端点的组织行级守卫（如需要）或明确全量可见口径；
5. 回归复测：监督角色放行、其余角色按新口径、T0/T1 指纹无意外写入。

**验证方法**：隔离 PG 55434 + Express 15854，HTTP 状态 + body 判定码 + PG 指纹比对（见 VERIFY 报告）；探针脚本 `tools/wp-c/probe-permissions.js`。

---

## 5. 《待确认决策表》（业务负责人裁定项 · 未批准）

> 状态列当前全部为 `未批准`。AI 未代为批准；任何一项在书面确认前，系统保持保守关闭。

| 编号 | 关联未决项 | 待决问题 | 可选项 | 本轮默认（保守） | 建议裁定口径 | 批准人 | 批准时间 / 版本 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
 D-1 | G-1 | `township_manager` 是否可见本乡镇以外的隐患列表？ | A. 仅本乡镇；B. 本乡镇 + 公司；C. 全量 | 维持既有（隐患列表对 township_manager 开放全量为待决观察项，未收窄） | 建议按乡镇自治范围收敛（A），待业务确认 | 待指定 | — | 未批准 |
| D-2 | G-1/G-6 | 员工选择器 / 档案 / 证件 / 画像 / 岗位 / 培训要求，哪些非监督角色可见？可见范围（本组织 / 本乡镇 / 全量）与可见字段？ | 按角色 × 组织范围 × 字段逐项授权 | 闸门关闭：仅监督角色可读 | 建议：production/inspector 仅在填报动作内按需取人；花名册档案归监督/人事角色 | 待指定 | — | 未批准 |
| D-3 | G-2 | 监督角色（admin/hse_manager）在事故/三违记录上是否需要行级组织收敛？ | A. 全量监督；B. 按区域/组织分权 | 维持既有全量监督语义 | 待业务确认监督角色边界 | 待指定 | — | 未批准 |
| D-4 | G-2/G-6 | 三违被检查人、事故责任部门是否允许跨组织选择？字段级归属规则？ | A. 仅限本组织；B. 允许跨组织 + 审计留痕 | 维持既有写路径守卫；字段规则未放开 | 建议填报阶段限定本组织，跨组织须审计 | 待指定 | — | 未批准 |
| D-5 | G-1 | 员工历史 `/history/employee/:id`、部门树 `/departments`、`/departments/tree` 是否纳入组织行级收敛？（既有 Jest 契约为 viewer 可读，本轮未改） | A. 保持开放；B. 组织收敛 | 保持既有契约 | 待业务确认是否需要收敛 | 待指定 | — | 未批准 |
| D-6 | G-6 | 证件 / 安全画像 / 岗位培训要求的导出、明细按员工维度是否需本人或直属上级可见？ | A. 监督可见；B. 本人 + 直属上级；C. 本组织 | 闸门关闭至监督角色 | 待业务确认 | 待指定 | — | 未批准 |

---

## 6. 本轮未改动 / 明确不做的事项

- 不改 G-3/G-5/G-7/G-8 已闭环契约；不替换既有 requireRole / requirePermission / orgScope / hazardScope / gridScope。
- 不新增角色、不放宽监督角色权限；不引入新的全局认证或身份旁路。
- 不修改 FIX01 候选 worktree、main、PR #7；不推送远端。
- 隔离 dump 内个别员工域服务查询存在既有列漂移（见 VERIFY §6），属夹具 schema 限制，不在本轮权限收口范围修复。

## 7. 交付物索引

- 决策表：`F:\hse-sprint13-fix02-gate\deliverables\SPRINT13FIX02-PERMISSIONS-DECISIONS.md`（本文件）
- 验证报告：`F:\hse-sprint13-fix02-gate\deliverables\SPRINT13FIX02-PERMISSIONS-VERIFY.md`
- 探针结果：`F:\hse-sprint13-fix02-gate\evidence\wp-c\probe-result.json`
- 种子夹具：`F:\hse-sprint13-fix02-gate\evidence\wp-c\seed-wpc02-permissions.sql`
- 探针脚本：`F:\hse-sprint13-fix02-gate\tools\wp-c\probe-permissions.js`
- 启动器：`F:\hse-sprint13-fix02-gate\tools\wp-c\launch-express.ps1`
