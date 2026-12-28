# R35-BACKUP-RESTORE-PLAN：备份、恢复与回滚体系

**状态：** 准备完成 + 本地隔离真实演练 PASS；生产备份/恢复未执行（禁止未经授权操作）。

## 核心原则

- 备份成功 ≠ 恢复成功；文件存在 ≠ 备份有效；SHA256 一致 ≠ 数据库可恢复；应用回滚 ≠ 数据库回滚。
- 所有备份必须有 SHA256 与大小记录，并通过结构/stub 完整性检查；数据库备份必须通过隔离恢复演练验证。
- 不打印密码、不将 `PGPASSWORD` 写入文件或 Git；凭据仅通过子进程环境传递。

## 备份对象与工具

| 对象 | 工具/脚本 | 完整性验证 | 本地执行状态 |
| --- | --- | --- | --- |
| PostgreSQL 数据库 | `scripts/deploy/db-backup.cjs`（权威）或 `server/scripts/backup.sh` / `deploy/backup-db.sh` | `backup-integrity-check.sh --require-pg-restore`（`pg_restore --list` + SHA256） | 隔离演练实际生成 `pg_dump -Fc` 备份并校验 PASS |
| 配置文件 | 备份流程复制 `.env.production` 等，chmod 600，绝不入 Git/公开包 | SHA256 manifest | 脚本 `config-app-backup.sh --env-file=...` 已准备；本地未包含真实生产 env |
| 应用版本 | `config-app-backup.sh` 记录 HEAD/Tree/Branch/porcelain 行数 | `app-version.txt` 在归档内 manifest | 本地 PASS（157,338 bytes 归档，`tar_gzip_ok`） |
| 部署配置 | `config-app-backup.sh` 打包 `deploy/`、`scripts/deploy/`、迁移文件、Compose 文件 | 归档内 `MANIFEST.sha256` + 外部 `.sha256` sidecar + `backup-report.json` | 本地 PASS（sha256 `e4a62b62...`） |
| 保留策略 | 沿用 `backup.sh` 现有保留天/份数与环境变量，不改变路径、端口、用户、库名、恢复流程 | 备份清单 | 未改生产配置 |

## 恢复前检查

1. 确认备份文件 SHA256 与 sidecar/manifest 一致、非空、可解压/可 `pg_restore --list`。
2. 确认恢复目标数据库为批准的隔离或生产目标，且 `db-check.sh` 只读前置检查通过。
3. 确认应用已冻结写入、当前版本与回滚版本镜像/提交可获取。
4. 确认 DBA/用户批准恢复操作和恢复点（RPO）。

## 本地隔离恢复演练（已真实执行）

命令：`scripts/r35/restore-drill.sh --output=<dir>`（要求 `R35_ALLOW_LOCAL_TEST_DB=YES` 且仅 localhost；自动创建唯一 `test_r35_drill_src_*` 与 `test_r35_drill_dst_*`，结束后强制 DROP 并检查残留）。

最终结果（`unified-validation-r35-final3/restore-drill/restore-drill-summary.json`）：
- 状态：`PASS`，`productionContacted=false`，host `127.0.0.1`
- 备份：`hse_backup_drill_20261228073509_5385.dump`，7599 bytes，`pg_dump -Fc`，SHA256 `27f87d139df9d0edde76d2496e7a6caee1ddb8f7988f88d39421960516164919`
- 完整性：`tar/gzip/archive list=PASS`、`pg_restore_list=PASS`
- 恢复：`pg_restore` exit 0；源/目标校验一致：`250|1ecddd2a8b595770d71929b37886abee`
- 清理：`test_r35_drill_dst_20261228073509_5385`、`test_r35_drill_src_20261228073509_5385` 已删除；无 `test_r35_*` 残留。
- 早期失败记录保留：首次脚本在 `pg_dump/pg_restore` 使用非法 `-X` 参数及 cleanup 受 `PGOPTIONS` 影响；已移除 `-X` 并在 cleanup 清除 `PGOPTIONS`，最终 PASS。

## 恢复后检查

- 应用版本、配置与备份清单一致；`db-check.sh post`、`consistency`、`failure` 通过。
- 核心 API/健康检查按 Runbook 验证；关键业务表行数与迁移前快照/校验和比对（`db-restore.cjs`/`db-backup.cjs` 报告与人工 SQL 抽查）。
- 观察期日志与监控无异常；失败时按回滚决策表停止并人工升级。

## 失败后二次处置

| 情况 | 处置 |
| --- | --- |
| 备份无法验证/损坏 | 禁止进入迁移或部署；重新备份并复核；检查存储/SHA 记录 |
| 恢复中断 | 立即停止后续操作；不自动重试；DBA 判定目标库状态，必要时创建全新隔离实例重试 |
| 恢复后一致性失败 | 停止应用写入；保留现场与日志；由 DBA 依据备份时间点决定重新恢复或回退到原库 |
| 数据库部分提交/不可逆变更 | 禁止自动恢复；人工 DBA + 用户批准，先隔离验证再执行 |
| 应用回滚需求 | 仅回滚应用版本，不假定数据库同步回滚；若 schema 不兼容，同时启动数据库恢复评估 |