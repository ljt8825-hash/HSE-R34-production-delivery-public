# Sprint-10 忽略错误构造测试库：失败文件与根因（静态核对 + 隔离库实测）

> 口径：本文件只记录事实与定位；未用 `ON_ERROR_STOP=0` 忽略任何错误来宣称重建成功。
> 实测库：`test_hse_sprint11_authority` @ 127.0.0.1:55432（自建，test_ 前缀）；未连接 5432 / 生产 / 腾讯云。

## 1. 正式账本路径实测（fail-closed，不忽略错误）

- 命令：`node server/db/migrations/run-migrations.cjs --up`
- 环境：`DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint11_authority NODE_ENV=test`
- 结果：`exit_code=1`；PG 报错 `relation "public.users" does not exist`；001 事务回滚。
- 回滚后库状态：`tables=1`（仅 `public.schema_migrations` 账本表，由 LEDGER_DDL 建立），`ledger=0`（无任何版本登记）。
- 失败点（确切）：`server/db/migrations/001_r03_core_tables.sql`，其外键目标 `public.users(id)`、`public.employee(id)` 在空库不存在；BASE 身份表权威 DDL 未随仓库提供（见 search-evidence.md §2.1）。
- 其余正式迁移 005/006/007/008/009/010 未被执行（001 即阻断）。

## 2. 碎片 SQL 链（Sprint-10 实测重建所用）静态核对出的缺失对象引用

| 文件:行 | 语句 | 问题 | 空库预期报错 |
| --- | --- | --- | --- |
| `sql/unified_schema.sql:675-680` | `ALTER TABLE file_records ADD COLUMN ...`（6 列） | `file_records` 在本文件内从未 `CREATE TABLE`（本文件仅 17 张 CREATE TABLE：departments/vehicles/insurance_history/personnel/personnel_insurance/over_age_personnel/training_records/training_roster/hazards/accidents/accident_persons/grid_areas/grid_patrol_logs/risk_sources/sys_operation_log/import_logs/field_mapping_config） | `relation "file_records" does not exist` |
| `sql/unified_schema.sql:682-686` | `CREATE INDEX ... ON file_records(...)`（5 索引） | 同上，对象缺失 | `relation "file_records" does not exist` |
| `sql/unified_schema.sql:692` | `import_logs.file_record_id INTEGER REFERENCES file_records(id)` | 外键目标表缺失 | `relation "file_records" does not exist` |
| `sql/sprint10_violation_records_source_type.sql:8-12` | `ALTER TABLE public.violation_records ADD COLUMN source_type` + 索引 | 全仓 `sql/`、`server/sql/` 均无 `CREATE TABLE violation_records` | `relation "public.violation_records" does not exist` |
| `tools/import_schema.sql:13-25` | `ALTER TABLE file_records ADD COLUMN ...` + 索引 | 同 #1，`file_records` 前置缺失 | `relation "file_records" does not exist` |
| `tools/ningjin_hse_schema.sql:14-21` 及全文 | `CREATE DATABASE` / `USE` / 反引号 / `InnoDB` / `TINYINT` / `DATETIME` | MySQL 语法，PG17 不可执行 | 多处语法/类型报错 |

## 3. 与 Sprint-09 实测记录相互印证（公开仓库 SPRINT09-BASELINE-AND-SCHEMA-REPORT.md）

- `unified_schema.sql` 执行到 `personnel_insurance.employee_id` 失败。
- 导入 Schema 因库内未创建 `file_records` 失败；后续由其他文件补出同名表。
- `migrate_rbac.sql` 种子数据 `VALUES` 列数不一致失败。
- 隔离库实测仅 39 张 public 基表 / 559 列 / 183 索引，仍缺关键业务表/列；报告结论 `EXTERNAL_BLOCKED`。

## 4. 碎片链的结构性问题（根因）

1. **无权威基线与确定顺序**：15 个 `sql/*.sql` + 132 个 `server/sql/*.sql` + 2 个 pending-approval + 3 个 tools/scripts 历史 SQL 均未进入 `schema_migrations` 账本；彼此前后向引用、补表顺序依赖历史执行路径，空库不可复现。
2. **BASE 身份表外置**：业务表/外键依赖 `users/employee`，但该 DDL 不随仓库交付，空库无从建立。
3. **历史 MySQL 残留**：`tools/ningjin_hse_schema.sql` 为 MySQL 建表脚本，未转换为 PG 方言。
4. **错误被 `ON_ERROR_STOP=0` 吞掉**：Sprint-10 测试库在错误被忽略的情况下得到 88 表/1644 列/519 索引的隔离 Schema，其清单指纹是“残缺重建结果”，不能作为权威 Schema 基线。

## 5. 无错误重建路径：结论与确切失败点

- **目标**：在空库上以 fail-closed（`ON_ERROR_STOP=1` / 逐版本事务回滚）方式可复现重建。
- **现状**：做不到。
- **第一道阻断（正式账本）**：`001_r03_core_tables.sql` 缺 BASE `users/employee`（实测 exit_code=1）。
- **第二道阻断（碎片链）**：`file_records`、`violation_records` 等被 ALTER/外键引用但未在本链内建表；MySQL 脚本不可执行；RBAC 种子列数不匹配。
- **修复前置条件（不在本工作线内自行补造）**：
  1. 由 DBA/双底座提供 BASE `users/employee` 权威 DDL（含 `id` 类型、主键/唯一约束、非空/生成策略、权限、RLS）并冻结指纹；
  2. 提供覆盖 88 张基础表的权威完整 PG DDL 与确定执行顺序，纳入 `schema_migrations` 账本（版本号 + 文件 SHA256 + 回滚）；
  3. 清理/转换 MySQL 残留脚本，补齐 `file_records`、`violation_records` 等被引用对象的建表定义或调整引用；
  4. 修复 `migrate_rbac.sql` 种子 `VALUES` 列数不匹配；
  5. 取得上述权威基线后，再在隔离库以 fail-closed 方式重建并出指纹，与权威清单逐表/列/约束/索引对照。
