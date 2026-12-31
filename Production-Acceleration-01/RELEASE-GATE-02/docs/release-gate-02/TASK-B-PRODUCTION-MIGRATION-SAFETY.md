# HSE-RELEASE-GATE-02 任务 B：正式迁移安全执行链与 006/009/013 专项报告

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- 本机验证数据库：隔离 PG 17.10 `127.0.0.1:55437`（仅本机合成 `test_*` 库；**未连接生产库、未执行任何生产 DDL/DML**）
- 迁移执行器测试库保护：`run-migrations.cjs` 原 `assertSafeTestDatabaseName` 仍保留并调用 `applyUpCore`；**未删除、未放宽测试库保护**。

## 1. 生产迁移包装器（`server/db/migrations/run-production-migrations.cjs`）

包装器复用现有正式迁移链的同一套实现：`run-migrations.cjs` 导出的 `applyUpCore`、`assertCurrentDatabase`、`validateMigrationFileContent`、`listMigrationFiles`、`LEDGER_DDL`、`MIGRATION_LOCK_KEY`、`sha256`。复用内容包括：`public.schema_migrations` 正式账本、文件 SHA256 校验、版本顺序、单迁移单事务、PostgreSQL advisory lock（同一迁移锁）、行数前后统计。没有另起一套迁移逻辑，没有跳过任何失败迁移。

### 1.1 安全门禁参数（全部为强制项，缺一即拒绝）

| 门禁 | 参数/条件 | 拒绝行为 |
| --- | --- | --- |
| 显式生产开关 | `ALLOW_PRODUCTION_MIGRATION=1` | 缺失或非 `1` 直接 exit 2，不连接 DB |
| 预期数据库名 | `--expected-db <name>`，且与实际 `current_database()` 及 `PGDATABASE`（如设置）一致 | 缺失或不一致 exit 2 |
| 预期数据库主机 | `--expected-host <host>`，且与实际 `inet_server_addr()`/解析主机一致 | 缺失或不一致 exit 2 |
| 版本范围 | `--from <version>`、`--to <version>`（允许 `onlyVersions` 列表）；要求范围内正式迁移存在且按序执行；之前的正式迁移必须已入账 | 缺失、倒置、未知版本、前置未入账 exit 2/1 |
| 备份完成校验文件 | `--backup-verification-file <meta.json>`：`status=PASS`、`database`/`host` 匹配、`pgRestoreListVerified=true`、dump 文件 SHA256 与实际一致、文件大小匹配、完成时间不超过默认 24h | 缺失、伪造、失败、过旧、SHA/大小不符 exit 2，不连接 DB |
| 人工确认 | 精确值 `--confirm "MIGRATE <db> ON <host> VERSIONS <from>-<to>"` | 缺失或不精确匹配 exit 2 |
| 合成测试库模式 | `--synthetic-test-only` 仅在同时满足 loopback、端口非 5432、库名 `test_*` 时允许，并输出 `syntheticTestOnly=true, productionExecution=false`；非 synthetic 模式拒绝 `test_*`、loopback、保留库名 | 不满足即 exit 2 |
| 禁止绕过参数 | 拒绝 `--force`、`--skip-sha`、`--ignore-backup`、`--drop`、`--down`、`--password` 等未知/危险参数，且不回显其值 | exit 2 |
| 密码通道 | 不接受命令行密码；仅允许 `PGPASSWORD`/`PGPASSFILE` 由运行环境注入 | 传入密码参数即拒绝 |
| 迁移文件内容 | 禁止迁移文件内顶层 `BEGIN`/`COMMIT`（防止提前提交外层事务）；禁止 `DROP TABLE`/`DROP COLUMN`/`CASCADE` 等模式（由既有 `validateMigrationFileContent` 保持） | exit 2 |

包装器连接后执行只读会话核对：`current_database()`、`current_user`、`inet_server_addr()`、`port`、`server_version`、`pg_is_in_recovery()`；并写审计 JSONL（目标库/host/端口、执行用户、版本范围、每个迁移 applied/alreadyApplied、耗时、`rowCountsBefore/After`、残留 advisory lock 检查）。本轮修复了一个实际发现的问题：`014_rule_engine_observability_columns.sql` 原先包含内层顶层 `BEGIN`/`COMMIT`，在包装器外层事务下会提前提交并破坏事务原子性；已删除 014 顶层事务语句并加注释，重新验证通过。

### 1.2 包装器门禁与迁移专项测试结果

- 测试脚本：`F:\hse-local-test\scripts\release-gate-02\run-migration-gate-tests.cjs`
- 结果：`F:\hse-local-test\logs\release-gate-02\rg2-foundation-tests-result.json`，**38/38 PASS**（exit 0）；原始 stdout `rg2-foundation-tests.stdout.log`。
- 覆盖内容：
  - 21 项门禁拒绝（无参数默认拒绝、缺开关、缺 DB/host/range/backup/confirm、禁止参数 `--force/--skip-sha/--password`、confirm 不匹配、env DB/host 不一致、synthetic 非 test/5432 拒绝、非 synthetic 拒绝 test+loopback、未知/倒置版本范围、备份不存在/status FAIL/过旧、006 备份篡改拒绝）。
  - 006/009/013 锁冲突：另一会话持 advisory lock 时 `lockTimeoutMs=500ms` 返回 `55P03`，事务回滚、账本不写入、DDL 不生效；解锁后重试成功；包装器重复执行幂等；006 SQL 连续直接执行两次幂等。
  - 006 JSONB 14 行边界断言全部通过（见第 2 节）。
  - 009 `status` 宽度变更、历史行保留、可写入 `completed_with_errors`、重复幂等。
  - 013 `file_records`/`import_logs` 历史行保留、补列/回填/NOT NULL/10 个索引、重复幂等。
  - 014 删除顶层 `BEGIN/COMMIT` 后成功应用、列/部分索引/默认值正确、历史行保留、重复幂等。
- 测试库：`test_rg2_jsonb_01`、`test_rg2_009_01`、`test_rg2_013_01`、`test_rg2_014_01`；包装器审计 JSONL：`F:\hse-local-test\logs\release-gate-02\wrapper-audit-test_rg2_*.jsonl`；历史夹具备份：`F:\hse-local-test\backups\release-gate-02-migration-fixtures\`。

## 2. 历史审计日志 JSONB 转换边界（`006_r04_dual_deploy_audit_table.sql`）

### 2.1 原逻辑问题

原条件 `btrim(detail) ~ '^[\\[{]' AND pg_input_is_valid(...)` 只尝试把以 `{`/`[` 开头的文本当 JSONB；普通文本会直接保留为原始字符串（未转成 JSONB 值，或无法统一 JSONB 类型），且以 `{`/`[` 开头但非法 JSON 的文本在仅依赖校验时可能被遗漏/导致转换边界不清。本轮改为 PostgreSQL 17 兼容的安全校验表达式：

```sql
WHEN pg_input_is_valid(btrim(detail::text), 'jsonb') THEN btrim(detail::text)::jsonb
ELSE jsonb_build_object('legacy_text', detail::text)
```

- 使用 `pg_input_is_valid(text, 'jsonb')`（PostgreSQL 16+ 原生函数），不依赖业务猜测前缀；合法性校验与 `::jsonb` 转换在同一 `CASE` 中且同事务执行。
- 合法 JSON 对象/数组（含前后空白）→ 正常转换为 JSONB 对象/数组；合法 JSON 标量字符串/数字也被 `pg_input_is_valid` 判定合法并转换（保留合法 JSON 语义）。
- 以 `{` 开头但非法 JSON 的普通文本 → 不抛异常，存入 `jsonb_build_object('legacy_text', 原文)`；以 `[` 开头但非法 JSON 同理。
- 普通历史文本 → 存入 `legacy_text` 对象，原始字符串逐字保留在 `legacy_text` 值中。
- 空字符串、纯空白、NULL → 按迁移预期归一为 `NULL`（原始 NULL/空语义不伪造业务内容；空串无业务信息可保留为 NULL，已在测试断言）。
- 不删除、不覆盖任何历史记录；不 `DROP TABLE`/`DROP COLUMN`/`CASCADE`；迁移重复执行幂等（`detail` 已是 JSONB 时不再转换/不破坏 `legacy_text`）。
- 兼容性提示：`pg_input_is_valid` 需要 PostgreSQL 16+；生产实际版本尚未取得只读证据，见任务 E/G 的 P1-1，不得以本机 PG17.10 代替生产版本兼容证明。

### 2.2 历史夹具测试结果（独立测试库 `test_rg2_jsonb_01`）

夹具 `F:\hse-local-test\scripts\release-gate-02\fixtures\jsonb-legacy-006-fixture.sql`，共 14 类历史行，全部 PASS：

| 历史输入类型 | 期望/实测 |
| --- | --- |
| 普通历史文本（中文说明） | 保留为 `{"legacy_text": "..."}`，原文逐字存在 |
| 合法 JSON 对象 `{"a":1}` | 转换为 JSONB 对象，键值保持 |
| 合法 JSON 数组 `[1,2]` | 转换为 JSONB 数组，元素保持 |
| `{` 开头但非合法 JSON | 保留为 `legacy_text`，原文完整 |
| `[` 开头但非合法 JSON | 保留为 `legacy_text`，原文完整 |
| 其他非法 `{bad...` | 保留为 `legacy_text` |
| 空字符串 `''` | 归一为 `NULL`（迁移不报错） |
| 纯空白 `'   '` | 归一为 `NULL`（迁移不报错） |
| 单独 `'{'` / `'['` | 保留为 `legacy_text`，原文 `'{'`/`'['` |
| 带前后空白合法对象 `' {"x":1} '` | 去空白后正常转 JSONB 对象 |
| 合法 JSON 字符串标量 | 正常转换 JSONB 字符串标量 |
| 合法 JSON 数字标量 | 正常转换 JSONB 数字标量 |
| operator/ip 回填 | 既有列回填结果保持 |
| created_at Asia/Shanghai | 时区换算断言通过 |
| 重复执行 006 | 行数不减少、历史原文仍可查、幂等 |

测试断言确认：迁移前后总行数一致（无删除/覆盖），每一条原始文本均可在转换后 JSONB 的 `legacy_text` 或合法 JSON 值中还原；历史记录主键/created_at/operator 等字段保留。

## 3. down migration 逐项审查（不得作为自动生产回滚）

审查目录：`server/db/migrations/rollback/`。结论：**所有 down 脚本均不得纳入生产发布自动回滚；`rollback-release.sh` 只回滚应用软链、不触碰数据库；已提交迁移只能经人工审批使用正向补偿或受控恢复**。

| Down 脚本 | 破坏性内容 | 审查结论 |
| --- | --- | --- |
| `001_r03_core_tables_down.sql` | 6 处 `DROP TABLE` | **禁止自动生产回滚**（会删除核心业务表与数据） |
| `005_r04_t0b_pkg4_attachment_gc_down.sql` | 2 处 `DROP TABLE` | **禁止自动生产回滚** |
| `006_r04_dual_deploy_audit_table_down.sql` | 无 DROP/DELETE，仅 `SELECT 1` 注释说明不删审计数据 | 仅账本回退标记语义；不删除审计数据；不用于自动回滚 |
| `007_r04_legacy_migration_ledger_down.sql` | 3 处 `DROP TABLE` | **禁止自动生产回滚** |
| `008_r04_legacy_batch_partial_status_down.sql` | 1 处 `DROP CONSTRAINT` 并恢复旧 CHECK | 若存在 `completed_with_errors` 行会失败；**禁止自动生产回滚**，只能人工评估 |
| `009_r04_legacy_batch_status_width_down.sql` | `ALTER COLUMN TYPE varchar(16)` | 若存在超长状态值会失败/截断风险；**禁止自动生产回滚** |
| `010_r04_mobile_v1_operations_down.sql` | 10 处条件式 DROP INDEX/COLUMN/TABLE + 3 处 DELETE 账本对象记录（带数据校验保护） | 仍属不可逆对象删除，**禁止自动生产回滚**；不得用 `--down` 自动化 |

## 4. 生产执行前置条件（均须显式授权，本轮均未执行）

1. 取得生产 PG 只读版本/权限/Schema 基线（任务 E/P1-1），确认 `server_version_num >= 160000` 与 `pg_input_is_valid` 可用；若低于 16 需先做最小兼容补丁并在等价版本验证，不得直接改生产。
2. 生产维护窗口与变更审批；由有权限人员执行独立原生备份并取得 `status=PASS` 的 meta 校验文件；确认 `pg_restore --list` 可读。
3. 在从生产备份恢复的隔离预发库先用 `--synthetic-test-only` 之外的受控参数完整演练 001→014（含 006/009/013 数据规模、锁等待、耗时、重复幂等、历史数据保留），记录结果并签字。
4. 生产执行时显式提供 `ALLOW_PRODUCTION_MIGRATION=1`、`--expected-db`、`--expected-host`、`--from/--to`、`--backup-verification-file`、精确 `--confirm`；密码只经环境/受保护凭据文件注入，不出现在命令行/日志/证据包。
5. 包装器输出审计 JSONL 归档；出现锁超时/异常中断按事务回滚处理，不跳过失败迁移、不自动删对象、不自动执行 down migration。
6. 本机合成库验证通过**不等于**生产执行通过；本轮未连接生产库、未执行生产 DDL/DML。
