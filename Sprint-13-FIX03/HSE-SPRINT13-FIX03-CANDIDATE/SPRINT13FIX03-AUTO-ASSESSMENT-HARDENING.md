# Sprint-13 FIX03 WP-A · 自动考核开关加固报告（AUTO-ASSESSMENT-HARDENING）

- 工作树：`F:\hse-sprint13-fix03-gate\worktrees\wp-a`
- 分支：`fix03/wp-a`
- 基线 HEAD：`8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（= FIX02 候选 HEAD）
- 范围：服务端自动考核通路全量绕封堵；不改前端、不新增业务模块、不新增角色、不改全局认证/JWT/login。
- 状态词：**PASS_WITH_GAPS**（服务层与隔离 PG 探针全过；HTTP 在线 Express 未启动验证；存在 2 项既有种子数据缺陷，见 §7）。

---

## 1. 结论概览

| 项 | 结果 |
|---|---|
| 服务层开关取值口径 | 缺失/空串/`yes`/`on`/`1`/`false` 一律关闭；仅严格 `'true'` 启用（fail-closed） |
| 自动扣分/撤销/传导/快照原语 | 关闭态零写库（`addAutoDeduction`/`removeAutoDeduction`/`fillMissing*`/`recalculateCycle` 均 fail-closed） |
| `executionMode='backfill'` 字符串绕过 | 已废弃：`resolveBackfillMode` 只认服务端内部签发的 `backfillAuth` 上下文；`executionMode/backfill/historical/force` 等外部参数一律忽略；伪造上下文 403 拒绝 |
| 按周期日期隐式 backfill | `executeScoring` 删除日期派生旁路；关闭态返回 403 `AUTO_ASSESSMENT_DISABLED` |
| 人工历史补录 | 改造为显式受信入口 `POST /scoring/backfill`：角色白名单 + 必填业务来源 + 审计 + 内部签发授权 |
| 喂数调度 | 月度台账导入 / 培训台账自动生成 / WPS 网格同步，关闭态跳过并返回 `auto-assessment-disabled` |
| Jest（services 全量） | 9 suites / 112 tests，exit 0（其中 FIX03 新增 29 条） |
| 隔离 PG 探针 | 146 断言全过，exit 0 |

---

## 2. A1 入口清单（摘要）

完整清单见证据：`evidence/wp-a/entry-inventory.md`（含每个入口 file:line、调用者、触发条件、DB 写入目标表、是否受开关保护、整改后状态）。

覆盖范围：`assessmentEventService.js`、`ruleEngine/engine.js` 与 `adapters/*`、`assessmentScoringEngine.js`、`gridUncheckedDeductionService.js`、`assessmentMonthlyScoringService.js`、`assessmentMonthlyDeductionService.js`、`assessmentMonthlyChainService.js`、`assessmentScheduler.js`、`importExcelService.js`、`routes/import.js`、`routes/hse-assessment-monthly/*`、`monthlyLedgerImportScheduler.js`、`trainingLedgerAutoInitScheduler.js`、`wpsGridSyncScheduler.js`、启动/Worker 入口，以及 `server/scripts` 内独立验证脚本。

关键分类：

- **受统一开关保护（自动通路）**：事件 publish/consume/retry、引擎 `runCycleAdapters/runCycleAutoDeductions`、网格缺巡同步、责任传导 `generateChain`、调度器每日校验/网格校验/超期扫描/补偿重放、导入后联动、三个喂数调度、评分引擎自动原语与补扣回填。
- **保持放行（人工闭环，关闭态必须正常）**：人工扣分登记/更新/删除/审核通过/驳回/调整/解锁、`recalculateTarget`、`recalculateScoring`（人工清空旧评分数据）、`importDeductions`（人工批量导入，source=IMPORT）、只读查询/进度/名册。

---

## 3. A2 逐项修复（file:line）

### 3.1 统一开关与 backfill 授权上下文 — `server/config/autoAssessmentGate.js`

| 位置 | 改动 |
|---|---|
| `:34` | 新增角色白名单 `['admin','system_admin','hse_manager']`（既有角色，不新增角色） |
| `:37` | 授权上下文 TTL 10 分钟 |
| `:59-61` `getBackfillAuthorizedRoles()` | 导出白名单只读副本 |
| `:68-71` `isBackfillAuthorizedOperator()` | 角色 fail-closed 校验 |
| `:83-107` `createManualBackfillAuthorization()` | 受信入口内部签发授权上下文；角色不符 403、业务来源缺失 400；含 operator/businessSource/cycleId/有效期 |
| `:114-122` `isValidManualBackfillAuthorization()` | 校验结构 `__kind`/有效期/角色/业务来源 |
| `:137-148` `resolveBackfillMode()` | 仅有效 `backfillAuth` 判定 backfill；外部字符串参数忽略；伪造/过期/角色不符上下文返回 `rejected` |

### 3.2 评分引擎原语 — `server/services/assessmentScoringEngine.js`

| 位置 | 改动 |
|---|---|
| `:209` `addAutoDeduction()` | 关闭态 fail-closed：直接返回 `null`，零查零写 |
| `:303` `removeAutoDeduction()` | 关闭态 fail-closed：直接返回 `false`，零查零写 |
| `:499-504` `recalculateCycle()` | 经 `resolveBackfillMode` 判定；伪造 auth rejected；非 backfill 且关闭态返回 `[{ skipped:'auto-assessment-disabled' }]`；有效授权 backfill 不受开关拦截 |
| `:743` `fillMissingDeductionsForTarget()` | 关闭态返回 `{ added:0, skipped:'auto-assessment-disabled' }`，零 SQL |
| `:798` `fillMissingDeductionsLegacy()` | 同上 fail-closed |
| `recalculateTarget()` | **保持不挂开关**：人工审核/驳回/调整/解锁闭环及人工撤销回滚直接调用，必须放行；不产生新扣分/撤销/传导 |

### 3.3 规则引擎主编排 — `server/services/ruleEngine/engine.js`

| 位置 | 改动 |
|---|---|
| `:136-142` `runCycleAdapters()` | 解构仅取 `backfillAuth`；`resolveBackfillMode(opts)` 判定；伪造 auth 进入 rejected 分支（`:142`） |
| `:154` | LIVE（非 backfill）模式受 `isAutoAssessmentEnabled()` 保护 |
| `:162-163` | 授权 backfill 留 `HISTORICAL_BACKFILL` 操作者/角色/来源日志 |
| `:375` `runCycleAutoDeductions()` | 仅透传 `backfillAuth`，不再透传字符串 `executionMode` |

### 3.4 网格缺巡服务 — `server/services/gridUncheckedDeductionService.js`

| 位置 | 改动 |
|---|---|
| `:52` | 解构仅取 `backfillAuth` |
| `:56-59` | `resolveBackfillMode`；伪造 auth 返回 `{ ok:false, code:403, reason }` |
| `:65-68` | 非 backfill 且关闭态跳过；授权 backfill 透传 `backfill.auth` 给引擎 |

### 3.5 月度评分服务 — `server/services/assessmentMonthlyScoringService.js`

| 位置 | 改动 |
|---|---|
| `:33` | 关闭态错误码 `AUTO_ASSESSMENT_DISABLED`（`data.errorCode`） |
| `:49-77` `executeScoring()` | 删除按周期 `end_time` 日期隐式派生 backfill 的旁路；关闭态 403；忽略请求体 `executionMode/backfill/historical/force`；LIVE 调 `syncGridUncheckedDeductions(cycle_id)` 与 `engine.recalculateCycle(cycle_id)`，不再带字符串模式 |
| `:150-212` `executeBackfillScoring()` | 新增受信补录入口：角色白名单二次校验（`:166`）→ 必填 `business_source`（`:157-158`）→ `createManualBackfillAuthorization`（`:175`）→ 网格同步与 `recalculateCycle` 均透传 `backfillAuth` |
| `:257-263` | 审计 `HISTORICAL_BACKFILL`：操作者 id/姓名/角色/业务来源/周期/结果写既有审计函数 |
| `:275` | 返回体携带 `business_source` |

### 3.6 路由 / 控制器

| 位置 | 改动 |
|---|---|
| `routes/hse-assessment-monthly/main.js:47` | 新增 `POST /scoring/backfill`：`authMiddleware` + `requireRole('admin','system_admin','hse_manager')` + `auditMiddleware('assessment-monthly','HISTORICAL_BACKFILL')`；不接受请求参数模式开关 |
| `controllers/assessmentMonthlyController.js:92` | 新增 `backfillScoring` 薄 handler；`:165` 导出 |

### 3.7 喂数调度

| 位置 | 改动 |
|---|---|
| `monthlyLedgerImportScheduler.js:57-59` | 关闭态 `{ skipped:true, reason:'auto-assessment-disabled' }`，不喂安全文化/三违台账 |
| `trainingLedgerAutoInitScheduler.js:56-58` | 关闭态 `{ skippedRun:true, reason:'auto-assessment-disabled' }`，不自动生成培训台账 |
| `wpsGridSyncScheduler.js:31,34` | WPS 自身 `isEnabled()` 双闸通过后，再查自动考核开关；关闭态 `skipped` |

### 3.8 配置注释 — `server/.env.example`

更新 FIX03 backfill 受信入口与参数忽略口径说明；未新增 env 变量（沿用 `HSE_AUTO_ASSESSMENT_ENABLED`）。

### 3.9 既有开关位复核结论（未改动）

- `assessmentEventService.js:84/108/272`（publish/consume/retry）、`assessmentMonthlyChainService.js:30`（传导）、`assessmentScheduler.js:192/258/387/433`（每日校验/超期扫描/网格校验/调度注册）、`importExcelService.js:1335`（导入后联动）：FIX02 既有闸门保留，本轮复核无遗漏分支。
- 启动入口 `app.js:825-831` 仅注册调度器；考核调度注册受开关保护，喂数调度任务执行体内部再受开关拦截。
- 路由/控制器全仓 grep `executionMode|execution_mode|backfill|historical|force|business_source`：考核链路无外部参数透传为自动开关；`aiAnalysisTaskController.js:95` 的 `force` 为 AI 建议缓存跳过，与考核无关。

---

## 4. A3 隔离 PG 验证（场景 × 断言）

- 隔离库：`127.0.0.1:55435`，库 `test_hse_fix03_wpa`，PG 17.10 trust，用户 `postgres`，密码空；未连 5432/55432/55433/55434/腾讯云/生产。
- 恢复：模板 `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（`pg_restore --no-owner --no-privileges`），按序应用 5 个既有 SQL（见 `evidence/wp-a/setup-db.ps1`、`pg_restore.log`）。
- 探针：`evidence/wp-a/probe-fix03-wpa.js`；结果：`probe-fix03-wpa-result.json`（`assertions:146, passed:146, allPass:true`）；日志：`probe-fix03-wpa.log`；指纹：`db-fingerprint.txt`。

| 场景 | 覆盖内容 | 断言结果 |
|---|---|---|
| A env 缺失 | 开关关闭；publish/consume/retry/引擎 LIVE/引擎 AUTO/网格/传导/每日校验/网格校验/超期扫描/补扣原语/`recalculateCycle` 全部 fail-closed 早退；auto 扣分=0、传导=0、事件日志行数不变、业务表摘要 md5 不变 | 18 条全过 |
| B 空串 `''` | 同 A，关闭态 | 18 条全过 |
| C1/C2/C3 非法值 `yes`/`on`/`1` | 同 A，关闭态（各 18 条） | 54 条全过 |
| D `'false'` | 同 A，关闭态 | 18 条全过 |
| E `'true'` 启用态 | 引擎 LIVE/AUTO/网格/每日校验/网格校验/超期扫描/`recalculateCycle` 未被开关拦截；事件消费通路可运行；产出 auto 行证明开关有效 | 9 条全过 |
| F 自动补扣入口 | `fillMissingDeductionsForTarget`/`fillMissingDeductionsLegacy`、`runGridCheck`、`runCycleAutoDeductions`、事件发布/消费/补偿、传导、快照 | 关闭态并入 A–D；启用态并入 E，无写库绕过 |
| G 人工历史补录 | G1 非白名单角色 403；G2 缺业务来源 400；G3 授权补录成功、返回 `executionMode=backfill`、留 `HISTORICAL_BACKFILL` 审计（操作者 id=1/姓名/角色 admin/业务来源）；G4 普通用户伪造参数被拒 | 10 条全过 |
| H 自动任务直调 | 月度台账喂数 / 培训台账自动生成 / WPS Pull 关闭态跳过（reason=auto-assessment-disabled / disabled） | 3 条全过 |
| I 伪造参数 | 服务直调伪造 `executionMode='backfill'` 被忽略仍按关闭态拒绝；伪造 `backfillAuth` 403；尝试后业务表无写入（md5 不变） | 7 条全过 |
| J 人工 MANUAL 链 | 人工登记 2 条 → 审核通过 → 驳回 → 调整（version 2）→ 快照重算成功；manual 0→2、auto 0→0、传导 0；调整后 status=adjusted、source=manual | 10 条全过 |

**终态指纹**（`db-fingerprint.txt`）：

| 表 | 行数 | 说明 |
|---|---|---|
| `hse_assessment_deduction` | 4 | cycle1 auto=1(pending)、manual=1(adjusted)、manual=1(rejected)；cycle2 auto=1(pending) |
| `hse_assessment_event_log` | 1 | 启用态事件通路 |
| `hse_assessment_target` | 2 | — |
| `hse_assessment_score` | 3 | — |
| `hse_assessment_audit_log` | 7 | CREATE×2、REVIEW_APPROVE、REVIEW_REJECT、REVIEW_ADJUST、GENERATE_CHAIN、HISTORICAL_BACKFILL |
| `hse_responsibility_chain` | 0 | 关闭态/人工链均无自动传导 |

**关键断言**：关闭态自动扣分=0、自动撤销=0、自动传导=0、自动快照变化=0；人工 MANUAL 链正常落库；伪造 backfill 被拒且 DB 无写入；探针未手工 INSERT 任何自动扣分行。

---

## 5. 测试命令 / 退出码 / 计数

工作目录：`worktrees/wp-a/server`

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx jest services/__tests__/autoAssessmentDisabled.unit.test.js services/__tests__/assessmentScoringEngine.fill.unit.test.js services/__tests__/fix03-auto-gate-hardening.unit.test.js services/__tests__/fix03-engine-primitives.unit.test.js services/__tests__/assessmentScheduler.unit.test.js` | 0 | 5 suites / 58 tests passed（`jest-final-check.log`） |
| `npx jest services/__tests__` | 0 | 9 suites / 112 tests passed（`jest-services-all.log`） |

- 新增专项单测：`fix03-auto-gate-hardening.unit.test.js`（取值解析/门面/评分服务/喂数调度）、`fix03-engine-primitives.unit.test.js`（原语 fail-closed）。
- 既有测试更新：`autoAssessmentDisabled.unit.test.js`（伪造字符串被忽略、伪造 auth 403）、`assessmentScoringEngine.fill.unit.test.js`（文件级置 `'true'` 以测 LEGACY 行为）。
- 全量 Jest（非 services 目录）由组织者在集成后统一运行，本轮未跑。

---

## 6. 改动文件与 Diff 统计

提交 `4f77fa6`：15 个文件，`725 insertions(+), 92 deletions(-)`（含 2 个新增测试文件）。

| 文件 | 性质 |
|---|---|
| `server/config/autoAssessmentGate.js` | 修改：授权上下文 + `resolveBackfillMode` |
| `server/services/assessmentScoringEngine.js` | 修改：原语 fail-closed + 补扣回填闸门 + `recalculateCycle` |
| `server/services/gridUncheckedDeductionService.js` | 修改：受信上下文判定 + 403 |
| `server/services/ruleEngine/engine.js` | 修改：门面模式判定 + auth 透传 |
| `server/services/assessmentMonthlyScoringService.js` | 修改：删除日期隐式 backfill + 新增 `executeBackfillScoring` + 审计 |
| `server/controllers/assessmentMonthlyController.js` | 修改：`backfillScoring` handler/导出 |
| `server/routes/hse-assessment-monthly/main.js` | 修改：`/scoring/backfill` 路由 |
| `server/services/monthlyLedgerImportScheduler.js` | 修改：关闭态跳过 |
| `server/services/trainingLedgerAutoInitScheduler.js` | 修改：关闭态跳过 |
| `server/services/wpsGridSyncScheduler.js` | 修改：关闭态跳过 |
| `server/.env.example` | 修改：注释说明 |
| `server/services/__tests__/autoAssessmentDisabled.unit.test.js` | 修改：既有断言更新 |
| `server/services/__tests__/assessmentScoringEngine.fill.unit.test.js` | 修改：既有断言更新 |
| `server/services/__tests__/fix03-auto-gate-hardening.unit.test.js` | 新增 |
| `server/services/__tests__/fix03-engine-primitives.unit.test.js` | 新增 |

---

## 7. 缺口与既有缺陷（披露）

1. **HTTP 在线层未启动验证**：本轮探针场景 I 为服务直调覆盖伪造参数；未在本机临时启动 Express（端口 15865）做在线 HTTP 验证。路由层 `requireRole`/`requirePermission`/`auditMiddleware` 已静态挂载并经既有单测覆盖，但在线请求参数透传/鉴权链路未做端到端 HTTP 断言。集成阶段建议补一次在线 Express 冒烟（关闭态 `POST /scoring/execute` 返回 `AUTO_ASSESSMENT_DISABLED`；普通用户 `POST /scoring/backfill` 403）。
2. **既有种子数据缺陷（非本次改动引入）**：
   - `transferCheckAdapter.js` 在隔离库种子数据下 `invalid input syntax for type date: "2026-12"`（适配器降级为记录错误，不阻断主流程）；
   - `meeting_records` 表不存在，会议缺席扫描跳过。
3. `recalculateScoring`（人工清空旧评分数据）保持不挂开关：属人工管理动作，会删除既有 auto 行，但不产生新的自动扣分/撤销/传导；若后续要求其也受开关约束，需另行评估人工权限边界。
4. `importDeductions`（source=IMPORT）定性为人工批量导入，保持放行；其写入的 IMPORT 明细不经过引擎/事件/传导。
5. 未新增数据库种子/迁移：补录授权沿用既有角色白名单 + 业务来源 + 审计，未改动权限点表结构。

---

## 8. 边界声明

- 未 push、未合并、未修改 main / PR #7 / 其他 worktree；未触碰 `F:\hse-sprint13-fix03`、`F:\hse-sprint13-fix02-gate`（只读参考）。
- 未改前端、未新增业务模块、未新增角色、未改全局认证/JWT/login、未删除失败记录、未造假测试/构建/远端/数据库证据。
- 隔离库之外未操作任何数据库；未启动/遗留 Express 进程；`server/` 下仅存在 `.env.example`，无遗留 `.env`。
- 本报告区分：实测证据（§4 探针指纹、§5 Jest 输出）、代码静态事实（§3 file:line）、说明性材料（§7 缺口判定）。代码通过/测试通过不等于生产 READY；生产准入、外部真实环境验证、用户授权发布为独立阶段。

**最终状态：PASS_WITH_GAPS**

---

## 9. 组织者集成后补充验证（HTTP 在线层冒烟，关闭 §7 缺口 1）

- 集成于候选分支 `integration/hse-sprint13-fix03-final-hardening`（HEAD `21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`）后，组织者在隔离 Express `127.0.0.1:15865`（候选代码）＋隔离 PG `127.0.0.1:55435` / `test_hse_fix03_wpb`（WP-B 合成夹具账号）执行 HTTP 冒烟：**17/17 PASS，exit 0**。
- 证据：`evidence/organizer/probe-http-smoke.js`、`evidence/organizer/http-smoke-result.json`、`logs/http-smoke.log`；环境与夹具：`evidence/organizer/launch-express-fix03-smoke.ps1`。
- 关键断言（HTTP 响应体 `code` 为业务码，HTTP 200 为统一信封）：
  - 关闭态 `POST /api/hse/assessment-monthly/scoring/execute` → `code=403`、`data.errorCode=AUTO_ASSESSMENT_DISABLED`；
  - 请求体携带 `executionMode=backfill / execution_mode=backfill / backfill / historical / force` → 仍 `code=403 AUTO_ASSESSMENT_DISABLED`（伪造参数被忽略）；
  - `POST /api/hse/assessment-monthly/scoring/backfill`：`grid_inspector` / `township_manager` → HTTP 403；`admin` 缺业务来源 / 空白业务来源 → `code=400 BACKFILL_BUSINESS_SOURCE_REQUIRED`；`admin` 授权通过后访问不存在周期 → `code=404`；绑定的 `hse_manager` → `code=404`（路由+服务放行后周期不存在）；未绑定 `hse_manager` → `code=404`（该入口未按组织解析，不返回 200/500；组织收敛口径保留在 WP-B 缺口）；
  - 未认证请求 → HTTP 401；全部被拒请求前后 `hse_assessment_*` / `hse_responsibility_chain` / `sys_operation_log` 指纹零变化。
- 集成修复：WP-A 重写 `server/config/autoAssessmentGate.js` 时丢失 FIX02 `resolveAutoAssessmentGate(env)` 入参及 `reason/raw/envKey` 返回契约，导致既有 `config/__tests__/autoAssessmentGate.unit.test.js` 4 例失败；组织者提交 `21e6c36` 恢复 FIX02 契约（`reason: 'enabled'|'missing'|'invalid'`）并保留 FIX03 fail-closed 口径。修复后全量 Jest 171 suites / 2836 tests 全过（`logs/jest-full-run2.log`）。
