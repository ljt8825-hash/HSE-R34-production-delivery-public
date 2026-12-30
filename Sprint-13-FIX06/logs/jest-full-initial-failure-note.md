# 首次全量 Jest 失败事实记录（说明性记录，不是原始日志）

- 时间：2026-12-30（FIX06 开发中，修复状态机后首次全量 Jest）。
- 命令：`node node_modules/jest/bin/jest.js --runInBand --ci --forceExit`，退出码 `1`。
- 结果：`Test Suites: 2 failed, 166 passed, 168 total`；`Tests: 3 failed, 2784 passed, 2787 total`。
- 失败套件：
  1. `__tests__/wps-reverse-write-hard-ban.unit.test.js` — 1 test 失败：`真实 authMiddleware + 路由挂载分层验证` 的 t3 SQL 零漂移核对，静态审计 occurrences 中 `server/services/mobileV1OpsService.js` 行号由 356 变为 366。
  2. `__tests__/r04-t3-schema-compat-audit.unit.test.js` — 2 tests 失败：committed JSON 与 buildAudit 不一致、CLI 输出不一致；差异同为静态审计行号变化（356→366 等）。
- 根因：`server/services/mobileV1OpsService.js` 增加事务行锁/连接错误处理代码导致行号变化，而提交的 `server/db/audit/t3-schema-compat-audit.json` 未重新生成。
- 修复：运行 `node server/scripts/audit-t3-schema-compat.cjs --out server/db/audit/t3-schema-compat-audit.json`；随后 focused 两套件 67/67 PASS，重新全量 Jest 168/168 suites、2787/2787 tests，exit 0。
- 过程偏差：首次全量失败运行与最终成功运行写入同一日志路径 `logs/jest-full.log`，首次原始日志被覆盖；本说明仅记录当时观察到的失败事实，不冒充原始日志。最终 `logs/jest-full.log` 与 `logs/jest-full.exit` 为 exit 0 运行。
