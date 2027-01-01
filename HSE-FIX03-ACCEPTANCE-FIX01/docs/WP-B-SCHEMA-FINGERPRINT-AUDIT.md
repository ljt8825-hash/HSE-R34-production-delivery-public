# WP-B 完整结构指纹审计报告

## 1. 结论

已替换此前按交集裁剪的 `schema-fingerprint` 方案，新增完整结构指纹引擎 `server/db/migrations/schema-fingerprint-engine.cjs` 和显式兼容映射 `schema-compat-map.json`；`run-migrations.cjs --status` 与 legacy 采纳预检共用同一套快照/规范化/比较逻辑，`--status` 在 `BEGIN TRANSACTION READ ONLY` 中执行并始终返回 `readOnly=true`、`transactionReadOnlySetting=on`。

- 基准来源：全新空库 `test_hse_fix03_fp`（127.0.0.1:55433）从 000+001+005–011 迁移生成（非旧 E2E 库；旧 E2E 库带历史额外表 `hse_material_price`）。
- 基准指纹 SHA256：`c6fe4bf742deecbd218df844716afb6a959a2e0c4206857650c428cebb81d29d`
- 覆盖规模：199 张业务表、3554 列、199 个主键、60 个外键、53 个唯一约束、56 个 CHECK 约束、984 个索引。
- 每对象完整检查：表；列精确 `format_type`（含长度精度）、nullable、default；主键列序；外键列/引用表/引用列/完整约束定义；唯一约束；CHECK 定义；普通索引、唯一索引、部分索引、表达式索引的 unique/primary/partial/expression 标志与规范化定义。
- 额外结构零静默：实际库多出的表/列/约束/索引若非 `schema-compat-map.json` 明确映射，进入 `unknownExtraDifferences` 并 fail-closed；目前仅显式排除基础设施表 `public.schema_migrations`，映射为 `run-migrations.cjs LEDGER_DDL` 迁移创建，非业务结构。`MANUAL_BLOCK` 仍失败。
- 不放宽标准：`schema-fingerprint.json` 由新引擎从干净迁移库只读生成，未为通过而裁剪交集；旧基准 200 表/985 索引已替换为 199 表/984 索引的真实迁移产物基准。

## 2. `--status` 只读证明

- 日志：`logs/fix01-migration-status-readonly.log`，exit 0：`readOnly=true`、`transactionReadOnlySetting="on"`、`structuralCheck.ok=true`、`totalIssues=0`、baseline/actual 指纹均为 `c6fe4bf...`。
- 引擎 `--status` 日志 `logs/fix01-fingerprint-status-fresh.log` exit 0；旧库 `logs/fix01-fingerprint-status-legacy-extra.log` exit 1，准确报出 `extraTables=["hse_material_price"]`，证明不再使用交集算法静默忽略历史独有结构。

## 3. 破坏性测试（8/8 PASS，exit 0）

脚本 `server/scripts/fix03-fingerprint-destructive-tests.cjs`；报告 `evidence/fix01-fingerprint-destructive-report.json`；日志 `logs/fix01-fingerprint-destructive.log`。每个用例在 `test_hse_fix03_fp` 施加破坏后，先抓取对象指纹与全库数据摘要，调用只读 status，再次抓取；断言 status 拒绝、命中预期差异类别、对象指纹与数据摘要前后完全一致，并在 finally 还原后再次 status OK。

| 用例 | 预期拒绝类别 | 结果 | 对象/数据未变 | 还原后 PASS |
|---|---|---|---|---|
| 缺失字段 `hse_business_help.remark` | `missingColumns` | 拒绝，issues=1 | 是 | 是 |
| 字段类型 `remark` 改 `text` | `typeMismatches` | 拒绝，issues=1 | 是 | 是 |
| nullable 不一致 `SET NOT NULL` | `nullableMismatches` | 拒绝，issues=1 | 是 | 是 |
| 唯一部分索引 `uk_hse_help_menu_unique` 被普通索引替换 | `missingIndexes`（unique 标志丢失） | 拒绝，issues=1 | 是 | 是 |
| 额外表 `__wp_b_extra` | `extraTables` | 拒绝，issues=1 | 是 | 是 |
| 额外列 `__wp_b_probe` | `extraColumns` | 拒绝，issues=1 | 是 | 是 |
| 额外 CHECK 约束 `__wp_b_chk` | `extraCheckConstraints` | 拒绝，issues=1 | 是 | 是 |
| 额外表达式索引 `__wp_b_expr_idx` | `extraIndexes` | 拒绝，issues=1 | 是 | 是 |

`--status` 自身在任何用例中均未改变数据库对象或数据；破坏与还原由测试脚本在隔离库执行，最终指纹回到 `c6fe4bf...`。

## 4. 未验证/边界

- 本轮未对生产数据库执行指纹审计；`test_hse_fix03_fp` 是本地一次性隔离库。
- 历史真实旧库（199 表来源）未在本机存在；新引擎对任何未知额外结构默认拒绝，后续需按 `schema-compat-map.json` 逐项提供迁移/兼容/人工阻断映射，不允许静默忽略。
