# Task04 Worker 当前候选代码复验报告（HSE-LOCAL-TEST-ENVIRONMENT-04）

## 1. 结论

**PASS**。本轮使用 Task03 当前候选代码（基线 `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`，加 Task04 仅测试脚本与 SQL 边界修复）重新初始化独立测试模板库，并运行**真实 Node Worker 子进程**；8/8 步骤通过，退出码 0，stderr 为空。本轮结果不引用 Task02 `test_hse_template_r2_01` 旧验证。

- 本轮代码提交（含本报告）：见证据包 `git/GIT_COORDINATES.txt` 与最终回执；Worker 结果 JSON 的 `candidateHead` 字段记录本次实际运行时的 `git rev-parse HEAD`。
- 仅在测试脚本 `server/scripts/run-local-worker-runtime-test.cjs` 做最小修正：默认模板由旧 `test_hse_template_r2_01` 改为 `test_r4_worker_template_01`、默认库改为 `test_r4_worker_runtime_01`、默认端口改为隔离端口 `55437`，并记录 `task`/`candidateHead`。**未修改 Worker 业务逻辑或 Mock 行为。**

## 2. 数据库与模板来源

| 项目 | 值 |
|---|---|
| 主机/端口 | `127.0.0.1:55437`（本机隔离 PostgreSQL 17.10，非 5432） |
| 本轮初始化模板库 | `test_r4_worker_template_01`（由 `local-test-bootstrap.ps1 -Reset -Port 55437` 从当前候选代码全新初始化） |
| 模板初始化结果 | exit=0，steps=70，tables=199，views=13，`run-migrations --up executed=20/20`（含 013/014），耗时 28,962 ms |
| Worker 本轮运行库 | `test_r4_worker_runtime_01`（每次从 `test_r4_worker_template_01` 全新 `CREATE DATABASE ... TEMPLATE` 克隆） |
| 模板初始化日志 | `F:\hse-local-test\logs\r4-worker-template.console.log`、`logs/r4-worker-template/` |
| Worker 运行日志 | `F:\hse-local-test\logs\r4-worker.stdout.log`、`r4-worker.stderr.log`、`logs/r4-worker/` |

## 3. 覆盖场景与实测结果（8/8 PASS）

| # | 步骤（结果 JSON steps） | 覆盖要求 | 结果 |
|---|---|---|---|
| 1 | `clone_fresh_database` | 新建独立 `test_*` 库，确认模板来源 | PASS：`test_r4_worker_runtime_01 <- test_r4_worker_template_01` |
| 2 | `worker_start_heartbeat_and_loop_proven` | 真实 Worker 子进程启动、心跳新鲜、`runsCompleted>=1` | PASS |
| 3 | `worker_real_consume_and_healthcheck` | Outbox 真实消费为 done、`external_record_map` 绑定 synced、健康检查 exit 0 | PASS |
| 4 | `worker_idempotent_replay_no_duplicate_business_effect` | 同一业务对象新版本事件命中已有远端记录走 update，不重复 create | PASS（`createRecord` 未增加，`updateRecord>=1`） |
| 5 | `worker_failure_retry_recovers` | 本地 Mock 外部服务 500 后进入 `retry_wait/attempts>=1`，恢复后重试 done | PASS（`last_error` 含 `MOCK_FEISHU_HTTP_500`） |
| 6 | `worker_db_disconnect_and_reconnect_recovery` | `pg_terminate_backend` 断开真实 DB 连接后 Worker 进程存活、自动重连并继续消费 | PASS |
| 7 | `worker_abnormal_exit_healthcheck_detection_and_restart_recovery` | 强杀 Worker 后健康检查识别 stale/非健康；重启新 Worker 恢复消费与健康 | PASS |
| 8 | `healthcheck_detects_database_unavailable` | 数据库不可达时健康检查正确识别异常 | PASS（`dbReachable=false`，exit!=0） |

实测汇总：`pass=true`，`steps=8`，退出码 `0`，stderr 0 字节；最终 Mock 状态调用计数：`searchRecords=5, createRecord=4, updateRecord=1, failures=1`。

## 4. 原始日志与结果文件

- 总 stdout：`F:\hse-local-test\logs\r4-worker.stdout.log`
- 总 stderr：`F:\hse-local-test\logs\r4-worker.stderr.log`（空）
- 结构化结果：`F:\hse-local-test\logs\r4-worker\worker-runtime-result.json`
- Worker 子进程真实 stdout/stderr：`logs/r4-worker/worker-1-initial.out.log`、`worker-1-initial.err.log`、`worker-2-restarted.out.log`、`worker-2-restarted.err.log`
- 心跳与 Mock 状态：`logs/r4-worker/worker-heartbeat.json`、`mock-feishu-state.json`、`mock-feishu-control.json`
- 模板初始化日志：`logs/r4-worker-template.console.log`、`logs/r4-worker-template/`

## 5. 边界说明

- 测试只连接 `127.0.0.1:55437` 的 `test_*` 数据库；未连接腾讯云生产库或 5432 默认实例。
- 飞书客户端与字段映射均为本地文件 Mock，零外部网络调用；**真实飞书开放平台 API 尚未验证**。
- PostgreSQL 仍是唯一业务权威数据源；未启用旧双写、自动考核保持关闭、未开放 D-1~D-6 未授权跨组织权限。
