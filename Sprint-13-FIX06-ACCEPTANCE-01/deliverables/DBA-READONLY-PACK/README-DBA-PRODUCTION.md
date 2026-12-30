# HSE 生产 PostgreSQL 一次性只读核验说明（交 DBA 执行）

版本：HSE-Sprint-13-FIX06-ACCEPTANCE-01  
适用对象：具备生产 PostgreSQL 只读连接条件的数据库管理员（DBA）  
本材料包**只读**，不含任何生产 DDL/DML/迁移/修复操作。

## 0. 本次重点核验对象（FIX06-ACCEPTANCE-01）

本次只读核验除既有基线对象外，重点确认 `public.hazard_versions`（隐患版本审计表）在生产环境的真实状态，用于判断候选迁移 `011_r04_hazard_versions_audit.sql` 是否可直接执行：

- 表是否存在；若不存在，输出 `HAZARD_VERSIONS|MISSING` / `NEEDS_MIGRATION`；
- 7 个预期列是否存在且类型兼容：`id bigint`、`hazard_id bigint`、`version varchar(32)`、`change_type varchar(32)`、`change_summary text`、`changed_by varchar(64)`、`created_at timestamptz`；
- 主键、`hazard_id -> public.hazards(id)` 外键、`(hazard_id, version)` 唯一约束/唯一索引、`idx_hazard_versions_hazard` 普通索引是否存在；
- `(hazard_id, version)` 重复组数、重复行数、孤儿 `hazard_id` 行数、非数字版本行数；
- 若已执行过 011，`public.migration_011_hazard_version_remap` 中的重编号映射行数；
- 迁移账本 `schema_migrations` 是否已有 `011` 记录；
- 既有 Outbox、外部映射与表权限信息。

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
| SECTION 10 DUPLICATE / NULL PRECHECK | 隐患 `client_request_id`、`hazard_versions(hazard_id, version)` 重复与孤儿行、Outbox 唯一键、用户手机号重复预检 |
| SECTION 11 ROW COUNTS | 核心业务表逐表状态与行数（含 `hazard_versions`、映射表） |
| SECTION 12 OUTBOX / EXTERNAL MAP STATUS BREAKDOWN | `pg_sync_outbox.status`、`external_record_map.sync_status` 分布；缺表或列缺失不报错、不中断 |
| SECTION 13 HAZARD_VERSIONS AUDIT STRUCTURE | `hazard_versions` 列/类型、主键/外键/唯一索引/普通索引、重复/孤儿/非数字版本统计及 011 重编号映射统计 |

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

在隔离 PostgreSQL 17.10（`127.0.0.1:55433`）完成四种场景复验，均 exit 0（详见 `verification/dba-extract-*.txt`）：

1. 旧表升级场景（`test_hse_fix06_acc01`，001–010 旧 Schema + 90 行重复 `version='1.0'`，执行 011 后）：输出 90 行、重复 0、重编号映射 65 行、外键/唯一索引/普通索引均存在。
2. 新建表场景（`test_hse_fix06_acc01_func`，缺失 `hazard_versions` 后由 011 新建）：输出 `EXISTS_EMPTY|0`，结构兼容、约束齐全。
3. 缺表场景（`test_hse_fix06_acc01_missing`）：输出 `TABLE_STATUS|hazard_versions|MISSING`、`HAZARD_VERSIONS|NEEDS_MIGRATION`，不中断其他盘点。
4. 结构不兼容场景（`test_hse_fix06_acc01_bad`，缺少 `changed_by` 列）：输出 `HV_SCHEMA_COMPAT|INCOMPATIBLE`，明确列出缺失列，不伪装成功。

**以上均为隔离环境验证，不代表生产数据库实际 Schema；生产结论必须以 DBA 回传的 `dba-readonly-extract-production.txt` 为准。当前生产库没有可用的只读连接入口，故 `PRODUCTION_SCHEMA_COMPATIBILITY=EXTERNAL_BLOCKED`，`PRODUCTION_MIGRATION=NOT_RUN`。**

## 6. 生产侧当前事实与责任人分工

- 腾讯云主机当前无 `psql/pg_dump`、无 PostgreSQL 进程/监听端口、无数据库连接凭据（见 FIX06 只读盘点日志），**本机无法直接取得生产结果**。
- 本地可完成：材料包维护、隔离环境验证、获得 DBA 输出后的候选与生产 Schema 差异比对、迁移风险评审和迁移方案编制。
- 必须由生产 DBA/具备生产只读入口的运维完成：执行本只读脚本、回传输出、确认生产版本、Schema、表结构、索引、约束、迁移账本、Outbox 与权限信息。
- 在取得生产输出并完成独立评审/审批前，不执行任何生产迁移、不修改生产库结构或数据。

## 7. 生产输出回传后的判定口径

- 若 `HAZARD_VERSIONS|MISSING`：生产需在执行迁移时应用 `011_r04_hazard_versions_audit.sql`（建表、索引、外键、唯一约束），迁移前仍需备份；`HAZARD_VERSIONS_SCHEMA` 在代码/隔离库层面为 PASS，但 `PRODUCTION_SCHEMA_COMPATIBILITY` 仍为 `EXTERNAL_BLOCKED` 直到取得生产回传并由 ChatGPT 独立验收。
- 若 `HV_SCHEMA_COMPAT|INCOMPATIBLE`：生产存在缺失列/类型不兼容，禁止直接执行 011 或应用新代码；需先形成独立修复方案并审批。
- 若 `HV_DATA` 显示 `duplicate_groups>0`：生产存在重复版本，011 会保留全部历史行并重编号、记录映射；需 DBA 确认可接受该处理后再审批迁移。
- 若 `HV_ORPHAN|orphan_rows>0`：011 会 fail-closed 中止，不会删除历史记录；需单独审批孤儿行处置方案。
- 若 `HV_CONSTRAINTS` 中任一为 `f`：说明生产尚未达到 011 后结构，需按迁移方案执行并验证，不可跳过。
