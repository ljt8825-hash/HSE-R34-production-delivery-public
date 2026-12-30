# DBA 一次性只读材料提取包

## 使用方式

在生产只读备库或只读账号执行（不要用写账号）：

- 需要权限：对 `public` 下目标表/系统目录的 `SELECT`（`pg_catalog`、`information_schema`）；不需要任何 DDL/DML 权限。
- 执行：`psql -X -v ON_ERROR_STOP=0 -f dba-readonly-extract.sql > dba-extract-production.txt 2>&1`
- 说明：脚本开头设置 `READ ONLY` 事务；不包含生产 DDL/INSERT/UPDATE/DELETE。个别表不存在/为空/无权限/结构不同会输出逐表状态，不中断整个盘点。

## 预期输出

- `TABLE_STATUS` / `LEDGER` 逐表输出 `MISSING`、`EXISTS_EMPTY`、`EXISTS_NONEMPTY|<count>` 或 `QUERY_FAILED|<sqlstate>|<message>`。
- catalog 段：schema、表、列、约束、索引、角色与权限摘要。
- 账本段：迁移账本表状态与记录。
- `PRECHECK` / `ROW_COUNT`：业务表关键字段非空/重复/总数快路径检查。

## 已提供的隔离验证样例（不是生产结果）

- `dba-extract-full-iso.txt`：完整 Schema
- `dba-extract-partial-missing.txt`：部分业务表缺失 + 受限角色权限失败
- `dba-extract-base-only-empty.txt`：仅基础表空库

## 回传要求

请回传完整输出文件与执行账号权限说明；收到后再与候选迁移账本、候选 Schema 指纹比对。当前生产权威核验状态：`EXTERNAL_BLOCKED`。
