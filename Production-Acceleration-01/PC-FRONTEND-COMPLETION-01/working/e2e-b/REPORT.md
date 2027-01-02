# HSE-PC-FRONTEND-COMPLETION-01 — E2E 模块 B 真实浏览器验收报告

- **RUN_ID**：`PCFEB_20270102`
- **执行时间**：2027-01-02（Asia/Shanghai）
- **环境（隔离，未连生产）**：前端 Vite `http://127.0.0.1:5299`；API Express `http://127.0.0.1:5800`；隔离 PG `127.0.0.1:55437 / test_pcfe_01`
- **登录账号**：`pcfe20270102a_admin`（UI 滑块已由 helper 真实拖动完成）
- **测试数据前缀**：`PCFEB_20270102`（用户名为小写 `pcfeb20270102b_<ts>`）。未删除/修改任何非前缀数据，未改动既有 admin 账号、既有角色、既有组织/员工。
- **证据口径**：以下 PASS 均同时具备 真实浏览器点击/填写 + 观察到真实 API 调用 + 隔离 PG 表行 + 刷新后页面可见；仅有页面或仅有 API 不计 PASS。被阻塞项如实标注 PARTIAL/BLOCKED/NOT_VERIFIED。

## 1. 模块状态汇总

| 模块 | 状态 | 写操作证据 | 主要阻塞/说明 |
|---|---|---|---|
| 培训管理 training | **PASS** | 培训计划、培训记录均 POST 200 → PG 落库 → 刷新可见 | 考试结果/证书页仅验证真实列表，未写 |
| 应急管理 emergency | **PARTIAL** | 应急物资 POST 200 → PG → 刷新可见，UI 删除软删除 | 应急预案未持久化（新版本号字段属独立修订弹窗，创建弹窗无该字段） |
| 人员管理 personnel | **PARTIAL** | 员工 POST 200 且 PG 落库 | 刷新后列表等待窗口内未显示新员工，刷新可见性未取得证据 |
| 组织机构管理 org | **PARTIAL** | 根部门 POST 200 且 PG 落库 | 部门刷新可见性未观察到；岗位弹窗“所属部门”下拉无数据，无法提交 |
| 系统管理 system | **PASS** | 用户 POST 201、角色 POST 200 → PG → 刷新可见 | 未改内置 admin 角色权限 |

> 权限基本保护：后端写路由由 `requireRole/requirePermission` 守卫（源码核验），UI 新增按钮按角色控制。本轮仅有 admin 账号，**未**以非管理员登录验证 403 拒绝，跨角色权限拒绝 **NOT_VERIFIED**。

## 2. 清理与残留核对

### 2.1 基线（`db/baseline.json`，采集于 2027-01-02 12:32 UTC）

| 表 | 基线 total | 前缀行 |
|---|---:|---:|
| training_plans | 0 | 0 |
| training_records | 0 | 0 |
| assessment_records | 0 | 0 |
| certificates | 0 | 0 |
| emergency_plans | 0 | 0 |
| emergency_materials | 0 | 0 |
| department | 1 | 0 |
| position | 22 | 0 |
| employee | 5 | 0 |
| users | 10 | 0 |
| roles | 3 | 0 |

### 2.2 清理后（`db/final-counts`，本轮收尾前实测）

| 表 | 清理后 total | 活动前缀行 |
|---|---:|---:|
| training_plans | 0 | **0** |
| training_records | 0 | **0** |
| assessment_records | 0 | **0** |
| certificates | 0 | **0** |
| emergency_plans | 0 | **0** |
| emergency_materials | 0 | **0** |
| department | 1 | **0** |
| position | 22 | **0** |
| employee | 5 | **0** |
| users | 10 | **0** |
| roles | 3 | **0** |

- **残留**：无活动前缀行（`residual: []`）。
- **清理方式**：UI 删除尽力触发（应急物资行在 UI 删除后为软删除 `is_deleted=true`）；本环境 vxe 表格行选择器未稳定命中行，残留本轮前缀行随后经 DB **仅按 `PCFEB` 前缀**硬删除（脚本 `scripts/cleanup-prefix.cjs`）。既有数据 total 与基线一致，未被改写。
- `sys_operation_log` 由 15 增至 96 行为审计流水（含本轮 `create/users`、`create/组织管理`、`create/人员主数据`、`create/emergency` 等），不属于本轮业务测试数据，保留为审计记录。

## 3. 分模块明细

### 3.1 培训管理 — PASS

**A. 页面/真实列表查询（均为真实 GET 200）**

| 路由 | API | PG 表 | 观察 |
|---|---|---|---|
| `/training/plans` | `GET /api/training/plans` | `training_plans` | 列表查询 200；基线 0 行，筛选关键词已提交，无第二页数据 |
| `/training/records-manage` | `GET /api/training/records` | `training_records` | 列表查询 200 |
| `/training/exam-results` | `GET /api/training-assessment/exam-results` | `assessment_records` | 列表/选项查询 200；未写 |
| `/training/certificates` | `GET /api/training/records` | `certificates` | 列表查询 200；未写 |

**B/C. 写操作闭环（UI → API → Service → PG → 刷新重读）**

| 写项 | 方法/API | 状态 | PG 核对 | 刷新可见 | 截图 |
|---|---|---:|---|---|---|
| 培训计划 | `POST /api/training/plans` | 200 | `training_plans` 命中前缀行 | 是 | `screenshots/PCFEB_20270102/training-plan-created.jpg`、`training-plan-refresh.jpg` |
| 培训记录 | `POST /api/training/records` | 200 | `training_records` 命中前缀行 | 是 | `screenshots/PCFEB_20270102/training-record-created.jpg`、`training-record-refresh.jpg` |

- 表单填写：计划名称、培训对象、计划类型（年度培训计划）、培训类型、开始/结束日期；记录填写姓名与培训内容。
- 清理：两行前缀数据已按前缀硬删除，最终 `training_plans=0 / training_records=0`。

### 3.2 应急管理 — PARTIAL

**A. 页面/真实列表查询**

| 路由 | API | PG 表 | 观察 |
|---|---|---|---|
| `/emergency/plans` | `GET /api/emergency/plans` | `emergency_plans` | 列表查询 200；基线 0 行 |
| `/emergency/materials` | `GET /api/emergency/materials/list` | `emergency_materials` | 列表查询 200 |

**B/C. 写操作**

| 写项 | 方法/API | 状态 | PG 核对 | 刷新可见 | 截图 |
|---|---|---:|---|---|---|
| 应急物资 | `POST /api/emergency/materials` | 200 | `emergency_materials` 命中前缀行 | 是 | `screenshots/PCFEB_20270102/emergency-material-created.jpg`、`emergency-material-refresh.jpg` |
| 应急预案 | `POST /api/emergency/plans` | 未取得 2xx | 无持久化行 | 否 | 无 |

- **应急预案阻塞原因**：创建弹窗字段为 预案名称 / 预案类型 / 级别 / 状态 / 负责部门 / 负责人 / 联系电话 / 生效日期 / 到期日期 / 预案描述 / 预案内容；“新版本号、变更类型、变更说明”属于**独立修订弹窗**，不在创建表单内。本轮未成功提交预案，`emergency_plans` 无前缀行。
- 物资：UI 删除触发软删除（`is_deleted=true`），随后按前缀硬删除；最终 `emergency_materials=0`。

### 3.3 人员管理 — PARTIAL

**A. 页面/真实列表查询**

| 路由 | API | PG 表 | 观察 |
|---|---|---|---|
| `/personnel/employee` | `GET /api/hse/employee/employees` | `employee` | 列表/统计/筛选项查询 200 |
| `/personnel/profile` | `GET /api/hse/employee/employees/profile/list` | `employee` | 列表查询 200 |
| `/personnel/import` | `GET /api/hse/employee-import/v2/batches` | `employee` | 导入批次列表查询 200 |
| `/personnel/over-age` | `GET /api/hse/employee/over-age/auto-list` | `over_age_personnel` | 超龄人员列表查询 200 |

**B/C. 写操作**

| 写项 | 方法/API | 状态 | PG 核对 | 刷新可见 | 截图 |
|---|---|---:|---|---|---|
| 员工（尝试） | `POST /api/hse/employee/employees` | 200 | `employee` 命中前缀行（id 20005） | **否（等待窗口内未显示）** | `screenshots/PCFEB_20270102/personnel-employee-created.jpg`、`personnel-employee-refresh.jpg` |

- **阻塞/说明**：请求 200 且 PG 落库，但刷新后列表在等待窗口内未显示该行（疑似默认部门/筛选或列表渲染时序）。刷新可见性未取得证据，故模块记 PARTIAL，未宣称 PASS。
- 清理：残留前缀员工行经 DB 按前缀硬删除；最终 `employee=5`，与基线一致。
- 未覆盖：员工编辑/删除闭环、第二写路径一致性。

### 3.4 组织机构管理 — PARTIAL

**A. 页面/真实列表查询**

| 路由 | API | PG 表 | 观察 |
|---|---|---|---|
| `/personnel/departments` | `GET /api/hse/employee/departments/tree` | `department` | 组织树查询 200 |
| `/personnel/positions` | `GET /api/hse/employee/positions` | `position` | 岗位列表查询 200，基线 22 行可见 |

**B/C. 写操作**

| 写项 | 方法/API | 状态 | PG 核对 | 刷新可见 | 截图 |
|---|---|---:|---|---|---|
| 根部门 | `POST /api/hse/employee/departments` | 200 | `department` 命中前缀行 | **否（等待窗口内未显示）** | `screenshots/PCFEB_20270102/org-dept-created.jpg`、`org-dept-refresh.jpg` |
| 岗位 | `POST /api/hse/employee/positions` | 未提交 | 无持久化行 | 否 | 无 |

- **部门**：请求 200 且落库，刷新后组织树在等待窗口内未显示新节点，刷新可见性未取得证据。既有根部门（id 1）未改动。
- **岗位阻塞原因**：新增岗位弹窗“所属部门”NTreeSelect 下拉为“无数据”，无可选部门节点，表单无法提交；`position` 无前缀行。
- 清理：残留前缀部门行经 DB 按前缀硬删除；最终 `department=1`、`position=22`，与基线一致。

### 3.5 系统管理 — PASS

**A. 页面/真实列表查询**

| 路由 | API | PG 表 | 观察 |
|---|---|---|---|
| `/system/users` | `GET /api/core/users` | `users` | 用户列表查询 200，基线 10 行可见 |
| `/system/roles` | `GET /api/core/roles` | `roles` | 角色列表查询 200，基线 3 行可见；未改内置 admin 角色 |
| `/system/audit` | `GET /api/hse/audit/logs` | `sys_operation_log` | 审计日志列表查询 200；本轮写入产生审计条目 |

**B/C. 写操作**

| 写项 | 方法/API | 状态 | PG 核对 | 刷新可见 | 截图 |
|---|---|---:|---|---|---|
| 用户 | `POST /api/core/users` | 201 | `users` 命中前缀行 | 是 | `screenshots/PCFEB_20270102/system-user-created.jpg`、`system-user-refresh.jpg` |
| 角色 | `POST /api/core/roles` | 200 | `roles` 命中前缀行 | 是 | `screenshots/PCFEB_20270102/system-role-created.jpg`、`system-role-refresh.jpg` |

- 新建用户默认角色 `viewer`；新建角色为本轮前缀角色，未触碰既有角色权限。
- 清理：用户/角色前缀行经 DB 按前缀硬删除；最终 `users=10`、`roles=3`，与基线一致。

## 4. 未完成 / 未验证项（NOT_RUN / NOT_VERIFIED）

1. 考试结果、证书管理的写操作（按页面能力未写）。
2. 人员编辑/删除闭环、第二写路径一致性、幂等竞态。
3. 应急预案写操作闭环（创建表单字段口径待与前端复核）。
4. 岗位写操作（部门 TreeSelect 下拉空数据阻塞）。
5. 非管理员账号登录后的跨角色 403 拒绝验证（NOT_VERIFIED）。
6. 分页在非空数据集上的翻页核对（本轮多数业务表基线为空或样本有限）。

## 5. 交付物路径

- 报告：`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-b\REPORT.md`
- 结果数据：`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-b\result.json`
- 脚本目录：`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-b\scripts\`
  - 主流程：`run-e2e-b.cjs`；公共 helper：`e2b-helpers.cjs`；汇总：`summarize.cjs`；基线/计数：`db-baseline.cjs`、`db-final-counts.cjs`、`cleanup-prefix.cjs`、`db-residual.cjs`
- 截图目录：`F:\HSE-PC-FRONTEND-COMPLETION-01\working\e2e-b\screenshots\PCFEB_20270102\`；发现阶段页面截图：`screenshots\discover\`
- 基线/计数：`db\baseline.json`
- 说明：本轮最终一次前台流程在收尾阶段被中断，`logs\run-e2e-b.log` 为空；各模块 API 方法/路径/状态与 PG 核对以 `result.json` 与本报告为准，页面级 GET 证据见 `discover.json`。

## 6. 边界声明

- 未修改仓库文件、未重启/终止 5800/5299/PostgreSQL、未连接生产、未改动 `main`/PR #7。
- 仅在隔离库 `test_pcfe_01` 内创建并清理 `PCFEB_20270102` 前缀数据；未删除/修改既有业务数据、admin 账号与既有角色。
- 本报告为本地浏览器 E2E 验收记录，不构成生产发布就绪结论。
