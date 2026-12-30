# FIX03 WP-A · 自动考核入口全量清单（A1）

> 基线：`8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（FIX02 候选 HEAD）
> 范围：`server/`（不含前端、不含 tests、不含独立 CLI 验证脚本的运行态）。
> 开关：`HSE_AUTO_ASSESSMENT_ENABLED`，仅 trim+小写后严格 `'true'` 启用；缺失/空串/`yes`/`on`/`1`/`false` 一律关闭（fail-closed）。
> 列含义：入口(file:line) → 调用者 → 触发条件 → DB 写入目标 → FIX02 既有保护 → FIX03 整改后状态。

## 1. 统一开关与 backfill 授权上下文（新增/加固）

| 入口(file:line) | 作用 | FIX03 状态 |
|---|---|---|
| `server/config/autoAssessmentGate.js:52` `isAutoAssessmentEnabled()` | 读取 env 判定开关 | 沿用 FIX02，fail-closed |
| `server/config/autoAssessmentGate.js:68` `isBackfillAuthorizedOperator()` | 白名单角色判定（admin/system_admin/hse_manager） | 新增 |
| `server/config/autoAssessmentGate.js:83` `createManualBackfillAuthorization()` | 受信入口内部签发 backfill 授权上下文（角色+业务来源+有效期 10min） | 新增 |
| `server/config/autoAssessmentGate.js:124` `isValidManualBackfillAuthorization()` | 校验授权上下文结构/角色/有效期/业务来源 | 新增 |
| `server/config/autoAssessmentGate.js:137` `resolveBackfillMode()` | 解析执行模式：仅有效授权上下文为 backfill；`executionMode/backfill/historical/force` 等字符串参数一律忽略；伪造对象 rejected | 新增 |

## 2. 事件服务（发布 / 消费 / 补偿重放）

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/assessmentEventService.js:81` `publish()` | violationService:1013/1243/1391、hazardRectificationService:201/247/251/477、accidentService 等 | 三违登记/删除/关闭、隐患超期/整改、事故等业务事件 | `hse_assessment_event_log`（入队） | 有（:84） | 沿用；关闭态 `return false`，不入队 |
| `services/assessmentEventService.js:106` `consume()` | publish 异步回调、worker/补偿 | 事件登记后分发 | `hse_assessment_deduction`(auto)、`hse_assessment_target` 快照、事件状态 | 有（:108） | 沿用；关闭态不登记、不分发 |
| `services/assessmentEventService.js:267` `retryPendingEvents()` | 调度器/补偿 | 领取 pending/stale 事件重放 | 事件状态、扣分/快照 | 有（:272） | 沿用；关闭态 skipped |
| 事件处理器 `applyDeduction/onViolationCreated/onViolationClosed/onHazardOverdue/onHazardResolved/onAccidentVeto`（:365/:396/:519/:531/:576/:591） | consume 内部分发 | 仅 consume 通过后到达 | auto 扣分/撤销/快照 | 上游 consume 闸门 | 叠加防御：底层 `addAutoDeduction/removeAutoDeduction` 再次 fail-closed（见 §3） |

## 3. 规则引擎主编排 / 自动原语

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/ruleEngine/engine.js:135` `runCycleAdapters()` | gridUnchecked、eventService、runCycleAutoDeductions、脚本 | 扫描适配器产出扣分/撤销意图并落库 | `hse_assessment_deduction`、`hse_assessment_target` 快照、规则运行记录 | 有（LIVE 判定） | 加固：`resolveBackfillMode` 决定模式；伪造 auth 403；字符串 `executionMode` 不再绕过；LIVE 受开关保护；有效授权 backfill 不受开关拦截 |
| `services/ruleEngine/engine.js:371` `runCycleAutoDeductions()` | gridUnchecked、调度器、脚本 | 全部自动扣分门面 | 同上 | 有 | 加固：仅透传 `backfillAuth`，不再透传字符串 `executionMode` |
| `services/assessmentScoringEngine.js:202` `addAutoDeduction()` | 事件处理器、补填路 | 自动扣分原语 | `hse_assessment_deduction`(auto) | 无 | FIX03 新增 fail-closed：关闭态返回 `null`，零查零写 |
| `services/assessmentScoringEngine.js:301` `removeAutoDeduction()` | 事件撤销处理器 | 自动撤销原语 | `hse_assessment_deduction`(auto 软删) | 无 | FIX03 新增 fail-closed：关闭态返回 `false`，零查零写 |
| `services/assessmentScoringEngine.js:498` `recalculateCycle()` | scoringService.executeScoring、脚本 | 批量快照重算 | `hse_assessment_target` 快照/版本 | 无 | FIX03 加固：LIVE 受开关保护；接受有效 `backfillAuth`；伪造 auth rejected；关闭态返回 skipped 数组 |
| `services/assessmentScoringEngine.js:740` `fillMissingDeductionsForTarget()` | 历史补填、脚本 | 从源台账补扣 | `hse_assessment_deduction`(auto) | 无 | FIX03 新增 fail-closed：关闭态 `{ added:0, skipped:'auto-assessment-disabled' }`，零 SQL |
| `services/assessmentScoringEngine.js:795` `fillMissingDeductionsLegacy()` | ForTarget 回退、脚本 | 旧硬编码补扣 | 同上 | 无 | FIX03 新增 fail-closed（同 ForTarget） |
| `services/assessmentScoringEngine.js` `recalculateTarget()` | 人工审核/驳回/调整/解锁、引擎后置、候选撤销 | 单对象快照重算 | `hse_assessment_target` 快照、`hse_assessment_score` | 人工闭环需要 | 保持放行（人工闭环 + 人工撤销回滚使用）；不产生新扣分/撤销/传导 |

## 4. 网格缺巡扣分服务

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/gridUncheckedDeductionService.js:51` `syncGridUncheckedDeductions()` | scoringService、调度器 runGridCheck、importExcelService:1356、人工解锁 deductionService:703 | 网格缺次扫描 | `hse_assessment_deduction`(auto) | 有（LIVE 判定） | 加固：`resolveBackfillMode` 判定；伪造 auth 403；字符串 `executionMode` 忽略；LIVE 受开关保护；授权 backfill 透传 `backfillAuth` |

## 5. 月度评分服务（HTTP 门面）

| 入口(file:line) | 路由 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/assessmentMonthlyScoringService.js:40` `executeScoring()` | `POST /api/hse/assessment-monthly/scoring/execute`（routes/.../main.js:44） | 人工触发当期自动评分 | 自动扣分、快照、周期状态 | 无（FIX02 残留：按 end_time 隐式派生 backfill） | FIX03 修复：删除日期隐式 backfill 旁路；关闭态 fail-closed 返回 `403 / AUTO_ASSESSMENT_DISABLED`；忽略请求体 `executionMode/backfill/historical/force` |
| `services/assessmentMonthlyScoringService.js:150` `executeBackfillScoring()` | `POST /api/hse/assessment-monthly/scoring/backfill`（main.js:47，`requireRole(admin,system_admin,hse_manager)` + 审计中间件） | 人工历史补录（显式授权入口） | 授权上下文下的扣分/快照、`hse_assessment_audit_log`(HISTORICAL_BACKFILL) | 不存在 | FIX03 新增：服务层白名单角色二次校验 + 必填业务来源 + 审计留痕（操作者 id/姓名/角色/来源/周期/结果）；服务端内部签发 `backfillAuth`；普通用户伪造参数 403 |
| `services/assessmentMonthlyScoringService.js:320` `recalculateScoring()` | `POST /scoring/recalculate`（main.js:49） | 人工清空旧评分数据 | 清空 auto 扣分/评分行、周期复位 | 人工流程 | 保持放行（人工管理动作，不产生新自动扣分/撤销/传导） |
| `services/assessmentMonthlyScoringService.js:286` `getScoringProgress()` | `GET /scoring/progress/:cycleId` | 只读 | 无 | — | 只读，不受开关影响 |

## 6. 责任传导服务

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/assessmentMonthlyChainService.js:26` `generateChain()` | `POST /chain/generate`（main.js:69） | 三违直属上级传导 | `hse_responsibility_chain`、`hse_assessment_deduction`(chain_transmission)、评分行 | 有（:30，409 拒绝） | 沿用；关闭态不写传导 |
| `listChainRelations()` | `GET /chain/relations` | 只读 | 无 | — | 只读 |

## 7. 考核调度器

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/assessmentScheduler.js:189` `runDailyCheck()` | cron、补偿 | 周期状态/超期校验、事件重放 | 事件重放、扣分/快照 | 有（:192） | 沿用 |
| `services/assessmentScheduler.js:255` `scanOverdueDeductions()` | cron | 超期三违扫描 | 自动扣分 | 有（:258） | 沿用 |
| `services/assessmentScheduler.js:384` `runGridCheck()` | cron | 网格缺巡批量同步 | 自动扣分 | 有（:387） | 沿用 |
| `services/assessmentScheduler.js:430` `initAssessmentScheduler()` | app.js:825 启动 | 注册定时任务 | 无（注册动作） | 有（:433，关闭态不注册） | 沿用 |
| `services/assessmentScheduler.js:58` `createScheduledCycles()` / `:84` `autoCreateAndSyncCycle()` | 调度兜底、HTTP 自动生成周期 | 创建周期/考核对象名册 | `hse_assessment_cycle`、`hse_assessment_target` | 无 | 不属扣分/撤销/传导/快照写入；HTTP 入口 `hse:training:create` 守卫；保持现状 |

## 8. 喂数 / 台账导入调度与导入服务

| 入口(file:line) | 调用者 | 触发条件 | DB 写入目标 | FIX02 保护 | FIX03 状态 |
|---|---|---|---|---|---|
| `services/monthlyLedgerImportScheduler.js:52` `runMonthlyLedgerImport()` | cron（init:105） | 每月 1 号导入安全文化/三违月度台账（喂 safety_culture / sanwei_excel 适配器） | `hse_safety_culture_monthly`、`hse_sanwei_score_monthly` 等源台账 | 无 | FIX03 新增：关闭态 `{ skipped:true, reason:'auto-assessment-disabled' }`，不喂数 |
| `services/trainingLedgerAutoInitScheduler.js:51` `runAutoInit()` | cron（init:155） | 每月 1 号自动生成培训台账（喂 training_ledger 适配器） | `hse_training_ledger_monthly` 源台账 | 无 | FIX03 新增：关闭态 `{ skippedRun:true, reason:'auto-assessment-disabled' }` |
| `services/wpsGridSyncScheduler.js:30` `runPull()` | cron（init:55） | WPS 多维表格 → PG 网格巡查台账（喂 grid_unchecked / sanwei_candidate 适配器） | `grid_inspection_records` 源台账 | 无 | FIX03 新增：WPS 双闸通过后再查自动考核开关；关闭态 skipped |
| `services/importExcelService.js:1335` 导入后联动 | 导入完成确认 | 台账导入后自动缺巡同步 | 自动扣分 | 有（:1335 开关判断） | 沿用；关闭态不联动网格同步 |
| `routes/import.js` / `routes/import/main.js` / `routes/hse-employee/import.js` | HTTP 导入 | 人员/车辆等手工导入 | 源主数据 | 不直接写考核结果 | 不向考核服务透传 `executionMode/backfill` |
| `services/assessmentMonthlyExportService.js:277` `importDeductions()` | `POST /import/deductions`（main.js:85，`hse:training:create`） | 人工批量导入扣分明细（source=IMPORT） | `hse_assessment_deduction`(manual 系 IMPORT) | 人工流程 | 保持放行（人工导入，非自动通路）；不经引擎/事件/传导 |

## 9. 人工扣分 CRUD / 审核 / 调整 / 解锁（人工闭环，关闭态必须正常）

| 入口(file:line) | 路由 | 写入目标 | 状态 |
|---|---|---|---|
| `services/assessmentMonthlyDeductionService.js:123` `createDeduction()` | `POST /deductions` | manual 扣分行、评分行、审计 | 保持放行（人工登记） |
| `:375` `approveDeduction()` | `POST /deductions/approve` | 审核状态、人工快照重算 | 保持放行 |
| `:440` `rejectDeduction()` | `POST /deductions/reject` | 驳回状态、快照重算 | 保持放行 |
| `:569` `adjustDeduction()` | `POST /deductions/adjust` | 调整记录、扣分状态、快照重算 | 保持放行 |
| `:644` `unlockDeduction()` | `POST /deductions/:id/unlock` | 仅 auto 网格明细可解锁；解锁后 LIVE 网格同步（关闭态自动跳过，不产生新扣分） | 保持放行 |
| `:241` `updateDeduction()` / `:336` `deleteDeduction()` | 草稿态更新/删除 | manual 行 | 保持放行 |

## 10. 事件订阅 / Worker / 启动入口

- `app.js:91-94` 加载四类调度器；`app.js:825-831` 启动时调用 `init*`。考核调度器注册受开关保护；喂数调度器注册受 `SCHEDULER_ENABLED` 控制，任务执行体内部再受自动考核开关保护（见 §8）。
- 未发现独立 outbox/worker 进程直接调用扣分/快照/传导服务；事件异步消费在 `publish` 的 `setImmediate` 内，受 `publish/consume` 双重闸门。

## 11. 独立 CLI / 验证脚本（不挂载到 Express，非 HTTP 生产入口；仅登记）

| 脚本 | 说明 | 备注 |
|---|---|---|
| `server/backfill-accident-veto.js` | 事故否决补录 CLI | 独立手动脚本；调用 `runCycleAdapters`，受引擎 LIVE 闸门约束 |
| `server/scripts/verify_metric_source_injected.cjs:71/:80` | 指标源注入验证 | 验证脚本 |
| `server/scripts/_ruleEngine/health_check_daily.js:93` | 引擎 dryRun 健康检查 |  dryRun |
| `server/scripts/p2b1e0804*_tests.cjs`、`p2b1e0804r2/r4/r4fix/syncgate`、`e2e-rulelayer.js`、`tmp_dryrun.js` | 历史集成/ dryRun 验证脚本 | 非运行态；不纳入生产链路 |

## 12. 路由/控制器参数透传扫描结论

- 全仓 routes/controllers grep `executionMode|execution_mode|backfill|historical|force|business_source`：考核链路未将请求体/query 中的上述参数透传为自动通路开关；唯一新增的 `business_source` 为补录必填业务来源字段。
- `aiAnalysisTaskController.js:95` 的 `force` 为 AI 建议缓存跳过，与考核无关。
