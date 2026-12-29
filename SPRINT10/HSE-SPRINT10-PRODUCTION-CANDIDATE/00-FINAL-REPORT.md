# HSE-Sprint-10 生产候选最终报告

**最终交付状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
**最终准入判定：`PASS_WITH_GAPS`（未达到 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`，不得据此授权生产部署）**

生成时间：2026-12-29（Asia/Shanghai）

## 1. 最终候选代码坐标

- 仓库：`ljt8825-hash/HSE`（本机工作树 `F:\hse-sprint10\worktrees\sprint10-mainline`）
- 唯一生产候选分支：`integration/hse-sprint10-production-candidate`
- HEAD：`32f581b8ad9e33f25ba941eea20cefd477b3868c`
- Tree：`e9743593f1178a16850dad955fc2a4c8156e54d7`
- Parent：`bfa9046f2ee3a5a25a9915430cef439d6ca945c7`（合并提交；其父为 Sprint-10 主体提交 `2664b62` 与 FIXUP02 链 `33374a5dd0c768e60d17ece48b5f53a35556099a`）
- 工作区状态：clean（测试临时改写的 `fix09-unit-evidence.json` 已恢复）
- 受控 bundle：`HSE-CANDIDATE-SPRINT10.bundle`，119,846,929 bytes，SHA256 `8675f53d70b423b3fadc607f08350eea131001a9aa61f905726433981f50686d`；`git bundle verify` 通过（complete history）。

两条基线分别核验（详见 `evidence/baseline-objects.txt`）：

| 代码链 | 分支 | HEAD | Tree | Parent | 结果 |
|---|---|---|---|---|---|
| Sprint-09 主体 | `integration/hse-sprint09-business-acceptance` | `52b0b51c78251c0b06f448355f9d40e2106c90e3` | `6008d82e1be0724841004f7081e6c0ffbde5db66` | `ffc18173aedfd73a5518cda8969eae74e06e4185` | 对象存在、坐标一致 |
| 双底座 FIXUP02+FIX09 | `local/hse-production-readiness-fixup02-fix09` | `33374a5dd0c768e60d17ece48b5f53a35556099a` | `14701d028b7df3fa120bc5f0a69e5346a5b02e1d` | `cff96eaf72c390ea54f54c3c5724a1e19482e7c5` | 对象存在、坐标一致 |

两链共同 merge-base：`69d1bfc10a0234c0df5f4021c9e970f543839fd4`；原分支及历史提交均保留，未修改 `main`、未修改或合并 PR #7。FIXUP02 原始 bundle 保持原样未重打包。

## 2. 本轮真实修复

1. **数据库端口保护绕过（P0-A）**：6 个脚本（`check-outbox-reconciliation.cjs`、`check-t3-schema-status.cjs`、`run-r03-pg-suite.cjs`、`verify-inspection-hazard-concurrency.js`、`verify-inspection-hazard-persistence.js`、`verify-w5-runtime.js`）显式要求 `R03_TEST_PG_PORT`/`DB_PORT`，拒绝缺失、非整数、越界及 5432，不再回落默认端口。
2. **RBAC Schema/种子**：`sql/auth_schema.sql` 幂等补 `users.is_deleted/is_locked/failed_attempts/employee_id/employee_no`；`sql/migrate_rbac.sql` 补 `roles.is_deleted` 并修复“菜单管理”种子列数不匹配。
3. **用户管理真实 SQL 缺陷**：`server/routes/system-mgmt.js` 的插入用户/重置密码列名由 `password` 改为 `password_hash`。
4. **隐患核心字段**：`sql/sprint10_hazard_core_columns.sql` 在原有 4 列基础上补充隔离 E2E 实测缺失的 `checker_id`、`fixer_id`，否则 `POST /api/hazards` 直接报列不存在。
5. **事故核心字段**：`sql/sprint10_accident_core_columns.sql` 补齐列表/创建 SQL 依赖但正式迁移链缺失的字段（`handler_id`、`accident_no`、`involved_person_role`、`responsibility_team_id/team`、`accident_category/nature/nature_level3`、`party_dept(_id)`、`party_supervisor(_id)`、`report_group`、`rectification_deadline_days`、`related_hazard_id/emergency_id`、`casualties`、`injuries`）。修复前列表报 `accidents.handler_id does not exist`，创建报 `SCHEMA_NOT_READY`。
6. **三违核心字段**：`sql/sprint10_violation_records_source_type.sql` 补 `source_type`；`sql/sprint10_sys_operation_log_columns.sql` 补操作审计字段并回填。
7. **双底座能力整合**：合并 FIXUP02+FIX09 两提交（历史迁移 `voided` 状态保护、PC 培训活动作废入口 `POST /api/training/activities/:id/void`、受控 CLI `void-activity.cjs`、mock storage loopback 约束），并合并 FIXUP03 CLI 安全收口（`HSE_ADMIN_API_BASE` 纯 origin、local/test 仅 loopback、production 必须 HTTPS+精确 hostname allowlist+`--confirm-production`、`redirect:error`+15s 超时、错误脱敏），合并没有冲突。
8. **测试与审计同步**：T3 Schema 兼容审计 JSON 重新生成（occurrences=3419）。

未做大规模重构，也未通过删除失败日志、跳过测试或降低门禁获取 PASS。

## 3. 实际测试与真实 PG 证据

### 3.1 全量 Jest（最终候选 HEAD）
- 命令：`cd server && npx jest --runInBand`
- 结果：**165 suites / 165 passed，2766 tests / 2766 passed，0 failed，172.668s**；退出码 0。
- 日志：`evidence/logs/jest-full-sprint10.log`（真实数据库：未使用；Jest 为 Mock/静态单测，不冒充生产或真实外部环境验证）。

### 3.2 合并后定向测试（保留失败前证据）
- 首轮 5 个定向套件：66 passed / 2 failed，全部失败来自 T3 审计 JSON 未同步（新增 SQL 文件导致文件计数变化），保留日志 `evidence/logs/jest-sprint10-targeted-post-merge.log`。
- 重新生成审计 JSON 后复跑 `r04-t3-schema-compat-audit.unit.test.js`：**22/22 PASS**，日志 `evidence/logs/jest-sprint10-schema-audit-rerun.log`。

### 3.3 本机真实 Express + 隔离 PostgreSQL 17（55432 端口）
- 环境：`test_hse_sprint10_e2e`，全新建库；应用 `scripts/import_schema.sql`、`sql/*`、`server/sql/*`、`run-migrations.cjs --up`（001/005/006/007/008/009/010 全部 applied），并执行本报告第 2 节迁移文件与**仅用于本地测试的**事故三辅助表 fixture（`test-fixture-accident-tables.sql`，非权威生产 DDL）。
- 真实链路结果（`evidence/logs/express-sprint10-e2e.*.log`，JWT 已脱敏）：
  - 登录：`sprint10_admin`（admin，employee_id=1）成功；`sprint10_manager`（hse_manager，employee_id=2）成功。
  - **隐患闭环**：`POST /api/hazards` → `PUT /api/hazards/1/rectify` → `submit-review` → `review(pass)` → `close` 全部 code=0；DB 终态 `closed / reviewer_id=2 / review_result=pass / rectification=已更换防护设施，整改完成`；`hazard_versions=8` 条、隐患模块操作审计 5 条，事务内写入。
  - **三违**：`GET /api/violations` 由 500/失败修复为成功；`POST /api/violations`（`checkSource=company`）成功落库 `violation_records=1`，产生 `create`/`check_source_authority` 审计。
  - **事故**：`GET /api/accidents` 由 500（`handler_id` 缺列）修复为成功；`POST /api/accidents` 成功生成 `SG-2026-001`；`POST /api/accidents/1/investigations` 成功落库 1 条调查记录。
  - **身份与权限**：hse_manager 访问 `GET /api/core/users` 返回 403（符合 adminOnly）；访问 `GET /api/hazards` 返回 200；移动端 `GET /api/mobile/v1/todos` 未绑定微信返回 401 `WECHAT_BINDING_REQUIRED`（fail-closed，无绕过）；token 签发早于绑定的校验逻辑存在。
  - **审计**：`sys_operation_log` 共 11 条，包含 login/create/close/review/submit_review 等动作。
- **非阻塞已知告警**：`employee.employment_relation` 列缺失导致三违检查人组织行查询失败后降级；`hse_assessment_event_log` 表缺失导致月度考核事件日志降级（不影响三违记录落库）；`PYTHON_PATH` 未设置导致智能导入不可用。均记录为缺口而非 PASS。

### 3.4 隔离备份/恢复演练（非生产）
- 源库：`test_hse_sprint10_e2e`；`pg_dump -Fc` exit 0；dump **1,052,699 bytes**，SHA256 `b4cdf2f883f27ec14df8bfc2b18e76b17ba5238d2701547e294d2ac22a552ebc`。
- `createdb test_hse_sprint10_restore` exit 0；`pg_restore --no-owner --exit-on-error` exit 0。
- 恢复前后逐项一致：表 166、列 3035、`schema_migrations=7`、hazards=1、hazard_versions=8、violation_records=1、accidents=1、accident_investigations=1、sys_operation_log=11、users=3。

## 4. 最终验收 11 问

1. **主体系统哪些模块真实可用？** 隔离 PG+真实 Express 下，登录/权限、用户与角色列表、隐患完整闭环、三违登记与列表、事故登记/列表/调查记录写入、审计落库真实可用。其余未逐一做真实环境 E2E。
2. **隐患闭环是否真实通过隔离 PG E2E？** 是。discovered→processing→pending_review→pass→closed 全链路成功，审计与版本记录同事务落库。
3. **事故、三违等首批模块是否真实可用？** 在补列与本机 fixture 下，事故登记/列表/调查记录、三违登记/列表已真实落库。**事故辅助三表 DDL 为本地测试 fixture，不是权威生产 Schema，生产可用性仍受 P0-B 权威交付阻断。**
4. **PC 管理端是否真实联调通过？** 后端 API 链路真实通过；本轮未启动 Vben 前端浏览器端到端联调，PC 页面级联调尚未验证，不得宣称通过。
5. **双底座是否已接入权威 Schema？** 否。已整合 FIXUP02+FIX09 代码能力并使用其迁移账本（7 条已应用），但双底座权威 DDL/Schema 指纹/事务边界与错误码交付未取得；本报告不擅自宣称其权威性。
6. **权限和员工身份是否正确？** 已验证 admin/hse_manager 角色差异（403/200）、用户-员工绑定、移动端未绑定微信 401 拒绝、复查/关闭操作人取登录态且禁止冒用；完整角色矩阵与真实微信绑定仍待外部环境验证。
7. **生产环境是否兼容？** 未验证（无生产访问；未执行只读盘点）。需按 `DEPLOYMENT-RUNBOOK.md` 由运维执行核心只读命令后确认 Ubuntu/Node/npm/Git/PG/Nginx/PM2/systemd/证书/实际部署版本兼容性。
8. **备份恢复和回滚是否具备可执行证据？** 本机隔离演练具备可复现证据（见 3.4）；生产级备份、生产隔离恢复与生产回滚尚未执行，只有手册与命令清单，不能冒充生产演练。
9. **尚有哪些必须由 DBA/运维/双底座提供方/业务负责人解决的问题？**
   - 双底座提供方：交付权威 Schema/DDL 指纹、迁移账本、Outbox/Worker 契约、附件接口契约、事务边界和错误码；确认事故三辅助表及新增补列是否纳入权威 DDL。
   - DBA：批准并执行 `sql/sprint10_*.sql` 与 7 条迁移的受控生产执行方案（现有 `run-migrations.cjs`/`r04-legacy-migration.cjs` 仅允许 `test_*`/`*_test` 库，需受控生产包装器或审批后的 psql 逐文件事务 + 账本）；生产备份与隔离恢复；补 `employee.employment_relation` 与考核事件日志表等漂移项。
   - 运维：生产只读盘点、Node/PG 版本兼容、Nginx/HTTPS/进程/部署目录/H5 现状、秘密注入、监控与冒烟执行。
   - 业务负责人：确认首批上线范围（三违来源/权限、事故字段与调查台账、附件是否首批、微信/H5/飞书实时同步是否延后）及历史数据迁移口径。
10. **哪些功能可以在上线后完善？** 非关键页面与报表、图形化作废界面、非关键小程序交互、视觉优化、H5/小程序分阶段开放、飞书实时同步与 COS 附件（若首批安全关闭）、非关键统计与体验优化。
11. **是否已经形成唯一生产候选版本？** 已形成唯一候选分支与完整代码坐标，但仅为 `PASS_WITH_GAPS`，**不是 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`**，待 ChatGPT 独立验收及上述阻断关闭。

## 5. 十项状态分开报告

| 状态项 | 结论 |
|---|---|
| 1. 代码修复状态 | `FIXED_WITH_GAPS`：主体缺陷与 FIXUP02 能力已提交；仍有 Schema 漂移待权威确认 |
| 2. 本机集成测试状态 | `PASS`：真实 Express + 隔离 PG 核心链路；全量 Jest 165/2766 PASS |
| 3. 候选代码独立复现状态 | 本报告提交 ChatGPT 独立复现；本机未冒充独立验收 |
| 4. ChatGPT 独立验收状态 | `PENDING` |
| 5. 外部真实环境验证状态 | `EXTERNAL_BLOCKED`（飞书/COS/微信均无测试凭据，未验证） |
| 6. 生产环境只读核查状态 | `NOT_VERIFIED`（无生产访问；已提供最小只读命令清单） |
| 7. 生产备份恢复演练状态 | `NOT_VERIFIED`；仅本机隔离演练 PASS |
| 8. 业务规则确认状态 | `PARTIAL_PENDING_BUSINESS_OWNER` |
| 9. 生产准入状态 | `PASS_WITH_GAPS`（生产 `NOT_READY`） |
| 10. 用户生产发布授权状态 | `NOT_AUTHORIZED`（前九项均不构成生产部署授权） |

## 6. 最短关闭路径（至 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`）

1. 双底座提供方交付并签字确认权威 Schema/迁移/Outbox/附件契约；比对本轮 `sql/sprint10_*.sql` 与事故辅助表差异。
2. 运维执行 `DEPLOYMENT-RUNBOOK.md` 的只读盘点，回传脱敏结果，完成 Node/PG/Nginx/秘密注入兼容确认。
3. DBA 批准生产迁移包装器与备份/恢复/回滚方案，并在生产批准窗口执行迁移前备份与隔离恢复验证。
4. 业务负责人书面确认首批上线范围与关闭项（H5/小程序/飞书/COS 分阶段）。
5. 在测试租户完成飞书、COS、微信最小验证（`EXTERNAL-DEPENDENCIES.md`）。
6. 执行生产候选冒烟测试并由用户另行给出生产发布授权。

## 7. 安全边界声明

本轮未部署生产、未重启生产服务、未修改生产环境变量、未连接生产 PG、未执行生产迁移/导入/删除/切流、未修改生产飞书/COS、未覆盖 D 盘原始小程序、未修改 main/PR #7、未合并任何 PR。公开证据中已排除 JWT、密码哈希与含敏感值的日志。

