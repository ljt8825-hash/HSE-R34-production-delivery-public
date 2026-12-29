# Sprint-11 工作线 A · 事故闭环 E2E 报告（A1）

- 工作线：HSE-SPRINT11-WP-A-ACCIDENT-VIOLATION / A1（事故）
- 分支：`sprint11/wp-a-accident-violation`（worktree `F:\hse-sprint11\worktrees\wp-a-accident-violation`）
- 基线 HEAD：`797b607cbdef6a12f4dba7f7d12eaeb241499e97`（Sprint-10 候选 tip）
- 本次提交：`e045735dccb9ed7ab0cab2d0a8619b14d03f292b`
- 证据目录：`F:\hse-sprint11\evidence\wp-a-accident-violation\`
- 报告日期：2026-12-29

## 一、结论与状态

| 验收项 | 状态 | 说明 |
|---|---|---|
| 解除 GET /api/accidents 503 SCHEMA_NOT_READY（缺 accident_attachments / accident_versions） | PASS | 迁移补齐附属台账表后，列表/详情接口 200；缺表时服务 fail-closed 不静默降级。 |
| 候选迁移 DDL + 回滚 SQL（隔离、幂等、IF NOT EXISTS） | PASS | 隔离库实测 apply → rollback → apply 全部成功。 |
| 事故登记 → 附件关联 → 责任分派 → 整改反馈 → 复查 → 关闭 → 版本/审计回读 | PASS | 事故 id=2 全链路真实走通，附件元数据、版本快照、操作日志均落库并回读一致。 |
| 事务 / 权限边界 / 附件元数据 / 持久化 / 重启后回读一致 | PASS | 见第四节、第六节。 |

**总体状态：PASS（结构补齐 + 真实 E2E 闭环通过；无未闭环事故环节）。**

> 状态口径：本报告仅使用 PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED。代码通过 ≠ 生产 READY；本次仅在隔离库与隔离 Express 上验证，未触碰生产数据库、未部署、未切流。

## 二、环境边界（偏离与说明）

- 隔离 PostgreSQL：`127.0.0.1:55432`（PG17，用户 postgres，本地 trust 无密码），库名 `test_hse_sprint11_e2e`（由 Sprint-10 E2E dump `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump` 经 `pg_restore --no-owner --no-privileges --exit-on-error` 恢复，退出码 0）。
- 端口避让：15811 / 15812 已被其它 WP 占用，本线 Express 使用 **15813**（`PORT=15813`）。
- 隔离实例说明：55432 上为健康实例（数据目录 `F:/hse-sprint07/pgdata`）；另一处于 crash recovery 的 `F:/hse-fix08-preview/pgdata` 挂在 55499，未依赖。未连接 5432 或任何腾讯云/生产库。
- 合成账号：`sprint11_admin`（admin，employee_id=3）、`sprint11_manager`（hse_manager，employee_id=4）、`sprint11_employee`（employee，employee_id=5，仅用于权限负向）。合成密码 `Sprint11-Test-2026`；`.env` 为本地 gitignored，未提交、未上传。
- Express 工作目录：`server/`，启动命令 `node app.js`；健康检查 `GET /api/health` 返回 `code=0`。

## 三、迁移实测（apply → rollback → apply）

新增候选迁移（未审批，生产执行须走独立审批 + 留痕 + 验收）：

- 应用：`server/sql/pending-approval/20261229_accident_aux_tables.sql`
- 回滚：`server/sql/pending-approval/rollback/20261229_accident_aux_tables_rollback.sql`

实测过程（库 `test_hse_sprint11_e2e`）：

1. apply#1：`COMMIT`；既有表/列/索引 `IF NOT EXISTS` 跳过（NOTICE 见 `migrate-apply-1.log`）。
2. rollback：删除 `accident_attachments` / `accident_versions` / `accident_investigations` 及其索引；保留 `accident_rectifications` 与 `accidents` 摘要列（`migrate-rollback-1.log`、`migrate-rollback1-tables.txt`，回滚后仅剩 `accident_rectifications`）。
3. apply#2：三张附属表 + 整改台账表重建，`COMMIT`（`migrate-apply-2.log`、`migrate-apply2-tables.txt`）。

回滚后在库内确认保留的表：

```
accident_rectifications
```

二次 apply 后库内事故相关表：

```
accident_attachments
accident_investigations
accident_persons
accident_rectifications
accident_versions
accidents
```

迁移要点：
- 幂等：`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`，可重复执行；不修改历史列类型/语义、不删除、不回填业务数据。
- 单事务：`BEGIN; ... COMMIT;`，结构缺失即整体回滚，不产生半套结构。
- 回滚保留 `accident_rectifications`（整改台账）与 `accidents.investigator / investigation_process` 摘要列，避免丢失整改记录与历史证据；如需彻底清理这两类列须单独评估。

## 四、事故 E2E 步骤与证据索引

被测对象：事故 id=2，事故号 `SG-2026-002`，等级「一般」，类型「其他伤害」，调查摘要三字段齐全（调查负责人 / 调查过程 / 原因分析）。

| 步骤 | 接口（admin token） | 结果 | 证据 |
|---|---|---|---|
| 0. 健康检查 | `GET /api/health` | HTTP 200 `code=0` | `express-out-restart*.log` |
| 1. 列表（解除 503 后） | `GET /api/accidents` | HTTP 200，含 dump 自带事故 id=1 与本次 id=2 | `accidents-list-initial.json` |
| 2. 登记 | `POST /api/accidents` | HTTP 200，创建事故 id=2，`investigationStatus=complete`（3/3），`status=processing` | `accident-create.json` |
| 3. 附件上传/关联 | `POST /api/accidents/2/attachments`（multipart `file`，PDF） | HTTP 200，附件 id=1，元数据：原始名 `test-attachment.pdf`、类型 `document`、大小 202、版本 `1.0`、上传人 `sprint11_admin`、`is_latest=true` | `accident-attachment-upload.json` |
| 4. 附件回读 | `GET /api/accidents/2/attachments` | HTTP 200，1 条附件，元数据与落库一致 | `accident-attachments-list.json` |
| 5. 整改措施创建 | `POST /api/accidents/2/rectifications` | HTTP 200，rid=1，状态「待整改」，责任单位/责任人/期限落库 | `accident-rect-create.json` |
| 6. 整改反馈（提交验证） | `POST /api/accidents/2/rectifications/1/submit` | HTTP 200，状态「待验证」，实施情况落 `implement_note`，`submitted_at` 落库 | `accident-rect-submit.json` |
| 7. 复查验证 | `POST /api/accidents/2/rectifications/1/verify` | HTTP 200，`result=pass` → 状态「已通过」，`verified_by=sprint11_manager`，`verified_at` 落库 | `accident-rect-verify.json` |
| 8. 结案 | `POST /api/accidents/2/close` | HTTP 200，`status=closed`（已结案），`closeDate=2026-12-29` | `accident-close.json` |
| 9. 版本履历回读 | `GET /api/accidents/2/versions` | HTTP 200，2 条版本：`create`（创建事故记录）+ `status`（事故结案），含 before/after 快照 | `accident-versions.json` |
| 10. 整改措施回读 | `GET /api/accidents/2/rectifications` | HTTP 200，1 条「已通过」，提交人/验证人/时间齐全 | `accident-rect-list.json` |

### 4.1 数据库回读（持久化核验）

证据：`accident-db-readback.txt`（psql，库 `test_hse_sprint11_e2e`）。

- `accidents`：id=2，`accident_no=SG-2026-002`，`status=已结案`，`level=一般`，调查三字段齐全，`reporter_id=3`，`close_date=2026-12-29`。
- `accident_attachments`：1 条，`original_name=test-attachment.pdf`，`file_type=document`，`file_size=202`，`version=1.0`，`uploaded_by=sprint11_admin`，`is_latest=t`。
- `accident_versions`：2 条（id=1 create / id=2 status），`changed_by`、`change_summary`、`created_at` 齐全。
- `accident_rectifications`：1 条「已通过」，`responsible_team`、`responsible_person`、`verified_by`、`submitted_at`、`verified_at` 齐全。

### 4.2 审计 / 操作日志回读

证据：`accident-audit-log.txt`（`sys_operation_log`，module=`accidents`）。本次事故链路 6 条操作：

| action | 描述 |
|---|---|
| create | 创建事故记录 |
| upload_attachment | 上传事故附件 事故ID=2 |
| create | 事故#2 新增整改措施#1 |
| submit | 事故#2 提交整改措施#1 |
| verify | 事故#2 验证整改措施#1 → 已通过 |
| close | 事故#2 结案 |

## 五、权限边界（负向验证）

| 场景 | 账号/令牌 | 接口 | 结果 | 证据 |
|---|---|---|---|---|
| 非管理员/非 hse_manager 写事故 | `sprint11_employee`（employee） | `POST /api/accidents` | HTTP 403 `权限不足，无法执行此操作`，未写入 | `accident-permission-deny-employee.txt` |
| 未认证 | 无 Bearer | `GET /api/accidents/2` | HTTP 401 `未提供认证令牌` | `accident-permission-deny-anon.txt` |

- 写端点路由闸门：`requireRole('admin', 'hse_manager')`（`server/routes/accidents/main.js`）；读端点 `ACCIDENT_READER`。
- 事故闭环状态机在服务层强制：仅「处理中」可结案；调查完整性（摘要/结构化台账）与全部整改措施验证通过为结案硬条件；已结案不得再新增/修改整改措施。

## 六、重启一致性

Express 重启后（PID 记录于 `express.pid`），重新登录并回读事故 id=2：

- `GET /api/accidents/2`：仍为 `closed / 已结案`，调查状态 `complete(3/3)`，字段与关闭时一致（`accident-detail-after-restart.json`）。
- `GET /api/accidents/2/attachments`：1 条附件，元数据一致（`accident-attachments-after-restart.json`）。
- `GET /api/accidents/2/versions`：仍为 2 条版本履历（`accident-versions-after-restart.json`）。

结论：事故主记录、附件元数据、版本快照在服务重启后回读一致，持久化由 PostgreSQL 承载，未依赖内存态。

## 七、定向单测

证据：`targeted-jest.log`。事故 + 三违相关 8 个套件、56 用例全部通过（NODE_ENV=test，不连业务库）：

- `accidentBusinessClosure.unit.test.js`
- `accidentCloseMemory02.unit.test.js`
- `accidentFix01.unit.test.js`
- `accidentInvestigation02.unit.test.js`
- `accidentInvestigationCloseGuard02.unit.test.js`
- `lineC-accident-schema-degradation.unit.test.js`
- `w2-b-violation-identity.unit.test.js`
- `employee-violations-lookup.unit.test.js`

## 八、代码位置与关键调用链

- 结构探测 / fail-closed：`server/services/accidentService.js`（`requireRuntimeSchema` / `REQUIRED_SCHEMA`，缺表返回 503 SCHEMA_NOT_READY，不静默降级）。
- 路由绑定：`server/routes/accidents/main.js`（附件 / 版本 / 调查台账 / 整改 submit-verify / close）。
- 控制器：`server/controllers/accidentController.js`；服务：`server/services/accidentService.js`。
- 附件上传中间件：`server/middleware/upload.js`（document 类型白名单 .pdf/.doc/.docx + MIME/魔数校验）。
- 审计：`server/routes/audit.js`（`auditLog` → `sys_operation_log`）。

## 九、失败、缺口与未闭环项

- 本线事故闭环无未闭环项。
- 遗留说明（不阻断事故闭环）：
  - `accident_investigations` 结构化调查台账在本次 E2E 中经摘要三字段路径判定完整；结构化记录路径代码已接线（`POST /:id/investigations` 等），本次未单独构造结构化调查记录。
  - 迁移为待审批候选，未在生产执行；生产执行前须复核列名/索引与生产现状一致并走审批留痕。
- 未做：生产库校验、生产部署/切流、飞书/对象存储真实链路（本次附件落本地 `uploads/documents/`，仅元数据入 PG）。
