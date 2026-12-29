# 数据库迁移与失败恢复 Runbook（Sprint-10）

> 生产迁移必须由 DBA 审批并在用户授权窗口执行。本文件不是执行授权；`run-migrations.cjs` 与 `r04-legacy-migration.cjs` 的既有 guard 仅允许 `test_*` / `*_test` 库，禁止绕过 guard 直连生产。

## 1. 迁移资产清单（候选分支）

- 核心迁移账本：`server/db/migrations/001_r03_core_tables.sql`、`005`~`010`（以 `run-migrations.cjs` 账本 SHA256 为准；本机 7 条全部 applied）。
- 主体 Schema 补齐（待 DBA/双底座确认后纳入）：
  - `sql/auth_schema.sql`（用户列幂等）
  - `sql/migrate_rbac.sql`（roles.is_deleted + 菜单种子）
  - `sql/sprint10_hazard_core_columns.sql`
  - `sql/sprint10_accident_core_columns.sql`
  - `sql/sprint10_sys_operation_log_columns.sql`
  - `sql/sprint10_violation_records_source_type.sql`
- **非生产 DDL**：`server/services/accidentService.js` 依赖的 `accident_attachments/accident_versions/accident_investigations` 本轮由 `evidence/test-fixture-accident-tables.sql` 在隔离测试库重建；**不得直接当生产权威 DDL**，须由双底座提供方交付/确认。
- 依赖缺口：`hse_assessment_rule` 链需按顺序应用 `sprint10d2_assessment_init.sql` → `sprint_assessment_rule_engine_tables.sql` → `sprint_assessment_rule_migration_seed.sql` → phase0/1.5/2；`employee.employment_relation`、`hse_assessment_event_log` 为已知残余漂移，需权威方/DBA 决策。

## 2. 迁移前检查表（逐项打勾，结果留档）

- [ ] 用户授权窗口、变更单、责任人、回滚决策人明确
- [ ] 生产候选 HEAD/Tree 与 bundle SHA256 核对一致
- [ ] 完整备份完成且隔离实例恢复验证通过（`BACKUP-RESTORE-ROLLBACK.md`）
- [ ] 只读采集：库版本、`schema_migrations`、关键表行数、表/列/索引/约束/序列清单
- [ ] 双底座权威 DDL 与本候选 `sql/sprint10_*.sql` 差异经 DBA 审核签字
- [ ] 保持应用写入冻结或只读窗口；确认无未完成迁移/长事务
- [ ] 迁移 SQL 已在与生产版本一致的隔离库干跑（含失败回滚验证）
- [ ] 监控、连接数、磁盘余量、备份保留策略确认

## 3. 迁移执行步骤（获授权后，建议由 DBA 操作）

1. **只读基线**：记录迁移前表/列/索引/约束/序列与关键表行数（脱敏、只读账号）。
2. **备份**：`pg_dump -Fc` 全库（或全集群 + 关键库），记录大小、SHA256、PG 版本、时间；在隔离恢复实例执行恢复并核验。
3. **受控包装**：由 DBA 审核并决定使用经独立验收的生产迁移包装器，或审批后的 `psql` 逐文件事务执行（`BEGIN; ... COMMIT;`）并由包装器写 `schema_migrations` 账本；不允许修改测试 guard 去“放行生产”。
4. **顺序**：先执行幂等基础补列/账本迁移（001/005~010 中尚未应用的），再执行主体 `sql/sprint10_*.sql`；双底座权威迁移以权威方顺序为准。
5. **逐文件校验**：每条迁移后核对退出码、错误日志、表/列/索引/约束/序列、关键表行数，异常立即停止。
6. **迁移后对账**：`schema_migrations` 版本/SHA256 与文件一致；隐患 `checker_id/fixer_id` 等列存在；事故字段按权威确认；三违 `source_type` 存在；Outbox 行数与状态无异常重复/丢失；作废记录状态保持 `voided`，不被历史重放复活。
7. **解冻应用与冒烟**：按 `DEPLOYMENT-RUNBOOK.md` 冒烟清单执行。

## 4. 失败与回滚路径

| 失败场景 | 处置顺序 |
|---|---|
| 迁移 SQL 执行失败 | 立即停止后续迁移；单文件事务应已 ROLLBACK；保留 psql 日志/退出码/当前 DB 状态，不回滚备份直到确认失败边界 |
| 服务启动失败 | 切回上一稳定应用；核对 DB 结构是否已部分变更；若 DB 未被修改仅回滚应用，否则进入 DB 恢复评估 |
| 数据校验失败（数量/约束/序列/Outbox/关键状态异常） | 停止写入 → 保留现场与日志 → 用迁移前备份在隔离实例验证恢复 → 由 DBA/业务负责人批准后恢复生产 |
| 已作废记录疑似复活 | 立即停止重放/迁移；核对 `voided` 保护与迁移脚本；按数据修复/备份恢复路径处理，禁止静默接受 |

**一致性顺序**：数据库恢复必须先于/同步于应用回滚；应用回滚不能修复已被错误修改的数据库。不允许以简单 `DROP COLUMN` 或反向 SQL 冒充可靠数据回滚。任何生产恢复后必须重新跑只读校验、健康检查与核心冒烟，并明确临时数据丢失窗口由业务负责人确认。

## 5. 本机已验证证据（非生产）

- `run-migrations.cjs --up` 在 `test_hse_sprint10_e2e`：7 条 applied（001/005/006/007/008/009/010），日志 `evidence/logs/migrations-up.log`。
- 隔离恢复演练结果见 `BACKUP-RESTORE-ROLLBACK.md` 与 `00-FINAL-REPORT.md` 3.4。
