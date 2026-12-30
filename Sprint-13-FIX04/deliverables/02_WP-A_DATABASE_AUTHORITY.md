# 02 WP-A 数据库权威核验与 DBA 一次性提取包

> 状态：**`DATABASE_AUTHORITY_PASS=EXTERNAL_BLOCKED`**。  
> 本机仅对隔离 PostgreSQL 17.10（`test_hse_fix04_iso`）执行只读自测；**没有连接腾讯云生产 PostgreSQL**，没有生产 DDL/DML，也不宣称生产 Schema 已核验通过。

## 1. 候选迁移/DDL 盘点

工具：`deploy/fix04/inventory-migrations.cjs`（只读静态扫描，输出 `evidence/migration-inventory.json`）。

- 扫描范围：`server/db/migrations`、`server/sql`（含 `pending-approval`）、`deploy/fix04` 中 SQL；
- 共 **187** 个文件：`core_migration=16`（含 9 个正向 SQL、7 个 rollback SQL 与 schema-contract/runner）、`legacy_sql_or_doc=157`、`pending_approval=13`（8 个 SQL/MD + 5 个 rollback SQL）、`other=1`；
- 带风险标记（DROP/TRUNCATE/DELETE/UPDATE/GRANT/REVOKE/ALTER 等）文件 **64** 个；全部列出在 JSON `summary.dangerousFlagFiles`，需要 DBA/项目负责人按用途逐项确认，不能被静态清单等同于已执行或已审批；
- 核心迁移（`server/db/migrations`）：
  - `001_r03_core_tables.sql`（基础双底座/身份/附件/Outbox 核心表，含 `pg_sync_outbox` / `external_record_map` / `wechat_user_bindings` / `biz_attachments` 等；空库不可只跑后续迁移，必须按依赖顺序且经 DBA 确认）；
  - `005_r04_t0b_pkg4_attachment_gc.sql`、`006_r04_dual_deploy_audit_table.sql`、`007_r04_legacy_migration_ledger.sql`、`008_r04_legacy_batch_partial_status.sql`、`009_r04_legacy_batch_status_width.sql`、`010_r04_mobile_v1_operations.sql`；每个正向文件均有 `rollback/*_down.sql`。
- `pending-approval`（8 个 SQL/MD）：`20261201_accident_closure_schema`、`20261204_hazard_inspection_link`、`20261229_accident_aux_tables`、`20261229_sprint12_schema_drift`、`20261229_sprint12_schema_drift_02_assessment_tables`、`20261229_sprint13_assessment_deduction_dedup`、`20261230_fix01_assessment_event_compensation` 及前置说明文档；均标记为待审批/需 DBA 确认，未执行。
- 本轮 FIX04 **无新增 DDL**：`mobileV1OpsService` 复用既有 `hazards`、`pg_sync_outbox`、`external_record_map`、`sys_operation_log` 等表；`aggregate_type='hazard'`/`event_type='upsert'` 已在 001 约束枚举内。

### 迁移逐条核验矩阵（当前可证范围）

| 对象/迁移 | 隔离库(169/176 表) 自测 | 生产状态 | 结论 |
|---|---|---|---|
| 001 核心表 + 005/006/007/008/009/010 | 已在隔离 PG17 执行且迁移账本可读 | 无法只读连接生产库 | 需 DBA 按 `dba-readonly-extract.sql` 输出对照；`待 DBA 确认` |
| FIX04 手机端隐患 Outbox（无 DDL） | 隔离库 21/21 联调通过，rev1..4 生成 | 依赖生产既有 `pg_sync_outbox` 唯一约束/列 | `需 DBA 确认生产结构兼容` |
| `pending-approval` 8 项 | 未在生产/未在隔离自动执行 | 待审批 | `尚未执行 / 需 DBA 确认 / 数据风险需评估` |
| rollback SQL | 静态存在、内容风险需人工复核 | 不执行 | `存在数据丢失风险，必须 DBA 审核` |
| 幂等唯一索引/重复数据 | 隔离库无重复（Outbox rev 唯一键 0 重复） | 未知 | `需 DBA 在生产执行只读重复预检` |

## 2. Schema 指纹工具（只读）

`deploy/fix04/db-schema-fingerprint.cjs`：

- 连接后执行 `SET default_transaction_read_only = on` 和 `BEGIN READ ONLY`；
- 只查 `information_schema` / `pg_catalog` / 只读 SELECT，不包含任何 DDL/DML；
- 输出 `schemaFingerprint`（规范化 JSON 的 SHA256）、表/列/约束/索引/序列/视图/函数/触发器/角色表权限，以及 `schema_migrations / migration_ledger / r04_legacy_migration_ledger / dual_deploy_audit` 只读结构摘要与行哈希；不采集业务行明文（仅账本表整行哈希），不包含口令或令牌；
- 自测：对隔离库 `test_hse_fix04_iso` 执行 exit 0，`schemaFingerprint=29f9458314408a32842fdcf668040c236174df75359bb3af47bdbcfc84dcf5de`（176 表、3087 列、1 个账本表，PG17.10）；输出 `evidence/schema-fingerprint-test_hse_fix04_iso.json`。该值仅为**隔离自测结果**，不代表生产指纹。

## 3. DBA 一次性只读材料提取包

文件：`deploy/fix04/dba-readonly-extract.sql`（psql 可直接执行，兼容只读账号；已在隔离库 exit 0 自测，输出样本 `evidence/dba-readonly-extract.test-output.txt`）。

执行命令（由 DBA 在只读账号环境运行）：

```bash
psql -h <host> -p <port> -U <readonly_user> -d <db> -X -v ON_ERROR_STOP=1 \
  -f deploy/fix04/dba-readonly-extract.sql > dba-readonly-extract.txt
```

提取内容（11 个分区）：身份/版本与 `default_transaction_read_only`；public 表；列定义；约束；索引；序列/视图/函数/触发器；表权限；角色与成员关系（不含密码哈希）；迁移账本表存在性及 `schema_migrations` / `r04_legacy_migration_ledger` / `dual_deploy_audit` 内容（存在才导出）；核心基线对象存在性；重复/NULL 预检（hazards client_request_id、Outbox (aggregate_type,aggregate_id,sync_revision)、users.phone 重复）；核心表行数。

### 责任人与验收标准（一次性请求）

| 项 | 内容 |
|---|---|
| 请求对象 | 具备腾讯云生产 PG 只读权限的 DBA/项目运维（本项目无现成只读通道） |
| 需交付文件 | `dba-readonly-extract.txt`（上述 SQL 完整输出） + 用只读连接运行 `db-schema-fingerprint.cjs` 得到的 `prod-schema-fingerprint.json`（只读输出，MD5/SHA256 校验） |
| 禁止事项 | 不修改 Schema、不写数据、不新建/删除对象、不导出业务行明细、不提供生产口令 |
| 验收标准 | ① 输出含全部 11 分区且 `COMMIT`/`=== DONE (READ-ONLY) ===`；② `schemaFingerprint` 可复算一致；③ 明确列出 001/005-010 与 8 项待审批迁移在生产是否存在/已执行；④ 重复预检为 0 或列出具体重复；⑤ 角色权限无异常扩大；⑥ 输出经哈希记录纳入项目证据 |
| 完成判定 | 只有收到上述生产只读输出并由 ChatGPT 审核后，才能把 `DATABASE_AUTHORITY_PASS` 从 `EXTERNAL_BLOCKED` 改为 `PASS`；当前仍为 `EXTERNAL_BLOCKED` |

## 4. 数据风险禁令

- 禁止在没有生产只读输出/回滚方案前执行任何生产迁移；
- 禁止把隔离库 schema/指纹/表数当作生产权威证明；
- 禁止用 `pending-approval` SQL 直接更新生产数据或覆盖字段；
- 任何 `DROP/TRUNCATE/DELETE/ALTER/GRANT` 迁移必须先经 DBA 与 ChatGPT 逐条审核。