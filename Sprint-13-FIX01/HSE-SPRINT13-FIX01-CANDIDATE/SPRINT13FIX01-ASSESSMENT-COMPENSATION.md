# SPRINT13-FIX01 WP-B · 三违自动考核失败补偿与一致性修复 — 补偿报告

> 任务：HSE-SPRINT13-FIX01-WP-B-ASSESSMENT（三违自动考核失败补偿与一致性修复）
> 基线：`integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`）
> 工作分支：`fix01/wp-b-assessment`；交付 commit `57f633c2c622a6ec1d05474481264f1210a04107`（tree `848cc42bc8c6189379f643c534c962ceea9a7c18`，parent `53933c1…`）。未 push、未合并、未改 main / PR#7。
> 隔离 PG：`127.0.0.1:55432`（PG17.10，user=postgres，trust）；实测库 `test_hse_fix01_assess`。未连 5432 / 腾讯云 / 生产。

## 1. 状态回执

| # | 验收项 | 状态 | 证据 / 说明 |
|---|---|---|---|
| 1 | 失败回写 `next_retry_at` SQL 在真实 PG 合法、可落库 | **PASS** | 基线表达式在 PG17 复现 `42883 operator does not exist: timestamp with time zone + text`；修复后 `make_interval(secs => $n)` 成功落库（见 §3 探针 1/2，日志 `wp-b-probe-failure.log`） |
| 2 | 失败事件回写 `failed` / `error_message` / `retry_count` / `last_retry_at` | **PASS**（SQL 级） | 真实库回读：status=failed、error_message 非空、retry_count=1、last_retry_at 已写（`final-state.txt` id=7）；服务级 catch→回写编排由单测覆盖，引擎真实抛错 E2E 见 §8 NOT_RUN |
| 3 | 过期 failed 事件重新进入补偿队列并收敛为 applied | **PASS** | `FAIL-RECOVER`（next_retry_at 已过期）补偿后 applied，retry_count 保留（`wp-b-probe-failure.log` §3） |
| 4 | 未来退避窗口内 failed 事件不被领取 | **PASS** | `FAIL-FUTURE`（next_retry_at = +30min）补偿重放 replayed=0，仍保持 failed（§4） |
| 5 | 重复事件 / 重复重放不重复扣分 | **PASS** | 真实库：首扫落 1 条生效扣分；二次 consume 返回 duplicate-event，生效扣分仍 1 条（`wp-b-probe-happy.log`，`final-state.txt`） |
| 6 | 23505 唯一键冲突收敛为幂等（不抛 500） | **PASS** | 沿用 `deductionWriter` 23505 回查收敛；既有单测覆盖（`deductionWriter.unit.test.js`，见 §6） |
| 7 | 补偿领取并发安全（多 Worker 不重复消费） | **PASS** | 4 路并行 `retryPendingEvents`，仅 1 路领取 4 条，其余 0；总 replayed=4、failures=0（`wp-b-probe-happy.log` §C） |
| 8 | 进程中断 / processing 残留重启收敛 | **PASS_WITH_GAPS** | stale processing 行（claimed_at 过期）被重新领取并收敛 applied（§5）；未做整进程 SIGKILL 后 OS 级重启的端到端演练（见 §8 NOT_RUN） |
| 9 | DB 短暂断连 fail-closed（不静默放行半套扣分） | **PASS** | 指向不可用端口 55999：`consume` 与 `retryPendingEvents` 均抛 `ECONNREFUSED`，不返回静默空结果（`wp-b-probe-disconnect.log`） |
| 10 | DB 断连后自动重连恢复 | **NOT_RUN** | 未在隔离库模拟「断连 → PG 恢复 → 池重连」在线演练；恢复后由每日调度与补偿入口兜底 |
| 11 | 扣分记录 / 快照 / 事件状态单事务原子合并 | **NOT_RUN** | 扣分 INSERT、快照重算、事件状态回写仍为分步 pool 语句，未纳入同一事务；残留窗口见 §8 |
| 12 | 撤销 revoke /  reopen / close 状态一致性（事件侧 legacy CLOSED/UNCLOSED 处理器） | **NOT_RUN** | 本轮未在隔离库重跑事件侧 CLOSED/UNCLOSED 链路；适配器驱动的撤销由 violation 适配器幂等收口，Sprint-13 已在其独立库验证 |
| 13 | 经理岗自动考核（`driver_three_violation` / `driver_monthly` 台账） | **EXTERNAL_BLOCKED** | 权威台账表未交付，未造表、未虚构数据；相关适配器保持依赖外部台账状态 |
| 14 | 全量 Jest 套件 | **NOT_RUN** | 仅运行受影响的 7 个定向套件；全量 Jest 由组织者统一跑 |

## 2. 审计结论与根因（代码位置）

### 2.1 缺陷 A（P0）：失败回写退避时间表达式在真实 PG 不合法

- **基线位置**：`server/services/assessmentEventService.js`（基线 `53933c1`）
  - L170：`next_retry_at=NOW() + ($4 || INTERVAL '1 minute')`
  - L173：参数 `$4` 绑定字符串 `` `INTERVAL '60 seconds'` ``
- **根因**：`$4` 被 node-pg 作为 text 参数绑定。`$4 || INTERVAL '1 minute'` 中 text 与 interval 经 `||` 折叠为 text，最终形成 `timestamp with time zone + text`；PG17 不存在该算子，抛 `42883 operator does not exist`。
- **后果**：分发一旦失败，失败回写 UPDATE 自身报错；原始错误被上抛，但事件行停留在 `pending`，`retry_count=0`、`error_message=NULL`、`next_retry_at=NULL`，退避与失败诊断丢失，补偿难以按预期收敛。
- **真实 PG 复现**（隔离 `test_hse_fix01_assess`）：

  ```sql
  -- 旧形态：$1 为 text 'INTERVAL ''60 seconds'''
  SELECT NOW() + ('INTERVAL ''60 seconds''' || INTERVAL '1 minute');
  -- ERROR: 42883 operator does not exist: timestamp with time zone + text
  ```
  新形态（数字秒 + `make_interval`）：

  ```sql
  SELECT NOW() + make_interval(secs => 60) AS next_retry;  -- 成功
  ```

### 2.2 缺陷 B（P1）：补偿领取无事务 / 行锁，存在多 Worker 重复消费窗口

- **基线位置**：`retryPendingEvents`（基线 L186）为「先 `SELECT … LIMIT` 再逐条处理」，领取与分发不在同一事务、无 `FOR UPDATE SKIP LOCKED`。
- **根因**：多个 Worker（未来多实例 / 调度并发）可在同一时刻读到同一批 pending/failed 事件并各自分发；去重仅靠下游扣分层唯一索引兜底，事件层不保证单次消费。
- **修复**：新增 `claimEligibleEvents()`，单事务内 `FOR UPDATE SKIP LOCKED` 锁定 eligible 行并置 `processing`，COMMIT 后再分发；其余 Worker 的 `SKIP LOCKED` 跳过被占用行。

### 2.3 现状（未在本轮改动的边界）

- 扣分写入（`hse_assessment_deduction`）与快照重算（`hse_assessment_target` / `hse_assessment_score`）、事件状态回写之间仍为分步语句，未合并进单一数据库事务；幂等由事件日志唯一键 + 扣分行部分唯一索引双重兜底。详见 §8 残留风险。

## 3. 真实隔离库实测记录

### 3.1 建库与迁移（psql，ON_ERROR_STOP=1）

```powershell
# 基线模板恢复
pg_restore -h 127.0.0.1 -p 55432 -U postgres -d test_hse_fix01_assess --no-owner --no-privileges `
  F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump
# 依次应用 Sprint-12 漂移 → Sprint-13 去重 → FIX01 补偿候选
psql ... -f 20261229_sprint12_schema_drift.sql            # exit 0
psql ... -f 20261229_sprint12_schema_drift_02_assessment_tables.sql  # exit 0
psql ... -f 20261229_sprint13_assessment_deduction_dedup.sql          # exit 0
psql ... -f 20261230_fix01_assessment_event_compensation.sql           # exit 0
```
- 结构指纹（`evidence/wp-b-assessment/schema-fingerprint.txt`）：public 表 176；event_log 列 13；扣分业务唯一索引 2；领取索引 `idx_assessment_event_claim` 1。
- FIX01 候选迁移往返：up → down（claimed_at 列删除、索引删除）→ re-up（幂等，`relation already exists, skipping`），exit 均 0。

### 3.2 探针与结果摘录

| 探针 | 脚本（evidence 目录） | 日志 | 退出码 | 关键结果 |
|---|---|---|---|---|
| 幂等 / 并发领取 | `probe-happy-idempotency.js` | `wp-b-probe-happy.log` | 0 | 首扫 1 条生效扣分；重复 consume duplicate；4 路并行 replayed=4 / failures=0；补偿后生效扣分仍 1 |
| 失败回写 / 退避 / 收敛 | `probe-failure-recovery.js` | `wp-b-probe-failure.log` | 0 | 旧表达式 42883 复现；新表达式落 failed/error/retry_count/next_retry_at；过期 failed → applied；未来 failed 不领取；stale processing → applied |
| 断连 fail-closed | `probe-disconnect.js` | `wp-b-probe-disconnect.log` | 0 | `consume` / `retryPendingEvents` 均抛 `ECONNREFUSED 127.0.0.1:55999` |

最终 DB 回读（`evidence/wp-b-assessment/final-state.txt`）：cycle 1 仅 1 条生效扣分（id=1，target 1，source 2，kind `violation_event`，suggested 1.00，pending，未软删）。

## 4. 修复内容清单（交付 commit `57f633c`）

| 文件 | 改动 |
|---|---|
| `server/services/assessmentEventService.js` | ① 失败回写退避改 `make_interval(secs => $n)`，数字秒绑定；② 新增 `processing` 状态与 `claimEligibleEvents()` 事务化领取（`FOR UPDATE SKIP LOCKED` + 置 processing + ROLLBACK 释放）；③ 抽取 `metricSourceFor()` 消除 consume 与补偿两处源表/源 id 映射漂移；④ stale processing 按 `claimed_at` 过期重新收敛 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | 补充：失败落库断言（make_interval + 数字秒）、领取事务 BEGIN/COMMIT/SKIP LOCKED/processing、ROLLBACK 释放、stale 领取条件、maxRetries 过滤 |
| `server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql` | 新增候选迁移：event_log 补 `claimed_at` TIMESTAMPTZ + `(status, claimed_at)` 索引；依赖 Sprint-13 去重迁移之后 |
| `server/sql/pending-approval/rollback/20261230_fix01_assessment_event_compensation_rollback.sql` | 配对回滚：删索引、删 `claimed_at` 列 |

## 5. 候选迁移依赖顺序（交 WP-C 集成复核）

1. `20261229_sprint12_schema_drift.sql`（建 event_log 表）
2. `20261229_sprint12_schema_drift_02_assessment_tables.sql`
3. `20261229_sprint13_assessment_deduction_dedup.sql`（retry_count / next_retry_at / last_retry_at）
4. **`20261230_fix01_assessment_event_compensation.sql`（claimed_at）** — 本轮新增，须排在 3 之后。
5. 回滚逆序：先 FIX01 rollback，再 Sprint-13 去重 rollback。

## 6. 单元测试（Jest，mock DB，非真实库）

```powershell
cd server
$env:NODE_ENV='test'; $env:TMP='F:\hse-sprint13-fix01\tmp\wp-b'
npx jest --runTestsByPath services/__tests__/assessmentEventService.unit.test.js
```
- 事件服务套件：**9 passed / 9 total**，exit 0（`logs/wp-b-jest.log`）。
- 受影响关联套件（scheduler / scoringEngine.fill / deductionWriter / engine / categoryCap / violationAdapter）：**6 suites, 103 passed**，exit 0（`logs/wp-b-jest-other.log`）。
- 合计 **7 suites, 112 tests passed**；未跑全量 Jest。

## 7. 证据文件清单

`F:\hse-sprint13-fix01\evidence\wp-b-assessment\`
- `seed-fixture-fix01.sql`（隔离夹具：员工/周期/对象/规则/类别上限/违规记录；不手工写扣分）
- `probe-happy-idempotency.js`、`probe-failure-recovery.js`、`probe-disconnect.js`
- `schema-fingerprint.txt`、`final-state.txt`

`F:\hse-sprint13-fix01\logs\`
- `wp-b-jest.log`、`wp-b-jest-other.log`、`wp-b-probe-happy.log`、`wp-b-probe-failure.log`、`wp-b-probe-disconnect.log`

## 8. 残留风险与 NOT_RUN 清单

- **单事务窗口（NOT_RUN）**：扣分行 → 快照重算 → 事件状态回写未纳入同一事务；若进程在扣分已落库、快照/状态未落库时中断，补偿重放以幂等方式收敛（不双扣），但快照可能滞后到下一轮调度重算。后续如要求强一致，需将「扣分 upsert + 快照重算 + 事件状态」放入同一 `BEGIN/COMMIT` 事务。
- **整进程中断 SIGKILL 演练（NOT_RUN）**：以 stale processing 行模拟领取后中断并验证收敛；未演练真实杀子进程 + 重启后端的完整链路。
- **断连自动恢复（NOT_RUN）**：验证了断连 fail-closed 抛错；未演练 PG 恢复后连接池自动重连。
- **事件侧 legacy CLOSED/UNCLOSED 撤销链（NOT_RUN）**：本轮未重跑；适配器驱动的撤销由 violation 适配器按当前期望集合自动软删。
- **引擎真实抛错的服务级失败 E2E（NOT_RUN）**：本轮在隔离库以与代码相同参数形态直接执行失败回写 UPDATE 验证落库；processEventRow 的 catch→回写→rethrow 编排由 Jest mock 覆盖。未构造一个由规则引擎真实抛错（如断目标表/约束错误）触发、再由补偿队列收敛的完整服务级 E2E。
- **经理岗台账（EXTERNAL_BLOCKED）**：`driver_three_violation` / `driver_monthly` 权威表未交付，保持隔离，未造表。
- 未连接 5432 / 腾讯云 / 生产库；未改 main / PR#7 / Sprint08–13 证据；未删历史业务数据。
