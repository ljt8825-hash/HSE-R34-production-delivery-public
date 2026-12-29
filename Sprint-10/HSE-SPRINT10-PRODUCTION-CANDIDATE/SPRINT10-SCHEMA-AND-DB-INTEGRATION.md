# Sprint-10 Schema 与隔离数据库接入报告

## 一、隔离环境

- 实例：本机 PostgreSQL 17.10，`127.0.0.1:55432`
- 数据目录：`F:/hse-fix08-preview/pgdata`
- 测试库：`test_hse_sprint10`（完成后已 DROP）
- 生产连接：**未连接**；未使用腾讯云正式库
- 认证：本机隔离 trust，postgres 空密码；测试应用使用合成非空测试口令

## 二、重建方式

使用仓库现存 SQL 迁移文件按顺序在隔离库幂等应用（`ON_ERROR_STOP=0` 记录首轮 `unified_schema.sql` 对旧 `file_records` 引用的失败，随后应用 v59–v68 员工主数据链、员工组织视图、考核/规则引擎迁移及 Sprint-10 新增幂等迁移），迁移清单与逐文件 SHA256 见 `evidence/migration-ledger.txt`。

未临时补造“权威表结构”；新增 3 个迁移文件只补齐主体代码已引用、但现有迁移链缺失的列/索引，已纳入候选提交，生产执行需独立审批。

## 三、Schema 指纹

- 数据库：`test_hse_sprint10`
- 基础表：88
- 列：1644
- 索引：519
- 清单行数：3001
- 指纹算法：对 `information_schema.columns` + `table_constraints` + `pg_indexes` 排序清单（UTF-8）计算 SHA256
- 指纹：`4a8da9d271ba0ffecc410437c7013b74975cfe95ea87aed26fb6223ce360584d`
- 清单文件：`evidence/schema-inventory-test_hse_sprint10.txt`

## 四、关键表/列验证

| 对象 | 结果 |
|---|---|
| `roles.is_deleted` | 存在（migrate_rbac 幂等迁移） |
| `users.employee_id/is_deleted/is_locked/failed_attempts/employee_no` | 存在（auth_schema 幂等迁移） |
| `hazards.checker_id/fixer_id` | 存在（v68 既有迁移） |
| `hazards.responsible_dept_id/hazard_source/hazard_record_id/inspection_record_id` | 存在（Sprint-10 新增迁移） |
| `sys_operation_log.user_id/username/description/ip_address/user_agent/status_code` | 存在（Sprint-10 新增迁移） |
| `violation_records.source_type` | 存在（Sprint-10 新增迁移） |
| `hse_assessment_deduction` / `v_employee_org_full` / `hse_assessment_rule.integration_status` | 存在（既有考核/组织迁移补齐后） |
| `accident_attachments` / `accident_versions` | **不存在**，仓库无可执行建表 SQL，事故接口 503 |

## 五、双数据底座依赖判断

本轮未收到双底座工作线交付的权威 Schema 指纹、完整 DDL、迁移版本账本、数据访问契约、Outbox/Worker 契约、错误码与事务边界、文件存储契约。按任务要求未自行重建双底座权威 Schema、Outbox、Worker 或飞书同步机制。

结论：**PostgreSQL 权威 Schema 与双底座接口为 `EXTERNAL_BLOCKED`**；主体系统仅在隔离环境使用现有主体 SQL 迁移链完成可验证部分，不能将隔离库 Schema 冒充双底座权威 Schema。