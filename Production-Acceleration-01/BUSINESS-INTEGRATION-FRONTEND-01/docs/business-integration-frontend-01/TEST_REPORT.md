# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 测试报告（绑定候选代码提交）

## 1. 绑定对象与环境

| 项目 | 值 |
|---|---|
| 仓库 | `ljt8825-hash/HSE` |
| 分支 | `integration/hse-business-integration-frontend-01` |
| 固定代码基线 | `093b92a183bd9fcb93539f1bd8487f8f407f5db7`（RG03 代码提交） |
| 本轮候选代码提交（全部测试绑定） | `8370f5c59f39ab80667ddda64691bdde61f75862` |
| 候选代码 Tree | `393864a39e0ecd09949855c193548c34c0e317dd` |
| 候选代码提交父提交 | `093b92a183bd9fcb93539f1bd8487f8f407f5db7` |
| 文档提交说明 | 本报告及后续交付元数据作为候选代码提交之上的 docs-only 提交保存；最终 HEAD/Tree 记录在交付包 `git/GIT_COORDINATES.txt` 与最终回执中。代码、测试与快照在候选代码提交后未再改动。 |
| 本机环境 | Windows 11，Node `v22.23.2`，pnpm `10.33.4`，隔离 PostgreSQL `17.10` @ `127.0.0.1:55437` |
| E2E 合成库 | `test_bif_01_hazard_e2e_v2`（由 `test_r3_template_01` 克隆，仅为合成测试账号与测试数据） |

**证据口径**：除注明“未执行”的项目外，下列结果均为本机真实执行的命令输出；测试前后 `git status` 已核对，测试自动改写并还原的 FIX-09 evidence 文件不计入候选变更。

## 2. 测试结果总表（全部绑定候选代码提交 `8370f5c5…`）

| 序号 | 测试项 | 命令/范围 | 结果 | 日志 |
|---:|---|---|---|---|
| 1 | 第一条正式隐患闭环 E2E（真实 Express + PG） | `jest --config jest.integration.config.js --runInBand --runTestsByPath '__tests__/e2e/hazardBusinessLoop.e2e.test.js'` | **PASS**：1 suite / 3 tests / 3 passed，5.048s，exit 0 | `logs/hazard-e2e-final.log` |
| 2 | 前端隐患 5 个 spec（含本轮业务闭环契约） | `vitest run --dom src/views/hazards/__tests__` | **PASS**：5 files / 48 tests / 48 passed，15.89s，exit 0 | `logs/vitest-hazards-final.log` |
| 3 | 后端隐患相关单元测试（含本轮幂等单测） | `jest --runInBand --testPathPatterns='hazard.*\.unit\.test\.js$'` | **PASS**：14 suites / 154 tests / 154 passed，2.281s，exit 0 | `logs/jest-hazard-unit.log` |
| 4 | T3 审计快照与 WPS 零漂移专项复跑 | `jest --runInBand --runTestsByPath '__tests__/r04-t3-schema-compat-audit.unit.test.js' '__tests__/wps-reverse-write-hard-ban.unit.test.js'` | **PASS**：2 suites / 67 tests / 67 passed，17.876s，exit 0 | `logs/jest-t3-wps-rerun.log` |
| 5 | 全量 Jest 主套件回归 | `server` 下 `jest --runInBand`（`NODE_ENV=test`，清空 `DB_NAME`/`ALLOW_INTEGRATION_TESTS`） | **FAIL（既有日期敏感测试 1 suite / 5 tests）**：173 suites 中 172 passed、1 failed；2857 tests 中 2852 passed、5 failed；169.834s，exit 1 | `logs/jest-main-full.log`、`logs/jest-personnel-insurance.log` |
| 6 | 前端生产构建 | `安全看板vben` 下 `pnpm --filter '@vben/web-naive' build` | **PASS**：exit 0，5m45s；`dist` 428 文件 / 7,827,070 字节 | `logs/frontend-build.log`、`logs/frontend-build-result.json` |

## 3. 第一条闭环 E2E 实测覆盖

测试文件：`server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`（本轮新增，已提交）。真实 Express `app`（未 mock 路由/服务）→ JWT/权限中间件 → `hazardService` → 隔离 PostgreSQL 的 `public.hazards` 等正式表。

1. **完整状态机/权限/审计/展示同步**：`qa_admin` 创建 `discovered`；`qa_viewer` 创建/整改/复查/关闭均 403；`qa_hse` 整改 `discovered→processing`、提交复查 `processing→pending_review`；未复查提前关闭被拒；`review pass` 后保持 `pending_review`；`close` 后为 `closed`；关闭后再次 rectify/submit-review/review/close 全部被拒；列表按 `status=closed&keyword` 可回读终态；`hazard_versions` 中 rectify/submit_review/review/close 各 1 条；`sys_operation_log` 审计记录齐全。
2. **重复提交幂等**：同一 `clientRequestId` 并发两次 `POST /api/hazards` 返回同一 id；库中该幂等键仅 1 条；create 审计仅增加 1 条。
3. **并发竞态与异常回滚**：同一隐患两并发 rectify 恰 1 成功 1 被拒，履历仅 1 条；非法 `rectifyDate=not-a-date` 触发数据库异常后事务回滚，状态仍 `discovered` 且无新增履历。

**边界**：本 E2E 为 HTTP 全链路测试，不是浏览器按钮点击级 UI E2E；未访问生产库/生产数据。

## 4. 全量 Jest 失败项如实说明（非本轮引入）

**结果**：`Test Suites: 1 failed, 172 passed, 173 total`；`Tests: 5 failed, 2852 passed, 2857 total`；`Time: 169.834 s`；`JEST_MAIN_EXIT_CODE=1`。

| 失败 suite | 失败 tests | 日志位置 |
|---|---:|---|
| `server/__tests__/personnel-insurance.unit.test.js` | 5 | `logs/jest-main-full.log` 末尾；单测复跑 `logs/jest-personnel-insurance.log`（1 failed suite / 5 failed / 158 passed / 163 total） |

5 个失败用例均位于 `任务10：统一 active 判定与全写路径语义（提示词10）`：

1. 创建 DB：未来保单在已有 active 时不查冲突、成功写入（不误拦）
2. 创建内存：未来保单在已有 active 时不误拦、成功写入
3. 更新 DB：续保/改期为未来区间时不被另一张 active 误拦（`excludeId` 仅对 active 生效）
4. 更新内存：改期为未来区间时不撞已有 active（与 DB 一致）
5. 直接导入内存：同批第二张同 employee/type active 被拒（`duplicate_active_policy`），未来保单不被误拦

**根因（已核实）**：这些测试按固定“业务日 2026-08-05”编写（注释见测试文件 `:1840`“未来（业务日 2026-08-05）”），但测试请求/校验路径使用当前系统业务日；执行本轮测试时系统日期已滚动至 **2027-01-01**，固定写入的 `startDate: '2027-01-01'` 不再是未来保单，而被 active 冲突校验拦截。
- 该测试文件在本轮**未被修改**：`git diff 093b92a… -- server/__tests__/personnel-insurance.unit.test.js` 为空，候选代码提交中无该文件。
- 本轮代码改动（隐患 schema/service/前端页面）不涉及人员保险模块。
- 按任务边界，**未删除、未跳过、未修改、未弱化任何断言**；该失败作为既有日期敏感测试债务如实列出，需后续以时钟注入/夹具日期更新等独立任务处理，不纳入本轮代码改动。

**首轮全量 Jest 的两项已修复失败（透明记录）**：
- 首轮运行（提交前）为 3 failed suites / 8 failed tests：除上述 5 个日期敏感用例外，`r04-t3-schema-compat-audit.unit.test.js`（2 tests）与 `wps-reverse-write-hard-ban.unit.test.js`（1 test）因本轮 `hazardService.js` 行号变化及新增 2 个 JS 测试文件导致已提交 T3 快照漂移。
- 使用正式生成器重生成后提交，不使用任何排除或降断言：
  `node server/scripts/audit-t3-schema-compat.cjs --out <new>` → 覆盖 `server/db/audit/t3-schema-compat-audit.json`。
  变更核对：`scannedJsFiles` 1125→1127（+2 个新增测试 JS），`scannedSqlSourceFiles` 212→212，`occurrences` 3574→3574；旧/新快照保存在 `logs/t3-schema-compat-audit.old.json`、`logs/t3-schema-compat-audit.new.json`。
- 重生成并在候选提交 `8370f5c5…` 上复跑上述 2 个 suite：67/67 PASS；最终全量回归只剩上述 1 个既有日期敏感 suite。

## 5. 前端改造验证

- **契约与既有隐患测试**：5 files / 48 tests PASS，覆盖：`business-loop-contract.spec.ts`（7 tests，新增幂等键生成/失败重试复用/成功清空/编辑清空、统一进度组件在隐患与三违详情使用、IoT/供应链占位指标已移除）、`ui-boundary.spec.ts`（15）、`fix09-permission-boundary.spec.ts`（8）、`ac-integration-contract.spec.ts`（9）、`edit-delete-boundary.spec.ts`（9）。
- **生产构建**：`pnpm --filter @vben/web-naive build` 于候选工作树执行，exit 0，5m45s，产出 `dist` 428 文件 / 7,827,070 字节。非阻塞警告：`%VITE_APP_TITLE% is not defined`、部分 chunk >500 kB。构建成功只证明可编译打包，**不代表生产运行态或业务数据已验证**。
- **未执行真实浏览器点击级 UI E2E**：本机未安装 Playwright 浏览器缓存，本轮不新增依赖；前端真实链路证据为源码契约测试、生产构建与后端真实 HTTP E2E 的组合。

## 6. 迭代过程中的失败记录（已定位/已修复，不隐藏）

| 迭代 | 失败现象 | 处理 | 结果 |
|---|---|---|---|
| E2E 首轮（`logs/iterations/hazard-e2e-run1.log`） | 审计查询模式 `LIKE '%ID=1'` 未匹配带后缀的 close 描述，1 项断言失败；幂等 create 审计断言受前次数据影响 | 修正为 `%ID=${id}%`；幂等审计改为前后计数差=1；重建隔离库 v2 后重跑 | 3/3 PASS（最终日志） |
| 前端首跑（`logs/iterations/vitest-hazards.log`） | 从仓库根目录运行导致相对路径断言失败；进度文案含“复查确认”触发现有 ui-boundary 禁词 | 改为 `web-naive` 目录运行；文案改为“等待复查结果”（不放宽测试） | 48/48 PASS（最终日志） |
| 全量 Jest 首轮 | 3 suites 失败（T3 快照漂移 2 + WPS 1 + 人员保险日期敏感 5 tests） | T3 按正式生成器重生成快照；人员保险失败保持原测试不动、如实记录 | 172/173 suites PASS；剩余 5 tests 为既有日期敏感债务 |

## 7. 未执行/未确认项

1. 真实浏览器点击级 UI E2E（Playwright 等）未执行。
2. 生产数据库连接/只读基线/生产数据回读/生产 DDL/DML/迁移均未执行；E2E 仅使用本机隔离合成数据库 `test_bif_01_hazard_e2e_v2`。
3. 真实飞书/COS/小程序/Cloudflare/外部 AI 服务未联调；`FEISHU_SYNC_ENABLED`、自动考核、D-1~D-6 保持关闭/未变更。
4. 生产环境部署、重启、切流、Nginx/证书/配置未触碰。
5. 旧 `hazard_record` 检查整改双轨、移动端直接 UPDATE `hazards`、统计权限/口径等业务规则未擅自修改，保持 `BUSINESS_RULE_PENDING`（见 `BUSINESS_RULES_PENDING.md` D-1~D-15）。

## 8. 结论

- 绑定本轮候选代码提交 `8370f5c59f39ab80667ddda64691bdde61f75862`：首条闭环 E2E **PASS 3/3**，前端隐患 5 spec **PASS 48/48**，隐患单测 **PASS 154/154**，T3/WPS 复跑 **PASS 67/67**，前端生产构建 **PASS**。
- 全量 Jest 回归 **172/173 suites PASS（2852/2857 tests）**；剩余失败仅为既有 `personnel-insurance.unit.test.js` 的 5 个日期敏感测试（未修改、未跳过、未弱化），属于既有测试债务，不谎报全绿。
- 技术状态：**PASS_WITH_GAPS**（缺真实浏览器 UI E2E、全量 Jest 尚有 5 个既有日期敏感失败、所有模块生产数据就绪性 `NOT_CONFIRMED`）。
- 生产状态：**PRODUCTION_NOT_READY**；本轮未扩大到首发范围，未获得任何生产执行授权。
