# TEST-REPORT — HSE-GO-LIVE-FINAL-ACCEPTANCE-RECHECK-01

- 最终候选 HEAD：`6a8889649e1d0484aa800010bfd473417ada8596`
- Tree：`75ae5b66c65ed1cd53a1af283094761b604ee0b4`
- Parent / 基线：`f1517b8996484d9effd83282116a7981562f5d5e`
- 所有下列最终结果均在上述最终 HEAD 上重跑；工作树 clean。
- 环境：Windows 11，`C:\Program Files\nodejs\node.exe`，本机隔离 PostgreSQL `127.0.0.1:55437`（`postgres` trust，非生产），隔离库均为 `test_*`。

## 1. 全量 Jest（最终 HEAD）

- cwd：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03\server`
- 命令：`node node_modules/jest/bin/jest.js --runInBand --ci`（`NODE_ENV=test`，未开启 `ALLOW_INTEGRATION_TESTS`）
- 日志：`TEST-LOGS/final-jest-full.log`；退出码文件：`TEST-LOGS/final-jest-full.exit.txt`
- 结果：**Test Suites: 182 passed, 182 total；Tests: 3004 passed, 3004 total；0 failed / 0 skipped；exit 0**；耗时 153.18 s。
- 包含：A 之外全部 server 单元测试、B 新增/修改的旧台账收口与控制层 410 测试、C 的 `safetyOverview.unit.test.js`（20 通过）、T3 schema 兼容审计（重生成快照后通过）、demo-data 生产禁用、health/ledger/TLS 单元等。
- 说明：Jest 每次运行会触碰 tracked 文件 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json` 的时间戳；测试后已 `git checkout --` 恢复，未提交该变更。

## 2. 真实 PostgreSQL 集成/正向 E2E

### 2.1 A — 权威隐患闭环（12/12）

- 命令（cwd=server）：
  `NODE_ENV=test ALLOW_INTEGRATION_TESTS=true DB_HOST=127.0.0.1 DB_PORT=55437 DB_USER=postgres DB_NAME=test_recheck_a_01 R03_TEST_PG_DBNAME=test_recheck_a_01 DB_PASSWORD=local-trust-nonempty-placeholder node node_modules/jest/bin/jest.js --config jest.integration.config.js --runInBand --ci --runTestsByPath __tests__/final-recheck-authoritative-hazard-loop.integration.test.js`
- 日志：`TEST-LOGS/final-hazard-authoritative-pg-e2e.log`；**12 passed / 12 total，exit 0**。
- 覆盖要点：production 账号创建隐患并由服务端落定 `responsible_dept_id`；整改→提交复查→复查通过（`reviewer_id`、`review_result=pass`、`review_date=CURRENT_DATE`）；专用 admin 复查人、hse_manager 关闭人真实 `/api/auth/login`；冒用 `reviewerId/operatorId/closerId/userId/username` 不生效；未认证/无 `req.user` 拒绝；非法状态/未 pass/重复 close/review 拒绝；production B 跨组织 detail/rectify/submit-review 403 零变化；版本履历与审计逐项一致；审计 INSERT 触发器故障导致整事务回滚无半成品，移除后重试成功；终态残留为 0。详见 `AUTHORITATIVE-HAZARD-PG-E2E.md` 与 `TASK-EVIDENCE/A/`。

### 2.2 B — 旧台账写旁路关闭（22/22）

- 命令（cwd=server）：同上但 `--runTestsByPath __tests__/ac01-c-legacy-write-closure.integration.test.js`，DB 仍为 `test_recheck_a_01`。
- 日志：`TEST-LOGS/final-legacy-write-410-integration.log`；**22 passed / 22 total，exit 0**。
- 覆盖：旧整改闭环 9 条、检查中心旧台账写 10 条、风险管控 `generate-hazard` 1 条均返回 HTTP 410 `LEGACY_HAZARD_WRITE_DISABLED`；调用前后权威表与全部旧台账行数快照一致。
- 历史修复说明：B 把 `test.each` 回调改为 `(method, route, body)` 后，原二元组数据行被 Jest 传入 `done` 作为第三参，导致 `.send(done)` 抛错/挂起；最终在测试数据构造处统一归一化为 `[method, route, body || {}]` 三元组，未跳过/未放宽断言。修复后 22/22 即时通过。

### 2.3 其他最终 HEAD 集成回归

| 测试文件 | 隔离库 | 结果 | 日志 |
|---|---|---|---|
| `gl-closure01-completetask.integration.test.js` | `test_ac01_d_01` | 4/4 passed，exit 0 | `TEST-LOGS/final-d-completetask-integration.log` |
| `gl-accel02-mobile-write.idempotency.integration.test.js` | `test_gl_accel02_ab` | 7/7 passed，exit 0 | `TEST-LOGS/final-mobile-idempotency-integration.log` |
| `goLive02RoleScope.integration.test.js` | `test_gl_accel02_c` | 30/30 passed，exit 0 | `TEST-LOGS/final-role-scope-integration.log` |
| `goLive03DbTls.pg.integration.test.js`（`GO_LIVE03_TLS_PG=1`） | `test_gl_accel02_c` | 9/9 passed，exit 0 | `TEST-LOGS/final-tls-pg-integration.log` |

说明：上述四个集成测试复用了上一轮已存在的隔离测试库（未删除/未触碰其他库），测试自身夹具与清理逻辑按既有设计执行；均未连接生产库。

## 3. 数据库迁移与空库装配（D）

- 空库 fresh：在空隔离库 `test_recheck_d_fresh` 执行仓库正式入口
  `server/scripts/local-test-bootstrap.ps1 -DatabaseName test_recheck_d_fresh -Port 55437 -User postgres -Reset ...`（psql `D:\PostgreSQL\17\bin\psql.exe`）。
  - 日志：`TEST-LOGS/final-d-bootstrap-fresh.log`；**70 steps OK，exit 0，tables=212，views=13，elapsed 32.07s**。
  - 正式迁移账本 11 条：`001,005,006,007,008,009,010,011,012,013,014`，全部与磁盘文件 SHA256 匹配。
  - 212 张表含 199 张基础表 + 官方 bootstrap 的培训/ pending-approval 等 13 个对象；与 A 报告 199 张基础表口径差异已说明。
- 幂等：`test_recheck_d_idem`（fresh 模板克隆）再次对全部正式迁移执行 `applyUpCore`：`secondRunApplied=[]`、`noOp=true`、账本与对象计数不变。
- 失败回滚：`test_recheck_d_fail` 在事务内建临时表后触发不存在表异常→`ROLLBACK`；脏表未持久化、对象计数与账本不变。
- down/reapply：`test_recheck_d_rollback` 执行 `applyDown(006)`→`rolled_back`，账本 11→10，`sys_operation_log` 审计表保留；`applyAll` 重放 `006`→账本恢复 11，对象计数与回滚前一致。
- 汇总：`TEST-LOGS/final-d-migrations.json`（绑定最终 HEAD）。

## 4. PC 安全总览 API/浏览器 E2E（C 收口复验，最终 HEAD）

### 4.1 API E2E（24/24）

- 位置：`TASK-EVIDENCE/D/scripts/api-e2e.cjs`（最终 worktree 路径，非旧 wt-c）。
- 日志/结果：`TASK-EVIDENCE/D/api-e2e.log`、`api-e2e-result.json`。
- 结果：**24/24 PASS，exit 0**；未鉴权 401、`grid_inspector` 无权限 403、admin 200。
- 统计断言：总量 6 / 待闭环 5 / 已闭环 1 / 逾期未闭环 1 / 已归属 4 / 未归属 2；`byStatus` 2/2/1/1；`byReviewResult` pass=2/fail=1；`byLevel` 一般 4/较大 1/重大 1；本期(2027) 2；响应域键 `hazard,inspection,violation,training,accident,targets,org`；旧表哨兵（hazard_record 5、rectification_task 4、review_record 7）不计入。
- 清理残留：`{hazards:0,hazardRecord:0,rectification:0,reviewRecord:0,users:0}`。
- 脚本修正：原脚本在最后一条残留断言前计算 `pass` 导致 `summary=23/24`；最终版把统计移到全部断言之后，结果 24/24，未删减任何断言。

### 4.2 真实浏览器 E2E（19/19）

- 启动：Express `app.js`（`NODE_ENV=development`，端口 5800，DB `test_recheck_c_01`，合成 JWT secret）+ Vite（`--mode development --port 5299`，`VITE_GLOB_API_URL=/api`，`VITE_PROXY_TARGET`/`VITE_UPLOADS_PROXY_TARGET=http://127.0.0.1:5800`）。
- 流程：`seed-browser.cjs` → `browser-e2e.cjs` → `cleanup-browser.cjs` → `verify-residual.cjs`。
- 日志/结果：`TASK-EVIDENCE/D/browser-e2e.log`、`browser-e2e-result.json`；截图：`SCREENSHOTS/01-overview-top.png`、`02-overview-stats.png`、`03-overview-after-refresh.png`。
- 结果：**19/19 PASS**；卡片值=权威播种值（总量 6、待闭环 5、待复查 1、整改中 2、逾期 1、已归属 4、未归属 2）；DOM 无旧链/新链；C 区状态/分级/归属口径正确；刷新后数据仍在；Console 0、PageError 0、网络失败/4xx 0；清理残留全 0，`runId users=[]`，旧表与 hazards 计数 0。
- 首次复跑曾出现 6 条 `net::ERR_ABORTED`（主动导航/刷新取消在途 iconify/unpkg/summary 请求）；在主动导航和 reload 前增加 `waitForLoadState('networkidle')` 等待后重跑为 19/19，未过滤任何失败断言。

## 5. 类型检查

- 命令：`vue-tsc --noEmit --skipLibCheck`（cwd=`安全看板vben/apps/web-naive`）。
- 日志：`TEST-LOGS/final-ts-typecheck.log`；对比：`TEST-LOGS/final-ts-compare.json`（基线为上一轮同命令日志 229 个错误）。
- 结果：exit 2；当前 229 个错误，基线 229；忽略行列号后新增 0、减少 0、`substantivelyEqual=true`。属于历史存量错误，本轮修改未引入新增 TS 错误，但也不是 clean typecheck。

## 6. 源码推送与远端回读

- `git push github HEAD:refs/heads/integration/hse-go-live-acceleration-03` 因网络超时失败（exit 128，远端未变化）；改用 `gh api` Git Data API 上传 17 个 blob、以基线 tree 建 tree、建 commit、`PATCH ref`（`force=false`）。远端 commit 与本地 HEAD 完全一致 `6a888964...`，tree `75ae5b66...` 一致。
- 逐文件回读：`TEST-LOGS/final-source-remote-verify.json`；17/17 文件 bytes/SHA256 一致，`head_match/tree_match/parent_match` 均 true；HSE `main` 未变。

## 7. 未执行 / 未验证（NOT_RUN / NOT_VERIFIED）

- 生产 PostgreSQL 连接、生产账号权限、生产 Schema 实际核验；
- 生产 TLS 证书/私钥/CA 实地验证、生产备份恢复演练；
- 生产 Linux/systemd 部署、Nginx 配置、发布审批、部署、切流、回滚演练；
- 真实飞书同步生产联调；
- 全量 `vue-tsc` clean（存量 229 个历史错误仍存在，0 新增）；
- 全量前端 vitest 在最终 worktree 的再次全跑（本轮最终全量 Jest 覆盖 server；C 相关前端 3 个 spec/27 测试在任务 C 工作树通过，最终 worktree 未重新执行其余前端 vitest 套件）。

## 8. 边界与清理

- 未修改 `main`、PR、旧 H5、微信小程序、生产环境、生产配置；未连接生产 PG、未部署、未切流。
- 测试数据均按 RUN_ID 清理；A 终态残留 0，C API/浏览器残留 0，A/B/C 自启进程已停止（本轮浏览器复跑后 5800/5299 无监听）。
- 已移除本轮临时 worktree `wt-a/wt-b/wt-c`（分支保留，用于释放 F 盘空间）；最终候选 worktree 保持 clean；临时 `zz-tmp-debug.test.js` 已删除。
- A/B/C 报告中的任务提交为其各自本地任务提交；最终交付以集成提交 `6a888964...` 为准。
