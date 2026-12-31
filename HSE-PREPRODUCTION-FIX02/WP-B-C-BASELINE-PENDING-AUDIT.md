# WP-B/C 基线来源、pending-approval 审计与语句分类

## 基线来源
- 新 `000_baseline_schema.sql`：691,921 bytes，SHA256 `1a0d6b555f520df6c05d5fc0ad697f1c037aad8bc0c163b800908e001df31a12`。
- 生成器：`tools/build-baseline-migration.cjs`，来源 76 sections；生成审计 `server/db/migrations/000_baseline_audit.json` 记录每个来源 `rel/phase/sha256/bytes/stripped` 与 pending 审查决定。
- 基线生成前移除固定管理员 seed；后处理中和 3 处 `ON CONFLICT ... DO UPDATE` 为 `DO NOTHING`，保证配置 seed 不覆盖既有行。

## pending-approval 逐项分类（7 项，全部 allowlist）
| 文件 | 分类 | 用途/运行依赖 | 决策 |
| --- | --- | --- | --- |
| `20261201_accident_closure_schema.sql` | technical-schema-compatible-runtime | accidentService：accidents/accident_rectifications 列与索引 | allow-schema-strip-dml |
| `20261204_hazard_inspection_link.sql` | technical-schema-compatible-runtime | hazardService：hazard_record 关联、`uq_hazards_hazard_record_alive` | allow-schema-strip-dml |
| `20261229_accident_aux_tables.sql` | technical-schema-compatible-runtime | accidentService：accident_attachments/versions/rectifications/investigations | allow-schema-strip-dml |
| `20261229_sprint12_schema_drift.sql` | technical-schema-compatible-runtime | menus.is_deleted、employee 字段、target_role、assessment event log | allow-schema-strip-dml |
| `20261229_sprint12_schema_drift_02_assessment_tables.sql` | technical-schema-compatible-runtime | 规则引擎 metric/月度分值/category_limit | allow-schema-strip-dml |
| `20261229_sprint13_assessment_deduction_dedup.sql` | technical-schema-compatible-runtime | deductionWriter 幂等键、event log 重试字段 | allow-schema-strip-dml |
| `20261230_fix01_assessment_event_compensation.sql` | technical-schema-compatible-runtime | FIX01 assessment claim/compensation（claimed_at） | allow-schema-strip-dml |

所有 allowlist pending 文件仅接纳纯技术兼容结构；其 INSERT/UPDATE/DELETE/TRUNCATE 数据语句全部剥离并做残留检查。目录级门禁会拒绝任何未列入 allowlist 的新 `*.sql`。

## 000 非纯建表语句分类审计（2471 语句）
- 分类：structural schema 894；metadata comment 1050；structural ALTER 161；validation SELECT 11；structural replace view 5；reference config seed（空库专用）189；technical schema block 101；technical schema block + conditional backfill 5；conditional NULL backfill（空库专用）4；initialization audit record（空库专用）4；technical runtime function/trigger 27；structural drop object 20。
- **未分类/禁止 DML：0**；`unexpected INSERT/UPDATE` 未被静默忽略：全部明确标注仅为空库 reference/config seed 或 NULL-only backfill，且 000 只在 `FRESH_EMPTY` 状态执行，任何已有业务库 fail-closed，不可能覆盖既有账号、管理员密码、人员或业务记录。
- 0 处 `ON CONFLICT DO UPDATE`；0 处 `DELETE FROM`/`TRUNCATE`；0 处 `INSERT INTO users/employee`；无默认密码或固定哈希。

## 负向验证
- 注入未审查 `server/sql/pending-approval/20991231_fix02_unreviewed_probe.sql` 后执行生成器：exit 1，明确报 `unreviewed pending-approval SQL present`，原 000 基线哈希不变；探针已删除。
- 原始日志：`logs/wp-c-build-baseline.log`、`logs/wp-c-unreviewed-pending-rejected.log`、`logs/audit-baseline-statements.log`；结构结果：`evidence/baseline-statement-audit.json`。
