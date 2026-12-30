# SPRINT13-FIX01 WP-B · 并发领取与故障恢复实测报告

> 任务：HSE-SPRINT13-FIX01-WP-B-ASSESSMENT
> 基线 commit `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`；交付 commit `57f633c2c622a6ec1d05474481264f1210a04107`（tree `848cc42bc8c6189379f643c534c962ceea9a7c18`）。
> 隔离库 `test_hse_fix01_assess` @ `127.0.0.1:55432`（PG17.10）。未连生产 / 腾讯云 / 5432。

## 1. 状态回执

| 场景 | 状态 | 实测方式 | 结果 |
|---|---|---|---|
| 多 Worker 并行领取，事件只被消费一次 | **PASS** | 4 路并行 `retryPendingEvents`，4 条 fresh pending 事件 | 仅 1 路 replayed=4，其余 replayed=0；总 replayed=4、failures=0，无重复消费 |
| 重复事件第二次进入直接幂等跳过 | **PASS** | 同一 `VIOLATION_CREATED:2` 二次 consume | 返回 `duplicate-event`，生效扣分不增加 |
| 失败事件进入 failed 待重试并记录错误/次数/退避 | **PASS** | 真实库失败回写 SQL 验证 | status=failed、error_message 落库、retry_count=1、next_retry_at 已计算 |
| 过期 failed 事件补偿重放成功收敛 | **PASS** | `FAIL-RECOVER`（next_retry_at 已过期 1 分钟） | 补偿后 applied，retry_count 保留 |
| 未来退避窗口内 failed 事件不被误领 | **PASS** | `FAIL-FUTURE`（next_retry_at = +30min） | 补偿 replayed=0，保持 failed |
| processing 残留（领取后进程中断）按 stale 窗口收敛 | **PASS_WITH_GAPS** | `PROC-STALE`（claimed_at = 1 小时前） | 补偿后 applied；未做真实 SIGKILL 整进程重启演练 |
| DB 断连 fail-closed | **PASS** | 不可用端口 55999，调用 consume / 补偿入口 | 均抛 `ECONNREFUSED`，不静默返回空结果 |
| 断连后池自动重连恢复 | **NOT_RUN** | — | 未在线演练 PG 恢复后重连 |
| 23505 并发同键第二写被唯一索引拦截并收敛 | **PASS**（既有逻辑，单测） | deductionWriter 23505 回查 | 回查既有行按幂等收敛，不抛 500 |

## 2. 并发领取实现

### 2.1 领取事务（`claimEligibleEvents`）

```sql
BEGIN;

SELECT id, event_type, event_key, payload, retry_count
  FROM hse_assessment_event_log
 WHERE (
         status IN ($1, $2)                       -- pending / failed
         AND COALESCE(retry_count, 0) < $3        -- maxRetries 上限
         AND (next_retry_at IS NULL OR next_retry_at <= NOW())
       )
    OR (
         status = $4                              -- processing 残留
         AND claimed_at IS NOT NULL
         AND claimed_at < NOW() - make_interval(secs => $5)
       )
 ORDER BY id ASC
 LIMIT $6
 FOR UPDATE SKIP LOCKED;

UPDATE hse_assessment_event_log
   SET status = $1, claimed_at = NOW()
 WHERE id = ANY($2::bigint[]);

COMMIT;
```

- `FOR UPDATE SKIP LOCKED`：已被其他 Worker 事务锁定的行直接跳过，不阻塞等待；
- 领取成功后才置 `processing`，分发在事务外进行；
- 事务异常走 `ROLLBACK` 并释放客户端（单测断言 ROLLBACK 被调用）。

### 2.2 状态机

| status | 含义 | 进入条件 |
|---|---|---|
| `pending` | 已登记、待领取 | consume INSERT 初始状态 |
| `processing` | 已被某 Worker 领取、分发中 | 补偿领取事务置位 |
| `applied` | 成功（扣分/撤销/快照刷新完成） | processEventRow 成功回写 |
| `failed` | 失败待补偿 | processEventRow 失败回写，累加 retry_count、写 error_message、next_retry_at |

> `status` 列基线为 `VARCHAR(20)` 且无 CHECK 约束，新增 `processing` 取值无需改列类型；`claimed_at` 由 FIX01 候选迁移补充。

## 3. 真实库并发实测（`probe-happy-idempotency.js`）

命令：
```powershell
cd server
node F:\hse-sprint13-fix01\evidence\wp-b-assessment\probe-happy-idempotency.js
```
日志：`F:\hse-sprint13-fix01\logs\wp-b-probe-happy.log`，退出码 0。

摘录：
- A 首扫：`consume#1 = {"ok":true,"result":{"affected":1,...}}`；生效扣分 1 条。
- B 重复：`consume#2 = {"ok":false,"reason":"duplicate-event",...}`；生效扣分仍 1 条。
- C 4 路并行：
  ```
  parallel replay: [{"replayed":4,"failures":0},{"replayed":0,"failures":0},
                    {"replayed":0,"failures":0},{"replayed":0,"failures":0}]
  total replayed: 4, total failures: 0
  ```
- 补偿后生效扣分仍为 1（无重复扣分）。

## 4. 故障恢复实测（`probe-failure-recovery.js`）

命令：
```powershell
node F:\hse-sprint13-fix01\evidence\wp-b-assessment\probe-failure-recovery.js
```
日志：`F:\hse-sprint13-fix01\logs\wp-b-probe-failure.log`，退出码 0。

| 步骤 | 摘录 |
|---|---|
| ① 旧表达式复现 | `42883 \| operator does not exist: timestamp with time zone + text` |
| ② 新表达式落库 | OLD-EXPR：status=failed，error_message=`adapter boom (fixed SQL)`，retry_count=1，next_retry_at 已写 |
| ③ 过期 failed 收敛 | `FAIL-RECOVER` → applied，retry_count=1 保留 |
| ④ 未来退避不领取 | `FAIL-FUTURE` next_retry_at=+30min，replayed=0，保持 failed |
| ⑤ stale processing 收敛 | `PROC-STALE` claimed_at=1h 前 → applied |

## 5. 断连 fail-closed（`probe-disconnect.js`）

命令：
```powershell
node F:\hse-sprint13-fix01\evidence\wp-b-assessment\probe-disconnect.js
```
日志：`F:\hse-sprint13-fix01\logs\wp-b-probe-disconnect.log`，退出码 0。

- `consume`：`{"code":"ECONNREFUSED","message":"connect ECONNREFUSED 127.0.0.1:55999"}`（登记阶段 fail-closed 抛错，不分发）。
- `retryPendingEvents`：`ECONNREFUSED` 抛错，不返回静默空结果。

## 6. 并发/恢复残留风险

- **领取与 consume 初次执行的窄窗口**：consume 插入 pending 后在本进程内直接分发；若此时并发补偿 Worker 领取同一 pending 行，事件可能被两路分发。扣分层由业务唯一索引（`uq_deduction_event_bizkey` / `uq_deduction_monthly_bizkey`）做最后防线，第二路收敛为 noop，不会双扣；事件层不保证单路。
- **无整进程 SIGKILL 端到端重启**：stale 收敛已验证；真实杀进程后重启后端、再由调度收敛的链路 NOT_RUN。
- **断连自动恢复 NOT_RUN**：未演练 PG 恢复后连接池重连。
- 快照重算与扣分/事件状态非同一事务（见 COMPENSATION 报告 §8）。

## 7. 进程 / 端口收尾

- 本轮探针全部使用本地 pool 直连，未启动 Express；未占用 15841。
- 收尾核验：`15841 / 55999` 无监听；无本轮遗留 node 服务进程。
- 未 push、未合并、未改 main / PR#7；未触碰其他 FIX01 worktree 与 Sprint-13 证据目录。
