# 历史审计日志 `sys_operation_log.detail` TEXT→JSONB 转换边界测试与修复报告

## 1. 结论

**PASS（修复后）**。使用本机隔离 PostgreSQL 17.10 历史夹具库验证 12 类/边界数据：合法 JSON 对象与数组合法转换；普通文本、以 `{`/`[` 开头但非合法 JSON 的文本、单独 `{`/`[`、非法引号文本均安全保留为 `{"legacy_text": <原始文本>}`；空字符串/纯空白/NULL 转为 NULL 且不丢行。两条转换路径（`sql/unified_schema.sql` 完整初始化链、`server/db/migrations/006_r04_dual_deploy_audit_table.sql` 直接执行）均通过且重复执行幂等。

## 2. 根因

`sql/unified_schema.sql` 与迁移 `006_r04_dual_deploy_audit_table.sql` 原逻辑：

```sql
WHEN btrim(detail::text) ~ '^[\[{]' THEN btrim(detail::text)::jsonb
ELSE jsonb_build_object('legacy_text', detail::text)
```

只按首字符 `{` 或 `[` 判断即强制 `::jsonb` 转换。历史审计 `detail` 中存在以 `{`/`[` 开头的普通文本（例如 `{不是合法JSON: ...`）时，`ALTER TABLE ... ALTER COLUMN detail TYPE JSONB` 抛出 `invalid input syntax for type json`，整个初始化/迁移中止。

修复前已在本机独立夹具库 `test_r4_jsonb_before_01` 复现（日志 `F:\hse-local-test\logs\r4-jsonb-before-fix\bootstrap-before-fix.console.log`）：

```
sql/unified_schema.sql:719: ERROR: invalid input syntax for type json
DETAIL: Token "不是合法JSON" is invalid.
```

## 3. 修复（最小改动，PostgreSQL 17 兼容）

在 `sql/unified_schema.sql` 与 `server/db/migrations/006_r04_dual_deploy_audit_table.sql` 中，使用 PostgreSQL 17 内置 `pg_input_is_valid(text, 'jsonb')` 在转换前校验：

```sql
WHEN btrim(detail::text) ~ '^[\[{]' AND pg_input_is_valid(btrim(detail::text), 'jsonb')
  THEN btrim(detail::text)::jsonb
ELSE jsonb_build_object('legacy_text', detail::text)
```

- 合法 JSON 对象/数组：正常转为 `jsonb`（保留首尾空白裁剪后的合法 JSON 语义）。
- 非法 JSON（包括以 `{`/`[` 开头）：进入 `legacy_text` 分支，原始 `detail::text` 完整写入 `legacy_text`，不丢失字符。
- NULL、空字符串、纯空白：保持 NULL（历史语义不变，历史行不删除）。
- 不使用 `DROP TABLE`、`DROP COLUMN`、`CASCADE`；不删除、不覆盖历史行；重复执行幂等。

修复补丁：见本轮唯一代码提交（`git diff 4b4bdbb..HEAD -- sql/unified_schema.sql server/db/migrations/006_r04_dual_deploy_audit_table.sql`），并随证据包 `patches/LOCAL-TEST-ENVIRONMENT-04.patch` 交付。

## 4. 历史夹具与测试数据

夹具文件：`server/scripts/legacy-audit-jsonb-fixture.sql`（仅本机 `test_*` 库，合成数据，旧版 `sys_operation_log` 结构：`action/module VARCHAR(32)`、`detail TEXT`、无 `user_id`）。共 12 行（ID 98001–98012）：

| ID | 原始 detail 类型 | 修复后期望 | 实测结果 |
|---|---|---|---|
| 98001 | 普通历史文本（含中文） | `legacy_text` 原文 | PASS，原文完整 |
| 98002 | 合法 JSON 对象 | JSONB object，字段/nested/n 保留 | PASS |
| 98003 | 合法 JSON 数组 | JSONB array（2 元素） | PASS |
| 98004 | 以 `{` 开头的非法 JSON 文本 | `legacy_text` 原文 | PASS |
| 98005 | 以 `[` 开头的非法 JSON 文本 | `legacy_text` 原文 | PASS |
| 98006 | 空字符串 `''` | NULL（不丢行） | PASS |
| 98007 | NULL | NULL（不丢行） | PASS |
| 98008 | 纯空白 `'   '` | NULL（不丢行） | PASS |
| 98009 | 仅 `{` | `legacy_text: "{"` | PASS |
| 98010 | 仅 `[` | `legacy_text: "["` | PASS |
| 98011 | 首尾空白包裹的合法 JSON 对象 | 裁剪后转换 JSONB object | PASS |
| 98012 | 非法 JSON 引号文本 | `legacy_text` 原文 | PASS |

同时验证历史行保留：12/12 行全部保留，`operator`/`ip` 旧列保留且回填 `username`/`ip_address`。

## 5. 两条迁移路径验证

测试脚本：`server/scripts/run-legacy-audit-jsonb-test.ps1`；最终复验结果：`F:\hse-local-test\logs\r4-legacy-jsonb-verify\legacy-audit-jsonb-result.json`（`pass=true`，`failures=0`，37 项断言/步骤，耗时约 111 秒，结果 `candidateHead` 记录本轮最终提交）。

| 路径 | 数据库 | 过程 | 结果 |
|---|---|---|---|
| A：完整候选初始化链 | `test_r4_legacy_jsonb_verify_01` | 应用历史夹具 → `local-test-bootstrap.ps1`（unified_schema + migrations 001..014）→ 重复执行 unified_schema/006/013 + `run-migrations --up` | 12 行全部保留；15 项转换断言 PASS；重复前后 schema 指纹一致；数据完全一致 |
| B：迁移 006 独立转换路径 | `test_r4_legacy_jsonb_006_verify_01` | 应用历史夹具 → 直接执行 `006_r04_dual_deploy_audit_table.sql` → 重复执行 006 | 12 行全部保留；15 项转换断言 PASS；重复前后 schema 指纹 `c606fde9c5c20afcd8d377102ffef56f` 一致；数据完全一致 |

原始日志与快照：`F:\hse-local-test\logs\r4-legacy-jsonb-verify.console.log`、`logs/r4-legacy-jsonb-verify/`（`bootstrap-before-snapshot.json`、`bootstrap-after-snapshot.json`、`bootstrap-after-repeat-snapshot.json`、`m006-after-snapshot.json`、`legacy-audit-jsonb-test.log`、schema 指纹文件）。修复前失败复现日志保留在 `logs/r4-jsonb-before-fix/bootstrap-before-fix.console.log`。

## 6. 兼容性说明

- `pg_input_is_valid` 为 PostgreSQL 16+ 内置函数，本机隔离实例 `SHOW server_version` 为 `17.10`，符合 PostgreSQL 17 兼容要求。
- 对空字符串/空白与 NULL，沿用 Task03 既有约定转为 NULL（不保留无内容占位），历史行数与其他字段不变。
- 历史 Schema 综合升级回归（旧审计 + 旧 employee/assignment + file_records/import_logs + hazards + grid_inspection_records）见 `LOCAL-TEST-ENVIRONMENT-04-REGRESSION-REPORT.md`。
