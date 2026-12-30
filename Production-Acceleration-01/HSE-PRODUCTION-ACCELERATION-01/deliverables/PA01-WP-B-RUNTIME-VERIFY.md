# PA01-WP-B Worker 真实运行态验证报告

- 日期：2026-12-30（Asia/Shanghai）
- 工作线：HSE-PRODUCTION-ACCELERATION-01 · WP-B
- 候选提交：`009debc40219a0dce88f92b5e109da5181398b94`（tree `73071bb5c70072ecca22aee7ebdcb164b7d7cce4`），分支 `integration/hse-production-acceleration-01`
- **运行态结论：`EXTERNAL_BLOCKED`（无可用隔离 Docker/Compose 运行态环境；未伪造任何运行态 PASS）**

## 1. 环境探测原始证据（只读）

| 探测项 | 结果 | 证据文件 |
| --- | --- | --- |
| 本机 Windows 11（DESKTOP-FOO62V3） | `docker`、`docker-compose`、`podman`、`nerdctl` 均不存在；Docker named pipe `\\.\pipe\docker_engine` 不存在；WSL 无已安装发行版 | `evidence/wp-b/local-env-probe.json` |
| 现有云主机 vm（Ubuntu 22.04，2C/3.9GiB/9.7G，Node v22.24.0） | 无容器运行时、无 `/var/run/docker.sock`、无 `psql`；规格不足以构建全栈镜像 | 前序探测结论（见 `PA01-WP-B-RUNTIME-ENV-REQUEST.md` §1） |
| GitHub Actions（`ljt8825-hash/HSE`） | Actions 设置 `enabled=true`，但最近 `push` 触发的运行 0 秒即 `failure`、`jobs total_count=0`（如 run `52673079079`，`run_started_at=updated_at=2026-12-30T03:42:12Z`）；self-hosted runners `total_count=0` | `evidence/wp-b/gh-actions-permissions.json`、`gh-actions-runners.json`、`gh-latest-run.json`、`gh-latest-run-jobs.json`、`gh-recent-runs.json` |
| 公司隔离 Linux/Docker 环境、短期临时 Runner | 本轮执行环境无申请/开通通道，无法自行取得 | 同上，人工确认事项 |

> 本轮未连接腾讯云正式业务数据库、正式服务器、正式服务或生产配置；未在 5432/55433/55434/15854 等端口做任何操作。

## 2. 已准备的交付物

1. **给运维的最小环境申请单**：`deliverables/PA01-WP-B-RUNTIME-ENV-REQUEST.md`
   - 明确 4C/8GiB/50GiB、Docker Engine ≥24 + Compose v2、不得复用生产主机、不得提供生产秘密/真实数据、合成数据与临时端口等要求。
2. **一键运行态验证脚本**：`tools/wp-b/runtime-verify.sh`
   - 已通过 `bash -n` 语法检查（exit 0）；**未在本机执行**（本机无 Docker，执行会以 `EXTERNAL_BLOCKED` 退出码 3 结束，不会生成 PASS）。
   - 自动化场景（任一失败即整体 FAIL、非 0 退出）：
     1. Compose 配置校验与全部服务启动；
     2. Worker 真实启动与健康门禁（心跳新鲜 + `running` + DB `SELECT 1` + 连续错误可控 + `runsCompleted>=1` + `lastRunAt` 新鲜）；
     3. Outbox 事件产生（由 `WP_B_SEED_CMD` 驱动隔离测试库/测试飞书 mock）；
     4. Worker 成功消费、backlog 归零；
     5. 重复投递幂等（`WP_B_IDEMPOTENCY_CMD` + `external_record_map` 计数）；
     6. Worker 被 `SIGKILL` 后编排自动拉起并重新通过健康门禁；
     7. Worker 停止时健康门禁 fail-closed（非 0）；
     8. PostgreSQL 停止 → Worker 健康失败 → PG 恢复 → Worker 重新健康；
     9. Worker 不可用时部署门禁返回非 0（部署失败）；
     10. 回滚后 Worker 重新健康（可选 `WP_B_ROLLBACK_CMD` 验证真实回滚脚本）；
     11. 批量事件写入后 pending backlog 逐步下降至 0。
   - 脚本只读取 `.env.production` 作为 `--env-file` 参数，不打印其内容；拒绝 env 中 `DB_HOST` 非 `hse-db` 的隔离假设，避免误连非隔离数据库。

## 3. 场景验证矩阵（全部未执行，不得视作通过）

| # | 验证场景 | 结果 | 原因 |
| --- | --- | --- | --- |
| 1 | Compose 全部服务启动 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 无 Docker/Compose 运行时 |
| 2 | Worker 真实启动 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 3 | Outbox 事件产生 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 4 | Worker 成功消费 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 5 | 重复消费幂等 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 6 | Worker 进程异常退出 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 7 | Worker 自动恢复 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 8 | 数据库断连及恢复 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 9 | 部署失败（Worker 不可用） | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上；仅有 fake-docker 行为测试（WP-A，6/6 PASS），不等价真实运行态 |
| 10 | 回滚后 Worker 恢复 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 11 | pending backlog 逐步下降 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |
| 12 | 健康检查准确反映 Worker 故障 | `NOT_RUN` / `EXTERNAL_BLOCKED` | 同上 |

## 4. 解除阻断所需动作

1. 运维按 `PA01-WP-B-RUNTIME-ENV-REQUEST.md` 提供隔离 Docker/Compose 主机或短期临时 Runner（指定责任人、验收窗口）；
2. 准备隔离 `.env.production` 与测试用 Feishu mock / 字段映射 fixture，提供 `WP_B_SEED_CMD`、`WP_B_IDEMPOTENCY_CMD`、`WP_B_BACKLOG_SEED_CMD`（可选取/批写入命令）；
3. 在候选仓库根执行 `bash tools/wp-b/runtime-verify.sh`，提交 `evidence/wp-b/runtime-run-*/RESULT.txt`、transcript 与原始日志；
4. 只有脚本返回 `status=PASS` 且人工复核原始日志后，才能将运行态结论从 `EXTERNAL_BLOCKED` 改为 `PASS`。

## 5. 状态声明

- 真实运行态：**EXTERNAL_BLOCKED**（无任何真实运行态 PASS）；
- 代码候选：`TECHNICAL_CANDIDATE_READY`（以 WP-E 最终验证为准）；
- 生产审批：`EXTERNAL_APPROVAL_PENDING`；未部署、未切流、未连接生产。
