# 清单 e) 新旧服务 / Feishu Worker / 定时任务 / systemd units / 进程清单

- **关联阻断**：B-06、B-10；P1-4；TASK-E E-12、E-17、E-19
- **采集方式**：脚本章节 e；全部只读（`ps`、`systemctl` 只读子命令、`crontab -l`、列目录）。
- **禁止**：不重启/停止任何服务或 Worker；不删除定时任务；不读取进程命令行中的密钥参数。

| 编号 | 采集项 | 只读命令 | 输出文件 | 脱敏/备注 |
| --- | --- | --- | --- | --- |
| E-01 | 全量进程清单 | `ps -ef` | `05-processes.txt` | 命令行中疑似密钥参数脱敏 |
| E-02 | systemd 服务单元 | `systemctl list-units --type=service --all --no-pager` | `05-systemd-units.txt` | 无 systemd 记 `NOT_RUN` |
| E-03 | systemd 定时器 | `systemctl list-timers --all --no-pager` | `05-systemd-timers.txt` | 核对 readiness/健康探针 timer |
| E-04 | 当前用户定时任务 | `crontab -l` | `05-crontab-current.txt` | 无任务记 `NOT_RUN` |
| E-05 | 系统 cron 目录 | `ls -la /etc/cron.d /etc/cron.daily /etc/cron.hourly` | `05-cron-dirs.txt` | 只读列目录 |
| E-06 | HSE 相关单元筛选 | `systemctl list-units ... \| grep -Ei 'hse\|node\|pm2\|worker'` | `05-hse-units.txt` | 区分新 API / 新 Worker / 旧服务 / 旧 Worker |

**复核要点**：

- 新 API、新 Outbox Worker、旧服务、旧 Worker 是否各自独立进程/单元；有无重复消费者；
- 旧 Worker 是否连接 PG（只读核对其配置与进程，不连库探测）；
- 定时任务/定时器与部署模板口径是否一致；异常退出/频繁重启迹象记入异常项。
