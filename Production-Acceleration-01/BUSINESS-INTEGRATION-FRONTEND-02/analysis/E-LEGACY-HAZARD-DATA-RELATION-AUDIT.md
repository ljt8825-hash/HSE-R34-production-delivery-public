# E — 新旧隐患数据结构关系与迁移影响 · 只读专项审计

| 项目 | 内容 |
|---|---|
| 任务编号 | HSE-BUSINESS-INTEGRATION-FRONTEND-02 · 任务 E（只读专项审计） |
| 代码只读参考 | `F:\hse-production-acceleration-01\worktrees\business-integration-frontend-02` |
| 指定基线 | `917cd347`（docs: add business integration frontend test report）；业务代码基线 = `8370f5c5`（feat: integrate hazard frontend loop and system inventory） |
| 审计时工作区 HEAD | `98e2afbe`（test(personnel-insurance) 冻结任务10写路径用例系统时钟）；`917cd347` 是其祖先（`git merge-base --is-ancestor` 校验通过）。工作区另含他人未提交改动，本审计**未改动**任何仓库文件 |
| 审计性质 | 只读代码 + 只读本机隔离 PG；**未修改仓库任何文件，未执行任何 DDL/DML/回填/迁移/同步** |
| 数据库范围 | 仅本机隔离 PG `127.0.0.1:55437`（trust，`D:\PostgreSQL\17\bin\psql.exe`）；未连接腾讯云或任何生产库；仅执行 `SELECT` / `pg_catalog` / `information_schema` 只读查询 |
| 报告日期 | 2027-01-01（Asia/Shanghai） |

> 边界声明：本报告不自行裁定哪张表是"唯一权威隐患主表"，不建议删除任何旧表，不建议在生产执行回填或结构切换。所有结论按 **已证实事实 / 技术建议 / 待业务负责人决策(D-x) / 待 DBA/运维确认** 四类标注。

---

## 1. 执行摘要（结论先行）

1. **代码库内同时存在三代隐患相关结构，彼此用不同字段族和状态词表：**
   - **A 代 · 正式隐患台账 `public.hazards`**：R04/Sprint-10 之后由正式迁移链与 `hazardService.js` 维护，是 PC `/api/hazards`、移动端 `/api/mobile/v1/hazard/*`、告警中心、总览/看板统计的读写对象。
   - **B 代 · 检查中心隐患链 `public.hazard_record` + `rectification_task` + `rectification_action` + `review_record`**：来自 Sprint5.4 v64/v65/v66 历史扩展 SQL，由 `inspectionCenterService.js` 与 `hazardRectificationService.js` 读写，挂在 `/api/hse/employee/hazard-records/*` 与 `/api/hse/hazard-rectification/*`。
   - **C 代 · 更早的工作流台账 `hse_rectifications` / `hse_reviews` / `hse_tasks`**：用于历史链路聚合与部分统计趋势，独立于 A、B 两代。
2. **A、B 两代之间没有声明式数据库外键。** 代码层仅通过 `hazards.hazard_source = 'inspection_record:<id>'` 持久标记建立软关联；pending-approval 的 `hazard_record_id / inspection_record_id` 列与唯一索引在隔离库中已出现，但对应 SQL **状态为 EXTERNAL_APPROVAL_REQUIRED，未进入正式迁移链**。
3. **本机隔离 PG 全部可访问合成库中，B 代四张表（`hazard_record / rectification_task / rectification_action / review_record`）记录数均为 0；** 有数据的仅为 A 代 `hazards`（共 4 个库、合计 8 行）。因 B 代无数据，A→B 关联完整性、孤儿、重复、无法映射等指标在合成库上 **不可用真实数据评估**，只能给出结构级判断。
4. **核心隐患统计域（总览/看板/部门排名/趋势）当前只查 `hazards`（A 代）；** 但考核画像、驾驶舱、考核分析等模块把 `hazard_record`（B 代）当作"检查/巡查记录"计数。两套口径目前在不同报表出现，**尚未发现同一个端点在同一指标内 UNION/混用 A、B 两代隐患记录**，但跨报表口径不一致的风险已存在（详见第 6 节）。
5. 本报告给出 **D-1 ~ D-6** 待业务决策项与 **O-1 ~ O-5** 待 DBA/运维确认项；在业务负责人与 DBA 形成书面结论前，**不应对旧表做删除、改名、回填或权威关系改写**。

---

## 2. 结构清单（DDL / 主键 / 外键 / 索引 / 迁移来源）

### 2.1 迁移来源分类口径

| 类别 | 定义 | 在本仓库的位置 |
|---|---|---|
| **正式迁移链** | 由 `server/db/migrations/run-migrations.cjs` 按版本号顺序执行、写入 `schema_migrations` 账本、带 SHA256 校验的 SQL（`001`–`014`） | `server/db/migrations/001…014_*.sql` |
| **历史扩展 SQL** | Sprint5.4 前后由应用初始化脚本/本地 bootstrap 手工或脚本执行、不在 `run-migrations.cjs` 账本内的增量 SQL | `server/sql/hse_employee_master_v59…v68_extension.sql`、`server/sql/hse_core_v1_migration.sql`、`server/sql/hse_workflow_v43_migration.sql`、`sql/unified_schema.sql`、`scripts/import_schema.sql` 等 |
| **pending-approval SQL** | 文件头明确标注 `EXTERNAL_APPROVAL_REQUIRED`、未执行、禁止 AI 在生产执行的待审批 DDL/回填 | `server/sql/pending-approval/*.sql` |

> 关键事实：`run-migrations.cjs` 的 `listMigrationFiles()` 只扫描 `server/db/migrations/` 目录下 `^\d{3}_[a-z0-9_]+\.sql`（`run-migrations.cjs:68-77`）；`hazard_record`、`rectification_task`、`rectification_action`、`review_record` 的建表 SQL **不在正式迁移链内**。本地 bootstrap 另在 `server/scripts/local-test-bootstrap.ps1:151-160` 顺序执行 v59–v68 扩展脚本，属于隔离环境初始化路径，不等同于生产迁移链。

### 2.2 A 代：`public.hazards`（正式隐患台账）

**主键**：`id bigserial PRIMARY KEY`。

**基础列 DDL 来源（三处并存，互为历史副本）：**

| 文件:行号 | 性质 | 说明 |
|---|---|---|
| `sql/unified_schema.sql:374-396` | 历史扩展/统一初始化 schema | 基础列：`id,no,hazard_date,township,category,level,description,location,measure,deadline,checker,responsible_dept,fixer,fix_date,status,verify_user,verify_date,remark,created_at,updated_at,is_deleted` |
| `scripts/import_schema.sql:350-372` | 历史导入 schema | 与 unified 同构的导入期副本 |
| `server/db/migrations/010_r04_mobile_v1_operations.sql:29-51` | **正式迁移链 010** | 仅当 `to_regclass('public.hazards') IS NULL` 才建表；已存在（历史旧表）则原样保留、不登记来源账本（`010:25-54`） |

**010 追加的移动端/闭环列（正式迁移链）：** `010:118-137`（`client_request_id,source,submitter_user_id,submitter_employee_id,submitter_name,submitter_dept,assigned_to_employee_id,assigned_by_employee_id,assign_note,assigned_at,rectify_note,rectify_photos,rectified_at,review_note,review_result,reviewer_employee_id,reviewed_at,patrol_record_id,ai_fill,deleted_at`）。

**012 运行期补齐列（正式迁移链）：**
- `012_runtime_module_tables.sql:99-103`：`related_risk_id, risk_level, sync_revision`；
- `012_runtime_module_tables.sql:369-387`：`finder_id,responsible_id,corrector_id,hazard_type,grid_id,rectification,reviewer_id,rectify_date,review_date,deadline_days,responsible_dept_id,hazard_source,hazard_category,hazard_level,post_name,area,related_risk_ids,deadline_date,actual_rectify_date`。

**010 索引（正式迁移链，定义核验后登记 `migration_010_created_objects` 账本）：**
- `ux_hazards_client_request_id`（唯一，部分索引，`010:254-255`）；
- `idx_hazards_township`、`idx_hazards_submitter`、`idx_hazards_assignee`（`010:256-261`）。

**012 索引（正式迁移链）：** `idx_hazards_hazard_type / responsible_id / grid_id / risk_level / responsible_dept_id`（`012:388-392`）。
**unified 历史索引：** `idx_haz_no/date/township/status/level/deadline/fixdate/deleted`（`unified_schema.sql:414-421`）。

**外键（历史扩展 SQL）：**
- `fk_hazards_checker_id → employee(id) ON DELETE SET NULL`；
- `fk_hazards_fixer_id → employee(id) ON DELETE SET NULL`；
- 来源 `server/sql/hse_employee_master_v68_extension.sql:95-104`（含四级容错回填 `v68:175-189` 起）。
- 除上述两个人员外键外，`hazards` 对 `hazard_record`、`rectification_task`、`inspection_record`、`risk_sources` 等**均无声明式 FK**。

**关联/历史扩展表（A 代侧）：**
| 表 | 用途 | 来源 文件:行号 |
|---|---|---|
| `hazard_attachments` | 隐患附件（`hazard_id` 逻辑外键，无 FK 约束） | `012:12-27`；运行期 `hazardService.js:105` |
| `hazard_versions` | 隐患版本履历（`hazard_id` 逻辑外键） | `012:29-38`；运行期 `hazardService.js:125` |
| `risk_hazard_links` | 风险点—隐患多对多关联（`risk_id,hazard_id`，唯一联合索引） | `012:73-83` |
| `risk_sources`（隐患反向联动列） | `last_hazard_check_date,hazard_count,responsible_dept,responsible_person,responsible_person_id,…` | `012:85-98` |

### 2.3 B 代：`public.hazard_record`（检查中心隐患记录）

**主键**：`id bigserial PRIMARY KEY`。
**建表来源（历史扩展 SQL，不在正式迁移链）：** `server/sql/hse_employee_master_v64_extension.sql:269-302`。
**核心列：** `hazard_code, task_id, record_id, employee_id, department_id, position_id, hazard_level, hazard_category, hazard_type, description, location, photos, evidence, root_cause, ai_root_cause_analysis, ai_suggestion, ai_confidence, responsible_id, corrective_actions, deadline_date, actual_completion_date, status, review_status, review_comment, reviewer_id, review_date, is_closed, is_deleted, created_by, created_at, updated_at`（`v64:269-302`）。

**追加列：**
- v65（`hse_employee_master_v65_extension.sql:20-50`）：`source_type, source_id, confirmed_by, confirmed_at`；
- v66（`hse_employee_master_v66_extension.sql:20-101`）：`ai_suggestions, ai_risk_hint, report_date, reported_by, hazard_level, hazard_type, location, hazard_title, hazard_description, hazard_code`。

**索引：** `uk_hazard_record_code`（唯一，部分）、`idx_hazard_record_task/record/employee/department/position/responsible/status/review_status/deadline/closed`（`v64:305-342`）；v65 `idx_hazard_record_source_type/source_id/confirmed_by`（`v65:56-63`）。

**外键：无。** 全仓库未发现 `hazard_record` 对 `inspection_task / inspection_record / employee / department / position` 的 `REFERENCES` 约束；`task_id, record_id, employee_id, responsible_id, reviewer_id` 均为**逻辑关联**（代码层 LEFT JOIN）。

**关联表：** `inspection_record`（`v64` 内，`hazard_record_id` 列回指隐患，索引 `idx_inspection_record_hazard_id`，`v64:240-241`）；`inspection_plan / inspection_task / inspection_checklist_template / inspection_checklist_item`（`v64:16-120`、`v65:93-180`）。

### 2.4 B 代：`rectification_task / rectification_action / review_record`

| 表 | 主键 | 逻辑外键（无 FK 约束） | DDL 来源 文件:行号 |
|---|---|---|---|
| `rectification_task` | `id bigserial PK` | `hazard_id → hazard_record.id`；`responsible_id → employee.id`；`department_id` | `hse_employee_master_v66_extension.sql:121-138` |
| `rectification_action` | `id bigserial PK` | `task_id → rectification_task.id`；`responsible_id → employee.id` | `hse_employee_master_v66_extension.sql:179-198` |
| `review_record` | `id bigserial PK` | `hazard_id → hazard_record.id`；`task_id → rectification_task.id`；`reviewer_id → employee.id`；`recurrence_hazard_id` 自指 | `hse_employee_master_v66_extension.sql:235-251` |

**索引：**
- `rectification_task`：`uk_rectification_task_code`（唯一）、`idx_rectification_task_hazard/responsible/status/deadline/department`（`v66:141-157`）；
- `rectification_action`：`idx_rectification_action_task/responsible/status/action_code`（`v66:201-211`）；
- `review_record`：`uk_review_record_code`（唯一）、`idx_review_record_hazard/task/reviewer/result`（`v66:254-267`）。

**状态词表（B 代，与 A 代不同）：**
- `hazard_record.status`：`open / in_progress / pending_review / closed / rejected`（`v64:367`）；服务运行中另使用 `confirmed / processing / closed`（见 `hazardRectificationService.js:76,189,237,453`）；
- `rectification_task.status`：`pending / processing / completed / cancelled`（`v66:169`）；
- `rectification_action.status`：`pending / in_progress / completed / cancelled`（`v66:226`）。

### 2.5 C 代：历史工作流台账（第三套隐患/整改/复查口径）

| 表 | 用途 | DDL 来源 文件:行号 |
|---|---|---|
| `hse_rectifications` | 历史整改台账，`hazard_id` 逻辑回指隐患；被 `hse-chain.js:164-171` 与统计趋势读取 | `server/sql/hse_core_v1_migration.sql:149`；测试副本 `server/test/migrate-full.js:119` |
| `hse_reviews` | 历史复查台账，`rectification_id` 逻辑回指整改 | `hse_core_v1_migration.sql:179`；`server/test/migrate-full.js:142` |
| `hse_tasks` | 历史任务台账，被 `hse-statistics.js:145-158`、`statisticsTrustService.js:799` 读取 | `server/sql/hse_workflow_v43_migration.sql:46`；测试副本 `server/test/migrate-workflow.js:40` |

### 2.6 pending-approval（待审批，未进入正式链）

**`server/sql/pending-approval/20261204_hazard_inspection_link.sql`**（文件头标注 `EXTERNAL_APPROVAL_REQUIRED —— 本文件未执行，禁止由 AI 直接在生产执行`，`:4`）：
- 给 `hazards` 增列 `hazard_record_id BIGINT`、`inspection_record_id BIGINT`（`:15-17`）；
- 索引 `idx_hazards_hazard_record_id`、`idx_hazards_inspection_record_id`（`:22-28`）；
- 唯一部分索引 `uq_hazards_hazard_record_alive`，同一检查隐患只关联一条未删除正式隐患（`:31-33`）；
- 由 `hazard_source ~ '^inspection_record:[0-9]+$'` 回填 `inspection_record_id`（`:36-39`）；
- 回滚语句另列于 `:45-50`，不删除 `hazard_source` 标记。

> 事实核对：隔离库中 `test_hse_r03_impl_01`、`test_r3_legacy_upgrade_01`、`test_r4_legacy_upgrade_01`、`test_rg2_legacy_upgrade_01` 的 `hazards` 已出现 `hazard_record_id / inspection_record_id` 列及上述三个索引（见第 4 节实测），说明该 DDL 已在部分隔离/升级模板库执行；但其回填语句产出的关联列在这些库中均为 NULL。

---

## 3. 后端读写链路与调用链

### 3.1 A 代链路（`hazards` 主台账）

| 层 | 文件:行号 | 读写要点 |
|---|---|---|
| 路由 | `server/routes/hazards.js:7` → `routes/hazards/main.js` | 挂载前缀 `app.js:449` `/api/hazards` |
| 控制器 | `server/controllers/hazardController.js` | 薄 controller，下沉 service |
| Service | `server/services/hazardService.js` | 列表/详情/创建/更新/软删除/状态机/附件/履历均读写 `hazards`：列表 `:599`、计数 `:587,644-648`、统计 `:659-707`、详情 `:827`、插入 `:972`、幂等查重 `:979`、状态流转 `:1115,1216,1229,1302,1315,1440,1470,1550,1575`、软删除 `:1167`；附件 `hazard_attachments` `:1756,1846,1867,1886,1927,1933`；履历 `hazard_versions` `:1368,1854,1940,1965` |
| 状态词表 | `server/services/hazardStatusVocab.js`；`hazardService.js` 内 `HAZARD_STATUS` | A 代四态：`discovered → processing → pending_review → closed`（`dashboard.js:662-665` 注释同述） |
| 范围收敛 | `server/services/hazardScope.js` | 受限角色组织范围解析，供隐患清单/详情/告警复用 |
| 告警中心 | `server/routes/alerts.js:78-142,188-216,255-291,338-359,406-439,469-481` | 列表/统计/趋势/导出/详情均查 `hazards`；处置走 `hazardService` 状态机，**禁止直写 `hazards.status`**（`:514-518`） |
| 移动端 V1 | `server/routes/mobileV1Legacy.js:50-58`；`server/services/mobileV1OpsService.js:464,521,567,633,637,648,655,673,679,681` | 小程序/H5 隐患 list/detail/submit/assign/rectify/review/todos 全部直写 `public.hazards` |
| 历史 demo | `server/routes/demo-data.js:271,565` | demo 数据写入 `hazards`（带 `is_demo` 标识列，`:42`） |
| 待办 | `server/routes/todos.js:102`、`todo-plans.js:19` | 待办清单引用 `hazards` |
| 附件路由 | `server/routes/files.js:55-65,362,530` | 隐患附件子目录 `hazards` |
| 事件同步 | `server/routes/hse-chain.js:164-171` | `source_table='hazards'` 时回查 C 代 `hse_rectifications` |

### 3.2 B 代链路（`hazard_record` + 整改闭环）

| 层 | 文件:行号 | 读写要点 |
|---|---|---|
| 检查中心路由 | `server/routes/hse-employee/inspection-center.js:181-209,221-233` | `/hazard-records` 系列（list/stats/open/overdue/task/responsible/detail）+ `/formal-hazard` 桥接查询；挂载前缀 `app.js:539` `/api/hse/employee` |
| 检查中心 Service | `server/services/inspectionCenterService.js:427-475,534-546` | `inspection_record` LEFT JOIN `hazard_record` 校验悬挂；隐患记录创建并回写 `inspection_record.hazard_record_id` |
| 整改闭环路由 | `server/routes/hse-hazard-rectification.js:8` → `routes/hse-hazard-rectification/main.js:20-49` | 挂载前缀 `app.js:544` `/api/hse/hazard-rectification`；端点：confirm / tasks / actions / reviews / stats / responsible / ai-suggestions |
| 整改闭环 Controller | `server/controllers/hazardRectificationController.js` | 薄 controller |
| 整改闭环 Service | `server/services/hazardRectificationService.js:76,116,124,143,155,174,181,189,226,233,237,256,280,300,315,321,355,364,390,397,413,432,444,453,456,462,464,473,504,517-521,535,546,556,574,583,612,618,642` | 读 `hazard_record / rectification_task / rectification_action / review_record`；确认、建任务、措施、复查事务联动改 `hazard_record.status` |

### 3.3 A↔B 桥接链路

| 文件:行号 | 机制 |
|---|---|
| `server/services/inspectionHazardBridgeService.js:1-16` | 设计边界说明：正式隐患由 `hazardService.create` 建为 `discovered`；检查侧 `hazard_record` 不改写状态机；关联优先用迁移列，未迁移时用 `hazard_source` 持久标记 |
| `inspectionHazardBridgeService.js:29-42` | 只读探测 `hazards.hazard_record_id / inspection_record_id` 是否已迁移（每进程缓存） |
| `:207-219` | 按 `hazard_source = 'inspection_record:<id>'` 查重 |
| `:250` | 回传 `linkMode: 'columns' | 'hazard_source_marker'` |
| `:359-365` | 读取单条隐患 `hazard_source` 并解析来源 |
| `inspection-center.js:211-233` | `/formal-hazard` 端点委托该桥接服务 |

### 3.4 统计 / 报表 / 画像 / 驾驶舱涉及的隐患表

| 模块 | 文件:行号 | 使用的隐患表 |
|---|---|---|
| 总览统计（可信域） | `server/services/statisticsTrustService.js:62,102,111,168,198,226,240,286,415,534` | 隐患域固定映射到 `hazards`（`DOMAIN_TABLES.hazards='hazards'`）；趋势中整改台账另用 C 代 `hse_rectifications`（`:716`）、任务用 `hse_tasks`（`:799`） |
| `/api/hse/statistics/overview` | `server/routes/hse-statistics.js:115-141` | 隐患数取自 `statisticsTrust.getDomainStatistics('hazards', …)`；整改块另查 `hse_tasks` |
| 旧看板 dashboard | `server/routes/dashboard.js:84-85,200,212,386,493-496,619,625` | 隐患总数/已整改均查 `hazards` |
| 总览页 | `server/routes/overview.js:83,161,178,180` | 查 `hazards`（`hazard_level` 分组） |
| BI 排名/地图 | `server/routes/bi.js:10-11` | 隐患维度声明为 `hazards` |
| 考核画像（个人） | `server/services/assessmentService.js:325,756,989,1285` | LEFT JOIN `hazard_record`（B 代）作为检查/隐患计数 |
| 考核分析 | `server/services/hseAssessmentAnalysisService.js:266,497` | LEFT JOIN `hazard_record` |
| 员工风险画像 | `server/services/hseRiskProfileService.js:97,170,241` | 读 `hazard_record` |
| 经营驾驶舱 | `server/services/executiveCockpitService.js:218,649,924,958,994` | 读 `hazard_record`（部分 SQL 引用 `inspector_id / discover_date` 列，见第 7 节待确认项） |
| AI 分析 | `server/routes/ai.js:94,268`；`analysisDataAdapter.js:45` | 数据源 `hazards` |

### 3.5 前端读写位置

| 端 | 文件:行号 | 调用后端 |
|---|---|---|
| PC Vben · 隐患 API | `安全看板vben/apps/web-naive/src/api/hse/hazard.ts:171-284` | `/hazards`（list/stats/detail/create/update/delete/export/attachments/versions/related-risk/rectify/submit-review） |
| PC Vben · 隐患视图 | `安全看板vben/apps/web-naive/src/views/hazards/`（含 `__tests__/ac-integration-contract.spec.ts:80`，契约断言不得指向 `hazard-rectification / hazard-records / inspection-center`） | 对接 A 代 `/api/hazards` |
| PC Vben · 检查中心 | `安全看板vben/apps/web-naive/src/api/hse/inspectionCenter.ts:417,439,446,452,462,470,478,486`；`views/inspection/tasks/detail.vue:9,772` | `/hse/employee/hazard-records/*`（B 代）+ formal-hazard 桥接 |
| PC Vben · 整改/复核旧页 | `views/mobile/grid/rectify.vue`、`views/mw/violation/rectify.vue`、`views/mw/rectify.vue` | 三违/网格整改，非隐患主台账 |
| 小程序 | `miniprogram/miniprogram/pages/hazard/{list,form,detail,assign,todos,rectify,review}/*`；`pages/hazard/todos/todos.ts:63` | `/api/mobile/v1/hazard/*`（→ `mobileV1OpsService` → `hazards`） |
| 旧 H5（Cloudflare） | `grid-mobile-cloudflare/worker/` 及 `docs/`；测试引用 `/api/mobile/hazard/submit`、`/ai-fill`（如 `worker/test/cf-auth-security.test.mjs:42`、`cfwps103-ai-fill.test.mjs:26`） | 旧版移动隐患入口；该目录历史上同时存在飞书副本链路，需与正式 Express/PG 链路区分 |

---

## 4. 本机隔离 PG 实测结果（只读）

### 4.1 访问约束与库清单

- 连接：`psql -h 127.0.0.1 -p 55437 -U postgres -d <db>`，trust；`psql` 路径 `D:\PostgreSQL\17\bin\psql.exe` 存在。
- 仅连接本机隔离实例；未使用任何 `.env` 生产域名，未连接腾讯云。
- 实测方式：`to_regclass` / `information_schema.columns` / `pg_constraint` / `pg_indexes` / `COUNT(*)`，全部为只读 SELECT。
- `pg_database` 中本机非模板库共 **约 102 个**（含 `test_*` 合成库）。任务点名的 `test_r3_template_01`、`test_bif_01_hazard_e2e_v2` 均存在；另核对 `test_hse_business_integration_02`。

### 4.2 点名库表存在性与记录数（`COUNT(*)` 实测）

| 数据库 | hazards | hazard_record | rectification_task | rectification_action | review_record | inspection_record | hazard_attachments | hazard_versions |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `test_r3_template_01` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `test_bif_01_hazard_e2e_v2` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `test_hse_business_integration_02` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

> 上述 8 张表在这 3 个库中**均存在**（`to_regclass` 非空），但全部为空表。

### 4.3 全量合成库扫描（非零记录）

对全部非模板库执行 `hazards`、`hazard_record` 计数扫描，仅以下库含非零 `hazards`；`hazard_record` 在所有可访问库均为 0：

| 数据库 | hazards | hazard_record |
|---|---:|---:|
| `test_hse_r03_impl_01` | 5 | 0 |
| `test_r3_legacy_upgrade_01` | 1 | 0 |
| `test_r4_legacy_upgrade_01` | 1 | 0 |
| `test_rg2_legacy_upgrade_01` | 1 | 0 |

其余可访问库 `hazards`、`hazard_record` 均为 0。B 代 `rectification_task / rectification_action / review_record` 在全部可访问库计数为 0。

### 4.4 完整性 / 孤儿 / 重复 / 无法映射（基于上述非零库）

| 检查项 | 实测结果（`test_hse_r03_impl_01`，5 行 hazards；`employee` 20 行） | 说明 |
|---|---:|---|
| `hazards.checker_id` 悬挂（引用不存在 employee） | 0 | `checker_id IS NOT NULL AND NOT EXISTS(employee)` |
| `hazards.fixer_id` 悬挂（引用不存在 employee） | 0 | `fixer_id IS NOT NULL AND NOT EXISTS(employee)` |
| `client_request_id` 重复 | 0 | 非空组无 COUNT>1 |
| `hazard_record_id` 已回填 | 0（5 行均为 NULL） | 无 `hazard_record` 可映射 |
| `inspection_record_id` 已回填 | 0（5 行均为 NULL） | `hazard_source` 亦为空，未产生 `inspection_record:<id>` 标记 |
| B 代关联完整性 | **不可评估** | `hazard_record / rectification_task / rectification_action / review_record` 均为空，无法校验 `rectification_task.hazard_id`、`rectification_action.task_id`、`review_record.hazard_id/task_id` 的悬挂情况 |
| 两套结构重复隐患 | **不可评估** | A、B 两代均无交集数据，无法判断是否存在同一隐患在两代各落一行 |

**外键约束实测（非零库）：** `hazards` 存在 `fk_hazards_checker_id`、`fk_hazards_fixer_id → employee(id) ON DELETE SET NULL`；`hazard_record / rectification_task / rectification_action / review_record` **未发现任何 `contype='f'` 外键约束**。

**pending-approval DDL 落地情况（隔离库）：** `test_hse_r03_impl_01` 及三个 `*_legacy_upgrade_01` 库的 `hazards` 已含 `hazard_record_id / inspection_record_id` 列与索引 `idx_hazards_hazard_record_id`、`idx_hazards_inspection_record_id`、`uq_hazards_hazard_record_alive`；但关联列值均为 NULL。

> 重要限制：以上计数来自隔离合成库，**不能代表生产或任何真实业务库的数据分布**；生产侧孤儿/重复/映射缺口只能在取得书面授权后，于隔离环境对生产备份只读复核。

---

## 5. 统计报表是否混用两套数据

**已证实事实：**
1. 核心隐患数量/率类指标（总览、看板、部门/乡镇排名、隐患趋势）统一从 A 代 `hazards` 取值（`statisticsTrustService.js:102,415,534`、`dashboard.js:84-85`、`overview.js:83,178`）。
2. 考核画像、考核分析、员工风险画像、经营驾驶舱等模块从 B 代 `hazard_record` 取值作为检查/隐患类计数（`assessmentService.js:325`、`hseAssessmentAnalysisService.js:266`、`hseRiskProfileService.js:97`、`executiveCockpitService.js:218,958`）。
3. 未发现同一统计端点在同一指标内对 `hazards` 与 `hazard_record` 做 UNION/JOIN 合并；C 代 `hse_rectifications / hse_tasks` 仅用于整改台账与任务趋势，不与 A 代隐患台账合并出"隐患数"。
4. **口径风险（事实描述）：** 不同报表的"隐患/检查"基数来自不同表，若两代数据不同步，会出现"隐患台账总数"与"个人/部门隐患次数"对不上；当前合成库 B 代全空，**无法用真实数据量化该偏差**。

**未决观察：**
- `executiveCockpitService.js:218,994` 使用 `hazard_record.inspector_id`，`:994` 使用 `discover_date`；这两列未在 v64/v65/v66 DDL 中出现（B 代 DDL 为 `employee_id`、`report_date`）。该查询在缺列环境是否走列探测/兜底，需在对应服务逐条复核（见 O-3）。
- `assessmentService.js:1299` 的 `dataSources` 把 `hazard_record` 标注为"网格长巡查记录"，说明 B 代在部分画像里被当作**巡查记录**而非隐患台账，语义与 A 代不同。

---

## 6. 旧数据保留 / 关联 / 回填 / 切换：技术方案选项（均为建议，未决）

> 以下为可选技术路线与影响面分析；**是否采纳、以哪张表为权威、是否回填生产数据，均属待业务决策，本审计不代为决定。**

### 6.1 保留策略选项

| 选项 | 内容 | 优点 | 代价 / 风险 |
|---|---|---|---|
| R-1 双表并存、只读桥接（现状延续） | A 代 `hazards` 为业务台账；B 代 `hazard_record` 作为检查侧留痕；维持 `hazard_source` 标记桥接 | 改动最小，不触碰历史数据；两端页面互不破坏 | 口径长期双轨；报表需显式标注数据源；桥接标记是软关联，无 FK 兜底 |
| R-2 A 代权威、B 代只读归档 | 新隐患一律写 `hazards`；`hazard_record` 仅保留历史检查留痕，不再开放新写入 | 收敛写入路径；移动端/PC 口径统一 | 需要 B 代页面/接口的读写收口方案；历史 B 代记录需明确是否回填到 A 代 |
| R-3 全量模型对齐后再切换 | 先补齐两代字段/状态词表映射，再定权威与切换 | 数据语义最清晰 | 周期最长；切换前必须完成映射与对账 |

### 6.2 关联方案选项

| 选项 | 内容 | 影响面 |
|---|---|---|
| L-1 维持 `hazard_source='inspection_record:<id>'` 软标记 | 不新增列；桥接服务按标记解析（`inspectionHazardBridgeService.js:207-219,359-365`） | 零 DDL；但标记为文本，不可被 FK/唯一约束校验，易出现重复或悬挂 |
| L-2 启用 pending-approval 关联列 | 执行 `20261204_hazard_inspection_link.sql` 的列、索引与唯一部分索引，回填 `inspection_record_id` | 可建唯一防重；**前提：业务审批 + DBA 确认生产库无列冲突**；回填仅解析既有标记，无法解析的保持 NULL |
| L-3 建立声明式外键 | 在 A↔B 关联列上加 FK 约束（需先清洗悬挂数据） | 数据库级一致性兜底；历史脏数据可能阻断约束创建，需先对账 |

### 6.3 回填方案选项（仅描述，禁止在本任务执行）

- B-1 **不回填**：B 代历史记录保留原表原样，A 代只承载新数据；报表按时间分段标注来源。
- B-2 **单向回填到 A 代**：将 B 代 `hazard_record` 中未映射的历史记录按字段映射补入 `hazards`，并在桥接列留存来源 ID；需人工复核字段映射（状态词表、等级词表、人员/部门）。
- B-3 **双向对账快照**：生成两代计数、状态分布、人员/部门分布对账报表，差异逐笔挂账，不做自动合并。

### 6.4 切换影响面清单（任何权威/回填动作前必须逐项评估）

- **页面**：PC `/api/hazards` 隐患页、检查中心 `/hazard-records`、小程序/H5 `/hazard/*`；旧 H5 Cloudflare 页。
- **接口**：A 代路由 `/api/hazards`、B 代 `/api/hse/employee/hazard-records/*`、`/api/hse/hazard-rectification/*`、移动端 `/api/mobile/v1/hazard/*`；整改闭环 tasks/actions/reviews。
- **统计**：总览/看板/BI/考核画像/驾驶舱/风险画像的数据来源与口径标注；C 代 `hse_rectifications/hse_tasks` 趋势是否一并收口。
- **审计与同步**：`sys_operation_log`、`hazard_versions`、`sys_operation_log` 记录链；Outbox 同步 `sync_revision`（`012:103`）、飞书只读副本；附件元数据与 `hazard_attachments` 关联。
- **权限**：隐患清单/详情/告警的组织范围收敛（`hazardScope`）；B 代闭环的 `requireRole/requirePermission`。
- **一致性**：并发防重（client_request_id 唯一索引、桥接 advisory lock）、状态机闭环、人员外键悬挂。

---

## 7. 分类清单

### 7.1 已证实事实（代码/目录/只读查询可复核）

- F-1 正式迁移链仅含 `server/db/migrations/001…014`；`hazard_record / rectification_task / rectification_action / review_record` 建表 SQL 不在链内（`run-migrations.cjs:68-77`）。
- F-2 `hazards` 同时被正式迁移链（010、012）与历史 schema（unified、import_schema）定义；正式链对已存在旧表只补列/索引，不重建（`010:25-54`）。
- F-3 A、B 两代之间无数据库外键；B 代四张表对 employee/任务/隐患也均无 FK 约束（第 2.3、2.4 节，第 4.4 节实测）。
- F-4 本机隔离 PG 全部可访问合成库中，B 代四张表记录数为 0；非零隐患数据仅存在于 A 代 `hazards`（4 库合计 8 行，第 4.3 节）。
- F-5 点名三库 `test_r3_template_01 / test_bif_01_hazard_e2e_v2 / test_hse_business_integration_02` 八张表均存在但全空（第 4.2 节）。
- F-6 核心隐患统计取自 `hazards`；画像/驾驶舱另读 `hazard_record`；未发现同一指标内 UNION 两代（第 5 节）。
- F-7 pending-approval 关联 SQL 在文件头标注未审批、禁止 AI 直接执行（`20261204_hazard_inspection_link.sql:4`）；其列与唯一索引已出现在部分隔离库，但关联列值为 NULL（第 2.6、4.4 节）。
- F-8 移动端隐患全流程（小程序/H5）经 `mobileV1OpsService` 直写 `public.hazards`（`mobileV1Legacy.js:50-58`、`mobileV1OpsService.js:464-681`）。

### 7.2 技术建议（待采纳，非已决事项）

- S-1 短期维持现状双轨（R-1），但在隐患相关报表上显式标注数据来源表，避免跨报表口径被误读为同一基数。
- S-2 在业务确认权威表前，不新增跨两代的自动合并写入；桥接继续走 `hazard_source` 或已审批的关联列，不绕过 `hazardService` 状态机直改状态。
- S-3 任何回填/切换前，先在隔离环境对生产备份做只读对账（两代计数、状态/等级分布、人员/部门映射、悬挂与重复），形成差异清单后再决策。
- S-4 若后续要加 FK，先清洗悬挂引用，再按关闭期顺序创建约束；避免在有脏数据时直接 ADD CONSTRAINT 失败或锁表。
- S-5 统一隐患状态/等级词表的字段映射文档（A 代 `discovered/processing/pending_review/closed` ↔ B 代 `open/in_progress/pending_review/closed/rejected`、`confirmed/processing/closed`），作为后续对齐基线。

### 7.3 待业务负责人决策（D-x）

- **D-1 权威隐患台账**：是否以 `hazards` 作为唯一隐患主台账，`hazard_record` 仅作检查留痕归档？（影响页面、接口、统计、权限、同步范围）
- **D-2 B 代历史数据去留**：`hazard_record / rectification_task / rectification_action / review_record` 中历史记录是保留原表只读、回填到 A 代、还是归档后下线？（本审计未认定任何旧表可删除）
- **D-3 桥接关联方式**：继续文本标记 `hazard_source`，还是启用 pending-approval 关联列与唯一防重索引？
- **D-4 统计口径**：考核画像/驾驶舱中的"隐患/检查次数"是否改按 `hazards` 口径，还是保留 `hazard_record` 作为检查记录口径并在报表分列？
- **D-5 整改台账归属**：C 代 `hse_rectifications / hse_tasks` 与 B 代 `rectification_task` 的职责边界与历史数据如何衔接？
- **D-6 移动端/旧 H5 收口**：旧 Cloudflare H5 隐患入口何时随正式 Express/PG 链路收口，避免双写或副本链路残留。

### 7.4 待 DBA / 运维确认（O-x）

- **O-1** 生产（及预发）实际存在哪些隐患相关表、列、索引、外键，与仓库 DDL 是否存在漂移；需在授权后对生产备份只读核对。
- **O-2** pending-approval 关联列/唯一索引在目标环境是否已部分存在；若执行 `20261204_hazard_inspection_link.sql` 是否有列名/索引冲突或回填阻塞。
- **O-3** `executiveCockpitService.js` 使用的 `hazard_record.inspector_id / discover_date` 在目标库是否存在；缺列时服务的列探测/兜底行为是否成立（代码中 B 代 DDL 未见该两列）。
- **O-4** 历史扩展 SQL（v59–v68、hse_core_v1、hse_workflow_v43）在生产/预发的实际执行顺序与记录，哪些列/约束是历史遗留、哪些由正式迁移链创建。
- **O-5** Outbox/飞书只读副本对隐患记录的同步范围（`sync_revision`、`source_table='hazards'`），以及 B 代记录当前是否进入同步链路。

---

## 8. 局限与不可评估项

1. 本审计未连接生产库，生产数据规模、孤儿/重复/映射缺口、表结构漂移均**未在真实环境验证**，不得据本报告直接宣布生产 READY 或执行迁移。
2. 合成库 B 代全空，A→B 关联完整性、跨代重复隐患、悬挂外键类指标在当前环境**不可评估**。
3. 报告仅覆盖代码库内可见的隐患相关表与链路；AI 辅助、规则引擎、飞书副本侧的衍生字段未逐表展开。
4. 所有"方案选项"为技术路径分析，不构成已批准的实施计划；回填、删表、改权威关系必须分别经过业务决策与 DBA 确认后，在受控隔离/发布窗口执行。

## 9. 证据索引（关键文件:行号）

- 正式迁移链执行器：`server/db/migrations/run-migrations.cjs:68-77`
- A 代 hazards 建表/列/索引：`server/db/migrations/010_r04_mobile_v1_operations.sql:29-54,118-137,254-261`；`server/db/migrations/012_runtime_module_tables.sql:12-38,73-83,99-103,369-392`
- A 代历史 schema：`sql/unified_schema.sql:374-421,897-903`；`scripts/import_schema.sql:350-397`
- B 代 hazard_record：`server/sql/hse_employee_master_v64_extension.sql:269-345`；`v65:20-63`；`v66:20-101`
- B 代闭环：`server/sql/hse_employee_master_v66_extension.sql:121-157,179-211,235-267`
- A 代人员 FK：`server/sql/hse_employee_master_v68_extension.sql:95-104`
- C 代台账：`server/sql/hse_core_v1_migration.sql:149,179`；`server/sql/hse_workflow_v43_migration.sql:46`
- pending-approval：`server/sql/pending-approval/20261204_hazard_inspection_link.sql:15-39,45-50`
- A 代服务：`server/services/hazardService.js:587,599,644-707,827,972,1115,1167,1216,1368,1756`
- B 代服务：`server/services/hazardRectificationService.js:76,116,181,226,321,390,444,517-521`；`server/services/inspectionCenterService.js:427-475,534-546`
- 桥接：`server/services/inspectionHazardBridgeService.js:1-16,29-42,207-219,250,359-365`
- 统计：`server/services/statisticsTrustService.js:62,102,286,415,534,716,799`；`server/routes/hse-statistics.js:115-141`；`server/routes/dashboard.js:84-85,493-496`；`server/routes/overview.js:83,178`
- 画像/驾驶舱 B 代读取：`assessmentService.js:325,1285`；`hseAssessmentAnalysisService.js:266`；`hseRiskProfileService.js:97,170`；`executiveCockpitService.js:218,958,994`
- 移动端：`server/routes/mobileV1Legacy.js:50-58`；`server/services/mobileV1OpsService.js:464,567,637,655,679`
- 前端：`安全看板vben/apps/web-naive/src/api/hse/hazard.ts:171-284`；`src/api/hse/inspectionCenter.ts:417-486`；`miniprogram/miniprogram/pages/hazard/`
- 路由挂载：`server/app.js:449,539,544`
