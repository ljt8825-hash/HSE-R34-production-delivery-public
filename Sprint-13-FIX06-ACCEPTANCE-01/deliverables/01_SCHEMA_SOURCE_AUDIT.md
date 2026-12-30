# 01. `public.hazard_versions` 表结构来源审查报告

## 1. 审查结论

原 FIX06 候选（`fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`）及 `main`（`dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`）的正式 SQL 迁移链（`001`、`005`–`010`）均**没有**创建 `public.hazard_versions`。

该表在原代码中仅由 `server/services/hazardService.js` 的 `ensureTables()` 运行期以 `CREATE TABLE IF NOT EXISTS hazard_versions (...)` 方式创建，并创建普通索引 `idx_hazard_versions_hazard`；不是正式迁移机制，且原建表语句**没有** `hazard_id -> hazards(id)` 外键、没有 `(hazard_id, version)` 唯一约束。

因此 `recordHazardAudit()` 写入 `public.hazard_versions` 在正式迁移口径下缺少建表证据，构成需要收口的 Schema 缺口。

## 2. 证据来源

原始搜索记录：`evidence/schema-source-search.txt`。

结论依据：

1. `main` / 原候选的 `server/db/migrations/*.sql`、`server/sql/*.sql` 中不存在 `CREATE TABLE ... hazard_versions` 或任何 `hazard_versions` 引用。
2. `server/db/audit/sprint07-prod-schema-readonly-check.sql` 与对应 README 已记录：`hazard_attachments`、`hazard_versions` 属于 `ensureTables()` 运行期新增表，001–010 正式迁移未定义；生产若缺失标 `NEEDS_MIGRATION`，不自动迁移。
3. 原候选 `server/services/hazardService.js` L103–114 运行期建表；`tablesInitialized` 内存标志 + `try/catch` 吞掉初始化异常（原 L149–151），初始化失败不会阻止后续流程，审计写入时才会暴露缺表。
4. 原候选全部活跃 SQL 写入点：
   - `server/services/mobileV1OpsService.js` L569–573：`recordHazardAudit()` 固定 `version='1.0'`；
   - `server/services/hazardService.js` L1327–1333：`writeHazardVersionInTx()` 固定 `'1.0'`；
   - `server/services/hazardService.js` L1815–1867：`uploadAttachment()` 插入版本，使用上传请求的 `version`（默认 `'1.0'`）；
   - `server/services/hazardService.js` L1895–1916：`deleteAttachment()` 插入版本，复用附件原 `version`。
5. 测试 Fixture 与历史脚本存在对 `hazard_versions` 的 mock/清理动作（见搜索证据），但没有其他正式 Schema 创建语句。

## 3. 原表实际结构（隔离库观测）

在旧隔离库 `test_hse_fix06_iso`（001–010 旧 Schema，90 条行数据）观测到：

| 列 | 类型/默认值 |
|---|---|
| `id` | `bigserial PRIMARY KEY` |
| `hazard_id` | `bigint NOT NULL` |
| `version` | `varchar(32) NOT NULL` |
| `change_type` | `varchar(32) NOT NULL DEFAULT 'update'` |
| `change_summary` | `text` |
| `changed_by` | `varchar(64)` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |

索引/约束仅有 `hazard_versions_pkey(id)` 与 `idx_hazard_versions_hazard(hazard_id)`；**无外键、无 `(hazard_id, version)` 唯一约束**。

数据现状（旧隔离库）：90 行 / 25 个隐患 / 21 个重复组 / 65 条重复行，全部 `version='1.0'`，孤儿 `hazard_id=0`。因此不能直接添加唯一约束，否则会失败，且不能通过删除历史行来规避。

## 4. 同义/历史表排查

- `public.hazard_record`：独立的隐患主记录表（`hazard_code/task_id/status/review_status` 等），不是版本表，隔离库为空。
- `public.hazard_attachments`：附件表，只保存附件当前版本，不是版本历史表。
- `accident_versions`、`document_versions`、`employee_history`、`workflow_history`：互不相关的独立历史表，不能复用为隐患版本体系。
- 未发现其他隐患版本历史表。

**复用结论**：复用原有 `hazard_versions` 表最合理；不新建第二套版本体系，不破坏已有历史行。

## 5. 收口措施（新候选）

- 新增正式迁移 `server/db/migrations/011_r04_hazard_versions_audit.sql`，将 `hazard_versions` 纳入迁移链，创建/对齐表、普通索引、外键、唯一索引与重复版本重编号映射表。
- 新增 `server/services/hazardVersionStore.js`，统一版本号分配（`1.0 -> 1.1 -> ...`）并在事务内串行化。
- `recordHazardAudit()` 与 `hazardService` 所有活跃写入点改用统一分配器；缺表/结构不兼容/写入失败时明确抛错并回滚，不再静默丢审计。
- DBA 只读核验包与候选 Schema 指纹已纳入 `hazard_versions`（见 03、05 报告）。
