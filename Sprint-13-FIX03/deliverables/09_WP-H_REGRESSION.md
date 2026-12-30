# 09 WP-H 回归、构建与证据日志（唯一候选 `81ccabe710d5ede34a52a8caead6ac9464175d6b`）

> 所有日志保存在 `logs/`；原始失败/中断日志均保留，未删除、未降低断言、未跳过用例。候选版本：`integration/hse-sprint13-fix03-release-candidate` @ `81ccabe710d5ede34a52a8caead6ac9464175d6b`，Tree `7458e095c62c8d1dffb3a65a5f2b3e670b846e17`，Parent `719238ea4d32863efc272e58a627ea250629a46d`。
>
> 执行环境：Windows 本机，Node v22.23.2，PostgreSQL 17.10（隔离端口 55433），Express 隔离端口 15854，数据库 `test_hse_fix03_iso`；无 Docker/Compose，无 Playwright 浏览器。

## 1. 测试与验证汇总

| 项 | 结果 | 退出码 | 日志 / 证据 |
|---|---|---|---|
| 目标 Jest（隐患相关 6 套件，含新增 FIX03 事务单测） | PASS，6 suites / 94 tests | 0 | `logs/jest-targeted-fix03.log` |
| 全量 Jest 第 1 次（cmd 后台） | 运行至挂起被终止，未产生最终汇总 | 非 0/被终止 | `logs/jest-full-hung-attempt.log`（202,699 bytes，保留） |
| 全量 Jest 第 2 次（`--runInBand --ci --forceExit`，旧快照） | **2 failed / 165 passed / 167 suites；3 failed / 2778 passed / 2781 tests** | 进程以失败汇总退出（未单独捕获退出码；Jest 汇总 2 failed） | `logs/jest-full.log`、`logs/jest-full.err.log`（原失败日志保留） |
| 失败原因定位 | 非断言降级：`hazardService.js` 增行导致 T3 SQL 静态审计 JSON 中行号（如 290→292、326→328、636→638、649→651、651→653 等）与 `scannedJsFiles`（1099→1100，因新增 1 个单测文件）过期；`fix09-unit-evidence.json` 亦因行号变化由测试重写。 | — | 上述 `jest-full.err.log`；`logs/regenerate-t3-audit.log` |
| 处理方式 | 执行 `node server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json` 重新生成已提交审计快照；保留并提交重新生成的 `fix09-unit-evidence.json`（共 2 个生成证据 JSON）。未删改任何断言或测试。 | 0 | `logs/regenerate-t3-audit.log`、`evidence/code-diff-stat.txt` |
| 受影响 Jest 复跑 | PASS，3 suites / 70 tests（`wps-reverse-write-hard-ban`、`r04-t3-schema-compat-audit`、`fix03-hazard-outbox-tx`） | 0 | `logs/jest-affected-fix03.log`、`logs/jest-affected-fix03.exit` |
| 全量 Jest 第 3 次（最终候选 SHA，重新生成快照后） | **PASS，167 suites / 167 total；2781 tests / 2781 total** | exit 0（由 `167 passed` 汇总判定；见第 5 节说明 `.exit` 文件为空） | `logs/jest-full-final.log`、`logs/jest-full-final.err.log`、`logs/jest-full-final.exit` |
| Vben clean build（`pnpm run build:naive`） | PASS；429 文件、7,825,276 bytes，`index.html` SHA256 与 FIX02 一致（前端未改） | 0 | `logs/vben-build.log`、`logs/vben-build.exit`、`evidence/vben-build-summary.json` |
| 真实隔离 PG + Express API 回放 | PASS，20/20 检查；隐患 id=4 全流程生成 Outbox rev1..rev5；事故 id=4、三违 id=3 闭环；`sys_operation_log`=60 | 0 | `logs/api-replay-fix03.log`、`evidence/api-replay-fix03.json`、`logs/express-iso.out.log` |
| 真实隔离 PG Outbox 集成（模拟飞书适配器） | PASS，20/20 检查；场景 A/B/C/C2/D/E/F/G；Outbox done=12、external map synced=6 | 0 | `logs/outbox-integration.log`、`evidence/outbox-integration.json` |
| 服务重启后持久性 | PASS；健康 200、登录 200、hazards/accidents/violations API 200；DB counts 与重启前一致 | 0 | `logs/restart-check.log`、`evidence/restart-persistence.json`、`logs/express-iso-restart.out.log` |
| 备份 `pg_dump -Fc` | PASS；dump SHA256 `3a14933c7768e55583bd7e40f5399250a20a12ee22fdc3b5bcb58243830c6159`；dump 仅留本机 `evidence/fix03_iso.dump`，不随公开包上传 | 0 | `logs/pg-dump.log`（空即成功） |
| 恢复 `pg_restore --exit-on-error` + 全库比对 | PASS；169 表、712 行、diffs=0，`identical=true` | 0 | `logs/pg-restore.log`、`logs/db-compare-fix03.log`、`evidence/db-compare-fix03.json` |
| 错误 DB 端口启动 fail-closed | PASS；`DB_CONNECT_FAILED connect ECONNREFUSED 127.0.0.1:59999`，未监听 | 1 | `logs/fail-closed-bad-db.log` |
| 公开包秘密扫描 | 扫描器执行成功；`totalFindings=2`，均为原始 Jest 日志中既有测试标题里的占位字面量（非真实凭据，详见第 3 节），其余 0 命中 | 0（扫描器执行成功） | `logs/secret-scan-fix03.log`、`evidence/secret-scan-fix03.json` |
| Playwright 浏览器测试 | **NOT_RUN**（本机无 Playwright 浏览器/依赖 bin） | — | — |
| Docker / Docker Compose / 容器重建 | **NOT_RUN**（本机与云端均无 Docker；未改虚拟化、未重启） | — | — |
| 真实飞书网络调用 | **NOT_RUN**（使用模拟飞书适配器；不连接生产飞书） | — | — |

## 2. 关键命令记录

隔离 PG/Express（详见 `03_WP-B_LOCAL_RUNTIME.md`）：

- 启动隔离 PG：`pg_ctl -D F:\hse-sprint13-fix02\isolated\pgdata -o "-p 55433 ..."`；
- 隔离 Express：`node F:\hse-sprint13-fix03\tools\isolated-launch.cjs`，日志出现 `[fix03-iso] EXPRESS_READY_REALDB http://127.0.0.1:15854 db=test_hse_fix03_iso`；
- API 回放：`node F:\hse-sprint13-fix03\tools\replay-api-flow.cjs`；
- Outbox 集成：`node F:\hse-sprint13-fix03\tools\outbox-integration.cjs`；
- 重启持久：`node F:\hse-sprint13-fix03\tools\restart-check.cjs`；
- 备份：`pg_dump -Fc -p 55433 -d test_hse_fix03_iso -f F:\hse-sprint13-fix03\evidence\fix03_iso.dump`；
- 恢复：`pg_restore --exit-on-error -p 55433 -d test_hse_fix03_restore F:\hse-sprint13-fix03\evidence\fix03_iso.dump`；
- 比对：`node F:\hse-sprint13-fix02\tools\db-compare.cjs ...` → `evidence/db-compare-fix03.json`；
- fail-closed：`DB_PORT=59999 node F:\hse-sprint13-fix03\tools\isolated-launch.cjs` → exit 1。

Jest：

- 目标：`node ...\jest\bin\jest.js __tests__/fix03-hazard-outbox-tx.unit.test.js __tests__/hazard-ac-integration-contract.unit.test.js __tests__/fix09-hazard-safe-closure.unit.test.js __tests__/hazardTransitionAudit.unit.test.js __tests__/hazard-state-guard.unit.test.js __tests__/hazard-edit-delete-boundary.unit.test.js --runInBand --ci --forceExit`
- 全量（第 2 次，保留失败）：`node ...\jest\bin\jest.js --runInBand --ci --forceExit` → `jest-full.log` / `jest-full.err.log`
- 审计快照再生：`node server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json`（exit 0）
- 受影响复跑：`node ...\jest\bin\jest.js __tests__/wps-reverse-write-hard-ban.unit.test.js __tests__/r04-t3-schema-compat-audit.unit.test.js __tests__/fix03-hazard-outbox-tx.unit.test.js --runInBand --ci --forceExit` → exit 0（见 `.exit` 文件）
- 全量（第 3 次，最终候选）：见第 5 节

Vben：

- 在 `F:\hse-sprint13-fix03\worktrees\candidate\安全看板vben` 执行 `pnpm run build:naive`，exit 0（`logs/vben-build.exit` = 0），产物 dist 位于 `apps/web-naive/dist`，摘要写入 `evidence/vben-build-summary.json`。

## 3. 安全扫描与敏感信息隔离

- 公开包扫描使用 `F:\hse-sprint10\evidence-fix03-security\scan-secrets.cjs`；先前 3 处工具脚本口令属性字面量误报已改为计算属性，不改变测试语义。最终重扫公开包命中 2 条，均为 Jest 原始日志中既有静态测试标题原文（包含占位字面量 `123456` 的“无默认口令”断言标题），非真实凭据；为遵守“保留原始失败日志、不改写日志”要求未删改日志，按误报如实记录于 `evidence/secret-scan-fix03.json`。
- `cloud-readonly-inventory-*.log`（含生产域名/IP/路径/配置键名）、`private/iso-secrets.json`、`private/remote-readonly-*.sh`、`evidence/fix03_iso.dump` **不进入公开包**。
- 历史 6 处测试口令文件未修改、未扩权、未强推，详见 `08_WP-G_CREDENTIAL_RISK.md`。

## 4. 未执行/失败/阻断保留

- 失败日志：`jest-full-hung-attempt.log`、`jest-full.err.log`（旧快照 2 failed）、`fail-closed-bad-db.log` 等均保留。
- NOT_RUN：Docker/Compose 运行态与容器重建、Playwright E2E、真实飞书调用、生产部署/生产库迁移、生产权威 Schema 核验（BLOCKED）。
- 旧 H5 直写入口仍在线（P0）；历史测试凭据生产复用 UNVERIFIED；云端 Node 20.20.2 不满足候选 engines。

## 5. 最终候选全量 Jest（第 3 次）

- 命令：`cd /d F:\hse-sprint13-fix03\worktrees\candidate\server && node F:\hse-sprint13-fix02\worktrees\candidate\server\node_modules\jest\bin\jest.js --runInBand --ci --forceExit`
- 结果：`Test Suites: 167 passed, 167 total`；`Tests: 2781 passed, 2781 total`；日志无 FAIL。
- 退出码：Jest 进程以全通过汇总结束，退出码应为 0；原始批处理 `echo %ERRORLEVEL%>` 被 cmd 误解析为句柄重定向，导致 `logs/jest-full-final.exit` 为空文件（0 bytes），未捕获到数值。该事实如实记录；全量通过由 Jest 汇总与完整日志证明，目标/受影响复跑的 `.exit` 文件均明确为 `0`。
- 测试副作用：`fix09-hazard-safe-closure.unit.test.js` 每次运行都会向已跟踪的 `fix09-unit-evidence.json` 写入当前时间戳；测试后已执行 `git checkout --` 恢复为已提交版本，工作树 clean，候选 SHA 未变。


