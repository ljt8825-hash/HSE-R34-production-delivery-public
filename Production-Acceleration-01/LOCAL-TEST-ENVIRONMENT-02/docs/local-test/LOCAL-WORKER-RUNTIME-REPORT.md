# HSE Outbox Worker 本机真实运行专项报告（LOCAL-WORKER-RUNTIME-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02
- 执行日期：2026-12-30（Asia/Shanghai）
- 运行形态：**原生 Windows Node.js v22.23.2 常驻子进程 `server/scripts/run-outbox-worker.cjs` + 真实隔离 PostgreSQL 17.10（127.0.0.1:55436 / `test_hse_worker_runtime_02`） + 本地文件型 Mock 飞书客户端**（零外网、无真实飞书 Token）
- 候选代码提交：`4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`
- 原始证据：
  - 脚本：`server/scripts/run-local-worker-runtime-test.cjs`（新增，可重复）
  - Mock 模块：`server/test/local-worker/mockFeishuClient.cjs`、`server/test/local-worker/mockFieldResolver.cjs`（新增）
  - 结果 JSON：`F:\hse-local-test\logs\r2-worker\worker-runtime-result.json`（`pass=true`）
  - 主日志：`F:\hse-local-test\logs\r2-worker.out`；子进程日志：`F:\hse-local-test\logs\r2-worker\worker-*.out.log` / `worker-*.err.log`；心跳：`F:\hse-local-test\logs\r2-worker\worker-heartbeat.json`
  - 运行环境：`FEISHU_SYNC_ENABLED=true`、`FEISHU_SYNC_ENV=test`、`FEISHU_SYNC_ALLOWED_TARGETS=["localApp:localTbl"]`、`FEISHU_OUTBOX_TARGET_MAP={"activity":{"appToken":"localApp","tableId":"localTbl","searchField":"幂等键"}}`、`FEISHU_CLIENT_MODULE=...mockFeishuClient.cjs`、`OUTBOX_FIELD_RESOLVER_MODULE=...mockFieldResolver.cjs`、`OUTBOX_HEARTBEAT_FILE=...worker-heartbeat.json`

## 1. 测试流程与真实结果

脚本先校验仅 `127.0.0.1`、非 5432、模板/目标 `test_*`，从最终模板 `test_hse_template_r2_01` 克隆全新 `test_hse_worker_runtime_02`，然后启动真实 Worker 常驻进程，并通过真实 Outbox 表记录驱动消费。最终执行 exit=0，8 个步骤全部 OK：

| # | 测试步骤 | 实测结果 | 关键证据 |
| --- | --- | --- | --- |
| 1 | 克隆全新 Worker 库 | OK：`test_hse_worker_runtime_02 <- test_hse_template_r2_01` | `worker-runtime-result.json.steps[0]` |
| 2 | Worker 启动、心跳持续更新、真实循环运行 | OK：heartbeat `status=running`、`running=true`、`runsCompleted=1`、`consecutiveErrors=0`、`lastRunAt` 新鲜（freshAgeMs=171） | `steps[1]`、`worker-1-initial.out.log` |
| 3 | 真实消费任务 + 健康检查 | OK：Outbox id=1 被真实领取并完成；healthcheck `healthy=true`、`dbConnected=true`；Mock 飞书收到 search/create/update 调用 | `steps[2]`、`worker-heartbeat.json` |
| 4 | 重复任务幂等（不产生重复业务结果） | OK：同一业务记录 revision2 Search-Before-Create 命中已存在记录，仅执行 `updateRecord`，`createRecordCalls=1`、`updateRecordCalls=1`，Mock 记录未重复 | `steps[3]`、`finalMockState` |
| 5 | 失败任务进入重试并恢复 | OK：故障注入 `MOCK_FEISHU_HTTP_500` 一次，Outbox id=4 经历 1 次失败后 `retry_wait` → 重试成功 `done`；`failureCount=1`、`recordCount=2` | `steps[4]` |
| 6 | DB 断开后 Worker 可恢复 | OK：以管理员 SQL `pg_terminate_backend` 终止 Worker DB 连接（terminatedBackends=2），Worker 未永久退出；Outbox id=5 在恢复后成功消费，healthcheck `healthy=true`、`dbConnected=true` | `steps[5]`、`worker-1-initial.err.log` |
| 7 | Worker 异常退出后健康检查识别并重启恢复 | OK：强杀（SIGKILL/Stop-Process 语义）Worker 后旧心跳超时，healthcheck `healthy=false`（reasons 含心跳过期）；重启新 Worker（新 workerId）后 heartbeat 恢复 `healthy=true`，Outbox id=6 被新 Worker 消费完成 | `steps[6]`、`worker-2-restarted.out.log` |
| 8 | 健康检查识别数据库不可达 | OK：以错误端口 56436 执行 `scripts/outbox-worker-healthcheck.cjs`，`healthy=false`、`dbConnected=false`、`dbError=ECONNREFUSED` | `steps[7]` |

## 2. 关键验证结论（区分证据层级）

| 判定项 | 结果 | 证据说明 |
| --- | --- | --- |
| Worker 进程启动成功 | **PASS** | 真实子进程启动、日志输出、心跳文件写入 |
| Worker 服务健康 | **PASS** | `outbox-worker-healthcheck.cjs` healthy=true（正常 DB）；DB 不可达时 healthy=false |
| Worker 真实消费过任务 | **PASS** | 真实 PG Outbox 记录 id=1/3/4/5/6 被领取并写回完成状态；Mock 飞书调用计数与业务记录可核对 |
| 心跳持续更新 & `runsCompleted >= 1` | **PASS** | heartbeat `runsCompleted` 至少 1，`lastRunAt/lastSuccessAt` 新鲜，`consecutiveErrors=0` |
| 失败任务重试 | **PASS** | 500 故障注入后 `retry_wait` → done；attempts/failureCount 实测 |
| 重复任务不造成重复业务结果 | **PASS** | 幂等键 + Search-Before-Create：仅一次 create，重复时 update；无重复记录 |
| DB 断连后恢复 | **PASS** | `pg_terminate_backend` 后 Outbox 后续消费成功，健康检查恢复 |
| Worker 异常退出后重启恢复 | **PASS** | 强杀后健康检查认为不健康（旧心跳过期），重启后恢复消费 |
| 健康检查识别真实故障 | **PASS** | DB 不可达与旧心跳均返回 healthy=false（未降低检查阈值） |

> 边界说明：本测试的“飞书”端为本地 Mock（模拟外部服务），符合本任务“本地测试桩只可模拟外部服务”的约束；PostgreSQL、Outbox 表、Worker 进程、健康检查 CLI、重试/租约/幂等逻辑均为真实本机运行。不是生产飞书写入验证。

## 3. Docker 专属测试如实标 `NOT_RUN`

由于本机 Docker Desktop/Engine/Compose 未安装（Task01 盘点；Task02 未安装软件），以下 Docker 专属项均 **NOT_RUN**，未伪造通过：

- Docker Compose 配置实际启动/健康检查运行时效验；
- Compose 中 Worker 容器强杀/重启恢复；
- PG 容器暂停/恢复与连接恢复（本任务已用原生 PG 真实 DB 断连恢复替代验证）；
- 部署失败时 Worker 启动门禁阻断、回滚后 Worker 恢复（需实际部署/Compose 运行态；本任务未部署、未切流）。

## 4. 既有 Worker 相关测试佐证

- R03 G5 `r04-t0b-pkg2-outbox-runtime.test.js` 13/13 PASS（租约、重试、幂等、Runtime、独立脚本 --once 等）。
- `sprint05-pg-outbox-chain.test.js` 3/3 PASS（真实 PG Outbox 链路）。
- `writeValidationClosure.integration.test.js` 52/52 PASS（含写入/权限/校验闭环）。
- `r03-outbox-worker.unit.test.js`、`r03-closure-activity.unit.test.js`、`fix01-idempotency-fingerprint.unit.test.js` 在更新为 B1 组织模型规范查询后 Jest 全量通过（172/172 suites，2850/2850 tests）。

## 5. 脚本首次异常与修复

首次运行 `run-local-worker-runtime-test.cjs` 在步骤 6 后因测试自身断言 Pool 未监听 `error` 事件，被 `pg_terminate_backend` 触发 `57P01 terminating connection` 未捕获异常而退出（Worker 本身未崩溃）。已修复测试脚本：`pool.on('error', () => {})`；清理孤儿 Worker 进程后重跑，8 步全部 PASS。该修复仅涉及本地测试脚本，不改变业务 Worker 逻辑。

## 6. 最终结论

- 原生本机 Worker 真实运行专项：**PASS**（8/8 步骤）。
- Worker 异常恢复：**PASS**；DB 断开恢复：**PASS**；重复任务幂等：**PASS**；健康检查故障识别：**PASS**。
- Docker 专属测试：**NOT_RUN**（环境未安装 Docker，不影响原生测试闭环成立，但不得表述为容器化验收通过）。
