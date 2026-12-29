# 隔离 PostgreSQL 与真实 E2E 数据库证据（Sprint-10）

环境：本机隔离 PostgreSQL 17.10，`127.0.0.1:55432`；数据库 `test_hse_sprint10_e2e`；真实 Express 进程端口 15811。
说明：为验证事故辅助表逻辑，仅本地测试库使用了 `test-fixture-accident-tables.sql`（非权威生产 DDL）。本机演练不能冒充生产验证。

## 1. 迁移账本（schema_migrations）

| version | name | sha256 |
|---|---|---|
| 001 | 001_r03_core_tables.sql | f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01 |
| 005 | 005_r04_t0b_pkg4_attachment_gc.sql | 5d3812e5655c5fa4e90478aab4b3e729de7c4120cf80e2a04e792917806daf63 |
| 006 | 006_r04_dual_deploy_audit_table.sql | 8855c74be3bb716876823cfa7a2512ab40dc0229757e696c05697bd60c718fb9 |
| 007 | 007_r04_legacy_migration_ledger.sql | a81289efdfab25062fda9ac6b8ac630900998f789beb782ad283000fa4fe4431 |
| 008 | 008_r04_legacy_batch_partial_status.sql | ba7da4ea825056e7d20608ac0abc1655b36d9a4d095943fe5dac563795f82f5f |
| 009 | 009_r04_legacy_batch_status_width.sql | f8031813aefa5e8a9d15ffe93ca46cd43b9882bc688d5647b01c4f1b9e7eef04 |
| 010 | 010_r04_mobile_v1_operations.sql | e081c317b0e6dbec66dc86d8c57e917b1d50c1d306c30c10cc182e2c52218c4b |

## 2. 迁移/修复后数据库快照与 E2E 终态

- public 基表 166、列 3035、索引 866、public 约束 331
- hazards=1（`id=1, status=closed, review_result=pass, reviewer_id=2`）
- hazard_versions=8（rectify、submit_review、review、close 及对应 status_change）
- violation_records=1（`checkSource=company` 创建成功）
- accidents=1、accident_investigations=1
- sys_operation_log=11（auth/login、hazards 5、violations 2、accidents 2 等）
- users=3（原 admin、被测 sprint10_admin、sprint10_manager）
- 员工-用户绑定：sprint10_admin→employee 1；sprint10_manager→employee 2（hse_manager）

## 3. 权限/身份实际响应

- `sprint10_admin` 登录成功；`GET /api/core/users`、`GET /api/core/roles` 成功
- `sprint10_manager` 登录成功；`GET /api/core/users` → HTTP 403 `权限不足，无法执行此操作`；`GET /api/hazards` → HTTP 200
- `GET /api/mobile/v1/todos`（admin 未绑定微信）→ HTTP 401 `WECHAT_BINDING_REQUIRED`

## 4. 修复前后真实接口对比

| 接口/场景 | 修复前 | 修复后 |
|---|---|---|
| `POST /api/hazards` | `column "checker_id" of relation "hazards" does not exist` | 创建成功，后续 rectify→submit-review→review→close 全 code=0 |
| `GET /api/accidents` | `column accidents.handler_id does not exist`（返回 code -1） | `查询成功`，返回列表 |
| `POST /api/accidents` | `503 SCHEMA_NOT_READY`（缺 casualties/injuries，且缺多列） | 创建成功，accidentNo=SG-2026-001 |
| `POST /api/accidents/1/investigations` | 依赖表/列缺失 | 调查记录已新增（id=1） |
| `GET /api/violations` | 缺 `hse_assessment_rule` / `integration_status` | `查询成功`，返回列表 |
| `POST /api/violations` | 来源校验/表缺失失败 | `checkSource=company` 创建成功 id=1 |

## 5. 已知非阻塞告警（不得当 PASS 掩盖）

- `employee.employment_relation` 列缺失：三违检查人组织行查询失败后降级；需权威 Schema/DBA 收口。
- `hse_assessment_event_log` 表缺失：月度考核事件日志降级；不影响三违记录落库，需收口。
- `PYTHON_PATH` 未设置：智能导入功能不可用（启动告警）。
- `accident_attachments`/`accident_versions`/`accident_investigations`：本机 fixture 建表；生产权威 DDL 未交付。

## 6. 备份/恢复演练

- dump：`test_hse_sprint10_e2e.dump`，1,052,699 bytes
- SHA256：`b4cdf2f883f27ec14df8bfc2b18e76b17ba5238d2701547e294d2ac22a552ebc`
- 恢复库 `test_hse_sprint10_restore` 与源库计数一致：166/3035/7/1/8/1/1/1/11/3（表/列/migrations/hazards/versions/violations/accidents/investigations/audit/users）
