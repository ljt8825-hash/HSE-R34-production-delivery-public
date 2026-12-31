# HSE-LOCAL-TEST-ENVIRONMENT-04 针对性回归与收口报告

## 1. 最终状态

- **综合状态**：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- **技术状态**：`PASS_WITH_GAPS`（本轮要求的空白初始化、迁移、重复迁移、历史升级、JSONB 边界、首发 E2E、R03、Worker 真实子进程、前端构建全部 PASS；仍保留 Task02 旧测试债务与真实飞书未验证等缺口）
- **生产状态**：`PRODUCTION_NOT_READY`

## 2. 基线与环境

- 分支：`integration/hse-production-acceleration-01`
- Task03 基线：代码提交 `02615c566e7c5dc425a8cc36d6f6f4a64c538857`，最终文档提交 `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`（父提交 `02615c56...`）
- 本轮代码提交（唯一新增代码提交，含本报告）：见证据包 `git/GIT_COORDINATES.txt` 与最终回执；父提交为 `4b4bdbbd32a990c8dff01725fe0a3e0e0019f409`
- 本地隔离 PostgreSQL：`127.0.0.1:55437`（PostgreSQL 17.10，数据目录 `F:\hse-local-test\pgdata`），未连接腾讯云正式库或默认 5432 实例
- 未修改 `main`、未合并/更新 PR #7、未推送 HSE 业务代码；未修改 `G:\hse-dashboard`、`D:\WeChatProjects\miniprogram-1`、生产配置与生产数据；自动考核保持关闭、D-1~D-6 保持关闭

## 3. 针对性回归结果总览

| # | 回归项 | 数据库/对象 | 结果 | 关键实测与证据路径 |
|---|---|---|---|---|
| 1 | 空白隔离库初始化 | `test_r4_blank_template_01`（`-Reset`） | **PASS** | exit=0；steps=70；tables=199；views=13；`run-migrations --up executed=20/20`；耗时 31,762 ms。`logs/r4-blank-init.console.log`、`logs/r4-blank-init/` |
| 2 | 正式迁移完整执行 | 同上（含 001..014） | **PASS** | `executed=20/20`（含 013/014），exit=0 |
| 3 | 连续重复执行迁移 | 同上，`run-migrations.cjs --up` ×2 | **PASS** | 两次 exit=0；schema 指纹重复前后均为 `aae9ce7ce0c42107e4717724c11481e6`。`logs/r4-migration-repeat-1.log`、`-2.log`、`logs/r4-blank-init/schema-fingerprint-*.txt` |
| 4 | 历史 Schema 升级 | `test_r4_legacy_upgrade_01` | **PASS** | `pass=true`，`failures=0`，耗时 37,780 ms；历史行保留、列/索引/约束、重复执行指纹 `32b73daeb4c18b54ede005adc448a503` 一致。`logs/r4-legacy-upgrade.console.log`、`logs/r4-legacy-upgrade/` |
| 5 | 历史审计 JSONB 转换边界 | `test_r4_legacy_jsonb_verify_01`（完整链）、`test_r4_legacy_jsonb_006_verify_01`（006 独立路径） | **PASS（修复后）** | 修复前在 `test_r4_jsonb_before_01` 复现 `invalid input syntax for type json`；修复后两条路径各 15 项转换断言全部 PASS（结果 37 步、failures=0）、12/12 历史行保留、重复执行幂等。详见 `LEGACY-AUDIT-JSONB-CONVERSION-REPORT.md`，日志 `logs/r4-jsonb-before-fix/`、`logs/r4-legacy-jsonb-verify/` |
| 6 | Task03 首发 E2E 10 项 | `test_r3_first_release_e2e_01`（从 `test_r4_blank_template_01` 克隆） | **PASS（最终复测 10/10）** | 第一次运行（`logs/r4-e2e/`）在 `beforeAll` 出现 PG 连接超时，0/10 失败未进入业务断言；无代码改动，随后连续两次运行均 PASS：`logs/r4-e2e-retry/` 10/10（88,286 ms）、`logs/r4-e2e-final/` 10/10（149,944 ms）。初始超时作为环境瞬态如实保留日志，不掩盖 |
| 7 | R03 PostgreSQL 专属专项 | G1–G9 独立隔离库（9 组/13 文件） | **PASS** | `pass=true`，9/9 组，13 文件，98/98 用例，failed=0，skipped=0，xwp13FailureCount=0，耗时 384,017 ms。`logs/r4-r03.console.log`、`logs/r4-r03/suite-summary.json` |
| 8 | Worker 当前候选真实子进程复验 | 模板 `test_r4_worker_template_01` → 运行库 `test_r4_worker_runtime_01` | **PASS** | 8/8 步骤，exit=0，stderr 为空；覆盖启动心跳、消费、幂等、重试、DB 断连恢复、异常退出检测、重启恢复、健康检查。详见 `WORKER-CURRENT-CANDIDATE-REVERIFY-REPORT.md`，日志 `logs/r4-worker*` |
| 9 | 前端生产构建 | `@vben/web-naive`（`pnpm --filter @vben/web-naive build`） | **PASS** | exit=0；`✓ built in 5m 24s`；生成 `dist/index.html`，429 文件约 7.83 MB（7,825,579 字节）；仅 `%VITE_APP_TITLE%` 与 chunk >500kB 警告。`logs/r4-frontend-build.log` |

## 4. 任务 B 修复与验证摘要

- 根因：`sys_operation_log.detail` 原仅按首字符 `^[\[{]` 判断后强制 `::jsonb`，形似 JSON 的普通文本导致整个迁移失败。
- 修复：`sql/unified_schema.sql` 与 `server/db/migrations/006_r04_dual_deploy_audit_table.sql` 均改为 `AND pg_input_is_valid(btrim(detail::text), 'jsonb')` 后再转换；非法文本完整保留为 `{"legacy_text": 原文}`；空字符串/空白/NULL 保持 NULL；无 `DROP/CASCADE`，未删除或覆盖任何历史行。
- 验证：普通文本、合法对象、合法数组、`{` 开头非法文本、`[` 开头非法文本、空字符串、NULL、纯空白、单独 `{`、单独 `[`、空白包裹合法对象、非法引号文本共 12 行全部按预期转换/保留；完整初始化链与迁移 006 独立路径均通过，重复执行结构指纹与数据一致。

## 5. 本轮变更文件清单

| 文件 | 类型 | 说明 |
|---|---|---|
| `sql/unified_schema.sql` | 修改 | `detail` TEXT→JSONB 使用 `pg_input_is_valid` 安全校验，非法 JSON 保留 `legacy_text` |
| `server/db/migrations/006_r04_dual_deploy_audit_table.sql` | 修改 | 与 unified_schema 相同的安全 JSONB 转换逻辑与注释 |
| `server/scripts/run-local-worker-runtime-test.cjs` | 修改（仅测试脚本） | 默认模板改为 `test_r4_worker_template_01`、库 `test_r4_worker_runtime_01`、端口 55437；结果记录 `task=HSE-LOCAL-TEST-ENVIRONMENT-04` 与 `candidateHead`；未改 Worker 业务逻辑 |
| `server/scripts/legacy-audit-jsonb-fixture.sql` | 新增 | 历史 `sys_operation_log` JSONB 边界夹具（12 行合成数据） |
| `server/scripts/run-legacy-audit-jsonb-test.ps1` | 新增 | 两条迁移路径的 JSONB 边界自动验证脚本（仅 `127.0.0.1`、非 5432、`test_*`） |
| `docs/local-test/WORKER-CURRENT-CANDIDATE-REVERIFY-REPORT.md` | 新增 | Worker 当前候选复验报告 |
| `docs/local-test/LEGACY-AUDIT-JSONB-CONVERSION-REPORT.md` | 新增 | 历史审计 JSONB 边界测试与修复报告 |
| `docs/local-test/LOCAL-TEST-ENVIRONMENT-04-REGRESSION-REPORT.md` | 新增 | 本回归与收口报告 |

未修改：Worker 业务代码、权限与组织边界、自动考核开关、PostgreSQL 权威/Feishu 异步副本架构、生产配置、小程序目录、`G:\hse-dashboard`。

## 6. 未通过项、未执行项与真实原因

1. **Task02 遗留 25 项旧测试失败**：本轮未批量修复、未跳过、未降低断言；保留在 Task03 `PG-FAILURE-TRIAGE.md` 的分类中，作为历史测试债务。非本轮扩展范围。
2. **真实飞书开放平台 API 未验证**：Worker/Outbox 闭环使用本地文件 Mock，未访问真实飞书；生产发布前仍需真实环境对账。
3. **E2E 首次运行瞬态失败**：`logs/r4-e2e/` 记录 0/10，均失败在 `beforeAll` 的 `db.testConnection()` 5 秒连接超时，未执行任何业务断言；相同代码与模板随后两次均 10/10 PASS。原因未复现，按本机瞬态连接超时保留记录，不认定为业务缺陷，也不隐瞒。
4. **未执行项**：Docker Desktop 安装/WSL2 验证（等待单独授权）；生产数据库/生产服务器验证；部署、切流、生产发布审批。均不在本轮授权范围。
5. **Task02 旧模板 `test_hse_template_r2_01`**：本轮 Worker 未使用；模板来源已切换为当前候选初始化生成的 `test_r4_worker_template_01`。

## 7. 生产发布剩余阻断项

1. 真实飞书 API 端到端同步、重试与幂等需在受控测试环境验证（当前仅本地 Mock）。
2. Task02 遗留旧测试债务 25 项的最终处置（确认无需修复/纳入后续清理/或逐项修复）需在发布评审中明确。
3. Docker/WSL2 容器化部署与备份恢复演练尚未安装/验证；需单独授权后执行。
4. 生产发布审批、正式数据备份/恢复/回滚方案与授权切流流程尚未完成。
5. 本轮仅本机隔离 PostgreSQL 测试通过，**不得据此宣布生产 READY**；生产状态保持 `PRODUCTION_NOT_READY`。
