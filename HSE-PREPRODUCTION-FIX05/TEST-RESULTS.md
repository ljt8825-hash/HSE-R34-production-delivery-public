# FIX05 测试与验证结果（TEST-RESULTS）

所有命令在隔离 worktree `F:\hse-preproduction-fix05\worktrees\code-fix05` 与本地隔离 PostgreSQL `127.0.0.1:55433`（`test_hse_fix03_safety` 等测试库）执行；未连接生产、未写生产数据、未部署。
原始日志保留于 `logs/`，退出码文件保留于 `exit-codes/`（与 `evidence/` 同步一份）。首轮失败日志未被覆盖，重跑日志单独保存。

## 1. 全量 Jest（单元测试）

配置：`server/jest.config.js` 仅收集 `**/*.unit.test.js`（不连接数据库）。

| 轮次 | 命令 | 结果 | 退出码 | 原始日志 |
|---|---|---|---|---|
| 第 1 轮（未提交工作树） | `npx jest --runInBand --no-cache` | FAIL：177 套件中 4 失败，2870 用例中 5 失败，2865 通过（172.772s） | `1` | `logs/fix05-full-jest-attempt1-failed.log`；`exit-codes/fix05-full-jest-attempt1-exit.txt` |
| 第 2 轮（提交 `07cb012d` 后） | `npx jest --runInBand --no-cache` | **PASS：177/177 套件，2870/2870 用例通过**（172.733s） | `0` | `logs/fix05-full-jest-attempt2.log`；`exit-codes/fix05-full-jest-attempt2-exit.txt` |

### 第 1 轮失败原因与处理（真实失败，未屏蔽）

1. `__tests__/r04-t0b-pkg2-admin-app.unit.test.js`：既有 mock `server.listen(port, cb)` 只接收两参，而 FIX05 初版 `app.js` 调用 `listen(PORT, HOST, cb)` 导致 `cb is not a function`（2 个用例报错）。
   - 处理：`server/app.js` 改为显式 HOST 时才三参 `listen(PORT, HOST, onListen)`，未设置 HOST 保持历史 `listen(PORT, onListen)`；不修改测试。
2. `__tests__/r04-t3-schema-compat-audit.unit.test.js`（2 个失败）与 `__tests__/wps-reverse-write-hard-ban.unit.test.js`（1 个失败）：`server/db/audit/t3-schema-compat-audit.json` 确定性快照与当前源码不一致（`feishuOutboxWorker.js` 行号 1433→1434；`scannedJsFiles` 1127→1129）。
   - 处理：用官方脚本 `node server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json` 重生成快照（`occurrences=3718` 不变）；未修改测试或断言，exit 0（`logs/fix05-regenerate-t3-audit.log`）。
3. `__tests__/test-governance-config.unit.test.js`（1 个失败）：保护文件测试比较工作树与 `git HEAD`，当时 `server/config/db.js` 未提交，故 `curText` 与 `HEAD` 不一致。
   - 处理：提交代码改动后，工作树与 HEAD 一致；第 2 轮全量通过。

### 针对性重跑（第 1 轮失败相关 + FIX05 单测）

- 命令：`npx jest __tests__/r04-t0b-pkg2-admin-app.unit.test.js __tests__/r04-t3-schema-compat-audit.unit.test.js __tests__/wps-reverse-write-hard-ban.unit.test.js __tests__/fix05-deploy-config.unit.test.js --runInBand --no-cache`
- 结果：**4 套件 / 79 用例全部通过**，退出码 `0`
- 日志：`logs/fix05-targeted-rerun-jest.log`；退出码：`exit-codes/fix05-targeted-rerun-jest-exit.txt`

## 2. FIX05 专项本地验证

| 验证 | 命令/脚本 | 结果 | 退出码 | 证据 |
|---|---|---|---|---|
| 生产只读审计 SQL 静态+隔离 PG 执行 | `node deploy/fix05/validate-readonly-audit-sql.cjs --out ...` | PASS：41 条语句、40 check_id、静态违规 0；本地 `test_hse_fix03_safety` 满库 41/41、新建空库 41/41 均可执行（只读事务） | `0` | `evidence/readonly-audit-sql-validation.json`、`logs/fix05-validate-audit-sql.log` |
| 本地样本审计结果（非生产） | `node F:\...\tmp\run-audit-report.cjs` | 写入 `local-readonly-audit-full-report.txt`（长表清单截断样例，仅证明输出可读） | 0 | `evidence/local-readonly-audit-full-report.txt` |
| 真实 Express 生产模式本地就绪验证 | `node deploy/fix05/verify-local-express-readiness.cjs` | PASS：`HOST=127.0.0.1` 仅回环监听；匿名 health 200 且无 database；管理员 JWT health 200 database connected；无 token `/api/postgres/status` 401；有 token 200 online=true；无 token mobile me 401；未绑定 403；DB 端口 55499 不可达时服务仍监听，health 仍 200 无 database，admin postgres status 503；探针用户已清理 | `0` | `evidence/local-express-readiness.json` |
| 部署模板/脚本静态校验 | `node deploy/fix05/validate-deploy-templates.cjs` | PASS：占位符/默认关闭/敏感信息/前缀顺序检查通过 | `0` | `evidence/deploy-template-validation.json` |
| Express API 静态盘点 | `node deploy/fix05/build-api-inventory.cjs` | 107 路由挂载、544 条唯一 method+path、重复 0；生成 JSON/Markdown | `0` | `deploy/fix05/express-api-inventory.json`、`EXPRESS-API-INVENTORY.md` |
| 飞书直接写入静态审计 | `node server/scripts/audit-feishu-write-paths.cjs --root . --out ...` | 34 findings；`unclassified_runtime_count=0`；`production_ready=false`（旧 Worker 直写 + 真实租户未授权） | `0` | `evidence/feishu-write-audit-static.json` |
| 迁移相关文件盘点 | `node deploy/fix04/inventory-migrations.cjs --root . --out ...` | 194 文件（core_migration 23、pending_approval 13、legacy_sql_or_doc 157、other 1） | `0` | `evidence/migration-inventory-static.json` |
| 迁移账本只读状态 | `node server/db/migrations/run-migrations.cjs --status`（`DB_HOST=127.0.0.1 DB_PORT=55433 DB_NAME=test_hse_fix03_safety`） | 命令 exit 0；`readOnly=true`、`transactionReadOnlySetting=on`、账本 9 条（000–011）；但 `structuralCheck.ok=false`（测试库 204 业务表 > 期望 199，含额外测试表/列，分类 `INITIALIZED_OR_LEDGER_WITH_000`） | `0` | `logs/fix05-migration-status.log` |
| 隔离 PG 集成测试（既有 schema-status） | `npx jest --config jest.r03-pg.config.js --runInBand --runTestsByPath __tests__/r03-pg/r04-t3-schema-status.integration.test.js` | **FAIL（1/3 失败）**：测试专用夹具期望 `employee.department` 列，通用测试库 `test_hse_fix03_safety` 无该列；该测试注释明确仅适用于 `test_hse_t0b_e_schema_01` 专用库，非代码回归。失败日志保留，未覆盖、未改断言 | `1` | `logs/fix05-integration-schema-status.log`；`exit-codes/fix05-integration-schema-status-exit.txt` |

> 说明：迁移状态日志中 `structuralCheck.ok=false` 是**真实结果**：本地通用测试库被历史测试添加了额外表/列（与只读审计 SQL 新增的 A7C 额外表检查发现一致），说明 `run-migrations.cjs` 对非精确指纹库 fail-closed。不能据此说生产库兼容，也不能为了好看去移除测试库对象。

## 3. 测试要求覆盖对照

| 任务书测试要求 | 本轮执行情况 | 结论 |
|---|---|---|
| 全量 Jest，保留原始日志和退出码 | 第 1 轮失败日志保留；第 2 轮 177 套件/2870 用例全部通过，exit 0 | PASS（本地单元测试） |
| 数据库迁移脚本静态审查 | 全量盘点 194 文件 + 核心 9 迁移/rollback/pending 分类审查 + `run-migrations.cjs` 源码审查 | 已完成（方案/静态） |
| 本地隔离 PG 兼容性测试 | 只读审计 SQL 满库/空库执行通过；迁移状态只读执行；schema-status 既有集成因专用夹具库不匹配失败（保留） | 部分 PASS / 部分 FAIL（夹具限制），生产兼容性 NOT_RUN |
| Express 路由、鉴权、权限和健康检查测试 | 544 路由静态盘点 + 真实本地 Express 生产模式启动验证（health、postgres status、mobile me、无 token/未绑定）+ 既有单元测试全量通过 | PASS（本地）；生产部署 NOT_RUN |
| Outbox 事务及 Worker 隔离测试 | 既有 `r03-outbox-worker.unit.test.js`、`r03-closure-outbox-sync.unit.test.js`、`fix03-hazard-outbox-tx.unit.test.js`、`r04-t0b-pkg1-outbox-tx.unit.test.js`、`r04-t0b-pkg2-worker-di.unit.test.js` 等随全量 Jest 通过；Worker 模板独立 systemd、默认关闭 | PASS（单元/契约）；真实飞书 Worker 联调 NOT_RUN |
| 历史数据映射和一致性测试 | `legacyToV1MigrationMatrix` 契约测试随全量通过（24/24）；`r04-legacy-migration` 映射代码审查；真实来源导出/全量对账未执行 | 静态/契约通过；真实一致性 NOT_RUN |
| 微信/飞书/COS 未接入部分标 NOT_RUN | 已全部标 `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 已标注 |
| 不能把 Mock 写成真实外部联调通过 | 本地验证仅为本地 PG/JWT 模拟，真实外部均未声称通过 | 符合 |
| 不覆盖首轮失败日志 | attempt1 与 attempt2 分别保存 | 符合 |

## 4. 最终本地测试结论

- 全量 Jest（单元）：`PASS`（177 套件 / 2870 用例，exit 0，提交后重跑）。
- 专项本地验证：只读 SQL、Express 本地就绪、模板校验、API 盘点、飞书写入静态审计、迁移盘点均 `PASS`（exit 0）。
- 既有 schema-status 集成测试：`FAIL`（1/3，原因为通用测试库夹具不匹配；原始日志保留，不宣称通过）。
- 外部真实联调（微信/飞书/COS）、生产部署、生产迁移、生产只读审计：`NOT_RUN`。
