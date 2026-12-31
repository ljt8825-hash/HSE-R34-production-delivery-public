# HSE-RELEASE-GATE-02 任务 A：原生 Node.js + systemd 部署候选与验证报告

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`，Parent `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`）
- 工作分支：`integration/hse-production-acceleration-01`（候选工作树 `F:\hse-production-acceleration-01\worktrees\candidate`）
- 验证宿主：Windows 11 本机 + Node `v22.23.2` + 隔离 PostgreSQL 17.10（`127.0.0.1:55437`）
- Ubuntu 22.04 + systemd 真实运行态：**`NOT_RUN`**（本机为 Windows，无 systemd；未安装 WSL/Docker；未连接或修改任何生产主机）

> 结论：原生 Node.js + systemd **部署候选文件已完整落盘并通过本机静态/等价进程验证**，作为 Docker Compose 路径的可替代方案；但 **不得把本机进程等价验证写成 Ubuntu systemd 运行态验证通过**。systemd 真实启动、崩溃拉起、timer 探针、日志轮转仍为 `NOT_RUN`，属于生产发布审批前的 P1 外部验证项。

## 1. 新增/修改文件

| 文件 | 作用 |
| --- | --- |
| `deploy/native/systemd/hse-api.service` | API 独立 unit；`WorkingDirectory=/opt/hse/current/server`；`EnvironmentFile=/etc/hse/hse-api.env`；`ExecStart=/usr/bin/node app.js`；`Restart=always`；`RestartSec=5`；运行用户 `hse`；仅监听本机由 Nginx 反代 |
| `deploy/native/systemd/hse-outbox-worker.service` | Worker 独立 unit；不依赖 API 进程内启动；`WorkingDirectory=/opt/hse/current/server`；`EnvironmentFile=/etc/hse/hse-outbox-worker.env`；`ExecStart=/usr/bin/node scripts/run-outbox-worker.cjs`；`Restart=on-failure`；`RestartSec=10`；单实例约束由 `OUTBOX_SINGLE_INSTANCE_LOCK_FILE` + advisory lock 共同保证 |
| `deploy/native/systemd/hse-api-readiness.service` | `Type=oneshot`；执行 `server/scripts/api-readiness-probe.cjs`（真实 PG `SELECT 1`），失败返回非 0 |
| `deploy/native/systemd/hse-api-readiness.timer` | 周期执行 readiness 探针（`OnUnitActiveSec=30s` 级别，供监控/systemd 状态观察） |
| `deploy/native/systemd/hse-outbox-worker-healthcheck.service` | `Type=oneshot`；执行 `server/scripts/outbox-worker-healthcheck.cjs`，检查心跳、DB 可达性、消费循环错误、单实例锁属主 PID |
| `deploy/native/systemd/hse-outbox-worker-healthcheck.timer` | 周期执行 Worker 健康门禁 |
| `deploy/native/env/hse-api.env.example` | API 独立环境模板；`DB_HOST/DB_PORT` 指腾讯云 PG；`OUTBOX_IN_PROCESS_WORKER_ENABLED=false`；`FEISHU_SYNC_ENABLED=false`；`HSE_AUTO_ASSESSMENT_ENABLED=false`；凭据占位为 `__REQUIRED_...__`（会被 `productionEnvGuard.js` 识别为占位而拒绝启动） |
| `deploy/native/env/hse-outbox-worker.env.example` | Worker 独立环境模板；补全 `FEISHU_CLIENT_MODULE`、`OUTBOX_FIELD_RESOLVER_MODULE`、`OUTBOX_FIELD_SCHEMA_MODULE`、`FEISHU_SYNC_SCHEMA_JSON`、`FEISHU_SYNC_ALLOWED_TARGETS`（明确 `appToken:tableId` 格式）、`FEISHU_OUTBOX_TARGET_MAP`、`OUTBOX_SINGLE_INSTANCE_LOCK_FILE=/run/hse-worker/outbox-worker.lock`、心跳文件/间隔等；`FEISHU_SYNC_ENABLED=false` 默认关闭 |
| `deploy/native/scripts/deploy-release.sh` | 版本目录准备与 `/opt/hse/current` 软链原子切换；可选 `systemctl restart hse-api`；仅当 `FEISHU_SYNC_ENABLED=true` 时重启 Worker；**绝不执行数据库迁移或 down migration**；切换前校验目标版本文件与 env 必需项 |
| `deploy/native/scripts/rollback-release.sh` | 将 `/opt/hse/current` 软链切回上一版本并重启 API/（如启用）Worker；**不触碰数据库**，不执行破坏性 down migration |
| `deploy/native/logrotate/hse-native.conf` | `/var/log/hse/*.log` 按日/大小轮转、压缩、保留份数与 `copytruncate`（或 `create`）建议 |
| `deploy/native/scripts/validate-native-deploy.cjs` | 静态校验器：unit 指令、路径、用户、env 引用、API/Worker 独立配置、`appToken:tableId` 示例、Worker 必需变量、占位符、禁止 API 内嵌 Worker 等 |
| `server/app.js` | 新增匿名 `GET /api/health/ready`：执行 `SELECT pg_sleep` 无关的 `SELECT 1 AS ok`（2s 超时），成功 200 `{status:'ready',database:'connected',responseTimeMs,timestamp}`，失败 503 `{status:'not_ready',database:'disconnected',...}`，`Cache-Control:no-store`，不返回主机/库名/错误细节 |
| `server/middleware/auth.js` | `PUBLIC_ROUTES` 精确加入 `{method:'GET', path:'/health/ready'}`（仅该路径方法，不使用前缀白名单） |
| `server/scripts/api-readiness-probe.cjs` | readiness CLI：默认 `http://127.0.0.1:3000/api/health/ready`；支持 `--url`、`--timeout-ms`、`--require-db`；exit 0 正常 / 1 不健康或不可达 / 2 参数错误；单行脱敏 JSON |
| `server/scripts/run-outbox-worker.cjs` | 新增可选 `OUTBOX_SINGLE_INSTANCE_LOCK_FILE` 文件锁（`fs.openSync(..., 'wx')` 写 `{pid,startedAt}`；同 PID 存活则 exit 1 `OUTBOX_WORKER_ALREADY_RUNNING`；陈旧/损坏锁清理后重试；`--once`/优雅关闭/异常路径统一 `cleanupPool` 释放）；未配置该变量时行为不变 |
| `server/scripts/outbox-worker-healthcheck.cjs` | 新增可选锁属主检查：配置锁文件时校验 PID 存活；锁缺失/不可读返回 `WORKER_LOCK_MISSING_OR_UNREADABLE`，属主死亡返回 `WORKER_LOCK_OWNER_NOT_ALIVE`，`healthy=false` exit 1；未配置时保持原行为 |

## 2. 服务启动、守护与相互独立性

- API 与 Worker 使用**两个独立 unit、两个独立 EnvironmentFile、两个独立进程**；API 环境模板显式 `OUTBOX_IN_PROCESS_WORKER_ENABLED=false`，避免 API 进程内拉起 Worker 造成重复消费者。
- Worker 由 `hse-outbox-worker.service` 独立管理；API 停止/重启不影响 Worker；Worker 停止/异常不阻塞 API 的 PG 业务事务（Outbox 仍由 PG 事务写入）。
- Worker 单实例：`OUTBOX_SINGLE_INSTANCE_LOCK_FILE` 文件锁阻止同一主机重复启动；Outbox 消费仍由 PG advisory lock 保证跨实例不重复消费。
- 服务异常恢复：API `Restart=always`；Worker `Restart=on-failure`（正常 `--once`/退出不拉起）；systemd `StartLimitBurst` 需在 Ubuntu 实机验证时确认（当前静态模板已配置合理默认，未实机演练）。
- 日志：`StandardOutput=journal`/`StandardError=journal`，`SyslogIdentifier` 区分 `hse-api`、`hse-outbox-worker`；宿主日志由 journald + `deploy/native/logrotate/hse-native.conf`（如另有文件日志）管理。

## 3. 健康检查设计

### 3.1 API readiness（检查 PostgreSQL 连通性，不以匿名 `/api/health` 200 代替 DB 就绪）

- `GET /api/health/ready` 匿名只读、无认证依赖（仅允许 `GET` 精确路径）；内部对 PG 执行 `SELECT 1 AS ok`（2s 超时）。
- DB 连通：HTTP 200 + `database:'connected'`；DB 断连/超时：HTTP 503 + `database:'disconnected'`。
- 旧 `/api/health` 仍保持原 liveness 语义（仅证明进程响应），**不得作为 DB 就绪证明**；readiness 探针与监控应使用 `/api/health/ready` 或 `api-readiness-probe.cjs`。
- 本机真实进程验证（非单元测试、非 Mock）：`F:\hse-local-test\logs\release-gate-02\api-readiness-result.json`，**11/11 PASS**。方法：本机 TCP 代理 `127.0.0.1:55439 → 55437` 模拟 DB 链路，API 进程监听 `127.0.0.1:57661` 连测试库 `test_r4_worker_template_01`：
  1. 正常：ready 200 `ready/connected`；probe exit 0；旧 `/api/health` 200 `{code:0,data:{status:'ok'}}`。
  2. 杀代理（API 进程不重启）：ready 503 `not_ready/disconnected`；probe exit 1；旧 `/api/health` 仍 200（证明旧 liveness 不能识别 DB 断连）。
  3. 重启代理：ready 200；probe exit 0。
  4. probe 不可达 exit 1；非法参数 exit 2。
- 日志：`api-readiness-api-process.log`、`api-readiness-proxy-1.log`、`api-readiness-proxy-2.log`。

### 3.2 Worker 健康门禁

- 健康脚本检查：心跳文件更新时间（超时判定）、DB 查询、消费循环状态/最近错误、锁属主 PID 存活；异常返回非 0 并输出脱敏 JSON。
- 本机真实子进程验证（`run-worker-single-instance-test.cjs`）：`F:\hse-local-test\logs\release-gate-02\rg2-worker-single\worker-single-instance-result.json`，**8/8 PASS**：
  1. 主 Worker 持锁启动 + 心跳正常；健康检查识别存活锁主。
  2. 第二 Worker 同锁启动被拒 exit 1 `OUTBOX_WORKER_ALREADY_RUNNING`，主进程仍存活。
  3. `SIGKILL` 强杀主进程后，即使伪造新鲜心跳，健康检查仍因 `WORKER_LOCK_OWNER_NOT_ALIVE` exit 1。
  4. 重启 Worker 回收陈旧锁、锁 PID 更新、健康检查恢复 exit 0。
  5. DB 端口错误时健康检查 `DB_UNREACHABLE` exit 1。
  6. 再次强杀后健康门禁失败。
  7. `--once` 真实进程正常退出后锁文件释放、exit 0。
- Windows 上 `child.kill('SIGTERM')` 为强制终止，**不能验证 SIGTERM 优雅退出**；优雅锁释放以 `--once` 正常退出路径验证；Ubuntu systemd `systemctl stop` 运行态标 `NOT_RUN`。
- Worker 当前候选完整子进程回归：`run-local-worker-runtime-test.cjs --db-name test_rg2_worker_runtime_01 --template test_r4_worker_template_01 --port 55437 --output-dir F:\hse-local-test\logs\release-gate-02\rg2-worker-runtime`，**8/8 PASS**（新建运行库 `test_rg2_worker_runtime_01`，日志 `worker-runtime-rg2.stdout.log`、结果 `rg2-worker-runtime\worker-runtime-result.json`）：启动和心跳、Outbox 实际消费、重复事件幂等、外部 Mock 5xx 重试、PG 断连（terminate backend）恢复、Worker 异常退出检测、重启恢复消费、DB 不可达健康检测。

## 4. 本机验证命令与结果

| 验证项 | 命令/脚本 | 结果 |
| --- | --- | --- |
| 原生部署静态校验 | `node deploy/native/scripts/validate-native-deploy.cjs` | **71/71 PASS**，0 failed，`systemdRuntimeStatus: NOT_RUN_WINDOWS_HOST`；结果 `F:\hse-local-test\logs\release-gate-02\native-deploy-static-validation.json` |
| API readiness 真实进程 | `F:\hse-local-test\scripts\release-gate-02\run-api-readiness-test.cjs` | **11/11 PASS**；`api-readiness-result.json` |
| Worker 当前候选子进程 | `run-local-worker-runtime-test.cjs ...` | **8/8 PASS**；`rg2-worker-runtime\worker-runtime-result.json` |
| Worker 单实例/健康门禁 | `F:\hse-local-test\scripts\release-gate-02\run-worker-single-instance-test.cjs` | **8/8 PASS**；`rg2-worker-single\worker-single-instance-result.json` |
| `systemd-analyze verify` / systemd 启停 | — | **`NOT_RUN`**（Windows 无 systemd，未安装 WSL/Docker，不虚报） |
| Ubuntu 22.04 Node24 运行态 | — | **`NOT_RUN`**（需用户授权预发/目标主机） |

## 5. 未完成项与真实原因

1. **Ubuntu systemd 运行态验证 `NOT_RUN`**：本机为 Windows，不能真实运行 systemd；禁止安装 WSL/systemd，需在授权预发主机执行，验证 unit 启动、独立重启、崩溃自动拉起、timer 探针、日志与轮转、Worker 单实例。
2. **Node24 运行态未验证**：本机为 Node `v22.23.2`，本轮未安装/切换 Node24；目标主机 Node24 需在预发授权验证（或正式变更基线为 Node22 并重新验证）。
3. **PM2 未作为本轮首选**：采用 systemd 原生守护，不新增 PM2 依赖；如需 PM2 需另行评估并验证。
4. **生产配置/Nginx/域名/TLS**：本轮不改生产配置，只提供 native 模板与只读待确认项。
