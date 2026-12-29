> FIX02 说明（2026-12-29）：本文沿用 FIX01 已交付的权威缺口核对/迁移与恢复方案/生产只读核查模板；FIX02 未新增任何权威 Schema，未连接生产服务器或生产 PostgreSQL，未执行生产迁移、部署、重启或配置变更。FIX02 新提交仅为 PC 候选联调发现的 5 处代码修复（HEAD `df821d396156e460ea20ac9ecc1107665945c193`）。
# PRODUCTION-ENVIRONMENT-READINESS（HSE-SPRINT10-FIX01）

## 1. 结论与边界

- 本轮未连接生产服务器、未访问生产 PostgreSQL、未读取生产秘密值、未执行生产写操作。
- 生产环境只读盘点结果：**`NOT_VERIFIED`**（无生产访问/回执）。以下提供用户/运维可执行的只读命令与脱敏回执模板。
- 本机测试环境已核验版本：Node `v22.23.2`、pnpm `10.33.4`、PostgreSQL `17`（`D:\PostgreSQL\17\bin`，隔离实例端口 `55432`，数据目录 `F:\hse-sprint07\pgdata`）；Express 候选在本机 `127.0.0.1:15811` 启动并健康检查 200。该版本仅代表本机隔离环境，不等同生产兼容性结论。

## 2. 最小只读生产核查清单与命令模板

> 以下命令仅用于运维在获批后只读采集；不包含任何密码/Token 读取与输出。执行前确认已按组织变更流程授权。

| 项目 | 只读命令/采集方式（模板） | 回执填写 |
|---|---|---|
| Node/npm/pnpm/Git 版本 | `node -v; npm -v; pnpm -v; git --version` | 版本号：______ |
| 实际 Express 运行目录与提交 | `pm2 jlist` 或 `systemctl show -p WorkingDirectory,ExecStart <service>`；`cd <app_dir> && git rev-parse HEAD && git status --short` | 目录/HEAD/工作区是否 clean：______ |
| Nginx 代理与 HTTPS 证书 | `nginx -T`（只筛 `server_name/listen/ssl_certificate`，不输出密钥内容）；`openssl x509 -in <cert> -noout -subject -dates` | 域名/反代到 Express 端口/证书有效期：______ |
| systemd/PM2 | `systemctl status <service> --no-pager` 或 `pm2 status` | 进程管理方式/状态：______ |
| 生产配置变量名称与缺失 | 只输出变量名不输出值：`grep -oE '^[A-Z0-9_]+=' <.env路径> | cut -d= -f1 | sort`；核对必需项：`NODE_ENV, PORT, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET`（以及实际部署文档中新增的 COS/飞书变量） | 缺失名称：______（禁止粘贴值） |
| 数据库迁移账本 | 在只读会话执行：`SELECT version, applied_at FROM public.schema_migrations ORDER BY version;`（若存在 `public.sprint10_migration_ledger` 再查其条目） | 已应用版本/是否含 Sprint-10：______ |
| 备份策略与磁盘余量 | `df -h`；`systemctl list-timers --all | grep -i backup`；备份目录仅 `ls -lh` 最新若干文件 | 最近备份时间/大小/剩余空间：______ |
| H5 与旧飞书直写入口 | 只读查看 H5 配置与代码部署路径，搜索是否直连飞书 API/多维表格写入；检查 Nginx 是否暴露 H5 生产写入口 | 是否存在绕过 Express 写路径：是/否/说明 |
| 日志与监控 | `journalctl -u <service> --since "1 hour ago" --no-pager | tail -50`（注意脱敏）；确认日志目录、轮转/磁盘告警、监控探针 | 日志路径/轮转/监控：______ |
| 候选代码兼容性 | 候选 Node 使用 `pg` 驱动连接 PostgreSQL 17；生产需确认 Node LTS 与 PG 版本、TLS/认证方式、连接池上限 | 生产 Node/PG 版本/差异：______ |

## 3. 备份、隔离恢复与回滚演练步骤（待运维/ DBA 执行）

以下为可执行演练步骤模板，本轮均 `NOT_RUN`（无生产访问权限）。

### 3.1 备份

1. 记录演练前数据库大小与对象数（只读 SQL）；
2. 使用 `pg_dump -Fc -d <db> -f <backup.dump>`（由 DBA 在生产维护窗执行，输出到有足够空间的备份盘）；
3. 计算并登记 SHA256：`sha256sum <backup.dump>`；确认备份文件大小与时间；
4. 备份文件权限限制为 DBA/运维账号，禁止进入公开证据仓库。

### 3.2 隔离恢复

1. 在隔离主机/隔离端口新建 `restore_test_*` 数据库（不得覆盖生产库）；
2. `pg_restore -d <restore_test_db> --no-owner --no-privileges <backup.dump>`；
3. 比对表数量、关键表行数、`schema_migrations` / `sprint10_migration_ledger` 账本；
4. 在恢复库运行只读冒烟（登录、隐患/事故/三违列表查询）；
5. 记录恢复耗时、校验结果与差异，形成回执并清理/隔离恢复库。

### 3.3 回滚

- 应用回滚：保留上一稳定版本代码/构建包与配置备份；回滚前停止流量/切回旧版本，验证健康检查与核心只读接口。
- 数据库回滚：仅在 DBA 评估后按迁移清单回滚策略执行；考核事件日志/规则配置/事故辅助表不得无备份就地 DROP；涉及 `phase2` 的恢复使用既有备份表并经 DBA 审批。
- 回滚后验证：登录、权限、隐患列表、事故/三违列表、审计与 Outbox 状态。

## 4. 首批发布范围与关闭措施建议

第一阶段：Express 统一后端 + PostgreSQL + Vben PC + 隐患闭环 + 业务确认纳入的事故/三违 + 用户身份/角色权限 + 审计/必要附件 + 备份恢复监控。

- 小程序、H5、飞书实时同步、COS：若未纳入首批，必须由运维/开发以关闭入口的方式下线（关闭对应路由/Nginx 位置/任务进程/权限），不能仅隐藏菜单；尤其是任何绕过 Express 的正式数据写入路径必须关闭。
- 当前候选代码未修改生产 Nginx/systemd/飞书权限；关闭方案需由运维执行并留下只读核验回执。

## 5. 当前状态

| 项目 | 状态 |
|---|---|
| 本机隔离 Node/PG 版本兼容验证 | `PASS`（Node v22.23.2 + PG 17 隔离库运行候选 Express 与迁移） |
| 腾讯云生产环境只读盘点 | `NOT_VERIFIED`（未访问生产） |
| 生产 Node/PG 版本兼容 | `NOT_VERIFIED`（待运维回执） |
| 生产配置/秘密注入核查 | `NOT_VERIFIED`（仅提供变量名模板） |
| 生产备份与隔离恢复演练 | `NOT_RUN`（待 DBA/运维执行） |
| 生产部署及应用回滚方案 | 文档模板已提供，`NOT_RUN` |
| 数据库迁移与失败恢复方案 | 隔离库已实测（见 MIGRATION-ORDER-AND-ROLLBACK.md），生产 `NOT_RUN` |
| 生产冒烟测试清单 | 待生产只读授权后执行（可复用 PC-BROWSER-E2E 与 api-pc-endpoints 检查项） |
