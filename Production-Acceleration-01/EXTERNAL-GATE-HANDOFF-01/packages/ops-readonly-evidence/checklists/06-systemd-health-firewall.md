# 清单 f) systemd / 环境变量键名 / 日志轮转 / 健康检查 / 端口监听 / 防火墙

- **关联阻断**：B-10、B-11；P1-3、P1-4、P2-2、P2-6；TASK-E E-12、E-13、E-17
- **采集方式**：脚本章节 f；只读查看 unit 定义与环境变量**键名**；健康检查仅 GET 只读端点。
- **禁止**：`systemctl start/stop/restart/reload/daemon-reload`；修改 EnvironmentFile；改防火墙规则；输出环境变量值。

## f-1 systemd 单元

| 编号 | 采集项 | 只读命令 | 输出文件 | 备注 |
| --- | --- | --- | --- | --- |
| F-01 | 单元状态 | `systemctl status <unit> --no-pager` | `06-systemd-units.txt` | 候选 unit：`hse-api.service`、`hse-outbox-worker.service` 及 readiness/healthcheck timer |
| F-02 | unit 定义 | `systemctl cat <unit> --no-pager` | 同上 | 记录 `ExecStart`、`WorkingDirectory`、运行用户、`Restart` 策略；EnvironmentFile 只记录路径占位 |
| F-03 | 单元属性 | `systemctl show <unit> -p Id -p FragmentPath -p ExecStart -p Restart -p RestartSec -p User -p Group -p WorkingDirectory -p EnvironmentFiles` | 同上 | 不展开环境变量值 |

## f-2 环境变量（仅键名）

| 编号 | 采集项 | 方法 | 输出文件 | 备注 |
| --- | --- | --- | --- | --- |
| F-04 | env 文件键名清单 | 读取 env 文件后 `cut -d= -f1` | `06-env-keys-only.txt` | **只记键名，不记值**；文件路径占位化；核对 `FEISHU_SYNC_ENABLED`、`OUTBOX_IN_PROCESS_WORKER_ENABLED`、`HSE_AUTO_ASSESSMENT_ENABLED` 等开关键是否存在（不记录取值） |

## f-3 日志轮转

| 编号 | 采集项 | 只读命令 | 输出文件 | 备注 |
| --- | --- | --- | --- | --- |
| F-05 | logrotate 目录 | `ls -la /etc/logrotate.d/` | `06-logrotate-conf.txt` | 只读列目录 |
| F-06 | HSE 轮转配置 | `cat /etc/logrotate.d/hse-native` | `06-logrotate-hse.txt` | 不存在记 `NOT_FOUND`；不执行轮转 |

## f-4 健康检查端点

| 编号 | 采集项 | 只读命令 | 输出文件 | 备注 |
| --- | --- | --- | --- | --- |
| F-07 | 进程存活探针 | `curl -fsS -m 5 -o /dev/null -w '%{http_code} %{time_total}' http://127.0.0.1:3000/api/health` | `06-health-endpoints.txt` | liveness，**不能**代表 DB 就绪 |
| F-08 | DB 就绪探针 | `curl ... /api/health/ready` | 同上 | 200 `connected` / 503 `disconnected`；不记录主机/库名/错误细节 |

> 基础地址由 `HSE_API_BASE_URL` 提供；`127.0.0.1` 仅为脚本默认回环占位，执行时按目标主机只读地址填写。

## f-5 端口与防火墙

| 编号 | 采集项 | 只读命令 | 输出文件 | 备注 |
| --- | --- | --- | --- | --- |
| F-09 | 监听端口/进程 | `ss -ltnp` | `06-ss-listen.txt` | 内网地址占位化 |
| F-10 | 主机防火墙 | `ufw status verbose` | `06-ufw-status.txt` | 无 ufw 记 `NOT_RUN`；云安全组在控制台只读页面查看，不增删规则 |

**复核要点**：API/Worker 独立 unit 与独立 env；重启策略符合模板；readiness 探针接入 `/api/health/ready`；端口仅监听预期地址；日志轮转存在且保留策略明确。
