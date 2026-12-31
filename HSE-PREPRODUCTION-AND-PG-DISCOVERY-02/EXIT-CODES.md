# 本轮真实退出码汇总

| 文件 | 命令 | 退出码 | 说明 |
|---|---|---:|---|
| `evidence/prod-readonly-02.exit` | 生产只读补采 `prod-readonly-02.sh` | 0 | 补齐只读 API/Worker/env/元数据 |
| `evidence/migrations-empty-db.exit` | 严格空库 `run-migrations.cjs --up` | 1 | `relation "public.users" does not exist`（真实失败，已暴露） |
| `evidence/migrations.exit` | 迁移批量命令输出 | 见 `migrations-up.log` / `migrations-dryrun.log` 对应记录 | dry-run/up/再次 up 均成功 |
| `evidence/preprod-api-integration.exit` | API 集成 | 0 | 36/36 PASS |
| `evidence/miniprogram-static-check.exit` | 小程序静态检查 | 0 | 10/10 PASS |
| `evidence/fix06-acceptance03.exit` | ACC03 PG 回归 | 0 | 14/14 PASS |
| `evidence/fix06-acceptance02.exit` | ACC02 PG 回归 | 0 | 26/26 PASS |
| `evidence/feishu-migration-rehearsal.exit` | 飞书→PG 合成演练 | 0 | 9/9 PASS |
| `evidence/server-jest-unit.exit` | 完整 Jest（首轮） | 1 | 5 suites/17 tests 失败；其中 3 suites/4 tests 为审计漂移已修 |
| `evidence/jest-reporting-suites-after-audit-refresh.exit` | 审计/矩阵三套件重跑 | 0 | 3 suites/74 tests PASS |
| `evidence/jest-baseline-five-suites.exit` | 未修改基线五套件对照 | 1 | 2 failed/3 passed；13 failed/86 passed |
| `evidence/jest-hazard-baseline-failures.exit` | 当前分支两个基线失败套件 | 1 | 2 suites/13 failed |
| `evidence/WP-A-WP-B-prod-readonly-02.err` | 只读补采 stderr | 0 字节 | 无错误输出 |

所有失败均原样保留，未修改历史日志伪造成功。
