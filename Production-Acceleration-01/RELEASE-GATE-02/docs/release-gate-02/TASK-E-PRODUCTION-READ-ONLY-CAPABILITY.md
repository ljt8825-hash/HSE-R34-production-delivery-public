# HSE-RELEASE-GATE-02 任务 E：生产只读信息获取能力核查与待确认清单

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 本轮安全边界：**未连接生产数据库、未读取生产业务数据、未执行生产 DDL/DML、未修改任何腾讯云/Nginx/主机配置、未重启/部署/切流**。
- 结论：本轮**没有可安全使用的已授权生产只读通道**；所有生产实时信息保持 **`NOT_CONFIRMED`**，不猜测、不绕过授权、不要求寻找 DBA/运维，仅输出准确待确认清单与最小只读命令，待用户单独授权后在只读窗口执行。

## 1. 本机只读通道检查结果（仅检查工具存在性，未连接、未读凭据内容）

| 检查项 | 结果 |
| --- | --- |
| `ssh` 客户端 | 存在（`C:\WINDOWS\System32\OpenSSH\ssh.exe`） |
| `tccli` | 不存在 |
| `cloudflared` | 不存在 |
| `wrangler` | 不存在 |
| `~/.ssh/config` | 文件存在，但本轮未读取其中主机/密钥内容，也未验证是否有腾讯云生产只读授权；**未尝试 SSH 连接** |
| 腾讯云控制台/API 凭据或只读 CAM 通道 | 本轮未提供，不可假定可用 |
| 生产数据库只读账号连接串/凭据 | 本轮未提供；不得读取或上传生产密钥 |

> 判定：本机虽有 `ssh.exe`，但“工具存在”不等于“有授权、有目标确认、有只读账号”。在用户明确授权生产只读窗口并指定目标/账号前，不发起任何生产连接。所有下列项目状态：`NOT_CONFIRMED`。

## 2. 待确认清单与最小只读命令

> 以下命令仅为授权后由用户/有权限人员执行的**只读查询模板**；`<...>` 为待填写参数。禁止任何写操作、DDL、服务重启、配置修改。命令输出应脱敏（隐藏密码、连接串凭据、业务明细）。

### 2.1 PostgreSQL 版本、扩展、Schema、迁移账本

| 编号 | 待确认字段 | 当前状态 | 最小只读命令（需授权只读会话，建议 `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`） |
| --- | --- | --- | --- |
| E-1 | PostgreSQL `server_version` / `server_version_num` | `NOT_CONFIRMED` | `psql "$READONLY_DATABASE_URL" -X -c "SET default_transaction_read_only=on; SELECT current_setting('server_version') AS server_version, current_setting('server_version_num') AS server_version_num;"` |
| E-2 | `pgcrypto` 扩展安装状态 | `NOT_CONFIRMED` | `psql "$READONLY_DATABASE_URL" -X -c "SET default_transaction_read_only=on; SELECT extname, extversion FROM pg_extension ORDER BY extname; SELECT name, default_version, installed_version FROM pg_available_extensions WHERE name='pgcrypto';"` |
| E-3 | 当前数据库 Schema 对象与迁移账本 | `NOT_CONFIRMED` | `psql "$READONLY_DATABASE_URL" -X -c "SET default_transaction_read_only=on; SELECT current_database(), current_user, inet_server_addr(), inet_server_port(); SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name; SELECT version, name, sha256, applied_at FROM public.schema_migrations ORDER BY version;"`（若账本表名/列不同先只读查询 `information_schema.columns`） |
| E-4 | 迁移角色权限与关键函数/类型 | `NOT_CONFIRMED` | `psql "$READONLY_DATABASE_URL" -X -c "SET default_transaction_read_only=on; SELECT current_user, session_user, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname=current_user; SELECT proname, pg_get_function_identity_arguments(oid) FROM pg_proc WHERE proname='pg_input_is_valid'; SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('sys_operation_log','schema_migrations') ORDER BY table_name, ordinal_position;"` |
| E-5 | 生产数据规模/锁风险初判（只读统计，不读业务明细） | `NOT_CONFIRMED` | `psql "$READONLY_DATABASE_URL" -X -c "SET default_transaction_read_only=on; SELECT relname, n_live_tup FROM pg_stat_user_tables WHERE schemaname='public' AND relname IN ('sys_operation_log','file_records','import_logs','legacy_migration_batches') ORDER BY relname;"` |

### 2.2 腾讯云备份策略、PITR 能力与保留期限

| 编号 | 待确认字段 | 当前状态 | 最小只读采集方式 |
| --- | --- | --- | --- |
| E-6 | 实例自动备份策略、备份列表、保留天数 | `NOT_CONFIRMED` | 腾讯云控制台只读账号查看 PostgreSQL 实例「备份恢复」页面并导出运维记录；或授权后使用 `tccli postgres DescribeDBInstances` / 备份相关只读 API（**具体 API 名称/版本以腾讯云账号已开通区域的 CLI 文档为准，执行前先只读确认，不猜测参数**） |
| E-7 | PITR 是否开启、WAL 保留/可恢复时间窗 | `NOT_CONFIRMED` | 腾讯云控制台只读查看实例「备份恢复/PITR」状态和最近可恢复点；或只读 API 查询；不执行恢复、不下载数据 |
| E-8 | 最近备份时间、备份文件完整性/可恢复性验证结果 | `NOT_CONFIRMED` | 只读查看控制台备份列表与最近恢复演练记录；如需校验，仅允许在腾讯云/隔离恢复实例按另行授权执行，禁止在生产实例操作 |
| E-9 | 备份账号/权限与异地加密存储现状 | `NOT_CONFIRMED` | 只读查看 CAM 策略、COS 备份桶加密/访问策略；不读取密钥明文 |

### 2.3 Ubuntu 版本、Node 版本、systemd 状态

| 编号 | 待确认字段 | 当前状态 | 最小只读命令（授权 SSH 后执行） |
| --- | --- | --- | --- |
| E-10 | Ubuntu 版本/内核/架构 | `NOT_CONFIRMED` | `cat /etc/os-release; uname -a; dpkg --print-architecture` |
| E-11 | Node/npm/pnpm 版本与安装路径 | `NOT_CONFIRMED` | `command -v node; node -v; command -v npm; npm -v; command -v pnpm; pnpm -v 2>/dev/null || true` |
| E-12 | systemd 版本与现有 HSE 相关 unit 状态 | `NOT_CONFIRMED` | `systemctl --version; systemctl list-units --type=service --all | grep -Ei 'hse|node|pm2' || true; systemctl list-timers --all || true` |
| E-13 | 磁盘/上传目录/备份目录空间 | `NOT_CONFIRMED` | `df -h; ls -ld /opt/hse /var/log/hse /run/hse-worker 2>/dev/null || true` |

### 2.4 Nginx 当前配置、API 路由、TLS 和端口

| 编号 | 待确认字段 | 当前状态 | 最小只读命令（授权后执行，输出脱敏） |
| --- | --- | --- | --- |
| E-14 | Nginx 版本、server 配置、反向代理 upstream | `NOT_CONFIRMED` | `nginx -v; nginx -T 2>&1 | sed -E 's/(ssl_certificate_key|proxy_set_header Authorization|password|secret)[^;]*;/\1 [REDACTED];/Ig'`（先由有权限人员确认脱敏命令） |
| E-15 | `/api/mobile/v1/`、`/api/wechat-auth/`、`/api/`、`/ws` 转发是否配置 | `NOT_CONFIRMED` | 从脱敏 `nginx -T` 输出中只读确认 `location` 与 `proxy_pass`；不修改配置 |
| E-16 | TLS 证书域名、有效期、端口监听 | `NOT_CONFIRMED` | `ss -ltnp | grep -E ':(80|443|3000|5666)\b' || true; echo | openssl s_client -servername <domain> -connect <domain>:443 2>/dev/null | openssl x509 -noout -subject -issuer -dates`（只读探测） |
| E-17 | 防火墙/安全组/旧服务进程 | `NOT_CONFIRMED` | `ps -ef | grep -Ei 'node|pm2|hse' | grep -v grep; systemctl status --no-pager <旧服务名> 2>/dev/null || true`；防火墙只读 `ufw status` 或云安全组只读页面 |

### 2.5 当前旧 H5、旧 Worker 运行方式

| 编号 | 待确认字段 | 当前状态 | 最小只读采集方式 |
| --- | --- | --- | --- |
| E-18 | 旧 H5 运行/托管方式（Pages/Worker/域名）、当前部署版本 | `NOT_CONFIRMED` | 腾讯云/Cloudflare 控制台只读查看；或授权后只读查看旧 H5 部署项目配置；不得修改、不得切断 |
| E-19 | 旧 Worker 运行方式/进程/调度、是否连接 PG | `NOT_CONFIRMED` | 授权 SSH 后只读 `ps -ef | grep -Ei 'worker|grid|h5' | grep -v grep; systemctl list-units | grep -Ei 'worker|h5' || true`；只读查看其部署脚本/环境（**不得输出密钥**）；不重启、不停止 |
| E-20 | 旧 H5 主台账/旧 Worker 实际写入的飞书表集合 | `NOT_CONFIRMED` | 只读核对旧 Worker 配置/代码目标表 ID 与飞书只读应用可访问范围；不修改飞书数据、不上传生产密钥 |

## 3. 最小只读授权请求（供用户审批时使用）

若用户决定开放只读窗口，最少需要以下三类授权（可分开授权）：

1. **生产 PostgreSQL 只读会话**：只读账号/只读事务，仅执行 E-1~E-5 查询；输出脱敏，不导出业务明细。
2. **生产主机只读 SSH**：限定只读命令（E-10~E-17、E-19），不修改配置、不重启服务、不读取/上传密钥明文、不部署。
3. **腾讯云控制台只读查看**（或只读 CAM）：查看备份策略/PITR/保留期/CAM/COS 加密（E-6~E-9）；旧 H5/Worker 控制台只读查看（E-18）。

在上述授权与证据取得前，任务 A/B/C/D/G 中所有依赖生产实时信息的字段均保持 `NOT_CONFIRMED`，**不得用本机 PG17.10、猜测版本或旧文档代替**；不得把本清单当作已采集证据。
