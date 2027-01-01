# 清单 a) OS / 内核 / 时区 / Node 运行时基线

- **关联阻断**：B-10；P1-3、P1-4、P1-7；TASK-E E-10、E-11
- **采集方式**：脚本 `collect-ops-readonly.sh` 章节 a；无对应命令时记录 `NOT_RUN`，不视为变更失败。
- **状态口径**：未取得授权前全部 `NOT_CONFIRMED`；本机 Node v22.23.2 不得替代目标主机 Node 版本（目标口径见部署模板，Node24 运行态 `NOT_RUN`）。

| 编号 | 采集项 | 只读命令 | 输出文件 | 脱敏/备注 |
| --- | --- | --- | --- | --- |
| A-01 | 发行版版本 | `cat /etc/os-release` | `01-os-release.txt` | 无敏感信息 |
| A-02 | 内核/架构/主机标识 | `uname -a`；`dpkg --print-architecture` | `01-uname.txt`、`01-architecture.txt` | 主机名归档前占位化 |
| A-03 | 运行时长/负载 | `uptime` | `01-uptime.txt` | 无敏感信息 |
| A-04 | 时区/时钟同步 | `timedatectl` | `01-timezone.txt` | 无敏感信息 |
| A-05 | Node 路径 | `command -v node` | `01-node-path.txt` | 路径不属密钥；如实记录 |
| A-06 | Node 版本 | `node -v` | `01-node-version.txt` | 核对是否符合目标版本口径 |
| A-07 | npm 版本 | `npm -v` | `01-npm-version.txt` | 不存在则 `NOT_RUN` |
| A-08 | pnpm 版本 | `pnpm -v` | `01-pnpm-version.txt` | 不存在则 `NOT_RUN` |

**复核要点**：OS 版本是否满足部署模板口径；Node 版本与 `ExecStart` 实际路径是否一致；时钟是否 NTP 同步（影响日志排序与证书有效期判断）。
