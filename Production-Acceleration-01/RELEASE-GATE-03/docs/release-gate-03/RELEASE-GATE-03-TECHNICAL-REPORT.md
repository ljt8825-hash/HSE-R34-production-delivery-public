# HSE-RELEASE-GATE-03 技术报告：部署与迁移候选安全加固、测试收口

## 0. 基线与 Git 坐标

- 仓库：`ljt8825-hash/HSE`（本地独立候选工作树 `F:\hse-production-acceleration-01\worktrees\candidate`，未推送 HSE 业务代码）
- 分支：`integration/hse-production-acceleration-01`
- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- RG01 文档提交：`69eb16d8694d712f36d18fc03b82e2f058786485`
- RG02 候选代码提交：`c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`（Tree `62d62d8c5695185df505a6fbe49d67f12ee3cf5e`）
- RG02 证据提交：`d5b052c5e686ca9258afff025368296d25d9e016`（Tree `f91c0226327ba04bfb32ee9e99b1975f351e4bfc`）
- **RG03 候选代码提交**：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`（Tree `c14163fcb0e7d440322919bc209ce1df27a3fb48`，Parent `c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`）
- **RG03 文档提交/最终 HEAD**：见打包 `git/GIT_COORDINATES.txt` 与最终回执（文档提交仅包含 `docs/release-gate-03/*`，不改变代码 SHА；Worker/安全结果 JSON 的 `candidateHead` 绑定代码提交 `093b92a1...`）
- 结论状态：
  - 最终交付状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
  - 技术状态：**`PASS_WITH_GAPS`**
  - 生产状态：**`PRODUCTION_NOT_READY`**
  - 是否具备进入正式生产发布审批条件：**否**

## 1. 本轮修改文件清单（代码提交 `093b92a1...`）

| 文件 | 变更 |
| --- | --- |
| `server/scripts/lib/pg-tls-policy.cjs` | 新增：统一 Node/libpq TLS 策略（require/verify-full/disable、CA 校验、fail-closed、脱敏描述） |
| `server/db/migrations/run-production-migrations.cjs` | 重写加固：有限超时+会话实测确认、TLS fail-closed、备份元数据重新实算/重新 `pg_restore --list`、生产避免全表 COUNT、连接身份/端口/版本/恢复状态核验 |
| `server/scripts/native-pg-backup.cjs` | 重写加固：统一 TLS、禁命令行密码、PGPASSFILE、落盘二次 SHA/大小/魔数/list 复核、meta TLS/key counts/边界声明 |
| `server/scripts/native-pg-restore-verify.cjs` | 重写加固：恢复前重新实算校验、目标限制/拒绝覆盖/不自动 DROP、失败残留记录、恢复后结构/账本/关键行数核验 |
| `server/scripts/run-outbox-worker.cjs` | 文件单实例锁原子化 + reclaim 守卫回收陈旧/损坏锁、属主存活检查 |
| `server/scripts/run-local-worker-runtime-test.cjs` | 任务标签 RG03、独立锁文件与清理、`candidateHead` 绑定 |
| `deploy/native/scripts/deploy-release.sh` | 首次失败删新建 current、升级失败恢复原状态、Worker 未配置/启用语义、Node/路径/占位/探针前置检查、Worker 独立 env healthcheck |
| `deploy/native/scripts/rollback-release.sh` | 前置检查、回滚 readiness 失败明确退出、Worker 条件重启、不执行 DB down migration |
| `deploy/native/systemd/hse-outbox-worker.service` | `Restart=on-failure`、RestartSec/StartLimit、删除 `[Install]`、PG-only 默认不启用 |
| `deploy/native/scripts/validate-native-deploy.cjs` | 新增部署/回滚/Worker 启停静态断言（88 项） |
| `server/__tests__/r04-t0b-pkg4-authz-and-routes.unit.test.js` | 上传失败清理测试使用唯一随机临时文件 + unlink spy，消除并行临时文件干扰；未降低断言 |
| `server/db/audit/t3-schema-compat-audit.json` | 使用正式生成器重生成（1125 JS / 212 SQL / 3574 occurrences），未排除脚本/缩范围/降断言 |

代码 diff 统计：12 files changed, 2169 insertions(+), 324 deletions(-)。文档新增 `docs/release-gate-03/*`（不计入代码 diff）。

## 2. 任务 A：生产迁移包装器安全加固（详见 `TASK-A-PRODUCTION-MIGRATION-HARDENING.md`）

- A1 超时：生产默认 lock 30000ms / statement 300000ms；synthetic 5000/60000；合法范围 100..300000 / 100..3600000；连接后 `set_config` 并查询 `current_setting(...)::interval` 实测确认；不匹配 `SESSION_TIMEOUT_CONFIRMATION_FAILED`；006 锁冲突 55P03、013 statement timeout 57014 均事务回滚、无提前账本/无部分 DDL，恢复后可重试。
- A2 TLS：`require`（加密、`rejectUnauthorized:false`）或 `verify-full`（require CA 文件、`rejectUnauthorized:true`、servername 校验）；生产缺 TLS/disable fail-closed；CA 仅 verify-full 且可读非空；`synthetic` 显式 `--synthetic-test-only` 才允许 loopback disable；Node 与 libpq 统一策略；CA/密码/连接串不落日志/证据。
- A3 备份重校验：强制实算文件存在/普通文件/大小/SHA256/PGDMP 魔数、实际重跑 `pg_restore --list` 比对条目数、元数据必需字段/数据库/主机/完成时间未过期未来/`pgRestoreListVerified`/metaFile/TLS 模式自洽；任一项失败在连接目标库前退出 2。覆盖元数据篡改/缺项/过期/大小/SHA、文件替换/截断、归档损坏、伪造 PASS JSON。
- A4 行数：production 仅 `pg_class.reltuples` 估算或 `not_collected`（带 reason/errorCode，不静默吞错）；synthetic 精确白名单 count；审计显式 `rowCountMode` 与每表 `exact`/`estimated`/`not_collected`。
- A5 身份：连接后记录 `current_database/current_user/host(inet_server_addr())/port/server_version/server_version_num/in_recovery/系统标识`；解析 expected-host（IP/DNS）比对实际地址；校验库/用户/端口/主机/非恢复/synthetic test_*；不匹配拒绝；公开证据无生产地址/业务数据。
- 验证：RG03 安全测试 `rg3-security-tests-result.json` **72/72 PASS**，`candidateHead=093b92a183bd9fcb93539f1bd8487f8f407f5db7`（隔离 PG 17.10 127.0.0.1:55437 的 `test_rg3_*` 合成库）。

## 3. 任务 B：原生备份/恢复加固（详见 `TASK-B-NATIVE-BACKUP-RESTORE-HARDENING.md`）

- 备份/恢复与包装器共用 TLS 模块；`pg_dump`/`pg_restore` 通过 `PGSSLMODE`/`PGSSLROOTCERT` 使用同一策略。
- 禁 `--password` 命令行参数（不回显）；密码仅受保护环境变量/`PGPASSFILE`；输出/meta 脱敏且测试扫描无密码。
- 备份 meta 含数据库/主机/时间戳/PG 主版本/SHA256/大小/归档条目/TLS 信息/关键表行数（显式 `--key-table` 才采）/`backupKind` 与“非腾讯云自动备份/PITR”声明；落盘后二次复核。
- 恢复前重新计算大小/SHA/魔数、重跑 `pg_restore --list`、元数据校验；仅允许本机回环、非 5432、全新 `test_*` 目标；已有目标拒绝覆盖；不 DROP DATABASE/SCHEMA；失败记录 `residualState`（`autoCleanupPerformed:false`、`RETAINED_FOR_MANUAL_REVIEW`）不自动删库；恢复后结构/账本列/行数/关键行数核验。
- 验证含于安全测试 72/72 PASS；未下载生产备份、未连腾讯云、未执行云端恢复；腾讯云自动备份/PITR/云端恢复仍 `NOT_CONFIRMED`/`NOT_RUN`。

## 4. 任务 C：原生部署与回滚（详见 `TASK-C-NATIVE-DEPLOY-ROLLBACK.md`）

- 首次部署 readiness/健康失败删除新建 current、不保留未经验证版本、恢复原状态；升级失败恢复 current/previous/API/Worker 原状态；不执行数据库 down migration。
- Worker unit `Restart=on-failure`、`RestartSec=10`、`StartLimitBurst=3`、无 `[Install]`、PG-only 默认禁止 enable/自启；部署默认 stop Worker，仅显式 `--worker-enabled` 或 `FEISHU_SYNC_ENABLED=true` 且独立 env 完整时重启并 `--env-file` healthcheck；不得把未配置解释为已批准关闭/已配置成功。
- 前置检查：Node 主版本 >=22、release 必须位于 releases 根、API env 无占位且必需键齐全、Worker env 完整性、readiness probe `--help` 可用；本机 Windows 无 systemd。
- 验证：静态校验 **88/88 PASS**（`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST`）；脚本行为测试 **13/13 PASS**（Windows Git Bash + NTFS junction shim + stub node/systemctl 驱动实际脚本控制流，**非 Ubuntu systemd 运行态**）。Ubuntu systemd 真实运行态、日志轮转、Node24 目标运行态 `NOT_RUN`。

## 5. 任务 D：Worker 候选重新验证（详见 `TASK-D-WORKER-CANDIDATE-CONCURRENCY.md`）

- RG03 代码重跑真实 Node Worker 子进程：`worker-runtime-result.json` **8/8 steps PASS，`pass=true`，`candidateHead=093b92a1...`**，全新 `test_rg3_worker_runtime_01`；覆盖启动心跳/消费/幂等重放/5xx 重试/DB 断连恢复/异常退出检测与重启恢复/DB 不可用健康检查。
- 新写并发测试 `run-worker-concurrency-test.cjs`：`worker-concurrency-result.json` **13/13 PASS，`candidateHead=093b92a1...`**；3 轮双 Worker 同 tick 启动 `spawnDeltaMs=16/17/18ms`，恰 1 存活、另 1 exit1 `OUTBOX_WORKER_ALREADY_RUNNING`、锁/心跳/健康检查属主一致；3 Worker 同启 48ms 恰 1 存活 2 拒绝；强杀属主健康检查 `WORKER_LOCK_OWNER_NOT_ALIVE`；PID 不存在/已退出/损坏锁+损坏守卫均回收；DB advisory lock 持有时 `aggregate_lock_busy` 不重复消费，释放后 done+synced；`--once` 正常释放锁。
- 未复用旧 Task04/RG02 结果；不启用真实飞书 API（本机 Mock），不替代 Ubuntu 文件系统/systemd 运行态（硬链接不支持时的回退分支未实测）。

## 6. 任务 E：Jest 失败收口与全回归（详见 `TASK-E-JEST-CLOSURE-AND-REGRESSION.md`）

- E1：上传失败测试临时文件唯一化 + unlink spy，保留原断言；两测试 35/35 PASS；全量并行 Jest 通过。
- E2：正式生成器重生成 `t3-schema-compat-audit.json`（1118→1125 JS、208→212 SQL、3513→3574 occurrences；+65/-4；diff 保存 `t3-audit-snapshot-diff.json`）；未排除新脚本/未缩扫描目录/未忽略 SQL/未降断言；两项审计测试 **67/67 PASS**；PG→Feishu 单向/禁反向写入规则未破坏。
- E3 全回归（真实执行，全部结果）：
  - Jest 主套件（并行）：**172/172 suites PASS；2850/2850 tests PASS；0 failed；200.057s**
  - R03 PG 套件：**9 groups / 13 files / 98 tests PASS（98/98），xwp13 失败 0**
  - 首发 E2E：**10/10 PASS（failed=0，233810ms，test_r3_first_release_e2e_01）**
  - 迁移包装器/备份恢复/安全专项：**72/72 PASS**
  - API readiness 真实进程断连/恢复：**11/11 PASS**（匿名 `/api/health` 断连时仍 200；readiness 503/not_ready；恢复后 200）
  - 原生部署静态校验 **88/88 PASS**；脚本行为 **13/13 PASS**（非 systemd 运行态）
  - Worker runtime **8/8 PASS**；并发单实例 **13/13 PASS**（均绑定 `093b92a1...`）
  - 前端生产构建：**PASS exit0，7m20s，429 files / 7,825,579 bytes**
  - **全部失败项：Jest 0、R03 0、E2E 0、安全专项 0、Worker 0、脚本行为 0、前端构建 0 错误。**
  - 未运行：Docker、Ubuntu systemd 运行态、真实腾讯云 PG、真实飞书 API、生产备份/云端恢复；未冒充通过，未批量改绿旧测试债务。

## 7. 首发只读首页看板核验（详见 `TASK-FIRST-RELEASE-READONLY-DASHBOARD-CHECK.md`）

- 看板 `/overview/safety-overview` 仅调用 `GET /api/hse/safety-overview/summary`（认证+`hse:overview:view` 权限）；前端无写请求，快捷入口仅导航。
- `safetyOverviewService.js` 仅 SELECT/COUNT，数据源全部为 PG 表（hazards、hazard_record、rectification_task、review_record、grid_inspection_records、violation_records、training_plans、training_records、accidents、hse_target_contracts/indicators、hse_org_unit），不读旧飞书主台账、无 Mock/演示数据；缺表/缺列显示“暂不可用”，目标未配置显示未配置，加载异常显示重试，不显示 0 假正常。
- **生产数据源就绪性 NOT_CONFIRMED**：未取得生产 PG 只读基线/旧数据对账；生产业务域按“空白/未启用”处理，不把 PG 0/空或旧飞书数据误报为真实业务数据；不关闭 P0-3/P1-1。
- 首发范围未扩大：仅新 HSE 登录/身份认证/角色与数据权限/只读看板候选；三违/网格巡查现场写入、旧 H5 附件双写、Outbox→Feishu、未确认隐患/事故/培训/检查/附件/告警/通知/工作流/应急业务、未完成迁移小程序 `/api/mobile/*` 均暂不进入首发。

## 8. 生产阻断与边界声明

- P0-4 继续“已通过原生部署路径选择规避”（不再阻断原生路径）；P0-1、P0-2、P0-3 均未关闭；P1-1/P1-2/P1-3/P1-4/P1-7 等仍缺生产/Ubuntu 运行态证据；P1-5/P1-6 条件性阻断（PG-only 且业务签字时条件性不阻断，开启飞书/小程序前必须关闭）。完整矩阵见 `TASK-PRODUCTION-BLOCKER-MATRIX.md`。
- 安全边界声明：本轮所有代码修改仅在独立候选分支 `integration/hse-production-acceleration-01`；未改 main、未合并/更新 PR #7、未推送 HSE 业务代码；仅在本机隔离工作区与 `F:\hse-local-test` 及隔离 PG `127.0.0.1:55437` 合成库执行；未连接腾讯云生产库、未读取生产业务数据、未执行生产 DDL/DML；未部署/重启/切流、未改腾讯云服务器/Nginx/防火墙/域名/生产配置；未安装 Docker/WSL/系统软件；未改 `G:\hse-dashboard`、`D:\WeChatProjects\miniprogram-1`；未开启真实飞书同步/自动考核/D-1~D-6；所有生产操作保持显式授权门禁，本轮未申请生产执行、未宣布生产 READY。
- 证据上传：`ljt8825-hash/HSE-R34-production-delivery-public` → `Production-Acceleration-01/RELEASE-GATE-03/`；上传内容、ZIP SHA256、commit/Tree、逐文件回读见最终回执与 `REMOTE-READBACK-VERIFICATION` 报告；**证据上传成功不等于 ChatGPT 独立验收通过**。
