# FIX06 测试结果（TEST-RESULTS）

所有日志为原始输出，失败与重跑分别保留；退出码文件逐一对齐。

## 1. 总览

| 测试项 | 命令（cwd 除注明外为 worktree `server/`） | 最终退出码 | 结果 | 原始日志 / 退出码证据 |
|---|---|---|---|---|
| 部署模板静态校验（Windows） | `node deploy/fix06/validate-deploy-templates.cjs`（repo 根） | 0 | PASS | `logs/validate-deploy-templates-fix06-final.log`、`evidence/validate-deploy-templates-exit.txt` |
| 部署模板静态校验（Linux VM） | `node deploy/fix06/validate-deploy-templates.cjs` | 0 | PASS | `logs/linux-rehearsal/validate-deploy-templates-vm.log` / `...-exit.txt` |
| 部署权限加固+运行账号只读+回滚拒绝（Linux VM） | `sudo -n env HSE_RUN_USER=user HSE_RUN_GROUP=user bash deploy/fix06/test-release-permissions.sh` | attempt1=1、attempt2=1、**final=0** | **PASS（第3轮）** | `logs/linux-rehearsal/permission-test-attempt1-fail.log`、`attempt2-fail.log`、`attempt3-pass.log` |
| systemd 单元 verify（Linux VM） | `systemd-analyze verify`（替换占位路径/User 后两模板） | 0 | PASS（仅 verify） | `logs/linux-rehearsal/systemd-analyze-verify.log`（空输出） |
| Nginx 配置语法（Linux VM） | `nginx -t`（隔离端口/自签证书/模板渲染） | 0 | PASS（仅语法） | `logs/linux-rehearsal/nginx-syntax.log` |
| Nginx TLS/反代/跳转/静态（Linux VM，stub upstream） | 见 `LINUX-PREPROD-REHEARSAL.md` | 0 | PASS（仅组件，非真实 Express/PG） | `logs/linux-rehearsal/nginx-start.log`、`nginx-tls-proxy-test.log` |
| 部署/回滚脚本 PLAN_ONLY（Linux VM） | `bash deploy/fix06/deploy-production.sh` / `rollback-production.sh` | 0 | PASS（PLAN_ONLY，不改系统） | `logs/linux-rehearsal/deploy-plan-only.log` / `rollback-plan-only.log` + exit.txt |
| 专用测试库夹具初始化 | `DB_PORT=55439 R03_TEST_PG_PORT=55439 node ..\deploy\fix06\setup-dedicated-schema-test-db.cjs` | 0 | PASS | `logs/setup-dedicated-schema-test-db.log`、`evidence/setup-dedicated-schema-test-db-exit.txt` |
| PG 专用 schema-status 集成测试（首轮） | 同下，漏设 `ALLOW_INTEGRATION_TESTS=true` | 1 | 预期门控拒绝（保留） | `logs/fix06-schema-status-integration-attempt1.log`、`evidence/fix06-schema-status-integration-attempt1-exit.txt` |
| PG 专用 schema-status 集成测试（最终） | `ALLOW_INTEGRATION_TESTS=true DB_PORT=55439 DB_NAME/DB_DATABASE/R03_TEST_PG_DBNAME=test_hse_t0b_e_schema_01 FEISHU_SYNC_ENABLED=false npx jest -c jest.r03-pg.config.js __tests__/r03-pg/r04-t3-schema-status.integration.test.js --runInBand` | 0 | **3/3 PASS** | `logs/fix06-schema-status-integration.log`、`evidence/fix06-schema-status-integration-exit.txt` |
| 飞书直写静态审计（重跑） | `node server/scripts/audit-feishu-write-paths.cjs --root . --out F:\hse-preproduction-fix06\evidence\fix06-feishu-direct-write-audit.json`（repo 根） | 0 | PASS（静态） | `evidence/fix06-feishu-direct-write-audit.json`、stderr 日志空 |
| Vben 依赖安装（离线尝试） | `pnpm install --offline --frozen-lockfile --ignore-scripts` | 1 | 缺 tarball（保留） | `logs/vben-pnpm-install-offline.log`、`evidence/vben-pnpm-install-offline-exit.txt` |
| Vben 依赖安装（最终） | `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline`；`pnpm -r run stub --if-present` | 0 / 0 | PASS（1737 包） | `logs/vben-pnpm-install-prefer-offline.log`、`logs/vben-pnpm-stub.log` |
| Vben 生产构建（attempt1） | `scripts/build-prod.ps1`（node_modules junction） | — | 挂起中止（保留，不计 PASS） | `logs/vben-prod-build-attempt1-hung-junction.log` |
| Vben 生产构建（attempt2/3） | 同上 | 1 / 1 | 失败（缺 workspace stub；dist `/mw` 门禁） | `logs/vben-prod-build-attempt2.log`、`logs/vben-prod-build.log` |
| Vben 生产构建（最终） | `scripts/build-prod.ps1`（repo 根） | **0** | **PASS：429 文件 / 7,827,701 bytes，dist gate 0 findings** | `logs/vben-prod-build-final.log`、`evidence/vben-prod-build-exit.txt`、`evidence/vben-config-audit.json`、`evidence/vben-dist-manifest-fix06.csv` |
| 全量 Jest（第1轮） | `NODE_ENV=test npx jest --runInBand --ci` | **1** | 5 suites / 22 tests 失败（保留） | `logs/fix06-full-jest-attempt1-failed.log`（736KB）、`evidence/fix06-full-jest-attempt1-failed-exit.txt` |
| 全量 Jest（第2轮/最终） | 同上 | **0** | **178 suites / 178；2872 tests / 2872 PASS；150.493s** | `logs/fix06-full-jest.log`（699KB）、`evidence/fix06-full-jest-exit.txt` |
| 全量 Jest 修改后定向回归 | 人员保险/行为导入两套件、MW 排除套件及静态检查 | 0 | PASS | `logs/fix06-personnel-insurance-targeted.log`（首轮失败1，attempt2 pass）、`logs/fix06-audit-targeted.log`、`logs/fix06-mw-exclusion-targeted-final.log` |
| T3 兼容审计 JSON 重新生成 | `node scripts/audit-t3-schema-compat.cjs --out db/audit/t3-schema-compat-audit.json`（server） | 0 | PASS（occurrences 3718；scannedJsFiles 1130） | `logs/fix06-regenerate-t3-audit.log`、`evidence/fix06-regenerate-t3-audit-exit.txt` |

## 2. 全量 Jest 首轮失败与修复说明（不降断言、不跳过）

第1轮：`Tests: 22 failed, 2850 passed, 2872 total；Test Suites: 5 failed, 173 passed, 178 total`，exit 1。原因与处理：

1. `personnel-insurance.unit.test.js`、`import-personnel-behavior.unit.test.js`（18 用例）：当前日期 2027-01-02 已过测试中固定“活动保单到期日 2027-01-01”，导致活动保单被判定过期。
   - 处理：将这两个测试文件中活动夹具的固定到期日改为 `'2099-12-31'`；`personnel-insurance` 中固定在 `today=2026-08-05` 的真值表用例恢复/保留原日期（含 `['未来', true, '2027-01-01', '2027-12-31', 'uninsured', 1]`、`['起期晚于止期-起期在未来', true, '2027-06-01', '2027-01-01', 'uninsured', 3]`）；不改变断言、不跳过。
2. `mw-exclusion-check.unit.test.js`（4 用例）：`routes/index.ts` 生产 `/mw` 路由过滤逻辑改动后期望变化。
   - 处理：未修改/未放宽 `mw-exclusion-check.unit.test.js`；先按路由名过滤失败，最终采用运行时还原 `/mw` 前缀的实现，使现有静态+运行期契约均满足；该套件最终 23/23 PASS，`--static-only` exit 0，dist gate 0 findings。
3. `wps-reverse-write-hard-ban.unit.test.js`、`r04-t3-schema-compat-audit.unit.test.js`：新增 `server/__tests__/fix06-deploy-hardening.unit.test.js` 使扫描 JS 文件 1129→1130，承诺的 `t3-schema-compat-audit.json` 与 `wps` 审计基线不一致。
   - 处理：用原审计脚本重生成 `db/audit/t3-schema-compat-audit.json`（不改断言、不隐藏扫描文件）。

第2轮最终：`Test Suites: 178 passed / 178 total；Tests: 2872 passed / 2872 total；Snapshots: 0；Time: 150.493s`，exit 0。

补充说明：全量测试会改写 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`，已 `git checkout --` 恢复，不纳入变更。之后对 `personnel-insurance.unit.test.js` 做过行尾规范回 LF（早前写入产生 CRLF 导致大 diff；最终 diff 32 行、语义不变），**未在改行尾后再次重跑全量 Jest**；全量日志对应该文件语义相同的内容，最终 diff 以 `FIX06-SOURCE-CHANGES.patch` 为准。

## 3. 未运行 / 外部未接入项（禁止写成 Mock 通过）

| 项 | 状态 | 原因 |
|---|---|---|
| 真实微信登录/绑定/解绑、真机联调 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无真实 AppID/AppSecret/业务域名/测试员工 |
| 真实飞书测试租户 Worker 同步/限流/重试/死信/对账 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无测试租户/表副本/最小权限应用 |
| 真实 COS 上传/签名/过期/越权/生命周期 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无隔离测试桶；未连接生产桶 |
| 生产 PostgreSQL 只读审计/兼容性 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无生产只读账号/网络 |
| 生产备份/PITR 恢复 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无 DBA 记录/权限 |
| Linux 预发真实部署、systemd start/stop、Express+PG、故障回滚 | `NOT_RUN` | 隔离 VM 无 systemd PID1、无 PG server/psql、apt 503；无独立预发环境 |
| 生产主机/Nginx/旧 Worker/旧 H5 流量只读盘点 | `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED` | 无授权/只读账号 |

## 4. 结论

`LOCAL_TEST_STATUS = PASS`（本地隔离测试、静态检查、Vben 生产构建、全量 Jest 通过；外部联调与生产验证均未执行，不计 PASS）。
