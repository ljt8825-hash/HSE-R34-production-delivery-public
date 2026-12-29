# Sprint-11 工作线 A · 三违闭环 E2E 报告（A2）

- 工作线：HSE-SPRINT11-WP-A-ACCIDENT-VIOLATION / A2（三违）
- 分支：`sprint11/wp-a-accident-violation`（worktree `F:\hse-sprint11\worktrees\wp-a-accident-violation`）
- 基线 HEAD：`797b607cbdef6a12f4dba7f7d12eaeb241499e97`
- 本次提交：`e045735dccb9ed7ab0cab2d0a8619b14d03f292b`（仅事故迁移 SQL，未改三违 JS）
- 证据目录：`F:\hse-sprint11\evidence\wp-a-accident-violation\`
- 报告日期：2026-12-29

## 一、结论与状态

| 验收项 | 状态 | 说明 |
|---|---|---|
| 发现登记 → 责任人处理 → 整改反馈 → 复核 → 关闭 真实 E2E | PASS | 三违记录 id=2（及补测 id=3）全链路走通，状态机 待处理 → 待复查 → 已关闭。 |
| 持久化 / 责任人员关联 / 操作日志与履历 / 权限边界 / 重启一致性 | PASS | 见第四节、第五节、第六节。 |
| 考核规则与扣分依据（hse_assessment_deduction / 规则表） | PASS_WITH_GAPS（扣分行 NOT_RUN） | 规则库依据已核验；隔离 dump 缺在役周期/考核对象且支撑表存在列与约束漂移，规则引擎适配器未能落库扣分行（0 行），详见第七节。 |

**总体状态：PASS_WITH_GAPS。** 三违业务闭环（登记—处理—整改—复核—关闭）通过；自动扣分链路在本隔离库被支撑表 schema 漂移阻断，未产生扣分行，已如实标注为 NOT_RUN，未伪造扣分结果。

> 状态口径：仅使用 PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。代码通过 ≠ 生产 READY；本次仅隔离库 + 隔离 Express，未触碰生产。

## 二、环境边界（偏离与说明）

- 隔离 PostgreSQL：`127.0.0.1:55432`，库 `test_hse_sprint11_e2e`（Sprint-10 dump 恢复）。
- Express：`15813`（15811/15812 被其它 WP 占用）；合成账号 `sprint11_admin`(admin/emp3)、`sprint11_manager`(hse_manager/emp4)、`sprint11_employee`(employee/emp5，权限负向)。
- 考核基础数据说明：dump 中无在役考核周期、无 `hse_assessment_target` 名册。为让规则引擎具备可扣目标，按「考核配置/名册基础数据」补齐了一条 2026-12 在役周期与一条考核对象（employee_id=5），种子脚本见 `test-fixture-seed-sprint11-cycle-target.sql`、`seed-cycle-target.log`。扣分行若产生，应由规则引擎适配器按规则库自动落库，非手工 INSERT。

## 三、被测对象与规则依据

被测三违记录：

- id=2：类型「安全防护」，一般/中，违规者 SP11-E003(emp5)，处理人 SP11-E004(emp6)，检查人 SP11-E001(emp3)，日期 2026-12-29。
- id=3：类型「行为违规」，一般/低，同一违规者/处理人/检查人（用于补测事件触发后的适配器重扫）。

规则库依据（`hse_assessment_rule`，`source_table='violation_records'`，证据 `violation-rule-basis.txt`）：

| rule_code | rule_name | metric_code | 扣分口径 | 状态 |
|---|---|---|---|---|
| VIOLATION001 | 三违检查未反馈 | — | cumulative，2.00 | enabled |
| VIOLATION002 | 三违信息不完整 | — | cumulative，1.00 | enabled |
| VIOLATION003 | 三违管理责任 | HSE-KPI-SAF-001 | cumulative，1.00；`scope_config={object_type:township,transmission:true}`；`transmission_config={relation:manager,transmission_ratio:1.0}` | enabled |

适配器：`server/services/ruleEngine/adapters/violationAdapter.js`（KEY=`violation_record`，KIND=`violation_event`）；事件入口 `assessmentEventService.onViolationCreated` → `ruleEngine.runCycleAdapters`。

## 四、三违 E2E 步骤与证据索引

| 步骤 | 接口（admin token） | 结果 | 证据 |
|---|---|---|---|
| 1. 发现登记 | `POST /api/violations`（id=2） | HTTP 200，状态「待处理」；违规者/处理人/检查人按员工 ID 权威落键；`checkSource` 由服务端权威判定 | `violation-create.json` |
| 2. 责任人处理（整改反馈） | `PUT /api/violations/2/rectify` | HTTP 200，状态「待复查」，整改说明 + 处理人 emp6 落库，`rectification_time` 落库 | `violation-rectify.json` |
| 3. 复核关闭 | `PUT /api/violations/2/review`（`reviewResult=合格`） | HTTP 200，状态「已关闭」，`review_result=合格`，`review_time` 落库 | `violation-review.json` |
| 4. 详情回读 | `GET /api/violations/2` | HTTP 200，人员关联、状态、复核结果一致 | `violation-detail.json` |
| 5. 证据链回读 | `GET /api/violations/2/evidence-chain` | HTTP 200，`violation` 主体 + `candidate/gridRecord/deductions` + `audits` 结构返回；无候选确认行、无扣分行 | `violation-evidence-chain.json` |
| 6. 补测登记（触发适配器重扫） | `POST /api/violations`（id=3） | HTTP 200，状态「待处理」 | `violation-3-create.json` |
| 7. 补测整改 → 复核 | `PUT /:3/rectify` → `PUT /:3/review` | HTTP 200，状态「已关闭」，`review_result=合格` | `violation-3-rectify.json`、`violation-3-review.json` |

### 4.1 数据库回读（持久化 + 人员关联）

证据：`violation-db-readback.txt`、`violation-db-readback-after-restart.txt`（psql）。

- id=2：`violator_id=5 / violator_name=Sprint11 Violator`，`handler_id=6 / handler_name=Sprint11 Handler`，`inspector_id=3 / inspector_name=Sprint11 Admin`，`status=已关闭`，`review_result=合格`，`rectification_time`、`review_time`、`violation_date=2026-12-29` 齐全。
- id=3：同口径，`已关闭 / 合格`，人员关联一致。

### 4.2 操作日志与履历

证据：`violation-db-readback.txt`（`sys_operation_log`，module=`violations`）。本次链路：

| action | 描述 |
|---|---|
| create | 创建三违记录 |
| check_source_authority | 记录#2 检查来源判定：requested=company / resolved_scope=unknown / effective=null（fail-closed，org-lookup-failed） |
| rectify | 整改三违记录 ID=2 |
| review | 复查三违记录 ID=2 |

## 五、权限边界（负向验证）

| 场景 | 账号/令牌 | 接口 | 结果 | 证据 |
|---|---|---|---|---|
| 非管理员/非 hse_manager 登记 | `sprint11_employee`（employee） | `POST /api/violations` | HTTP 403 `权限不足，无法执行此操作`，未写入 | `violation-permission-deny-employee.txt` |
| 非管理员/非 hse_manager 整改 | `sprint11_employee` | `PUT /api/violations/2/rectify` | HTTP 403 | `violation-permission-deny-employee-rectify.txt` |
| 未认证 | 无 Bearer | `GET /api/violations/2` | HTTP 401 `未提供认证令牌` | `violation-permission-deny-anon.txt` |

- 写端点 `requireRole('admin', 'hse_manager')`；读端点 `READ = requireRole('admin','hse_manager')`；手机端最小放行仅 `POST /`、`GET /:id`、`GET /:id/evidence-chain`，且 `grid_inspector` 行级守卫仅可读本人检查的记录（`server/routes/violations/main.js`）。
- 显式外键先核验存在再落库（`violator_id / handler_id / punisher_id / inspector_id`）；身份不可解析时 fail-closed，检查人/检查来源不被前端自报值信任。

## 六、重启一致性

Express 重启后重新登录回读（`violation-2-after-restart.json`、`violation-3-after-restart.json`）：

- id=2：`已关闭 / 合格`，violator=Sprint11 Violator，handler=Sprint11 Handler，inspector=Sprint11 Admin。
- id=3：`已关闭 / 合格`，人员关联一致。

结论：三违主记录、人员关联、整改/复核时间与状态在重启后回读一致，持久化由 PostgreSQL 承载。

## 七、扣分链路缺口（NOT_RUN，如实记录）

### 7.1 现象

- 事件触发后，`hse_assessment_deduction` 中 `source_table='violation_records'` 扣分行 **0 条**（`violation-db-readback-after-restart.txt` 末尾 count=0）。
- 详情/证据链返回 `deductionStatusInfo.status=history`（历史正式记录，`source_type` 为空，不适用网格候选事件级扣分规则），`ruleActive=false`。

### 7.2 阻断原因（隔离 dump schema / 约束漂移，非本线三违业务代码改动引入）

证据：`violation-deduction-errors.txt`、`express-err-restart.log`。规则引擎在 `VIOLATION_CREATED` 处理中先后遇到：

1. `SELECT max_deduct FROM hse_assessment_category_limit WHERE category=$1 AND target_role=$2`
   → `column "target_role" does not exist`（dump 中 `hse_assessment_category_limit` 无 `target_role` 列，仅有 `category / max_deduct / remark`）。
2. 进入评分快照落库 `INSERT INTO hse_assessment_score (... metric_id ...)` 传 `NULL`
   → `null value in column "metric_id" of relation "hse_assessment_score" violates not-null constraint`（`hse_assessment_score.metric_id` 为 NOT NULL，而 `ensureTargetScoreRecord` 对 `AUTO_TOTAL_SNAPSHOT` 快照行传 `metric_id=NULL`）。
3. 旁路：`hse_assessment_event_log` 表在 dump 中不存在，事件幂等登记降级为不记日志（不阻断主流程，但本周期事件不可幂等回放）。

关键代码位置：
- 类别上限查询：`server/services/assessmentScoringEngine.js`（`hse_assessment_category_limit.target_role`）。
- 评分快照落库：`server/services/assessmentScoringEngine.js` `ensureTargetScoreRecord`（`hse_assessment_score.metric_id` NOT NULL vs 插入 NULL）。
- 三违适配器：`server/services/ruleEngine/adapters/violationAdapter.js`；事件分发：`server/services/assessmentEventService.js` `dispatch / onViolationCreated`。

### 7.3 检查来源（check_source）说明

- 种子员工在 `v_employee_org_full` 无现职组织行、`employee.employment_relation` 列在 dump 中缺失，检查人身份范围解析为 `unknown`，按 fail-closed 规则 `check_source` 有效值置 `null`（前端提交的 `company` 仅进审计留痕，不作扣分依据）。审计日志记录 requested/resolved_scope/effective 三值。
- 该行为符合 E-08-08/09 fail-closed 口径：身份不可解析时不产生责任传递扣分。

### 7.4 未完成 / 后续建议（不在本线代码改动范围）

- 补齐/对齐 `hse_assessment_category_limit.target_role` 与 `hse_assessment_score.metric_id` 约束预期（或在引擎侧为快照行补合法 metric_id），使适配器可落库；该项属考核引擎支撑表，建议由考核引擎线复核，本 WP-A 未擅自修改引擎代码。
- 恢复 `hse_assessment_event_log` 以支持事件幂等回放。
- 在含在役周期与完整考核对象名册、组织/岗位关系的环境中，复跑三违登记→关闭，核验 `hse_assessment_deduction` 落库（规则 VIOLATION003，基准 1 分/次，特殊项目按 `scope_config.company_item_scores`）。

## 八、定向单测

证据：`targeted-jest.log`（同事故线 8 套件 56 用例通过，含 `w2-b-violation-identity.unit.test.js`、`employee-violations-lookup.unit.test.js`）。

## 九、未闭环项清单

1. 自动扣分行：NOT_RUN（隔离 dump 支撑表漂移，0 行；见第七节）。未手工补扣、未伪造 deduction 记录。
2. 网格候选确认链（`grid_candidate` / GRIDVIOL001）：本次登记记录 `source_type` 为空，未进入候选确认扣分路径；`evidence-chain.candidate/gridRecord` 为空属预期。
3. 未做：生产库校验、生产部署/切流、完整组织岗位关系下的责任传递扣分验证。
