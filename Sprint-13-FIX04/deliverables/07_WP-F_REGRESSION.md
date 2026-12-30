# 07 WP-F 最终候选回归与原始证据索引

> 所有测试均绑定唯一候选 `1dabd89797bd76d5ce440e65ec4aa3c6905c7b34` / Tree `9b305d7e4fc3736ba8228a7a4e209cf0a7f9650f`；本机 Windows，Node v22.23.2，隔离 PostgreSQL 17.10（`127.0.0.1:55433`，`D:\PostgreSQL\17\bin`）；本机无 Docker/Compose、无 Playwright。

## 1. 测试与退出码总表

| 项目 | 命令/对象（摘要） | 退出码 | 日志/证据 | 结果 |
|---|---|---|---|---|
| 全量 Jest | `server/node_modules/jest/bin/jest.js --runInBand --ci --forceExit`（candidate worktree） | **0** | `logs/jest-full.log`、`logs/jest-full.exit` | **167 suites / 2781 tests PASS**，190.7s |
| 受影响单测（最终） | 4 个与移动端修改/契约/审计相关套件 | **0** | `logs/jest-affected-precommit2.log/.exit=0` | 4 suites / 86 tests PASS |
| 受影响单测（首次，历史保留） | 3 个套件（audit JSON 尚未重生成） | **1** | `logs/jest-affected-precommit.log/.exit=1` | 2 failed / 39 passed（line 号漂移）；重生成 `t3-schema-compat-audit.json` 后上述 86/86 PASS |
| 移动端真实 PG v1 联调 | `tools/mobile-v1-replay.cjs`（Express 15855 + `test_hse_fix04_iso`） | **0** | `logs/mobile-v1-replay.log/.exit`、`evidence/mobile-v1-replay.json` | **21/21 PASS**；隐患 id=10 closed；Outbox rev[1,2,3,4] |
| Outbox Worker 集成 | FIX03 `outbox-integration.cjs` 指向 FIX04 候选（Express 15856 + `test_hse_fix04_worker`） | **0** | `logs/outbox-integration.log/.exit`、`evidence/outbox-integration.json` | **20/20 检查 PASS**（事务/幂等/重试/死信/重放/映射唯一）；快照 done=19、map synced=6、hazards=15、accidents=4、violation_records=3；库内保留 2 条历史测试 dead 事件 |
| 移动端既有 PG 集成测试 | `sprint04-mobile-v1.pg.integration.test.js`（`test_sprint04_mobile_01`） | **1** | `logs/jest-mobile-v1-pg.log/.exit` | **13/13 FAIL**：fixture 写已不存在的 `employee.department` 列；旧测试 fixture 过期，保留失败日志，未降低断言 |
| 备份 dump | `pg_dump -Fc test_hse_fix04_iso` | **0** | `logs/pg-dump.log/.exit`、`evidence/fix04_iso.dump`（1,077,172 bytes，仅本机不公开） | 成功 |
| 恢复 restore | `pg_restore --exit-on-error` 到 `test_hse_fix04_restore` | **0** | `logs/pg-restore.log/.exit` | 成功 |
| 恢复比对 | `db-compare.cjs`（原库 vs 恢复库） | **0** | `logs/db-compare-fix04.log/.exit`、`evidence/db-compare-fix04.json` | `identical=true`，base tables 169/169，rows 719/719，diffs=0 |
| Vben 构建 | `pnpm run build:naive`（candidate） | **0** | `logs/vben-build.log/.exit`、`evidence/vben-build-summary.json` | 429 files，7,825,276 bytes；`index.html` SHA256 `c566ea1bd5f6601daf09ab2cd95fd78c6ba3d8a4db06f683f3a95489ee8f8283` |
| 迁移盘点 | `deploy/fix04/inventory-migrations.cjs` | **0** | `logs/migration-inventory.log/.exit`、`evidence/migration-inventory.json` | 187 文件分类完成 |
| Schema 指纹（隔离库工具自测） | `deploy/fix04/db-schema-fingerprint.cjs` on `test_hse_fix04_iso` | **0** | `logs/schema-fingerprint.log/.exit`、`evidence/schema-fingerprint-test_hse_fix04_iso.json` | 29f945…f5de；176 表/3087 列；非生产权威 |
| DBA SQL（隔离库自测） | `dba-readonly-extract.sql` on `test_hse_fix04_iso` | **0** | `evidence/dba-readonly-extract.test-output.txt`、`logs/dba-readonly-extract.exit` | 11 分区输出完整，非生产 |
| 部署/回滚脚本检查 | `bash -n` 与 PLAN_ONLY 模式 | **0** | `logs/deploy-script-plan.log`、`logs/rollback-script-plan.log` | 仅静态/计划模式；生产未执行 |
| Docker/Compose | 本机/腾讯云无 Docker | **NOT_RUN** | — | 未擅改虚拟化/未重启 |
| 真实微信开发者工具/真机 | 无工具/账号会话 | **NOT_RUN** | — | 仅接口静态比对 + HTTP/PG 联调 |

## 2. 本轮代码变更触发与回归说明

- 候选改动集中在 `server/services/mobileV1OpsService.js`（移动端隐患 4 个写路径接入事务 Outbox）及重生成 `server/db/audit/t3-schema-compat-audit.json`；未改 Worker 映射、PC 隐患路径、事故/三违写入、数据库迁移文件或 main。
- 首次 3 套受影响单测 FAIL 是因 `t3-schema-compat-audit.json` 仍记录旧行号；重生成审计快照后 4 套 86/86 PASS，随后全量 Jest 167/2781 PASS（exit 0）。
- 全量 Jest 运行期间测试改写了 `docs/.../fix09-unit-evidence.json` 的时间戳；测试结束后已 `git checkout --` 还原，`git status` clean，候选 HEAD/Tree/Parent 未变化。
- 最终候选远端 `integration/hse-sprint13-fix04-release-candidate` HEAD 与本地一致 `1dabd897...`；HSE `main` 仍 `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`；PR #7 未更新/未合并。

## 3. 失败/未执行/限制（不隐藏）

1. `sprint04-mobile-v1.pg.integration.test.js` 13/13 FAIL（旧 fixture `employee.department` 列缺失）——日志保留；本轮用真实 schema 的 `mobile-v1-replay.cjs` 覆盖，不改旧测试/断言。
2. `jest-affected-precommit` 早期 2 项失败（审计 JSON 行号过期）——日志保留，已由重生成审计+86/86 通过修复。
3. Worker 重跑时曾因测试库 clone 残留 `external_record_map` 造成 duplicate feishu record 死信（`evidence/outbox-integration-fatal.json` 为中间失败输出）；清理测试库映射后完整通过；原始 fixture reset/重跑日志保留 `logs/pg-reset-worker-fixture*.log`。
4. Docker/Compose、真实微信开发者工具/真机、真实飞书网络、Playwright、生产部署/生产 DB 迁移 = `NOT_RUN`；生产 DB 权威 = `EXTERNAL_BLOCKED`；真实飞书同步未在本轮做生产验证。
5. 本机隔离 Express 进程/DB 属于测试环境，不代表生产运行态；未在生产执行任何脚本。

## 4. 关键证据文件

`evidence/`：`mobile-v1-replay.json`、`outbox-integration.json`、`db-compare-fix04.json`、`vben-build-summary.json`、`migration-inventory.json`、`schema-fingerprint-test_hse_fix04_iso.json`、`dba-readonly-extract.test-output.txt`、`miniprogram-api-comparison.json`、`accident-violation-schema-summary.txt`、`credential-scan-server.json`、`credential-scan-deploy.json`、`cloud-readonly-summary-fix04.md`、`code-diff-stat.txt`、`code-diff.patch`；`logs/` 保留原始输出与 `.exit`。