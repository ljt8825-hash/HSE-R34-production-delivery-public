# 04 腾讯云只读盘点、生产数据库权威状态与 DBA 材料包

## 1. 腾讯云只读盘点（2026-12-30，只读命令）

日志：`logs/cloud-inventory-fix06.log`、`logs/cloud-pg-entry-check.log`

- 主机：`VM-0-17-ubuntu`，Ubuntu 22.04.5 LTS，内核 5.15.0-181-generic。
- 磁盘：`/` 约 59G，总使用约 6.8G，可用约 50G（13%）。
- 运行环境：`/usr/bin/node` v20.20.2；独立 Node 22 位于 `/opt/hse-node22/bin/node` v22.23.2（由 FIX05 安装，未替换系统 Node）。
- 正式服务：`nginx` active/enabled；`h5-mobile` active/enabled（`/usr/bin/node /opt/h5-mobile/node/server.mjs`，pid 995838）；`hse-readonly-api` active/enabled（`/usr/bin/node /opt/hse-readonly-api/server.js`，监听 127.0.0.1:8790）。
- 监听端口：22、80、443、127.0.0.1:8787、127.0.0.1:8790；8791 未被占用；无 5432/3306/6379 监听。
- 无 `hse-candidate.service` 单元文件；`/opt/hse-candidate/releases/` 下现有 FIX05 隔离 release 及本轮 FIX06 烟测 release `fix06-fd516a5`，未接管 systemd/Nginx。

## 2. 生产 PostgreSQL 只读入口核查

只读核查结果（`logs/cloud-pg-entry-check.log`）：

- 未发现腾讯云本机 PostgreSQL 进程、PostgreSQL/MySQL 软件包或 5432/3306 监听。
- 未发现 psql/pg_dump/docker 命令。
- `/opt` 与 `/etc` 下未发现生产 PG 环境文件；`/etc/h5-mobile/h5-mobile.env` 仅含飞书/会话/微信配置键，无数据库连接键。
- `/etc/hse-candidate.env` 不存在；系统仅有两个业务单元 `h5-mobile.service`、`hse-readonly-api.service`，均不连接 PG。

结论：**当前腾讯云服务器不存在可用的生产 PostgreSQL 只读连接入口或凭据**。因此本轮不能取得生产库实时 Schema/迁移账本/表规模证据，也不将隔离 PG 结果冒充生产核验。

`DATABASE_AUTHORITY_STATUS=EXTERNAL_BLOCKED`（DBA 只读材料包已准备完毕，待生产 DBA 以只读账号一次性执行并回传输出）。

## 3. 候选库隔离 Schema 指纹与迁移盘点（非生产）

- `evidence/candidate-schema-fingerprint.json`：隔离库 `test_hse_fix06_iso`，`schemaFingerprint=f445fe1c870901b1a3ff72536ded926392f75bb0988ad28e75f0b592cd913426`，`tableCount=181`、`columnCount=3166`、`ledgerTableCount=1`，事务只读 `on`。
- `evidence/candidate-migration-inventory.json`：187 个候选迁移/SQL 文件（core_migration 16、pending_approval 13、legacy_sql_or_doc 157、other 1）；64 个文件含危险 DDL/DML 标记。该清单用于生产 DBA 对照，不代表已执行任何生产迁移。

## 4. DBA 只读材料包与三 Schema 验证

交付目录：`deliverables/DBA-READONLY-PACK/`

- `dba-readonly-extract.sql`：单文件只读提取 SQL，强制 `default_transaction_read_only=on` + `BEGIN READ ONLY`；可选表逐表用 `to_regclass` 与动态 SQL 探测；不包含生产 DDL/DML/写操作；不输出口令或行明细（迁移账本仅输出元数据/摘要口径）。
- `README-DBA.md`：DBA 执行命令、所需权限与预期输出说明。
- 三场景验证输出：
  - `dba-extract-full-fix06.txt`：完整隔离 Schema `test_hse_fix06_dba_full`，exit 0。
  - `dba-extract-partial-fix06.txt`：部分业务表缺失且只读角色仅授权部分表（`fix06_ro`），exit 0；输出同时包含 `EXISTS_NONEMPTY`、`EXISTS_EMPTY`、`QUERY_FAILED|42501`、`MISSING`。
  - `dba-extract-base-fix06.txt`：仅基础空表 `test_hse_fix06_dba_base`，exit 0；基础表 `EXISTS_EMPTY`，业务表 `MISSING`，不中断。

退出码文件：`logs/dba-full.exit`、`logs/dba-partial.exit`、`logs/dba-base.exit`（均为 0）。

## 5. 生产库仍需 DBA 一次性输出的事项

1. 生产 PostgreSQL 版本、`current_database()/current_user`、只读会话状态；
2. public 表/列/约束/索引/序列/视图/函数/触发器目录；
3. 角色表权限与成员关系（不含密码哈希）；
4. 迁移账本（`schema_migrations`/`migration_ledger`/`r04_legacy_migration_ledger`/`dual_deploy_audit` 等）逐表存在性/空/行摘要；
5. 核心业务表行数区间与 Outbox/外部映射表盘点；
6. 候选迁移与生产 Schema 差异评审、备份恢复方案批准后另行审批执行迁移。

## 6. DBA 所需最小权限

- 数据库 `CONNECT`、schema `public` `USAGE`；
- 对目标业务表及迁移账本的 `SELECT`；
-读取 `information_schema`、`pg_catalog`（角色目录查询仅需常规元数据可见性）；
- 不需要、也不应授予 `CREATE/ALTER/DROP/INSERT/UPDATE/DELETE` 或超级用户。
