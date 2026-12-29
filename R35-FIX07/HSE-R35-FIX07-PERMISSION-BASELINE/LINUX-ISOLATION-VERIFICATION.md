# WP-C：Linux / Docker 隔离验证结果

## 1. 真实执行环境

- Linux 云主机（非生产隔离环境），非 root 用户 uid=1234，内核环境 `Linux`。
- Docker 命令：`ABSENT`（当前可用隔离环境没有 Docker Engine）。
- 因此：
  - **Linux POSIX 权限、失败注入、中断清理、秘密不落盘：`PASS`（真实执行，见日志）**。
  - **真实 Docker daemon / 容器 / 卷运行态回滚：`NOT_RUN`**，未伪造任何 Docker PASS。

## 2. 已真实执行的 Linux 隔离验证

在 `/home/user/r35-fix07-linux-final`（独立临时目录）解压最终提交版本验证包并执行：

```bash
bash scripts/r35/test-r35-fix06-rollback-safety.sh
bash scripts/r35/test-r35-fix07-permission-fail-closed.sh
```

结果：

| 项目 | 结果 |
| --- | --- |
| FIX06 回归 | 45 tests / 45 passed / 0 failed / 0 skipped / exit 0 |
| FIX07 权限故障注入 | 43 tests / 43 passed / 0 failed / 0 skipped / exit 0 |
| 目录最终权限 | 实际 stat=700 |
| 元数据临时/最终文件权限 | 实际 stat=600 |
| chmod 失败 | 非零退出、脱敏错误、无 compose down、临时文件清理 |
| stat 复验失败 | 非零退出、脱敏错误、无 compose down、临时文件清理 |
| 中断清理 | TERM 直达回滚进程，临时元数据清理，无最终元数据/env 备份 |
| 合成秘密 | stdout/stderr/logs/backups 均无合成秘密泄露 |
| 卷保护 | 未调用 `down -v/--volumes` |

完整原始日志：`evidence/linux-test-evidence.log`。验证包 SHA256：`bb5e7eecfb2005e54630a8798e5b2496dd02c3402cab8c869afeac457ec2f521`。

## 3. 真实 Docker 隔离环境验证步骤（Docker 状态仍为 NOT_RUN）

> 禁止在生产主机、生产网络、生产 Compose project 或生产目录执行。仅在一次性非生产 Linux + Docker 隔离主机执行，使用合成秘密和独立 Compose project name。

1. 准备非生产 Linux 测试机，确认 `docker --version`、`docker compose version` 正常；不得配置生产 Docker context。
2. 检出/复制候选代码到 `/tmp/hse-r35-fix07-isolated`，不挂载生产 `.env.production`。
3. 在隔离项目创建仅含随机合成值的 `.env.production` 和独立 Compose project name，启动合成容器（容器名匹配脚本预期，但不与生产冲突）。
4. 运行 `bash scripts/r35/test-r35-fix07-permission-fail-closed.sh` 记录结果；再运行 `bash deploy/rollback.sh --version=<合成目标版本> --force` 以及故障场景（坏 chmod/不可写目录、inspect 失败、健康失败、中断）。保存：目录/文件 stat、退出码、docker compose 调用参数、卷清单前后对比、脱敏输出、日志/备份扫描结果。
5. 使用 `stat -c '%a'` 证明备份目录 700、元数据 600；比对回滚前后 `docker ps`/镜像摘要/健康状态；确认无 `down -v`、卷未删除。
6. 将真实输出归档为独立证据；在补齐前 Docker 运行态保持 `NOT_RUN`，不得以 fake stub 结果替代。