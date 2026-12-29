# DBA-AND-OPS-PRODUCTION-READINESS（HSE-SPRINT10-FIX02）

## 1. 结论

- 本轮未访问生产服务器/生产 PostgreSQL，未部署、未执行生产迁移、未修改生产数据/配置/服务。
- 运维脱敏生产只读盘点：**未提供/`NOT_VERIFIED`**。
- DBA 生产备份、隔离恢复、权威 Schema 迁移、失败恢复与审批：**未提供/`NOT_RUN`**（仅提供可执行模板与审批要求，需 DBA/运维实际执行并回传脱敏回执）。
- 因此生产准备项不能判定为通过，不满足 `READY_FOR_PRODUCTION_RELEASE_APPROVAL` 的外部前提。

## 2. 运维需提供的脱敏生产只读盘点回执

| 项目 | 只读采集命令/方式（生产只读授权后） | 回执字段（禁止粘贴秘密值/Token/连接串密码） | 本轮状态 |
|---|---|---|---|
| Node/npm/pnpm/Git 版本 | `node -v; npm -v; pnpm -v; git --version` | 版本号：______ | `NOT_VERIFIED` |
| PostgreSQL 版本 | `psql --version` 或以只读会话 `SELECT version();` | 版本号/主备架构：______ | `NOT_VERIFIED` |
| 实际运行代码版本 | `systemctl show -p WorkingDirectory,ExecStart <service>` 或 `pm2 jlist`；`cd <app_dir> && git rev-parse HEAD && git status --short` | 运行目录/HEAD/是否 clean：______ | `NOT_VERIFIED` |
| Nginx 与 HTTPS | `nginx -T` 仅筛 `server_name/listen/ssl_certificate/proxy_pass`（不输出 key 内容）；`openssl x509 -in <cert> -noout -subject -dates` | 域名/反代上游/证书有效期：______ | `NOT_VERIFIED` |
| systemd / PM2 | `systemctl status <service> --no-pager` 或 `pm2 status`；`systemctl list-units --type=service --state=running \| grep -i hse` | 进程管理方式/服务名/状态/自启：______ | `NOT_VERIFIED` |
| 生产秘密注入机制 | 只列出变量名（不输出值）：`grep -oE '^[A-Z0-9_]+=' <.env路径> \| cut -d= -f1 \| sort`；检查是否使用 systemd EnvironmentFile/Docker Secret/密钥管理；核对必需变量名：`NODE_ENV, PORT, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET` 及 COS/飞书变量 | 注入机制/变量名缺失清单：______（不粘贴值） | `NOT_VERIFIED` |
| 日志和监控 | `journalctl -u <service> --since "1 hour ago" --no-pager \| tail -50`（脱敏）；确认日志目录、轮转、磁盘告警、健康探针/监控项 | 日志路径/轮转策略/监控项与告警：______ | `NOT_VERIFIED` |
| 磁盘和备份 | `df -h`；`systemctl list-timers --all \| grep -i backup`；备份目录仅 `ls -lh` 最新文件；检查备份脚本/保留周期/异地副本 | 各分区余量/最近备份时间/大小/保留策略：______ | `NOT_VERIFIED` |
| 旧 H5/飞书写入入口 | 只读检查 Nginx 暴露路径与 H5 构建配置；搜索是否直连飞书 API 写多维表格 | 是否存在绕过 Express 的正式写路径：______ | `NOT_VERIFIED` |

## 3. DBA 需提供的生产准备材料与审批要求

### 3.1 生产备份方案（需 DBA 回执）

1. 备份对象：生产 PostgreSQL 全库 + 关键配置（不含明文秘密进入公开证据）；
2. 方式与频率：`pg_dump -Fc` 逻辑备份和/或物理备份/WAL 归档，明确全量/增量频率与保留周期；
3. 备份存储：独立备份盘/对象存储，权限仅 DBA/运维，记录 SHA256、大小、时间；
4. 监控：备份任务成功/失败告警，定期抽样校验；
5. 恢复目标（RPO/RTO）由业务负责人/DBA 确认。

### 3.2 隔离恢复验证（需 DBA 执行并回传脱敏回执）

1. 新建隔离 `restore_test_*` 数据库，不得覆盖生产库；
2. `pg_restore -d <isolated_db> --no-owner --no-privileges <backup.dump>`；
3. 校验：表数量、关键表行数、`schema_migrations` 与 `sprint10_migration_ledger` 账本一致性、约束/索引/触发器；
4. 恢复库执行只读冒烟（登录、权限、隐患/事故/三违列表）；
5. 记录恢复耗时、校验差异与清理结果。

### 3.3 权威 Schema 迁移方案（阻塞项）

- 前置：双底座提供方交付权威 DDL/指纹/账本/契约；DBA 完成与生产 Schema 差异比对并审批；
- 执行：维护窗、先备份并验证恢复、固定迁移顺序（参考 FIX01 `Migration manifest`，但最终以权威账本为准）、逐文件事务、失败停止、记录迁移日志与结果；
- 候选执行器保护：FIX01 的 `run-sprint10-migrations.cjs` 主动拒绝 5432 与非 `test_*` 库，生产执行必须走 DBA 审批的独立流程/参数，不得绕过保护直接运行；
- 未知对象 fail-closed：无权威定义不自动建表/加列。

### 3.4 迁移失败恢复及应用回滚顺序（需 DBA 确认）

1. 迁移前：停止应用写入/切维护页、记录当前应用版本与 DB 备份校验值；
2. 迁移失败：单文件事务 ROLLBACK，停止后续迁移，保留失败日志；不得手工删除审计/事件日志表；
3. 应用回滚：回滚到上一稳定构建包/配置，先恢复服务健康检查与只读核心接口（登录、隐患/事故/三违列表），再评估是否开放写操作；
4. 数据库回滚：仅由 DBA 按权威回滚策略执行；考核/事件日志/规则/事故辅助数据涉及审计时只允许从备份恢复，不得就地 DROP；涉及 `phase2` 备份表不得删除；
5. 回滚后验证：登录、RBAC、数据隔离、核心列表、Outbox/Worker 状态、审计日志、错误码与监控告警。

### 3.5 生产执行审批要求

- 需生产发布审批：变更范围、代码 commit/tree、DB 备份校验值、迁移清单与预计时长、回滚/恢复步骤、值班与监控、业务确认；
- 需 DBA 审批：Schema 差异、迁移顺序/幂等/锁、备份恢复验证结果、回滚策略；
- 需运维审批/执行：部署、Nginx/systemd/PM2、配置注入、入口关闭、监控告警、冒烟；
- 需业务负责人确认：首批范围、非首批入口关闭与用户告知、事故/三违业务验收；
- **本轮无任何生产授权执行记录**，不得将文档模板计为已执行证据。