# HSE-RELEASE-GATE-03 任务 E：Jest 失败收口与全量回归

- 候选代码提交：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`（Tree `c14163fcb0e7d440322919bc209ce1df27a3fb48`，Parent `c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`）
- 分支：`integration/hse-production-acceleration-01`（仅本机，不推送 HSE 远端）
- 本机环境：Windows 11 / Node v22.23.2 / 隔离 PostgreSQL 17.10 `127.0.0.1:55437`（`F:\hse-local-test`）

## E1 上传测试并发干扰收口

- 根因：`server/__tests__/r04-t0b-pkg4-authz-and-routes.unit.test.js` 两个上传失败清理用例向共享 `server/uploads` 目录写入固定/相近临时文件名，并 mock `fs.promises.unlink`；全量并行套件与 `fix01-upload-resource.unit.test.js` 等同时操作 `server/uploads` 时发生临时文件/清理断言干扰。
- 修复（仅测试隔离，不改生产上传逻辑、不删除/跳过/降低断言）：两用例改为生成 8 字节随机唯一临时文件名（位于 `server/uploads` 路径下，不预先 `mkdirSync/writeFileSync` 到共享固定文件），使用 `jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined)` 断言 `unlinkSpy` 被调用该唯一路径；保留 403/回滚/不落库/清理临时文件原断言并在 `finally` 恢复 spy、清理唯一文件。
- 验证：单跑/串行 `fix01-upload-resource.unit.test.js` + `r04-t0b-pkg4-authz-and-routes.unit.test.js` 35/35 PASS；全量 Jest **并行模式** 172 suites/2850 tests 全部 PASS，确认并行稳定通过，未以串行掩盖。
- 修改文件：`server/__tests__/r04-t0b-pkg4-authz-and-routes.unit.test.js`（`fix01-upload-resource.unit.test.js` 未改）。

## E2 T3 静态 SQL 审计快照漂移收口

- 正式生成器：`node server/scripts/audit-t3-schema-compat.cjs --out <temp>`（未排除任何新增含 SQL 的 JS 文件、未缩小扫描目录、未忽略 SQL、未降低断言）。
- 旧 committed 快照（RG02）→ RG03 重新生成快照：
  - `scannedJsFiles`：`1118` → **`1125`**
  - `scannedSqlSourceFiles`：`208` → **`212`**
  - `totalOccurrences`：`3513` → **`3574`**
  - 新增 occurrences：**65 条**，删除/位置变化：**4 条**（`t3-audit-snapshot-diff.json` 完整差异）
  - 新增扫描文件/条目：`server/__tests__/firstReleaseE2E.pg.integration.test.js` 34 条、`server/scripts/legacy-schema-upgrade-fixture.sql` 24 条、`server/scripts/r3-auth-lockout-production-probe.cjs` 3 条、`server/scripts/run-local-worker-runtime-test.cjs` 1 条、`server/middleware/auth.js` 1 条、`server/__tests__/r04-t0b-pkg4-authz-and-routes.unit.test.js` 2 条；4 条 old-only 为对应文本/行号变化（生成器逐条重建快照，非语义漂移）。
  - 审计范围 `auditScope` 未变更；新增 SQL 属于既有仓库 JS/SQL 源文件（含 RG01/RG02 已存在但旧快照未包含的 E2E 与 fixture 文件），应纳入正式审计，故用正式生成器重生成 `server/db/audit/t3-schema-compat-audit.json` 并提交，未做任何白名单排除。
  - 差异说明保存：`F:\hse-local-test\logs\release-gate-03\t3-audit-snapshot-diff.json`、旧快照 `t3-schema-compat-audit.old.json`、新候选临时快照；生成器 stdout 日志 `t3-audit-generator.stdout.log`。
- 重新运行两项审计测试（`wps-reverse-write-hard-ban.unit.test.js`、`r04-t3-schema-compat-audit.unit.test.js`）：**67/67 tests PASS**（`jest-audit-tests.log`）；验证 PG→Feishu 单向同步/禁止反向写入规则与审计快照未破坏。
- `wps-reverse-write-hard-ban`、`r04-t3-schema-compat-audit` 失败根因均为快照漂移，重生成快照后转绿，无代码断言弱化。

## E3 全量回归结果（真实执行，列出全部失败项）

| 回归项 | 结果 | 命令/证据 |
| --- | --- | --- |
| Jest 主套件（并行模式） | **172/172 suites PASS；2850/2850 tests PASS；0 failed；Time 200.057s**（全部通过，无失败项） | `F:\hse-local-test\logs\release-gate-03\jest-main-full.log` |
| 审计两项专项 Jest（串行） | **67/67 PASS** | `F:\hse-local-test\logs\release-gate-03\jest-audit-tests.log` |
| API readiness 真实进程断连/恢复 | **11/11 PASS**（代理正常 ready 200；杀代理后 ready 503/not_ready，匿名 `/api/health` 仍 200；恢复后 ready 200；probe 不可达 exit1、坏参数 exit2） | `api-readiness-result.json`、`api-readiness.stdout.log`、`api-readiness-result.json`（`candidateHead=093b92a1...`） |
| Worker 当前候选 runtime | **8/8 steps PASS，pass=true**（RG03 代码、全新 `test_rg3_worker_runtime_01`） | `rg3-worker-runtime/worker-runtime-result.json`（`candidateHead=093b92a1...`） |
| Worker 并发单实例 | **13/13 PASS**（双/三 Worker 近同时启动、陈旧/损坏锁、advisory lock 配合、once 释放；`candidateHead=093b92a1...`） | `rg3-worker-single/worker-concurrency-result.json`、`worker-concurrency.stdout.log` |
| 生产迁移包装器/006-009-013/迁移专项 | **72/72 PASS**（含参数门禁、TLS、备份重校验、身份、锁冲突 55P03、statement timeout 57014、006/009/013 幂等与历史保留、estimated/exact counts） | `rg3-security-tests-result.json`（`candidateHead=093b92a1...`） |
| 备份/恢复专项 | **含于上述 72/72 PASS**（备份生成 meta/SHA/魔数/list/key counts、密码不泄漏、PGPASSFILE、篡改/替换/截断/过期/损坏拒绝、恢复结构与账本/关键行校验、已有库拒绝、失败残留记录、不自动删库） | 同上 |
| 原生部署静态校验 | **88/88 PASS**（`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST`） | `native-validator-result.json`、`native-validator.stdout.log` |
| 原生部署/回滚脚本行为测试 | **13/13 PASS**（Windows Git Bash + NTFS junction shim + stub node/systemctl；非 systemd 运行态） | `deploy-script-behavior-tests.json`、`deploy-tests/run-deploy-behavior-tests.log` |
| R03 PostgreSQL 集成套件 | **9 groups / 13 文件 / 98 tests PASS（98/98）**，xwp13 失败 0，核心组行数未变 | `F:\hse-local-test\logs\release-gate-03\r03\suite-summary.json`、`r03.console.log` |
| 首发 E2E | **10/10 PASS，failed=0，exit0，233810ms**（`test_r3_first_release_e2e_01`） | `F:\hse-local-test\logs\release-gate-03\e2e\summary.json`、`e2e.console.log`、`e2e\raw\...jest.json` |
| 前端生产构建 | **PASS，exit0，built in 7m20s，dist 429 files / 7,825,579 bytes**（仅 `%VITE_APP_TITLE%`/chunk >500kB/插件耗时提示等非阻断警告） | `F:\hse-local-test\logs\release-gate-03\frontend-build.log` |

- 轮询/回归总失败项：**Jest 主套件 0 失败、R03 0 失败、E2E 0 失败、安全专项 0 失败、Worker 并发 0 失败、部署行为 0 失败、前端构建 0 错误**。
- 未运行/未冒充项：Docker、Ubuntu systemd 真实运行态、真实腾讯云 PG、真实飞书 API、生产备份/云端恢复均为 `NOT_RUN`/`NOT_CONFIRMED`，未用本机模拟冒充真实运行态通过；旧测试债务未批量改绿、未删除/跳过/降低断言。

## E3 结论

- Jest 三项失败已全部收口（E1 测试隔离修复；E2 正式生成器重生成 T3 审计快照并提交）；主套件 172/172、2850/2850 PASS。
- 本机回归除上述明确 `NOT_RUN` 项外无失败；不据此关闭任何生产运行态阻断（见 `TASK-PRODUCTION-BLOCKER-MATRIX.md`）。
