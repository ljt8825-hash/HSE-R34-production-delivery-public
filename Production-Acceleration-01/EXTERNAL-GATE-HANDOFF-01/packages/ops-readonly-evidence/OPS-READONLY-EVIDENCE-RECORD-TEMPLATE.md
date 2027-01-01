# OPS 只读证据记录表（模板）

> 填写说明：
> - 本表由运维执行人在授权只读窗口内逐项填写；**未执行项**状态填 `NOT_RUN`，未核实项填 `NOT_CONFIRMED`，不得推测填充。
> - 结果口径仅允许：`PASS` / `FAIL` / `NOT_RUN` / `NOT_CONFIRMED` / `EXTERNAL_BLOCKED` / `异常说明见备注`。
> - 每个证据文件归档前完成脱敏（IP/域名/账号占位化，无 Token/私钥/连接串明文），“脱敏确认”列填“是/否”，填“否”不得交接。
> - SHA256 在脱敏复核完成后计算；文件命名与 `collect-ops-readonly.sh` 输出一致。
> - 本表编制时状态：生产证据 `NOT_CONFIRMED`/`NOT_RUN`；生产状态 **`PRODUCTION_NOT_READY`**。

## 0. 采集会话信息

| 项 | 内容 |
| --- | --- |
| 采集会话编号 | 〈待填〉 |
| 授权窗口（起止 UTC） | 〈待填〉 |
| 授权范围（主机/域名/控制台） | 〈占位填写，不留真实地址〉 |
| 执行人（运维） | 〈待填〉 |
| 复核人 | 〈待填〉 |
| 证据根目录 | 〈待填，受控本地目录〉 |
| 采集日期(UTC) | 〈待填〉 |

## 1. 逐项证据记录

| 编号 | 关联阻断/门禁 | 采集项 | 命令/脚本 | 执行人 | 时间(UTC) | 输出文件 | SHA256 | 脱敏确认 | 结果 | 异常/待办 | 运维签字 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-01 | B-10 / P1-4 / E-10 | 发行版版本 | `cat /etc/os-release` |  |  | `01-os-release.txt` |  |  | `NOT_RUN` |  |  |
| A-02 | B-10 / P1-4 / E-10 | 内核/架构 | `uname -a`；`dpkg --print-architecture` |  |  | `01-uname.txt`；`01-architecture.txt` |  |  | `NOT_RUN` |  |  |
| A-03 | B-10 / P1-4 | 运行时长/负载 | `uptime` |  |  | `01-uptime.txt` |  |  | `NOT_RUN` |  |  |
| A-04 | B-10 / P1-4 | 时区/时钟同步 | `timedatectl` |  |  | `01-timezone.txt` |  |  | `NOT_RUN` |  |  |
| A-05 | B-10 / P1-7 / E-11 | Node 路径/版本 | `command -v node`；`node -v` |  |  | `01-node-path.txt`；`01-node-version.txt` |  |  | `NOT_RUN` |  |  |
| A-06 | B-10 / P1-7 / E-11 | npm/pnpm 版本 | `npm -v`；`pnpm -v` |  |  | `01-npm-version.txt`；`01-pnpm-version.txt` |  |  | `NOT_RUN` |  |  |
| B-01 | B-10 / P1-4 / E-13 | 磁盘容量/inode | `df -h`；`df -i` |  |  | `02-df-h.txt`；`02-df-inode.txt` |  |  | `NOT_RUN` |  |  |
| B-02 | B-10 / P1-4 | 内存/CPU/挂载 | `free -h`；`lscpu`；`mount` |  |  | `02-memory.txt`；`02-cpu.txt`；`02-mount.txt` |  |  | `NOT_RUN` |  |  |
| B-03 | B-10 / P1-4 | 关键目录权限/属主/ACL | `ls -ld`；`stat`；`getfacl` |  |  | `02-key-dirs.txt` |  |  | `NOT_RUN` |  |  |
| B-04 | B-10 / P1-4 | 安全模块状态 | `apparmor_status` / `sestatus` |  |  | `02-apparmor.txt`；`02-selinux.txt` |  |  | `NOT_RUN` |  |  |
| C-01 | B-04 / P1-4 / E-14 | Nginx 版本 | `nginx -v` |  |  | `03-nginx-version.txt` |  |  | `NOT_RUN` |  |  |
| C-02 | B-04 / P1-4 / E-14 | Nginx 脱敏全量配置 | `nginx -T`（脱敏流） |  |  | `03-nginx-T-redacted.txt` |  |  | `NOT_RUN` |  |  |
| C-03 | B-04 / P1-4 / E-15 | 路由→上游关系 | 抽取 `listen`/`server_name`/`location`/`proxy_pass`/`upstream` |  |  | `03-nginx-relations.txt` |  |  | `NOT_RUN` |  |  |
| C-04 | B-04 / P1-4 | 转发头/超时/缓冲/WS | 抽取 `proxy_set_header`/超时/`Upgrade`/`Connection` |  |  | `03-nginx-relations.txt` |  |  | `NOT_RUN` |  |  |
| D-01 | B-04 / P1-4 / E-16 | 证书主体/签发者/有效期 | `openssl s_client` + `x509 -noout` |  |  | `04-tls-<占位>.txt` |  |  | `NOT_RUN` |  |  |
| D-02 | B-04 / P1-4 / E-16 | 序列号/指纹/协议套件 | `x509 -serial -fingerprint`；`s_client -brief` |  |  | `04-tls-<占位>.txt` |  |  | `NOT_RUN` |  |  |
| E-01 | B-06 / B-10 / P1-4 | 进程清单 | `ps -ef` |  |  | `05-processes.txt` |  |  | `NOT_RUN` |  |  |
| E-02 | B-10 / P1-3 / E-12 | systemd 单元/定时器 | `systemctl list-units`；`list-timers` |  |  | `05-systemd-units.txt`；`05-systemd-timers.txt` |  |  | `NOT_RUN` |  |  |
| E-03 | B-10 / P1-4 | 定时任务 | `crontab -l`；`ls /etc/cron.*` |  |  | `05-crontab-current.txt`；`05-cron-dirs.txt` |  |  | `NOT_RUN` |  |  |
| F-01 | B-10 / P1-3 | unit 状态/定义/属性 | `systemctl status/cat/show` |  |  | `06-systemd-units.txt` |  |  | `NOT_RUN` |  |  |
| F-02 | B-10 / P1-3 | 环境变量键名（不采值） | env 文件 `cut -d= -f1` |  |  | `06-env-keys-only.txt` |  |  | `NOT_RUN` |  |  |
| F-03 | B-10 / P2-6 | 日志轮转配置 | 查看 `/etc/logrotate.d/` |  |  | `06-logrotate-conf.txt`；`06-logrotate-hse.txt` |  |  | `NOT_RUN` |  |  |
| F-04 | B-11 / P2-2 | 健康检查端点 | `curl GET /api/health`；`/api/health/ready` |  |  | `06-health-endpoints.txt` |  |  | `NOT_RUN` |  |  |
| F-05 | B-04 / B-10 / P1-4 | 监听端口/防火墙 | `ss -ltnp`；`ufw status` |  |  | `06-ss-listen.txt`；`06-ufw-status.txt` |  |  | `NOT_RUN` |  |  |
| G-01 | B-10 / B-12 | 责任交接登记 | 见 `OPS-RESPONSIBILITY-TEMPLATE.md` |  |  | 责任模板 | — | 是 | `NOT_RUN` |  |  |
| H-01 | B-06 / P0-3 / E-18 | 旧 H5 托管方式/入口/版本 | 控制台只读查看 |  |  | 记录表本行 | — |  | `NOT_CONFIRMED` |  |  |
| H-02 | B-06 / P0-3 / E-19 | 旧 Worker 进程/调度/配置键 | `ps`/`systemctl` 只读；键名清单 |  |  | `08-legacy-h5-worker.txt` |  |  | `NOT_CONFIRMED` |  |  |
| H-03 | B-06 / P0-3 / E-20 | 旧 Worker 写入目标标识（占位） | 只读核对配置，明文不落盘 |  |  | 记录表本行 | — |  | `NOT_CONFIRMED` |  |  |

## 2. 异常与待办汇总

| 序号 | 关联编号 | 异常描述 | 影响判断 | 转交责任方 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | 〈待填〉 | 〈待填〉 | 〈待填〉 | 〈待填〉 | 〈待填〉 |

## 3. 交接签字

| 角色 | 姓名 | 签字 | 日期(UTC) | 备注 |
| --- | --- | --- | --- | --- |
| 运维执行人 |  |  |  |  |
| 运维复核人 |  |  |  |  |
| 后端实施负责人 |  |  |  |  |
| 业务负责人（如需） |  |  |  |  |
| 独立验收人（接收方） |  |  |  |  |

> 签字仅代表“上述只读证据已采集并完成脱敏复核”，不代表生产准入通过；生产 READY 须按阻断项逐项闭环后另行判定。
