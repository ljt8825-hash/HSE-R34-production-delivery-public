# HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 — Task E：PC 首页安全总览数据查询修复 — 结果报告

## 1. 任务与边界

- 任务：修复 `server/services/safetyOverviewService.js` 中隐患（hazards）域组织归属查询引用了不存在列 `org_unit_id`（PG 42703）导致的统计失败；核对全部 SQL 与正式迁移后真实 schema 的一致性；区分真实零数据 / 缺表缺列 / 查询失败；在隔离本地测试库完成全新库与迁移后库验证并回归。
- 工作目录（独立 worktree）：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-e`
- 分支：`fix/ac-01-e-overview`
- 基线 HEAD（任务下发）：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`
- 最终 commit SHA：`ffd4b5b0c34b48846dd27f511bfd254f0c0461a7`
- 父提交：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`
- 提交 Tree：`c2808cafe9a47771dd4ebedb0c4cf6c7c395d39e`
- 工作树状态：commit 后 `git status --porcelain` 为空（干净）。
- 边界遵守：未 push、未改 main/PR、未连生产/开发库、未触碰 `G:\hse-dashboard` 及其他 worktree、未杀本地 PG 集群（55437/55438/55440 保持运行）、未修改 `server/app.js`。仅在本 worktree 内修改并本地 commit。

## 2. Schema 核对结论（字段证据）

### 2.1 缺陷列 `hazards.org_unit_id` —— 不存在（已复核）

- 正式迁移链 `server/db/migrations/001、005~014` 与 stage1 基线 SQL 中，**没有任何文件向 `hazards` 表添加 `org_unit_id` 列**（全仓 SQL 扫描：`org_unit_id` 仅出现在 `department`、`document_files`、`emergency_*`、`hse_target_contracts` 等表，不在 hazards）。
- 隔离全新库实测复现缺陷：
  - SQL：`SELECT COUNT(*) FILTER (WHERE org_unit_id IS NOT NULL) AS a, COUNT(*) FILTER (WHERE org_unit_id IS NULL) AS b FROM hazards WHERE is_deleted=false`
  - 真实报错：`CODE= 42703 MSG= column "org_unit_id" does not exist`（见 `logs/verify-fresh-before-fix.log`）。
  - information_schema 取证：`hasOrgUnitId=false`。

### 2.2 已核实的可信归属字段：`hazards.responsible_dept_id`（BIGINT → `hse_org_unit.id`）

- 定义位置：`server/db/migrations/012_runtime_module_tables.sql:379` `ALTER TABLE public.hazards ADD COLUMN IF NOT EXISTS responsible_dept_id BIGINT;`
- 索引：`012_runtime_module_tables.sql:392` `idx_hazards_responsible_dept_id ... WHERE is_deleted=false`。
- 同一可信组织链口径已在隐患行级权限模型中固化：`server/services/hazardScope.js:13-16` 明确「隐患归属字段：`hazards.responsible_dept_id`（BIGINT，指向 hse_org_unit.id）」。
- 实测取证：`hasResponsibleDeptId=true`、`hasDeadlineDate=true`、`hasHazardLevel=true`（`logs/provision-fresh.log`）。

### 2.3 其余被引用表 / 列一致性核对（全新库 + 迁移后库 information_schema 实测）

| 域 | 表 | 引用列 | 核对结论 |
|---|---|---|---|
| hazard | hazards | status, deadline_date, hazard_date, hazard_level, is_deleted, responsible_dept_id | 全部存在；归属列由 `org_unit_id` 改为 `responsible_dept_id` |
| hazardRecord | hazard_record | status, review_status, is_closed, is_deleted, created_at | 全部存在（v64 基线） |
| rectification | rectification_task | deadline_date, actual_completion_date, is_deleted, status, created_at | 全部存在（v66 基线） |
| review | review_record | is_deleted | 存在（v66 基线） |
| inspection | grid_inspection_records | need_rectification, inspection_date | 存在；`is_deleted` 列存在（010 建表即有），旧注释「无 is_deleted 列」为陈旧描述，已更正 |
| violation | violation_records | violation_date, status, violation_level, is_deleted | 全部存在（011） |
| training | training_plans / training_records | status, is_deleted / hours_actual, employee_id, training_date, is_deleted | 全部存在（011） |
| accident | accidents | accident_date, status, is_deleted | 存在（unified_schema 基线） |
| org | hse_org_unit | org_type, org_name, parent_id, sort_order, is_deleted | 存在（v68 基线） |
| targets | hse_target_contracts / hse_target_contract_indicators | is_deleted, status | 存在（012） |

- 未擅加任何未经核实的业务字段；未对生产/开发库做任何 DDL/DML。

## 3. 修改位置（文件 : 行号）

| 文件 | 行号 | 改动 |
|---|---|---|
| `server/services/safetyOverviewService.js` | 12-16 | 头部统计口径注释：隐患归属字段更正为 `responsible_dept_id`，并标注 2027-01-02 按正式迁移链复核 |
| `server/services/safetyOverviewService.js` | 159-160 | hazards 基数查询：`org_unit_id IS NOT NULL / IS NULL` → `responsible_dept_id IS NOT NULL / IS NULL`（`org_attributed` / `org_unattributed` 输出键名保持不变） |
| `server/services/safetyOverviewService.js` | 271 | 检查域 `sourceNote` 更正：`grid_inspection_records` 保留全量历史计数，口径与 leader/bi/completion 读取路径一致 |
| `server/__tests__/safetyOverview.unit.test.js` | 352-374 | 新增 schema 回归用例：断言 hazards SQL 使用 `responsible_dept_id`，且不再引用 hazards.`org_unit_id`；断言 orgAttributed/orgUnattributed 计数 |
| `server/db/audit/t3-schema-compat-audit.json` | — | T3 SQL 审计快照按源码行号刷新（仅行号漂移，无新增/移除 SQL 引用；由 `scripts/audit-t3-schema-compat.cjs --out` 重新生成） |

## 4. 验证环境与命令、结果

### 4.1 隔离测试库（127.0.0.1:55437，前缀 `test_ac01_e_`）

- `test_ac01_e_fresh`：空库创建 → stage1 历史基线（53 文件，`unified_schema.sql` 按既有口径容忍历史视图遗留错误）→ 正式迁移链 `001,005,006,007,008,009,010,011,012,013,014`（账本 11 条）。
- `test_ac01_e_mig`：同法装配（账本 11 条），用于迁移后库 + 种子口径验证。
- 未触碰已有 `test_gl_accel*` / `test_bif*` 等库；实例 `pg_database` 仅含上述两个 `test_ac01_e_*` 库。

### 4.2 执行命令与结果

| 步骤 | 命令（工作目录 `worktrees\wt-e\server`，脚本在 `working\tasks\e\scripts\`） | 结果 |
|---|---|---|
| 全新库装配 | `node <working/tasks/e/scripts>/provision-db.cjs test_ac01_e_fresh`（脚本内 `applyUpCore` 跑正式链） | 账本 11；`missingTables=[]`；`hasOrgUnitId=false`；`hasResponsibleDeptId/deadlineDate/hazardLevel=true`（`logs/provision-fresh.log`） |
| 迁移后库装配 | `node <working/tasks/e/scripts>/provision-db.cjs test_ac01_e_mig` | 账本 11；schema 同上（`logs/provision-mig.log`） |
| 迁移链幂等 | `DB_NAME=test_ac01_e_mig DB_PORT=55437 node db/migrations/run-migrations.cjs --up` | 二次执行 `applied=[]`（0 条），账本保持 11（`logs/idempotent-mig.log`） |
| 全新库服务实测 | `node .../verify-overview.cjs --db test_ac01_e_fresh` | 9 个域全部 `status=ok`，计数全 0（真实零数据）；`domainsOk=9, domainsSchemaMissing=0, domainsError=0`（`logs/verify-fresh-after-fix.log`） |
| 迁移后库种子口径 | `node .../verify-overview.cjs --db test_ac01_e_mig --seed` | 隐患 total=2/open=1/closed=1/overdue=1/orgAttributed=2/orgUnattributed=0；新链隐患 1；整改 overdue=1/复查 1；检查 total=1/待整改 1；三违 1；培训 plan=1/record=1/工时 2.5/覆盖员工 1；事故 1；`domainsOk=9, schemaMissing=0, error=0`（`logs/verify-mig-seed.log`） |
| 整体断连语义 | `node .../verify-unavailable.cjs`（不可达端口 5999 子进程） | `error.code=-1, reason=DATABASE_UNAVAILABLE, probe=CONNECTION_FAILURE`，**不返回伪零 payload**（`logs/verify-unavailable.log`） |
| 单测（聚焦） | `npx jest --runTestsByPath __tests__/safetyOverview.unit.test.js` | 19/19 通过（`logs/unit-overview.log`） |
| T3 审计相关套件 | `npx jest --runTestsByPath __tests__/r04-t3-schema-compat-audit.unit.test.js __tests__/wps-reverse-write-hard-ban.unit.test.js` | 2 套件 67/67 通过（`logs/audit-suites.log`） |
| 全量 unit 回归 | `node scripts/check-unit-baseline.cjs --out-dir .../logs/baseline-gate --out .../report.json` | 177 套件 / 2934 用例；2921 通过、13 失败、2 套件失败（`logs/baseline-gate.log`、`logs/baseline-gate/report.json`）。失败套件为 `import-personnel-behavior`、`personnel-insurance`，与本任务改动范围无关（见第 6 节） |

## 5. 错误语义与组织隔离测试

### 5.1 错误 / 数据语义（不吞错、不伪造数据）

- 单域缺表（PG 42P01）→ `status=schema_missing, reason=TABLE_MISSING`；缺列（42703）→ `schema_missing/COLUMN_MISSING`；其余非连接类异常 → `status=error, reason=UNEXPECTED_DB_ERROR`。缺表/缺列**不计为真实 0**。
- DB 整体不可用（探针失败 / 运行时断连）→ 整体 `error(-1) DATABASE_UNAVAILABLE`，不进入域查询、不返回占位/全 0 假正常。
- 全新空库实测：各域在表/列齐备时返回真实 0，与 `schema_missing` / `error` 状态可区分（`logs/verify-fresh-after-fix.log`）。
- 未配置/无可靠来源的目标域保留既有 null 契约（`targetStatus=unconfigured`），不伪造目标值。

### 5.2 组织 / 权限隔离（fail-closed）

- 本接口为**项目公司级只读聚合**，按设计不做按组织裁剪；行级组织隔离在隐患列表等接口由 `hazardScope` 可信身份链强制（`users.employee_id → employee_assignment → hse_org_unit` 子树）。
- 路由层真实中间件 `requirePermission('hse:overview:view')` 实测（非 mock）：
  - 无登录用户 → 401「请先登录」；
  - 未知角色 → 403「权限不足，缺少权限: hse:overview:view」（fail-closed）；
  - 持权限角色（admin）→ `next()` 放行。
  - 结果见 `logs/verify-fresh-after-fix.log` 与 `logs/verify-mig-seed.log` 的 `MIDDLEWARE FAIL-CLOSED` 段。

## 6. 遗留风险与说明

- 全量 HTTP E2E（带已播种认证用户、真实 Express 路由链路）本轮未执行；本次验证覆盖 service 层 SQL 实测 + 路由鉴权中间件 fail-closed，HTTP 层端到端列为 NOT_RUN，建议在后续 Go-Live 门禁中补跑。
- 全量 unit 回归中 2 个套件（`import-personnel-behavior`、`personnel-insurance`）存在失败；其失败用例与人员导入/保险规则相关，不在本次改动的 3 个文件范围内（本任务 diff 仅限 overview service、其单测、T3 审计快照），基线指纹清单已登记 `import-personnel-behavior` 历史失败；未由本任务引入，未在本轮修复。
- `hazard_record` / `rectification_task` 本期计数口径使用 `created_at`，隐患旧链使用 `hazard_date`；该口径差异为既有实现，本轮未调整。
- 隐患状态在库内可能存在历史中文别名；本聚合服务按既有英文 canonical 字面量统计，读取归一兼容未在本轮扩展（既有口径，非本次缺陷）。
- 测试库与种子数据仅存在于本机 55437 隔离实例；生产/开发库未被连接或修改。

## 7. 结论

**PASS_WITH_GAPS**

- 核心缺陷（hazards 引用不存在的 `org_unit_id` 导致 42703）已修复为已核实的 `responsible_dept_id`，全新库与迁移后库真实 SQL 实测通过，错误/零数据/缺表缺列语义可区分，路由鉴权 fail-closed 实测通过。
- Gaps：HTTP 端到端 E2E 未跑（NOT_RUN）；存在与本任务无关的历史基线失败套件，未在本轮处置。
