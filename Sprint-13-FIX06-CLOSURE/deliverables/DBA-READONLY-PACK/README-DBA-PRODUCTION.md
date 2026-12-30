# HSE 生产 PostgreSQL 一次性只读核验说明（交 DBA 执行）

版本：HSE-Sprint-13-FIX06-CLOSURE  
适用对象：具备生产 PostgreSQL 只读连接条件的数据库管理员（DBA）  
本材料包**只读**，不含任何生产 DDL/DML/迁移/修复操作。

## 1. 需要 DBA 执行的操作

在生产只读入口所在运维机执行（替换 `<...>` 为实际值，不要将口令写入命令行历史或回传文件）：

```bash
psql -h <生产PG主机> -p <端口> -U <只读账号> -d <生产库名> \
  -X -v ON_ERROR_STOP=1 \
  -f dba-readonly-extract.sql \
  > dba-readonly-extract-production.txt 2>&1
echo "EXIT=$?"
```

请回传：
1. `dba-readonly-extract-production.txt` 原文件（可压缩，不要删减 NOTICE 行）；
2. 实际命令退出码 `EXIT=`；
3. 执行时间（含时区）、生产库名、只读账号名；
4. 若有报错，回传原始错误行。

**不要回传**：账号口令、连接串密码、Token、私钥、`pg_authid` 密码哈希。脚本本身也不查询或输出口令哈希。

## 2. 最小权限（只读角色即可）

请使用已有只读账号，或临时创建仅具备以下权限的账号；**不需要超级用户，不需要任何写权限**：

- 数据库级：`CONNECT`；
- Schema：`public` 的 `USAGE`；
- 表级：对 `public` 下业务表、迁移账本表、`pg_sync_outbox`、`external_record_map` 等目标表 `SELECT`；
- 元数据：可读取 `information_schema`、`pg_catalog` 常规目录视图（普通角色默认可用）；
- 不需要且不应授予：`CREATE`、`ALTER`、`DROP`、`INSERT`、`UPDATE`、`DELETE`、`TRUNCATE`、`GRANT`、超级用户。

参考授权 SQL（由 DBA 按实际库名/账号评估后执行，**本包不会自动在生产执行**）：

```sql
-- 仅示例；不要直接照抄执行，不要授予写权限
GRANT CONNECT ON DATABASE <生产库名> TO <只读账号>;
GRANT USAGE ON SCHEMA public TO <只读账号>;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO <只读账号>;
```

## 3. 材料包完整性

`dba-readonly-extract.sql` 为单文件、可直接执行的一次性只读脚本，包含：

| 输出段 | 内容 |
|---|---|
| SECTION 00 IDENTITY | 当前数据库、当前用户、PostgreSQL 版本、只读会话状态 |
| SECTION 01 TABLES (public) | public 表/视图清单 |
| SECTION 02 COLUMNS (public) | 全表列、类型、默认值、可空、identity/generated 信息 |
| SECTION 03 CONSTRAINTS (public) | 主键/唯一/外键/检查等约束定义 |
| SECTION 04 INDEXES (public) | 索引定义 |
| SECTION 05A–05D | 序列、视图、函数、触发器 |
| SECTION 06 ROLE TABLE PRIVILEGES | public 表授权情况 |
| SECTION 07 ROLE MEMBERSHIPS | 角色成员关系（不含密码哈希） |
| SECTION 08 MIGRATION LEDGER TABLES | 迁移账本逐表状态及行 JSON 摘要 |
| SECTION 09 BASELINE / RISK OBJECT EXISTENCE | 核心对象存在性 |
| SECTION 09B TABLE STATUS | 可选表逐表 `MISSING / EXISTS_EMPTY / EXISTS_NONEMPTY / QUERY_FAILED` |
| SECTION 10 DUPLICATE / NULL PRECHECK | 隐患 `client_request_id`、Outbox 唯一键、用户手机号重复预检 |
| SECTION 11 ROW COUNTS | 核心业务表逐表状态与行数 |
| SECTION 12 OUTBOX / EXTERNAL MAP STATUS BREAKDOWN | `pg_sync_outbox.status`、`external_record_map.sync_status` 分布；缺表或列缺失不报错、不中断 |

只读保障：
- 脚本开头执行 `SET default_transaction_read_only = on;` 与 `BEGIN READ ONLY;`；
- 全部为 `SELECT`、`\copy (SELECT ...) TO STDOUT` 与只读 `DO` 块内动态 `SELECT`/`RAISE NOTICE`；
- 静态扫描未发现 `INSERT/UPDATE/DELETE/DDL/TRUNCATE/GRANT/REVOKE/LOCK` 等写关键字；
- 可选表采用 `to_regclass` 存在性判断 + 异常捕获，缺表/无权限/列不兼容不中断其他表盘点；
- 脚本不包含 `CREATE/ALTER/DROP/INSERT/UPDATE/DELETE` 或生产迁移。

## 4. 输出结果解释（用于后续比对）

- `TABLE_STATUS|<表>|MISSING`：表不存在；
- `TABLE_STATUS|<表>|EXISTS_EMPTY|0`：表存在但为空；
- `TABLE_STATUS|<表>|EXISTS_NONEMPTY|<count>`：表存在且非空；
- `TABLE_STATUS|<表>|QUERY_FAILED|<SQLSTATE>|<message>`：表存在但查询失败（如 `42501 permission denied`、列不兼容）；
- `LEDGER|...`、`ROW_COUNT|...`、`PRECHECK|...`、`OUTBOX_STATUS|...`、`MAP_STATUS|...`：同理逐项区分状态。

脚本仅输出元数据和行数/聚合，不输出业务行明细；迁移账本段按现有 FIX05/FIX06 设计输出账本行摘要。若生产表结构与本脚本预期列不同，会按 `QUERY_FAILED` 或 `COLUMN_MISSING` 明示，不会伪装成功。

## 5. 本轮隔离验证（非生产）

在隔离 PostgreSQL 17.10（`127.0.0.1:55433`）完成三场景复验，均 exit 0（详见 `verification/` 与 `../../logs/dba-closure-*`）：

1. 完整 Schema（`test_hse_fix06_dba_full`，只读角色 `fix06_closure_ro`，仅 CONNECT/USAGE/SELECT）：输出 schema_migrations 非空、核心表齐全、Outbox 状态分布 `done=12 / pending=64`、外部映射 `synced=6`。
2. 部分业务表缺失 + 仅部分表授权（`test_hse_fix06_dba_partial`，角色 `fix06_ro`）：同一轮输出 `MISSING`、`EXISTS_EMPTY`、`EXISTS_NONEMPTY`、`QUERY_FAILED|42501`，exit 0，不中断。
3. 仅基础表空库（`test_hse_fix06_dba_base`，角色 `fix06_closure_ro`）：基础表 `EXISTS_EMPTY`，其余 `MISSING`，exit 0。

**以上均为隔离环境验证，不代表生产数据库实际 Schema；生产结论必须以 DBA 回传的 `dba-readonly-extract-production.txt` 为准。**

## 6. 生产侧当前事实与责任人分工

- 腾讯云主机当前无 `psql/pg_dump`、无 PostgreSQL 进程/监听端口、无数据库连接凭据（见 FIX06 只读盘点日志），**DeepSeek 本机无法直接取得生产结果**。
- DeepSeek 已可完成：材料包维护、隔离环境验证、获得 DBA 输出后的候选与生产 Schema 差异比对、迁移风险评审和迁移方案编制。
- 必须由生产 DBA/具备生产只读入口的运维完成：执行本只读脚本、回传输出、确认生产版本与权限。
- 在取得生产输出并完成独立评审/审批前，不执行任何生产迁移、不修改生产库结构或数据。
