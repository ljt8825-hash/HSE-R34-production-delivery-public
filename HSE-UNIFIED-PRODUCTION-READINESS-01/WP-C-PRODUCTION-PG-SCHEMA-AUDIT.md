# WP-C：生产 PostgreSQL Schema 与兼容性审计

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 审计时间：2026-12-31（UTC+8）
- 只读 SQL：`WP-C-READONLY-SQL.sql`
- 相关方案：`WP-C-MIGRATION-AND-ROLLBACK-PLAN.md`

## 1. 结论先行（不得把本地测试冒充生产结论）

```
PRODUCTION_SCHEMA_COMPATIBILITY = EXTERNAL_BLOCKED
PRODUCTION_MIGRATION = NOT_EXECUTED / BLOCKED
PRODUCTION_DEPLOYMENT = NOT_PERFORMED
```

**本轮没有获得可用的生产 PostgreSQL 只读连接，因此没有读取任何生产 PostgreSQL 版本、Schema、表、索引、约束或历史数据；不能给出“生产兼容/不兼容”的实测结论，也不能批准在生产执行 011 迁移。**

这不是“生产库检查通过”，也不是“生产库不存在即可跳过”：生产服务器当前确实没有发现本机 PostgreSQL；如果正式业务数据实际保存在外部托管 PostgreSQL，则需要项目所有者提供只读入口；如果确认没有生产 PG，则必须先完成统一架构部署与初始化方案审批。两条路径都需要项目所有者授权。

## 2. 已核实的生产环境事实（VERIFIED，来自 WP-B 只读盘点）

| 核查项 | 实测结果 |
|---|---|
| 生产主机 `psql` | NOT_FOUND |
| 生产主机 `postgres` 进程 | 未发现 |
| 生产主机 `pg_dump` | NOT_FOUND |
| 生产主机 `5432` 监听 | 未监听（`ss` 仅 22/53/80/443/8787/8790 及 IPv6 对应端口） |
| 生产运行服务 | `h5-mobile.service`：旧 H5 Node 进程；`hse-readonly-api.service`：8790 只读代码 API；无 HSE Express 业务进程 |
| 旧 H5 存储后端 | `/__health` 返回 `"backend":"feishu"` |
| 旧 Worker 代码关键词 | `postgres` 0、`DATABASE_URL` 0、`DB_HOST` 0、`outbox` 0、`pg_sync_outbox` 0、`/api/mobile/v1` 0；飞书写调用大量存在 |
| 运行代码版本 | `/opt/hse-readonly` 为旧只读镜像 `33c820a2...`（2026-12-05），不等于运行中的生产业务 |
| 候选暂存目录 | `/opt/hse-candidate/releases/fix06-fd516a5` 等迁移目录只到 `010_r04_mobile_v1_operations.sql`，不含 `011_r04_hazard_versions_audit.sql` |
| `/etc/h5-mobile/h5-mobile.env` | `root:www-data 0640`，`ubuntu` 不可读；未读取/未输出内容，无法确认是否存在隐藏的数据库连接键 |

### 关于本机配置文件

本地 `G:\hse-dashboard\.env.production.local` 中 `DB_HOST` 为 `localhost`、端口 `5432`，属于**本机数据库配置**，不是腾讯云生产数据库连接；本轮未将其当作生产环境，也未把任何本机环境变量值写入交付物。其他 `JWT_*`/`DB_*` 只确认键名存在，不输出值。

## 3. 为什么生产 Schema 审计为 EXTERNAL_BLOCKED

要完成生产兼容性审计，至少需要一个真实的生产 PostgreSQL 目标与只读凭据；当前：

1. 生产主机没有本机 PostgreSQL 服务、客户端和 5432 监听；
2. 旧 H5 Worker 代码没有 PostgreSQL/Outbox 连接痕迹；
3. 未提供外部生产 PostgreSQL 的 host、port、database、只读账号或网络白名单；
4. `/etc/h5-mobile/h5-mobile.env` 对当前只读登录用户不可读，不能确认其是否包含隐藏的 DB 配置键。

因此，**生产 PostgreSQL 版本、schema、迁移历史、011 对象、历史孤儿/重复版本数据、锁表风险均为 `UNKNOWN / NOT_VERIFIED`**。本机隔离 PostgreSQL 17 上的历史测试只能证明候选代码/迁移在隔离库的可执行性，不能替代生产 Schema 结论。

## 4. 需要项目所有者提供的最小权限与入口

建议由 DBA/项目所有者在受控运维出口提供：

- 独立只读角色（例如 `hse_readonly_precheck`），**禁止** `superuser`、`pg_write_all_data`、写权限；
- 数据库 `CONNECT`；schema `public` 的 `USAGE`；业务表 `SELECT`；`pg_catalog` 默认可读；
- 不授予 `CREATE`、`TEMP`、`INSERT`、`UPDATE`、`DELETE`、`TRUNCATE`、`TRIGGER`、`REFERENCES`；
- 连接方式：受控执行机 + IP 白名单（如需要）+ `sslmode=require`；
- 执行前由 DBA 确认只读事务，执行后提供：目标数据库标识、执行时间、执行人、退出码、原始 `.out` 文件；
- 只读账号名可以公开，密码、完整连接串、Token 不得出现在报告、日志、聊天或公开仓库。

| 最小权限 | 用途 |
|---|---|
| `CONNECT` + `public USAGE` + 业务表 `SELECT` | 读取 schema、列、索引、约束、表级统计与必要的数据完整性检查 |
| `pg_catalog` 读取 | 读取版本、settings、role 权限、索引/约束/触发器/函数定义 |
| `default_transaction_read_only=on` / `BEGIN TRANSACTION READ ONLY` | 执行脚本时的会话级强制只读保护 |
| `statement_timeout=60s`、`lock_timeout=5s` | 防止只读查询长时间占用生产资源（脚本已内置） |

**不需要且禁止授予**：建表/建索引、写入、删除、临时表、创建函数、复制文件、切换数据库、超级用户。

## 5. 只读 SQL 检查清单（`WP-C-READONLY-SQL.sql`）

脚本已内置 `SET ON_ERROR_STOP on`、`SET default_transaction_read_only = on`、`BEGIN TRANSACTION READ ONLY`、超时限制和最终 `ROLLBACK`；只包含 `SET`/`SHOW`/`SELECT`/psql 条件元命令，不创建临时表/视图/函数，不执行 DDL/DML。

| 段 | 内容 |
|---|---|
| `00_environment` | 数据库、当前用户、服务端地址/端口、PG 版本、`transaction_read_only` |
| `01_settings` | `max_connections`、`shared_buffers`、`wal_level`、`archive_mode`、时区等 |
| `02_roles_privileges` | 当前只读角色是否 `superuser`、是否误授 `CREATE/TEMP` |
| `03_extensions` / `04_schemas` | 扩展、schema 清单 |
| `05_tables` / `06_columns` / `07_indexes` / `08_constraints` / `09_triggers` | 生产 schema 基线快照（表估算行数、列类型、索引定义、约束、触发器） |
| `10_migration_history_objects` | 迁移历史对象、`010/011` 相关对象 |
| `11_expected_010_indexes` / `12_named_index_conflicts` / `13_expected_010_columns` | 010 预期的 11 个索引、同名索引冲突、预期列存在性/类型 |
| `14_011_expected_table/columns/indexes/constraints/fk_check` | 011 的 `public.hazard_versions`、`migration_011_hazard_version_remap`、字段类型、主键、外键、`idx_hazard_versions_hazard`、`ux_hazard_versions_hazard_version` |
| `15_011_data_summary` | `hazard_versions` 行数、重复 `(hazard_id, version)` 组数、非数字版本格式行、`changed_by in ('admin','unknown','system')` 占位身份行；脚本仅在表存在时通过 psql `\if` 执行，不直接访问不存在的表 |
| `15_011_orphan_rows` / 样本 | `hazard_versions.hazard_id` 对 `hazards.id` 的孤儿数量及前 20 条样本 |
| `16_key_tables_presence` / `16_audit_like_tables` | `hazards`、`hazard_versions`、`biz_attachments`、`pg_sync_outbox`、移动/培训/微信绑定等关键表是否存在；审计/Outbox 类表定位 |
| `17_table_privileges_for_current_role` | 逐表确认当前只读角色无 INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER |
| `18_sequences` / `19_functions_triggers_required` | 序列、迁移/指纹/opclass 函数清单 |
| `20_readonly_transaction_guard` | 事务级只读开关确认 |
| `21_readonly_session_end` | 回滚后会话只读状态 |

执行示例（不得把密码写入脚本或历史）：

```bash
PGPASSWORD='<只读账号密码>' psql "host=<生产只读地址> port=5432 dbname=<生产库> user=hse_readonly_precheck sslmode=require" \
  -v ON_ERROR_STOP=1 -P pager=off \
  -f WP-C-READONLY-SQL.sql > WP-C-PRODUCTION-PG-SCHEMA-AUDIT-RAW.out 2>&1
```

执行后必须归档：原始 `.out`、退出码、执行时间、只读账号名（不含密码）。当前该 `.out` 尚不存在，**不得编造**。

## 6. 候选 011 迁移审计要点（基于候选源码，不是生产执行结果）

候选工作树 `F:\hse-sprint13-fix06-acceptance03\worktrees\candidate`（HEAD `c0f23a18`）中的 `server/db/migrations/011_r04_hazard_versions_audit.sql`：

1. `CREATE TABLE IF NOT EXISTS public.hazard_versions`，字段为 `id BIGSERIAL PK`、`hazard_id BIGINT NOT NULL`、`version VARCHAR(32) NOT NULL`、`change_type VARCHAR(32) DEFAULT 'update'`、`change_summary TEXT`、`changed_by VARCHAR(64)`、`created_at TIMESTAMPTZ DEFAULT NOW()`；
2. 先做**表结构兼容检查**（缺列/类型不符/pk 缺失即 `RAISE EXCEPTION` 并回滚）；
3. 再做**孤儿行前置检查**（`hazard_versions.hazard_id` 无 `hazards.id` 则 fail-closed 中止，不自动删除历史）；
4. 若不存在则添加外键 `fk_hazard_versions_hazard`；
5. 对每个隐患按 `(created_at, id)` 稳定重编号重复 `(hazard_id, version)`，把旧值→新值写入 `public.migration_011_hazard_version_remap`，保留所有历史行；
6. 创建唯一索引 `ux_hazard_versions_hazard_version` 与普通索引 `idx_hazard_versions_hazard`；
7. 最后再次验证重复数、唯一索引有效性、外键存在，否则迁移事务整体回滚。

候选源码本身证明：**如果生产历史数据存在孤儿或结构不兼容，迁移会 fail-closed 中止；如果存在重复版本，迁移会改写版本字符串并写入映射表——因此生产执行前必须通过 `15_011_*` 只读检查取得数量与样本，并完成备份。**

候选 `hazard_versions` 的运行时/迁移链历史（来自候选迁移文件注释）：001/005/006/007/008/009/010 均未创建该表；历史运行期 `hazardService.ensureTables()` 可能创建无外键/无唯一约束的表，并可能留下重复 `(hazard_id, version='1.0')`。生产是否曾运行过该旧版本，当前无法验证，必须由只读检查确认。

## 7. 审计结论与阻断

| 项 | 状态 | 说明 |
|---|---|---|
| 生产 PG 版本/服务 | `EXTERNAL_BLOCKED / UNKNOWN` | 无生产连接；主机无本机 PG/5432 |
| 生产 schema 与候选 010 差异 | `NOT_VERIFIED` | 未执行 `WP-C-READONLY-SQL.sql` |
| `011` hazard_versions 兼容性 | `NOT_VERIFIED / BLOCKED` | 需生产只读结果与项目所有者授权 |
| 生产孤儿/重复版本数据 | `UNKNOWN` | 需在只读 SQL `15_011_*` 取得 |
| 迁移幂等性设计 | 代码层 `PASS_WITH_GAPS` | 011 使用 IF NOT EXISTS/条件分支；具体生产执行仍受锁表、重复重编号与数据量影响 |
| 迁移执行 | `NOT_EXECUTED` | 未在生产执行任何 DDL/DML；符合安全边界 |

**阻断项：在获得真实生产 PostgreSQL 只读账号并执行本 SQL 之前，`PRODUCTION_SCHEMA_COMPATIBILITY` 不得判定为 PASS，生产迁移不得批准。**
