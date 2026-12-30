# PA01-WP-E：最终候选独立验证报告（只读验证）

> 任务：HSE-PRODUCTION-ACCELERATION-01 WP-E 最终候选独立验证（只读验证，不改业务代码、不 push、不上传公开仓）。
> 验证时间：2026-12-30（Asia/Shanghai, UTC+8）
> 验证环境：本机 Windows 11（Node.js v22.23.2 / npm 10.9.8 / PostgreSQL 17.10 隔离实例）；本机无 Docker。
> 边界声明：未连接腾讯云生产库 / 5432 / 55433 / 55434 / 15854 / 生产服务器；未修改 main / PR #7 / 其他 worktree；未部署、未切流、未安装软件、未修改现有 PG 服务及其数据目录。

## 0. 候选基线回执

| 项 | 值 | 证据 |
|---|---|---|
| 工作树 | `F:\hse-production-acceleration-01\worktrees\candidate` | — |
| 分支 | `integration/hse-production-acceleration-01` | `logs/01-baseline-diff.log` |
| 最终 HEAD | `009debc40219a0dce88f92b5e109da5181398b94` | `logs/01-baseline-diff.log` |
| 最终 Tree | `73071bb5c70072ecca22aee7ebdcb164b7d7cce4` | `logs/01-baseline-diff.log` |
| HEAD Parent | `1f8a94c4a0db057461b9cdd76837a4b2b5ac7084` | `logs/01-baseline-diff.log` |
| FIX03 基线 HEAD | `21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`（tree `e049e1118642e70418f972e5a907feebe99fd6a3`） | `logs/01-baseline-diff.log` |
| 工作树状态 | 干净（`git status --short` 0 行，验证前后一致） | `logs/01-baseline-diff.log`、`logs/08-migration-review.log` |
| 提交数（基线..HEAD） | 2 个提交：`1f8a94c`（Worker 发布/回滚硬门禁、CI/CD 统一入口与只读监控）、`009debc`（补强 Worker 健康门禁消费循环证明判定） | `logs/01-baseline-diff.log` |
| 变更文件 | 15 个唯一文件，`+862 / -101`（两提交合计；首提交 15 文件，补强提交改动其中 3 文件） | `logs/01-baseline-diff.log`、`logs/08-migration-review.log` |

> 说明：任务书预估“17 文件”，实测合并去重为 **15 个唯一文件**（15 + 3 两次文件变更操作）。改动全部落在 `.github/workflows/`、`deploy/`、`server/` 范围内，无无关文件。

## 1. 结论汇总

| # | 验证项 | 状态 | 关键结果 | 证据 |
|---|---|---|---|---|
| 1 | 基线 / 差异核对 | **PASS** | HEAD/Tree/Parent 与目标一致；基线为祖先；工作树干净；15 文件全部为 WP-A 范围 | `logs/01-baseline-diff.log` |
| 2 | 全量 Jest（单元，DB-free） | **PASS** | 退出码 0；**172/172 suites，2850/2850 tests**，0 FAIL；148.4s | `logs/02-jest-full-run.log`、`logs/02-jest-full-run.exit` |
| 3 | Worker 专项（目标单测 + fake-docker 行为） | **PASS** | 目标单测 **6 suites / 80 tests** 退出 0；fake-docker 门禁行为 **6/6 PASS** 退出 0 | `logs/03-worker-jest.log`、`logs/03-worker-gate-behavior.log` |
| 4 | 权限 / 跨组织专项（DB-free 单测） | **PASS** | **10 suites / 182 tests** 退出 0（9 套件 171 + 守卫套件 11） | `logs/04-perm-jest.log`、`logs/04-perm-guard.log` |
| 5 | PostgreSQL 隔离集成测试 | **PARTIAL** | 隔离 PG 17.10 @127.0.0.1:55435 启动并连通；Outbox 链路集成测试 **FAIL 3/3**（既有 schema 漂移，非本轮引入）；其余权限/跨组织集成套件因缺专用恢复库 **NOT_RUN** | `logs/05-pg-smoke.log`、`logs/05-pg-integration.log`、`logs/05-pg-outbox-chain.log` |
| 6 | PC 生产构建（web-naive） | **PASS_WITH_GAPS** | Vite 本体构建成功，产物 **429 文件 / 7,825,276 B**，`index.html` 存在；产物门禁对路由剔除过滤字面量报 1 处（既有前端未改动、产物字节数与 FIX03 基线一致） | `logs/06-build-naive.log` |
| 7 | 静态与秘密扫描 | **PASS** | 改动源码 10 文件 0 命中；仓库全量 **629 命中（=基线 629，新增 0）**；`bash -n` 3 脚本退出 0；`node --check` 6 文件退出 0；YAML 14 项断言全过 | `logs/07-secret-scan-changed.log`、`logs/07-repo-secret-scan.json`、`logs/07-bash-n.log`、`logs/07-node-check.log`、`logs/07-yaml-validation.log` |
| 8 | 迁移审查 | **PASS** | 本轮 **0 个新增/修改迁移 SQL**；唯一 DB 相邻改动为审计指纹 JSON 再生成（scannedJsFiles 1108→1111，totalOccurrences 3416 不变） | `logs/08-migration-review.log` |
| 9 | 备份 / 恢复演练（隔离 PG） | **PASS** | `pg_dump -Fc` 1,052,205 B，SHA256 已记录；`pg_restore` 到新隔离库，行数/表数一致 | `logs/09-backup-restore.log`、`logs/09-backup-manifest.txt` |
| 10 | Git 补丁复现 | **PASS** | 2 个 patch 在独立临时树从基线 `21e6c36` 应用，最终 tree `73071bb…` 与候选一致；patch-id 一致；临时树已清理 | `patches/`、`logs/10-patch-repro.log` |
| 11 | 运行态 / 生产状态 | **EXTERNAL_BLOCKED / NOT_READY** | 真实 Docker/Compose 运行态、真实 PG 心跳/积压端到端、Actions 实跑均未在本机验证；不得把单测/静态检查冒充运行态 | 见 §4 |

## 2. 逐项明细

### 2.1 基线 / 差异核对（项 1）— PASS

- 命令：`git status --short --branch`、`git rev-parse HEAD`、`git log -1 --format="%T/%P"`、`git merge-base --is-ancestor 21e6c36 HEAD`、`git diff-tree -r --name-only <base> HEAD`。
- 结果：
  - HEAD `009debc40219a0dce88f92b5e109da5181398b94`；Tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`；Parent `1f8a94c4a0db057461b9cdd76837a4b2b5ac7084`。
  - 基线 `21e6c36…` 为 HEAD 祖先（`--is-ancestor` 退出 0）。
  - `git status --short` 0 行；工作树干净。
  - 合并去重 15 文件（清单见 `logs/01-baseline-diff.log`），无 SQL、无前端业务文件、无文档/夹具混入。

### 2.2 全量 Jest（项 2）— PASS

- 命令（server 目录，TEMP/TMP 重定向到 F 盘临时目录）：`npm test -- --runInBand`（等价 `cross-env NODE_ENV=test jest --runInBand`，默认仅收集 `*.unit.test.js`，不连库）。
- 结果：退出码 **0**；**Test Suites: 172 passed / 172 total；Tests: 2850 passed / 2850 total；Snapshots: 0；Time 148.419s**。
- 已知波动用例（`insurance-file` 流式 error 事件）本轮通过，未出现 FAIL，无需隔离复跑；未伪造全绿。
- 测试产生 `docs/.../fix09-unit-evidence.json` 副作用后，已按要求 `git checkout -- docs` 恢复，复查工作树干净（见 `logs/01-baseline-diff.log` 之后的状态记录）。
- 证据：`logs/02-jest-full-run.log`（UTF-16 编码）、`logs/02-jest-full-run.exit`（`EXIT_MARKER_CODE=0`）。

### 2.3 Worker 专项（项 3）— PASS

**目标单测**（`server` 目录，隔离 TEMP）：

- 命令：`node node_modules\jest\bin\jest.js --runInBand --runTestsByPath <6 文件>`（wp-a 健康门禁 + 既有 outbox/worker/admin 套件）。
- 结果：退出码 **0**；**6 suites / 80 tests passed**；0 FAIL。
- 覆盖文件：`wp-a-worker-health.unit.test.js`、`r03-outbox-worker`、`r03-closure-outbox-sync`、`r04-t0b-pkg1-outbox-tx`、`r04-t0b-pkg2-admin-app`、`r04-t0b-pkg2-worker-di`。
- 证据：`logs/03-worker-jest.log`、`logs/03-worker-paths.txt`、`logs/03-worker-jest.exit`。

**fake-docker 门禁行为测试**（Git Bash，`tools/wp-a/gate-behavior-test.sh`）：

- 结果：**PASS=6 / FAIL=0**，脚本退出 0。六场景：healthy / 心跳过期 / 容器 exited / DB 失败 / 无 Health 状态 exec 成功 / 无 Health 状态 exec 失败；日志脱敏断言通过（无 `superSecret / Bearer / app_secret / POSTGRES_PASSWORD / password= / token=abc / pg://` 特征）。
- 证据：`logs/03-worker-gate-behavior.log`。

### 2.4 权限 / 跨组织专项（项 4）— PASS

- 命令：`node node_modules\jest\bin\jest.js --runInBand --runTestsByPath <权限/范围/守卫套件>`。
- 结果：退出码 **0**。
  - 第 1 组：**9 suites / 171 tests**（`lineApersonnelRecordsOrgScope`、`w3-data-scope`、`w2-b-employee-profile-identity`、`hazardOrgAttribution`、`hazardResolvedMapping`、`inspection-production-boundary`、`inspectionCenterService.fix03`、`employee-violations-lookup`、`r04-t2-permission-matrix-contract`）。
  - 第 2 组（守卫单测 `middleware/pendingApprovalGuard.unit.test.js`）：**1 suite / 11 tests**。
  - 合计 **10 suites / 182 tests**，0 FAIL。
- 说明：`legacy-hazard-read-permission-closure.test.js`、`hse-employee.permissions.test.js`、`hazardProductionScope.integration.test.js` 等为连库集成测试，归项 5，不在 DB-free 单测集合内。
- 证据：`logs/04-perm-jest.log`、`logs/04-perm-guard.log`、`logs/04-perm-paths.txt`。

### 2.5 PostgreSQL 隔离测试（项 5）— PARTIAL

**环境与连通性（PASS）**

- 二进制：`D:\PostgreSQL\17\bin`（PostgreSQL 17.10）；隔离 datadir `F:\hse-production-acceleration-01\isolated\pgdata`（从已停止的 FIX03 隔离集群复制）。
- 仅监听 `127.0.0.1:55435`，trust 认证；既有 `5432`（PID 9688）、`55433`（PID 38680）、`15854`（PID 32604）全程未触碰。
- 冒烟：`SELECT 1`、`current_database()`、`pg_sync_outbox` 计数（wpb=0）、wpb 177 张基表，均通过。证据：`logs/05-pg-smoke.log`。

**已尝试的集成测试（FAIL，如实记录）**

- 套件：`__tests__/sprint05-pg-outbox-chain.test.js`（集成配置 `jest.integration.config.js`，`ALLOW_INTEGRATION_TESTS=true`，`DB_PORT=55435`，库 `test_sprint05_outbox_01`）。
- 结果：退出码 **1**；**1 suite / 3 tests failed**。失败原因：`column "department" of relation "employee" does not exist`——该较早 Sprint 的用例引用旧版 employee 列，而可用隔离 dump schema 暴露的是 `roster_department`，属于**既有测试/快照 schema 漂移**；WP-A 改动不涉及 employee schema，也未修改该测试，**非本轮引入**。未通过补列/改测试方式掩盖。
- 证据：`logs/05-pg-outbox-chain.log`、`logs/05-pg-integration.log`。

**未运行项（NOT_RUN / EXTERNAL_BLOCKED）**

- 其余权限/跨组织及 r03-pg 集成套件依赖专用恢复库（`test_hse_integration_blocker_01`、`test_w2prep_b_*`、`test_hse_usa3_*`、r03-pg 组库等）和/或在线 Express HTTP 探针；本隔离集群内无对应快照，本轮 **NOT_RUN**。
- 权限/跨组织的 DB-free 单测已在项 4 覆盖（10/182 PASS）。未尝试连接生产或任何禁用端口。
- 测试后隔离 PG 已 `pg_ctl -m fast` 停止（退出 0），55435 不再监听。

### 2.6 PC 生产构建（项 6）— PASS_WITH_GAPS

- 目录：`安全看板vben`（`node_modules` 为既有 Junction，指向 `F:\hse-sprint13\worktrees\wp-d-pc\...`）。
- 命令：`scripts/build-prod.ps1`（目标应用 `apps/web-naive`，`vite build --mode production`，随后执行 dist mw-exclusion 门禁）；TEMP/TMP 重定向 F 盘。
- 产物：`dist/` **429 文件 / 7,825,276 B**，`index.html` 存在；无 `mw-*` 命名 chunk，无 `LocalTestTransport / 本地 TEST / 数据仅存本机浏览器` 标记。产物字节数与 FIX03 基线记录（429 文件 / 7,825,276 B）一致。
- 门禁结果：构建包装脚本内的 `check-prod-mw-exclusion.mjs` 扫描 429 文件，`totalFindings=1`，退出 **1**；唯一命中 `js/routes-C7CYhB02.js` 的 `/mw-route-literal`，内容为生产路由表装配处的**剔除过滤字面量本身**（`e.path !== \`/mw\` && !e.path.startsWith(\`/mw/\`)`，源码 `src/router/routes/index.ts` 的双保险剔除逻辑），并非被打包进来的 /mw 视图或页面 chunk。
- 判定：前端业务代码在本轮 15 文件改动中为 0 改动（相对 FIX03 基线未变），该命中为门禁正则对“剔除过滤代码字符串”的过度匹配；Vite 本体构建成功（门禁在编译成功后才执行）。此为既有门禁/口径问题，未在本轮修改业务代码或门禁脚本。
- 证据：`logs/06-build-naive.log`、`logs/06-build-naive.exit`。

### 2.7 静态与扫描（项 7）— PASS

**改动源码秘密扫描**（`tools/wp-a/secret-scan.cjs`，10 个改动源码/脚本文件）：`scannedFiles=10, hits=[], passed=true`，退出 0。证据：`logs/07-secret-scan-changed.log`。

**仓库全量秘密扫描**（`deploy/ci/secret-scan.mjs --workspace <candidate>`）：

- 退出码 1（基线既有发现，非本轮新增阻断）；**findings=629**（source_or_config 101 / documentation 110 / test_fixture 418），与 WP-A/FIX03 基线 **629 一致**；15 个本轮改动文件命中 **0**。
- 证据：`logs/07-repo-secret-scan.json`、`logs/07-repo-secret-scan.txt`、`logs/07-repo-secret-scan.exit`、`logs/07-repo-secret-count.txt`。

**Shell 语法**（Git Bash `bash -n`，3 脚本）：`deploy/deploy.sh`、`deploy/rollback.sh`、`deploy/scripts/worker-health-gate.sh` 均退出 0。证据：`logs/07-bash-n.log`。

**JS 语法**（`node --check`，6 文件）：`outboxWorkerHealth.js`、`outboxWorkerRuntime.js`、`outboxAdmin.js`、`outbox-worker-healthcheck.cjs`、`run-outbox-worker.cjs`、`wp-a-worker-health.unit.test.js` 均退出 0。证据：`logs/07-node-check.log`。

**YAML 校验**（`tools/wp-a/validate-yaml.cjs`，js-yaml 解析 + 结构断言）：14 项检查全部 `ok=true`，退出 0；覆盖 `deploy/docker-compose.production.yml`（worker 心跳/healthcheck/tmpfs/只读/命令）、`.github/workflows/ci-cd.yml`（deploy 仅手动触发、调用 `./deploy/deploy.sh`、无弱 WARNING）、`deploy.yml`（job 名 `build-verify`、无 `ssh-action`、无 `up -d`）。证据：`logs/07-yaml-validation.log`。

### 2.8 迁移审查（项 8）— PASS

- `git diff-tree -r --name-only <base> HEAD`：**0 个 `.sql` / 迁移文件**。
- DB 相邻改动仅 `server/db/audit/t3-schema-compat-audit.json`：`scannedJsFiles 1108→1111`，`totalOccurrences=3416` 不变，`scannedSqlSourceFiles=203` 不变。
- 证据：`logs/08-migration-review.log`。

**与正式迁移账本相关的仍缺事项（不编造，按现有证据列示）**：

- 本轮未新增任何迁移 SQL；现有 `server/db/migrations/` 账本（001…010）本轮无追加。
- 隔离 PG 集成套件所引用的部分历史 schema 列（如 `employee.department`）与当前可用快照存在漂移，其对应迁移/回填口径需在具备现行 schema 快照的环境复核（见 §2.5、§11）。

### 2.9 备份 / 恢复演练（项 9）— PASS

- 源库：隔离库 `test_sprint05_outbox_01`（合成/隔离数据）。
- 备份：`pg_dump -Fc --no-owner --no-privileges` → `F:\hse-production-acceleration-01\isolated\backup\test_sprint05_outbox_01.dump`，退出 0；**1,052,205 B**；**SHA256 `B1C7E689407410271331FB4E6CA642E1592FC2EDB8CE5BA7FEF34AF39F815BE5`**。
- 恢复：新建 `test_sprint05_restore_01`，`pg_restore --no-owner --no-privileges`，退出 0。
- 校验：employee=2、`pg_sync_outbox`=0、users=3，public 表 173 张，与源库一致。
- 证据：`logs/09-backup-restore.log`、`logs/09-backup-manifest.txt`。

### 2.10 Git 补丁复现（项 10）— PASS

- 补丁：`git format-patch 21e6c36..HEAD` → 2 个文件（`0001-…patch` 48,165 B、`0002-…patch` 7,244 B），位于 `evidence/wp-e/patches/`。
- 复现：独立临时 worktree（`isolated\patch-repro`）检出基线 `21e6c36…`，`git am` 依次应用两补丁，退出 0。
- 校验：复现树最终 tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`，与候选 HEAD **完全一致**（tree diff 0 文件）；patch-id：
  - 提交 1 `5e7ae89a60351aa8de58af8565bbf2194d3ca907`（对应原 `1f8a94c`）
  - 提交 2 `3a6663f386c90f741542d48a4ce5ee6efb475adf`（对应原 `009debc`）
- 临时 worktree 已 `git worktree remove` + `prune` 清理，未触碰其他 worktree。证据：`logs/10-patch-repro.log`、`patches/`。

## 3. 失败 / 缺口与未完成事项

1. **PG 集成套件未完整验证（PARTIAL / NOT_RUN）**：隔离 PG 仅恢复了 FIX03 既有两个库 + 本轮自建两个库；Outbox 链路集成测试因既有快照 schema 漂移 FAIL 3/3；权限/跨组织、r03-pg 等集成套件缺专用恢复库与在线 Express 探针，未运行。需在具备现行 schema 快照与隔离 Docker/PG 的环境补跑 `npm run test:integration` 与 r03-pg 套件。
2. **PC 构建门禁过度匹配（PASS_WITH_GAPS）**：`check-prod-mw-exclusion.mjs` 将路由剔除过滤字面量判为 `/mw` 命中；产物中无 /mw 视图 chunk 或本地测试传输标记。门禁规则口径需后续复核（非本轮业务改动）。
3. **真实运行态未验证（EXTERNAL_BLOCKED）**：本机无 Docker/Compose；未执行真实 `deploy.sh`/`rollback.sh`、compose healthcheck 调度、容器内 CLI 实测、真实 PG 心跳新鲜度/Outbox 积压/死信告警与停机自愈；GitHub Actions 未实跑（缺 workflow scope / runner）。
4. **既有基线秘密扫描发现 629 条**：本轮未处置，改动源码 0 新增；历史发现（夹具/文档/弱口令字典）保持基线。
5. **既有 schema 漂移**：部分历史集成测试引用的旧列与现行快照不一致，需现行 schema 环境复核。

## 4. 技术状态 vs 生产状态（严格区分）

- **代码 / 本机静态与单元验证**：**PASS**（全量单测 172/2850、Worker/权限目标单测、行为测试、静态检查、秘密扫描、补丁复现均通过；PC 构建产物生成，门禁口径有 1 处既有过度匹配）。
- **本机集成 / 隔离 PG 验证**：**PARTIAL**（隔离 PG 可起可连、备份恢复通过；Outbox 链路集成测试 FAIL 属既有 schema 漂移；其余集成套件 NOT_RUN）。
- **真实 Docker / Compose / 服务器运行态**：**EXTERNAL_BLOCKED**（本机无容器运行时、无 CI runner、未连服务器；未构建镜像、未起栈、未实测健康传导）。
- **生产准入 / 正式发布**：**NOT_READY**。本轮代码与本机单测/静态检查通过，**不等于生产 READY**；未连接生产数据库、未部署、未切流、未扩大授权。需在隔离 Docker 主机完成 Compose/Worker 运行态、现行 schema 集成测试与外部独立验收后，方可进入生产发布审批流程。

## 5. 证据索引（`F:\hse-production-acceleration-01\evidence\wp-e\`）

| 文件 | 内容 |
|---|---|
| `logs/01-baseline-diff.log` | HEAD/Tree/Parent/祖先/工作树状态/变更清单 |
| `logs/02-jest-full-run.log`、`.exit` | 全量 Jest 汇总与退出码（172/172，2850/2850，exit 0） |
| `logs/03-worker-jest.log`、`03-worker-paths.txt`、`03-worker-jest.exit` | Worker 目标单测（6/80，exit 0） |
| `logs/03-worker-gate-behavior.log` | fake-docker 门禁行为 6/6 PASS |
| `logs/04-perm-jest.log`、`04-perm-guard.log`、`04-perm-paths.txt` | 权限/跨组织单测（10/182，exit 0） |
| `logs/05-pg-smoke.log` | 隔离 PG 17.10 连通性/库/Outbox 表冒烟 |
| `logs/05-pg-integration.log` | PG 集成结论、失败原因、未运行项说明 |
| `logs/05-pg-outbox-chain.log` | Outbox 链路集成测试 FAIL 原始日志（3/3） |
| `logs/06-build-naive.log`、`.exit` | web-naive 生产构建与 dist 门禁结果 |
| `logs/07-secret-scan-changed.log` | 改动源码扫描（10 文件 0 命中） |
| `logs/07-repo-secret-scan.json`、`.txt`、`.exit`、`07-repo-secret-count.txt` | 仓库全量扫描（629 基线，新增 0） |
| `logs/07-bash-n.log`、`07-node-check.log`、`07-yaml-validation.log` | Shell/JS/YAML 静态校验 |
| `logs/08-migration-review.log` | 迁移 SQL 核对（0 改动）与审计指纹 |
| `logs/09-backup-restore.log`、`09-backup-manifest.txt` | 备份/恢复哈希、行数与表数校验 |
| `logs/10-patch-repro.log` | 补丁复现 tree/patch-id 校验 |
| `patches/0001-…patch`、`patches/0002-…patch` | `format-patch` 生成的两个补丁 |
| `tools/` | 本次验证使用的运行/解析脚本（仓库外，未提交业务代码） |

## 6. 边界与未修改声明

- 未修改业务源码；未修改 main、PR #7、Wave2 集成分支及其他 worktree；未 push、未上传公开仓。
- 未连接腾讯云生产库 / 5432 / 55432 / 55433 / 55434 / 15854 / 生产服务器；未操作 Cloudflare、Nginx、飞书、G 盘及 D 盘原始小程序。
- 测试产物、临时目录、隔离数据与备份均落在 F 盘；验证结束后候选工作树 `git status --short` 为 0 行。
