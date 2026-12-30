# PA01-WP-A：Worker 发布门禁修复报告

> 任务：WP-A Worker 发布门禁修复（A1 部署门禁 / A2 回滚门禁 / A3 CI/CD 统一 / A4 Worker 监控）。
> 范围：只做必要代码修复与相关测试，不引入无关功能，**未 push**，未连接生产/腾讯云，本机无 Docker，未伪造运行态。

## 0. 基线与提交回执

| 项 | 值 |
|---|---|
| 工作树 | `F:\hse-production-acceleration-01\worktrees\candidate` |
| 分支 | `integration/hse-production-acceleration-01` |
| 基线 HEAD（FIX03） | `21e6c36dd0e4ae95cd6f481eb8673a8413c49fff` |
| 基线 tree | `e049e1118642e70418f972e5a907feebe99fd6a3` |
| 首个提交 SHA | `1f8a94c4a0db057461b9cdd76837a4b2b5ac7084`（tree `df72ee24d43f27d8203afbc886ef37cb36b5c96e`，parent `21e6c36d…`） |
| 补强提交 SHA | `009debc40219a0dce88f92b5e109da5181398b94`（tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`，parent `1f8a94c4…`） |
| 补强提交变更 | 3 文件，`+67 / -3`（outboxWorkerHealth.js / outbox-worker-healthcheck.cjs / wp-a 单测） |
| 累计变更 | 15 文件，`+865 / -104`（两提交合计） |
| 当前 HEAD | `009debc40219a0dce88f92b5e109da5181398b94` |
| 推送状态 | **未 push**（未修改 main / PR #7 / Wave2 集成分支；补强为追加 commit，未 amend 历史） |

### 0.1 变更文件清单（file:line 摘要）

| 文件 | 类型 | 说明 |
|---|---|---|
| `deploy/scripts/worker-health-gate.sh` | 新增 59 行 | 部署/回滚共享 fail-closed Worker 健康门禁函数 `hse_worker_wait_healthy` |
| `deploy/deploy.sh` | 修改 | source 门禁库（L41-42）；`wait_worker_healthy` 硬门禁（L198-199）；主流程去掉 `|| true`（L302-303） |
| `deploy/rollback.sh` | 修改 | source 门禁库（L51-52）；Worker 镜像覆盖（L503-507）；回滚后 Worker 硬门禁（L555-561）；失败 `exit 1`（L671-677） |
| `deploy/docker-compose.production.yml` | 修改 | Worker 启用 CLI healthcheck、心跳文件/阈值 env、合并 `<<: *backend-env`（L137-160） |
| `deploy/Dockerfile.backend` | 修改 | 更新 Worker 健康检查注释（L41-43） |
| `server/workers/outboxWorkerHealth.js` | 新增 148 行 | 纯函数健康判定 + 心跳载荷构造（fail-closed 口径单一来源） |
| `server/scripts/outbox-worker-healthcheck.cjs` | 新增 174 行 | 容器内 CLI 健康检查：心跳新鲜度 + DB `SELECT 1` + Outbox 计数 + 连续错误可控 |
| `server/workers/outboxWorkerRuntime.js` | 修改 | 心跳文件写入（L21、L282-285、L382-390、L462、L497） |
| `server/routes/outboxAdmin.js` | 修改 | 新增管理员只读 `GET /api/admin/outbox/worker-health`（L72-117） |
| `server/scripts/run-outbox-worker.cjs` | 修改 | 透传 `OUTBOX_HEARTBEAT_FILE`（L162） |
| `.github/workflows/ci-cd.yml` | 修改 | deploy 改为唯一发布入口（手动触发），统一走 `deploy/deploy.sh`（L328-357） |
| `.github/workflows/deploy.yml` | 修改 | 停用 SSH 自动部署，仅保留 lint/typecheck/test/build 构建验证（L89-132） |
| `server/.env.example` | 修改 | 心跳/阈值环境变量说明 |
| `server/db/audit/t3-schema-compat-audit.json` | 再生成 | `scannedJsFiles 1108→1111`（新增 3 个运行时/脚本文件；occurrences 3416 不变） |
| `server/__tests__/wp-a-worker-health.unit.test.js` | 新增 259 行 | 心跳/判定/CLI 评估 Node mock 单测 |

## 1. A1 部署门禁 —— 结论：PASS_WITH_GAPS（本地门禁逻辑/单测通过；真实 Docker 运行态 NOT_RUN）

### 1.1 改动内容

- **旧行为（基线）**：`deploy/deploy.sh` 原 L321 为 `wait_worker_running || true`，且 `wait_worker_running` 只核对容器 `State.Status == running`，不证明 Worker 真正可用；失败仅 warn 后放行。
- **新行为**：
  1. 新增共享门禁库 `deploy/scripts/worker-health-gate.sh`，函数 `hse_worker_wait_healthy <container> <max_wait> <interval>`：
     - 容器 `exited/dead/not_found` → 直接判失败；
     - `Health.Status=healthy` → 通过；`unhealthy` → 失败；
     - 编排无 Health 状态（旧 compose）→ `docker exec <container> node scripts/outbox-worker-healthcheck.cjs` 权威判定；
     - 超时未证明健康 → fail-closed 返回 1。
  2. `deploy/deploy.sh`：主流程 `wait_healthy` 之后调用 `wait_worker_healthy`，**移除 `|| true`**；脚本 `set -euo pipefail`，门禁失败即非 0 退出，**不执行 `show_result`（不输出“部署完成”）**。
  3. compose 启用 Worker healthcheck：`test: ["CMD","node","scripts/outbox-worker-healthcheck.cjs"]`，`interval 15s / timeout 10s / retries 3 / start_period 30s`；心跳文件落在可写 tmpfs `/tmp`（`read_only: true` 根文件系统下 `/tmp` 为 tmpfs，见 compose L165-166）。
  4. 健康判定不能只看容器 running，CLI 至少验证：心跳新鲜度（`writtenAt` 在阈值内）、状态 `running`、DB `SELECT 1`、消费循环是否真正跑过（`runsCompleted >= 1`）、最近一次运行时间新鲜（`lastRunAt` 在阈值内）、Outbox `pending/retry_wait/dead` 计数与最老未处理年龄、`consecutiveErrors ≤ 阈值`；任一无法证明即不健康。

### 1.2 健康判定口径（fail-closed，单一来源 `server/workers/outboxWorkerHealth.js`）

| 检查项 | 失败原因码 | 判定 |
|---|---|---|
| 心跳文件存在 | `HEARTBEAT_MISSING` | 缺失即不健康 |
| 心跳未过期 | `HEARTBEAT_STALE` | `now - writtenAt > heartbeatMaxAgeMs` 不健康 |
| 状态 running | `WORKER_NOT_RUNNING` | `running !== true || status !== 'running'` 不健康 |
| 数据库可达 | `DB_UNREACHABLE` | `SELECT 1` 失败不健康 |
| 连续错误可控 | `CONSECUTIVE_ERRORS_EXCEEDED` | `consecutiveErrors > maxConsecutiveErrors` 不健康 |
| 消费循环已证明 | `CONSUME_LOOP_NOT_PROVEN` | `runsCompleted < 1`（从未完成一轮 runOnce）不健康 |
| 最近运行时间新鲜 | `LAST_RUN_STALE` | `lastRunAt` 缺失或 `now - lastRunAt > heartbeatMaxAgeMs` 不健康 |

- `lastSuccessAt` 仅作记录；**无成功消费记录（空事件场景）不单独判不健康**——只要一轮 `runOnce` 成功（`runsCompleted >= 1`）即算循环已证明。
- 默认阈值：`OUTBOX_HEARTBEAT_MAX_AGE_MS=90000`，`OUTBOX_MAX_CONSECUTIVE_ERRORS=5`，可由 compose env 覆盖；`lastRunAt` 新鲜度与心跳新鲜度同口径（`start_period 30s` 内首轮完成由 healthcheck 调度兜底，pollMs 默认 3000 远小于 90s）。

### 1.3 日志脱敏

- 门禁库只输出容器状态码与健康状态码，不打印环境变量/连接串/密码/Token/业务 payload；
- 门禁调用 `docker exec ... >/dev/null 2>&1`，CLI 的 JSON 摘要不进入部署日志；
- 心跳载荷仅含非敏感统计（workerId、status、计数、时间戳、脱敏错误摘要、安全 summary 子集），不含 target、appToken、tableId、payload；见 `outboxWorkerHealth.js` `SAFE_HEARTBEAT_SUMMARY_FIELDS`。

### 1.4 验证与未验证项

- 本地：`bash -n` 3 个脚本 exit 0；`node --check` 6 个 JS exit 0；fake-docker 行为测试 6/6 通过（见 §4）。
- **NOT_RUN**：真实 Docker `build/up`、compose healthcheck 调度、容器内 CLI 实际执行（本机无 Docker，未连服务器）。
- **EXTERNAL_BLOCKED**：真实 PG 连通性、真实 Outbox 积压与心跳新鲜度在隔离库上的端到端证明（本轮按任务允许口径用 Node mock 覆盖 runtime 心跳/CLI 评估与脚本 gate 行为）。

## 2. A2 回滚门禁 —— 结论：PASS_WITH_GAPS（本地门禁逻辑/单测通过；真实回滚 NOT_RUN）

### 2.1 改动内容

- **旧行为（基线）**：`deploy/rollback.sh` 原 L548-557 仅核对 Worker 容器 running，warn 不阻断；API 健康被当作完整系统健康。
- **新行为**：
  1. 回滚后 `health_check` 内调用同一 `hse_worker_wait_healthy`（rollback.sh L557-561）；Worker 未通过健康门禁 → `all_healthy=false` → `health_check` 返回 1。
  2. 主流程 `if health_check; then show_result success; else auto_recover; show_result recovered; exit 1; fi`（L671-677）：**Worker 无法恢复时回滚整体返回失败（exit 1）**，不以 API 健康替代完整系统健康。
  3. 镜像覆盖补齐 Worker 段：`start_target_version` 后端镜像 `image:` 覆盖同时作用于 `hse-backend` 与 `hse-outbox-worker`（L503-507），避免 Worker 仍跑旧镜像；compose 覆盖风险通过两段独立 sed 区间分别限定服务名处理。

### 2.2 未验证项

- **NOT_RUN**：真实回滚流程（镜像回退、Worker 重启重连 PG、消费循环恢复/pending 下降）在本机与服务器均未执行。
- **EXTERNAL_BLOCKED**：隔离 PG 55435 上的回滚后心跳/成功消费/pending 下降端到端证明。

## 3. A3 CI/CD 统一 —— 结论：PASS（静态 YAML 校验 + 本地检查通过；真实 Actions 触发 EXTERNAL_BLOCKED）

### 3.1 改动内容

- **唯一正式发布入口**：`.github/workflows/ci-cd.yml` 的 `deploy` job。
  - 触发条件改为 `if: github.event_name == 'workflow_dispatch' && inputs.deploy_enabled == true`（L330）；**push main 不再自动部署**。
  - SSH 步骤不再内联 `docker compose up -d`，统一调用 `./deploy/deploy.sh`（L357），由该脚本承载 DB/Backend/Frontend 健康检查与 Worker 硬门禁；删除原“WARNING: Health check failed”弱提示。
- **`.github/workflows/deploy.yml`**：停用 SSH 自动部署（移除 `appleboy/ssh-action` 与 `up -d`），job 更名 `build-verify`，保留 ESLint、TypeScript 类型检查、单测、前端构建与产物上传作为纯构建验证（L47-119）；文件头注明正式发布唯一入口为 ci-cd.yml。
- 服务清单、Worker 启动方式（`node scripts/run-outbox-worker.cjs`）、失败处理口径与 compose 一致；未新增第二套自动部署路径。

### 3.2 校验

- YAML 解析通过（`js-yaml`），结构断言：deploy job 存在且仅手动触发、调用 `deploy/deploy.sh`、无弱 WARNING；deploy.yml 无 `ssh-action`、无 `up -d`、job 名为 `build-verify`。证据：`evidence/wp-a/yaml-validation.json`。
- **EXTERNAL_BLOCKED**：在缺 workflow scope 的 OAuth token 下无法 push，真实 Actions 工作流未触发验证；工作流定义已提交到本地候选分支。

## 4. A4 Worker 监控 —— 结论：PASS_WITH_GAPS（查询口径落地；真实数据面 NOT_RUN）

### 4.1 可查询字段与来源

| 监控字段 | CLI `outbox-worker-healthcheck.cjs` 输出 | 只读端点 `GET /api/admin/outbox/worker-health` |
|---|---|---|
| Worker 存活（running + 心跳在） | `checks.heartbeatPresent/heartbeatFresh/heartbeatRunning` | `worker.heartbeatPresent` + `worker.heartbeat` |
| 消费循环已证明 | `checks.loopProven` / `worker.runsCompleted` | `worker.heartbeat.runsCompleted` |
| 最近运行时间 | `checks.lastRunFresh` / `worker.lastRunAt` | `worker.heartbeat.lastRunAt` |
| 最后成功消费时间 | `worker.lastSuccessAt`（仅记录，空事件不判失败） | `worker.heartbeat.lastSuccessAt`（心跳可读时） |
| Outbox pending 数量 | `outbox.pending` | `outbox.pending` |
| 失败（dead）数量 | `outbox.dead` | `outbox.dead` |
| 重试（retry_wait）数量 | `outbox.retryWait` | `outbox.retryWait` |
| 最老未处理事件年龄（秒） | `outbox.oldestPendingAgeSeconds` | `outbox.oldestPendingAgeSeconds` |
| 数据库连接状态 | `dbConnected`（`SELECT 1`） | `dbConnected`（`SELECT 1`） |
| 连续错误数 | `worker.consecutiveErrors` | `worker.heartbeat.consecutiveErrors` |

### 4.2 实现要点

- 心跳文件：runtime 在 `start()` 与每轮循环结束后写入（失败不阻断消费循环，写入错误仅记录脱敏摘要）；未配置 `OUTBOX_HEARTBEAT_FILE` 时不产生任何文件 IO（测试/内嵌模式安全）。
- CLI：`SELECT 1` + 分组计数 + 最老 pending 年龄查询；输出非敏感 JSON；退出码 `0=healthy / 1=unhealthy / 2=脚本配置或异常`。
- 端点：复用 `getOutboxStats`，管理员鉴权继承 `requireRole('admin','system_admin')`；**独立 Worker 容器 tmpfs 心跳对后端容器不可见**，故 Worker 存活/最后成功消费时间的权威判定来源是部署/回滚门禁与 CLI；端点在心跳文件可读（内嵌模式或共享卷）时附带心跳摘要。
- 未引入 Prometheus 等大型系统。

### 4.3 未验证项

- **NOT_RUN**：真实端点 HTTP 200/401/403/数据面字段在运行后端上的实测；本轮仅静态挂载与单测覆盖。

## 5. 测试与证据

### 5.1 命令与结果

| 类别 | 命令 | 退出码 | 结果 |
|---|---|---|---|
| Shell 语法 | `bash -n deploy/deploy.sh deploy/rollback.sh deploy/scripts/worker-health-gate.sh`（Git Bash） | 0 / 0 / 0 | 全部通过 |
| JS 语法 | `node --check` 6 个改动 JS | 0 | 全部通过 |
| YAML 解析/结构 | `node tools/wp-a/validate-yaml.cjs` | 0 | 全部断言通过 |
| 密钥扫描（改动源码） | `node tools/wp-a/secret-scan.cjs` | 0 | 10 文件，0 命中 |
| 仓库密钥扫描 | `node deploy/ci/secret-scan.mjs --workspace .` | 1（基线既有发现） | 本轮新增文件 0 命中；629 条为基线既有，未在本轮处置 |
| 目标单测（首跑） | `npx jest --runTestsByPath wp-a / r03-outbox-worker / r04-t0b-runtime / r04-t0b-admin-app` | 0 | 4 suites / **48 passed** |
| 审计指纹套件复跑（首跑） | `npx jest r04-t3-schema-compat-audit wps-reverse-write-hard-ban` | 0 | 2 suites / **67 passed** |
| 全量单测（首跑） | `npx jest` | 1 | 2 suites/3 tests 失败（审计指纹计数，已再生成修复） |
| 全量单测（终跑） | `npx jest` | 1 | 171/172 suites，**2846/2847 tests passed**；唯一失败为既有 `insurance-file` 流式 error 用例（见 §5.3） |
| 补强复跑：目标单测 | `npx jest --runTestsByPath wp-a / r03-outbox-worker / r04-t0b-runtime / r04-t0b-admin-app` | 0 | 4 suites / **51 passed**（新增 runsCompleted=0 / lastRunAt 过期 / 空事件 healthy 3 例） |
| 补强复跑：审计指纹 | `npx jest r04-t3-schema-compat-audit wps-reverse-write-hard-ban` | 0 | 2 suites / **67 passed**；审计 JSON 无漂移（occurrences 3416，scannedJsFiles 1111） |
| 补强复跑：全量单测 | `npx jest`（TEMP/TMP 指向 F 盘临时目录） | 0 | **172/172 suites，2850/2850 tests passed**（含既有波动用例本轮通过） |
| 行为测试 | `bash tools/wp-a/gate-behavior-test.sh`（fake docker） | 0 | **6/6 PASS** |

### 5.2 行为测试场景（fake docker，模拟门禁退出码与日志脱敏）

| 场景 | 期望退出码 | 实际 | 结论 |
|---|---|---|---|
| healthy（running + Health=healthy） | 0 | 0 | PASS |
| 心跳过期（running + unhealthy，CLI 退 1） | 1 | 1 | PASS |
| 容器 exited | 1 | 1 | PASS |
| DB 失败（unhealthy，CLI 退 1） | 1 | 1 | PASS |
| 无 Health 状态 + exec 成功 | 0 | 0 | PASS |
| 无 Health 状态 + exec 失败 | 1 | 1 | PASS |

日志脱敏断言：以上场景输出均不含 `superSecret / Bearer / app_secret / POSTGRES_PASSWORD / password= / token=abc / pg://` 特征。

### 5.3 既有失败/波动说明（非本轮引入）

- `__tests__/insurance-file.unit.test.js`：全量并行运行时 1 个流式 error 事件用例超时/未处理 ENOENT；**隔离复跑 12/12 passed**（`evidence/wp-a/jest-insurance-file-isolated.log`）。该用例不涉及 outbox/worker/admin，属既有时序敏感波动。
- 审计指纹 JSON 按既有流程由 `node server/scripts/audit-t3-schema-compat.cjs --out ...` 再生成，仅 `scannedJsFiles 1108→1111`，`totalOccurrences=3416` 不变。

### 5.4 证据索引（`F:\hse-production-acceleration-01\evidence\wp-a\`）

| 文件 | 内容 |
|---|---|
| `static-check.json` | node --check / bash -n 退出码与 stderr |
| `yaml-validation.json` | compose 与两个 workflow YAML 解析 + 结构断言 |
| `secret-scan.json` | 改动源码硬编码密钥扫描（0 命中） |
| `repo-secret-scan.json` | 仓库全量密钥扫描文本报告（基线既有发现） |
| `jest-targeted.log` | WP-A + 既有 outbox/worker/admin 目标单测日志（首跑） |
| `jest-audit-recheck.log` | 审计指纹 + WPS 硬封禁套件复跑日志（首跑） |
| `jest-targeted-recheck2.log` | 补强后目标单测复跑日志（51 passed） |
| `jest-audit-recheck2.log` | 补强后审计指纹套件复跑日志（67 passed） |
| `jest-full-unit.log` | 全量首跑日志（含已修复的指纹失败） |
| `jest-full-final.log` | 全量终跑日志 |
| `jest-full-recheck2.log` | 补强后全量复跑日志（172/172 suites，2850/2850 tests passed） |
| `jest-insurance-file-isolated.log` | 既有波动用例隔离复跑日志 |
| `gate-behavior.log` | fake-docker 门禁行为测试日志 |

### 5.5 工具索引（`F:\hse-production-acceleration-01\tools\wp-a\`）

| 文件 | 用途 |
|---|---|
| `validate-yaml.cjs` | compose / workflow YAML 解析与结构断言 |
| `static-check.cjs` | node --check + bash -n 汇总 |
| `secret-scan.cjs` | 改动源码硬编码密钥扫描 |
| `gate-behavior-test.sh` | fake-docker 门禁行为测试驱动 |
| `fake-docker/docker.cjs`、`fake-docker/docker` | 模拟 `docker inspect/exec` 的 fake CLI 与包装器 |

## 6. 未解决缺口与门禁状态

### 6.1 仍未解决/未验证

1. **真实运行态未验证（NOT_RUN / EXTERNAL_BLOCKED）**：本机无 Docker，未在服务器执行 `deploy/deploy.sh`、`rollback.sh`、compose healthcheck 调度与容器内 CLI；真实 PG 心跳新鲜度、DB 连通、pending/dead/retry/最老年龄数据面未端到端证明。
2. **隔离 PG 未启动**：本轮按任务允许口径以 Node mock 覆盖 runtime 心跳/healthcheck 判定与脚本 gate 行为；未在 55435 起隔离库做真实 SQL 心跳/积压核对。
3. **Actions 未实跑**：缺 workflow scope，工作流仅静态校验；手动 dispatch → SSH → deploy.sh 全链路未在 GitHub 侧验证。
4. **既有基线密钥扫描发现**：629 条为基线既有（tools/verify-*、docs、登录页等），本轮未处置；新增代码 0 命中。
5. **既有时序波动用例**：`insurance-file` 流式 error 用例在并行全量下偶发失败，隔离通过，未在本轮修改其实现。

### 6.2 状态回执（按允许状态词表）

- 代码修复完成：**PASS**
- 本机相关单测/行为测试：**PASS_WITH_GAPS**
- 真实 Docker / PG / 服务器运行态：**NOT_RUN**
- GitHub Actions 实跑：**EXTERNAL_BLOCKED**
- 生产准入 / 正式发布：**NOT_READY**（本轮代码与本地测试通过，不等于生产 READY；未连接生产、未部署、未切流）

### 6.3 边界声明

- 未修改 FIX03/FIX02/FIX01 历史目录；未操作生产数据库、Cloudflare、Nginx、飞书、G 盘及 D 盘原始小程序；未部署、未切流、未安装软件、未修改现有 PG 服务及数据目录。
- 交付包/证据未含连接串、密码、Token、业务 payload；本轮仅提交必要单测，测试脚本与证据留在仓库外 `tools/`、`evidence/` 目录。
