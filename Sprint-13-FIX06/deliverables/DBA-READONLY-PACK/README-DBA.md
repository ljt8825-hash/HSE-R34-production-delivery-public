# DBA 只读提取包说明（HSE-Sprint-13-FIX06）

## 目的

一次性只读核验生产 PostgreSQL 的版本、Schema、表/列/约束/索引、角色权限、迁移账本与关键业务表规模。
本材料包不包含任何生产 DDL/DML/写操作，不输出口令或业务行明细。

## 执行方式（DBA 在有生产只读入口的运维机执行）

```bash
psql -h <生产PG主机> -p <端口> -U <只读账号> -d <生产库名> \
  -X -v ON_ERROR_STOP=1 -f dba-readonly-extract.sql \
  > dba-readonly-extract-production.txt 2>&1
echo "EXIT=$?"
```

- 脚本开头强制 `SET default_transaction_read_only = on;` 与 `BEGIN READ ONLY;`；
- 可选业务表使用 `to_regclass` + 动态 SQL 逐表探测，缺表/无权限/空表不会中断整个盘点；
- 请将完整输出文件原样回传，并告知执行时间、数据库名、只读账号名（不要提供口令）。

## 最小权限

- `CONNECT` 数据库；
- `USAGE` public schema；
- 目标业务表/迁移账本 `SELECT`；
- 读取 `information_schema`、`pg_catalog` 常规元数据；
- 不需要 `CREATE/ALTER/DROP/INSERT/UPDATE/DELETE`，不需要超级用户。

## 预期输出口径

- `TABLE_STATUS|<table>|MISSING`：表不存在；
- `TABLE_STATUS|<table>|EXISTS_EMPTY|<0>`：表存在但为空；
- `TABLE_STATUS|<table>|EXISTS_NONEMPTY|<count>`：表存在且非空；
- `TABLE_STATUS|<table>|QUERY_FAILED|<SQLSTATE>|<message>`：查询失败（如 42501 权限不足、列不兼容）；
- `LEDGER|...`：迁移账本逐表状态及元数据摘要。

## 本轮隔离验证结果

- `dba-extract-full-iso.txt`：完整 Schema（test_hse_fix06_dba_full），exit 0；
- `dba-extract-partial-missing.txt`：部分业务表缺失 + 只读角色仅授权部分表（test_hse_fix06_dba_partial，fix06_ro），exit 0，包含 MISSING/EXISTS_EMPTY/EXISTS_NONEMPTY/QUERY_FAILED 四类状态；
- `dba-extract-base-only-empty.txt`：仅基础空表（test_hse_fix06_dba_base），exit 0。

以上均为隔离 PostgreSQL 验证，不代表生产实际 Schema；生产结果需 DBA 回传后另行比对。
