# WP-A 生产盘点证据核对（HSE-PREPRODUCTION-AND-PG-DISCOVERY-02）

## 1. 上一轮两个 exit=2 的根因

已重新核对上一轮原始记录（本包 `evidence/prior-EXIT-CODES.txt` 与 `tools/prod-readonly-02.sh` 对应的历史日志）：

| 命令 | 退出码 | 根因 | 是否伪造/覆盖历史日志 |
|---|---:|---|---|
| `ssh-code-summary` | 2 | 远程临时脚本 `/tmp/acc-inv04.sh` 内嵌单引号 sed 正则（含 `['\"]` 一类字符）提前结束 bash 单引号字符串，报 `unexpected EOF while looking for matching '`，脚本在第 33 行语法失败 | 否，原始日志原样保留 |
| `ssh-runtime-code` | 2 | 同上，远程 bash 第 43 行触发 `unexpected EOF while looking for matching '` | 否，原始日志原样保留 |

结论：两个 exit=2 是**脚本传输/引号转义问题**，不是服务器不可达、权限不足或生产服务故障，也不代表对应检查项本身失败。

## 2. 05/06 补采覆盖核对

上一轮 05/06 补采覆盖了服务、端口、Nginx、健康检查、日志、`/opt/h5-mobile` 旧 H5 和 Worker 关键字，但**未完整覆盖**：

- `/opt/hse-readonly-api/server.js` 的摘要与鉴权路由说明；
- 生产 Worker 中 `feishuAdapter` 引用的完整样例与 `outbox`/`postgres` 关键字计数复核；
- systemd `Environment` 引用、`/etc/h5-mobile/h5-mobile.env` 的权限和键名级脱敏清单；
- 云实例元数据与凭据文件存在性。

本轮已重新执行只读补采，不修改历史日志：

- 脚本：`tools/prod-readonly-02.sh`（改为 base64 远程解码执行，规避 PowerShell 换行与引号问题）
- 原始输出：`evidence/WP-A-WP-B-prod-readonly-02.log`、`evidence/WP-A-WP-B-prod-readonly-02.err`（0 字节）
- 真实退出码：`evidence/prod-readonly-02.exit` = `0`

## 3. 本轮已完成/仍不完整的检查

| 检查项 | 状态 | 证据 |
|---|---|---|
| OS/kernel/实例身份 | 已完成 | `Ubuntu 22.04.5 LTS`，内核 `5.15.0-181-generic` |
| systemd env 引用与 env 文件权限 | 已完成（只输出键名/脱敏值） | `EnvironmentFile=/etc/h5-mobile/h5-mobile.env`；`-rw-r----- root:www-data 2520` |
| `/opt/h5-mobile` 旧 H5 直写飞书 | 已确认 | Worker 命中 `open.feishu.cn`/`bitable`/`createRecord`/`updateRecord`；`postgres`/`DATABASE_URL`/`outbox`/`pg_sync_outbox` 命中 0 |
| 只读代码 API `/opt/hse-readonly-api/server.js` | 已补采摘要 | 196 行、有 Bearer 保护，仅 `/health /meta /tree /file` |
| 生产 PostgreSQL 本机实例 | 已确认不存在 | 无 `psql/postgres/pg_dump/pg_ctl`，无 `5432` 监听，无 postgres 进程 |
| 腾讯云账号级 PostgreSQL 实例资产 | **未完成（外部凭据阻断）** | 生产主机无 `tccli`、无 `.tccli/.tencentcloud`；本机无 `tccli` 与 `TENCENTCLOUD_*` 环境变量 |
| 生产环境变量值 | 按边界未读取/未输出 | 仅键名与脱敏状态 |

## 4. 结论

- 上一轮 exit=2 已定位并解释，本轮补采退出码 0，生产只读检查范围已补齐（除云账号资产查询外）。
- 未修改生产服务、Nginx、systemd、环境变量或数据库。
- `CLOUD_INVENTORY_BLOCKED` 保留为外部条件，不能用主机侧“无 PG”替代腾讯云账号级结论。
