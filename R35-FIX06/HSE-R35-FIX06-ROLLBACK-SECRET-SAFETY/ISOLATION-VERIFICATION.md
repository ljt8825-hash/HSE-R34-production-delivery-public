# WP-C：回滚隔离验证结果

## 1. 执行环境事实

- 当前执行主机：Windows 本地环境（Git Bash/MSYS）。
- Docker 状态：当前主机**没有可用的 Docker 命令**（`docker --version` 不可识别）。
- 因此：**真实 Docker 隔离环境运行态验证 = `NOT_RUN`**，未伪造任何运行态 PASS。
- 本轮实际执行的是隔离临时目录中的 **fake docker/curl stub 回归测试**（纯本地、无生产连接、无真实容器操作），用于验证脚本逻辑、秘密不落盘、失败/中断/清理和卷保护参数。它会纳入统一验证步骤，但不等同于真实 Docker 运行态验证。

## 2. WP-C 场景对照表

| 序号 | WP-C 要求场景 | 本轮实际执行 | 状态 | 证据/说明 |
| ---: | --- | --- | --- | --- |
| 1 | 正常回滚 | fake docker stub 下完成 stop/start/health 流程；生成脱敏元数据；合成秘密不出现在 backups/logs/stdout/stderr | `PASS`（stub）；真实 Docker `NOT_RUN` | `fix06-dedicated-test.log`（normal rollback 相关断言） |
| 2 | 回滚中断 | 在 inspect 延迟期间向回滚进程发送 TERM；临时元数据被清理；无最终元数据/env 备份；无秘密泄露；非零退出 | `PASS`（stub）；真实 Docker `NOT_RUN` | 同上（interrupt 相关断言） |
| 3 | 配置读取失败 | 模拟 `hse-backend` inspect 失败；非零退出；脱敏错误输出；无最终/临时元数据；无 env 备份；未执行 compose down | `PASS`（stub）；真实 Docker `NOT_RUN` | 同上（metadata read failure 相关断言） |
| 4 | 加密或秘密存储读取失败 | 本轮未采用加密或秘密存储机制（直接移除明文备份路径），不适用 | `NOT_APPLICABLE` | 未引入新依赖/未实现加密存储，不能声称有恢复验证 PASS |
| 5 | 持久化卷保护 | 静态与 stub 调用断言：无 `-v/--volumes`；rollback/auto-recover 后均未使用 `down -v`；deploy.sh 与 Compose 保持只读审计 | `PASS`（静态+stub）；真实 Docker `NOT_RUN` | `test-r35-fix06-rollback-safety.sh` 断言 + `deploy.sh` 审计结论 |
| 6 | 回滚前后服务版本及恢复状态 | stub 覆盖目标版本 v4.1.1、当前镜像列表、compose up/down 调用顺序、健康失败自动恢复调用；真实镜像/容器版本切换状态 | `PASS`（stub 逻辑）；真实 Docker `NOT_RUN` | 同上；无真实 Docker ps/health 证据 |
| 7 | 日志和备份目录秘密扫描 | 专项测试内运行 `secret-scan.mjs` 正控（原始合成凭据 exit 1）与清理 `.env.production` 后的 fake repo 扫描（exit 0，No findings）；public package 与 evidence 另行扫描 | `PASS`（目标测试样本） | `fix06-dedicated-test.log` 最后 4 项；`evidence/fix06-public-package-scan.*` |

## 3. 可复现的本地 stub 验证步骤（已执行）

在项目根目录执行（需要 bash、node、python；使用当前仓库的 fake stub，不连接生产）：

```bash
bash -n deploy/rollback.sh
node --check scripts/ci/secret-scan.mjs
bash scripts/r35/test-r35-fix06-rollback-safety.sh
```

预期输出：

```text
tests: 45, passed: 43, failed: 0, skipped: 2
```

退出码：`0`。2 项 skip 为 Windows Git Bash/MSYS 文件系统不跨进程保留 POSIX 权限位的运行态权限断言；脚本静态已验证 `umask 077` 与 `enforce_private_mode`。在支持 POSIX 权限的 Linux 文件系统上运行同一脚本时，这两项将转为实际的 600/700 运行态断言。

统一入口复现：

```bash
bash scripts/r35/run-r35-validation.sh --output-dir=/tmp/r35-fix06-validation
```

## 4. 真实 Docker 隔离环境复跑步骤（本轮 `NOT_RUN`，需在非生产隔离主机执行）

> 禁止在生产主机、生产网络或生产 Compose project 上执行。必须使用一次性隔离主机/目录、合成测试秘密、独立项目名，并在结束后销毁隔离资源。

1. 准备一台可丢弃的 Linux 测试主机，安装 Docker Engine 与 Docker Compose v2；确认 `docker --version`、`docker compose version`、`docker info` 可用。
2. 将候选分支代码检出到临时目录（例如 `/tmp/hse-r35-fix06-isolated`），不挂载生产 `.env.production`，不配置生产 Docker context。
3. 在临时项目创建合成 `.env.production`（仅使用随机合成值，不复制生产凭据），并用独立 Compose project name 启动合成测试容器/服务，确保容器名与脚本预期一致但不与生产冲突。
4. 运行 `bash scripts/r35/test-r35-fix06-rollback-safety.sh`，记录 `PASS/SKIP` 与退出码；在 Linux 上预期权限 600/700 运行态断言不再 skip。
5. 按以下场景逐项在隔离环境运行 `deploy/rollback.sh` 并保存证据：
   - 正常回滚：`bash deploy/rollback.sh --version=<合成目标版本> --force`；
   - 回滚中断：运行中向回滚进程发送 `TERM`，检查 `backups/rollback/.rollback_metadata_*` 是否清理；
   - 配置读取失败：使目标容器 inspect 失败或用受控 stub，确认非零退出且无元数据/无 env 备份、未触发 compose down；
   - 卷保护：比对回滚前后 `docker volume ls`/Compose volume 清单，确认未发生卷删除；
   - 版本与恢复：记录回滚前后 `docker inspect` 镜像摘要、`docker ps`、健康状态与 auto-recover 结果；
   - 日志/备份扫描：对隔离项目 `logs/`、`backups/rollback/` 运行 `node scripts/ci/secret-scan.mjs --workspace <隔离项目> --out <...> --report <...>`，确认 exit 0 且无合成秘密。
6. 将真实 Docker 输出（命令、退出码、镜像摘要、卷清单、扫描报告）附到后续证据包；在本轮补齐前，WP-C 真实 Docker 状态保持 `NOT_RUN`。

## 5. 结论

- 当前可验证的逻辑与安全行为（秘密不落盘、失败/中断清理、脱敏错误、卷保护调用）通过本地 stub 测试。
- **生产可用的真实 Docker 隔离运行态验证仍未执行**，是上线阻断项之一，不得将 stub PASS 冒充为 Docker 隔离 PASS。