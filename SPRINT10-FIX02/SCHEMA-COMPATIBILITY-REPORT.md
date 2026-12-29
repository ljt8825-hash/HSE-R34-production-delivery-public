> FIX02 说明（2026-12-29）：本文沿用 FIX01 已交付的权威缺口核对/迁移与恢复方案/生产只读核查模板；FIX02 未新增任何权威 Schema，未连接生产服务器或生产 PostgreSQL，未执行生产迁移、部署、重启或配置变更。FIX02 新提交仅为 PC 候选联调发现的 5 处代码修复（HEAD `df821d396156e460ea20ac9ecc1107665945c193`）。
# SCHEMA-COMPATIBILITY-REPORT（HSE-SPRINT10-FIX01）

- 日期：2026-12-29（UTC+8）
- 基线：branch `integration/hse-sprint10-production-candidate`，HEAD `32f581b8ad9e33f25ba941eea20cefd477b3868c`，Tree `e9743593f1178a16850dad955fc2a4c8156e54d7`，Parent `bfa9046f2ee3a5a25a9915430cef439d6ca945c7`
- 独立候选分支：`integration/hse-sprint10-fix01`（worktree `F:\hse-sprint10\worktrees\sprint10-fix01`）
- 核验方式：本地仓库只读比对 + 隔离 PostgreSQL 17（`127.0.0.1:55432`，库 `test_hse_fix01_e2e`，由 Sprint-10 dump 恢复）实测
- 证据类型说明：本文区分“实测”（隔离 PG/仓库实测）、“代码比对”（静态扫描）、“说明性/待外部确认”。

## 1. 双底座权威交付核对结果

| 项目 | 是否取得独立权威交付 | 结论 |
|---|---|---|
| 权威 DDL | 未取得双底座独立交付包 | `EXTERNAL_APPROVAL_REQUIRED` |
| Schema 指纹 | 未取得双底座独立指纹清单 | `EXTERNAL_APPROVAL_REQUIRED` |
| 迁移账本 | 仅仓库内 `public.schema_migrations` 001/005-010 与新增 `public.sprint10_migration_ledger` | 候选仓库账本已实测；双底座权威账本未取得 |
| 事故辅助表定义 | 未取得；仅有 Sprint-10 本机 fixture | `EXTERNAL_APPROVAL_REQUIRED` |
| 员工组织关系定义 | 未取得版本化 DDL | `EXTERNAL_APPROVAL_REQUIRED` |
| 考核事件日志定义 | 仅有候选仓库 `server/sql/sprint_assessment_auto_init.sql` | 候选 DDL 已在隔离库执行；权威性待双底座/DBA 确认 |
| Outbox/Worker 契约 | 未取得独立契约文件；Sprint-10 报告仅记录 FIXUP02+FIX09 代码已合并 | `EXTERNAL_APPROVAL_REQUIRED` |
| 附件存储契约 | 未取得独立契约文件；仅见 Sprint-10 报告与代码 | `EXTERNAL_APPROVAL_REQUIRED` |
| 事务边界与错误码 | 未取得权威清单 | `EXTERNAL_APPROVAL_REQUIRED` |

已核对的历史坐标（仅作来源记录，不假定与 Sprint-10 候选合并）：FIXUP02 + FIX09 HEAD `33374a5dd0c768e60d17ece48b5f53a35556099a`，Tree `14701d028b7df3fa120bc5f0a69e5346a5b02e1d`。本次未把该坐标冒充为当前候选已包含内容，也未自行创建另一套权威 Schema。

## 2. 候选仓库对象与隔离库比较

### 2.1 `hse_assessment_event_log`（考核事件日志）

- 仓库权威候选定义：`server/sql/sprint_assessment_auto_init.sql`，包含 `CREATE TABLE IF NOT EXISTS hse_assessment_event_log`、唯一约束/索引、禁删触发器。
- 依赖：`hse_assessment_metric`（由 `server/sql/sprint10d2_assessment_init.sql` 创建）。若按文件名字典序先执行 `sprint_assessment_auto_init.sql` 会失败，此即 Sprint-10 报告的迁移顺序问题。
- 隔离库实测（按显式顺序执行后）：`event_log=true`、`event_trigger=1`、`event_log_rows=0`。
- 状态：`RESOLVED_IN_ISOLATION_PG`；权威归属状态 `CANDIDATE_REPO_DEFINITION_PENDING_DUAL_BASE_CONFIRMATION`。

### 2.2 `employee.employment_relation`（及同脚本列）

- 仓库内不存在版本化迁移/CREATE/ALTER 定义。
- 仅发现 `server/scripts/import-employment-relation.cjs` 第 36 行运行时执行 `ALTER TABLE employee ADD COLUMN IF NOT EXISTS employment_relation varchar(40)`，同一脚本还创建 `leave_date date`、`direct_supervisor varchar(50)`；该脚本读取本地 Excel / `server/.env`，属 ad-hoc 导入脚本，不可作为权威迁移来源。
- 隔离库实测：`employee_employment_relation=0`（未擅自创建该列）。
- 状态：`EXTERNAL_APPROVAL_REQUIRED`（owner：双底座提供方 + DBA）。

### 2.3 事故辅助三表

| 对象 | 代码依赖字段（来自 Sprint-10 本机 fixture 与 `accidentService.js` 引用） | 索引/约束要求（fixture） | 权威状态 |
|---|---|---|---|
| `accident_attachments` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `filename VARCHAR(255) NOT NULL`, `original_name VARCHAR(255) NOT NULL`, `file_type VARCHAR(64) DEFAULT 'document'`, `file_size BIGINT DEFAULT 0`, `file_url VARCHAR(512) NOT NULL`, `version VARCHAR(32) DEFAULT '1.0'`, `uploaded_by VARCHAR(64)`, `is_latest BOOLEAN DEFAULT TRUE`, `is_deleted BOOLEAN DEFAULT FALSE`, `created_at/updated_at TIMESTAMPTZ` | 索引 `(accident_id)`、`(accident_id,is_latest)`；外键未声明（仅 fixture，非权威） | `EXTERNAL_APPROVAL_REQUIRED` |
| `accident_versions` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `version VARCHAR(32) NOT NULL`, `change_type VARCHAR(32) DEFAULT 'update'`, `change_summary TEXT`, `changed_by VARCHAR(64)`, `snapshot JSONB`, `created_at TIMESTAMPTZ` | 外键/索引未声明 | `EXTERNAL_APPROVAL_REQUIRED` |
| `accident_investigations` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `investigator VARCHAR(255) NOT NULL`, `investigate_date DATE NOT NULL`, `process_detail TEXT`, `findings TEXT`, `conclusion TEXT`, `remark TEXT`, `is_deleted BOOLEAN DEFAULT FALSE`, `created_at/updated_at TIMESTAMPTZ` | 索引 `(accident_id)`；外键未声明 | `EXTERNAL_APPROVAL_REQUIRED` |

说明：`pending-approval/20261201_accident_closure_schema.sql` 只补事故闭环列/索引，不创建这三张辅助表；Sprint-10 的 `evidence/test-fixture-accident-tables.sql` 已明确标注 `NOT AUTHORITATIVE PRODUCTION DDL`。

### 2.4 补列一致性

| 列 | 候选迁移来源 | 隔离库实测 | 与双底座权威定义比较 |
|---|---|---|---|
| `hazards.checker_id` / `fixer_id` | `sql/sprint10_hazard_core_columns.sql` | `hazards_checker_fixer=2`（两列存在） | 代码/隔离库一致；双底座权威定义待确认 |
| `accidents.handler_id`（及事故核心补列） | `sql/sprint10_accident_core_columns.sql` | `accidents_handler=3`（相关列存在数） | 代码/隔离库一致；权威定义待确认 |
| `violation_records.source_type` | `sql/sprint10_violation_records_source_type.sql` | `violations_source_type=1` | 代码/隔离库一致；权威定义待确认 |
| `sys_operation_log` 补列 | `sql/sprint10_sys_operation_log_columns.sql` | 已执行，ledger 11/11 | 代码/隔离库一致；权威定义待确认 |

## 3. 开发侧已收口与外部阻断清单

- 已由开发收口：显式迁移清单与有序执行器、SHA256 校验、账本连续性/未知条目校验、失败 ROLLBACK 停止、`hse_assessment_event_log` 顺序修正与建表验证、`hazard/accident/sys_operation_log/violation_records` 补列纳入显式顺序。
- 仍为外部阻断（`EXTERNAL_APPROVAL_REQUIRED`）：
  1. 双底座提供方：权威 DDL、Schema 指纹、迁移账本、事故三辅助表、员工组织关系列、考核事件日志归属、Outbox/Worker 契约、附件存储契约、事务边界/错误码。
  2. DBA：确认上述 DDL 与现有生产 Schema 的差异，审核回滚策略，生产迁移执行与备份恢复。
- 未自行创建权威表/列；未知 Schema 对象继续保持 fail-closed（迁移执行器不自动发现目录 SQL，只执行 manifest 中列明的文件）。
