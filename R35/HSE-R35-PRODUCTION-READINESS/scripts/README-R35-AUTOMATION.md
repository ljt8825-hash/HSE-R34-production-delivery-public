# R35 自动化验证脚本使用说明

本目录为 R35 交付包中的通用门禁/验证脚本副本，对应代码提交 `21911898b35eee8e45a079f6744ef06868f3d656` 中 `scripts/r35/` 与 `scripts/ci/secret-scan.mjs`。

## 使用前

- 在包含完整仓库结构（`deploy/`、`server/scripts/`、`scripts/deploy/`、`server/db/migrations/`、Compose 文件）的工作树中运行。
- 脚本不读取生产环境变量；本地数据库检查必须显式设置 `R35_ALLOW_LOCAL_TEST_DB=YES`，且只允许 `127.0.0.1/localhost/::1` 与 `test_*` 库。
- 生产只读预检必须显式设置 `R35_ALLOW_PRODUCTION_READONLY=YES` 并获得用户书面阶段 1 授权。
- `TMPDIR` 请指向空间充足的目录；避免在 C 盘空间不足时使用默认 `/tmp`。
- 需要 Node 的 `pg` 模块时设置 `NODE_PATH`（或安装 server 依赖）。

## 主要入口

| 脚本 | 用途 |
| --- | --- |
| `run-r35-validation.sh` | 统一验证入口：缺陷回归、扫描器 205、备份 env 56、脚本静态、Compose/静态预检、隔离 PG 迁移 dry-run、配置归档完整性、隔离恢复演练、部署/回滚门禁 |
| `precheck.sh` | 14 项只读预检（static/local/staging/production-readonly） |
| `db-check.sh` | 数据库迁移前/后/一致性/失败识别（只读） |
| `backup-integrity-check.sh` | 备份文件/清单 SHA256 与结构（gzip/tar.gz/pg_restore --list）验证 |
| `restore-drill.sh` | 本地隔离 `pg_dump/pg_restore` 真实恢复演练（专用 test_r35_drill_* 库，自动清理） |
| `config-app-backup.sh` | 配置/应用版本/部署配置归档与 SHA256 |
| `deploy-preflight.sh` | 部署前静态门禁（不部署） |
| `rollback-gate.sh` | 10 类停止/回滚决策 JSON（不执行回滚） |
| `test-r35-hardening.sh` | R35 111 项回归断言 |
| `ci/secret-scan.mjs` | 仓库凭据扫描器（输出脱敏，不打印明文） |

完整说明见交付文档 `README-R35.md`、`R35-VALIDATION-REPORT.md`、`R35-DEPLOYMENT-RUNBOOK.md`、`R35-ROLLBACK-PLAN.md`。