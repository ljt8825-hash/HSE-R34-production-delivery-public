# HSE Schema 依赖审计报告（SCHEMA-DEPENDENCY-AUDIT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02（Task A）
- 审计时间：2026-12-30（Asia/Shanghai）
- 候选工作树：`F:\hse-production-acceleration-01\worktrees\candidate`
- 候选分支：`integration/hse-production-acceleration-01`
- 基线：`ebb41f820c97d1fa55fe2941b102eeca90850fc9`；候选代码提交：`4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`
- 验证数据库：本机隔离 PostgreSQL 17.10 `127.0.0.1:55436`，空白库 `test_hse_final_blank_02` 由 `server/scripts/local-test-bootstrap.ps1 -Reset` 完整初始化；模板库 `test_hse_template_r2_01`

## 1. 审计方法与证据

1. 逐项审查 `sql/auth_schema.sql`、`sql/unified_schema.sql`、`server/sql/hse_employee_master_v59_migration.sql`、`server/db/migrations/001..012` 与 `run-migrations.cjs`。
2. 对实际业务代码（`server/services`、`server/routes`、`server/middleware`、`server/workers`、`server/scripts`）执行 SQL 查询依赖检索，并用 `server/scripts/audit-t3-schema-compat.cjs` 生成静态审计 JSON（`server/db/audit/t3-schema-compat-audit.json`，3512 occurrences）。
3. 在空白隔离库执行正式初始化后，直接查询 PostgreSQL 系统目录统计表、视图、索引、触发器和关键字段；不是仅凭 SQL 文本或生产库推断。
4. 原始证据：
   - 空白库初始化：`F:\hse-local-test\logs\r2-blank-init.out`（steps=70，tables=199，views=13，exit=0）
   - 结构指纹/重复迁移：`F:\hse-local-test\logs\r2-schema-before-mig-repeat.sql`、`r2-schema-after-mig-repeat.sql`、`r2-migration-repeat.out`、`r2-migration-repeat-fingerprint.txt`
   - 模板初始化：`F:\hse-local-test\logs\r2-template-final.out`
   - 静态审计：`server/db/audit/t3-schema-compat-audit.json`、`F:\hse-local-test\logs\r2-t3-audit-regen3.out`

## 2. 正式数据库基线（空白库实测）

| 指标 | 实测值 |
| --- | --- |
| 公共表（BASE TABLE） | 199 |
| 公共视图（VIEW） | 13 |
| 索引（pg_indexes, public） | 978 |
| 触发器（information_schema.triggers, public） | 22 |
| 迁移链执行结果 | 70 steps 全成功，0 失败，约 55s |
| 重复迁移 | `run-migrations.cjs --up` exit 0，结构规范化 SHA256 前后完全一致 |

13 个视图：
`hse_event_chain_view`、`hse_grid_area`、`hse_grid_responsibility`、`hse_position_responsibility_config`、`v_employee_current`、`v_employee_org_full`、`v_employee_risk_profile`、`v_employee_with_age`、`v_hazard_pending`、`v_hse_monthly_report_summary`、`v_hse_yearly_report_summary`、`v_personnel_insurance_anomaly`、`v_vehicle_insurance_expiring`。

## 3. 正式初始化顺序（bootstrap 70 步）

`server/scripts/local-test-bootstrap.ps1` 仅在 `127.0.0.1`、非 5432 端口、数据库匹配 `^test_[A-Za-z0-9_]+$` 时执行，且禁止 `safety_dashboard`/`postgres`/`template*` 等名称。顺序为：

1. 正式基础 SQL：`sql/auth_schema.sql`、`sql/unified_schema.sql`、`server/sql/hse_employee_master_v59_migration.sql`
2. 正式版本迁移 runner `server/db/migrations/run-migrations.cjs --up`（按文件名顺序执行 001、005、006、007、008、009、010、011、012）
3. 经显式授权的培训结构迁移 CLI（`server/migrate-training-schema.js`）
4. 仓库 pending-approval 中已人工审查的幂等候选结构 SQL（仅本地隔离测试库应用）
5. 各业务模块正式迁移 SQL（`server/sql/*.sql`、`sql/migrate_emergency_objectives.sql` 等）
6. 最小合成 QA 数据 `server/scripts/local-test-seed.sql`（仅合成账号、合成员工/组织/计划，无生产数据）

任一 SQL 或命令失败即非零退出，不使用 `local-bootstrap-shims.sql` 替代正式结构。

## 4. 四类 P0 Schema 缺口审计结论

| 缺口 | 证据事实 | 统一结论 |
| --- | --- | --- |
| B1 `employee.department` 不存在 | 真实 `public.employee` 字段为 `id, employee_code, id_card, name, gender, birth_date, phone, person_category, person_type, is_public_welfare, created_at, updated_at, is_deleted, id_card_hash, phone_hash, id_address, employment_relation, leave_date`，无 `department`；旧代码 `activityService.js`、`attachmentService.js`、`r04-legacy-migration.cjs` 曾直接 SELECT；`mobileV1OpsService.js` 已使用 `employee_assignment + hse_org_unit` | 不新增物理列；统一数据源为当前主任职关系 `employee_assignment` 的 `dept_name`（优先非空），回退 `hse_org_unit.org_name`；见 `DATA-MODEL-UNIFICATION-DECISION.md` |
| B2 `sys_operation_log` 与 006 冲突 | 旧 `unified_schema.sql` 为旧版结构，缺 `user_id/username/action/description/ip_address/user_agent/status_code/detail(JSONB)/created_at`；正式审计读写代码依赖规范列；迁移 006 需可重复且保留历史数据 | 统一规范结构并保留旧兼容列 `target_id/target_type/operator/ip`；006 改为幂等 `CREATE TABLE IF NOT EXISTS` + `ADD COLUMN IF NOT EXISTS` + 安全类型转换/回填，不使用 `DROP TABLE ... CASCADE` |
| B3 `file_records` / `import_logs` 缺失 | `unified_schema.sql` 中 `ALTER TABLE file_records` 与视图依赖表在旧基线中不存在，导致新建空库失败或错误被静默忽略 | 在 `unified_schema.sql` 中正式建表 `file_records`（并在迁移 011 中补齐兼容定义）与 `import_logs`，使视图在空白库可创建；所有 SQL 执行使用 `ON_ERROR_STOP=1`/非零退出 |
| B4 `hse_org_unit` / `employee_assignment` 缺失 | 业务代码（`mobileV1OpsService`、`identity`、`activityService`、`attachmentService`、R03 权限范围）依赖新组织模型；基础迁移未覆盖完整字段与索引 | 迁移 012/011 补齐正式建表、主外键、唯一约束、有效状态、历史起止日期与索引；字段不仅满足测试，还覆盖组织树/岗位/主任职/历史归属查询 |

## 5. 关键表依赖清单（实测字段）

- `employee`：主键 `id`；唯一/业务键 `employee_code`（唯一索引）；运行时还依赖 `is_deleted`、`name`、`id_card_hash`、`phone_hash` 等；**不含 `department`**。
- `employee_assignment`：`id, employee_id, org_unit_id, operation_unit_id, position_id, supervisor_id, is_primary, is_current, status, start_date, end_date, remark, created_by, updated_by, created_at, updated_at, is_deleted, dept_name`；外键指向 `employee`、`hse_org_unit`、岗位表；按 `employee_id`、`org_unit_id`、`is_current`、`is_primary` 过滤；支持历史归属（`start_date/end_date/is_current`）。
- `hse_org_unit`：`id, parent_id, org_name, org_type, org_code, org_path, level, sort_order, headcount, status, description, manager_id, created_at, updated_at, is_deleted`；`org_code` 唯一；`parent_id` 自关联组织树。
- `sys_operation_log`：规范列 `id, user_id, username, action, module, description, ip_address, user_agent, status_code, detail(JSONB), created_at` + 旧兼容列 `target_id, target_type, operator, ip`；索引覆盖 `user_id/module/action/created_at/user_id+action`。
- `file_records`：`id, filename, original_name, filepath, file_type, size, mime_type, user_id, uploaded_by, created_at, module_type, data_period, file_hash, status, import_job_id, metadata`。
- `import_logs`：`id, file_record_id, job_id, module_type, data_period, target_table, total_rows, inserted_rows, updated_rows, skipped_rows, error_count, status, started_at, finished_at, operator, error_details, created_at`。
- `hazards`：正式列包含 `id, no, hazard_date, township, category, level, description, location, measure, deadline, checker, responsible_dept, fixer, fix_date, status, verify_user, verify_date, remark, is_deleted, checker_id, fixer_id, client_request_id, source, submitter_user_id, submitter_employee_id, submitter_name, submitter_dept, assigned_to_employee_id, assigned_by_employee_id, assign_note, assigned_at, rectify_note, rectify_photos, rectified_at, review_note, review_result, reviewer_employee_id, reviewed_at, patrol_record_id, ai_fill, deleted_at, related_risk_id, risk_level, sync_revision` 及 v59 兼容扩展列；无旧字段 `town/department/photo`。
- `grid_inspection_records`：正式列含 `id, area_team, image_content, photos, payload, status, hazard_id, sync_revision, town, department, ...`；`sync_revision BIGINT NOT NULL DEFAULT 1` 由 012 补齐。
- 运行时同步表：`training_activity_records`、`employee_induction_records`、`outbox`/`outbox_events`（详见 010 与 Worker 测试）、`biz_attachments`、`employee_assignment` 等。

## 6. 迁移顺序依赖链

1. `sql/auth_schema.sql`：用户/角色/权限基础表。
2. `sql/unified_schema.sql`：核心业务基础表 + `sys_operation_log`、`file_records`、`import_logs` 兼容结构。
3. `server/sql/hse_employee_master_v59_migration.sql`：员工主数据/组织扩展与兼容列。
4. `001_r03_core_tables.sql`：R03 核心表（含引用 `sync_revision` 的培训/入职同步列）。
5. `005_r04_t0b_pkg4_attachment_gc.sql`：附件 GC 相关结构。
6. `006_r04_dual_deploy_audit_table.sql`：审计表统一、幂等升级、历史数据回填。
7. `007_r04_legacy_migration_ledger.sql`、`008`、`009`：旧数据迁移台账与批次状态。
8. `010_r04_mobile_v1_operations.sql`：移动端 v1 运营表/字段。
9. `011_legacy_core_schema.sql`：旧核心表兼容基线（`file_records`、`import_logs` 等）。
10. `012_runtime_module_tables.sql`：运行时模块表、`hazards/grid_inspection_records` 业务列与 `sync_revision`、`users.must_change_password`/`ux_users_employee_id` 等正式运行时补齐。
11. 培训 schema 迁移 + 业务模块 SQL（均为幂等、重复执行不破坏已存在结构/数据）。

## 7. 审计发现与剩余风险

- 已解决：空白库可完整初始化；重复迁移结构指纹一致；`employee.department` 运行时直接 SQL 引用已清零（仅剩注释和测试契约引用）；`sys_operation_log`/`file_records`/`import_logs`/`hse_org_unit`/`employee_assignment` 在正式初始化中均存在。
- 无生产库操作、未执行生产 DDL、未推断生产数据；所有结论来自本机隔离库。
- 剩余风险（不阻断本次 Schema 闭环但需验收关注）：部分历史 legacy 测试仍按旧 API 契约/旧表名断言（详见 `LOCAL-POSTGRESQL-INTEGRATION-REPORT.md`）；历史遗留测试文件 `hse-employee.roster-position.test.js` 已从 Jest 自动收集排除，仍保留独立 node 运行能力。
