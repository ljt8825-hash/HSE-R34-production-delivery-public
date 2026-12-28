# POSTGRESQL-DBA-CONFIRMATION：生产 PostgreSQL 与迁移 DBA 技术确认表

> **本轮未连接生产数据库、未执行任何生产 SQL/DDL/迁移/数据写入。** 所有生产参数未由 DBA 提供前一律 `NOT_CONFIRMED`。本文件供 DBA 在授权后填写、核查并签字。

## 1. 生产环境信息确认表（全部 `NOT_CONFIRMED`）

| 确认项 | 本轮值 | 确认要求 | DBA 填写 | 状态 |
| --- | --- | --- | --- | --- |
| 生产实例/集群标识、服务商 | NOT_CONFIRMED | 实例标识、部署方式（自建/RDS/容器）、环境（prod/staging） |  |  |
| 连接地址、端口、数据库名 | NOT_CONFIRMED | 仅填写脱敏地址/端口/库名；不得在公开文档填密码 |  |  |
| PostgreSQL 主版本/次版本、`server_version_num` | NOT_CONFIRMED | 至少与迁移兼容目标（隔离验证为 17.10/170010）比对 |  |  |
| 连接方式/网络路径/TLS 要求 | NOT_CONFIRMED | 直连/内网/跳板/SSL mode；只读核查与迁移分别用何路径 |  |  |
| 已安装扩展及版本 | NOT_CONFIRMED | `pgcrypto`/`uuid-ossp` 等迁移依赖扩展是否可用 |  |  |
| 字符集/校验规则/时区 | NOT_CONFIRMED | `server_encoding`、`lc_collate`、`TimeZone` |  |  |
| 迁移账号（最小权限） | NOT_CONFIRMED | 是否有 schema 创建/变更/索引/约束权限；是否需 DBA 代理执行 |  |  |
| 应用运行角色 | NOT_CONFIRMED | 应与迁移账号分离；仅业务所需 CRUD/序列/函数权限 |  |  |
| 只读预检角色 | NOT_CONFIRMED | 仅元数据/只读查询；无写权限 |  |  |
| 连接池/并发限制 | NOT_CONFIRMED | 迁移窗口允许连接数、超时与锁等待阈值 |  |  |
| 数据库容量/增长/磁盘余量 | NOT_CONFIRMED | 迁移前容量评估和备份策略输入 |  |  |
| 高可用/只读副本 | NOT_CONFIRMED | 主库/备库关系、DDL 复制影响 |  |  |
| 生产备份策略 | NOT_CONFIRMED | 见 `BACKUP-RPO-RTO-CLOSURE.md` |  |  |
| 变更窗口与回滚联系人 | NOT_CONFIRMED | 迁移窗口、批准人、DBA 值守、回滚决策人 |  |  |

## 2. 迁移脚本只读分析与依赖矩阵

| 版本 | 文件 | SHA256（本地基线） | 创建/修改对象 | 依赖对象 | 幂等与事务特征 | 回滚资源 |
| --- | --- | --- | --- | --- | --- | --- |
| 001 | `server/db/migrations/001_r03_core_tables.sql` | `f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01` | 建 6 表：`training_activity_records`、`employee_induction_records`、`wechat_user_bindings`、`biz_attachments`、`pg_sync_outbox`、`external_record_map` | `public.users(id)`、`public.employee(id)`（FK/引用；仅依赖，不创建/修改 BASE） | `CREATE TABLE IF NOT EXISTS`；由迁移器单事务执行 | `001` down |
| 059 | `server/db/migrations/r07/059_r07_r04_baseline.sql` | `7d3fac62e962fb67a04e365e95f85298ca1dabbe54b86edd05038f6136f631ba` | 建 R04 四表：`r04_grid_inspection_records`、`r04_three_violation_records`、`r04_hazard_transition_audit`、`r04_induction_records` | BASE 身份表 `users`/`employee`；不创建/修改 BASE | 幂等建表；依赖前置 001；单事务执行 | 未见 059 down 脚本，不可自动回滚 |
| 060 | `server/db/migrations/r05/060_r05_migration_run_log.sql` | `ec43795247f761c7d01e2f35b33ae82fa22a4a531205062045d31eec001dae75` | 建 `r05_migration_run_log` | 无业务数据依赖；依赖迁移器账本环境 | 幂等建表；单事务执行 | `r05/rollback/060_..._down.sql`（DROP 表） |
| 061 | `server/db/migrations/r05/061_r05_biz_write_support.sql` | `436a1da42a763cc2bd6f368f15180dbc9c450028548d6732e9288b13b46b98a1` | 修改 R04 两表增列/约束/索引；新建 `r04_biz_review_audit`、`r04_biz_hazard_workflow`、`r05_biz_review_audit`、`r05_idempotency_keys` | `users`、`employee`、R04 基线（059） | `ADD COLUMN IF NOT EXISTS`/`CREATE INDEX IF NOT EXISTS` 幂等；`ALTER TABLE ADD CONSTRAINT` 可能扫描/锁表；`CREATE INDEX` 非 CONCURRENTLY 会阻塞写入 | `r05/rollback/061_..._down.sql`（DROP 表/列/索引，数据丢失风险） |

- 迁移器 `scripts/deploy/db-migrate.cjs` 自动维护 `schema_migrations` 账本（version、name、sha256、execution_ms、applied_at 等；以实际代码为准）。每个 pending migration 单独 `BEGIN` + advisory xact lock + SQL + 账本记录 + `COMMIT`；失败 `ROLLBACK` 并中止后续。**每个版本独立事务，意味着 001/059/060 已提交而 061 失败时会产生部分迁移状态，需要批次级评估，不能宣称整批原子。**
- 本地隔离历史证据：PostgreSQL 17.10 / `server_version_num=170010`；`pg-compatibility-migration-isolated=PASS`；迁移 dry-run 选中 `001/059/060/061`，pending 4、applied 0、`mutationPerformed=false`；来源 `F:\hse-r35\evidence\r35\unified-validation-r35-final3`（历史证据，非生产）。
- 本地历史数据库名 `test_r35_validation_20261228T073210Z_1877`（不可视为生产库名）。

### 重复执行、不可逆与锁风险

1. **重复执行：** `CREATE TABLE IF NOT EXISTS`、`ADD COLUMN IF NOT EXISTS` 与 `CREATE INDEX IF NOT EXISTS` 有幂等保护；但 `ALTER TABLE ADD CONSTRAINT` 的重复执行/已存在约束行为、索引创建期间的锁和部分失败状态需 DBA 在生产版本与现有对象上确认。
2. **事务边界：** 迁移器按版本单独事务，不是整批一个事务；061 失败不会回滚已提交的 001/059/060，必须按“已应用版本 + 后续补偿”处置。
3. **不可逆操作：** 060/061 down 含 DROP 表/列/索引，会丢业务数据；059 无 down 脚本，`db-rollback.cjs` 不能自动回滚 059；`db-restore` 对非 `test_` 库禁止 `--clean/--replace`，恢复类操作需 DBA 专人执行并验备份。
4. **锁与写入影响：** `ALTER TABLE ADD CONSTRAINT`、非并发索引创建可能锁表/阻塞写入；生产前需评估表规模、窗口、超时与锁等待，必要时由 DBA 另批并发化方案（本轮不修改迁移脚本）。
5. **生产参数：** 未确认项均不得填入猜测值；生产库名、账号、扩展、版本、权限、备份策略均标记 `NOT_CONFIRMED`。

## 3. 迁移前检查 SQL（只读；由 DBA 在授权后执行）

```sql
SELECT version(), current_database(), current_user, inet_server_addr(), inet_server_port();
SHOW server_version_num;
SHOW server_encoding;
SHOW lc_collate;
SHOW TimeZone;
SELECT extname, extversion FROM pg_extension ORDER BY extname;
SELECT rolsuper, rolcreatedb, rolcreaterole, rolcanlogin, rolconnlimit, rolvaliduntil
FROM pg_roles WHERE rolname = current_user;
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('users','employee','schema_migrations',
    'training_activity_records','employee_induction_records','wechat_user_bindings',
    'biz_attachments','pg_sync_outbox','external_record_map',
    'r04_grid_inspection_records','r04_three_violation_records',
    'r04_hazard_transition_audit','r04_induction_records',
    'r05_migration_run_log','r04_biz_review_audit','r04_biz_hazard_workflow',
    'r05_biz_review_audit','r05_idempotency_keys')
ORDER BY table_schema, table_name;
SELECT c.relname, con.conname, con.contype, pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('users','employee')
ORDER BY c.relname, con.conname;
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('users','employee')
ORDER BY table_name, ordinal_position;
SELECT indexname, tablename, indexdef
FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('users','employee')
ORDER BY tablename, indexname;
SELECT * FROM schema_migrations ORDER BY version; -- 若表不存在则记录 NOT_PRESENT
```

> 以上 SQL 本轮**未执行**；若 `schema_migrations` 等表不存在，应作为预检事实记录，不得误判失败或自行创建。

## 4. 迁移后验证 SQL（只读；由 DBA 在授权后执行）

```sql
SELECT version_num FROM schema_migrations ORDER BY version_num;
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('training_activity_records','employee_induction_records','wechat_user_bindings',
    'biz_attachments','pg_sync_outbox','external_record_map',
    'r04_grid_inspection_records','r04_three_violation_records',
    'r04_hazard_transition_audit','r04_induction_records',
    'r05_migration_run_log','r04_biz_review_audit','r04_biz_hazard_workflow',
    'r05_biz_review_audit','r05_idempotency_keys')
ORDER BY table_name;
SELECT COUNT(*) AS expected_15_tables
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('training_activity_records','employee_induction_records','wechat_user_bindings',
    'biz_attachments','pg_sync_outbox','external_record_map',
    'r04_grid_inspection_records','r04_three_violation_records',
    'r04_hazard_transition_audit','r04_induction_records',
    'r05_migration_run_log','r04_biz_review_audit','r04_biz_hazard_workflow',
    'r05_biz_review_audit','r05_idempotency_keys');
SELECT conrelid::regclass AS table_name, conname, contype
FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  AND conrelid::regclass::text IN ('users','employee')
ORDER BY 1,2;
SELECT tablename, indexname FROM pg_indexes
WHERE schemaname = 'public' AND tablename IN ('users','employee')
ORDER BY 1,2;
SELECT relname, n_live_tup FROM pg_stat_user_tables
WHERE schemaname = 'public' ORDER BY relname;
```

- 迁移成功判定：迁移器 exit 0；4 个版本全部进入 `schema_migrations` 且 SHA256/名称与批准清单一致；目标表/约束/索引存在；无错误日志；只读后检无异常；由 DBA 与发布负责人双签。
- 失败判定：任一迁移版本失败、账本版本/校验不符、对象缺失、锁等待超时、连接中断、数据校验异常或生产健康检查失败，立即停止后续并进入回滚决策（不得盲目重跑整批迁移）。

## 5. 回滚限制与风险报告

- `scripts/deploy/db-rollback.cjs` 逆序执行 down 脚本并删除对应迁移账本记录；060/061 down 会 DROP 新建表/列，存在数据丢失风险；059 无 down 脚本，无法自动回滚；001 down 亦为破坏性。
- 回滚前必须确认生产备份已验证且可恢复；恢复不得在非授权窗口执行。**禁止使用 `db-restore` 对生产库做测试恢复。**
- 若 061 失败但前序已提交：应由 DBA 评估“仅修复并重跑 061”或经批准恢复备份；不允许未经评估执行全部 down。
- 迁移脚本本身的幂等/锁/事务行为是本轮静态审查结论，仍需 DBA 在生产版本与真实对象状态上复核。

## 6. DBA 签字确认

| 确认内容 | 结果（PASS/FAIL/NOT_CONFIRMED） | 说明/证据链接 |
| --- | --- | --- |
| 生产 PG 版本/实例/扩展满足迁移要求 |  |  |
| 角色权限最小化且迁移/应用账号分离 |  |  |
| BASE DDL 与依赖一致 |  |  |
| 迁移脚本依赖矩阵与锁风险评估通过 |  |  |
| 迁移前/后验证 SQL 已审核 |  |  |
| 备份/RPO/RTO 已确认且可恢复 |  |  |
| 回滚/失败处置方案可执行 |  |  |

DBA 签字：______________  日期：______________  变更单号/窗口：______________

发布负责人签字：______________  日期：______________