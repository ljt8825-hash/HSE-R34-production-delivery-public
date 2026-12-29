# DUAL-BASE-SCHEMA-COMPATIBILITY（HSE-SPRINT10-FIX02）

- 日期：2026-12-29（UTC+8）
- FIX02 核对：FIX02 未取得任何新的双底座权威交付，未自行创建权威表结构；FIX02 候选提交 `df821d396156e460ea20ac9ecc1107665945c193` 仅含 5 处 PC 联调代码修复，未改 Schema。`n- 对照基线：FIX01 候选 `integration/hse-sprint10-fix01` HEAD `a77752dafbfe18e97ec55c18abd4d8563f9a12c8`，Tree `c7c6503077727de0336244f670ceda461468d858`，Parent `32f581b8ad9e33f25ba941eea20cefd477b3868c`
- FIX02 候选：`integration/hse-sprint10-fix02`，独立 worktree `E:\hse-sprint10-fix02`（保留 FIX01 历史）
- 结论：**WP-B 未完成（`EXTERNAL_APPROVAL_REQUIRED`）**。本轮未收到双底座工作线的独立权威交付；未自行创建任何权威表结构，未把本机 fixture 当作生产 Schema，未连接生产数据库。

## 1. 逐项交付核对

| 要求交付项 | 是否收到独立权威交付 | FIX01 现有内容（供对照） | 缺口/责任方与所需材料 |
|---|---|---|---|
| 权威 DDL | **否** | 仅候选仓库迁移 `sql/sprint10_*.sql`、`server/sql/sprint10d2_assessment_init.sql`、`sprint_assessment_auto_init.sql`、规则引擎迁移 | 双底座提供方：发布版完整 DDL（含对象所有者、扩展、函数、触发器、约束、索引）及版本号 |
| Schema 指纹 | **否** | 仅 T3 代码 Schema 兼容审计 JSON（静态扫描，不是数据库 Schema 指纹） | 双底座提供方/DBA：生产/发布版 Schema 对象清单与规范化指纹（表/列/类型/约束/索引/触发器） |
| 迁移账本 | **否**（双底座权威账本未提供；候选仓库 `schema_migrations` 001/005-010 + FIX01 `sprint10_migration_ledger` 仅为候选实现） | FIX01 新增显式 11 条 manifest 与账本校验 | 双底座提供方：权威版本账本、与候选 11 条迁移的映射；DBA：生产账本只读比对 |
| employee 组织关系定义 | **否** | 仓库无版本化 DDL；仅 `server/scripts/import-employment-relation.cjs` ad-hoc `ALTER TABLE employee ADD COLUMN IF NOT EXISTS employment_relation varchar(40)`（同脚本还创建 `leave_date date`、`direct_supervisor varchar(50)`） | 双底座提供方+DBA：`employment_relation`、`leave_date`、`direct_supervisor` 的权威类型/可空/默认值/约束/索引/归属版本 |
| 考核事件日志定义 | **否**（候选仓库存在定义文件，但非双底座独立确认） | `server/sql/sprint_assessment_auto_init.sql` 含 `hse_assessment_event_log`、唯一键/索引、禁删触发器；FIX01 隔离库按显式顺序执行后 `event_log=true`、`event_trigger=1` | 双底座提供方+DBA：确认字段、唯一键、索引、触发器、归档/保留策略的权威性 |
| 事故辅助表定义 | **否** | 仅 Sprint-10 本机 fixture `evidence/test-fixture-accident-tables.sql`（明确标注 `NOT AUTHORITATIVE PRODUCTION DDL`）：`accident_attachments`、`accident_versions`、`accident_investigations` | 双底座提供方+DBA：三表权威 DDL、外键/索引、附件与版本/调查业务保留策略 |
| Outbox/Worker 契约 | **否** | 仅候选仓库代码与服务/单测（历史 Sprint-10 记录 FIXUP02+FIX09 已合并）；无独立契约文件 | 双底座提供方：事件表结构、幂等键、状态机、重试/死信、飞书单向同步边界、错误码 |
| 附件接口契约 | **否** | 仅候选代码中的附件路由/服务与测试 | 双底座提供方：上传/下载/删除/版本/绑定接口、COS/PG 元数据关联、大小/类型限制、错误码 |
| 事务边界和错误码 | **否** | 候选代码与报告中有零散实现/测试 | 双底座提供方：正式业务事务边界、跨表一致性、统一错误码表 |

## 2. 事故辅助三表代码依赖字段（仅代码依赖清单，非权威 DDL）

| 表 | 代码依赖字段（来自 fixture 与 `accidentService.js` 引用） | fixture 索引 | 状态 |
|---|---|---|---|
| `accident_attachments` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `filename VARCHAR(255) NOT NULL`, `original_name VARCHAR(255) NOT NULL`, `file_type VARCHAR(64) DEFAULT 'document'`, `file_size BIGINT DEFAULT 0`, `file_url VARCHAR(512) NOT NULL`, `version VARCHAR(32) DEFAULT '1.0'`, `uploaded_by VARCHAR(64)`, `is_latest BOOLEAN DEFAULT TRUE`, `is_deleted BOOLEAN DEFAULT FALSE`, `created_at/updated_at TIMESTAMPTZ` | `(accident_id)`、`(accident_id,is_latest)`；未声明外键 | 待权威 DDL |
| `accident_versions` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `version VARCHAR(32) NOT NULL`, `change_type VARCHAR(32) DEFAULT 'update'`, `change_summary TEXT`, `changed_by VARCHAR(64)`, `snapshot JSONB`, `created_at TIMESTAMPTZ` | 无 | 待权威 DDL |
| `accident_investigations` | `id BIGSERIAL PK`, `accident_id BIGINT NOT NULL`, `investigator VARCHAR(255) NOT NULL`, `investigate_date DATE NOT NULL`, `process_detail TEXT`, `findings TEXT`, `conclusion TEXT`, `remark TEXT`, `is_deleted BOOLEAN DEFAULT FALSE`, `created_at/updated_at TIMESTAMPTZ` | `(accident_id)`；未声明外键 | 待权威 DDL |

## 3. 开发边界执行情况

- 未修改候选 Schema 为未确认的“权威”定义；未把测试 fixture 放入生产迁移。
- FIX01 已交付的显式迁移执行器/账本/回滚探针保留，FIX02 基于其继续；权威 DDL 到位前真实生产 PG 集成不执行。
- 权威 Schema 到位后需完成的真实 PG 集成：全量对象指纹比对、11 条候选迁移与权威账本映射执行、回滚/失败停止验证、事故辅助表 DDL 应用、员工组织关系列迁移、业务闭环 E2E 重跑。
