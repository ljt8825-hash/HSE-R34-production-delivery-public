# HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 / 任务 D：`completeTask` 并发一致性修复

## 1. 提交绑定

| 项 | 值 |
| --- | --- |
| 工作目录 | `F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\worktrees\wt-d` |
| 分支 | `fix/ac-01-d-completetask` |
| 基线 HEAD（任务给定） | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| 最终 commit HEAD | `f904033b9293bb99343f16bf9fb43ba5a4921c4d` |
| commit Parent | `a622f43a5c79b543365ce56ffa913827f7ab2fd4`（与基线一致） |
| commit Tree | `5e3ddac954f19f6847e75d042c7443463da36f66` |
| 是否绑定最终 HEAD | 是。工作区 `git status --short` 干净；本次改动全部落在上述 commit 内，未 push、未改 main/PR、未连生产、未改 `G:\hse-dashboard` 或其他 worktree，未触碰本地 PostgreSQL 集群（55437/55438/55440 均在运行，未停库）。 |

### 提交文件清单（4 个，873 insertions / 48 deletions）

- `server/services/mobileV1OpsService.js`（运行时修复）
- `server/__tests__/gl-closure01-completetask.unit.test.js`（新增，单元/守卫/回滚 stub 测试）
- `server/__tests__/gl-closure01-completetask.integration.test.js`（新增，真实 PG 集成测试）
- `server/db/audit/t3-schema-compat-audit.json`（T3 SQL 审计快照，由 `server/scripts/audit-t3-schema-compat.cjs --out` 机械重生成，含新增 test-only SQL 引用与运行时行号漂移；非手工编辑）

未修改：`server/app.js`、`server/routes/mobileV1Legacy.js`（路由契约保持不变）、迁移 SQL、生产配置。

## 2. 调用链与表结构说明

### 2.1 调用链（与既有契约一致，未改路径/方法/参数位置）

1. 小程序/移动端 `POST /api/mobile/v1/assign/complete`，body：`{ record_id, note?, photo_tokens? }`。
2. 挂载链：`routes/mobileV1Legacy.js` → `POST /assign/complete`（`mobileV1Legacy.js:66`，未改）→ `services/mobileV1OpsService.js#completeTask`。
3. 身份与组织范围全部来自 `req.actor`（`mobileAuthGuard` 实时校验 + 绑定核验），请求体不接受 `employee_id`/`user_id` 之类身份字段。
4. 任务解析：按 `record_type='patrol' AND record_id=$1` 取最新一条 `mobile_dispatch_tasks`。

### 2.2 涉及表与实际列名（来自版本化迁移 010 / 006 / 001）

- 任务表 `public.mobile_dispatch_tasks`（迁移 `010_r04_mobile_v1_operations.sql`）：
  - `id`、`record_type`（CHECK `('patrol','hazard')`）、`record_id`、`assignee_employee_id`、`assignee_name`、`assigner_employee_id`、`town`、`status`（CHECK `('pending','done')`，DEFAULT `'pending'`）、`complete_note`、`completed_at`、`updated_at`。
  - 说明：派发任务无独立“完成记录表”，完成态字段（`status`/`complete_note`/`completed_at`）直接落在本任务行上；本轮审计要求的“完成记录”即任务行完成态。
- 巡查记录（被整改对象）`public.grid_inspection_records`：`id`、`town`、`department`、`photos`（jsonb）、`status`、`deleted_at`、`payload` 等。
- 审计表 `public.sys_operation_log`（迁移 `006_r04_dual_deploy_audit_table.sql`）：`id`、`user_id`、`username`、`action`、`module`、`description`、`status_code`、`target_id`、`target_type`、`detail`（jsonb）、`created_at`。本轮写入 `action='complete_task'`、`module='mobile_dispatch'`、`target_type='mobile_dispatch_task'`、`target_id=任务 id`。

### 2.3 修复前缺口（上轮审计指出，本轮逐项闭环）

- 无事务：任务状态、巡查记录、审计三条写入各自独立，中途失败留下部分成功。
- 无行锁：同一任务并发完成/重复提交可交叉覆盖。
- 缺非法状态守卫：非可完成状态也可被翻转。
- 归属/组织范围仅粗判接收人，未做组织一致性校验。

## 3. 实现位置（文件:行号，commit HEAD `f904033b`）

`server/services/mobileV1OpsService.js`：

| 关注点 | 位置 | 说明 |
| --- | --- | --- |
| 可完成状态常量 | `mobileV1OpsService.js:480` | `COMPLETABLE_TASK_STATUS = 'pending'` |
| 事务内审计写入 | `mobileV1OpsService.js:486` `writeTaskCompleteAuditInTx` | 同事务写 `sys_operation_log`；失败随主事务 ROLLBACK，不产生旁路审计 |
| 服务入口 | `mobileV1OpsService.js:518` `completeTask` | 经 `withPgTransaction(db, async (client) => …)` 包裹全部读写 |
| 任务行加锁 | `mobileV1OpsService.js:526` | `SELECT … FOR UPDATE`（最新一条 patrol 任务） |
| 巡查记录行加锁 | `mobileV1OpsService.js:532` | `SELECT … FOR UPDATE`，并校验 `deleted_at` 未删除 |
| 归属校验 | `mobileV1OpsService.js:538-541` | 非特权角色必须等于接收人；否则 `403 TASK_FORBIDDEN` |
| 组织范围校验 | `mobileV1OpsService.js:543-550` | 非特权接收人所在部门须与任务 `town` 或记录 `town`/`department` 一致；否则 `403 ORG_FORBIDDEN`；特权（admin 等）豁免 |
| 已完成幂等分支 | `mobileV1OpsService.js:553-555` | `status='done'` → 确定性返回 `idempotent: true`，不重复翻转/不重复写审计 |
| 非法状态守卫 | `mobileV1OpsService.js:557-558` | 非 `pending`/非 `done` → `409 INVALID_STATE` |
| 条件更新兜底并发 | `mobileV1OpsService.js:561-564` | `UPDATE … WHERE id=$1 AND status='pending' RETURNING *`；未命中则重读状态给确定性结果 |
| 并发兜底重判 | `mobileV1OpsService.js:566-571` | 重读为 `done` 按幂等返回；否则 `409 INVALID_STATE` |
| 巡查记录更新 | `mobileV1OpsService.js:577-579` | 合并照片（去重）、`status='done'`，同事务内 |
| 审计落库调用 | `mobileV1OpsService.js:581` | 任务/巡查/审计三写同一事务，原子提交或整体回滚 |

路由：`server/routes/mobileV1Legacy.js:66`（未改动）。

### 一致性语义要点

- **原子性**：任务状态变更、巡查记录更新、审计插入在同一 PG 事务内；任一写失败整体 ROLLBACK，不产生部分成功、不产生绕过审计。
- **并发防护**：事务内 `FOR UPDATE` 串行化同一任务的完成请求；条件 UPDATE `WHERE status='pending'` 作为二次兜底；先到者置 `done`，后到者加锁后读到 `done` → 幂等返回。
- **幂等确定性**：重复提交返回 `{ idempotent: true, task_id, record_id, success: true }`，不新增任务翻转、不新增重复审计行。
- **越权/跨组织**：非接收人 `403 TASK_FORBIDDEN`；接收人但组织不一致 `403 ORG_FORBIDDEN`；判定只依赖 `actor` 与库内行，不靠前端禁用。

## 4. 测试与回归证据

### 4.1 测试环境

- PG：`127.0.0.1:55437`，用户 `postgres`，trust 认证；隔离库 `test_ac01_d_01`（前缀 `test_ac01_d_`，自建）。
- 未触碰已有 `test_gl_accel*` / `test_bif*` 库；该库以同集群已 bootstrap 的 `test_gl_accel03_d4` 为 TEMPLATE 只读复制生成（未修改源库），确保 `users/employee/hse_org_unit/position/employee_assignment/wechat_user_bindings/grid_inspection_records/mobile_dispatch_tasks/sys_operation_log` 等结构齐备。
-  provision 脚本：`F:\HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01\working\tasks\d\scripts\provision-db.cjs`；遗留数据核验脚本：`scripts/check-leftover.cjs`（运行后 users/bindings/tasks/patrols 本套件遗留均为 0）。

### 4.2 本轮专项测试命令与结果

| # | 命令（cwd=`server`） | 退出码 | 通过/失败 | 日志 |
| --- | --- | --- | --- | --- |
| 1 | 单元：`npx jest --runTestsByPath __tests__/gl-closure01-completetask.unit.test.js --ci`（`NODE_ENV=test`） | 0 | 1 suite / 9 passed / 0 failed | `working\tasks\d\logs\unit-jest.log` |
| 2 | 集成：`npx jest --config jest.integration.config.js --runTestsByPath __tests__/gl-closure01-completetask.integration.test.js --runInBand --ci`（`NODE_ENV=test ALLOW_INTEGRATION_TESTS=true DB_HOST=127.0.0.1 DB_PORT=55437 DB_USER=postgres DB_NAME=test_ac01_d_01 DB_DATABASE=test_ac01_d_01 R03_TEST_PG_DBNAME=test_ac01_d_01`） | 0 | 1 suite / 4 passed / 0 failed（集成门控 `[integration-gate] OK`） | `working\tasks\d\logs\integration-jest.log` |

### 4.3 覆盖矩阵（对应任务书要求）

| 要求场景 | 覆盖位置 | 结果 |
| --- | --- | --- |
| 正常完成成功路径 | 集成 `gl-closure01-completetask.integration.test.js`：任务/巡查记录置 `done`，一条 `complete_task` 审计，照片合并 | PASS |
| 重复提交幂等 | 集成：再次完成返回 `idempotent=true`，审计仍 1 条，任务仍 `done`；单元：`done` 分支不 UPDATE/不写审计 | PASS |
| 越权完成（非接收人非特权） | 集成：`outsider` → `403 TASK_FORBIDDEN`，状态/审计不变；单元 stub 同路径断言 | PASS |
| 跨组织完成（接收人但组织不一致） | 集成：`otherWorker`（红山）完成归属青山任务 → `403 ORG_FORBIDDEN`；单元 stub 同路径断言 | PASS |
| 非法状态 | 单元：`cancelled` 状态 → `409 INVALID_STATE`，不 UPDATE、不写审计（DB CHECK 仅放行 pending/done，该守卫为历史/异常行兜底） | PASS（单元层） |
| 并发完成（同任务多请求） | 集成：8 路 `Promise.all` 并发，仅 1 次非幂等成功，7 次确定性幂等；任务 `done`、巡查 `done`、审计仅 1 条 | PASS |
| 异常回滚（事务不部分成功） | 单元：审计写入抛错时 ROLLBACK、错误上抛、无 COMMIT、不假成功；任务/巡查/审计三写在同一事务（`withPgTransaction`），异常整体回滚 | PASS（单元 stub；真实 PG  happy/并发/幂等路径见集成） |
| 不依赖前端 | 全部经 HTTP `supertest` 或服务层直调，身份来自 `actor`，未依赖页面禁用 | PASS |

### 4.4 相邻回归与治理门控

| # | 命令（cwd=`server`） | 退出码 | 通过/失败 | 日志 |
| --- | --- | --- | --- | --- |
| 3 | 相邻移动单元：`npx jest --ci --runTestsByPath __tests__/gl-accel02-mobile-write.gate.unit.test.js __tests__/sprint07-integration-mobile-call-audit.unit.test.js` | 0 | 2 suites / 6 passed / 0 failed | `working\tasks\d\logs\adjacent-mobile-unit.log` |
| 4 | T3 审计门控：`npx jest --ci --runTestsByPath __tests__/r04-t3-schema-compat-audit.unit.test.js __tests__/wps-reverse-write-hard-ban.unit.test.js` | 0 | 2 suites / 67 passed / 0 failed | `working\tasks\d\logs\audit-gate-unit.log` |
| 5 | 全量单元回归：`npx jest --ci`（默认 jest.config，不含集成套件） | 1 | 178 suites：176 passed / 2 failed；2942 tests：2929 passed / 13 failed | `working\tasks\d\logs\unit-full-jest.log` |

### 4.5 全量回归中 13 个失败的基线归属（非本轮引入）

失败集中在两个人员保险/导入 mock 契约套件，与本次移动端巡查整改完成链路无关；在干净基线（剥离本轮全部改动）复跑同批套件同样失败：

- `__tests__/import-personnel-behavior.unit.test.js`：10 个失败（`duplicate_active_policy` / `duplicate_check_failed` / UPDATE 冲突排除 `excludeId` / 批内冲突 / partial 文案等 mock 期望）。
- `__tests__/personnel-insurance.unit.test.js`：3 个失败（稳定 ID 联动、重复当前保单拒绝、批量续保 `FOR UPDATE`）。

基线对照日志：`working\tasks\d\logs\baseline-4suites.log`（注：该基线对照在本轮未跟踪测试文件仍存在时执行，其中 r04/wps 两项失败为 T3 快照漂移所致，已由快照重生成修复；人员保险/导入两项在干净基线即失败）。全量回归失败清单与断言见 `unit-full-jest.log` 中 `●` 条目。

## 5. 遗留风险与未覆盖项

1. **非法状态守卫未在真实 PG 集成层直接造数验证**：`mobile_dispatch_tasks.status` 的 DB CHECK 仅放行 `pending/done`，应用层无法直接插入第三种状态；`409 INVALID_STATE` 路径由单元 stub 覆盖。若历史库存在 CHECK 之外的脏状态，守卫会拒绝完成，符合 fail-closed，但未在真实历史脏数据上回放。
2. **异常回滚以单元 stub 验证**：真实 PG 层验证了 happy/并发/幂等路径的三写一致性；审计写失败触发的整体 ROLLBACK 通过 stub 抛错 + `withPgTransaction` 既有事务语义验证，未在真实库人为制造审计写入失败。
3. **跨组织判定口径**：非特权接收人组织一致性以 `users.department` 与任务 `town`/记录 `town`/`department` 字符串 trim 后相等为准；若组织主数据存在别名/简称不一致，可能误判，建议后续与 `employee_assignment → hse_org_unit` 标准组织口径对齐。
4. **未纳入本轮**：隐患闭环、三违、事故、培训、真实飞书同步、旧 H5 路径均未改动；Outbox 未为本次完成事件新增（既有 patrol 写路径本就不发 Outbox，保持一致）。
5. **测试库为模板复制**：`test_ac01_d_01` 由 `test_gl_accel03_d4` 复制而来，包含其历史种子数据；本套件所有造数均按 `RUN_ID` 隔离并在 `afterAll` 按主键精确清理，未做全局 `MAX(id)` 清理；不构成生产证据。
6. **T3 快照重生成**：`t3-schema-compat-audit.json` 随新增测试 SQL 引用与运行时行号漂移一并刷新；若后续其他改动再引入 SQL 引用，需按同一脚本再次重生成，避免门控漂移。

## 6. 结论

**PASS**

- 任务 D 要求的事务包裹、行锁/条件更新并发防护、非法状态守卫、归属与组织范围校验、确定性幂等均已在 `completeTask` 闭环；专项单元 9/9、真实 PG 集成 4/4、相邻移动 6/6、T3 审计门控 67/67 通过。
- 全量单元回归剩余 13 个失败为基线既有的人员保险/导入 mock 契约问题，与本轮改动无关，已隔离说明。
- 未 push、未合并、未部署、未连生产；本结果仅为本地候选（CODE_CANDIDATE_READY 性质），不构成生产 READY 或上线授权。
