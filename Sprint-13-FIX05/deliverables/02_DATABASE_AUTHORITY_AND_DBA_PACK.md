# 02 WP-B/WP-D 权威数据库与 DBA 只读材料包

## 状态

`DATABASE_AUTHORITY_STATUS = EXTERNAL_BLOCKED — NO PRODUCTION PG READ-ONLY ENTRY`

没有生产 PostgreSQL 只读连接与凭据，未假装完成生产 Schema 核验。已完成可交给 DBA 一次性运行的只读提取包，并在三种隔离 Schema 场景验证：

| 场景 | 库 | 结果 |
| --- | --- | --- |
| 完整 Schema | `test_hse_fix05_iso` | exit 0；`schema_migrations EXISTS_NONEMPTY|7`，核心表 EXISTS_NONEMPTY，PRECHECK hazards total=10 non_null=1 duplicate=0 |
| 部分业务表缺失 + 受限角色 `fix05_ro` | `test_hse_fix05_partial` | exit 0；同时出现 `EXISTS_NONEMPTY`、`EXISTS_EMPTY`、`QUERY_FAILED|42501|permission denied`、`MISSING`，不中断 |
| 仅基础表空库 | `test_hse_fix05_base` | exit 0；基础表 EXISTS_EMPTY，业务表与账本 MISSING；PRECHECK/ROW_COUNT 对空表输出 EXISTS_EMPTY |

输出证据：

- `DBA-READONLY-PACK/dba-readonly-extract.sql`
- `DBA-READONLY-PACK/dba-extract-full-iso.txt`
- `DBA-READONLY-PACK/dba-extract-partial-missing.txt`
- `DBA-READONLY-PACK/dba-extract-base-only-empty.txt`
- `evidence/dba-extract-*.txt`

## 提取包内容

脚本只使用 `SET TRANSACTION READ ONLY`、`SELECT` 与 `DO/EXECUTE` 查询，不含 CREATE/ALTER/INSERT/UPDATE/DELETE。输出分区：catalog、表/列/约束/索引、权限、迁移账本、业务表状态（含 OUTBOX/外部映射/用户/员工/组织/权限）、PRECHECK、ROW_COUNT。逐表区分：

- `MISSING`：表不存在
- `EXISTS_EMPTY`：表存在且 0 行
- `EXISTS_NONEMPTY|<count>`：表存在且有数据
- `QUERY_FAILED|<sqlstate>|<message>`：表存在但查询失败（权限/结构差异）

## 生产 DBA 仍需完成

1. 在生产只读备库或只读账号下执行 `dba-readonly-extract.sql`，回传完整 stdout 文件（不要只截取成功行）。
2. 运行 `deploy/fix04/db-schema-fingerprint.cjs` 与 `deploy/fix04/inventory-migrations.cjs` 生成生产 Schema 指纹和迁移账本差异（需生产只读连接参数）。
3. 根据输出核对迁移账本与候选迁移序列、重复/已回滚迁移、历史数据丢失或权限放大风险；在生产只读结果取得前，不执行生产迁移。

## 迁移与风险

本轮新增的数据库代码修复不改变业务表 DDL：移动端只强调用事务和 Outbox 原子提交；DBA SQL 仅改只读盘点逻辑。候选 `server/sql` 迁移脚本仍需在生产只读结果基础上按 DBA 审核结论逐项核对；未获批准不执行任何生产 DDL/DML。
