# PA01-WP-B 真实运行态验证环境申请单（给运维）

- 项目：HSE-PRODUCTION-ACCELERATION-01（生产上线冲刺）
- 候选提交：`21e6c36dd0e4ae95cd6f481eb8673a8413c49fff` + WP-A 修复提交（见 `PA01-WP-A-WORKER-RELEASE-GATE.md`）
- 申请日期：2026-12-30
- 申请人：HSE 实施方
- 当前状态：**EXTERNAL_BLOCKED（无隔离容器运行环境，尚无真实运行态 PASS）**

## 1. 为什么必须提供隔离环境

FIX03 及本轮 WP-A 的 Worker 发布门禁、回滚硬门禁、健康快照与监控，均依赖 `docker compose` 真实栈验证。静态检查、Jest 单测和本机非容器进程不能替代以下运行态证据：容器重启策略、PostgreSQL 真实断连重连、Outbox 事务投递、重复消费幂等、部署失败退出码、回滚后 Worker 恢复。

本机与云端探测结论（证据见 `evidence/wp-b/`）：

| 候选环境 | 探测结果 | 结论 |
| --- | --- | --- |
| 本机 Windows 11（DESKTOP-FOO62V3） | 无 `docker` / `docker-compose` / `podman` / `nerdctl`；无 WSL 已安装发行版；无 Docker named pipe | 不可用 |
| 现有云主机（Ubuntu 22.04，2C/3.9GiB/9.7G，Node v22.24.0） | 无任何容器运行时，无 `/var/run/docker.sock`，无 `psql`，磁盘/内存不足以承载镜像构建与全栈 | 不可用 |
| GitHub Actions（`ljt8825-hash/HSE`） | Actions 设置 enabled，但最近推送触发的运行全部 0 秒 `failure` 且 `jobs=0`；self-hosted runners `total_count=0` | 当前不可用 |
| 公司隔离 Linux/Docker 环境、短期临时 Runner | 本轮执行环境无该资源通道，无法自行申请 | 需运维提供 |

**未连接、未触碰任何腾讯云正式业务数据库、正式服务器、正式服务或生产配置。**

## 2. 最小环境规格

| 项 | 最低要求 | 说明 |
| --- | --- | --- |
| 形态 | 独立临时 Linux 虚拟机或临时 Runner，**不得复用生产主机** | 验证结束即销毁或回收 |
| 系统 | Ubuntu 22.04/24.04 x86_64（或等价） | 与正式部署方式对齐优先 |
| CPU / 内存 / 磁盘 | 4 vCPU / 8 GiB RAM / 50 GiB 可用磁盘 | 2C/4GiB 构建可能 OOM |
| 运行时 | Docker Engine ≥ 24，Docker Compose v2（`docker compose version` 可用） | 需能 `build`/`up`/`down`/`restart` |
| 网络 | 能拉取基础镜像与 npm 包，或提供离线镜像缓存；不要求访问生产内网 | 不开放生产数据库/生产服务器白名单 |
| 数据 | 仅使用合成测试数据；不得复制生产数据、真实个人信息 | 禁止生产连接串、密码、Token、私钥 |
| 端口 | 本机回环临时端口（如 PG 15432、API 18081、Web 18080、Worker 健康文件目录） | 不与任何正式端口冲突 |
| 访问方式 | 只读/最小 SSH 或通过 Runner 执行仓库内验证脚本；凭证放入临时 Secret | 不得向实施方提供生产密码或私钥 |
| 保留物 | 原始命令输出、退出码、Compose 日志、数据库查询结果、健康快照 JSON、回滚输出 | 由一键脚本自动落盘 |

## 3. 需要运维配合的事项（不涉及生产秘密）

1. 提供上述隔离主机/临时 Runner 的登录方式或执行入口，并指定 1 名联系人。
2. 预置或确认可用的基础镜像（Node 22、PostgreSQL 17、Nginx 等，以仓库 `deploy/` 实际 Dockerfile / compose 为准）。
3. 如需通过公司镜像仓库拉取，请提供只读镜像仓库地址与拉取账号（只给临时只读凭证，不给生产密码）。
4. 确认验收窗口（建议 4 小时内完成）与销毁时间。
5. 确认测试环境不接任何飞书正式租户、不接 COS 生产桶；如需模拟，使用本地 mock/stub 或测试租户，并明确不得写入生产。

## 4. 一键验证入口

运维拿到隔离环境后，在候选仓库根目录执行：

```bash
bash tools/wp-b/runtime-verify.sh
```

脚本自动完成以下场景并输出 `evidence/wp-b/runtime-run-<timestamp>/` 原始日志与 `RESULT.json`（任一场景失败即整体退出码非 0，不生成 PASS）：

1. Compose 配置校验与全部服务启动；
2. Worker 真实启动及健康快照（进程、数据库连接、消费循环、最近消费结果）；
3. 写入一条测试业务事件 → Outbox 产生 → Worker 成功消费；
4. 同一事件重复投递/重复消费 → 幂等无重复副作用；
5. 强制终止 Worker 进程 → 健康检查反映故障 → 编排策略自动拉起；
6. 数据库断开 → Worker 重连失败可见 → 数据库恢复 → Worker 自动恢复消费；
7. 制造 Worker 启动失败 → 部署脚本必须返回非 0，不得报告发布成功；
8. 模拟发布后回滚 → 回滚后 Worker 必须重新启动、重连 PostgreSQL、继续消费未处理 Outbox，否则回滚返回非 0；
9. 批量写入 N 条事件 → pending backlog 逐步下降到 0；
10. 健康检查在 Worker 停止时准确报告不健康（fail-closed）。

> 详细断言以脚本内 `assert_*` 函数为准；脚本不会访问任何生产地址，默认仅使用 Compose 隔离网络与本地回环端口。

## 5. 验收标准

- 10 个场景全部 PASS，且 `RESULT.json` 的 `status` 为 `PASS`；
- 所有命令的退出码、时间戳、原始日志、数据库查询结果齐全；
- 不存在跳过项或 `|| true` 掩盖；
- 输出目录脱敏检查通过（无连接串、密码、Token、真实业务数据）。

## 6. 无法提供环境时的处理

若运维在本轮无法提供隔离环境，本项目运行态验证保持 `EXTERNAL_BLOCKED`，不得以静态检查、单测或本地非容器进程冒充运行态 PASS；生产发布审批相应保持 `EXTERNAL_APPROVAL_PENDING` / `NOT_READY`。请运维回复预计可提供时间与责任人。
