# SPRINT13-WP-C · 并发与幂等一致性报告（CONCURRENCY）

> 任务：HSE-SPRINT13-WP-C-ASSESSMENT
> 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`
> 隔离库：`127.0.0.1:55432 / test_hse_sprint13_assess`（PG17，trust）；Express 冒烟端口 15832（收尾已停服、端口已释放）。
> **总体状态：PASS_WITH_GAPS** —— 两层并发去重（事件日志唯一键 + 扣分业务唯一索引）与 23505 收敛代码、定向单测已落地；隔离库 N=10 并行消费同周期扫描实测仅落 2 条生效扣分、无重复业务键；跨连接锁等待/吞吐基准未测量（GAP）。

---

## 1. 并发模型与两层去重

### 1.1 第一层：事件日志唯一键（事件不被重复消费）

- 表 `hse_assessment_event_log` 既有唯一键 `uq_assessment_event (event_type, event_key)`。
- 同一业务事件（同 `event_type + event_key`）并发重复 `consume`：第一条 INSERT 落库；第二条 INSERT 命中 23505，返回 `{ ok:false, reason:'duplicate-event' }`，不再进入分发。
- 事件键由 `buildEventKey(type, payload)` 按业务主键构造（violationId / rectificationId / accidentId / meetingKey / gridInspectionKey 等）。
- 在线实测：`VIOLATION_CREATED:2` 连投两次，第二次返回 `duplicate-event`，生效扣分行数不增加（`probe-compensation.log` §1）。

### 1.2 第二层：扣分业务唯一索引（并发兜底，本轮新增）

- 事件模式 `uq_deduction_event_bizkey`、月度模式 `uq_deduction_monthly_bizkey`（部分唯一索引，仅约束 `is_deleted=FALSE`）。
- 即使上层预检/事件层出现漏放（例如跨周期重放、多事件源同记录），同业务键的第二条生效扣分 INSERT 被 DB 唯一约束拦截（23505）。

### 1.3 23505 竞态收敛（代码落点）

- `deductionWriter.upsert`：预检 SELECT 与 INSERT 之间的竞态窗口内，INSERT 捕获 23505 → 回查既有行 → 按 `revived / updated / noop / locked` 幂等收敛；回查仍无行则原样抛出（fail-closed），非唯一键错误（如连接断开）直接上抛。
- `assessmentScoringEngine.addAutoDeduction`（遗留事件链）：INSERT 捕获 23505 → 视为已存在返回 `null`，不再抛 500。
- 人工锁定行（approved/adjusted）不被并发自动扫描覆盖。

## 2. 并发场景逐项口径（代码层）

| 场景 | 去重口径 | 预期最终态 |
|---|---|---|
| N 个并行请求/worker 消费同一新事件 | 事件唯一键先序列化；首个分发，其余 duplicate-event | 该事件仅一条扣分链落库 |
| 同事件重放（补偿/定时重扫） | writer 预检命中既有行 → noop/updated；DB 唯一索引兜底 | 不产生第二条生效扣分 |
| 同记录改挂他人 | 适配器撤销旧归属人扣分，对新归属人产出新意图 | 旧行软删/复活收敛，不重复 |
| 并发写同周期同对象同类别多条 | 业务唯一索引按 cycle+target+source+kind(+deductKey) 去重 | 生效行唯一 |
| 传导扣分 | target_id 入键，传导对象不同即不同行；本人行与传导行不互冲突 | 各目标各一条 |

## 3. 在线并发实测（隔离 PG 55432，N=10）

探针：`F:\hse-sprint13\evidence\wp-c-assessment\probe-concurrency.js`；日志：`F:\hse-sprint13\logs\probe-concurrency.log`。

- 方式：同一周期 `cycle_id=1`，`Promise.all` 起 N=10 路并行 `runCycleAdapters(cycleId, { adapterKeys:['violation_record'] })`。
- 10 路返回：全部 `ok=true, assessed=1, affected=2`（无一路报错、无一路空结果）。
- 并行后 DB 直读生效扣分行：

| source_id | emp | 生效行数 n |
|---|---|---|
| 2 | 3 | 1 |
| 3 | 3 | 1 |

- 生效行总数 **2**，与串行扫描一致；重复业务键组 **0**（`duplicate bizkeys: []`）。
- 结论：N=10 并行消费同周期扫描，DB 业务唯一索引兜底下最终仅落 2 条生效扣分，未产生半套扣分或重复扣分。

## 4. 定向单元测试（mock DB，已通过）

套件 `server/services/ruleEngine/__tests__/deductionWriter.unit.test.js` 并发竞态段：

- 事件模式 INSERT 命中 23505 → 回查既有行 → `noop`，仅一条被拒 INSERT，不重复插入、不抛错。
- 23505 回查仍无既有行 → 异常数据，向上层抛出（fail-closed）。
- 非唯一键冲突（ECONNREFUSED）→ 直接抛出，不收敛。

套件 `server/services/__tests__/assessmentEventService.unit.test.js`：

- 新事件：登记 pending → 分发成功 → applied。
- 唯一键 23505 → duplicate-event，不再分发、不回写。
- 登记 DB 失败（非唯一键冲突）→ fail-closed 抛错，不分发。
- 补偿重放：成功置 applied，失败计入 failures；超 maxRetries 不被选中。

> 单测为 mock 层竞态收敛验证；在线 N=10 已实测去重收敛（§3），跨连接锁等待/吞吐基准未测量（§6 GAP）。

## 5. 唯一约束与既有口径的兼容性

- 软删行不进唯一约束；复活复用原行 UPDATE，不与新 INSERT 冲突。
- 月度模式 `source_id IS NULL`，身份键走 `source_detail->>'deductKey'`（含 cycleId + employeeId）。
- 未改动 WP-B 已归属的 01/02 迁移；新索引独立候选文件，待 WP-B 并入。

## 6. 逐项状态表

| # | 项目 | 状态 | 说明 / 证据 |
|---|---|---|---|
| C1 | 事件层唯一键序列化 | PASS | 基线 `uq_assessment_event`；重复事件 23505 → duplicate-event（单测 + 在线 `probe-compensation.log`） |
| C2 | 扣分事件模式唯一兜底 | PASS | `uq_deduction_event_bizkey` 已在隔离库建成并回读 |
| C3 | 扣分月度模式唯一兜底 | PASS | `uq_deduction_monthly_bizkey` 已在隔离库建成并回读 |
| C4 | writer 23505 竞态收敛 | PASS | 回查既有行幂等收敛，定向单测 3 例通过 |
| C5 | 遗留事件链 23505 收敛 | PASS | `addAutoDeduction` 23505 → null |
| C6 | 真实 N 并行消费者/worker 同事件 | PASS | N=10 并行后生效 2 行、无重复业务键（`probe-concurrency.log`） |
| C7 | 多进程/跨连接竞态测量 | NOT_RUN | 未做事务隔离级别、锁等待与吞吐基准观测 |
| C8 | 并发下人工锁定保护 | PASS_WITH_GAPS | locked 行不被并发覆盖/软删（代码/单测）；在线并发锁定场景未实测 |

## 7. 残留风险与 GAP

- 事件唯一键解决「同一事件不重复消费」；扣分唯一索引解决「同业务键不重复落库」。两者不能替代业务正确性校验（分值、类别上限、岗位归属由规则引擎负责）。
- 预检 SELECT 与 INSERT 之间的窗口由 DB 唯一索引兜底；未做跨连接并发吞吐/锁等待基准。
- N=10 为单进程内 Promise.all 并行；多进程/多 worker 跨连接同时抢占同一新事件的真实分布式竞态未在线演练（C7）。
