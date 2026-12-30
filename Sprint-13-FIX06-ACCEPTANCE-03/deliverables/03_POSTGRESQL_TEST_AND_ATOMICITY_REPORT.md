# ACCEPTANCE-03 隔离 PostgreSQL 测试与事务验证报告

## 1. 环境与安全边界

- PostgreSQL 17.10，`127.0.0.1:55436`（本机隔离测试实例 `F:/hse-local-test/pgdata`）。
- 仅使用 `test_hse_fix06_acc03_functions` 与 `test_hse_fix06_acc02_acc03_regression` 两个专用测试库，脚本内置库名前缀/端口/本机地址断言。
- 两库均克隆自本机测试模板库，删除 `hazard_versions` 与测试账本后，通过候选 `server/db/migrations/run-migrations.cjs --up` 正式执行 001/005/006/007/008/009/010/011 迁移；011 由正式迁移链记录。
- 未连接生产库；测试后两库 `dropdb --force` 退出码 0，复查无残留（`logs/db-cleanup.log`）。

## 2. 原始结果与退出码

| 脚本 | 结果 | 退出码 | 原始日志 |
|---|---|---|---|
| `fix06-acceptance03-pg-verify.cjs` | 14/14 PASS | 0 | `logs/pg-func-raw.log` / `logs/pg-func.exit` |
| `fix06-acceptance02-pg-verify.cjs`（原样回归） | 26/26 PASS | 0 | `logs/acc02-regression-raw.log` / `logs/acc02-regression.exit` |

原始日志未省略；结构化结果：`evidence/pg-func-results.json`、`evidence/acc02-regression-results.json`。

## 3. ACC03 新增 14 项断言清单

1. `isconnected_false_rejects_all_formal_writes_no_memory_success`：6 个写入入口全部 `DB_UNAVAILABLE`；各表计数/目标行不变；上传临时文件已清理。
2. `pool_connect_missing_rejects_all_formal_writes_fail_closed`：6 个入口全部 `DB_TRANSACTION_REQUIRED`；无写入；文件清理。
3. `pool_connect_reject_rejects_all_formal_writes_fail_closed`：6 个入口全部 `DB_TRANSACTION_REQUIRED`；无写入；文件清理。
4. `tx_begin_failure_rolls_back_create`：代理事务 `BEGIN` 失败，隐患/版本/Outbox 计数不变。
5. `tx_version_insert_failure_rolls_back_create`：拦截 `INSERT INTO hazard_versions` 抛错，整体回滚。
6. `tx_commit_failure_rolls_back_create`：拦截 `COMMIT` 抛错，执行回滚，整体无变化。
7. `tx_outbox_insert_failure_rolls_back_create`：在 `public.pg_sync_outbox` 安装真实 BEFORE INSERT 触发器 RAISE P0001，CTE 中隐患插入随语句失败并回滚，各表计数不变。
8. `upload_tx_begin_failure_rolls_back_and_cleans_file`：上传 BEGIN 失败，无附件/版本行，文件清理。
9. `upload_tx_commit_failure_rolls_back_and_cleans_file`：上传 COMMIT 失败，无附件/版本行，文件清理。
10. `normal_db_create_edit_upload_delete_versions_and_actors`：版本 `1.0..1.5`，类型 `create/update/update/create/delete/delete`，真实操作人，无 admin/伪造值。
11. `risk_generate_hazard_still_uses_version_allocator_and_real_actor`：风险点生成隐患版本 `1.0`、操作人真实。
12. `inspection_bridge_link_still_creates_version_real_actor_and_is_idempotent`：检查隐患同步创建正式隐患并关联 `hazard_record_id/inspection_record_id`，版本 `1.0`；二次调用 `alreadyLinked=true` 且只存在 1 条正式隐患。
13. `concurrent_writes_no_duplicate_or_regression`：3 PC 编辑 + 1 移动端指派并发，版本 `1.0..1.4` 无重复。
14. `missing_actor_rejected_and_forged_body_actor_ignored`：无认证用户且请求体伪造 `changedBy/uploaded_by=admin` 被拒且无行；无效身份上传被拒并清理文件；有效上传操作人只取 `req.user` 真实姓名。

## 4. ACC02 原 26 项回归结果

原脚本未修改，全部 26 项 PASS，覆盖：PC CRUD 版本与 Outbox、状态流转通过/退回、附件上传/删除、移动端四路径、风险点生成、版本写入失败六类回滚、缺操作人、无事务连接、并发同一隐患、无 admin 伪造。日志见 `logs/acc02-regression-raw.log`。

## 5. Schema/迁移证据

- 表结构：`evidence/hazard_versions-schema.txt`（`id` PK、`hazard_id` FK→`hazards(id)`、UNIQUE `(hazard_id, version)`、`idx_hazard_versions_hazard`）。
- 迁移账本与约束：`evidence/hazard_versions-migration-ledger.txt`。
- 正式迁移及保守回滚：`migration/011_r04_hazard_versions_audit.sql`、`migration/011_r04_hazard_versions_audit_down.sql`。
- 本轮未修改/新增迁移，011 仍为唯一结构来源；`ensureTables()` 不运行期创建 `hazard_versions`。
