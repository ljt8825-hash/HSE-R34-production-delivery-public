# 数据库专项测试、事务回滚与并发验证报告

## 1. 环境与隔离声明

- PostgreSQL：`17.10`（本地隔离实例）
- 地址：`127.0.0.1:55433`，用户 `postgres`，仅本机测试实例，非生产端口/非生产库
- 功能验证库：`test_hse_fix06_acc02_func`（从 `test_hse_fix06_acc01_func` 的 001-011 Schema 克隆）
- 迁移场景库：`test_hse_fix06_acc02_missing`、`_bad`、`_orphan`、`_upgrade`、`_fingerprint`
- 原始日志：`logs/pg-func-raw.log`（退出码 `0`，见 `logs/pg-func.exit`）
- 结构化结果：`evidence/pg-func-results.json`
- 验证脚本副本：`evidence/fix06-acceptance02-pg-verify.cjs`（同时已提交至候选 `server/scripts/fix06-acceptance02-pg-verify.cjs`）
- 全部操作仅连接 `test_hse_fix06_acc02*` 隔离库；未读取或连接生产数据库。

## 2. 26 项真实 PostgreSQL 断言（全部 PASS）

| # | 断言 | 关键实测结果 |
|---|---|---|
| 1 | `pc_create_business_record` | 创建后 `status=discovered`、`is_deleted=false` |
| 2 | `pc_create_version_1_0_and_real_actor` | 创建即写版本 `1.0`，`change_type=create`，`changed_by=张安环`（忽略请求体伪造 `changedBy/changed_by`） |
| 3 | `pc_create_outbox_same_tx` | 同一事务写入 Outbox `sync_revision=1`、`event_type=upsert`、`payload.action=create` |
| 4 | `pc_continuous_edit_versions_increment` | 连续 2 次普通编辑后版本 `1.0,1.1,1.2`，类型 `create,update,update`，操作人 `张安环,李整改,李整改` |
| 5 | `pc_continuous_edit_outbox_revisions` | Outbox 修订号 `1,2,3` |
| 6 | `pc_soft_delete_version_and_outbox` | 软删除后版本 `1.3` 类型 `delete`，Outbox `void/delete` 第 4 条 |
| 7 | `attachment_upload_atomic_and_actor` | 上传写入附件 `uploaded_by=王安全`、版本行 `1.1` 类型 `create`；请求体 `uploaded_by/version/changed_by` 未成为操作人 |
| 8 | `attachment_delete_atomic_and_actor_not_admin` | 删除附件后 `is_deleted=true`，版本 `1.2` 类型 `delete`，`changed_by=李复核`，非 `admin` |
| 9 | `state_flow_pass_close_versions_increment` | 创建→整改→提交复查→复查通过→正式关闭：版本 `1.0..1.8` 连续 9 条，流转类型与操作人逐条匹配 |
| 10 | `state_flow_reject_then_pass_close_versions_increment` | 退回后重新整改、提交、通过、关闭：版本 `1.0..1.12` 连续 13 条；退回后 `status=processing`、最终 `closed` |
| 11 | `mobile_all_paths_versions_real_actor` | 移动端 submit/assign/rectify/review pass 四路径版本 `1.0..1.3`，操作人均 `移动端管理员`，4 条业务审计日志 |
| 12 | `mobile_reject_then_pass_versions_increment` | 移动端退回→重新整改→通过：版本 `1.0..1.5` 连续 6 条 |
| 13 | `risk_generate_hazard_version_real_actor` | 风险点生成隐患成功，隐患初始版本 `1.0/create`，`changed_by=风险管理员`，忽略 `body.changedBy` |
| 14 | `version_failure_create_rolls_back_hazard_and_outbox` | 触发器令 `hazard_versions` 插入失败：创建抛 `P0001`，隐患 0 条，总 Outbox 与版本计数不变 |
| 15 | `version_failure_update_rolls_back_business_outbox_and_versions` | 编辑版本写入失败：隐患描述保持原值，Outbox 仍 1 条，版本仍仅 `1.0` |
| 16 | `version_failure_delete_rolls_back_soft_delete_and_outbox` | 软删除版本写入失败：`is_deleted=false`，Outbox 仍 1 条，版本仍 `1.0` |
| 17 | `version_failure_attachment_upload_rolls_back_and_cleans_file` | 上传版本写入失败：附件 0 行、版本仍 `1.0`、已落盘临时文件清理成功 |
| 18 | `version_failure_attachment_delete_rolls_back_status` | 附件删除版本写入失败：`is_deleted=false`，版本保持 `1.0,1.1` |
| 19 | `version_failure_mobile_assign_rolls_back_business_outbox_and_log` | 移动端指派版本失败：隐患状态/经办人不变，Outbox 不变，版本仍 `1.0`，审计日志 0 条不变 |
| 20 | `missing_actor_rejects_all_formal_writes` | 无 `req.user`：create/update/remove/rectify/submitReview/review/close 全返回 `-3`，上传返回 `403` 并清理临时文件，删除附件返回 `-3`；隐患数、版本数均未变化 |
| 21 | `missing_actor_rejects_mobile_writes` | 移动端缺/非法身份四路径全抛 `HAZARD_AUDIT_ACTOR_REQUIRED` |
| 22 | `missing_actor_rejects_risk_generate` | 风险点生成缺操作人返回 `-3` |
| 23 | `missing_transaction_connection_rejects_all_hazard_writes` | 无事务连接：PC create/update/remove/upload/delete/风险生成全部 `DB_TRANSACTION_REQUIRED`；隐患/附件/版本总数不变；临时文件清理 |
| 24 | `missing_transaction_connection_rejects_mobile_writes` | 移动端四路径全部 `DB_TRANSACTION_REQUIRED`，且零数据库查询 |
| 25 | `multi_path_concurrency_same_hazard_no_duplicate_or_regression` | 3 个 PC 编辑 + 1 个移动端指派并发写同一隐患，4 个均成功；版本 `1.0,1.1,1.2,1.3,1.4` 唯一连续，操作人分别 `张安环/移动端管理员/李整改×3` |
| 26 | `no_fabricated_admin_or_unknown_changed_by` | 新测试数据中不存在 `changed_by IS NULL/IN ('admin','unknown','system')` |

## 3. 事务回滚结论

- 业务记录、审计版本、Outbox 处于同一数据库事务；版本写入失败（由真实 PG 触发器模拟 `P0001`）时所有业务写入一并回滚，没有“先提交业务再补版本”的路径。
- 附件上传失败除数据库回滚外还清理了已落盘文件；附件删除失败恢复为未删除状态，版本不新增。
- 移动端指派失败回滚同时覆盖 `sys_operation_log` 审计日志，验证三组计数均不变。
- 风险点生成隐患通过代码审查与事务结构确认为同一事务，版本失败会回滚；功能库另由专项创建路径覆盖同类故障注入。
- 无事务连接 fail-closed：所有正式写入入口全部拒绝，未观察到部分写入。

## 4. 并发结论

- 3 个 PC 普通编辑 + 1 个移动端指派在同一隐患上并发执行，版本分配通过锁定 `hazards` 父行串行化，结果版本无重复、无倒退，Outbox/业务记录均成功提交。
- 并发路径返回的 4 个业务操作均无失败；版本序列严格 `1.0..1.4`。
