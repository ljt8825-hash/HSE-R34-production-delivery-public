# 首发业务真实闭环 E2E 测试报告（HSE-LOCAL-TEST-ENVIRONMENT-03 / Task C）

## 1. 环境与隔离

- 本机隔离 PostgreSQL 17.10，数据目录 `F:\hse-local-test\pgdata`，仅监听 `127.0.0.1:55437`（原 55436 在本机启动时报端口绑定权限拒绝，改同机非默认隔离端口 55437；未连接腾讯云正式库、未触碰 5432 本地实例）。
- 全新模板数据库：`test_r3_template_01`，由正式初始化入口 `server/scripts/local-test-bootstrap.ps1 -DatabaseName test_r3_template_01 -Reset -Port 55437 -LogDirectory F:\hse-local-test\logs\r3-boot-template-final` 从空白库创建：
  - `exit=0`；`steps=70`；`tables=199`；`views=13`；`run-migrations --up` 执行 `20/20` 迁移（含新增 `013_legacy_schema_upgrade_compat.sql`、`014_rule_engine_observability_columns.sql`）。
  - 原始日志：`F:\hse-local-test\logs\r3-boot-template-final.console.log`、`F:\hse-local-test\logs\r3-boot-template-final\*`。
- 迁移重复执行：`node server/db/migrations/run-migrations.cjs --up` 连续两次均 `exit=0`（`F:\hse-local-test\logs\r3-migration-repeat-1.log`、`r3-migration-repeat-2.log`），无重复执行结构破坏。
- 测试 E2E 独立库：`test_r3_first_release_e2e_01`，从 `test_r3_template_01` 克隆；`server/__tests__/firstReleaseE2E.pg.integration.test.js` 内硬校验 `current_database() === test_r3_first_release_e2e_01`，只使用合成数据。

## 2. 新增端到端用例与实测结果

文件：`server/__tests__/firstReleaseE2E.pg.integration.test.js`（完整 `server/app.js` + supertest，真实 Express 中间件/路由/Service/PostgreSQL）。

正式运行命令（runner 已映射该测试到 `test_r3_first_release_e2e_01`）：

```
server/scripts/run-local-pg-integration.ps1 -TemplateDatabase test_r3_template_01 -Port 55437 -OutputDir F:\hse-local-test\logs\r3-e2e-runner -Suite @('__tests__/firstReleaseE2E.pg.integration.test.js')
```

结果：**PASS 10/10，failed=0，exit=0**（`F:\hse-local-test\logs\r3-e2e-runner.console.log`、`F:\hse-local-test\logs\r3-e2e-runner\raw\*`、`summary.json`）。首轮原始失败日志保留在 `F:\hse-local-test\logs\r3-e2e-first.out.log`（3 failed / 6 passed），根因与修复如下：

| 用例 | 覆盖 | 结果与证据 |
|---|---|---|
| C1-1 正常登录、错误密码、角色访问限制 | `qa_admin` 登录成功；错误密码拒绝；`qa_viewer` 写隐患 403；`qa_grid` 删除事故 403/拒绝 | PASS |
| C1-2 未绑定员工 fail-closed | `qa_prod`（无 employee_id）访问员工检查记录 401/403；已绑定 `qa_prod_s` 可受控访问 200 | PASS |
| C1-3 跨组织拒绝 | 自建第二 `hse_org_unit`+`employee`+`employee_assignment`+`township_manager` 用户，读取组织一隐患被拒绝（401/403/404 或业务失败） | PASS |
| C1-4 退出幂等 | 无 token `POST /api/auth/logout` HTTP 200，不 500 | PASS |
| C2 隐患完整闭环 | admin 创建（description/measure/checkDate 必填）→ discovered；viewer 越权整改拒绝；hse_manager 整改→processing；提交复查→pending_review；未复查通过前 close 被拒；admin review pass + close→closed；关键字段与 `hazard_versions` 审计≥1 | PASS |
| C3 三违闭环 | viewer 创建 403；hse_manager 创建→待处理；列表按 keyword 查到；viewer 整改 403；整改→待复查；admin 复查“合格”→已关闭；描述保留 | PASS（首轮失败根因：`hse_assessment_rule` 缺 `integration_status`，已由迁移 014 修复） |
| C4 事故闭环 | 缺 `accident_date` 400；admin 登记（含调查信息）→processing；直接 PUT `{status:'已结案'}` 被拒；无整改 close 被拒；新增整改→提交→验证 pass→close→closed；viewer 删除 403；`accident_versions` 审计≥1 | PASS（首轮失败因夹具创建为 `reported`，业务规则正确要求先进入处理中；已修正夹具为 `processing`） |
| C5 培训记录与统计 | 空姓名创建返回业务失败；正常记录创建成功；`GET /api/training/stats` 成功；删除成功 | PASS（空姓名校验为本轮修复的真实缺陷） |
| C5 导入日志筛选回归 | `GET /api/import/logs?moduleType=hazards` 与 `?status=completed` 均 `success:true` | PASS（本轮修复 `importQueryService` 真实 SQL 歧义） |
| C6 附件上传/权限/下载 | admin multipart 上传→`file_records` 元数据落库、响应含 `downloadUrl` 且不含磁盘路径；viewer 读/下载 403；admin 下载内容一致；删除成功 | PASS（首轮 500 因目录不存在，已修 `routes/file-records.js` 自动建目录） |

## 3. C1 账号锁定生产模式独立验证（真实 423）

- 原因：Jest 集成测试 `NODE_ENV=test` 时 `routes/auth.js` 明确跳过锁定检查；不能拿 test 模式期望 423 的旧测试当生产锁定证据。
- 脚本：`server/scripts/r3-auth-lockout-production-probe.cjs`，独立进程 `NODE_ENV=production`，连接隔离库 `test_r3_first_release_e2e_01`，临时合成用户 `r3_lock_*`，结束后清理。
- 实测结果（`F:\hse-local-test\logs\r3-auth-lockout-production.json`）：
  - 错误密码第 1–5 次：HTTP 401，`用户名或密码错误`；
  - 第 6 次：HTTP 423，`登录失败次数过多，账户已锁定，请 15 分钟后重试`；
  - 锁定期内正确密码：HTTP 423；`pass: true`。
- 结论：生产模式账号锁定真实存在且生效；`NODE_ENV=test` 旧测试 423 断言是环境夹具差异，不是生产缺陷。

## 4. 关联首发 / PG 专项回归证据（本轮在隔离 PG 重跑）

| 套件 | 结果 | 日志/路径 |
|---|---|---|
| 首发 E2E（本轮新增） | **10/10 PASS** | `F:\hse-local-test\logs\r3-e2e-runner\*` |
| 检查—隐患闭环 `inspectionHazardClosure03.integration.test.js`（检查计划→生成任务→开始/完成→检查记录；权限与跨人拒绝） | **15/15 PASS** | `F:\hse-local-test\logs\r3-key-suites\raw\__tests__inspectionHazardClosure03*` |
| 事故业务闭环 `accidentBusinessClosure.integration.test.js` | **8/8 PASS** | `F:\hse-local-test\logs\r3-key-suites\raw\__tests__accidentBusinessClosure*` |
| 培训业务闭环 `trainingBusinessClosure.integration.test.js` | **7/7 PASS** | `F:\hse-local-test\logs\r3-key-suites\raw\__tests__trainingBusinessClosure*` |
| 隐患生产范围 `hazardProductionScope.integration.test.js` | **15/15 PASS** | `F:\hse-local-test\logs\r3-key-suites\raw\__tests__hazardProductionScope*` |
| Outbox 全链路 `sprint05-pg-outbox-chain.test.js`（API→PG 业务+Outbox 同事务→Worker→Mock 飞书；重复请求幂等；503 重试；review 更新） | **3/3 PASS** | `F:\hse-local-test\logs\r3-key-suites\raw\*sprint05*` |
| R03 PostgreSQL 专项（9 组 / 13 文件） | **98/98 PASS，0 failed / 0 skipped** | `F:\hse-local-test\logs\r3-r03\suite-summary.json` |
| Worker 真实子进程运行（启动心跳、真实消费、幂等重放、失败重试、DB 断连恢复、异常退出检测重启、DB 不可达健康检查） | **8/8 步 PASS，exit=0** | `F:\hse-local-test\logs\r3-worker.console.log`、`F:\hse-local-test\logs\r3-worker\*` |

说明：`run-local-worker-runtime-test.cjs` 自身硬编码从 `test_hse_template_r2_01` 克隆到 `test_hse_worker_runtime_02`，本轮未改其内置模板名；它验证 Worker 行为独立于 `014` 可观测列迁移；模板最终初始化 PASS 证据以 `test_r3_template_01` 为准。

## 5. 真实飞书 API 边界

- C6 的 Outbox/Worker 使用进程内飞书 Mock 客户端（`sprint05-pg-outbox-chain.test.js`）及 Worker 子进程测试夹具；**真实飞书开放平台 API 尚未验证**，不得声明已与真实飞书端到端对账。
- PostgreSQL 仍为唯一业务权威来源；飞书仅为异步协作副本；未启用旧双写、未修改自动考核开关（默认关闭）、未开放 D-1~D-6 未授权跨组织权限。

## 6. 遗留与状态

- 当前首发 E2E 与上述关键套件全部 PASS；Task02 其余旧测试债务 25 项分类见 `PG-FAILURE-TRIAGE.md`，不冒充全绿。
- 前端构建结果：**PASS**（`pnpm --filter @vben/web-naive build`，exit=0，`✓ built in 5m 28s`，产出 `dist/index.html`，共 429 个文件、约 7.83 MB；仅存在 `%VITE_APP_TITLE% is not defined` 与 chunk >500kB 警告，不影响构建产物）。原始日志见 `F:\hse-local-test\logs\r3-frontend-build.log` 及本证据包 `logs/frontend/r3-frontend-build.log`。
- 技术状态：**PASS_WITH_GAPS**（首发业务核心闭环、PG 专项、Worker、历史升级 PASS；旧测试债务与真实飞书未验证仍为缺口）；生产状态：**PRODUCTION_NOT_READY**。
