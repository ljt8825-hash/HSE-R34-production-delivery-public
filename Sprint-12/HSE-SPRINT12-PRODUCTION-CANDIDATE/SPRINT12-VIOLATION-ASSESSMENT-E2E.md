# Sprint-12 WP-C 三违自动考核闭环 E2E 报告

- 工作线：Sprint-12 WP-C「三违自动考核闭环」（只集中自动扣分链；三违登记/整改/复核/关闭由 Sprint-11 已 PASS，本报告不重复其主流程验证）
- 执行日期：2026-12-29（UTC+8）
- 执行环境：Windows 11 / PowerShell 7.6.4 / Node（随仓库）/ PostgreSQL 17.10（隔离实例 127.0.0.1:55432，trust）
- 证据目录：`F:\hse-sprint12\evidence\wp-c-assessment\`
- 代码分支：`sprint12/wp-c-assessment`（worktree `F:\hse-sprint12\worktrees\wp-c-assessment`）

## 1. 结论与状态

| 项 | 结果 |
|---|---|
| **总体状态** | **PASS_WITH_GAPS** |
| 自动扣分链（登记→规则匹配→自动扣分→扣分持久化→事件日志→快照回读） | **PASS**（考核对象本人路径，工人岗位） |
| 规则匹配准确性 / 负向不扣分 | **PASS** |
| 重复事件幂等、重启后一致 | **PASS** |
| 扣分对象（被考核人）关联正确 | **PASS**（本人路径；传导/上级链未在本隔离库验证，见 §9） |
| 考核结果合计回读（工人目标） | **PASS**（快照扣分合计 2.00、得分 98.00、等级 A） |
| 管理人员/传导扣分链 | **NOT_RUN**（规则配置与隔离库组织数据均不具备，见 §9） |
| 经理岗目标快照重算 | **EXTERNAL_BLOCKED**（driver 台账表缺失，见 §9） |
| 扣分复核（approved/rejected）与关闭撤销扣分行 | **NOT_RUN**（状态机属 Sprint-11 范围；隔离库未走到可撤销状态） |
| 生产准入 | **NOT_READY**：本报告仅为隔离库 E2E 证据，不构成生产放行结论；代码状态与生产状态分开报告。 |

> 说明：PASS_WITH_GAPS 表示自动扣分主链在隔离库真实跑通并可回读，但考核合计链路依赖的部分外部台账表在隔离库缺失，且传导/撤销/复核子链未在本隔离库闭环；缺口与依赖见 §9。

## 2. 基线与提交

| 项 | 值 |
|---|---|
| 候选基线 HEAD | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（= Sprint-11 tip） |
| 基线 Tree | `aff69807edd39e8b39105a4085055752ff08d93f` |
| WP-C 提交 HEAD | `b2da76c521dc37c585e82b81eb4a582310004643` |
| WP-C 提交 Parent | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 改动文件 | 2 个候选迁移 SQL，165 insertions（0 删除） |
| 是否改动业务源码（.js） | **否**；未改 `main`、PR #7、集成分支、其他 worktree |

改动文件：
1. `server/sql/pending-approval/20261229_wpc_assessment_chain_candidate.sql`（130 行）
2. `server/sql/pending-approval/20261229_wpc_sanwei_ledger_candidate.sql`（35 行）

提交未 push、未合并；`server/.env` 已被 gitignore，未纳入提交。

## 3. 隔离边界与环境

- 隔离库：`test_hse_sprint12_assess`（`createdb -T template0` + `pg_restore` 自 `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`，`--no-owner --no-privileges`）。
- 隔离 Express：端口 **15822**，DB 指向隔离库；`FEISHU_SYNC_ENABLED=false`、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`，未写飞书/COS/WPS/生产。
- 未连接 5432、腾讯云或任何生产库；未触碰 `G:\hse-dashboard`；未 DROP/改动其他 21 个 `test_hse%` 库（仅回读 postgres 库列表）。
- 登录账号与员工均为隔离库合成夹具（见 §6），非生产人员；口令为合成随机值。

## 4. 代码定位与调用链（实测阅读）

调用链（事件驱动，规则引擎单链）：

1. 登记三违：`POST /api/violations` → `controllers/violationController.create` → `services/violationService.create`（`violationService.js` 落 `violation_records`，第 1013 行 `assessmentEvent.publish(VIOLATION_CREATED, { violationId })`，fire-and-forget）。
2. 事件消费：`services/assessmentEventService.js`
   - `consume`：唯一键 `(event_type, event_key)` 写 `hse_assessment_event_log`，23505 冲突返回 `duplicate-event`（幂等）；
   - `onViolationCreated` → `ruleEngine.runCycleAdapters(cycleId, { adapterKeys:['violation_record'] })`。
3. 规则引擎：`services/ruleEngine/engine.js`
   - `ruleLoader.getRuleByAdapterKey('violation_record')` → `adapters/violationAdapter.js`（扫描周期窗口内 `violation_records`，按目标员工匹配，计算分值/对象）→ `deductionWriter.upsert`（`hse_assessment_deduction` 落库，存在性预检去重）。
4. 重算：`services/assessmentScoringEngine.js`
   - `ensureTargetScoreRecord`（快照行 `metric_code='AUTO_TOTAL_SNAPSHOT'`）→ `recalculateTarget` → `computeCategoryCappedScore`（经 `violationAssessmentService.getPerEmployeeScores/getEmployeeSanweiTotal` 取各分量，类别上限钳制）→ 刷新 `hse_assessment_score` 与 `hse_assessment_target.score_auto/score_total/grade`。

关键文件：
- `server/services/ruleEngine/adapters/violationAdapter.js`
- `server/services/ruleEngine/engine.js`
- `server/services/ruleEngine/deductionWriter.js`
- `server/services/ruleEngine/categoryCap.js`
- `server/services/assessmentScoringEngine.js`
- `server/services/assessmentEventService.js`
- `server/services/violationAssessmentService.js`
- 规则/指标/扣分表：`hse_assessment_rule / hse_assessment_metric / hse_assessment_target / hse_assessment_deduction / hse_assessment_score / hse_assessment_event_log / hse_assessment_category_limit`

## 5. Schema 漂移诊断（对照 Sprint-11 §七）

在隔离库回读实测的漂移情况：

| # | Sprint-11 阻断项 | 隔离库实测 | 处置 |
|---|---|---|---|
| 1 | `hse_assessment_category_limit.target_role` 缺失 | 基线库确无该列；`categoryCap.js` 与类别路由按 `category + target_role` 查询 | 复用 WP-B 候选迁移 `20261229_sprint12_schema_drift.sql` 第 3 段（已应用到隔离库） |
| 2 | `hse_assessment_score.metric_id` NOT NULL 拒绝快照 NULL 行 | 基线库该列 `is_nullable=NO`；引擎快照行按设计写 `metric_id=NULL` | 复用 WP-B 候选第 4 段（`DROP NOT NULL`）；正式取舍（放宽列 vs 引擎补哨兵 metric）由 WP-B/权威复核 |
| 3 | `hse_assessment_event_log` 缺失 | dump 无表；DDL 在 `server/sql/sprint_assessment_auto_init.sql` | 复用 WP-B 候选第 5 段建表（唯一键 `(event_type,event_key)` + 禁止删除触发器） |
| 4 | 补充：`hse_assessment_metric_rule` 缺失 | dump 无表；DDL 在 `server/sql/_132_hse_assessment_metric_rule.sql` | WP-C 候选文件 1 补建空表 |
| 5 | 补充：`hse_sanwei_score_monthly` 缺失 | dump 无表；DDL 在仓库脚本 `migrate-sanwei-analysis.js`（该脚本硬编码 G 盘路径，仅抽取其定义） | WP-C 候选文件 2 建空表（不回填业务分数） |
| 6 | `employee.employment_relation / leave_date` 缺失 | 基线库无列；resolver/视图查询读取 | 复用 WP-B 候选第 2 段补列 |

WP-B 候选迁移：`F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift.sql`（WP-C 只读引用，未修改 B 的 worktree；B 未产出独立 HANDOFF.txt，按其 evidence 日志与 SQL 文件核对）。

> 双底座口径：上述候选结构均为对齐仓库既有代码/DDL 的隔离库修复，未新建正式业务考核结果数据；扣分行只由规则引擎事件驱动产生，未手工 INSERT。

## 6. 夹具说明（fixture，非规则引擎产物）

种子脚本：`evidence/wp-c-assessment/seed-fixture-sprint12-assess.sql`（回读日志 `seed-fixture-apply.log`）。

- 周期：`SP12-2026-12`（2026-12-01 ~ 2026-12-31，`in_progress`）。
- 员工：
  - `SP12-E001`（emp 3）Sprint12 Violator，保洁员，**登记为考核对象**；
  - `SP12-E002`（emp 4）Sprint12 NonTarget，保洁员，**未登记为考核对象**（负向用例）；
  - `SP12-E003`（emp 5）Sprint12 Manager，乡镇作业中心经理，登记为考核对象；
  - `SP12-E004`（emp 6）Sprint12 Admin，登录账号绑定。
- 账号：`sprint12_admin`（admin）、`sprint12_manager`（hse_manager），口令合成 `Sprint12-Test-2026`。
- 类别上限夹具：`三违管理` / `manager` / max 40（考核配置，非扣分结果）。
- 规则：沿用 dump 既有 `VIOLATION003`（`adapter_key=violation_record`，`enabled`，`deduct_score=1.00`，指标 `HSE-KPI-SAF-001`，周期有效窗口覆盖 2026-12-29）。`VIOLATION001/002` 无 `adapter_key`、无指标编码，未接入 violation_record 适配器（见 §7.4）。

**规则引擎产物**（非夹具）：`hse_assessment_deduction` 扣分行、`hse_assessment_event_log` 事件行、快照刷新——均由事件触发引擎产生。

## 7. E2E 场景与结果

环境：隔离 Express 15822；证据见 `case*-create.json`、`case*-deduction.txt`、`eventlog`、`deduction-association.txt`、`final-fingerprint.txt`。

### 7.1 用例 A：考核对象本人，正常三违（应扣分）

- 请求：`POST /api/violations`，violatorId=3（E001 目标），类型 `安全防护`，等级 `一般`，行为 `未戴安全帽`。
- 响应：创建成功，violation id=2（`caseA-create.json`）。
- 引擎产物：扣分行 id=1（`caseA-deduction.txt`）：
  - `target_id=1` → 目标员工 `employee_id=3 / Sprint12 Violator / 保洁员`；
  - `source_table=violation_records`，`source_id=2`，`metric_code=HSE-KPI-SAF-001`，`deduction_source=auto`，`suggested_score=1.00`，`review_status=pending`，`is_transmission=f`；
  - `source_detail.kind=violation_event`，`ruleName=三违管理责任`，`employeeId=3`，`rawScore=1`。
- 事件日志：`VIOLATION_CREATED:2`，status=success，已置 `processed_at`（`caseA-eventlog.txt`）。

### 7.2 用例 B：同一目标第二次三违（累计扣分，应再扣 1 分）

- 请求：violatorId=3，类型 `违规作业`，等级 `严重`，行为 `违规使用工具`；violation id=3（`caseB-create.json`）。
- 引擎产物：扣分行 id=2，`target_id=1 / employee_id=3`，`source_id=3`，`suggested_score=1.00`（`caseBC-deduction.txt`）。
- 累计：E001 共 2 条自动扣分行，合计 `suggested_score=2.00`。

### 7.3 用例 C：非考核对象（负向，**不**扣分）

- 请求：violatorId=4（E002，未登记为考核对象），类型 `劳动纪律`，等级 `一般`；violation id=4（`caseC-create.json`）。
- 结果：**未产生任何扣分行**；deduction 仍为 2 行，均归属 E001（`caseBC-deduction.txt` / `final-fingerprint.txt`）。适配器本人路径在 `targetOrNull` 找不到目标即跳过。

### 7.4 规则匹配口径核对

- 接入 violation_record 适配器的仅 `VIOLATION003`；其 `condition_mode=simple`、`condition_expr` 为空，分值按非公司检查固定 1 分/条（适配器 `scoreFor`）。用例 A/B 类型/等级不同但同属 `violation_records` 窗口记录，命中同一规则、分值一致，与规则当前配置相符。
- `VIOLATION001/002` 未配置 `adapter_key` 与指标，不在本链路生效；未误匹配。
- 隔离库未构造「规则条件明确不满足」的独立夹具（现有规则条件表达式为空）；负向有效性由「非考核对象不扣分」覆盖。

### 7.5 幂等（重复事件不重复扣分）

探针：`evidence/wp-c-assessment/idempotency-probe.js`，两次直接 `consume('VIOLATION_CREATED', { violationId:2 })`（已处理过的事件）。

- 两次均返回 `{"ok":false,"reason":"duplicate-event","eventKey":"VIOLATION_CREATED:2"}`；
- 扣分行按 `source_id` 分组：`2 → 1 行`、`3 → 1 行`，重复触发前后不变（`idempotency-probe.log`）。

### 7.6 扣分对象 / 责任人员关联核对

- 两条扣分行的 `target_id` 均指向目标名册中 employee 3（`deduction-association.txt`）；`source_detail.employeeId` 与目标员工一致；`is_transmission=false`，未写入上级/传导链字段。
- 责任人员/管理人员关联（直属上级、岗位传导）：本隔离库未配置组织/责任链，且 `VIOLATION003.transmission_config` 无 `by_violator_position` 映射，resolver 不被触发；该子链 **NOT_RUN**（§9）。

### 7.7 考核合计回读（快照重算）

探针：`evidence/wp-c-assessment/recalc-probe.js`（触发周期重扫 + 逐目标重算，`recalc-probe.log`）。

- 目标 1（E001，保洁员）：快照 `hse_assessment_score` `deduction_total=2.00`、`original_score=100.00`、`final_score=98.00`；目标 `score_auto=98.00`、`score_total=98.00`、`grade=A`。
- 合计与 2 条自动扣分行 suggested 合计 2.00 一致。
- 目标 2（E003，乡镇作业中心经理）：重算失败，`relation "driver_three_violation" does not exist`（§9）；其快照未刷新。

### 7.8 重启后一致性

- 重启前指纹（`restart-before.txt`）：deduction 2 / 合计 2.00、event_log 2、score 1、violation 4。
- 停止 Express（PID 45396）→ 重启（PID 47756，15822）→ 回读（`restart-after.txt`）：四项计数与扣分行逐行一致；重启后再次跑幂等探针（`idempotency-probe-after-restart.log`）仍为 duplicate-event、不新增扣分。

### 7.9 定向单测

命令：`npx jest assessmentTargetIntegration.unit.test.js w2-b-violation-identity.unit.test.js employee-violations-lookup.unit.test.js`（`unit-test-run.log`）。

- 结果：**3 个 suite、17 个测试全部 PASS**（用时 110.66s）。
- 仓库内无独立的 `assessmentScoringEngine` / ruleEngine adapter 单元测试文件；与扣分引擎直接对应的覆盖以本次隔离库 E2E 为准。其余需要完整 schema/台账的集成测试未在本工作线执行。

## 8. 事务边界与并发（诚实记录，未伪造回滚结论）

- **业务记录与事件处理分离**：`violation_records` 落库是独立已提交事务；事件发布为异步 `setImmediate`，不在同一事务内。
- **扣分落库与快照刷新非单事务**：`deductionWriter.upsert`（插扣分）与 `recalculateTarget`（刷新快照/目标分）之间未在代码层包一个显式 DB 事务；实测在 `hse_sanwei_score_monthly` 缺失期间，扣分行已提交而快照/目标分未刷新（预检证据：补建空表前 `deduction_total=0.00`、`score_auto=null`）。即当前实现存在「扣分已落、快照未刷新」的中间态，需依赖定时补偿/重算收敛。
- **去重依赖预检 + 事件唯一键**：`hse_assessment_deduction` 上**没有**针对 `(cycle_id, target_id, metric_id, source_table, source_id)` 的 DB 唯一约束；防重复扣分依赖引擎存在性预检 + `event_log` 唯一键。并发同事件由事件唯一键串行化；两个并发消费同一新事件时，预检与插入之间无 DB 唯一兜底，属于**纵深防御缺口**，建议后续补 DB 唯一索引（列入 §9 建议）。
- **失败用例**：未在隔离库构造「约束违反导致扣分插入回滚」的受控场景；上述中间态为真实观察，不代表存在完整回滚保证。

## 9. 未闭环项与双底座依赖清单

| 编号 | 缺口 | 类型 | 证据/位置 | 处置建议 |
|---|---|---|---|---|
| D1 | `driver_monthly`、`driver_three_violation` 台账表缺失，经理岗目标重算中断 | 外部台账导入表；仓库 `server/sql` 未检索到其 CREATE 定义 | `recalc-probe.log`：`relation "driver_three_violation" does not exist` | 需权威方提供正式 DDL 与导入口径；WP-C 未自行编造 |
| D2 | `hse_violator_name_resolution` 缺失 | 公司查处扣分归因表；仅当 sanwei 候选镇非空时查询 | 空台账下未触及 | 权威补齐；隔离库空表不影响工人目标链 |
| D3 | 管理人员/岗位传导扣分链未验证 | 规则配置缺 `by_violator_position`；隔离库无组织/责任链 | `violationAdapter.js` 传输分支；`VIOLATION003.transmission_config` | 待组织名册与责任链夹具就绪后补传导 E2E |
| D4 | 扣分复核（approved/rejected）与关闭撤销扣分行未闭环 | 状态机属 Sprint-11 范围；隔离库三违记录停留 `待处理`，未到 `待复查/已关闭` | `violationService.review`（`violationService.js:1349`）；`onViolationClosed → removeAutoDeduction` | Sprint-11 主链已 PASS；WP-C 未重复验证撤销事件 |
| D5 | 类别上限钳制未在有界场景实测 | 夹具上限 40，实际扣分 2 分远未触顶 | `categoryCap.js`；`category_limit` 夹具 | 待构造超上限夹具再验证钳制 |
| D6 | `VIOLATION001/002` 规则未接入适配器 | 无 `adapter_key`/指标编码 | §7.4 | 规则归属侧确认是否应启用 |
| D7 | 并发同事件无 DB 唯一兜底 | 见 §8 | `hse_assessment_deduction` 索引清单 | 建议补业务去重唯一索引 |
| D8 | 事件 `VIOLATION_CREATED:3` 在隔离库一次处理中缺失 | 环境冷启动 DB 连接超时（5432ms），事件日志 INSERT 失败降级；其后 `:4` 事件重扫补出 source_id=3 扣分行 | `server.err.log`：`Connection terminated due to connection timeout` | 属隔离环境抖动；生产需观察连接池与重试 |

## 10. 偏离主线与安全声明

- 未修改 `main`、PR #7、Wave2/集成分支及其他 worktree；未推送远端；未部署、切流、写飞书/COS/WPS/生产。
- 候选迁移均为 `pending-approval` 状态，结构归属 WP-B/权威迁移复核；不回填任何业务扣分/分数。
- 报告区分：实测证据（§7 各场景、单测、重启回读）、仓库代码阅读（§4、§8）、说明性材料（§9 依赖判断）。无手工 INSERT 扣分结果冒充引擎产物；无伪造测试/远端提交/数据库证据。

## 11. 证据索引（`F:\hse-sprint12\evidence\wp-c-assessment\`）

| 文件 | 内容 |
|---|---|
| `login-admin.json` / `admin.token.txt` | 管理员登录响应与令牌（隔离库） |
| `seed-fixture-sprint12-assess.sql` / `seed-fixture-apply.log` | 夹具种子脚本与回读 |
| `caseA-create.json` / `caseB-create.json` / `caseC-create.json` | 三违登记 API 响应（目标/二次/非目标） |
| `baseline-counts.txt` | 登记前基线计数 |
| `caseA-deduction.txt` / `caseBC-deduction.txt` | 扣分行回读 |
| `caseA-eventlog.txt` | 事件幂等日志回读 |
| `caseA-score.txt` | 补建台账前快照行（metric_id NULL 可落库） |
| `deduction-association.txt` | 扣分对象/员工/规则关联核对 |
| `target-snapshot.txt` | 目标快照（补建台账前，score_auto 为空） |
| `recalc-probe.js` / `recalc-probe.log` | 重算探针与结果（工人 98.00/A；经理目标失败原因） |
| `idempotency-probe.js` / `idempotency-probe.log` | 重复事件幂等探针（重启前） |
| `idempotency-probe-after-restart.log` | 重启后幂等复跑 |
| `restart-before.txt` / `restart-after.txt` | 重启前后指纹对照 |
| `final-fingerprint.txt` | 最终库内指纹 |
| `unit-test-run.log` | 定向单测输出（3 suite / 17 PASS） |
| `candidate-migration-apply.log` | WP-C 首批候选应用日志 |
| `apply-b-candidate.log` | WP-B 候选迁移应用日志 |
| `apply-sanwei-ledger.log` | sanwei 台账空表候选应用日志 |
| `server.out.log` / `server.err.log` | 隔离 Express 运行/错误日志（含环境超时与台账缺失 42P01） |
| `api-deduction-detail.json` | 现有 BI 口径扣分明细接口回读（默认事故类别，非三违汇总口径） |

## 12. 未执行 / 未闭环声明

- 未执行：经理岗目标合计、传导/上级扣分、扣分复核撤销、类别上限触顶钳制、并发竞争同事件的 DB 唯一约束验证。
- 未连接生产库与任何外部写通道；隔离库之外的数据未被修改。
- 本报告不构成生产 READY 结论；生产放行须待 §9 依赖补齐并经独立验收。

## 13. 整合注记（Sprint-12 收口阶段补记，2026-12-29）

- 本报告 §2/§5 记录的 WP-C 候选文件 `20261229_wpc_assessment_chain_candidate.sql`、`20261229_wpc_sanwei_ledger_candidate.sql`（commit `b2da76c`）在收口阶段已由 WP-B（Schema/迁移唯一 owner）并入其有序候选链并**退役**（主线上 `b2da76c` 两文件已删除，见主线提交 `35155ba`）。
- 当前有效候选链（pending-approval，需独立审批）：`server/sql/pending-approval/20261229_sprint12_schema_drift.sql`（01，含 event_log / category_limit.target_role / score.metric_id 可空 / menus.is_deleted / employee 两列）→ `server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql`（02，含 hse_assessment_metric_rule / hse_sanwei_score_monthly / category_limit 运行期列），配对 rollback 见 `server/sql/pending-approval/rollback/`。详见 `SPRINT12-MIGRATION-CLOSURE.md` §4.2/§4.3 与 `evidence/wp-b-migration/HANDOFF.txt`。
- 本报告 §7 的 E2E 结果基于当时隔离库应用后的等价结构；收口阶段 WP-B 在 `test_hse_sprint12_mig_v2` 对 01→02→幂等→down02→down01→up01→up02 全链往返与 WP-C 就绪性探测（category_limit 按 target_role 查询、score NULL metric_id 插入、event_log 插入、metric_rule/sanwei 插入）验证通过（`evidence/wp-b-migration/roundtrip-v2-evidence.json`、`verify-assessment-readiness-v2.log`）。WP-C 的 E2E 断言未在 v2 链上整体重放——该点如实标注为「v2 链仅做结构往返 + 就绪探测，未重跑三违 E2E」。
