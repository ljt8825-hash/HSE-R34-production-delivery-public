# WP-A 额外主键指纹闭环

## 1. 问题与修复

独立验收指出：完整结构指纹 `compareComplete` 正向遍历基准主键时，可检测缺失或变更主键，但实际库存在基准表中不存在的额外主键，可能不会被纳入主键差异。

修复文件：`server/db/migrations/schema-fingerprint-engine.cjs`。

- `compareComplete` 新增反向遍历：对 actual `primaryKeys` 中每个表，如果 baseline `primaryKeys` 无该表，则进入 `extraPrimaryKeys`，同时进入 `unknownExtraDifferences`（除非显式兼容映射）。
- 缺失主键、变更主键（列序/列集合变化）原逻辑保留。
- 只有 `server/db/migrations/schema-compat-map.json` 中 `kind=primaryKey` 的显式映射可分类额外主键；`MANUAL_BLOCK` 仍失败。
- 未放宽基准：`schema-fingerprint.json` 保持 199 表 / 3554 列 / 199 主键基准与指纹 `c6fe4bf742deecbd218df844716afb6a959a2e0c4206857650c428cebb81d29d`。
- 生成与验证继续共用同一快照/规范化/比较函数，`--status` 在只读事务中执行。

## 2. 破坏性测试（9/9 PASS，exit 0）

脚本：`server/scripts/fix03-fingerprint-destructive-tests.cjs`；报告：`evidence/fix02-fingerprint-destructive-report.json`；日志：`logs/fix02-fingerprint-destructive.log`。

新增 `extra_primary_key` 用例：在隔离库 `test_hse_fix03_fp` 执行 `CREATE TABLE public.__wp_a_extra_pk (id integer NOT NULL, PRIMARY KEY (id))`，调用只读 `--status`，预期命中 `extraPrimaryKeys`，并在 `finally` 还原。每个用例在破坏后、status 前后分别抓取对象指纹与全库数据摘要，并验证 status 不改变任何对象或数据、还原后基准恢复。

| 用例 | 预期类别 | 结果 | 数据库对象/数据未变 | 还原后基准恢复 |
|---|---|---|---|---|
| missing_column | missingColumns | 拒绝，issues=1 | 是 | 是 |
| type_mismatch | typeMismatches | 拒绝，issues=1 | 是 | 是 |
| nullable_mismatch | nullableMismatches | 拒绝，issues=1 | 是 | 是 |
| unique_index_replaced_by_ordinary_index | missingIndexes | 拒绝，issues=1 | 是 | 是 |
| extra_table | extraTables | 拒绝，issues=1 | 是 | 是 |
| **extra_primary_key** | **extraPrimaryKeys** | **拒绝，issues=3（额外表+额外主键+未知差异）** | **是** | **是** |
| extra_column | extraColumns | 拒绝，issues=1 | 是 | 是 |
| extra_check_constraint | extraCheckConstraints | 拒绝，issues=1 | 是 | 是 |
| extra_expression_index | extraIndexes | 拒绝，issues=1 | 是 | 是 |

新增单测 `server/__tests__/fix02-schema-fingerprint-pk.unit.test.js` 覆盖缺失、变更、额外主键、显式兼容映射和 `MANUAL_BLOCK`；与更新后的测试库安全单测合并运行 2 suites / 20 tests PASS。

## 3. 只读与回归状态

- `--status` fresh 库：`ok=true`、`totalIssues=0`、指纹 `c6fe4bf...`，exit 0（`logs/fix02-fingerprint-status-fresh.log`）。
- 迁移 `--status`：`readOnly=true`、`transactionReadOnlySetting="on"`、`structuralCheck.ok=true`，exit 0（`logs/fix02-migration-status-readonly.log`）。
- 含历史额外表的旧 E2E 库 `test_hse_fix03_e2e`：fail-closed，exit 1，报出 `extraTables=["hse_material_price"]` 且 `extraPrimaryKeys` 命中该表的额外主键；未忽略、未自动放行（`logs/fix02-fingerprint-status-legacy-extra.log`）。
- 未对生产数据库执行任何指纹操作；上述均在本地隔离库完成。
