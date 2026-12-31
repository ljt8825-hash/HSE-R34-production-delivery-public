# HSE-RELEASE-GATE-03 任务 D：Worker 当前候选重新验证与并发单实例

- 绑定候选代码提交：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`（Tree `c14163fcb0e7d440322919bc209ce1df27a3fb48`，Parent `c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`）
- 代码修改：
  - `server/scripts/run-outbox-worker.cjs`：单实例锁原子性加固；`crypto` 引入；`acquireSingleInstanceLock` 使用同目录唯一临时文件 + `fs.linkSync` 原子发布到锁路径（不支持硬链接文件系统才回退 `open wx` 完整写入）；新增陈旧/损坏锁回收守卫（同目录 `.reclaim` 独占守卫、tombstone rename 清理、3 秒获取超时 `OUTBOX_WORKER_LOCK_RECLAIM_TIMEOUT`）；仅守卫持有者二次确认后 unlink 陈旧/损坏锁；属主存活抛 `OUTBOX_WORKER_ALREADY_RUNNING`；正常释放校验 pid 后 unlink。
  - `server/scripts/run-local-worker-runtime-test.cjs`：`task` 标签改为 `HSE-RELEASE-GATE-03-WORKER-RUNTIME`；输出路径加入独立单实例锁文件 `worker-runtime.lock` 并在启动前清理；`candidateHead` 优先 `CANDIDATE_HEAD` 否则 `git rev-parse HEAD`。
- 结果文件（部分 JSON 的 `candidateHead` 均为 `093b92a183bd9fcb93539f1bd8487f8f407f5db7`，非旧 RG02/Task04 结果）：
  1. `F:\hse-local-test\logs\release-gate-03\rg3-worker-runtime\worker-runtime-result.json`（**8/8 steps PASS，pass=true**，`task=HSE-RELEASE-GATE-03-WORKER-RUNTIME`）
  2. `F:\hse-local-test\logs\release-gate-03\rg3-worker-single\worker-concurrency-result.json`（**13/13 PASS，failed=0**，`task=HSE-RELEASE-GATE-03-WORKER-CONCURRENCY`）
- 数据库：全新本机隔离库 `test_rg3_worker_runtime_01`、`test_rg3_worker_single_01`（模板 `test_r4_worker_template_01`，仅合成数据；不连生产、不启用真实飞书 API，Mock 飞书为本机模块）。

## 1. 真实 Node Worker 子进程回归（8/8 PASS）

覆盖结果：
- `clone_fresh_database`：全新 `test_rg3_worker_runtime_01` 克隆自合成模板；
- `worker_start_heartbeat_and_loop_proven`：真实 Node 子进程启动、心跳状态 running、消费循环运行；
- `worker_real_consume_and_healthcheck`：Outbox 消费、Mock 飞书写入成功、健康检查通过（单实例锁属主存活）；
- `worker_idempotent_replay_no_duplicate_business_effect`：幂等重放不重复产生业务副作用；
- `worker_failure_retry_recovers`：模拟 5xx 失败后按重试策略恢复成功；
- `worker_db_disconnect_and_reconnect_recovery`：数据库断连/恢复（TCP 代理中断后恢复）Worker 保持存活并恢复消费；
- `worker_abnormal_exit_healthcheck_detection_and_restart_recovery`：异常退出后健康检查识别故障并重启恢复；
- `healthcheck_detects_database_unavailable`：健康检查识别数据库不可用。

说明：本轮未复用 RG02 的旧 `candidateHead=69eb16...` 或旧 single-instance 结果；以上均为用 RG03 代码重新运行的新结果。

## 2. 并发单实例竞态验证（13/13 PASS）

测试脚本：`F:\hse-local-test\scripts\release-gate-03\run-worker-concurrency-test.cjs`（仅隔离 PG + 本机 Mock 飞书）。每个 Worker 为真实 `node scripts/run-outbox-worker.cjs` 子进程。

关键结果（详见 `worker-concurrency-result.json` 的 `rounds` 与 `results`）：
- **3 轮双 Worker 近同时启动**：同一事件循环/同一 tick 创建两个子进程，`spawnDeltaMs` 分别为 **16ms / 17ms / 18ms**；每轮恰有 1 个存活，另 1 个退出码 `1` 且 stderr 最后一行含 `OUTBOX_WORKER_ALREADY_RUNNING`；锁文件 `pid` 等于存活 Worker PID；心跳 `workerId` 包含存活 PID；独立 `outbox-worker-healthcheck.cjs` exit 0 且 `singleInstanceLock.ownerAlive=true`、`ownerPid` 等于存活 PID。失败者未删除/覆盖获胜者锁。
- **异常强杀后**：SIGKILL 获胜者后，心跳最大年龄放宽到 60s 仍因锁属主不存活返回 exit 1，`reasons` 含 `WORKER_LOCK_OWNER_NOT_ALIVE`，锁文件保留供下一轮回收验证。
- **3 个 Worker 同时启动**：`spawnDeltaMs=48ms`，恰 1 个存活、2 个以 `OUTBOX_WORKER_ALREADY_RUNNING` 拒绝，锁 pid 与存活者一致。
- **边界 1：PID 不存在**（锁文件 pid=999999）-> 新 Worker 原子回收并成为唯一属主，健康检查 healthy。
- **边界 2：PID 已退出**（真实短命子进程退出后的 PID 写入锁）-> 新 Worker 回收成功。
- **边界 3：锁文件损坏（非 JSON）且陈旧 `.reclaim` 守卫损坏** -> 守卫 tombstone 清理后新 Worker 建立有效锁，守卫不残留。
- **文件锁与数据库 advisory lock 配合**：插入合成培训活动 + pending outbox；独立 PG 会话持有 `pg_advisory_lock(hashtextextended('sync:activity:<id>',0))` 时执行 Worker `--once`，Outbox 行保持 `status=retry_wait`、`last_error='aggregate_lock_busy'`、`external_record_map` 0 行、文件锁已正常释放（单次运行结束释放）；释放 advisory lock 并置可重试后再次 `--once`，Outbox `status=done`、`attempts=1`、map `sync_status='synced'`、文件锁不存在。
- **正常 `--once` 退出**：exit 0、stdout 含单实例锁获取与 `ONCE_SUMMARY`、锁文件被清理，下一次可重新运行。

## 3. 并发结论与边界

- 近同时启动竞态下任意时刻至多一个 Worker 持有有效文件锁；锁发布使用硬链接原子操作，不依赖 sleep 掩盖竞争；陈旧/损坏锁通过独占回收守卫串行回收，未见双属主/双消费。
- DB 侧聚合 advisory lock 与文件单实例锁协同：即使文件锁释放/单次运行，仍按聚合行锁避免重复消费；本轮未修改业务同步逻辑、未开启真实飞书写入（本地 Mock 模块，`FEISHU_SYNC_ENABLED` 仅测试进程局部 true）。
- 测试均为本机 Windows/Node v22.23.2；Linux 文件系统硬链接/权限行为与 Ubuntu systemd 运行态仍需 P1-3 验证；文件系统若不支持硬链接，代码有 `open wx` 回退但本轮未在非 NTFS 实测（记录为未验证边界，不冒充实测）。
- 任务 D 结论：**本机真实子进程 + 并发竞态验证 PASS（绑定 RG03 代码 SHA）**；不替代 Ubuntu systemd 运行态或真实飞书 API 验证。
