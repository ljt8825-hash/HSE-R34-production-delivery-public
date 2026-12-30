# 04 WP-C 数据库权威与迁移门禁

## 1. 当前状态：`DATABASE_AUTHORITY_STATUS = BLOCKED`

- 本轮无法取得腾讯云正式 PostgreSQL 只读访问：腾讯云主机只读盘点未发现本机 PostgreSQL 服务/监听 5432、无 psql 客户端，亦无已部署的 HSE 候选服务；生产 PG 真实地址与访问凭据不在执行环境，不得擅自探测或写入。
- 本机 PostgreSQL 17 隔离库上的 Schema/迁移验证仅证明候选迁移逻辑与本轮代码依赖，不构成生产权威 Schema 证明。
- 未执行任何生产 DDL、DML、迁移或备份恢复；未连接生产库。

## 2. 隔离库已核验（仅参考）

- PostgreSQL 版本、列与约束清单：`evidence/postgresql-version.txt`、`evidence/isolated-schema-columns.csv`、`evidence/isolated-schema-constraints.txt`。
- 隔离库 169 张 public 表（与 FIX02 同基线模板）；备份恢复逐表 count+md5 169/169 一致。
- FIX03 代码只依赖已存在的 `pg_sync_outbox`、`external_record_map`、`hazards` 既有列/约束，**不新增 DDL**。隔离库已验证 `aggregate_type='hazard'`、`event_type='upsert'|'void'`、`sync_revision` 递增及 `external_record_map` 唯一约束可工作。

## 3. 迁移核验矩阵（对候选迁移逐条对照权威 Schema）

> 权威生产 Schema 未取得，以下“生产状态”均不得视为已确认；分项采用任务要求标注。

| 迁移/结构 | 候选用途 | 隔离库结果 | 生产权威库状态 | 风险 / 要求 |
|---|---|---|---|---|
| FIX03 无新 DDL；使用既有 `pg_sync_outbox` / `external_record_map` / `hazards` | 隐患事务 Outbox、Worker 幂等 | 已存在且兼容；真实 PG 集成 PASS | **无法验证** → 需 DBA 确认表、列、约束、唯一索引完全一致 | 若生产缺表/约束/索引或约束枚举不同，FIX03 代码会在首个隐患写入失败；必须先 DBA 核对，禁止直接迁移 |
| `server/sql/001_r03_core_tables.sql`（R03 核心表） | 空库 bootstrap 基础核心表 | 依赖 BASE `users`/`employee` 等，空库不可单独执行；仅隔离模板库已有结构 | **需要 DBA 确认** / 需要补充 DDL 编排 | 不得把 001 单独当作空库初始化脚本；需权威 BASE DDL 后按依赖顺序执行 |
| `server/sql/pending-approval/20261229_sprint12_schema_drift.sql` | Sprint12 Schema 漂移补丁 | FIX02 隔离往返通过；FIX03 未改 | **需要 DBA 确认**（是否已执行、是否兼容、是否有数据风险） | 执行前备份；检查重复数据再建唯一约束 |
| `server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql` | 评估表 | FIX02 隔离库已有；本轮首批不依赖自动考核 | **需要 DBA 确认**；非首批上线前提（可暂缓） | 自动考核后置，P1 |
| `server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql` | 扣分去重 | 隔离库存在；自动考核暂缓 | **需要 DBA 确认**；可暂缓 | 需检查重复扣分数据；非首批 |
| `server/sql/pending-approval/20261230_fix01_assessment_event_compensation.sql` | 考核事件补偿 | 隔离库存在；自动考核暂缓 | **需要 DBA 确认**；可暂缓 | 非首批 |
| 迁移账本（表名待权威库确认） | 已执行版本、时间、校验和 | 隔离库有表但非权威账本 | **无法验证** | DBA 一次性提供迁移表清单/内容/校验和；禁止执行者自建或改写账本 |
| 基础身份/员工/组织/角色/数据范围表（users、employee 等） | 登录、身份绑定、权限与数据范围 | 隔离模板库存在，但非权威 DDL | **无法验证** | 必须提供权威 DDL/列/索引/角色权限；否则生产登录与越权风险不可判定 |
| 事故/隐患/三违业务表及审计表 | 业务持久化、审计链 | 隔离库列/约束可支持本轮回放 | **无法验证** | DBA 核对正式表与候选一致；`sys_operation_log` 写入权限/保留策略确认 |
| 附件元数据/COS 对象关联结构 | 附件持久化 | 隔离库存在；本轮未做 COS 真实验证 | **无法验证** / 运维核验 | 生产 COS 私有桶与回调/权限另列运维核验 |
| 唯一索引建立前重复数据检查 | 防止迁移失败/约束失效 | 隔离库无重复 | **无法验证** | DBA 必须只读执行重复计数 SQL；有重复需先形成清理方案审批 |

## 4. DBA 一次性交付请求（只读，不执行写入/DDL）

**责任人**：腾讯云数据库负责人 / DBA（由用户一次性转交）。**执行者**：DBA 在只读会话或只读副本执行。**禁止**：任何 INSERT/UPDATE/DELETE/CREATE/ALTER/DROP、导出业务数据行、导出凭据。

请一次性返回以下文件（UTF-8，附 SHA256 与生成时间、数据库名/实例只读别名，勿含连接串/口令）：

1. `schema_columns.csv`
```sql
SELECT table_name, ordinal_position, column_name, data_type, udt_name,
       character_maximum_length, numeric_precision, numeric_scale,
       is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public'
ORDER BY table_name, ordinal_position;
```
2. `schema_constraints.csv`
```sql
SELECT c.conrelid::regclass AS table_name, c.conname, c.contype,
       pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
JOIN pg_namespace n ON n.oid=c.connamespace
WHERE n.nspname='public'
ORDER BY 1,2;
```
3. `schema_indexes.csv`
```sql
SELECT tablename, indexname, indexdef
FROM pg_indexes WHERE schemaname='public' ORDER BY tablename, indexname;
```
4. `schema_fingerprint.txt`：`pg_dump --schema-only --no-owner --no-privileges` 输出文件及其 SHA256；以及 `SELECT version();`。
5. `migration_ledger.csv`：列出 public 下名称含 `migration`/`schema_migrations`/`ledger` 的表名，并只读导出其版本号/名称/校验和/执行时间列（若不存在请明确写 `NO_MIGRATION_LEDGER_TABLE`）。
6. `required_object_check.csv`：确认下列对象存在且约束定义：
```sql
SELECT to_regclass('public.pg_sync_outbox') AS outbox,
       to_regclass('public.external_record_map') AS map_tbl,
       to_regclass('public.sys_operation_log') AS audit_tbl,
       to_regclass('public.hazards') AS hazards,
       to_regclass('public.accidents') AS accidents,
       to_regclass('public.violation_records') AS violations;
-- 列存在性
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN ('pg_sync_outbox','external_record_map','hazards',
                     'accidents','accident_investigations','accident_rectifications',
                     'violation_records','sys_operation_log','users','employee')
ORDER BY table_name, ordinal_position;
```
7. `duplicate_precheck.csv`：针对 `external_record_map` 的业务唯一键与飞书记录唯一键、`hazards(id)` 等做只读重复计数（GROUP BY HAVING COUNT(*)>1 LIMIT 50），以及 `pg_sync_outbox` 按 `aggregate_type, aggregate_id, sync_revision` 重复计数；仅返回重复键与计数，不返回业务明细。
8. `privileges.csv`
```sql
SELECT current_user, current_database(), current_schema();
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee=current_user
ORDER BY table_name, privilege_type;
```
9. `row_counts.csv`：仅关键表 `count(*)`（hazards、accidents、violation_records、pg_sync_outbox、external_record_map、sys_operation_log、users），用于迁移前基线，不导出数据内容。
10. `data_quality_precheck.csv`：对候选待执行迁移所依赖的唯一键/非空列做只读 NULL/重复计数（SQL 由候选迁移逐条提供，DBA 执行后回传）。

**验收标准**：
- 文件齐全、每文件 SHA256 可校验、时间戳与数据库只读别名一致；
- 能逐项判定 FIX03 依赖对象为“已存在且兼容 / 尚未执行 / 需要补充 DDL / 需要 DBA 确认 / 存在数据风险”；
- 任何冲突或数据风险必须列明表、对象、冲突键/计数和候选迁移文件名，不接受仅“数据库正常”口头结论；
- 本请求不授权任何写入或迁移执行，迁移执行需 ChatGPT 审核后另行授权。