# WP-A 隐患权威闭环真实 PG 正向验证报告（AUTHORITATIVE-HAZARD-PG-E2E）

- 任务：HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01 / WP-A（隐患权威闭环真实 PG 正向 E2E）
- 执行时间：2027-01-02（Asia/Shanghai）
- 工作树：`F:\HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01\worktrees\wt-a`
- 分支：`fix/recheck-a-hazard-loop`
- 结论：**PASS**（真实 PostgreSQL 隔离库，12/12 集成用例通过；相关隐患单测 154/154 通过；生产代码零改动）
- 本轮收紧：复查/关闭身份均为本轮 RUN_ID 专用账号，不依赖 stage1 种子账号；专用账号的 users/login_attempts/审计/履历/事件全部按 RUN_ID 精确清理，残留核验为 0。

---

## 1. Git 基线 / 最终状态

| 项 | 值 |
|---|---|
| 基线 HEAD | `f1517b8996484d9effd83282116a7981562f5d5e` |
| 基线 Tree | `69b27da1382cf8d293670369d9e6658b9858dd98` |
| 基线 Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 最终 HEAD | `a21638df703207aba47139605fb67d9ad5ee1707` |
| 最终 Tree | `f532ac8e97ca5fe6b0591077189f547395000dd7` |
| 最终 Parent | `f1517b8996484d9effd83282116a7981562f5d5e`（=基线 HEAD） |
| 提交说明 | `test(recheck-a): authoritative hazard loop real-PG E2E with run-scoped reviewer/closer` |
| 相对基线改动 | 仅新增 1 个测试文件，691 行插入；**未修改任何生产源码** |
| 工作树状态 | clean（无未跟踪/未提交的生产文件） |
| Push | **未 push**（仅本地提交，符合任务边界） |

改动文件清单：
- `server/__tests__/final-recheck-authoritative-hazard-loop.integration.test.js`（新增，691 行）

## 2. 隔离测试库与初始化证据

### 2.1 连接与命名

- 数据库：`test_recheck_a_01`（满足 `test_` 命名门控；未连接/写入任何生产 PG 或非 `test_` 库）
- 主机/端口：`127.0.0.1:55437`，用户 `postgres`，trust 占位密码
- 全程断言 `current_database() = test_recheck_a_01`（测试 beforeAll 内显式校验）
- 未执行任何 DROP 其他库的操作

### 2.2 初始化方式（正式迁移链）

使用既有脚本 `server/scripts/local-test-bootstrap.ps1`：读取 `server/db/migrations/bootstrap-manifest.json` 的 `preconditionsExternal` + stage1 `legacy_base_init` 文件（54 个 stage1 SQL），再运行 `server/db/migrations/run-migrations.cjs --up` 正式链 `applyUpCore`（001、005~014），随后训练表幂等 DDL、pending-approval 漂移 SQL、本地种子账号。

bootstrap 汇总（日志：`logs/bootstrap/bootstrap-test_recheck_a_01-20270102-160521.log`）：
- `steps=70 database=test_recheck_a_01 tables=199 views=13 elapsed_ms=72955`

### 2.3 正式迁移账本（ledgerCount=11，全部 applied）

`node db/migrations/run-migrations.cjs --status` 输出（保存于 `logs/bootstrap/ledger-status.json`）：

| version | 文件 | sha256 | applied |
|---|---|---|---|
| 001 | 001_r03_core_tables.sql | f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01 | true |
| 005 | 005_r04_t0b_pkg4_attachment_gc.sql | 5d3812e5655c5fa4e90478aab4b3e729de7c4120cf80e2a04e792917806daf63 | true |
| 006 | 006_r04_dual_deploy_audit_table.sql | c445f4cbfa697eace58190bdf75f6873380a88819fa3de35e40a043050bfeb90 | true |
| 007 | 007_r04_legacy_migration_ledger.sql | a81289efdfab25062fda9ac6b8ac630900998f789beb782ad283000fa4fe4431 | true |
| 008 | 008_r04_legacy_batch_partial_status.sql | ba7da4ea825056e7d20608ac0abc1655b36d9a4d095943fe5dac563795f82f5f | true |
| 009 | 009_r04_legacy_batch_status_width.sql | f8031813aefa5e8a9d15ffe93ca46cd43b9882bc688d5647b01c4f1b9e7eef04 | true |
| 010 | 010_r04_mobile_v1_operations.sql | e081c317b0e6dbec66dc86d8c57e917b1d50c1d306c30c10cc182e2c52218c4b | true |
| 011 | 011_legacy_core_schema.sql | e741437ac271526f3ba857928a3c2726e519b997f6ee4f6eb1cb29714cf011fa | true |
| 012 | 012_runtime_module_tables.sql | 286258ed1943a327ed669981fcef8a6b2b43db70826551e4b3661fe74a7ffcc6 | true |
| 013 | 013_legacy_schema_upgrade_compat.sql | 0829c7da36fa67e7daed275cbdc284a02bdba8e6660f944d37d4a33a99d29131 | true |
| 014 | 014_rule_engine_observability_columns.sql | 7243e9994dc2ddb5925de223a0442c5ea7ed306ba88d49c6294e5e3ece62dae5 | true |

- 关键表已就绪：`hazards`、`hazard_versions`、`hazard_attachments`、`sys_operation_log`、`users`、`employee`、`employee_assignment`、`hse_org_unit`、`hse_events`、`login_attempts`。
- 表清单快照：`logs/bootstrap/table-inventory.txt`（199 张基表）；终态盘点：`logs/db-final-inventory.txt`（tables=199, views=13）。

## 3. 测试身份与 RUN_ID

- 本轮 RUN_ID：`RCA-A-1798878203011`（每个进程运行时以 `RCA-A-<Date.now()>` 生成唯一前缀，贯穿用户/员工/组织/隐患/审计/事件标题）
- 被测链路（全部真实 Express + 真实路由 + 真实 service + 真实 PG，无 hazardService/DB mock）：
  `express.json()` → `/api/auth` 真实登录 → `authMiddleware` → `/api/hazards` 真实路由 → `hazardService` → PostgreSQL
- 本轮专用账号（均 bcryptjs 真实密码哈希 + 真实 `/api/auth/login` 拿 JWT；**不复用 `qa_admin`/`qa_hse` 等 stage1 种子账号**）：

| 角色 | 用户名 | 库内 id | DB role | 用途 |
|---|---|---|---|---|
| 复查人 | `${RUN_ID}-reviewer` | 28 | `admin` | 执行 review(pass)，断言落库 reviewer_id/审计身份 |
| 关闭人 | `${RUN_ID}-closer` | 29 | `hse_manager` | 执行 close，断言落库 closed/审计身份 |
| 生产 A | `${RUN_ID}-prod-a` | 26 | `production` | 组织 A，创建/整改/提交复查 |
| 生产 B | `${RUN_ID}-prod-b` | 27 | `production` | 组织 B，跨组织拒绝用例 |

> 公司级角色（admin/hse_manager）不落入行级组织范围；复查/关闭账号未绑定员工身份，服务层 `resolveHazardActor` 仅取 `req.user`，未做员工绑定 fail-closed。

## 4. 场景与实际断言结果（12 项，全部通过）

| # | 场景 | 实际响应 / 落库值 | 结果 |
|---|---|---|---|
| 1 | production A 创建隐患（POST /api/hazards，请求体伪造 responsible_dept_id=B） | HTTP 200，success=true；落库 `responsible_dept_id=A`（服务端强制落定，伪造值被忽略），`status=discovered`，`hazard_date=2027-01-02`（按 DB `::text` 比对） | PASS |
| 2 | rectify（PUT /:id/rectify） | 200/success=true；`status=processing`，`rectification`、`corrector_id=A 员工` 落库；`hazard_versions`：rectify=1、status_change=1，changed_by=prod-a 用户名；`sys_operation_log`：rectify 一条，user_id/username=prod-a，module=hazards，status_code=200，detail.previousStatus=discovered、nextStatus=processing | PASS |
| 3 | submit-review（PUT /:id/submit-review） | 200/success=true；`status=pending_review`；`reviewer_id/review_result/review_date` 清空为 null；versions：submit_review=1、status_change=2；审计 submit_review=1 | PASS |
| 4 | 复查冒用 reviewerId（填专用关闭人 closer 的 id） | success=false，code=-3；hazards 行（归属/状态/reviewer 字段）零变化；hazard_versions、sys_operation_log 无新增 | PASS |
| 5 | 缺失认证身份复查 | 路由层：无 Authorization → HTTP 401，body.code=401；service 层直接 `review({id}, {}, {})`（无 req.user）→ error.code=-3 fail-closed，状态/复查字段不变，无新版本/审计 | PASS |
| 6 | 专用复查用户（admin）真实复查 pass（PUT /:id/review） | 200/success=true；`reviewer_id=reviewer.id(24)`，`review_result=pass`，`review_date=CURRENT_DATE::text`，`status=pending_review`；versions：review=1、status_change=3，changed_by=reviewer.username；审计 review：user_id/username=reviewer，status_code=200，detail.reviewResult=pass、reviewerId=reviewer.id | PASS |
| 7 | 跨组织 production B 访问组织 A 隐患 | GET detail / rectify / submit-review 均 HTTP 403；hazards 行（状态/归属/reviewer/review_result）零变化；rectify、submit_review 审计条数不增 | PASS |
| 8 | 专用关闭用户（hse_manager）正式关闭（PUT /:id/close，请求体伪造 operatorId/closerId/userId/username=reviewer） | 200/success=true；`status=closed`；versions：close=1、status_change=4，changed_by=closer.username；审计 close：user_id/username=closer(25)（伪造的 reviewer 身份不生效），module=hazards，status_code=200，detail.nextStatus=closed、reviewerId=reviewer.id | PASS |
| 9 | 非法状态守卫 | discovered 直接 close/review 拒绝（-3）；processing 未复查 pass 时 close/review 拒绝（-3）；已 closed 重复 close、已 pass 重复 review 拒绝（-3）；被拒路径无额外状态/审计/版本；H1 审计 close=1、review=1，versions close=1、review=1 | PASS |
| 10 | 异常注入回滚（close） | H3 走到 pending_review 且复查 pass；安装 BEFORE INSERT ON sys_operation_log 触发器（action='close' 且 detail.hazardId=H3 时 RAISE EXCEPTION）后，真实 close 请求 success=false；回滚后 `status=pending_review`、review_result=pass、reviewer_id/review_date 保持操作前值；无 close 版本、无 close 审计；移除触发器后重试 close 成功，status=closed，close 审计=1 | PASS |
| 11 | 异常注入回滚（review） | H4 走到 pending_review；安装 review 触发器（action='review' 且 detail.hazardId=H4 时抛错）后，真实 review pass 请求 success=false；回滚后 `status=pending_review`、reviewer_id/review_result/review_date 均为 null；无 review 版本/审计；移除触发器后重试 review 成功，review_result=pass、reviewer_id=reviewer.id、review 审计=1 | PASS |
| 12 | H1 终态一致性 | 终态 `closed`；versions：rectify=1、submit_review=1、review=1、close=1、status_change=4；changed_by 依次为 prod-a/prod-a/reviewer/closer；审计按 action 恰好 close/rectify/review/submit_review 四类，user_id/username 与操作人一致，module=hazards、status_code=200、detail.hazardId 一致 | PASS |

### 4.1 事务与一致性要点（实测）

- 每一步状态流转在同一事务内完成：`hazards` 更新 + `hazard_versions` 履历 + `sys_operation_log` 审计同生共死；异常注入证明事务整体 ROLLBACK，无半成品。
- 审计身份只取登录态 `req.user`，请求体中的 `reviewerId/operatorId/closerId/userId/username` 均不参与身份落库（用例 4、8 实证）。
- 复查未通过（fail）路径不在本正向轮内构造；既有单测已覆盖 fail → processing 回退。

## 5. 异常注入与回滚证据

- 注入方式：在隔离测试库为 RUN_ID 对应隐患临时创建触发器函数 + BEFORE INSERT 触发器，命中本隐患时抛错；测试结束 afterAll 与 cleanup 幂等 DROP 触发器/函数。
- 证据：
  - close 回滚：见用例 10，日志 `logs/integration-dedicated-accounts-final.log`。
  - review 回滚：见用例 11，日志同上。
- 回滚后核验：主表字段、复查字段、履历条数、审计条数全部回到操作前值；重试在移除触发器后成功。
- 终态核验：`pg_trigger` 中 `trg_rca_a%`=0，`pg_proc` 中 `rca_a%`=0（见 `logs/db-final-inventory.txt`）。

## 6. 清理与残留验证

cleanup 按 RUN_ID 精确清理，覆盖四类专用账号（reviewer/closer/prod-a/prod-b）：
- `hazard_versions`、`hazard_attachments`、`sys_operation_log`（按 hazardId + 按用户名兜底）、`hse_events`（按 hazardId + 标题前缀兜底）、`hazards`；
- `employee_assignment`、`employee`；
- `login_attempts`（按用户名）、`users`（按用户名，含复查/关闭专用账号）；
- 临时触发器/函数幂等 DROP。

最终库残留盘点（`logs/db-final-inventory.txt`，最终轮结束后）：

| 对象 | 残留计数 |
|---|---|
| users（username LIKE RCA-A-%，含 reviewer/closer） | 0 |
| hazards（description LIKE RCA-A-%） | 0 |
| employee（name LIKE RCA-A-%） | 0 |
| hazard_versions（changed_by LIKE RCA-A-%） | 0 |
| sys_operation_log（hazards 模块，用户名/描述前缀） | 0 |
| hse_events（title LIKE RCA-A-%） | 0 |
| login_attempts（username LIKE RCA-A-%） | 0 |
| 临时触发器 / 函数 | 0 / 0 |

测试库 `test_recheck_a_01` 予以保留（供后续轮次复用/只读核验）；stage1 种子账号及其既有数据未删除，本轮也未对种子账号产生新的登录/审计副作用。

## 7. 命令、退出码与日志路径

工作目录：`F:\HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01\worktrees\wt-a\server`

### 7.1 集成测试（真实 PG，最终通过轮）

环境：`ALLOW_INTEGRATION_TESTS=true NODE_ENV=test DB_NAME=test_recheck_a_01 DB_HOST=127.0.0.1 DB_PORT=55437 DB_USER=postgres DB_PASSWORD=<非空占位>`

命令：
```
npx jest --config jest.integration.config.js --runInBand --runTestsByPath __tests__/final-recheck-authoritative-hazard-loop.integration.test.js
```

- 结果：**12 passed / 12 total，Test Suites 1 passed，退出码 0**（`logs/integration-dedicated-accounts-final.exitcode` = `jest-exit=0`）
- 日志：`logs/integration-dedicated-accounts-final.log`
- 门控：`[integration-gate] OK: 数据库门控通过`

过程留痕（早期失败轮，非最终证据）：
- `logs/integration-dedicated-accounts-run.log` / `.exitcode`：12 失败（初版 `createUser` 把 role/department 写入列序写反，JWT role 退化为部门串导致 403），退出码 1
- `logs/integration-dedicated-accounts-run2.log`：专用账号修正后 12/12 通过（退出码 0）
- `logs/integration-dedicated-accounts-run2.exitcode`：退出码 0
- 上一轮种子账号版本：`logs/integration-first/second/third/final-run.log`（已被本轮专用账号版本取代，仅留痕）

### 7.2 相关隐患单测（源码未改，回归）

命令：
```
npx jest --config jest.config.js --runInBand --testPathPatterns hazard
```

- 结果：**14 suites passed，154 passed / 154 total，退出码 0**（`logs/unit-hazard-run.exitcode` = `jest-exit=0`）
- 日志：`logs/unit-hazard-run.log`

### 7.3 语法检查

命令：`node --check server/__tests__/final-recheck-authoritative-hazard-loop.integration.test.js` → 退出码 0。

### 7.4 迁移状态核验

命令：`node db/migrations/run-migrations.cjs --status` → ledgerCount=11，全部 applied；输出存 `logs/bootstrap/ledger-status.json`。

## 8. 生产代码改动说明

- **未修改任何生产源码**：相对基线 `f1517b89` 的 diff 仅含新增集成测试文件（691 行插入）。
- 未发现需要最小修复的生产代码缺陷；本次为"仅新增测试"。
- 未改动 `main`、PR #7、其他 worktree、生产 PG、Cloudflare/Nginx/飞书/G 盘；未 push。

## 9. 剩余风险与 NOT_RUN 项

- NOT_RUN：微信小程序 / 旧 H5 真实请求路径、浏览器 E2E、真机联调。
- NOT_RUN：Outbox/Worker 异步同步飞书、附件对象存储（COS）往返、通知中心联动。
- NOT_RUN：同键并发 20 轮 ×5、跨键抢指针拒绝（既有单测 D-5 等已覆盖，本任务未重复执行）。
- 权限边界说明：admin / hse_manager 为公司级角色，不落入行级组织范围；本任务的跨组织 403 断言作用于受限 production 角色。公司级角色对跨组织隐患的复查/关闭越权不在本用例内，需另行设计。
- 复查 fail（不合格返工）路径未在本轮正向用例构造；由既有单测覆盖。
- 本报告仅为隔离测试库与本地服务端证据，不等同生产发布就绪；生产 Go/No-Go 仍须经独立验收。

## 10. 证据文件索引

| 文件 | 内容 |
|---|---|
| `../AUTHORITATIVE-HAZARD-PG-E2E.md` | 本报告 |
| `../RESULT.md` | 结论回执 |
| `logs/bootstrap/ledger-status.json` | 11 条正式迁移账本 + SHA256 |
| `logs/bootstrap/bootstrap-test_recheck_a_01-20270102-160521.log` | 70 步初始化全过程 |
| `logs/bootstrap/bootstrap-console.log` | 初始化控制台汇总 |
| `logs/bootstrap/table-inventory.txt` | 199 张基表清单 |
| `logs/db-final-inventory.txt` | 终态表/视图数与残留计数 |
| `logs/integration-dedicated-accounts-final.log` / `.exitcode` | 最终通过轮集成测试日志与退出码 |
| `logs/unit-hazard-run.log` / `.exitcode` | 隐患相关单测日志与退出码 |
