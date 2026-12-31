# WP-C 本地测试结果与真实退出码

> 原始日志在 `evidence/`；以下退出码均来自本机真实命令返回。退出码文件由 PowerShell 写入。

| 编号 | 测试 | 命令/脚本要点 | 退出码 | 结果 |
|---|---|---:|---:|---|
| 1 | 严格空库迁移 | `run-migrations.cjs --up`（`test_hse_preproduction_empty_02`） | 1 | 失败：`relation "public.users" does not exist`，暴露 baseline/002–004 缺失 |
| 2 | 迁移 dry-run | legacy base + `run-migrations.cjs --dry-run` | 0 | 8 个迁移全部回滚演练通过 |
| 3 | 迁移 up | `run-migrations.cjs --up` | 0 | 001/005–011 全部 applied |
| 4 | 迁移幂等 | 再次 `run-migrations.cjs --up` | 0 | 返回 `[]` |
| 5 | API 集成 | `tools/preproduction-api-integration.cjs` | 0 | 36/36 PASS |
| 6 | 小程序静态适配 | `tools/miniprogram-static-check.cjs` | 0 | 10/10 PASS；43 TS 文件 0 语法错误 |
| 7 | ACCEPTANCE-03 PG 回归 | `server/scripts/fix06-acceptance03-pg-verify.cjs` | 0 | 14/14，allPass=true |
| 8 | ACCEPTANCE-02 PG 回归 | `server/scripts/fix06-acceptance02-pg-verify.cjs` | 0 | 26/26，allPass=true |
| 9 | 合成飞书→PG 迁移演练 | `tools/feishu-migration-rehearsal.cjs` | 0 | 9/9 PASS |
| 10 | 完整 Jest 首轮 | `node node_modules/jest/bin/jest.js --runInBand --ci` | 1 | 169 suites：164 pass / 5 fail；2791 tests：2774 pass / 17 fail |
| 11 | 审计/矩阵三套件重跑 | `r04-t1 / r04-t3 / wps-reverse-write-hard-ban` | 0 | 3 suites / 74 tests PASS |
| 12 | 基线五个套件对照 | 未修改基线 `c0f23a18...` 跑同样 5 suites | 1 | 2 failed / 3 passed；13 failed / 86 passed（证明 13 个失败为基线既有） |
| 13 | 当前分支两个基线失败套件 | `hazard-ac-integration-contract`、`hazard-edit-delete-boundary` | 1 | 2 suites failed；13 failed / 12 passed |
| 14 | 生产只读补采 | `tools/prod-readonly-02.sh` | 0 | 见 WP-A/WP-B |
| 15 | 生产推送/部署/DDL/DML | 未执行 | N/A | 按安全边界禁止 |
| 16 | 前端 Vben lint/typecheck/build | 未执行 | N/A | 工作区无 `node_modules`，本轮不新增安装 |
| 17 | 真实微信/飞书联调 | 未执行 | N/A | 无真实 AppID/Secret/飞书导出授权，外部待授权 |

## 关键日志索引

- 严格空库失败：`evidence/migrations-empty-db.log`
- dry-run/up/idempotent：`evidence/migrations-dryrun.log`、`migrations-up.log`、`migrations-up-idempotent.log`
- API 集成：`evidence/preprod-api-integration.log`
- 小程序静态：`evidence/miniprogram-static-check.log`
- ACC02/03：`evidence/fix06-acceptance02-preprod.log`、`evidence/fix06-acceptance03-preprod.log`
- 迁移演练：`evidence/feishu-migration-rehearsal.log`、`evidence/feishu-migration-rehearsal-result.json`
- Jest：`evidence/server-jest-unit.log`、`evidence/jest-reporting-suites-after-audit-refresh.log`、`evidence/jest-baseline-five-suites.log`、`evidence/jest-hazard-baseline-failures.log`
- 退出码：`evidence/*.exit` 与 `evidence/migrations.exit`
- 原始合成 fixture：`evidence/synthetic-feishu-fixtures.json`

## 说明

- `migrations.exit` 为迁移批量命令中的原始记录，严格空库退出码以 `migrations-empty-db.exit` 与 `migrations-empty-db.log` 为准。
- 所有本地数据库、账号、密码、mock OpenID 均为合成值，不用于生产。
