# HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 A：全量 Jest 13 个失败用例修复 — 结果报告

## 结论：**PASS**

- 任务：修复基线 `a622f43a5c79b543365ce56ffa913827f7ab2fd4` 上 `personnel-insurance.unit.test.js`（3 项）与 `import-personnel-behavior.unit.test.js`（10 项）共 13 个日期敏感失败用例。
- 范围：仅修改测试夹具/断言；**未修改任何生产业务规则**；未 skip / only / 降低断言 / 删除用例；未连接或修改生产数据库；未 push、未改 main/PR、未触碰 `G:\hse-dashboard` 或其他 worktree；未杀本地 PostgreSQL 集群（55437/55438/55440）。
- 最终：两个目标套件 199/199 通过；默认全量 Jest（仅 `*.unit.test.js`，mock-only 不连库）177 套件 / 2933 用例全部通过，退出码 0。

## 1. Git 绑定与提交证据

| 项 | 值 |
|---|---|
| 工作目录 | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-a` |
| 分支 | `fix/ac-01-a-jest-dates` |
| 基线 HEAD（Parent） | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 最终提交 SHA | `4fb224e5694911914573c4ecb6359f613f8bc9ce` |
| 提交 Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4`（与基线一致） |
| 提交信息 | HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01-A: 保险人员/导入用例日期夹具改为按当日业务日动态偏移 |
| 工作区状态 | `git status --porcelain` 为空（clean），最终 HEAD 绑定本 worktree |
| 提交文件数 | 2 个（均为测试文件），73 insertions / 49 deletions |

### 修改文件清单（commit 内）

1. `server/__tests__/personnel-insurance.unit.test.js`
2. `server/__tests__/import-personnel-behavior.unit.test.js`

> 说明：Jest 运行过程中 `server/__tests__/fix09-hazard-safe-closure.unit.test.js` 的 `afterAll` 会重写其证据文件
> `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`（测试生成产物，非本次修改）。
> 该文件未纳入提交，已恢复到基线 HEAD 版本，不在本任务交付范围内。

## 2. 复现与测试证据路径

| 阶段 | 命令 | 证据日志 | 退出码 | 结果 |
|---|---|---|---|---|
| 基线复现（修复前） | `npx jest --runTestsByPath __tests__/personnel-insurance.unit.test.js __tests__/import-personnel-behavior.unit.test.js --runInBand` | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\a\logs\01-reproduce-two-files.log` | 非 0（Jest 失败） | 2 套件失败；**13 failed, 186 passed, 199 total**；Time 155.926 s |
| 修复后目标套件 | 同上 | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\a\logs\02-after-fix-two-files.log` | **0** | 2 套件通过；**199 passed, 199 total**；Time 6.428 s |
| 默认全量 Jest | `npx jest --runInBand`（`jest.config.js` `testMatch: ['**/*.unit.test.js']`，mock-only 不连库） | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\a\logs\03-full-jest.log` | **0** | **177 suites passed, 177 total；2933 passed, 2933 total；Snapshots 0；Time 444.075 s**；无 FAIL 套件、无 skipped/pending/todo/disabled |

全量 Jest 摘要（日志尾）：
```
Test Suites: 177 passed, 177 total
Tests:       2933 passed, 2933 total
Snapshots:   0 total
Time:        444.075 s
Ran all test suites.
```
目标两套件在全量日志中均为 `PASS __tests__/import-personnel-behavior.unit.test.js`、`PASS __tests__/personnel-insurance.unit.test.js`。

## 3. 13 项失败清单、根因归类与修复方式

### 3.1 根因归类（共性）

**归类：JS 侧当前业务日比较（非数据库 `CURRENT_DATE` 比较）。**

- 生产 active 判定：`server/services/personnelInsurancePolicyService.js` 的 `isPolicyActiveOnBusinessDay({ isCurrent, startDate, expireDate })`（约 50–57 行），业务日取自 `server/services/businessDay.js` 的 `getBusinessDayStr()`（约 33–44 行），即执行当天上海业务日；有效区间为 `start <= 业务日 <= expire`。
- 触发链路：这些单元测试均 mock 了 `pool`/`client`，SQL 不实际执行，因此**不涉及数据库侧 `CURRENT_DATE`**；失败完全发生在 JS 内存中的日期比较。
- 失效机理：夹具固定到期日 `2027-01-01`，在执行当日业务日 `2027-01-02`（已复核 `getBusinessDayStr()` 返回 `2027-01-02`）之前，`expire < 业务日` → 被判定为非当前有效（inactive）。
- 连锁影响：inactive 事实绕过了生产的冲突门禁与批内接受集合判定（人员写入/直接导入/批量续保/导入 confirm 四条路径），导致预期的重复保单拒绝、批内第二张拒绝、同目标 UPDATE 拒绝、partial 结果等未发生，记录被意外 INSERT/UPDATE。

涉及生产判定位置（只读核验，未改动）：
- `server/services/personnelInsurancePolicyService.js`：`isPolicyActiveOnBusinessDay`、`findActivePolicyConflict`、批量续保 `batchRenewal` 冲突门禁（约 554 行）。
- `server/services/importExcelService.js`：导入 confirm 路径 active 门禁（约 1149–1150 行）。

### 3.2 逐项清单

#### `server/__tests__/personnel-insurance.unit.test.js`（3 项）

| # | 失败用例（describe › test） | 根因链路 | 修复方式 |
|---|---|---|---|
| 1 | 人员保险稳定 ID 联动 › generate-from-pending 写入 employee_id 且重复当前险种被拒绝 | 夹具 `defaultStartDate=2026-01-01`、`defaultExpireDate=2027-01-01`，止期已过期 → 生成事实 inactive，跳过冲突查询，记录落到 INSERT；预期重复拒绝 + 零 INSERT 未达成 | 起止期改为 `fixtureStart`（当日 -30d）/ `fixtureExpire`（当日 +180d），保证生成事实在业务日 active |
| 2 | 直接导入严格校验（任务7）› 重复当前保单（同员工同险种已有当前有效）→ 行失败 duplicate_active_policy | 入参 `startDate=2026-01-01`、`expireDate=2027-01-01` 过期 → inactive，冲突门禁被跳过，发生 INSERT；预期 `failed=1` + `duplicate_active_policy` + 未 INSERT 未达成 | 起止期改为 `fixtureStart`/`fixtureExpire` |
| 3 | 任务11 › 批量续保 DB：SELECT 使用 FOR UPDATE（合并依据在本事务中稳定） | 存量行止期 `2026-06-01`、续保 `policyEndDate=2027-01-01` 均已过期 → 合并事实 inactive，跳过冲突查询；mock 调用队列错位（UPDATE 消费了冲突 mock，`rowCount` 为空）→ 续保事务失败，`res.body.data` 为 null，读 `renewed` 报 TypeError | 存量行起止期与续保止期改为 `fixtureStart`/`fixtureExpire`，合并事实保持 active，mock 序列按设计对齐（BEGIN→SELECT FOR UPDATE→冲突无→UPDATE rowCount=1→COMMIT） |

#### `server/__tests__/import-personnel-behavior.unit.test.js`（10 项）

| # | 失败用例（describe › test） | 根因链路 | 修复方式 |
|---|---|---|---|
| 4 | 通用导入 personnel 真实闭环（任务8）› 不同保单号（P2）也不能绕过重复当前保单检查 → duplicate_active_policy，不 INSERT | 夹具到期 `2027-01-01` 过期 → 行 inactive，冲突查询未发出，意外 INSERT | 起止期改为 `fixtureStart`/`fixtureExpire` |
| 5 | 通用导入 personnel 真实闭环（任务8）› 查重异常 → fail-closed（duplicate_check_failed），该行不写库 | 同上：inactive 跳过查重，异常路径未触发，行被写入 | 同上 |
| 6 | 通用导入同目标 UPDATE 可达（任务9）› 同一当前保单：目标行存在（同 employee+type+policy）且排除目标后无其他冲突 → UPDATE 成功 | 夹具过期 inactive，UPDATE 路径门禁未按设计进入 | 同上 |
| 7 | 通用导入同目标 UPDATE 可达（任务9）› 目标存在 + 另一张当前有效保单 → duplicate_active_policy 拒绝，不 UPDATE | 夹具过期 inactive，外部 active 冲突门禁被跳过 | 同上 |
| 8 | 通用导入批内冲突（任务10）› 同批两张不同保单号同 employee/type active → 第二张 duplicate_active_policy_in_batch（含原始行号） | 首行过期 inactive，未进入批内接受集合，第二张未被判为批内并行当前有效 | 两行起止期改为 `fixtureStart`/`fixtureExpire` |
| 9 | 批内接受集时序与导入结果状态（任务11）› 第1行 INSERT 因 DB active 冲突被拒 → 第2行 UPDATE 该目标以 excludeId 查无其他冲突允许 UPDATE | 夹具过期 inactive，时序/排除目标校验链路未按设计走 | 同上 |
| 10 | 批内接受集时序与导入结果状态（任务11）› 第1行 UPDATE、第2行 INSERT 最终同 key active → 按源行顺序接受 UPDATE、拒绝 INSERT | 同上：inactive 导致批内接受集合未占位 | 同上 |
| 11 | 批内接受集时序与导入结果状态（任务11）› 同一 UPDATE 目标：第1行外部冲突失败不占位，第2行独立校验成功 | 同上 | 同上 |
| 12 | 批内接受集时序与导入结果状态（任务11）› 冲突查询异常行不占 accepted key：后行独立校验成功，响应用安全 reason | 同上 | 同上 |
| 13 | 批内接受集时序与导入结果状态（任务11）› 一成功一失败：outcome=partial、file status partial、文案含部分入库完成、rowErrors 保留 | 夹具过期 inactive，成功/失败混合结果未按设计聚合为 partial | 同上 |

### 3.3 具体修复实现

两个套件均在文件顶部新增基于生产 `getBusinessDayStr()` 的动态日期夹具（不冻结系统时钟）：

```js
const { getBusinessDayStr } = require('../services/businessDay');
const FIXTURE_DAY_MS = 86400000;
function fixtureDate(offsetDays) {
  return getBusinessDayStr(new Date(Date.now() + offsetDays * FIXTURE_DAY_MS));
}
const fixtureStart = fixtureDate(-30);        // 业务日之前 30 天
const fixtureExpire = fixtureDate(180);       // 业务日之后 180 天（确定 active）
const fixtureFutureStart = fixtureDate(60);   // 未来保单：业务日之后 60 天起
const fixtureFutureExpire = fixtureDate(365); // 未来保单：业务日之后 365 天止
```

- 所有表示“当前有效保单”的固定夹具日期替换为动态值；原本断言精确日期的 INSERT 参数断言同步对齐 `fixtureStart`/`fixtureExpire`。
- 起期晚于止期的“非法日期顺序”用例保留反向语义，改为 `fixtureExpire` / `fixtureStart` 反向组合，仍稳定校验 `date_order_invalid`。
- 仅校验日期截断/透传的解析用例，其输入与断言也改为动态值，避免后续随自然日期漂移。
- 未使用 `jest.useFakeTimers`/`setSystemTime` 注入固定业务日；日期由执行当天业务日动态偏移，任意日期执行均保持确定 active/inactive 语义。

## 4. 未执行 / 不在本任务范围（NOT_RUN）

- 数据库集成/E2E 测试（`*.test.js`，需 PostgreSQL，`npm run test:integration` 门控）：**NOT_RUN**。本任务仅覆盖默认 mock-only 单元 Jest；DB 侧 `CURRENT_DATE` 守卫未在本轮重放验证。
- API E2E / 浏览器 E2E / 小程序编译：NOT_RUN。
- 生产环境连接、部署、切流、备份恢复：未执行；生产数据库保持零变更。
- 未推送远端、未修改 main、PR #7、Wave2 分支或任何既有提交。

## 5. 遗留风险与说明

1. 本套件内仍有少量嵌入固定日期的用例：其中位于“冻结系统时钟到 2026-08-05”describe 块内的用例以固定业务日为设计基准，`beforeEach` 冻结 Date、`afterEach` 恢复 real timers，判定是确定的，未改动；直接调用纯函数 `isPolicyActiveOnBusinessDay` 的用例显式传入 `businessDay` 参数，不依赖系统时钟。这些不属于本轮 13 项失败链路。
2. 动态偏移区间（-30d / +180d / +60d / +365d）覆盖正常业务场景；若后续在极特殊时区或跨午夜边界执行，建议以 `getBusinessDayStr()`（上海业务日）为准——夹具已复用该生产函数，与判定口径一致。
3. 全量 Jest 仅收集 `*.unit.test.js`；真实 PG 上的重复保单、并发防重、跨组织权限等仍需在集成/生产准入阶段另行验收。
4. 证据为本地运行日志；未向任何远端仓库上传。

## 6. 复核要点（供主执行人汇总）

- 基线复现 13 failed / 186 passed → 修复后目标套件 199 passed；全量 2933 passed、退出码 0。
- Commit `4fb224e5694911914573c4ecb6359f613f8bc9ce`，Parent `a622f43a5c79b543365ce56ffa913827f7ab2fd4`，仅含 2 个测试文件。
- 未改生产代码、未降断言、未删用例、未连库、未 push。
