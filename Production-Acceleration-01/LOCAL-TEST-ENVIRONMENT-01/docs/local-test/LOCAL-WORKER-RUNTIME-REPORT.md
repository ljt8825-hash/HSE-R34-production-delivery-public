# HSE Outbox Worker 本机真实运行专项报告（LOCAL-WORKER-RUNTIME-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-01
- 执行日期：2026-12-30（Asia/Shanghai）
- 运行形态：原生 Windows Node v22.23.2 进程 + 独立 PostgreSQL 17.10 实例（127.0.0.1:55436 / `test_hse_local_01`）+ 本地文件型飞书客户端桩（零外网、不接触真实飞书/腾讯云）
- Worker 入口：`server/scripts/run-outbox-worker.cjs`；运行时：`server/workers/outboxWorkerRuntime.js`；健康检查：`server/scripts/outbox-worker-healthcheck.cjs`
- 日志目录：`F:\hse-local-test\logs\`；心跳：`F:\hse-local-test\logs\outbox-heartbeat.json`

> 边界说明：本次“真实”指真实 Node 进程、真实 PostgreSQL 事务/锁/Outbox 表、真实健康检查子进程与真实任务消费；飞书远端使用本地文件型客户端桩（为避免测试调用真实飞书/生产数据），不能等同于“真实飞书远端联通已通过”。

## 1. 验证结论汇总

| 项目 | 是否完成 | 实际证据/结果 | 状态 |
| --- | --- | --- | --- |
| 进程/容器存活 | 是（原生态进程；非容器） | 常驻进程 `node scripts/run-outbox-worker.cjs`，PID 27616/49804/42916；Docker 容器存活 `NOT_RUN`（无 Docker） | PASS（原生进程） |
| 心跳持续更新 | 是 | `outbox-heartbeat.json` `runsCompleted` 4→16→73；重启后 4；`writtenAt/lastRunAt` 持续更新 | PASS |
| DB 连接正常 | 是 | 健康检查 `dbConnected:true`、`dbReachable:true` | PASS |
| Worker 状态正常 | 是 | 心跳 `status:"running"`、`running:true`、`consecutiveErrors:0` | PASS |
| 实际消费任务 | 是 | `--once`：`{"claimed":1,"done":1,"retry_wait":0,"dead":0,...}`；outbox id=1 `done`；external_record_map 写入 `rec_local_0001 / synced` | PASS |
| `runsCompleted >= 1` | 是 | 4s 后 `runsCompleted:4`；健康检查 `loopProven:true` | PASS |
| `lastRunAt` 新鲜度 | 是 | `lastRunFresh:true`；9000ms 收紧阈值下周期刷新 | PASS |
| 失败任务进入重试 | 是 | 注入瞬态故障后 outbox id=2 `status=retry_wait`、`attempts=1`、`last_error=[LOCAL_STUB_TRANSIENT] LOCAL_STUB_INJECTED_TRANSIENT_FAILURE`；恢复后 `done`、`attempts=2` | PASS |
| 重复任务不造成重复业务结果 | 是 | 重复事件/重放后 stub 远端记录数始终 2/3 条对应聚合，未重复创建；幂等短路返回 `skipped_duplicate`，external_record_map 未产生重复记录 | PASS |
| DB 断开后可恢复 | 修复后是 | 修复前 Worker 崩溃；增加 Pool `error` 监听后：DB 停止 10s 进程存活；恢复后未重启 Worker 自动 `healthy:true`、`runsCompleted` 继续增长、新事件正常消费 | PASS（修复后） |
| Worker 异常退出后可重启 | 是 | 强杀 PID 27616 → 健康检查 exit 1 `HEARTBEAT_STALE/LAST_RUN_STALE`；重启 PID 49804 → 健康检查 exit 0 | PASS |
| 待处理任务逐渐减少 | 是 | pending 1→0；新事件消费后 pending 0；DB 恢复后事件 id=4 被消费 done | PASS |
| 健康检查识别真实故障 | 是 | 强杀后 exit 1（HEARTBEAT_STALE）；停 PG 后 exit 1（DB_UNREACHABLE）；正常时 exit 0 | PASS |
| Docker Compose 启动/强杀/重启/门禁阻断/回滚恢复 | 未执行 | 本机无 Docker/Compose | `NOT_RUN` |

## 2. 真实消费证据（`--once` 与常驻循环）

### 2.1 `--once` 首条消费

命令（隔离环境变量见搭建报告）：

```powershell
node scripts\run-outbox-worker.cjs --once
```

输出（`logs\worker-once.log`）：

```text
[run-outbox-worker] 配置校验通过 {"mode":"once","dbName":"test_hse_local_01","envMode":"test","pollMs":1000,"batchSize":5,"leaseMs":300000,"heartbeatIntervalMs":30000,"targetCount":1,"workerId":"worker-44448-b562c39a"}
[run-outbox-worker] ONCE_SUMMARY {"claimed":1,"done":1,"retry_wait":0,"dead":0,"skipped_duplicate":0,"lease_lost":0,"manual_review":0,"released":0,"results":[{"id":"1","result":"done","status":"done"}]}
```

PostgreSQL 查询结果：

```text
 id | aggregate_type | aggregate_id | status | attempts | locked_by
----+----------------+--------------+--------+----------+-----------
  1 | activity       |            1 | done   |        1 |
 biz_type | pg_id | feishu_record_id | sync_status
----------+-------+------------------+-------------
 activity |     1 | rec_local_0001   | synced
```

本地飞书桩调用日志（`mock-feishu-calls.jsonl`）：

```json
{"at":"2026-12-30T11:41:06.375Z","op":"searchRecords","fieldName":"幂等键","value":"PG:e0052ef8-a951-430c-80e9-ff26e4142dcd","matched":0}
{"at":"2026-12-30T11:41:06.376Z","op":"createRecord","recordId":"rec_local_0001"}
```

### 2.2 常驻循环与心跳/健康检查

启动常驻 Worker 后 4s 的心跳（`logs/outbox-heartbeat.json` 历史快照）：

```json
{"schemaVersion":1,"writtenAt":1798630884266,"workerId":"worker-27616-e77a7fec","status":"running","running":true,"runsCompleted":4,"consecutiveErrors":0,"lastRunAt":1798630884261,"lastSuccessAt":1798630884266,"lastError":null,"lastSummary":{"claimed":0,"done":0,"retry_wait":0,"dead":0,"skipped_duplicate":0,"manual_review":0}}
```

健康检查结果（`node scripts/outbox-worker-healthcheck.cjs`，`OUTBOX_HEARTBEAT_MAX_AGE_MS=5000`）：

```json
{"healthy":true,"reasons":[],"checks":{"heartbeatPresent":true,"heartbeatFresh":true,"heartbeatRunning":true,"dbReachable":true,"consecutiveErrorsControlled":true,"loopProven":true,"lastRunFresh":true},"outbox":{"pending":0,"retryWait":0,"dead":0,"oldestPendingAgeSeconds":0},"worker":{"workerId":"worker-27616-e77a7fec","status":"running","runsCompleted":4,"consecutiveErrors":0,"lastRunAt":1798630884261,"lastSuccessAt":1798630884266,"lastError":null},"dbConnected":true}
health_exit=0
```

## 3. 失败重试与幂等验证

### 3.1 瞬态失败进入 retry_wait 并恢复

- 将本地桩控制文件 `mock-feishu-control.json` 设为 `{"mode":"fail-all"}`，插入第二条合成活动/Outbox 事件（id=2）。
- 4s 后 PostgreSQL 状态：`id=2 | status=retry_wait | attempts=1 | last_error=[LOCAL_STUB_TRANSIENT] LOCAL_STUB_INJECTED_TRANSIENT_FAILURE | delayed=true`。
- 恢复控制文件为 `{"mode":"ok"}` 后自动重试，结果：`id=2 | done | attempts=2`；`external_record_map` 写入 `pg_id=2 -> rec_local_0002 / synced`；本地桩调用出现 `searchRecords`（matched=0）+ `createRecord`。
- 证明：失败任务不会丢失、不会伪装 done，进入有界退避并成功重试；PG 业务记录不受远端失败破坏。

### 3.2 重复消费不产生重复远端记录

- 插入同一聚合（aggregate_id=1）`sync_revision=2` 事件：worker 处理后状态 `done`、`attempts=1`，未产生重复远端记录。
- 将已同步成功的事件 id=1 人为重置为 `pending/attempts=0` 触发重复执行：worker 按幂等条件短路（`skipped_duplicate` 路径），未再产生新远端 record；external_record_map 仍为 `pg_id=1 -> rec_local_0001 / synced`；本地桩记录总数保持 2 条（事件 id=4 后为 3 条聚合对应 3 条远端记录，无重复）。
- 另外 Worker PG 专项 13 用例已验证：并发双实例 SKIP LOCKED 不重复领取、租约 CAS 防覆盖、重放权限（admin/viewer/匿名）与 Search-Before-Create 防重复建卡。

## 4. 异常退出与重启恢复

1. 强杀常驻 Worker（PID 27616，`Stop-Process -Force`）。
2. 等待 7s 后健康检查（`OUTBOX_HEARTBEAT_MAX_AGE_MS=5000`）：

```json
{"healthy":false,"reasons":["HEARTBEAT_STALE","LAST_RUN_STALE"],"...","dbConnected":true}
health_after_kill_exit=1
```

3. 重启 Worker（PID 49804）：健康检查恢复 `healthy:true`，exit 0；`workerId=worker-49804-397923a8`、`runsCompleted=4`。

结论：进程异常退出可被健康检查识别，重启后恢复正常（原生进程级；非容器）。

## 5. 数据库断开与自动恢复（发现并修复 1 个真实候选缺陷）

### 5.1 修复前复现（真实失败）

停止隔离 PostgreSQL（`pg_ctl -D F:\hse-local-test\pgdata -m fast stop`）后，Worker 进程退出。错误日志 `logs\worker-loop-restart.err.log` 头部：

```text
node:events:497
      throw er; // Unhandled 'error' event
      ^
error: terminating connection due to administrator command
...
Emitted 'error' event on BoundPool instance at:
    at Client.idleListener (.../pg-pool/index.js:62:10)
...
Node.js v22.23.2
```

- 根因：`server/scripts/run-outbox-worker.cjs` 的 `createOwnPool()` 返回 `new Pool(cfg)` 但未注册 `pool.on('error')`。PostgreSQL 管理员命令/网络中断导致空闲连接发出 `'error'` 事件，Node 无监听器时按未捕获异常终止进程（SQLSTATE 57P01）。
- 影响：K8s/Docker restart 之外，正常“数据库短时中断/主从切换/连接回收”即会让 Worker 直接崩溃；健康检查虽能报故障，但无法做到“DB 恢复后 Worker 自动恢复消费”。
- 处置（仅候选分支，最小修复）：在 `createOwnPool()` 增加：

```js
const pool = new Pool(cfg);
pool.on('error', (err) => {
  console.error(`[run-outbox-worker] 数据库空闲连接异常（保留进程，等待数据库恢复后重试）: ${sanitizeErrorMessage(err && err.message)}`);
});
return pool;
```

仅记录脱敏错误摘要，不退出、不吞掉健康判定；未降低任何健康/白名单/字段映射门禁。

### 5.2 修复后复测（真实通过）

1. 启动修复后 Worker PID 42916，健康检查 exit 0。
2. 停止隔离 PG，等待 10s：
   - Worker 进程存活：`worker_alive=True`。
   - 健康检查 exit 1，结果：`{"healthy":false,"reasons":["DB_UNREACHABLE"],"checks":{...,"heartbeatFresh":true,"heartbeatRunning":true,"dbReachable":false},"worker":{"runsCompleted":11,"consecutiveErrors":5,"lastError":"connect ECONNREFUSED 127.0.0.1:55436"},"dbConnected":false,"dbError":"connect ECONNREFUSED 127.0.0.1:55436"}`。
   - 错误日志确认打印 `[run-outbox-worker] 数据库空闲连接异常（保留进程，等待数据库恢复后重试）: terminating connection due to administrator command` 并继续轮询退避。
3. 重启隔离 PG 后不重启 Worker：等待后健康检查 exit 0，`healthy:true`、`consecutiveErrors:0`、`runsCompleted:11`、`lastSuccessAt` 更新。
4. 在 DB 恢复后插入新合成活动事件 id=4：随后 `pg_sync_outbox id=4 done/attempts=1`、`external_record_map pg_id=3 -> rec_local_0003 / synced`、本地桩新增 `searchRecords + createRecord` 调用。

结论：候选分支该缺陷已由真实 DB 断连场景验证并修复；修复后满足“DB 断开后可恢复 + 恢复后继续真实消费”。

## 6. Worker 部署门禁复查（静态检查）

| 检查项 | 实际代码/结果 | 状态 |
| --- | --- | --- |
| `wait_worker_running \|\| true` 是否彻底消除 | 在候选仓库 `rg -n "wait_worker_running"`（排除 node_modules）无命中；`deploy/deploy.sh` 使用 `wait_worker_healthy` 并直接调用 `hse_worker_wait_healthy`，失败返回非 0；`main()` 中 `wait_worker_healthy` 无 `\|\| true` 放行 | PASS（静态） |
| 正常部署执行 Worker 硬门禁 | `deploy/deploy.sh` 主流程 `start_services → wait_healthy → wait_worker_healthy → show_result`；`wait_worker_healthy` 调用 `hse_worker_wait_healthy "hse-outbox-worker" 90 5` | PASS（静态） |
| 失败部署阻断 | `hse_worker_wait_healthy` 容器 exited/dead/not_found、unhealthy、90s 超时均 return 1；`deploy.sh` 无忽略错误逻辑，调用失败将中止部署且不输出部署完成 | PASS（静态） |
| 回滚执行 Worker 健康检查 | `deploy/rollback.sh` 同样 source `worker-health-gate.sh`；回滚后 `if ! hse_worker_wait_healthy "hse-outbox-worker" 90 5; then error ...; all_healthy=false; fi`；不健康返回 1 | PASS（静态） |
| `ci-cd.yml` 与 `deploy.yml` 重复入口/行为不一致 | `ci-cd.yml` deploy job 仅在 `workflow_dispatch && deploy_enabled==true` 执行，统一 SSH 调 `./deploy/deploy.sh`；`deploy.yml` 头部与内容明确为“仅前端 Lint/TypeCheck/Test/Build 验证，已停用自动部署，唯一正式入口是 ci-cd.yml 的 deploy job”，无 SSH 部署步骤 | PASS（静态，无重复自动部署入口） |
| Worker 实际消费证明是否可靠 | `hse_worker_wait_healthy` 以容器 `Health.Status=healthy` 或容器内 `outbox-worker-healthcheck.cjs` 退出码为权威；健康脚本要求心跳新鲜+running+DB SELECT 1+连续错误可控+`runsCompleted>=1`+`lastRunAt` 新鲜；本机实测 true/false 正确 | PASS（原生验证 + 代码静态） |
| Docker/Compose 真实门禁阻断实测 | 本机无 Docker/Compose，无法执行容器部署/失败/回滚门禁 | `NOT_RUN` |
| Compose Worker 健康检查配置 | `deploy/docker-compose.production.yml` `hse-outbox-worker` 配置 `healthcheck.test: ["CMD","node","scripts/outbox-worker-healthcheck.cjs"]`、interval 15s/timeout 10s/retries 3/start_period 30s，`depends_on hse-db condition: service_healthy`，`restart: unless-stopped`，`replicas: 1`，`OUTBOX_HEARTBEAT_FILE=/tmp/outbox-worker-heartbeat.json` | 存在且一致（未启动） |

## 7. 未执行项（不伪造）

以下 Docker 专属项目标 `NOT_RUN`，原因：本机 `docker`/`docker-compose` 不存在（`NOT_INSTALLED`），任务禁止擅自安装需管理员权限软件：

- Compose 启动 Worker 容器、Outbox 产生/消费（容器形态）
- 容器内 Worker 强杀/重启恢复
- 容器形态下 PG 暂时不可用与恢复
- 真实部署失败时 Worker 启动门禁阻断（部署脚本真实执行）
- 回滚后 Worker 恢复真实执行
- Docker 健康检查 Docker Health.Status 集成

原生等价项中：Worker 进程强杀/重启、PG 断连/恢复、健康检查故障识别、Outbox 消费与幂等均已真实验证；部署/回滚门禁仅静态复查通过。
