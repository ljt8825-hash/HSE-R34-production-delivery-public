# R35-DATABASE-READINESS：数据库迁移与双重保护

**状态：** `PASS_WITH_GAPS`（本地隔离验证 PASS；生产迁移未执行，需 DBA 与用户批准；生产准入仍 `NOT_READY`）

## 1. 目标版本与兼容性

- 仓库支持最低 PostgreSQL 13（`db-check.sh` 与迁移前置门禁检查 `server_version_num >= 130000`）。
- 本地隔离环境：PostgreSQL `17.10`（`server_version_num=170010`），`127.0.0.1:5432`，测试库均为 `test_r35_*`，演练后已删除。
- R35 未连接生产数据库，生产实际 PG 版本、扩展、字符集、时区与兼容性为 `EXTERNAL_APPROVAL_REQUIRED`（阶段 1 只读预检）。

## 2. Schema 基线与迁移顺序

权威入口：`scripts/deploy/db-migrate.cjs --with-base --with-r04-baseline`；只读预检：`scripts/deploy/r07-r04-baseline-precheck.cjs`。

| 顺序 | 版本 | 文件 | SHA256 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 001 | `server/db/migrations/001_r03_core_tables.sql` | `f983bad5ba1cba249d4efa0bdeeae576eaca5d6fd51753b14ee94fbfc3639c01` | 核心业务表 |
| 2 | 059 | `server/db/migrations/r07/059_r07_r04_baseline.sql` | `7d3fac62e962fb67a04e365e95f85298ca1dabbe54b86edd05038f6136f631ba` | R04 基线；契约 `r07/059_r07_r04_baseline.contract.json` |
| 3 | 060 | `server/db/migrations/r05/060_r05_migration_run_log.sql` | `ec43795247f761c7d01e2f35b33ae82fa22a4a531205062045d31eec001dae75` | 迁移运行日志 |
| 4 | 061 | `server/db/migrations/r05/061_r05_biz_write_support.sql` | `436a1da42a763cc2bd6f368f15180dbc9c450028548d6732e9288b13b46b98a1` | 业务写入支撑 |

账本表：`public.schema_migrations(version, name, sha256, execution_ms, applied_at)`。  
**BASE 身份表前置：** `public.users(id)` 与 `public.employee(id)` 必须已存在且 `id` 为 integer/bigint；R17 治理结论记录 BASE 权威 DDL 未随仓库提供，需 DBA 提供/确认基线，不能假定空库可直接迁移。

## 3. 幂等性与本地隔离实测

- 空库预检：`migration-precheck-empty-baseline.json`，`ok=false`、缺失 `ID-users`/`ID-employee`、`mutationPerformed=false`（正确 fail-closed）。
- 创建最小隔离身份表后预检：`migration-precheck-min-base.json`，`ok=true`，pending `001,059,060,061`。
- `--dry-run`：`migration-dryrun-min-base.json`，exit 0，`mutationPerformed=false`。
- 隔离库实际执行：`migration-up-test-db.json`，`appliedCount=4`，`failed=[]`。
- 第二次执行幂等：`migration-up-second-run.json`，`appliedCount=0`，`alreadyAppliedCount=4`。
- 一致性：`db-check.sh consistency` 通过 4/4 账本 SHA 与文件一致；`db-check.sh failure` 报告锁 0、无效索引 0、失败标记 0。
- 说明：上述测试库为 `test_r35_migration_20261228`，完成后已 `DROP DATABASE ... WITH (FORCE)`；未触碰 `safety_dashboard` 等现有库。

## 4. 迁移前后检查脚本

`scripts/r35/db-check.sh <pre|post|consistency|failure>`，使用 `PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000'` 只读连接；非 test 库必须同时设置 `R35_DB_MODE=readonly` 与 `R35_ALLOW_PRODUCTION_READONLY=YES`，否则退出 3。

- `pre`：版本、ledger 是否存在（fresh 可 NOT_RUN）、锁可用、活跃写事务。
- `post`：版本、ledger、必需表存在（`R35_REQUIRED_TABLES`）；需在阶段 4 执行后运行。
- `consistency`：逐条核对 `schema_migrations.sha256` 与迁移文件 SHA；不一致 exit 1。
- `failure`：advisory lock、无效索引、失败标记；ledger 缺失时显式 `NOT_RUN` 而不是伪造 PASS。

## 5. 权限最小化与失败中断

- 迁移账号需对目标 schema 具备 DDL/DML 权限并拥有 `schema_migrations` 写入权限；应用运行账号只授予业务所需最小 DML，不授予 DDL/超级用户（具体角色清单由 DBA 在生产阶段 1 核对）。
- 迁移在事务中按版本顺序执行，任一版本失败即停止并回滚该事务；`db-check.sh failure` 用于识别部分失败/残留锁/无效索引。
- 失败后禁止自动重跑或自动恢复；按 `R35-ROLLBACK-PLAN.md` 人工确认。

## 6. 结构回滚 vs 业务数据恢复（双重保护）

- `scripts/deploy/db-rollback.cjs` 与 down SQL 仅能回滚**数据库结构**，且存在不可逆迁移风险：`001` 的 down 会删除核心表，数据丢失不可逆；`059/060/061` 的部分变更可能不可逆或依赖数据快照。
- **结构回滚 ≠ 业务数据恢复。** 禁止宣称执行 Down 即可恢复业务数据。
- 正式迁移前必须完成：阶段 2 生产数据库备份 + SHA256 + 备份有效性检查；阶段 3 变更授权（DBA + 用户）；SQL 备份保留窗口覆盖观察期。
- 对不可逆 Migration 的策略：默认不执行 down；若迁移后发现数据不一致，立即停止并冻结应用写入，由 DBA 依据迁移前备份制定恢复点；数据库发生部分提交或不可逆变更时不得自动执行可能扩大损失的恢复操作。
- 恢复操作说明：阶段 2 备份可用性确认 → 停止应用写入（阶段 7/回滚门禁）→ 由 DBA 在隔离实例验证备份可恢复 → 经用户/DBA 批准后按备份恢复流程执行（生产操作需单独授权，本轮未执行）。