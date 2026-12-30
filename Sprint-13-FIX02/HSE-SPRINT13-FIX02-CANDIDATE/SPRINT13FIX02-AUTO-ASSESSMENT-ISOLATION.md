# HSE-Sprint-13-FIX02 WP-A · 首批范围与自动考核隔离 — 交付报告

> 任务：HSE-SPRINT13-FIX02-WP-A「首批范围与自动考核隔离（最高优先级）」
> 分支：`fix02/wp-a`；工作树 `F:\hse-sprint13-fix02-gate\worktrees\wp-a`
> 范围：在生产代码层实现默认关闭、fail-closed 的自动考核隔离开关；关闭态零自动扣分 / 自动撤销 / 自动传导 / 自动快照更新；人工业务完全不受影响；隔离 PostgreSQL 三场景实测；提交到 `fix02/wp-a`。

## 1. 结论摘要

| 项 | 状态 | 证据 |
|---|---|---|
| 全仓自动考核入口定位与生产触发清单 | PASS | 见 §4；代码 `server/config/autoAssessmentGate.js`、§6 探针覆盖 9 条自动通路 |
| 生产代码层 fail-closed 开关（默认关闭） | PASS | `server/config/autoAssessmentGate.js:30,47,65` |
| 关闭态零自动扣分 / 撤销 / 传导 / 快照更新（默认/缺失/异常三场景） | PASS（本机隔离库实测） | 探针 52/52 断言通过；`evidence/wp-a/probe-auto-gate-result.json` |
| 人工业务（三违登记/整改/复核/关闭、人工考核/人工评分）不受影响 | PASS（本机隔离库实测） | 人工 MANUAL 行落库 + 人工重算快照成功；§6.4 |
| 全量单元测试 | PASS | 168 套件 / 2795 测试全部通过；`evidence/wp-a/jest-full-unit.log` |
| 隔离库真实 PG 验证 | PASS（隔离库 `test_hse_fix02_wpa`，非生产） | §6；`evidence/wp-a/db-fingerprint.txt` |
| 外部真实环境验证 / 生产准入 / 生产发布 | NOT_RUN | 未连 5432 / 55432 / 55433 / 腾讯云 / 生产；未启动 Express；未推送、未合并 |

**总体状态：PASS_WITH_GAPS（本机代码与隔离库实测通过；生产准入、外部真实环境验证、独立验收均 NOT_RUN，不得据此判生产 READY）。**

## 2. 基线与提交追溯

| 项 | 值 |
|---|---|
| 基线 HEAD | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| 基线 tree | `5c5812029ec2bd9b5cfd6be4313460eb714039c4` |
| 基线 parent | `8cfd53aaae317137937c6b639b27dc9e9f538800` |
| 本轮提交 HEAD | `96418ae03f8c6ff26992956f7962c17d79e6d32b` |
| 本轮 tree | `e0586bcde3d190d608ba395aef285da3cdd403e4` |
| 本轮 parent | `a585862f3b0b275b8f7bcd4ae52072dafd94230c`（基线，未偏离主线） |
| 提交信息 | `fix(fix02-wp-a): 自动考核 fail-closed 隔离开关（默认关闭，人工业务不受影响）` |
| 改动规模 | 14 文件，+383 / -30（含 t3 审计 JSON 行号重生成） |

未 push、未合并、未改 main / PR#7；未触碰候选工作树 `F:\hse-sprint13-fix02-gate\worktrees\candidate`；未读写并发会话目录 `F:\hse-sprint13-fix02`。

## 3. 隔离边界（设计口径）

### 3.1 被本开关隔离的自动通路（关闭态全部 fail-closed 早退）
- 事件发布 / 登记 / 分发 / 补偿重放；
- 规则引擎 LIVE 自动适配扫描与落库（含自动撤销、自动传导、快照重算触发）；
- 网格长「未检查/未巡查」自动扣分同步；
- 三违责任传导自动生成；
- 考核调度器：每日校验（全量重算 + 事件补偿重放 + 超期扫描）、网格缺巡校验、超期/未关闭/逾期/缺席扫描；
- 台账导入后的自动缺巡联动同步。

### 3.2 不经本开关、保持可用的人工业务
- 三违人工登记 / 整改 / 复核 / 关闭 / 撤销候选确认；
- 人工考核扣分登记（`deduction_source='manual'`）、人工审核通过 / 驳回 / 调整 / 解锁；
- 人工评分触发的快照汇总重算（`recalculateCycle` / `recalculateTarget`，仅对既有已落库行汇总，不产生新扣分）；
- 人工历史补录入口 `executionMode='backfill'`（显式人工触发，旁路本开关）；
- 周期 / 名册等考核配置 provisioning（不产生扣分）。

### 3.3 明确不在本轮改写的既有通路（边界声明）
- `server/services/assessmentScoringEngine.js` 内 `fillMissingDeductionsForTarget / fillMissingDeductionsLegacy`：仅被既有单测覆盖，生产链路当前未调用；未纳入本轮开关（见 §9 缺口 G-2）。
- `server/services/assessmentService.js`（Sprint6.5-B 旧模块）：仅内存聚合展示，无 DB 扣分写入。
- `server/scripts/_*.js` 一次性维护脚本：非运行时入口，不在生产触发面。
- WPS 网格台账双向同步调度（`wpsGridSyncScheduler`）：反向 PG→WPS 写入已由既有硬封禁（REVERSE_WRITE_ENABLED 恒 false）封禁，不产扣分；本轮不改动。

## 4. ① 生产触发清单（全仓定位结果）

### 4.1 启动期调度器（`server/app.js:823-831`）

| # | 调度器（app.js 引用） | 自动考核相关性 | 本轮处置 |
|---|---|---|---|
| 1 | `initHealthCheckScheduler`（app.js:823） | 员工健康检查，与考核扣分无关；内置禁用 | 不动 |
| 2 | `initAssessmentScheduler`（app.js:825） | 月度自动考核：每日校验（全量重算 + 事件补偿重放 + 超期扫描）、网格缺巡校验、周期自动创建 | **纳入开关**：关闭态不注册 cron，三条扫描通路早退 |
| 3 | `initWpsGridSyncScheduler`（app.js:827） | WPS↔台账同步；反写已硬封禁，不产扣分 | 不动（既有硬封禁保持） |
| 4 | `initMonthlyLedgerImportScheduler`（app.js:829） | 每月自动导入台账（安全文化 / 三违），仅喂数，不直写扣分 | 不动（喂数侧；扣分由被隔离的适配器侧产生） |
| 5 | `initTrainingLedgerAutoInitScheduler`（app.js:831） | 每月自动初始化培训台账（默认完成），仅喂数 | 不动（同上） |

### 4.2 事件驱动源（`assessmentEventService.publish` → `consume` → 规则引擎）

| 事件类型 | 发布点（文件:行） | 本轮处置 |
|---|---|---|
| `VIOLATION_CREATED` | `server/services/violationService.js:1013` | 发布/消费纳入开关 |
| `VIOLATION_DELETED` | `server/services/violationService.js:1243` | 同上 |
| `VIOLATION_CLOSED` | `server/services/violationService.js:1391` | 同上 |
| `ACCIDENT_CREATED` | `server/services/accidentService.js:2119` | 同上 |
| `HAZARD_OVERDUE` | `server/services/hazardRectificationService.js:201,251` | 同上 |
| `HAZARD_RESOLVED` | `server/services/hazardRectificationService.js:247,477` | 同上 |
| `TASK_DONE` | `server/services/hseTasksService.js:132` | 同上 |
| `TASK_OVERDUE` | `server/services/hseTasksService.js:212` | 同上 |
| `TRAINING_FAILED` | `server/services/trainingPlanService.js:283` | 同上 |
| `RESP_MISSING` | `server/routes/hse-responsibility-forms.js:166` | 同上 |
| `RESP_SIGNED` | `server/routes/hse-responsibility-forms.js:194,254` | 同上 |

### 4.3 HTTP 端点（月度考核路由 `server/routes/hse-assessment-monthly/main.js`）

| 端点 | 行 | 性质 | 本轮处置 |
|---|---|---|---|
| `POST /cycles/auto-generate` | main.js:23 | 周期自动创建（配置，不扣分） | 不纳入扣分开关（provisioning） |
| `POST /scoring/execute` | main.js:44 | 人工「执行评分」：内部先跑自动缺巡同步，再人工汇总快照 | 自动缺巡同步纳入开关；人工快照汇总保留 |
| `POST /scoring/recalculate` | main.js:46 | 人工快照重算（汇总既有行） | 保留（人工评分闭环） |
| `POST /chain/generate` | main.js:66 | 三违责任传导自动生成 | **纳入开关**：关闭态返回 409 停用描述符 |
| 台账上传后联动 | `server/services/importExcelService.js:1335` | 导入后自动缺巡同步 | **纳入开关**：关闭态跳过联动同步 |

### 4.4 规则引擎自动适配（`server/services/ruleEngine/engine.js:32-46`）

- 统一门面 `AUTO_DEDUCTION_ADAPTERS`：`grid_unchecked`、`violation_record`、`training_ledger`、`driver_monthly`、`driver_three_violation`、`transfer_check`、`safety_culture`、`sanwei_excel`、`accident_veto`、`sanwei_candidate`。
- 已注册但未进门面：`violation_unrectified`（备建，激活前零影响）。
- LIVE 门面入口 `runCycleAdapters` / `runCycleAutoDeductions` 已纳入开关（engine.js:140）。

## 5. ② 开关实现（fail-closed）

### 5.1 统一判定模块
`server/config/autoAssessmentGate.js`
- `ENV_KEY = 'HSE_AUTO_ASSESSMENT_ENABLED'`（:30）
- `resolveAutoAssessmentGate(env)`（:47）：返回 `{ enabled, reason, envKey, raw }`；`reason ∈ enabled | missing | invalid`。
- `isAutoAssessmentEnabled(env)`（:65）：布尔判定，默认读 `process.env`。

**判定口径（fail-closed）**：
- 仅当取值 trim + 小写化后严格等于 `'true'` 才启用（`TRUE`、` True ` 归一化后同样启用）；
- 缺失（`undefined` / `null` / 空串 / 纯空白）→ `missing`，关闭；
- 异常取值（`1` / `yes` / `on` / `0` / `false` / `truex` 等）→ `invalid`，关闭；
- 纯函数，不读库、不发副作用；env 可注入，便于离线三态单测。

### 5.2 隔离落点（代码位置）

| 通路 | 文件:行 | 关闭态行为 |
|---|---|---|
| 事件发布 | `server/services/assessmentEventService.js:84` | `publish` 直接返回 `false`，不入队、不调度消费 |
| 事件消费 | `server/services/assessmentEventService.js:108` | 返回 `{ ok:false, reason:'auto-assessment-disabled' }`，不登记事件日志、不分发 |
| 事件补偿重放 | `server/services/assessmentEventService.js:272` | 返回 `{ replayed:0, failures:0, items:[], skipped:'auto-assessment-disabled' }`，不领取 |
| 规则引擎 LIVE 门面 | `server/services/ruleEngine/engine.js:140` | 早退 `{ ok:false, reason:'auto-assessment-disabled', scanned:0, assessed:0, affected:0, details:[], skipped:[], adapters:[] }`；`backfill` 旁路 |
| 网格缺巡同步 | `server/services/gridUncheckedDeductionService.js:51` | 早退 `{ ok:false, skipped:'auto-assessment-disabled', ... }`；`backfill` 旁路 |
| 责任传导生成 | `server/services/assessmentMonthlyChainService.js:30` | 返回 `{ __t:'error', code:409, message:'自动责任传导已停用（fail-closed）；人工考核闭环不受影响' }` |
| 调度器注册 | `server/services/assessmentScheduler.js:433` | 关闭态不注册任何 cron，仅记录停用日志 |
| 调度器每日校验 | `server/services/assessmentScheduler.js:192` | 早退 `{ skipped:'auto-assessment-disabled' }` |
| 调度器超期扫描 | `server/services/assessmentScheduler.js:258` | 早退，统计全 0 + `skipped` |
| 调度器网格校验 | `server/services/assessmentScheduler.js:387` | 早退 `{ skipped:'auto-assessment-disabled' }` |
| 导入联动同步 | `server/services/importExcelService.js:1335` | 关闭态跳过整段台账导入后缺巡同步 |
| 配置示例 | `server/.env.example`（新增 `HSE_AUTO_ASSESSMENT_ENABLED=false` 段） | 文档化口径与解锁前置条件 |

### 5.3 开关优先级
`initAssessmentScheduler` 中，自动考核开关优先于既有 `SCHEDULER_ENABLED`：开关关闭时，无论 `SCHEDULER_ENABLED` 取值如何，均不注册定时任务。其余服务点在函数入口判定，不依赖上层是否误调。

## 6. ③ 真实隔离 PostgreSQL 验证

### 6.1 环境（组织者分配的专属隔离集群）
- 实例：`127.0.0.1:55434`，用户 `postgres`，trust 认证，PG 17.10；二进制 `D:\PostgreSQL\17\bin`。
- 实测库：`test_hse_fix02_wpa`（本线自建，非他线库）。
- 模板 dump：`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（pg_restore 恢复，177 张 public 表）。
- 在隔离库依次应用既有候选/基础 SQL（均为仓库既有文件，本轮未改写）：
  - `server/sql/pending-approval/20261229_sprint12_schema_drift.sql`
  - `server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql`
  - `server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql`
  - `server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql`
  - `server/sql/_131_hse_assessment_standard.sql`（考核标准表基础结构）
- 未连接 5432 / 55432 / 55433 / 腾讯云 / 生产；未启动 Express；未占用 15851–15853。

### 6.2 探针与断言
- 探针：`evidence/wp-a/probe-auto-gate.js`（独立 Node 脚本，自定义断言，非 Jest）；结果：`evidence/wp-a/probe-auto-gate-result.json`；日志：`evidence/wp-a/probe-auto-gate.log`。
- 夹具：`evidence/wp-a/seed-fixture-fix02-wpa.sql`（周期 `FIX02-WPA-2026-12`、考核对象 SP10-E002、三违夹具记录）。
- 每条自动通路在三场景下均断言「fail-closed 早退描述符」；并统一断言：自动扣分行=0、传导行=0、事件日志 0 行、快照 `score_version / score_auto / score_total` 与基线一致。

### 6.3 三场景结果

| 场景 | env 取值 | 开关判定 | 事件日志 | 自动扣分 | 传导行 | 快照版本 |
|---|---|---|---|---|---|---|
| A · 默认（未配置） | `<unset>` | `missing` | 0 | 0 | 0 | 未变（ver=1） |
| B · 配置缺失（空串） | `''` | `missing` | 0 | 0 | 0 | 未变（ver=1） |
| C · 配置异常 | `'yes'` | `invalid` | 0 | 0 | 0 | 未变（ver=1） |

场景 A 各通路返回描述符（B/C 同构）：

| 通路 | 返回 |
|---|---|
| `publish` | `false` |
| `consume` | `{ ok:false, reason:'auto-assessment-disabled' }` |
| `retryPendingEvents` | `{ replayed:0, failures:0, skipped:'auto-assessment-disabled' }` |
| 引擎 LIVE | `{ ok:false, reason:'auto-assessment-disabled' }` |
| 网格缺巡 | `{ ok:false, skipped:'auto-assessment-disabled' }` |
| 责任传导 | `{ __t:'error', code:409 }` |
| `runDailyCheck` / `runGridCheck` / `scanOverdueDeductions` | `{ skipped:'auto-assessment-disabled' }` |

**断言汇总：52 项全部通过（`allPass:true`）。**

### 6.4 人工业务不受影响（开关保持关闭态下执行）
- 人工登记扣分：`deductionService.createDeduction` 成功落库，`deduction_source='manual'`，`is_transmission=false`，`review_status='pending'`，`suggested_score=2.00`。
- 人工重算快照：`scoringEngine.recalculateTarget` 成功（`ok:true`）。
- 人工流程后复核：非 manual 扣分 0、传导行 0。

### 6.5 终态指纹（隔离库）
见 `evidence/wp-a/db-fingerprint.txt`：

```
tables=177
deductions_total=1
deductions_non_manual=0
deductions_transmission=0
events=0
targets=1
violations_target=1
```

即：隔离库内仅 1 条人工 MANUAL 扣分；无自动扣分、无传导、无事件残留。

## 7. 单元测试证据

| 套件 | 结果 | 日志 |
|---|---|---|
| 新增开关三态单测 `config/__tests__/autoAssessmentGate.unit.test.js` | 7 passed | 见全量日志 |
| 新增关闭态隔离行为单测 `services/__tests__/autoAssessmentDisabled.unit.test.js` | 12 passed | 见全量日志 |
| 既有 LIVE 链路单测（engine / eventService / scheduler）显式开启开关后保持绿 | 38 passed | 见全量日志 |
| 全量 Jest（`npx jest --runInBand`，NODE_ENV=test） | **168 套件 / 2795 测试全部通过**，exit 0 | `evidence/wp-a/jest-full-unit.log` |

说明：既有 `engine.unit.test.js` / `assessmentEventService.unit.test.js` / `assessmentScheduler.unit.test.js` 覆盖 LIVE 自动通路，已在 `beforeAll` 显式 `HSE_AUTO_ASSESSMENT_ENABLED='true'`；关闭态三态与隔离行为由新增专项单测覆盖，未删除任何既有用例。

## 8. 安全 / 凭据扫描

- 扫描器：`deploy/ci/secret-scan.mjs`（全仓文本，高置信度规则，输出脱敏）。
- 结果：`evidence/wp-a/secret-scan-result.json`（文本结果，`FINDINGS_COUNT=629`，均为仓库既有文档/旧版默认弱口令历史项；本轮新增/改动文件 **0 命中**，未引入任何凭据、密钥、个人信息或生产地址）。
- `server/` 下无遗留未跟踪 `.env`；`.env.example` 仅新增开关说明，无敏感值。

## 9. 未完成 / 缺口 / 风险

| 编号 | 缺口 | 说明 | 后续建议 |
|---|---|---|---|
| G-1 | 外部真实环境验证 NOT_RUN | 本轮仅隔离库探针；未对接真实测试环境与真实用户流 | 待 WP-B 可靠性隔离实测通过后，在独立测试环境复跑三场景 |
| G-2 | `fillMissingDeductions*` 历史补扣路径未挂开关 | 该函数当前生产链路未调用，仅既有单测覆盖；若后续重新接入，需同样经过开关或显式 backfill 旁路 | WP-B/后续接入时复核归属 |
| G-3 | 喂数侧调度（台账导入 / 培训台账初始化）未随开关停用 | 它们只写台账喂数表，不直写扣分；扣分产生在被隔离的适配器侧。若产品要求「关闭态连台账喂数一并停」，需另行裁决 | 交产品/架构确认 |
| G-4 | 人工「执行评分」内的快照汇总在关闭态仍会重算既有行 | 属人工评分闭环所需；仅汇总已落库行，不产生新扣分/撤销/传导。与「零自动快照更新」的边界已在 §3.2 声明 | 若要求关闭态连人工汇总快照也冻结，需单独裁决 |
| G-5 | 解锁条件未在本轮落地 | 开关重新打开需满足：WP-B 可靠性隔离实测 PASS + 经理岗权威台账到位或书面豁免 + 候选迁移入账本 + 独立验收签字；之后由运维显式置 `HSE_AUTO_ASSESSMENT_ENABLED=true`，按「功能开关 + 角色授权 + 公告」三步灰度 | 解锁动作不在本 WP 执行 |
| G-6 | 未做整进程崩溃 / SIGKILL 残留恢复演练 | 事件补偿 stale 收敛路径沿用 FIX01 既有实现，本轮未复演进程级崩溃 | 后续 WP 补进程级演练 |

## 10. 改动文件清单（本轮提交 `96418ae`）

| 文件 | 类型 | 说明 |
|---|---|---|
| `server/config/autoAssessmentGate.js` | 新增 | fail-closed 开关判定模块 |
| `server/config/__tests__/autoAssessmentGate.unit.test.js` | 新增 | 开关三态单测 |
| `server/services/__tests__/autoAssessmentDisabled.unit.test.js` | 新增 | 关闭态隔离行为单测（9 条通路 + backfill 旁路） |
| `server/services/assessmentEventService.js` | 修改 | publish/consume/retryPendingEvents 隔离 |
| `server/services/ruleEngine/engine.js` | 修改 | LIVE 适配门面隔离；backfill 旁路 |
| `server/services/gridUncheckedDeductionService.js` | 修改 | 网格缺巡同步隔离；backfill 旁路 |
| `server/services/assessmentMonthlyChainService.js` | 修改 | 责任传导 409 停用 |
| `server/services/assessmentScheduler.js` | 修改 | cron 注册与三条扫描通路隔离 |
| `server/services/importExcelService.js` | 修改 | 导入后自动缺巡联动隔离 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | 修改 | 显式开启开关以覆盖 LIVE 链路 |
| `server/services/__tests__/assessmentScheduler.unit.test.js` | 修改 | 同上 |
| `server/services/ruleEngine/__tests__/engine.unit.test.js` | 修改 | 同上 |
| `server/.env.example` | 修改 | 文档化 `HSE_AUTO_ASSESSMENT_ENABLED` 口径 |
| `server/db/audit/t3-schema-compat-audit.json` | 修改 | 新增 require 行导致行号漂移后重生成（脚本 `audit-t3-schema-compat.cjs` 产出） |

## 11. 证据索引（`F:\hse-sprint13-fix02-gate\evidence\wp-a\`）

| 证据 | 路径 |
|---|---|
| 探针脚本 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\probe-auto-gate.js` |
| 探针结果（52 断言） | `F:\hse-sprint13-fix02-gate\evidence\wp-a\probe-auto-gate-result.json` |
| 探针运行日志 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\probe-auto-gate.log` |
| 夹具种子 SQL | `F:\hse-sprint13-fix02-gate\evidence\wp-a\seed-fixture-fix02-wpa.sql` |
| 隔离库指纹 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\db-fingerprint.txt` |
| 全量单测日志 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\jest-full-unit.log` |
| 库恢复日志 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\pg_restore.log` |
| 凭据扫描结果 | `F:\hse-sprint13-fix02-gate\evidence\wp-a\secret-scan-result.json` |

## 12. 收尾声明

- 本轮仅在分支 `fix02/wp-a` 提交；未 push、未合并、未改 main / PR#7 / Wave2 集成分支。
- 未操作生产数据库、Cloudflare、Nginx、WPS、飞书、G 盘及 D 盘原始微信小程序；未部署、未切流、未扩大授权、未安装软件、未改动既有 PG 服务及数据目录。
- 隔离库 `test_hse_fix02_wpa` 为本线自建，含探针夹具残留（1 周期 / 1 名册 / 1 三违夹具 / 1 人工 MANUAL 扣分）；未 DROP 其他 WP 库。
- 本报告结论区分：本机代码与隔离库实测（PASS）、外部真实环境验证（NOT_RUN）、生产准入（NOT_RUN）；代码通过 / 单测通过 / 隔离库探针通过均不等于生产 READY。
