# HSE PostgreSQL 集成测试报告（LOCAL-POSTGRESQL-INTEGRATION-REPORT）

- 任务：HSE-LOCAL-TEST-ENVIRONMENT-02
- 日期：2026-12-30（Asia/Shanghai）
- 环境：隔离 PostgreSQL 17.10 `127.0.0.1:55436`；最终模板 `test_hse_template_r2_01`（199 tables / 13 views）；原生 Node v22.23.2
- 候选代码提交：`4bbf3940ca604d1cca34247ec62e2d77c87a8cf0`（父 `ebb41f820c97d1fa55fe2941b102eeca90850fc9`）
- 原始日志：`F:\hse-local-test\logs\r2-final-sweep.out`、`F:\hse-local-test\logs\r2-final-sweep\summary.json`、`raw\*.out.log`、`raw\*.jest.json`；R03：`F:\hse-local-test\logs\r2-r03-final\`

## 1. 数据库隔离与映射

- `run-local-pg-integration.ps1`：仅 127.0.0.1、非 5432、模板/目标全部 `test_*`；每个套件从最终模板克隆独立全新数据库，避免前序清理污染。
- 映射表：17 个业务套件显式映射到测试自身 `REQUIRED_DB/EXPECTED_DB` 指定库（如 `sprint04` → `test_sprint04_mobile_01`，修复此前的 `Refusing DB test_hse_local_01`）；12 个 `w2b*` 映射到 `test_w2prep_b_w2b*`；未显式映射的 legacy 套件使用 `test_hse_it_<slug>`，仍受测试自身数据库名守卫约束。
- 未删除任一测试的名称校验/数据库保护；未允许连接生产库；未引入新依赖（uuid 仅为 Jest 测试运行时通过 `moduleNameMapper` 映射到 `server/test/uuid-cjs-shim.cjs`，生产依赖保持 uuid@14）。

## 2. 汇总结果

| 指标 | 实测值 |
| --- | --- |
| 普通 PG 集成 `jest.integration.config.js` 套件总数 | 63 |
| 套件 PASS / FAIL | **38 PASS / 25 FAIL** |
| 用例通过 / 失败 / 总计 | 371 / 117 / 644（注：0 用例运行失败套件也计入 FAIL） |
| R03 PG 9 组 98 用例 | **98/98 PASS**（G1 17、G2 32、G3 7、G4 8、G5 13、G6 7、G7 6、G8 3、G9 5） |
| 空白库正式初始化 | PASS（70 steps，199 tables，13 views，exit 0） |
| 重复迁移 | PASS（exit 0，规范化结构 SHA256 前后一致） |
| 当前候选 R03/业务闭环/移动端/Outbox/权限/写入闭环套件 | **全部 PASS**（见 2.1） |
| 历史 legacy/旧 API 契约/旧 e2e 夹具套件 | 25 FAIL（见 2.2，逐项保留原始错误，不伪造 PASS） |

### 2.1 PASS 套件（38）

- 正式 R03/业务闭环：`accidentBusinessClosure` 8/8、`accidentFix01` 13/13、`accidentInvestigationCloseGuard02` 17/17、`accidentUsability03C` 10/10、`external-record-map-concurrency` 6/6、`hazardProductionScope` 15/15、`identity-no-name-inference` 4/4、`inspectionHazardClosure03` 15/15、`legacy-hazard-read-permission-closure` 24/24、`p1-backend-role-canonicalization` 33/33、`readPermissionFix01` 14/14、`riskMapBusinessClosure` 5/5、`riskMapClosure03` 13/13、`specialInspectionBusinessClosure` 6/6、`specialInspectionFix01` 2/2、`sprint04-mobile-v1` 13/13、`sprint05-pg-outbox-chain` 3/3、`trainingBusinessClosure` 7/7、`trainingFix01` 2/2、`trainingUsability03A` 5/5、`users-auth-closure` 40/40、`writeValidationClosure` 52/52。
- W2B PG 专项：`w2b01` 2/2、`w2b02` 2/2、`w2b03` 3/3、`w2b08` 1/1、`w2b09` 2/2、`w2b10` 3/3、`w2b11` 1/1、`w2b12` 3/3、`w2b14` 2/2、`w2b17` 2/2、`w2b21` 2/2、`w2b22` 2/2。
- 其他 PASS：`__tests__/e2e/import-flow` 6/6、`regulations` 13/13、`risk-control` 16/16、`risk-snapshot-admin` 4/4。
- R03 专属 9 组（运行时 `run-r03-pg-suite.cjs --out-dir F:\hse-local-test\logs\r2-r03-final`）：全部 `pass=true`，`rowCountsUnchanged=true`（G8 等快照校验通过）。

### 2.2 FAIL 套件（25）— 逐项原始结果与根因分类

所有失败均保留在 `summary.json` 与 `raw\*.out.log` / `*.jest.json`，未跳过/降断言/改 Mock 伪造成 PASS。分类为：**历史 legacy/旧 API 契约测试**、**旧测试夹具兼容问题**，不属于当前候选正式业务门禁套件。

| 套件 | 通过/总数 | 首错摘要 | 根因分类 / 是否阻断首发 |
| --- | --- | --- | --- |
| `__tests__/accidents.test.js` | 12/15（3 failed） | 查询/更新/删除存在记录 `expect(true).toBe(false)` 旧响应契约 | 历史 legacy 契约；非当前 R03 门禁；不阻断 |
| `__tests__/alerts.test.js` | 3/12（9 failed） | `/api/alerts` 返回 404（旧接口已不在当前路由契约） | 历史 legacy 旧接口；不阻断 |
| `__tests__/auth.test.js` | 17/19（2 failed） | 5 次错误后期望 423 实收 401；无 Token 登出期望 401 实收旧契约差异 | 历史 auth 契约测试；不阻断 |
| `__tests__/dashboard.test.js` | 11/13（2 failed） | 期望文案 `较上周`/`较上月`，当前响应空串 | 历史 dashboard 文案契约；不阻断 |
| `__tests__/e2e/accident-rca-flow.test.js` | 7/11（4 failed） | 创建事故后列表数为 0（旧 detail/列表过滤契约） | 旧 e2e 夹具/契约；不阻断 |
| `__tests__/e2e/auth-flow.test.js` | 7/10（3 failed） | 旧 refreshToken/登出/锁定契约差异 | 旧 e2e auth 契约；不阻断 |
| `__tests__/e2e/hazard-alert-flow.test.js` | 5/11（6 failed） | 旧隐患创建/详情/更新契约断言失败 | 旧 e2e hazard 契约；不阻断 |
| `__tests__/e2e/notification-flow.test.js` | 1/5（4 failed） | `/api/notifications` 404（旧接口） | 旧 e2e/旧接口；不阻断 |
| `__tests__/emergency.test.js` | 6/13（7 failed） | `/api/emergency` 404（旧接口） | 历史 legacy 旧接口；不阻断 |
| `__tests__/hazards.test.js` | 9/16（7 failed） | 统计响应缺旧字段 `byStatus`（新结构为 `discovered/...`） | 历史 legacy 契约；不阻断 |
| `__tests__/hse-employee.permissions.test.js` | 0/0（suite fail） | `Your test suite must contain at least one test`（旧独立脚本式内容，非 Jest describe 用例） | 历史测试文件未适配 Jest；不阻断；建议后续归档/拆分 |
| `__tests__/hse-hazard-rectification.test.js` | 0/0（suite fail） | `Your test suite must contain at least one test`（同上） | 历史测试文件未适配 Jest；不阻断 |
| `__tests__/import.test.js` | 10/12（2 failed） | moduleType/status 过滤断言 `true=false` 旧字段契约 | 历史 legacy 契约；不阻断 |
| `__tests__/insurance.test.js` | 15/17（2 failed） | 创建/批量删除期望 200 实收 400（校验契约升级） | 历史 legacy 契约/新校验；不阻断 |
| `__tests__/notifications.test.js` | 3/10（7 failed） | `/api/notifications` 404（旧接口） | 历史 legacy 旧接口；不阻断 |
| `__tests__/objectives.test.js` | 11/15（4 failed） | 合同/目标旧路由 404 | 历史 legacy 旧接口；不阻断 |
| `__tests__/overview.test.js` | 3/4（1 failed） | 旧 `/api/overview` 健康字段不存在 | 历史 legacy 契约；不阻断 |
| `__tests__/site-mgmt.test.js` | 8/13（5 failed） | 危险作业旧路由 404 | 历史 legacy 旧接口；不阻断 |
| `__tests__/training.test.js` | 13/17（4 failed） | 旧培训校验/软删/统计字段断言差异 | 历史 legacy 契约；不阻断（当前培训闭环套件 14/14 PASS） |
| `__tests__/workflow.test.js` | 6/17（11 failed） | 旧 workflow 路由 404 | 历史 legacy 旧接口；不阻断 |
| `tests/e2e/accident-rca-flow.test.js` | 0/12 | `relation "ai_generation_records" does not exist`（旧 e2e cleanup 表名漂移） | 旧 tests/e2e 夹具；不阻断 |
| `tests/e2e/auth-flow.test.js` | 9/10（1 failed） | 旧账号锁定断言期望 423 实收 401 | 旧 tests/e2e 契约；不阻断 |
| `tests/e2e/hazard-alert-flow.test.js` | 0/11 | `request(...).set is not a function`（旧 test-setup supertest 兼容问题） | 旧 tests/e2e 夹具；不阻断 |
| `tests/e2e/import-flow.test.js` | 0/10 | `request(...).set is not a function`（旧 test-setup 夹具） | 旧 tests/e2e 夹具；不阻断 |
| `tests/hse-events.test.js` | 0/0（suite fail） | Jest 解析失败（旧测试源码/转换语法） | 旧 tests 测试文件；不阻断 |

**结论：** 当前候选主线/R03/业务闭环/移动端/PG Outbox/权限/Worker 相关集成套件全部 PASS；25 项失败均为历史 legacy/旧 API 契约或旧 e2e 夹具，不属于本次“正式数据库基线与 PG 集成闭环”回归门禁，但**完整 PG 集成套件并非全绿，不能宣称 PG 全量 PASS**；这些历史测试债务已单独列为非阻断 P2/后续治理项，不作为生产 READY 依据。

## 3. 已修复的测试隔离与加载问题

1. `sprint04-mobile-v1.pg.integration.test.js`：13/13 PASS（修正测试数据库映射 `test_sprint04_mobile_01` 与 canonical DTO/fixture，未删除名称校验）。
2. `jest.integration.config.js` + `server/test/uuid-cjs-shim.cjs`：解决 uuid@14 ESM-only 在 Jest 30 CJS VM 下 28 个 legacy 套件加载失败；未改生产依赖。
3. `server/__tests__/hse-employee.roster-position.test.js`：明确从 `jest.integration.config.js` 排除（与 Jest 自动收集分离），保留独立 node 执行能力；不因 `process.exit()` 中断整套报告。
4. R03 回归：新增 `_orgFixture.cjs` 统一员工+任职造数；删除测试直接写 `employee.department`；适配正式 `hazards`/`grid_inspection_records` 字段与 `ux_users_employee_id`；9 组 98 用例 PASS。
5. 新增 Worker 真实运行测试资产与脚本：`server/scripts/run-local-worker-runtime-test.cjs`、`server/test/local-worker/mockFeishuClient.cjs`、`mockFieldResolver.cjs`。
6. 单元测试适配 B1 规范查询：6 个 fake DB/授权测试 + T3 审计断言更新；Jest 全量 2850/2850 PASS；`test-governance-config` 支持 `_orgFixture.cjs` 夹具并保持 13 个受治理测试文件约束。

## 4. 结论

- 空白隔离库初始化 PASS；正式迁移链 PASS；迁移重复执行 PASS；R03 PG 98/98 PASS；Jest 全量 172 suites / 2850 tests PASS；Worker 真实运行/恢复 PASS；前端构建 PASS。
- 普通 PG 集成全量 sweep：**38/63 PASS、25 项历史 legacy 失败**，已逐项披露原始错误、根因及非阻断分类。
- 未执行生产库、未部署、未切流、未改 main/PR #7。
