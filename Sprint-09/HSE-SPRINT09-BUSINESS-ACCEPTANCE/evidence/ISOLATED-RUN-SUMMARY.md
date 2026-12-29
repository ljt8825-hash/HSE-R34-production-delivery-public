# 隔离运行与 Schema 统计（脱敏）

- 隔离实例：`127.0.0.1:55432`，PostgreSQL 17.10，数据目录 `F:/hse-fix08-preview/pgdata`
- 临时库：`test_hse_sprint09`（测试后已 DROP，残留 0）
- 初始化后对象：39 张 public 基表、559 列、183 索引
- 执行 SQL：`scripts/import_schema.sql`（失败于 file_records）、`sql/unified_schema.sql`（失败于 personnel_insurance.employee_id）、`sql/auth_schema.sql`、`sql/v2_document_tables.sql`、`server/sql/pending-approval/20261201_accident_closure_schema.sql`、`sql/migrate_rbac.sql`（种子失败）、`sql/migrate_workflow.sql`、`sql/migrate_notifications.sql`
- 运行：`server/app.js` 原生 Node，`PORT=15809`，`NODE_ENV=development`，合成 `hse_manager` 账号
- 清理：停止 Node 进程；端口 15809 监听数 0；临时库已删除；未连接生产数据库

## 接口冒烟结果（脱敏）

| 请求 | HTTP | 业务结果/原因 |
|---|---|---|
| `GET /api/health` | 200 | `status=ok` |
| `POST /api/auth/login` | 200 | `code=0`，合成账号登录成功 |
| `GET /api/hazards` | 200 | `code=0` 空列表 |
| `POST /api/hazards` | 200 | `code=-1`，`column "checker_id" of relation "hazards" does not exist` |
| `GET /api/personnel` | 200 | `code=0` |
| `GET /api/accidents` | 503 | `SCHEMA_NOT_READY`，缺 `accident_attachments, accident_versions` |
| `GET /api/violations` | 200 | `code=-1`，缺 `hse_assessment_rule` 等 |
| `GET /api/mobile/v1/todos` | 503 | `IDENTITY_LOOKUP_FAILED`，缺 `users.employee_id` |
| `GET /api/core/roles` | 500 | 缺 `roles.is_deleted` |
| `GET /api/core/users` | 403 | `adminOnly` 预期拒绝（`hse_manager`） |

未在公开包中保存登录令牌、合成密码原文或任何生产秘密。