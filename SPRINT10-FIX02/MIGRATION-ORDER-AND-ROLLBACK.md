> FIX02 说明（2026-12-29）：本文沿用 FIX01 已交付的权威缺口核对/迁移与恢复方案/生产只读核查模板；FIX02 未新增任何权威 Schema，未连接生产服务器或生产 PostgreSQL，未执行生产迁移、部署、重启或配置变更。FIX02 新提交仅为 PC 候选联调发现的 5 处代码修复（HEAD `df821d396156e460ea20ac9ecc1107665945c193`）。
# MIGRATION-ORDER-AND-ROLLBACK（HSE-SPRINT10-FIX01）

## 1. 结论

- Sprint-10 候选缺少显式迁移清单、有序执行器和回滚探针；本轮已新增并实测通过（隔离 PostgreSQL 17，`test_hse_fix01_e2e`）。
- `hse_assessment_rule` / `hse_assessment_event_log` 的迁移依赖顺序问题已通过显式顺序解决：先执行 `sprint10d2_assessment_init.sql`（创建 `hse_assessment_metric` 等基础表），再执行 `sprint_assessment_auto_init.sql`、`sprint_assessment_rule_engine_tables.sql`。
- 未按目录字典序遍历 SQL；未在生产库执行任何迁移。

## 2. 与既有迁移体系的关系

- 既有账本：`public.schema_migrations`（由 `server/db/migrations/run-migrations.cjs` 管理）。
- 执行前置：manifest 要求 `001,005,006,007,008,009,010` 均已应用；不重复执行这些文件，只校验状态。
- 新增账本：`public.sprint10_migration_ledger`（记录 order/id/sha256/applied_at 等），用于 Sprint-10 补充迁移的幂等账本校验。
- `sql/sprint10_*.sql` 与 `server/db/migrations/` 的关系：`sql/sprint10_*.sql` 为 Sprint-10 主体代码补列，不在 `001,005-010` 中；本轮将其与 `server/sql/` 中考核/规则引擎迁移统一纳入 manifest，按固定顺序执行并写入 `sprint10_migration_ledger`。

## 3. 显式迁移顺序（11 条）

来源：`server/db/migrations/sprint10-migration-manifest.json`（schema 版本 `SPRINT10-FIX01-1.0.0`）。

| order | id | 文件 | 依赖 | 幂等性 | 回滚策略 | 权威定义来源/状态 |
|---:|---|---|---|---|---|---|
| 1 | `sprint10.hazard_core_columns` | `sql/sprint10_hazard_core_columns.sql` | `r03:001,r03:005` | ADD COLUMN/INDEX IF NOT EXISTS | 仅 DBA 备份与影响评估后可回滚声明列/索引；禁止就地 DROP 数据 | candidate-HEAD `32f581b…`；待双底座确认 |
| 2 | `sprint10.accident_core_columns` | `sql/sprint10_accident_core_columns.sql` | `r03:001,r03:005,sprint10.hazard_core_columns` | 同上 | 同上 | 同上 |
| 3 | `sprint10.sys_operation_log_columns` | `sql/sprint10_sys_operation_log_columns.sql` | `r03:006` | ADD COLUMN IF NOT EXISTS + 条件回填 | 同上；回填不就地逆向 | 同上 |
| 4 | `sprint10.violation_records_source_type` | `sql/sprint10_violation_records_source_type.sql` | `r03:001` | ADD COLUMN/INDEX IF NOT EXISTS | 同上 | 同上 |
| 5 | `assessment.base_tables` | `server/sql/sprint10d2_assessment_init.sql` | `r03:001,005,006,007` | CREATE TABLE IF NOT EXISTS / CREATE OR REPLACE FUNCTION | DBA 备份后按反向依赖回滚；考核表含审计数据不得无审批删除 | 同上 |
| 6 | `assessment.auto_init_event_log` | `server/sql/sprint_assessment_auto_init.sql` | `assessment.base_tables` | CREATE TABLE IF NOT EXISTS + ON CONFLICT metric upsert | event log 追加写、禁删触发器；禁止就地删除回滚，仅 DBA 备份恢复 | 同上（`CANDIDATE_REPO_DEFINITION_PENDING_DUAL_BASE_CONFIRMATION`） |
| 7 | `assessment.rule_engine_tables` | `server/sql/sprint_assessment_rule_engine_tables.sql` | `assessment.base_tables,assessment.auto_init_event_log` | CREATE TABLE/INDEX IF NOT EXISTS | DBA 备份且导出规则配置后可回滚表/索引 | 同上 |
| 8 | `assessment.rule_seed` | `server/sql/sprint_assessment_rule_migration_seed.sql` | `assessment.rule_engine_tables,assessment.auto_init_event_log` | 条件重复 upsert 与子表重建（业务事务内） | 从 DBA 备份或 phase2 备份表恢复；不得盲删种子审计行 | 同上 |
| 9 | `assessment.phase0_observability` | `server/sql/sprint_rule_engine_phase0_observability.sql` | `assessment.rule_engine_tables,assessment.rule_seed` | ADD COLUMN IF NOT EXISTS + 条件更新 | DBA 备份后可回滚；可观测列追加写，应用回滚可保留 | 同上 |
| 10 | `assessment.phase15_assessed_count` | `server/sql/sprint_rule_engine_phase15_assessed_count.sql` | `assessment.phase0_observability` | ADD COLUMN IF NOT EXISTS | 同上 | 同上 |
| 11 | `assessment.phase2_violation_adapter` | `server/sql/sprint_rule_engine_phase2_violation_adapter.sql` | `assessment.phase0_observability,assessment.phase15_assessed_count,assessment.rule_seed` | 条件重复 UPDATE + 备份表 IF NOT EXISTS | DBA 审批后从 `hse_assessment_rule_bak_phase2_20260830` 恢复；不得 DROP 备份表 | 同上 |

## 4. 执行器安全约束

文件：`server/db/migrations/run-sprint10-migrations.cjs`。

- 仅按 manifest `order` 顺序执行，禁止 `fs.readdir` 字典序扫描。
- 执行前校验每个文件 SHA256 与 manifest 一致；`--verify-manifest` 可离线校验。
- 账本校验：校验 `sprint10_migration_ledger` 已应用条目连续性、无未知条目、无哈希不一致；若存在不一致 fail-closed。
- 数据库目标保护：仅允许数据库名 `test_*` 或 `*_test`，并拒绝端口 `5432`；本机隔离库端口 `55432`。
- 锁：固定 advisory lock `781003002`，避免并发迁移。
- 每个文件在独立事务中执行；失败 ROLLBACK 并停止后续迁移。
- 子命令：`--up` / `--status` / `--dry-run` / `--verify-manifest`。

## 5. 隔离 PG 实测证据

| 项 | 命令/日志 | 结果 |
|---|---|---|
| manifest 校验 | `manifest-verify.log` | `entries=11, verified=true` |
| 首次 `--up` | `sprint10-migrations-up-first.log` | 11/11 `applied`，exit 0 |
| 重复 `--up` | `sprint10-migrations-up-second.log` | `appliedCount=11, results=[]`，exit 0（幂等） |
| 账本/对象后验 | `schema-postverify.log` | `ledger_count=11`, `event_log=true`, `event_trigger=1`, `assessment_rule=true`, `rule_detail=true`, `assessment_target=true`, `rule_integration_status=1`, `rule_last_assessed_count=1`, `hazards_checker_fixer=2`, `accidents_handler=3`, `violations_source_type=1`, `employee_employment_relation=0` |
| 失败回滚探针 | `rollback-probe.log` | 在克隆库 `test_hse_fix01_rollback` 追加 order=12 探针 SQL（CREATE TABLE + `SELECT 1/0`）；预期失败并回滚：`probeTableExists=false`, `ledgerCount=11`, `rollbackVerified=true` |

开发过程中发现并修复的执行器真实缺陷（保留在测试记录中）：
1. pending 依赖判定未把前序 pending 加入 available 集合；
2. 外层事务 COMMIT 判定被文件尾部注释干扰；
3. phase2 SQL 的 `SET client_encoding` 位于 BEGIN 前导致事务包装失败。
以上均已修复并通过定向测试与隔离库执行验证。

## 6. 生产执行与回滚前提（未执行）

- 生产执行必须先取得 DBA/双底座批准的权威 manifest 与备份，且当前 candidate 代码仅允许在隔离库运行；执行器主动拒绝 5432 与非 test 库，生产需由 DBA 使用经审批的独立流程/参数执行。
- 回滚前提：先完成 DBA 逻辑/物理备份并验证可恢复；考核/事件日志/规则数据不得就地 DROP；应用回滚与数据库回滚分别评估。
- 外部阻断：`employee.employment_relation`、`accident_*` 辅助表无权威 DDL，未纳入本轮自动迁移。
