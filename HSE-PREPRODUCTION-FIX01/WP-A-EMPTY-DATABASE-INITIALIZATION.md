# WP-A：恢复完整 PostgreSQL 初始化基线

## 结论

**PASS。** 空库可由 `node server/db/migrations/run-migrations.cjs --up` 从零初始化，001～011 中历史缺失的 002～004 经 Git 历史核对确认**从未存在**；本轮新增可审计的 `000_baseline_schema.sql`，以官方初始化脚本和历史迁移为依据，不改写 001/005～011。

## 基线来源与追溯

- 固定父提交：`12b8f0b11dd061136fa7da2347e0b52c042286a9`
- Git 历史确认：`server/db/migrations/` 历史中不存在 002、003、004；空库链路来自官方参考提交 `84ebfeef978f4463885437c6ce66de6ab7103a31` 的 `server/scripts/local-test-bootstrap.ps1`，以及该提交的 `011_legacy_core_schema.sql`、`012_runtime_module_tables.sql`、`013_legacy_schema_upgrade_compat.sql`、`014_rule_engine_observability_columns.sql`。
- 生成器：`tools/build-baseline-migration.cjs`（随代码提交，默认仓库根为 `path.resolve(__dirname, '..')`），聚合 76 个官方 SQL / 参考迁移段落生成 `server/db/migrations/000_baseline_schema.sql`。
- `000_baseline_schema.sql`：690,288 bytes，SHA256 `060a388ea81b9a07e7cd8e2e97b916daaaa1b09895ae2775ce581b3866ee2f3d`。
- 生成器只做可审计的机械处理：剥离嵌套 `BEGIN/COMMIT`、psql 元命令、`ALTER TABLE ... DROP COLUMN`；给旧表 `is_deleted` 探针加 `to_regclass` 守卫；把 `sys_operation_log` 迁移日志中写入 bigint `target_id` 的版本串改为 NULL。
- 本机历史测试库导出的 `legacy-base-schema.sql` 仅用于“历史 Schema 增量升级”的验证样本，**未**把 212 张历史表直接复制为正式基线。

## 迁移执行器变更

`server/db/migrations/run-migrations.cjs`：

- 增加 `BASELINE_VERSION = '000'` 和 `LEGACY_BASELINE_TABLES = users / employee / hazards / hse_org_unit / employee_assignment`。
- 空库：在单一事务中执行 `000_baseline_schema.sql`，成功后在 `schema_migrations` 记录版本、文件名、SHA256。
- 历史库：若账本无 000 且上述 5 张历史表全部存在，不执行 000 DDL，仅以 `000_baseline_schema.sql [adopted-legacy]` 登记基线账本并记录 SHA256，再增量执行 001/005～011。
- `--status` 输出 `baseline` 对象，每项带 `kind: baseline|migration`。
- 已应用迁移文件的 SHA256 与账本不一致时拒绝继续执行；已存在业务数据不由迁移器删除或覆盖。

## 验证结果

| 验证项 | 数据库 | 结果 | 原始日志 |
|---|---|---|---|
| 空库完整初始化 | `test_hse_fix01_base_01`（全新 CREATE DATABASE） | 退出码 0；账本 `000,001,005,006,007,008,009,010,011` | `evidence/logs/wp-a-empty-init-pass.log` |
| 重复执行幂等 | 同上 | 退出码 0；输出 `[]`，不重复执行 | `evidence/logs/wp-a-idempotent-rerun.log` |
| `--status` | 同上 | 退出码 0；baseline version=000、applied=true；ledgerCount=9 | `evidence/logs/wp-a-status.log` |
| 历史 Schema 增量升级 | `test_hse_fix01_legacy_01`（恢复 199 张 public 表） | 恢复退出码 0；runner 退出码 0；000 记录为 `[adopted-legacy]`，001/005～011 应用 | `evidence/logs/wp-a-legacy-restore.log`、`wp-a-legacy-upgrade.log` |
| 中途迁移失败事务回滚 | `test_hse_fix01_fail_01`，临时副本追加会失败且写入标记表的 012 | 退出码非 0；`fail_probe_marker` 不存在；账本无 012；已有 000/001/005～011 保留 | `evidence/logs/wp-a-mid-failure.log`、`wp-a-mid-failure-postcheck.log` |
| SHA256 篡改拒绝 | `test_hse_fix01_fail_01`，临时副本篡改 001 后再执行 | 退出码非 0；提示“已应用迁移 001 内容 SHA256 与账本不一致，拒绝执行”；账本仍为 9 项且无变化 | `evidence/logs/wp-a-sha-mismatch.log`、`wp-a-sha-mismatch-postcheck.log` |
| Schema 审计 | `test_hse_fix01_base_01` | 17/17 关键表存在；200 主键；外键/唯一/检查/索引统计完整；账本 9 项 | `evidence/logs/wp-a-schema-audit.log` |

排障过程中的失败尝试（`wp-a-empty-init-try1..6.log`、`diag-baseline.log`）原样保留，未改写历史日志冒充成功。

## 说明与边界

- `000_baseline_schema.sql` 内含官方初始化 SQL 的基础数据条目（并非全部为纯空表），本轮未删除或改写这些数据。
- 历史库采纳逻辑依赖上述 5 张表存在；若历史库缺少其中之一，会尝试执行完整 000，应在实际历史库升级时先做只读 Schema 核对。
- 全部实验仅使用本机隔离 PostgreSQL（127.0.0.1:55432）和合成数据，未连接生产 PG、未在生产执行任何 DDL/DML。
