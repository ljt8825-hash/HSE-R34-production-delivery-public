# HSE-RELEASE-GATE-03 任务 C：原生部署与回滚脚本修复

- 候选代码提交：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 修改文件：
  - `deploy/native/scripts/deploy-release.sh`
  - `deploy/native/scripts/rollback-release.sh`
  - `deploy/native/systemd/hse-outbox-worker.service`
  - `deploy/native/scripts/validate-native-deploy.cjs`
- 验证结果：
  - 静态校验 `validate-native-deploy.cjs`：**88/88 PASS**，`systemdRuntimeExecuted=false`，`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST`（`F:\hse-local-test\logs\release-gate-03\native-validator-result.json`）。
  - 脚本行为测试：**13/13 PASS**（`F:\hse-local-test\logs\release-gate-03\deploy-script-behavior-tests.json`）。
  - **范围声明**：本机 Windows 无 systemd、无法创建原生 symlink，因此行为测试在 Windows Git Bash 下使用 PATH 前置的 `ln`/`mv` shim 将 `switch_link` 映射为 NTFS junction，并使用 stub `node`/`systemctl` 驱动 deploy/rollback 脚本的实际控制流；这属于“脚本逻辑等价验证”，**不是 Ubuntu systemd 运行态验证**。Ubuntu systemd 真实启动/重启/崩溃拉起/日志轮转仍为 `NOT_RUN`（P1-3 未关闭），不得虚报 PASS。
  - `bash -n` 语法检查两脚本通过（前期验证）。

## C1 首次部署失败回退

- `deploy-release.sh` 在切换前记录：`CURRENT_EXISTED`、当前 `CURRENT_OLD_TARGET`、`PREVIOUS_EXISTED`、`PREVIOUS_OLD_TARGET`、API/Worker 是否原本 active。
- 切换实际顺序：先创建 next link，再原子替换 `current`/`previous`。
- **首次部署**（无 `current`）readiness/健康检查失败：删除新建 `current` link（不保留未经验证版本）、不留下 `previous`、若 API 原不活跃则 stop API、Worker 保持停止；退出 `1`；不执行数据库 down migration。
- **升级部署**（有 `current`/可能有 `previous`）失败：恢复原 `current` 与原 `previous`（或移除新建的 previous）、恢复 API/Worker 原活跃状态（原活跃则 restart API，原不活跃则 stop），Worker 原未启用保持停止；退出 `1`；不执行数据库 down migration。
- 行为测试覆盖：
  - `deploy:first-deploy-readiness-failure-removes-new-current`（首次失败后 current 不存在、API 不活跃、退出 1）；
  - `deploy:upgrade-deploy-readiness-failure-restores-current-and-api-state`（已有 v1 升级 v2 失败后 current 回到 v1、previous 不存在、API 活跃恢复）；
  - `deploy:first-deploy-success-worker-unconfigured`、`deploy:upgrade-success-switches-current-and-previous`。

## C2 Worker systemd 启停策略（PG-only 首发）

- `hse-outbox-worker.service`：
  - `Restart=on-failure`、`RestartSec=10`、`StartLimitBurst=3`（替代 `Restart=always`，避免 `FEISHU_SYNC_ENABLED=false` 时无意义自动重启循环；单次启动正常退出不拉起；异常崩溃仍有限自动恢复，超过 burst 停止并留待 systemd 日志告警）；
  - 删除 `[Install]` 段，注释明确 **PG-only 首发不允许 `systemctl enable`/开机自启；仅显式人工启动**；默认部署脚本只 stop Worker，不 restart/enable；
  - 保留独立 `EnvironmentFile`、独立单实例锁/心跳环境变量、`RuntimeDirectory`；API service 不启动 Worker（独立 process）；Worker 仍由 systemd 独立管理。
- `deploy-release.sh` 仅在显式 `--worker-enabled` 或 Worker env 明确 `FEISHU_SYNC_ENABLED=true` 时启用 Worker；启用前要求独立 Worker env 存在、无占位、必需变量完整、字段映射至少一项、`FEISHU_CLIENT_MODULE` 路径、`FEISHU_SYNC_ALLOWED_TARGETS` 为 `appToken:tableId`/JSON、`FEISHU_OUTBOX_TARGET_MAP` 含 appToken/tableId。Worker env 不存在时输出明确语义：“未配置、未获批准启用…不得视为已批准关闭或已配置成功”，且不重启 Worker。
- Worker 健康检查使用 `$NODE_BIN --env-file="$WORKER_ENV" scripts/outbox-worker-healthcheck.cjs`（加载独立环境，避免读不到 Worker 配置）。
- 静态断言：`validate-native-deploy.cjs` 禁止 `Restart=always`、要求 `Restart=on-failure`+RestartSec+StartLimit、无 `[Install]`、PG-only 注释，并新增 deploy/rollback 前置检查/首次失败删 current/恢复状态/Worker 未配置语义/healthcheck env 检查，88/88 PASS。
- 行为测试：`deploy:worker-unconfigured-not-treated-as-approved-and-not-started`、`deploy:worker-enabled-without-env-rejected-before-switch`、`deploy:worker-env-sync-false-keeps-worker-stopped-no-healthcheck`、`deploy:worker-enabled-requires-complete-env-and-runs-healthcheck-with-env-file`、`deploy:worker-env-placeholder-rejected` 全部 PASS。
- 回滚脚本：
  - `rollback-release.sh` 切 `current`/`previous`；API restart/readiness 失败时清晰输出“回滚后 API readiness 仍失败”并退出 `1`，不自动再做破坏性数据库操作；Worker 仅显式 `FEISHU_SYNC_ENABLED=true` 且配置完整时重启，否则 stop；明确“未执行数据库 down migration”。
  - 行为测试：`rollback:success-switches-back-without-db-down-migration`、`rollback:readiness-failure-exits-nonzero-and-reports-manual-intervention` PASS。

## C3 部署前置检查

- Node 版本：`HSE_NODE_BIN` 默认 `/usr/bin/node`，执行 `-v` 解析 `v<major>.<minor>.<patch>`，要求主版本 >= `HSE_NODE_MIN_MAJOR`（默认 22，目标 Node 24 时须在目标机核对实际路径/版本；本机 Node v22.23.2 仅做 stub/语法逻辑验证）。过低拒绝并在切换前退出 `2`。
- release 目录限制：`--release` 解析后必须位于 `ROOT/releases` 真实路径根内，拒绝 `../`/软链逃逸；行为测试 `deploy:release-outside-releases-root-rejected` PASS。
- API 环境文件：必须存在、不得含 `REPLACE_WITH_`/`__REQUIRED_`/`CHANGE_ME` 占位值、必需键（DB 连接、JWT 密钥、`OUTBOX_IN_PROCESS_WORKER_ENABLED=false` 等）齐全；占位拒绝（`deploy:api-env-placeholder-rejected` PASS）。
- Worker 环境文件：仅在启用时要求完整；不得把“未配置”解释为“已批准关闭/已配置成功”（行为测试 `deploy:worker-enabled-without-env-rejected-before-switch` 输出“未配置、未获批准启用…”）；占位/缺项拒绝。
- API readiness 探针：部署前置执行 `node <probe> --help` 检查脚本可用；部署后检查 `http://127.0.0.1:${HSE_API_PORT}/api/health/ready` 的 ready/database 字段（不使用匿名 `/api/health` 200 作为 DB 就绪证明；真实进程断连/恢复 11/11 PASS，见 API readiness 测试）。环境变量模板 `HSE_API_ENV_FILE`/`HSE_WORKER_ENV_FILE` 默认指向 `/etc/hse/*.env`，允许非生产测试覆盖路径（生产默认路径不变）。
- Node 版本过低行为测试 `deploy:node-version-below-target-rejected` PASS。

## 结论

- 任务 C 本机静态/脚本控制流验证：**PASS（PASS_WITH_GAPS 范围：非 Ubuntu systemd 运行态）**；systemd 运行态、日志轮转、Node 24 目标主机、真实部署切换均 **NOT_RUN**，保持 P1-3/P1-7 未关闭。
