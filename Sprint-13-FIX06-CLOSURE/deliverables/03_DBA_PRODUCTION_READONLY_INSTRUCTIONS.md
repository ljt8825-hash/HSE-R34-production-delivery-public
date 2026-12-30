# 03 生产 PostgreSQL 权威核验与 DBA 只读材料包复核

## 1. 结论

- `PRODUCTION_DB_AUTHORITY=EXTERNAL_BLOCKED`
- 腾讯云没有可用的生产 PostgreSQL 只读入口/连接凭据（FIX06 只读盘点事实：无 PostgreSQL 进程、无 5432 监听、无 psql/pg_dump/docker、无 `/etc` 或 `/opt` 生产 PG 环境文件；`/etc/h5-mobile/h5-mobile.env` 仅有飞书/会话/微信键；`/etc/hse-candidate.env` 不存在）。本轮没有生产只读入口，因此无法取得生产实时版本、Schema、账本、Outbox 与权限输出。
- 不把隔离 PostgreSQL 17.10 结果冒充生产 Schema。已准备并复核可直接交给 DBA 的一次性只读材料包：`deliverables/DBA-READONLY-PACK/`。

## 2. 材料包复核结果

复核对象：FIX05/FIX06 原 `dba-readonly-extract.sql`（`Sprint-13-FIX06/deliverables/DBA-READONLY-PACK/`）。
本轮在其基础上输出**收口版** `dba-readonly-extract.sql`（位于本包 `deliverables/DBA-READONLY-PACK/`），仅追加只读 Section 12，不改写只读事务与既有查询约束。

### 2.1 只读事务有效性

| 检查项 | 结果 | 证据 |
|---|---|---|
| 强制会话只读 | `SET default_transaction_read_only = on;` | SQL 第 18 行附近 |
| 开启只读事务 | `BEGIN READ ONLY;` | SQL 第 19 行附近 |
| 仅 SELECT / 只读 \copy TO STDOUT / DO 内 SELECT | 是 | 全文检查；10 处 `\copy (SELECT ...) TO STDOUT` |
| 写操作关键字静态扫描 | 0 处 `INSERT/UPDATE/DELETE/CREATE/ALTER/DROP/TRUNCATE/GRANT/REVOKE/MERGE/VACUUM/REINDEX/CLUSTER/LOCK` | `evidence/dba-readonly-static-scan.txt` |
| 不输出口令哈希/业务明细 | 是；角色查询仅 `pg_roles` 非密码列，表段输出元数据/行数/聚合；脚本不查询 `pg_authid` | SQL 全文 |
| 可选表缺失/无权限不中断 | `to_regclass` + 动态 SQL + `EXCEPTION WHEN OTHERS`，输出逐表状态 | Section 08/09B/10/11/12 |

### 2.2 完整性检查（按任务要求）

| 要求取得的信息 | 对应输出 | 状态 |
|---|---|---|
| 生产版本/库/账号 | Section 00 `current_database()/current_user/version()/default_transaction_read_only` | 已覆盖 |
| Schema 与表结构 | Section 01 表清单、02 列信息 | 已覆盖 |
| 索引 | Section 04 | 已覆盖 |
| 约束 | Section 03 | 已覆盖 |
| 迁移账本 | Section 08（4 个候选账本表逐表状态 + 行 JSON） | 已覆盖 |
| 核心对象存在性 | Section 09 | 已覆盖 |
| 表存在/空/非空/查询失败 | Section 09B | 已覆盖 |
| 隐患 client_request_id / Outbox 唯一键 / users.phone 预检 | Section 10 | 已覆盖 |
| 行数 | Section 11（7 张核心表） | 已覆盖 |
| Outbox 盘点 | Section 02/03/04/09B/10/11 + **新增 Section 12 `status` 分布** | 已覆盖（收口版增强） |
| 外部映射表盘点 | Section 09B/11 + **新增 Section 12 `external_record_map.sync_status` 分布** | 已覆盖（收口版增强） |
| 权限信息 | Section 06 表授权、07 角色成员关系（sanitized） | 已覆盖 |
| 额外对象 | Section 05A 序列、05B 视图、05C 函数、05D 触发器 | 已覆盖 |

收口版新增的 Section 12 设计：先判断表存在，再判断 `status`/`sync_status` 列是否存在；缺表输出 `MISSING`，缺列输出 `COLUMN_MISSING`，权限/查询异常输出 `QUERY_FAILED`，不中断整份报告。

## 3. 隔离 PostgreSQL 三场景复验

环境：本地隔离 PostgreSQL 17.10 `127.0.0.1:55433`（非生产）。脚本：`deliverables/DBA-READONLY-PACK/dba-readonly-extract.sql`。输出：`deliverables/DBA-READONLY-PACK/verification/`，原始日志与退出码：`logs/dba-closure-*`。

| 场景 | 隔离库/角色 | 退出码 | 关键结果 |
|---|---|---:|---|
| 完整 Schema | `test_hse_fix06_dba_full` / `fix06_closure_ro`（仅 CONNECT/USAGE/SELECT） | 0 | `schema_migrations EXISTS_NONEMPTY|7`；核心表状态齐全；`OUTBOX_STATUS pending=64, done=12`；`MAP_STATUS synced=6` |
| 部分业务表缺失 + 仅部分授权 | `test_hse_fix06_dba_partial` / `fix06_ro`（仅部分表 SELECT） | 0 | 同轮同时出现 `QUERY_FAILED|42501`（employee/employee_assignment/hse_org_unit）、`EXISTS_EMPTY|0`（hazards）、`EXISTS_NONEMPTY`（users/accidents）、`MISSING`（outbox 等）；不中断 |
| 仅基础表空库 | `test_hse_fix06_dba_base` / `fix06_closure_ro` | 0 | 基础表 `EXISTS_EMPTY|0`，业务表及 Outbox `MISSING`；不中断 |

静态扫描结果：`NO_WRITE_KEYWORDS_FOUND`（见 `evidence/dba-readonly-static-scan.txt`）。

## 4. 生产 DBA 执行说明

完整可执行说明见 `deliverables/DBA-READONLY-PACK/README-DBA-PRODUCTION.md`，核心如下：

- 执行命令：`psql -h <host> -p <port> -U <只读账号> -d <db> -X -v ON_ERROR_STOP=1 -f dba-readonly-extract.sql > dba-readonly-extract-production.txt 2>&1`，回传输出原文、退出码、执行时间、库名、只读账号名（不传口令）。
- 最小权限：仅 `CONNECT`、`USAGE on schema public`、目标表 `SELECT` 与常规 `pg_catalog/information_schema` 读取；不需要超级用户或任何写/DDL 权限。
- 输出判读：区分 `MISSING` / `EXISTS_EMPTY` / `EXISTS_NONEMPTY` / `QUERY_FAILED (SQLSTATE)` / `COLUMN_MISSING`；不将隔离结果当生产结果。
- 本任务禁止：执行生产迁移、修改生产结构/数据、输出或回传密码/Token/私钥。

## 5. 后续比对与风险

收到生产输出后，按以下顺序执行（需独立评审/审批）：
1. 将生产表/列/约束/索引与候选隔离 Schema 指纹（FIX06：`f445fe1c870901b1a3ff72536ded926392f75bb0988ad28e75f0b592cd913426`，181 表/3166 列/1 账本表，仅作候选参考）比对差异；
2. 核对迁移账本与候选迁移清单，识别未执行迁移/手工变更/结构漂移；
3. 核对 Outbox/外部映射状态、唯一约束与索引是否支持幂等和并发；
4. 输出迁移风险清单与备份恢复演练方案，另行审批；未获批准不执行迁移。
