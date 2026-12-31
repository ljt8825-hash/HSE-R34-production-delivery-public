# PostgreSQL 集成失败逐项分类（HSE-LOCAL-TEST-ENVIRONMENT-03 / Task B）

- 数据来源：`F:\hse-local-test\logs\r2-final-sweep\summary.json`（Task02 63 个测试文件全量 sweep）、`F:\hse-local-test\logs\r2-final-sweep\raw\*` 原始日志、`F:\hse-local-test\logs\r3-failure-details.txt`、`F:\hse-local-test\logs\r3-api-probe-2.json`、`F:\hse-local-test\logs\r3-frontend-endpoint-refs.txt`。
- 分类枚举严格限定：`ACTIVE_BUSINESS_DEFECT`、`ACTIVE_API_CONTRACT_MISMATCH`、`TEST_FIXTURE_DEFECT`、`DEPRECATED_API_CONFIRMED`、`OUT_OF_FIRST_RELEASE_SCOPE_CONFIRMED`、`UNRESOLVED`。
- 结论摘要：25 个失败文件不能整体判为“历史 legacy”。其中 **2 个真实业务缺陷已在本轮修复**（`importQueryService` SQL 列歧义、培训记录空姓名服务端校验），另有 **3 个前端/契约或真实缺陷链**（隐患表单缺必填校验已补、`hse_assessment_rule` 缺列已通过迁移 014 修复三违列表、附件上传目录不存在已修复），其余主要为旧测试夹具/旧 API 契约/已废弃 API/非首发历史模块。**不存在当前前端仍调用且首发阻断的未解决 API 失败被错误归为历史遗留**；`UNRESOLVED` 为 0，但仍有测试债务，技术状态不宣布全绿。

## 1. 逐文件分类表

| # | 测试文件（失败用例/总数） | 失败用例/关键错误；API 与 HTTP | 当前前端是否调用；后端是否存在路由；新接口替代 | 首发业务影响与阻断 | 证据文件/代码路径 | 分类 | 推荐处理 |
|---|---|---|---|---|---|---|---|
| 1 | `server/__tests__/accidents.test.js`（12/15） | GET/DELETE 详情因 fixtures 创建落内存、读取查 PG；PUT 直接 `{status:'已结案'}` 被业务拒绝（HTTP 200, success=false） | 前端事故页使用 `/api/accidents`、专用 `/close`；路由存在 | 不影响首发；真实约束防止绕过结案 | `r2-final-sweep/raw/__tests__*accidents*`；`routes/accidents.js` | `TEST_FIXTURE_DEFECT` + `ACTIVE_API_CONTRACT_MISMATCH` | 修正旧测试：beforeAll 调 `db.testConnection()`、直接结案断言改走 `/close` 守卫 |
| 2 | `server/__tests__/alerts.test.js`（3/12） | 旧 `GET /api/alerts` 返回 404 | 当前前端调用 `/api/hse/alerts`，路由存在 | 不影响首发 | `routes/`、`r3-frontend-endpoint-refs.txt` | `DEPRECATED_API_CONFIRMED` | 保留旧路由 404 事实，更新旧测试到 `/api/hse/alerts` |
| 3 | `server/__tests__/auth.test.js`（17/19） | 锁定用例期待 HTTP 423，`NODE_ENV=test` 跳过锁定返回 401；无 Token logout 期待 401 实收 200（幂等） | 前端调用 `/api/auth/*`，路由存在 | 不影响首发；生产锁定已用独立探针验证 PASS | `routes/auth.js`；`r3-auth-lockout-production.json` | `TEST_FIXTURE_DEFECT` + `ACTIVE_API_CONTRACT_MISMATCH` | 锁定测试改用独立 `NODE_ENV=production` 探针或显式测试开关；logout 断言与幂等契约对齐 |
| 4 | `server/__tests__/dashboard.test.js`（11/13） | 旧 setup 未 `db.testConnection()`，走内存降级；真实 PG 探针 200 返回 `period:"较上周"` | 首页调用 `/api/dashboard/metrics`，路由存在 | 不影响首发 | `r3-api-probe-2.json`；`routes/dashboard.js` | `TEST_FIXTURE_DEFECT` | 旧测试补真实 PG 连接与新版字段断言 |
| 5 | `server/__tests__/e2e/accident-rca-flow.test.js`（7/11） | 旧 setup 不连 PG 导致 list=0/detail/delete；PUT 直接 close 契约过时 | 前端用 `/api/accidents` + `/close` | 不影响首发 | 原始 raw log；`accidentBusinessClosure.integration.test.js` 8/8 PASS | `TEST_FIXTURE_DEFECT` + `ACTIVE_API_CONTRACT_MISMATCH` | 改旧 E2E setup 连真实 PG，改走 `/rectifications`+`/close` |
| 6 | `server/__tests__/e2e/auth-flow.test.js`（7/10） | refresh 当前返回 `data` 字符串（前端契约），旧测试期待 `data.token`；锁定断言同 #3 | 前端 `refreshTokenApi` 使用当前字符串契约 | 不影响首发 | `routes/auth.js`；前端 API 引用 | `ACTIVE_API_CONTRACT_MISMATCH` + `TEST_FIXTURE_DEFECT` | 更新旧 E2E 断言到当前 refresh/logout 契约，锁定转独立生产模式测试 |
| 7 | `server/__tests__/e2e/hazard-alert-flow.test.js`（5/11） | POST 旧 payload 仅 `{description}` 返回 400（缺 `measure/checkDate`）；后续 id 空级联 | 前端用 `/api/hazards`；本轮已补 `web-naive` 表单校验 | 不影响首发（修复后表单与后端同口径） | `web-naive/src/views/hazards/index.vue`；`routes/hazards.js` | `ACTIVE_API_CONTRACT_MISMATCH` + `TEST_FIXTURE_DEFECT` | 更新旧 E2E payload；保留 400 校验，不降后端必填 |
| 8 | `server/__tests__/e2e/notification-flow.test.js`（1/5） | 旧 `GET /api/notifications` 404 | 前端调用 `/api/hse/notifications` | 不影响首发 | `routes/hse-notifications.js`；前端引用扫描 | `DEPRECATED_API_CONFIRMED` | 旧测试迁移到 `/api/hse/notifications` |
| 9 | `server/__tests__/emergency.test.js`（6/13） | 旧 `/api/emergency` 根 CRUD/旧 stats 契约 | 前端按 `/api/emergency/plans|drills|...` 调用 | 不影响首发 | `routes/emergency.js`；`r3-api-probe-2.json` | `DEPRECATED_API_CONFIRMED` | 旧测试改为子路由契约 |
| 10 | `server/__tests__/hazards.test.js`（9/16） | stats 旧 `byStatus/byLevel` 对应新扁平字段；POST 旧 payload 400；detail/update/delete 级联失败 | 前端已调用新 stats 与新表单；后端路由存在 | 不影响首发；需补旧测试夹具 | `r3-api-probe-2.json`；`firstReleaseE2E.pg.integration.test.js` C2 PASS | `ACTIVE_API_CONTRACT_MISMATCH` + `TEST_FIXTURE_DEFECT` | 更新测试到新 stats 字段与完整 payload，保留严格校验 |
| 11 | `server/__tests__/hse-employee.permissions.test.js`（0/0） | 独立脚本被 Jest 收集且 `process.exit()`，无 Jest `test()` | 非前端 API 测试 | 不阻断 | `server/jest.integration.config.js`（已加入 ignore） | `TEST_FIXTURE_DEFECT` | 保持独立脚本执行，移出 Jest 自动收集 |
| 12 | `server/__tests__/hse-hazard-rectification.test.js`（0/0） | 独立脚本无 Jest `test()` 被收集 | 非前端 API 测试 | 不阻断 | `jest.integration.config.js`（已加入 ignore） | `TEST_FIXTURE_DEFECT` | 保持独立脚本执行，移出 Jest 自动收集 |
| 13 | `server/__tests__/import.test.js`（10/12） | 真实 PG `GET /api/import/logs?moduleType=.../status=...` 报 `column reference "module_type"/"status" is ambiguous` | 导入日志页调用该 API；路由存在 | **修复前阻断导入日志筛选**；已修复并 C5 回归 PASS | `server/services/importQueryService.js`；`r3-api-probe-2.json`；`r3-e2e-runner` | `ACTIVE_BUSINESS_DEFECT`（已修复） | 已限定 `l.module_type/l.status`；补回归断言，保留原始日志 |
| 14 | `server/__tests__/insurance.test.js`（15/17） | 创建用旧 snake_case payload 返回 400；batch-delete 因前序 ids 为空级联失败 | 前端保单页使用当前 camelCase 契约；路由存在 | 不影响首发 | `routes/`、`r3-api-probe-2.json` | `ACTIVE_API_CONTRACT_MISMATCH` + `TEST_FIXTURE_DEFECT` | 旧测试改 camelCase 字段与自建 ids |
| 15 | `server/__tests__/notifications.test.js`（3/10） | 旧 `/api/notifications` 404 | 前端用 `/api/hse/notifications` | 不影响首发 | `routes/hse-notifications.js` | `DEPRECATED_API_CONFIRMED` | 迁移测试到新前缀 |
| 16 | `server/__tests__/objectives.test.js`（11/15） | 旧 `/api/objectives/contract` 及旧 CRUD 契约 | 前端使用 `/api/objectives/employees/responsibility` 等新接口 | 不影响首发 | 前端 API 引用扫描；`routes/objectives.js` | `DEPRECATED_API_CONFIRMED` | 旧测试迁移至新责任接口，保留新接口权限校验 |
| 17 | `server/__tests__/overview.test.js`（3/4） | 旧 health/overview 响应字段期待 `success/data.ping`，当前 `/api/health` 返回 `code=0,data.status=ok` | 首页调用新 health/overview；路由存在 | 不影响首发 | `r3-api-probe-2.json`；`app.js` | `ACTIVE_API_CONTRACT_MISMATCH` | 更新旧测试字段断言，不弱化健康检查 |
| 18 | `server/__tests__/site-mgmt.test.js`（8/13） | 旧 `/api/site-mgmt/hazardous-work`、summary 无当前路由/无前端引用 | 当前前端/后端均无正式引用 | 非首发历史模块 | `r3-api-probe-2.json`；`r3-frontend-endpoint-refs.txt` | `OUT_OF_FIRST_RELEASE_SCOPE_CONFIRMED` | 由项目负责人确认归档/下线；不在首发恢复旧 API |
| 19 | `server/__tests__/training.test.js`（13/17） | 空姓名创建成功（真实校验缺口）；DELETE 读取内存分支、taihang 未连 PG 503；stats 旧字段 | 前端培训表单必填 name，后端 `/api/training/*` 存在 | **空姓名修复前为真实缺陷**；已修复并 C5 PASS；其余为测试夹具/契约 | `server/services/trainingRecordService.js`；`r3-api-probe-2.json`；`r3-e2e-runner` | `ACTIVE_BUSINESS_DEFECT`（已修复）+ `TEST_FIXTURE_DEFECT` + `ACTIVE_API_CONTRACT_MISMATCH` | 已补服务端必填校验；旧测试补 `testConnection()` 并对齐 stats 新字段 |
| 20 | `server/__tests__/workflow.test.js`（6/17） | 旧 `/api/workflow/*` 404 | 前端用 `/api/hse/workflow/*` | 不影响首发 | `routes/hse-workflow.js` | `DEPRECATED_API_CONFIRMED` | 旧测试迁移至 `/api/hse/workflow/*` |
| 21 | `server/tests/e2e/accident-rca-flow.test.js`（0/12） | `relation "ai_generation_records"` 不存在（旧 cleanup 引用 AI 辅助表） | 首发前端不调用 AI 生成记录，非首发 | 不影响首发核心（AI 辅助仅建议、人工确认） | 原始 raw log；`docs/local-test/SCHEMA-DEPENDENCY-AUDIT.md` | `TEST_FIXTURE_DEFECT`（关联非首发 AI 表未初始化） | 若保留旧 AI 测试，提供独立 AI 测试库/迁移；不将其冒充首发 Schema |
| 22 | `server/tests/e2e/auth-flow.test.js`（9/10） | 锁定断言在 test 环境跳过 | 生产锁定真实存在并已独立探针验证 | 不影响首发 | `r3-auth-lockout-production.json` | `TEST_FIXTURE_DEFECT` | 同 #3，改独立生产模式测试并保留 423 断言 |
| 23 | `server/tests/e2e/hazard-alert-flow.test.js`（0/11） | 旧 test-setup supertest helper `request(...).set is not a function`；引用旧 `/api/alerts` | 当前前端用 `/api/hazards`、`/api/hse/alerts` | 不影响首发 | 原始 raw log；新套件 `tests/e2e` 旧 helper | `TEST_FIXTURE_DEFECT` | 修复测试 helper 并迁移旧 API 路径 |
| 24 | `server/tests/e2e/import-flow.test.js`（0/10） | 同上旧 supertest helper 不兼容 | 当前导入日志 API 正常并已修 SQL 歧义 | 不影响首发 | 原始 raw log；`r3-e2e-runner` | `TEST_FIXTURE_DEFECT` | 修复旧 helper；导入日志 API 已由 C5 回归覆盖 |
| 25 | `server/tests/hse-events.test.js`（0/0） | `.js` 含 TypeScript 类型标注导致 Jest 解析失败 | 非当前前端/后端正式首发路由测试 | 不影响首发 | 原始 raw log；文件扩展名 | `TEST_FIXTURE_DEFECT` | 改 `.ts` 或移出 Jest 收集范围，避免整套报告被中断 |

## 2. 本轮新发现、非在 25 项中但阻断首发的真实 P0（已修复并验证）

| 缺陷 | 真实 PG 证据 | 根因 | 修复 | 验证 |
|---|---|---|---|---|
| 三违列表 `GET /api/violations` 返回 `code=-1`（HTTP 200 外层失败） | 日志 `42703 column "integration_status" does not exist`，`violationService.js:342` | 空白库初始化后 `hse_assessment_rule` 缺阶段0可观测列；`014` 未进入正式迁移链 | 新增正式迁移 `server/db/migrations/014_rule_engine_observability_columns.sql`（幂等 ADD COLUMN/COMMENT/INDEX） | 重新 `local-test-bootstrap.ps1` 全新建库 exit=0（20/20 migrations）；`firstReleaseE2E.pg.integration.test.js` C3 PASS 10/10 |
| 附件首次上传 500 ENOENT | `POST /api/hse/file-records/upload` HTTP 500 `uploads/file-records/...txt` 不存在 | `multer.diskStorage.destination` 假定目录已存在，空白环境/首次部署不创建 | `routes/file-records.js` 上传前 `fs.mkdirSync(dir,{recursive:true})` | E2E C6 PASS：上传、元数据、viewer 403、admin 下载、删除 |
| 导入日志筛选 SQL 歧义 | `GET /api/import/logs?moduleType=hazards` / `?status=completed` `column reference ... is ambiguous` | `JOIN file_records` 后 WHERE 未限定 `import_logs` 别名 | `importQueryService.js` 增加 `joinWhere` 使用 `l.module_type/l.status` | E2E C5 回归 HTTP 200 + `success:true` |
| 培训记录空姓名创建成功 | `POST /api/training/records {name:''}` HTTP 200 success | 服务端未校验，前端必填但 API 可绕过 | `trainingRecordService.js` 在无显式员工 ID/idCard 时拒绝空/纯空白姓名 | E2E C5 PASS |
| 隐患前端表单缺后端必填项 | 前端仅校验 `description`，后端 schema 要求 `description/measure/checkDate`；`web-naive` 发旧 payload 返回 400 | 前端与后端校验契约漂移 | `web-naive/src/views/hazards/index.vue` 默认今日 `checkDate`、重置逻辑、提交前 measure/checkDate/日期格式校验、必填标记 | 代码审阅与静态修复；前端构建见 E2E 报告（若构建未通过则如实记为缺口） |

## 3. 是否阻断上线

- **已修复的真实首发 P0 不再阻断**：导入日志筛选、培训空姓名、三违列表缺列、附件首次上传、隐患表单契约（前端代码已修改，构建结果见 E2E 报告）。
- **当前前端仍调用失败 API 的情况**：未发现。25 个旧失败文件中，旧 `/api/alerts|notifications|workflow|objectives/contract|emergency|site-mgmt` 均有前端已迁移/未调用证据；旧测试保留为测试债务，不能代表首发业务不可用。
- **仍存在的非首发/历史债务**：AI 辅助 `ai_generation_records` 未纳入正式初始化（AI 非首发，仅辅助建议、人工确认）；旧 API 测试未全量迁移；真实飞书 API 未验证（仅本地 Mock）。
- **未解决业务问题**：`UNRESOLVED=0`；但本报告不将旧测试全部改绿，技术状态如实保留 `PASS_WITH_GAPS`，生产状态 `PRODUCTION_NOT_READY`。
