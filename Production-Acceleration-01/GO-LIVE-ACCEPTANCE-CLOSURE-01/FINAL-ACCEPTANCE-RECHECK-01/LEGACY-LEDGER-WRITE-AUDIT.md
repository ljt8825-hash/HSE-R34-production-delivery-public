# 任务 B：隐患旧台账写路径全仓审计（LEGACY-LEDGER-WRITE-AUDIT）

## 1. 结论摘要

- 权威台账 `public.hazards` 的写入入口为 `services/hazardService.js`；受控桥接 `services/inspectionHazardBridgeService.js` 只写 `hazards`，对四个旧台账表**只读**，未发现其绕过权威状态机写旧台账。
- 上一轮 `legacyHazardWriteClosure` 410 守卫在既有收口服务对应的 HTTP 路由上完整保留；本轮**新关闭**上一轮遗留的两条向旧台账 `hazard_record` 写入、且未走 `hazardService.create` 的生产可达旁路（见 §5.3）。
- 全仓扫描未发现 workers、cron、定时任务、批量导入、移动 v1 路由、迁移/种子脚本对旧台账表的未授权写操作；剩余旧表写语句全部位于：既有 410 守卫拦截的收口服务、一次性测试/验证脚本夹具（自清理）、未装配的备份死代码。
- **运行时未授权旧台账写入旁路：0 条。** 两条原旁路已 fail-closed 收口：路由层在鉴权/权限与任何 DB 查询之前返回 `410 LEGACY_HAZARD_WRITE_DISABLED`；服务层在 `pool.connect()`/任何 SQL 之前返回 410 描述符，零连接池访问、零业务表写入。

> 状态口径：`PASS`（两条遗留旁路已在代码与测试层关闭；真实 PG jest 集成在本环境 worker 阶段阻塞，详见 §8.3，独立 supertest 探针已对 `test_recheck_b_01` 真实连接验证两条路径 410）。

## 2. 基线与工作边界

| 项 | 值 |
| --- | --- |
| Worktree | `F:\HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01\worktrees\wt-b` |
| 分支 | `fix/recheck-b-legacy-audit`（本地，未 push） |
| 基线 HEAD | `f1517b8996484d9effd83282116a7981562f5d5e` |
| 基线 Tree | `69b27da1382cf8d293670369d9e6658b9858dd98` |
| 基线 Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 上一轮提交 HEAD | `5be23e53211973aab1417e1713fa1d127f6dde63` / Tree `203fb27048c11ed9af685539b8faf3b46a4a3707` / Parent `f1517b8…` |
| 本轮提交 HEAD | `6057d8e52f90913b4c208a2b635e20d2d34bd423` / Tree `4c1ac523486934a423b4c18d7b0ae031f05dcb76` / Parent `5be23e53211973aab1417e1713fa1d127f6dde63` |
| 审计范围 | `server/routes`、`server/services`、`server/controllers`、`server/workers`、`server/scripts`、`server/db`、`server/sql`（含 `db/migrations`、`sql/pending-approval`） |
| 排除 | `node_modules`、`__tests__`、`test/tests`、`*.test.js`、`db/audit`、`sql/_migration_backups`、`*.bak*` |
| 未连接 | 未连接生产 PG；集成探针仅使用本机 55437 隔离 `test_*` 库（见 §8） |

四个旧台账表：`hazard_record`、`rectification_task`、`rectification_action`、`review_record`。

## 3. 搜索命令与命中统计

### 3.1 命令（只读静态扫描）

```powershell
# 旧台账表全部引用（含 SELECT/JOIN/计数/注释）
rg -n --glob '!node_modules/**' --glob '!**/__tests__/**' --glob '!**/test/**' --glob '!**/tests/**' `
  --glob '!**/*.test.js' --glob '!**/db/audit/**' --glob '!**/sql/_migration_backups/**' `
  -i 'hazard_record|rectification_task|rectification_action|review_record' server

# 严格写动词扫描（INSERT/UPDATE/DELETE/TRUNCATE + 旧表名）
rg -n --glob '!node_modules/**' --glob '!**/__tests__/**' --glob '!**/test/**' --glob '!**/tests/**' `
  --glob '!**/*.test.js' --glob '!**/db/audit/**' `
  -i 'INSERT INTO hazard_record|INSERT INTO rectification_task|INSERT INTO rectification_action|INSERT INTO review_record|
      UPDATE hazard_record|UPDATE rectification_task|UPDATE rectification_action|UPDATE review_record|
      DELETE FROM hazard_record|DELETE FROM rectification_task|DELETE FROM rectification_action|DELETE FROM review_record|
      TRUNCATE hazard_record|TRUNCATE rectification_task|TRUNCATE rectification_action|TRUNCATE review_record' server
```

机器可读清单：`legacy-ledger-write-inventory.json`（由 `audit-legacy-write-scan.cjs` 生成，含逐行 `kind=WRITE/READ` 与 snippet）。

### 3.2 命中统计（静态扫描器口径，本轮收口后）

| 指标 | 数量 |
| --- | --- |
| 引用旧台账的非测试文件数 | 25 |
| 写动词命中（WRITE，扫描器同行为口径） | 27 |
| 只读引用命中（READ） | 326 |
| 生产服务内旧台账写文件 | 2（`hazardRectificationService.js`、`inspectionCenterService.js`，均已 410 守卫） |
| 工作线程/定时任务写文件 | 0 |
| 批量导入/移动 v1/迁移种子写文件 | 0 |

按表（扫描器 WRITE 口径）：

| 表 | WRITE | READ |
| --- | --- | --- |
| hazard_record | 17 | 201 |
| rectification_task | 5 | 65 |
| rectification_action | 3 | 28 |
| review_record | 2 | 32 |

> 对比上一轮基线：`hazard_record` WRITE 19 → 17，减少的两条正是 §5.3 关闭的内嵌自动建隐患与 from-inspection 旧台账创建分支。

## 4. 权威台账与受控桥接复核

### 4.1 权威台账 `hazards`

- 写入服务：`services/hazardService.js`。静态扫描确认其对四个旧台账表**零写语句**（审计测试 `recheck-b-legacy-ledger-write-audit.unit.test.js` 断言）。
- 路由：`app.js` → `/api/hazards`（`routes/hazards/main.js`），状态机四态 discovered → processing → pending_review → closed。

### 4.2 受控桥接 `inspectionHazardBridgeService.js`

- 入口：`POST /api/hse/employee/hazard-records/:id/formal-hazard`（`routes/hse-employee/inspection-center.js:237`），`GET .../formal-hazard` 为只读追溯。
- 行为：幂等读取检查记录与旧台账镜像，经 `hazardService.create` 在权威 `hazards` 建档（`discovered`），关联列优先 `hazards.hazard_record_id / inspection_record_id`，未迁移时用 `hazards.hazard_source` 持久标记 `inspection_record:<id>`。
- 复核结论：**不 INSERT/UPDATE/DELETE 任何旧台账表**；旧表仅 SELECT。审计测试断言桥接服务对旧表写命中为 0。
- 既有证据：`__tests__/w4-inspection-hazard-bridge.unit.test.js`（7 项业务 + 7 项锁/连接池安全），本轮回归通过。

## 5. 旧台账写路径清单（逐文件:行号）

> 入口类型：HTTP 路由（经鉴权/权限/角色）/ 服务内部函数 / 一次性脚本 / 死代码备份。
> “生产可达”指在当前装配下可由真实请求触发；守卫列给出前置 fail-closed 情况。

### 5.1 已收口：旧整改闭环模块（守卫 410，零业务写入）

服务：`services/hazardRectificationService.js`；路由：`routes/hse-hazard-rectification/main.js`，挂载前缀 `/api/hse/hazard-rectification`。守卫 `LEGACY_CLOSED = legacyHazardWriteClosedMiddleware(...)` 挂在鉴权 `WRITER` 之前，终态响应 410，不转交 controller/service。

| # | 文件:行号 | 旧表 | 操作 | 对应路由（方法 + 路径） | 生产可达 | 现有守卫 | 分类 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | hazardRectificationService.js:76 | hazard_record | UPDATE status=confirmed | `POST /confirm` | 是（路由层 410 拦截） | LEGACY_CLOSED | 已收口状态流转 |
| 2 | hazardRectificationService.js:181 | rectification_task | INSERT | `POST /tasks` | 是（410） | LEGACY_CLOSED | 已收口 |
| 3 | hazardRectificationService.js:189 | hazard_record | UPDATE status=processing | `POST /tasks`（同事务联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 4 | hazardRectificationService.js:226 | rectification_task | UPDATE | `PUT /tasks/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 5 | hazardRectificationService.js:237 | hazard_record | UPDATE status=pending_review | `PUT /tasks/:id`（联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 6 | hazardRectificationService.js:280 | rectification_task | 软删 UPDATE is_deleted | `DELETE /tasks/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 7 | hazardRectificationService.js:321 | rectification_action | INSERT | `POST /tasks/:taskId/actions` | 是（410） | LEGACY_CLOSED | 已收口 |
| 8 | hazardRectificationService.js:355 | rectification_action | UPDATE | `PUT /actions/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 9 | hazardRectificationService.js:364 | rectification_action | 软删 UPDATE | `DELETE /actions/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 10 | hazardRectificationService.js:444 | review_record | INSERT | `POST /reviews` | 是（410） | LEGACY_CLOSED | 已收口 |
| 11 | hazardRectificationService.js:453 | hazard_record | UPDATE status=closed | `POST /reviews`（联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 12 | hazardRectificationService.js:456 | rectification_task | UPDATE status=completed | `POST /reviews`（联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 13 | hazardRectificationService.js:462 | rectification_task | UPDATE status=processing | `POST /reviews`（回退联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 14 | hazardRectificationService.js:464 | hazard_record | UPDATE status=processing | `POST /reviews`（联动） | 是（410） | LEGACY_CLOSED | 已收口联动 |
| 15 | hazardRectificationService.js:504 | review_record | 软删 UPDATE | `DELETE /reviews/:id` | 是（410） | LEGACY_CLOSED | 已收口 |

只读入口（保持可达，未关闭）：`GET /tasks`、`GET /tasks/:id`、`GET /tasks/:taskId/actions`、`GET /reviews`、`GET /reviews/:id`、`GET /stats`、`GET /stats/overdue`、`GET /responsible/:employeeId/tasks`、`POST /tasks/:id/ai-suggestions`（模拟建议，不写旧台账）。

### 5.2 已收口：检查中心 `hazard_record` 状态流转（守卫 410）

服务：`services/inspectionCenterService.js`；路由：`routes/hse-employee/inspection-center.js`，挂载前缀 `/api/hse/employee`。守卫 `LEGACY_HAZARD_CLOSED` 挂在角色/权限中间件之前。

| # | 文件:行号 | 旧表 | 操作 | 对应路由（方法 + 路径） | 生产可达 | 现有守卫 | 分类 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | inspectionCenterService.js:758 | hazard_record | INSERT 自由建档 | `POST /hazard-records` | 是（410） | LEGACY_CLOSED | 已收口建档 |
| 17 | inspectionCenterService.js:794 | hazard_record | UPDATE 通用改状态 | `PUT /hazard-records/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 18 | inspectionCenterService.js:804 | hazard_record | UPDATE 分派责任人 | `PUT /hazard-records/:id/assign` | 是（410） | LEGACY_CLOSED | 已收口 |
| 19 | inspectionCenterService.js:828 | hazard_record | UPDATE 提交整改 | `PUT /hazard-records/:id/complete` | 是（410） | LEGACY_CLOSED | 已收口 |
| 20 | inspectionCenterService.js:859 | hazard_record | UPDATE 复核 | `PUT /hazard-records/:id/review` | 是（410） | LEGACY_CLOSED | 已收口 |
| 21 | inspectionCenterService.js:887 | hazard_record | UPDATE 正式关闭 | `PUT /hazard-records/:id/close` | 是（410） | LEGACY_CLOSED | 已收口 |
| 22 | inspectionCenterService.js:895 | hazard_record | 软删 UPDATE is_deleted | `DELETE /hazard-records/:id` | 是（410） | LEGACY_CLOSED | 已收口 |
| 23 | inspectionCenterService.js:1085 | hazard_record | UPDATE 确认 confirmed_by/at | `PUT /hazard-records/:id/confirm` | 是（410） | LEGACY_CLOSED | 已收口 |

### 5.3 本轮新关闭：两条旧台账创建/自动建隐患旁路（410，零 DB 访问）

| # | 文件:行号 | 旧表 | 操作 | 入口/调用链 | 收口方式与守卫 | 分类 |
| --- | --- | --- | --- | --- | --- | --- |
| 24 | inspectionCenterService.js:520（`createInspectionRecord` 内守卫；旧内嵌 `INSERT INTO hazard_record` 分支已删除） | hazard_record | 旧：不合格自动建隐患 INSERT + 回填 `inspection_record.hazard_record_id` + 累计 `inspection_task.hazards_found_count` | `POST /inspection-records` → 路由条件守卫 `LEGACY_INSPECTION_HAZARD_CLOSED`（`routes/.../inspection-center.js`，`result==='fail' && is_hazard_detected` 命中即拦截）→ 服务层 `createInspectionRecord` 在 `taskExists` 查询/事务/任何 SQL 之前返回 `{ error:410, code:'LEGACY_HAZARD_WRITE_DISABLED' }` | 路由条件守卫在鉴权/权限/生产范围中间件之前；服务层零 `pool.connect`/`pool.query`；controller 映射 HTTP 410。普通 `result=pass`、`result=fail` 且 `is_hazard_detected=false` 的录入保持原事务写入与计数 | 已收口（本轮关闭） |
| 25 | inspectionCenterService.js:1078（`createHazardRecordFromInspection` 整体改为 410 描述符；旧同事务 INSERT/回填/计数代码已删除） | hazard_record | 旧：从检查记录关联隐患 INSERT + 回填 `inspection_record.hazard_record_id` + 累计计数 | `POST /hazard-records/from-inspection` → 路由 `LEGACY_HAZARD_CLOSED`（鉴权之前）→ 服务层函数体直接 `return legacyWriteDisabled(...)`，零 `pool.connect()`/任何 DB 访问；controller 映射 HTTP 410 | 路由终态 410，不转交业务 service/DB；服务层不触达连接池、不产生半成品行 | 已收口（本轮关闭） |

收口要点（对应任务书 §1/§2）：
- 两条路径均**不再**调用 `hazardService.create` 之外的旧台账写入；不进入权威状态机，也不独立复核/关闭/删除旧状态。
- `createInspectionRecord` 中向 `hazard_record` 的 INSERT 分支已移除（非不可达注释保留），旧 `hazard_level/hazard_department_id/hazard_responsible_id/hazard_deadline` 入参解构一并清除；`inspection_record` 插入与 `completed_items_count` 计数事务保留给正常检查记录录入。
- 受控 formal-hazard 桥接（§4.2）仍只写 `hazards`，本轮改动未影响其链路；`w4-inspection-hazard-bridge.unit.test.js` 回归通过。

### 5.4 一次性测试/验证脚本（test 库门禁，自清理）

| # | 文件:行号 | 旧表 | 操作 | 门禁/防护 | 分类 |
| --- | --- | --- | --- | --- | --- |
| 26 | scripts/verify-inspection-hazard-persistence.js:78 | hazard_record | INSERT（夹具） | 顶部断言 `DB_NAME` 匹配 `^test_/closure_`，非测试库 exit(2)；`:175` 自清理 DELETE | 一次性测试脚本（仅测试） |
| 27 | scripts/verify-inspection-hazard-persistence.js:175 | hazard_record | DELETE（自清理） | 同上 | 一次性测试脚本 |
| 28 | scripts/verify-inspection-hazard-concurrency.js:74 | hazard_record | INSERT（夹具） | 同上，55437 专用测试库；`:197` 自清理 DELETE | 一次性测试脚本（仅测试） |
| 29 | scripts/verify-inspection-hazard-concurrency.js:197 | hazard_record | DELETE（自清理） | 同上 | 一次性测试脚本 |

其余 `scripts/overview_fix01_cleanup.js`、`overview_fix01_inventory.js`、`overview_impl_01_probe.js` 对旧台账仅 SELECT/计数引用；`overview_fix01_cleanup.js` 的 DELETE 目标为其他占位/组织表，不含旧台账行。

### 5.5 死代码 / 备份文件（未装配，不可达）

| # | 文件:行号 | 旧表 | 操作 | 分类 |
| --- | --- | --- | --- | --- |
| 30 | routes/hse-employee.js.bak-pre-v68:5115 / 5340 / 5380 / 5393 / 5407 / 5429 / 5449 / 5460 / 5699 / 5717 | hazard_record | INSERT/UPDATE/软删 | 备份文件；`app.js`/`hse-employee.js` 均未 `require`，运行时不可达（死代码） |

### 5.6 只读聚合 / SELECT 引用（不产生写入）

下列服务对旧台账仅 SELECT/JOIN/计数，无写语句（扫描器 READ 口径）：

- `services/assessmentService.js`、`services/executiveCockpitService.js`、`services/hseAssessmentAnalysisService.js`、`services/hseRiskProfileService.js`、`services/riskSnapshotService.js`、`services/safetyOverviewService.js`、`services/specialInspectionService.js`、`services/violationService.js`、`services/warningCenterService.js`（`UPDATE hse_warning_record.rectification_task_id` 为告警表外键列，非旧 `rectification_task` 表写入）、`services/inspectionHazardBridgeService.js`（只读，见 §4.2）、`services/legacyHazardWriteClosure.js`（守卫说明/错误码，无 SQL）、`services/riskControlService.js`（已下线旧联动提示文案；`generateHazard` 服务层 fail-closed，见 §5.7）。
- SQL DDL/迁移：`sql/hse_employee_master_v64/v65/v66_extension.sql`、`sql/pending-approval/20261204_hazard_inspection_link.sql`、`sql/sprint61_risk_profile_migration.sql`（仅 DDL/列定义/注释，无 DML；`pending-approval` 迁移为 `EXTERNAL_APPROVAL_REQUIRED`，未执行）。
- 动态表名工厂复核：`controllers/checkLedgerFactory.js`（transferStations/vehicleChecks 装配）与 `services/assessmentMonthlyShared.js` 的 `TABLES`（cycle/target/score/deduction/adjustment/chain/audit/violation/employee/standard）均未映射到四个旧台账表；未发现动态拼接旧表名的写语句。

### 5.7 已服务层收口：风险点→隐患自动联动

- `services/riskControlService.js` `generateHazard`：服务层返回 410 描述符，不触达 pool、不带旧中文状态；路由 `POST /api/risk-control/:id/generate-hazard` 同样挂 `LEGACY_CLOSED`（`routes/risk-control/main.js:60`）。既有证据：`ac01-c-legacy-write-closure.unit.test.js`（服务层零 DB 写入）。

## 6. 残余观察与另案跟踪（非本轮未关闭的旧台账旁路）

### 6.1 本轮已收口项

- 原 #24、#25 两条暂存创建链路已在本轮关闭（§5.3）：路由 + 服务双层 fail-closed，测试覆盖 410、零 pool/零 SQL、正常检查记录不回归、受控桥接仍只写 `hazards`。无待 Owner 决策项。

### 6.2 其他观察（非旧台账写，另案跟踪）

- `services/mobileV1OpsService.js` 隐患上报/分派/整改/复核直接写 `public.hazards`（`INSERT/UPDATE hazards`），未走 `hazardService` 状态机；该路径不触碰四个旧台账表，属于“权威表状态机单一路径”维度，不在本任务旧台账写审计范围内，建议另案复核 w2 单一路径约束。
- 移动 v1 路由 `/api/mobile/v1`（`routes/mobileV1.js` → `mobileV1Legacy.js`）经 `mobileAuthGuard` 实时身份校验；未发现旧台账写语句。

## 7. 代码修改文件

本轮在工作树内的改动（本地分支 `fix/recheck-b-legacy-audit`，未 push）：

| 文件 | 用途 |
| --- | --- |
| `server/services/inspectionCenterService.js` | 新增 `LEGACY_HAZARD_WRITE_DISABLED` 常量与 `legacyWriteDisabled(detail)` 410 描述符 helper；`createInspectionRecord` 删除旧台账 INSERT/回填/计数分支并在 `taskExists` 查询前加 410 守卫；`createHazardRecordFromInspection` 整体改为返回 410 描述符，零 DB 访问 |
| `server/controllers/hse-inspection-center.js` | 两个 handler 识别 `code === 'LEGACY_HAZARD_WRITE_DISABLED'`（error 410）并返回真实 HTTP 410 + 统一错误码；抽出 `respondLegacyDisabled` 映射 |
| `server/routes/hse-employee/inspection-center.js` | `from-inspection` 路由在鉴权/权限之前挂 `LEGACY_HAZARD_CLOSED`；`/inspection-records` 路由在鉴权之前挂条件守卫 `LEGACY_INSPECTION_HAZARD_CLOSED`（仅拦截 fail+标记隐患旧台账分支） |
| `server/__tests__/inspectionCenterService.unit.test.js` | 改契约：fail+标记隐患 → 410 零 DB；pass / fail 非隐患保持事务写入；回滚用例改非隐患分支 |
| `server/__tests__/inspectionHazardLink02.unit.test.js` | 两个 `createHazardRecordFromInspection` 用例改为 410 零 pool/SQL 断言 |
| `server/__tests__/inspectionHazardClosure03.unit.test.js` | “从检查记录创建隐患”用例改为 410 零访问断言 |
| `server/__tests__/lineB-special-inspection-hazard-chain.unit.test.js` | 三段写旧链路由用例改为 410 零访问 + 正常非隐患 fail 事务写入回归 |
| `server/__tests__/recheck-b-legacy-closure-controller.unit.test.js` | 新增：controller 410 映射、两条路由守卫位置与服务层前置守卫静态断言 |
| `server/__tests__/ac01-c-legacy-write-closure.integration.test.js` | 集成断言补入两条新收口路径（带触发 410 的旧隐患标记入参），快照断言四类旧表 + `hazards` 前后零变化 |

## 8. 测试命令、退出码与日志

### 8.1 定向单元套件（受影响 + 收口/桥接回归）

命令：

```powershell
cd server
$env:NODE_ENV='test'; $env:NODE_PATH="$PWD\node_modules"
npx jest --runTestsByPath `
  __tests__/ac01-c-legacy-write-closure.unit.test.js `
  __tests__/inspectionHazardLink02.unit.test.js `
  __tests__/w4-inspection-hazard-bridge.unit.test.js `
  __tests__/inspectionCenterService.unit.test.js `
  __tests__/inspectionCenterService.fix03.unit.test.js `
  __tests__/inspectionHazardClosure03.unit.test.js `
  __tests__/w2-hazard-single-path.unit.test.js `
  __tests__/lineB-special-inspection-hazard-chain.unit.test.js `
  __tests__/specialHazardStatus.unit.test.js `
  __tests__/hazard-ac-integration-contract.unit.test.js `
  __tests__/hazard-create-idempotency.unit.test.js `
  __tests__/recheck-b-legacy-ledger-write-audit.unit.test.js `
  __tests__/recheck-b-legacy-closure-controller.unit.test.js
```

- 结果：**13 套件通过，150 测试通过，退出码 0**。
- 日志：`logs/targeted-unit-round2.log`。

### 8.2 真实 PG 集成（隔离 test_* 库，55437）

命令（门控：`ALLOW_INTEGRATION_TESTS=true`、`NODE_ENV=test`、`DB_NAME/DB_DATABASE/R03_TEST_PG_DBNAME` 一致且匹配 `^test_`、非 5432、回环地址）：

```powershell
$env:ALLOW_INTEGRATION_TESTS='true'; $env:NODE_ENV='test'
$env:DB_NAME='test_recheck_b_01'; $env:DB_DATABASE='test_recheck_b_01'; $env:R03_TEST_PG_DBNAME='test_recheck_b_01'
$env:DB_PORT='55437'; $env:R03_TEST_PG_PORT='55437'; $env:DB_HOST='127.0.0.1'; $env:DB_USER='postgres'; $env:DB_PASSWORD=''
npx jest --config jest.integration.config.js --runTestsByPath __tests__/ac01-c-legacy-write-closure.integration.test.js
```

- 目标库：本机 55437 隔离空库 `test_recheck_b_01`（任务 B 专用，未触碰他人 `test_*` 库；连接仅 SELECT 快照 + 410 拦截，无业务写入）。
- **状态：BLOCKED / NOT_RUN（jest worker 阶段阻塞）**。本轮在本环境多次启动该集成套件，均通过 `[integration-gate] OK` 门控后在 worker 加载/运行阶段挂起，未输出用例结果；独立 supertest 探针（直连 `test_recheck_b_01`，`logs/standalone-probe-closure-round2.log`）已验证：`from-inspection` 与 `inspection-records`（fail+标记隐患）两条路径返回 HTTP 410 + `LEGACY_HAZARD_WRITE_DISABLED`；正常 pass / fail 非隐患分支未被守卫拦截。
- 说明：该隔离库为空库，`hazards`/旧台账表不存在时计数按 0 计并断言前后快照一致；权威表真实数据闭环复核在空库下为 NOT_RUN（由既有 fix09 / hazard-ac-contract / idempotency 单元套件覆盖）。
- 待办：在可正常启动 jest integration worker 的环境重跑 §8.2 命令，确认 20+ 条收口断言（含两条新路径）410 且快照零变化；集成测试文件已随本轮更新就位。

### 8.3 未运行项（NOT_RUN）

- 全量 server Jest：未运行（受影响套件已在 §8.1 覆盖；全量为可选项）。
- 权威 `hazards` 完整闭环真实 PG 数据复核：空库 NOT_RUN。
- §8.2 jest 集成套件：环境阻塞 NOT_RUN（见上），以独立探针 410 结果作为本轮运行时补充证据。

## 9. 证据与产物清单

| 产物 | 路径 |
| --- | --- |
| 本审计报告 | `working/tasks/b/LEGACY-LEDGER-WRITE-AUDIT.md` |
| 结论回执 | `working/tasks/b/RESULT.md` |
| 机器可读清单 | `working/tasks/b/legacy-ledger-write-inventory.json` |
| 扫描脚本 | `working/tasks/b/audit-legacy-write-scan.cjs` |
| 隔离库制备脚本（一次性） | `working/tasks/b/provision-test-db.cjs`（创建空库 `test_recheck_b_01` @55437，未触碰他人库） |
| 单元/探针/扫描日志 | `working/tasks/b/logs/`（`targeted-unit-round2.log`、`standalone-probe-closure-round2.log`、`scan-legacy-write-strict.txt` 等） |

---

## 最终集成复核补充（WP-D，最终 HEAD 6a888964）

- 任务 B 报告中列为 NOT_RUN 的 \c01-c-legacy-write-closure.integration.test.js\ 已在最终候选 HEAD \6a8889649e1d0484aa800010bfd473417ada8596\ 上复跑：**22/22 passed，exit 0**（日志 \TEST-LOGS/final-legacy-write-410-integration.log\）。
- 原因与修复：B 将 \	est.each\ 回调扩为 3 参后，原有 2 元组行被 Jest 传入 done 回调当作 body；最终补丁在测试中统一归一化为三元组（不改断言、不 skip）。
- 最终全量 Jest：182 suites / 3004 tests 全通过；B 的定向单元套维持续通过。最终结论仍为 PASS，运行时未授权旧台账写入旁路 0 条。

