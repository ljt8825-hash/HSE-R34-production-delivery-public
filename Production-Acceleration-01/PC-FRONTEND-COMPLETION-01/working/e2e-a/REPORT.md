# HSE-PC-FRONTEND-COMPLETION-01 — 核心模块 A 真实浏览器 E2E 报告

- **RUN_ID 前缀**：`PCFEA_20270102`
- **执行日期**：2027-01-02
- **环境（隔离本机，非生产）**：Vite `http://127.0.0.1:5299` ｜ Express `http://127.0.0.1:5800` ｜ PG `127.0.0.1:55437 / test_pcfe_01`
- **账号**：`pcfe20270102a_admin`（admin）
- **范围**：隐患管理、巡检管理（计划/任务）、事故管理、三违管理；含权限、旧写旁路只读/关闭验证。
- **边界**：未连接生产库；未重启/停止 5299、5800、Postgres；未改动 `main`、仓库源码与既有业务规则；仅清理本前缀测试数据。

## 一、结论汇总

| 模块 | 路由 | 状态 | 写接口（UI 触发） | PG 表 | 创建后 PG 行 | 刷新可见 | 清理后残留 |
|---|---|---|---|---|---|---|---|
| 隐患管理 | `/hazards/list` | **PASS** | `POST /api/hazards` | `public.hazards` | 1 | 是 | 0 |
| 巡检计划 | `/inspection/plans` | **PARTIAL** | `POST /api/hse/employee/inspection-plans`（未提交） | `public.inspection_plan` | 0 | — | 0 |
| 巡检任务 | `/inspection/tasks` | **PARTIAL** | `POST /api/hse/employee/inspection-tasks`（未提交） | `public.inspection_task` | 0 | — | 0 |
| 事故管理 | `/accidents` | **PASS** | `POST /api/accidents` | `public.accidents` | 1 | 是 | 0 |
| 三违管理 | `/site/violation/records` | **PARTIAL** | `POST /violation-records` | `public.violation_records` | 1 | 是（列表行） | 0 |

> 说明：PASS 需同时满足「浏览器真实填写/点击 + 观察到真实 API 调用 + 隔离 PG 表行 + 刷新后页面可见 + 清理残留检查」。计划/任务因必填责任人下拉无选项未能在 UI 提交；三违写入已达 PG 与列表，但受并发 429 影响未干净捕获 POST 200 响应状态。

## 二、逐模块证据

### 1. 隐患管理 `/hazards/list` — PASS
- **操作链路**：打开列表 → 新增 → 填写 隐患类型(作业环境)/风险等级(二级)/位置/检查时间/唯一描述/整改措施 → 保存。
- **API**：`POST /api/hazards` 返回 `200`，`code:0, success:true`。
- **PG**：`public.hazards` 命中唯一前缀行（`status=discovered`，`risk_level=二级`，`hazard_type=作业环境`）。
- **可见性**：列表按描述查询后命中该行；详情抽屉可打开。
- **清理**：UI 删除按钮选择器未稳定命中，按本前缀用 DB 兜底删除；残留 0。
- **脚本**：`scripts/run-hazards.cjs` ｜ **结果**：`logs/hazards-result.json`
- **截图**：
  - `screenshots/hazards-list-initial.png`
  - `screenshots/hazards-form-filled.png`
  - `screenshots/hazards-after-create.png`
  - `screenshots/hazards-after-search.png`
  - `screenshots/hazards-after-cleanup.png`
- **备注**：既有隐患闭环语义未改动，仅做验证性读写。

### 2. 巡检管理-检查计划 `/inspection/plans` — PARTIAL
- **页面可用**：列表打开、查询、刷新正常。
- **阻塞点**：新建表单必填「责任人」下拉**无选项**。
  - `GET /api/hse/employee/employees` 返回 `list=[] total=0`（默认在职过滤 `employment_relation='正式员工'`，种子员工该字段为空）。
  - 对照：`GET /api/hse/employee/employees/selector` 正常返回 5 名员工。
- **未提交**：必填责任人无法在 UI 选择，未产生 `inspection_plan` 写入；残留 0。
- **脚本**：`scripts/run-plans.cjs` ｜ **结果**：`logs/plans-result.json`
- **截图**：`screenshots/plans-list-initial.png`、`plans-form-open.png`、`plans-form-filled.png`

### 3. 巡检管理-检查任务 `/inspection/tasks` — PARTIAL
- **页面可用**：列表打开、查询正常。
- **阻塞点**：「所属计划」下拉有 1 条种子计划（`本地合成检查计划（LOCAL-QA-PLAN-01）`），必填「负责人」下拉**无选项**（同计划模块 `/employees` 列表为空）。
- **未提交**：未产生 `inspection_task` 写入；残留 0。
- **脚本**：`scripts/run-tasks.cjs` ｜ **结果**：`logs/tasks-result.json`
- **截图**：`screenshots/tasks-list-initial.png`、`tasks-form-open.png`、`tasks-form-filled.png`

### 4. 事故管理 `/accidents` — PASS
- **操作链路**：新增 → 填写 事故标题(唯一前缀)/发生时间/当事人/事故描述 → 保存。
- **API**：`POST /api/accidents` 返回 `200`，`code:0, success:true`。
- **PG**：`public.accidents` 命中唯一前缀行（`level=一般`，`status=已上报`；无独立 `title` 列，标题兜底存 `description`）。
- **可见性**：列表按标题/描述查询命中该行。
- **清理**：UI 删除按钮选择器未稳定命中，DB 兜底删除本前缀行；残留 0。
- **脚本**：`scripts/run-accidents.cjs` ｜ **结果**：`logs/accidents-result.json`
- **截图**：`screenshots/accidents-list-initial.png`、`accidents-form-filled.png`、`accidents-after-create.png`、`accidents-after-search.png`

### 5. 三违管理-三违记录 `/site/violation/records` — PARTIAL
- **操作链路**：新增 → 填写 三违类型(违章作业)/严重程度(一般)/查处来源(公司检查)/违章日期/违章人姓名兜底/违章描述(唯一前缀) → 保存。
- **PG / 列表**：写入到达 `public.violation_records`（`status=待处理`，`violation_type=违章作业`，`violation_level=一般`），列表出现该行，详情抽屉展示记录。
- **缺口**：并发 429 触发等待器重试，最终未干净落账 `POST 200` 响应状态；以 PG 行 + 列表行 + 详情抽屉作为写入佐证。
- **候选页**：`/site/violation/candidates` 只读打开，种子为 0 行。
- **清理**：DB 兜底删除本前缀行；残留 0。
- **脚本**：`scripts/run-violations.cjs` ｜ **结果**：`logs/violations-result.json`
- **截图**：`screenshots/violations-list-initial.png`、`violations-form-filled.png`、`violations-after-create.png`、`violations-after-search.png`

## 三、权限验证（D）
- **未登录**：新上下文直接访问 `/hazards/list`，被路由守卫重定向到 `/auth/login?redirect=%252Fhazards%252Flist`（登录页）。
- **已登录 admin**：可进入各模块列表（见各模块截图）。
- **证据**：`logs/verify-result.json` ｜ **截图**：`screenshots/perm-unauthenticated.png`

## 四、旧写旁路关闭验证（admin token，真实 HTTP）

| 方法 | 路径 | 状态 | 返回要点 |
|---|---|---|---|
| POST | `/api/inspection-records` | **404** | `API路径不存在: /api/inspection-records` |
| POST | `/api/hazard-records/from-inspection` | **404** | `API路径不存在: /api/hazard-records/from-inspection` |
| POST | `/api/hse/employee/inspection-records` | **410** | `LEGACY_HAZARD_WRITE_DISABLED`（检查发现转旧台账隐患已收口） |
| POST | `/api/hse/employee/hazard-records/from-inspection` | **410** | `LEGACY_HAZARD_WRITE_DISABLED`（旧隐患台账写入口已下线） |

- 说明：旧顶层路径已不存在（404）；挂载在检查中心下的旧隐患写旁路仍以 **410** 明确拒绝，收口语义生效。
- **证据**：`logs/verify-result.json` ｜ **脚本**：`scripts/run-verify.cjs`

## 五、清理与残留检查

| PG 表 | 本前缀残留（清理后） |
|---|---|
| `public.hazards` | 0 |
| `public.accidents` | 0 |
| `public.inspection_plan` | 0 |
| `public.inspection_task` | 0 |
| `public.violation_records` | 0 |

- 清理脚本：`scripts/cleanup-prefix.cjs`（仅匹配 `PCFEA_20270102%`，不触碰种子与既有记录）。

## 六、已知阻塞与口径说明（区分测试前置 / 产品缺陷）

1. **并发限流 429（测试前置，非产品缺陷）**：`/api` 限流 500/15min（共享 IP），多 worker 并发下写接口被 429。脚本内已做 12–18s 退避、最多 3 次重试；三违模块因此未干净捕获 POST 200 状态。
2. **种子员工缺在职关系（测试前置，非产品缺陷）**：`/employees` 列表默认在职过滤返回空，导致计划/任务必填责任人下拉无选项；`/employees/selector` 正常。本轮按边界未修改种子数据。
3. **列名口径**：隐患时间列 `hazard_date`（非 `check_date`）；事故表无 `title` 列，标题兜底存 `description`；三违等级列 `violation_level`（非 `level`）。
4. **UI 删除选择器（自动化局限）**：列表行内「删除」按钮在弹层/行结构下未稳定定位，隐患/事故/三违清理采用 DB 兜底删除本前缀行；未改动既有闭环与业务规则。

## 七、产物索引

- **汇总结果**：`result.json`
- **脚本目录**：`scripts/`
  - 公共/辅助：`scripts/lib.cjs`（浏览器、表单、下拉、等待重试、DB、HTTP 探针）
  - 模块执行：`run-hazards.cjs`、`run-plans.cjs`、`run-tasks.cjs`、`run-accidents.cjs`、`run-violations.cjs`、`run-verify.cjs`
  - 清理：`cleanup-prefix.cjs`
- **逐模块结果**：`logs/*-result.json`
- **截图**：`screenshots/`
