# 03. 迁移 011 与隔离验证证据

## 1. 迁移文件

- 主迁移：`migration/011_r04_hazard_versions_audit.sql`（与候选分支 `server/db/migrations/011_r04_hazard_versions_audit.sql` 一致）。
- 保守回滚：`migration/011_r04_hazard_versions_audit_down.sql`。
- SHA256（迁移 SQL）：`abd80c46fad7c9b7ed266bfe90a1086eff813fa4c010f6fe5831ef227b3d9756`（由 `run-migrations.cjs --up` 记录，详见 `logs/migration-011-reapply.log`）。

## 2. 迁移设计

1. `CREATE TABLE IF NOT EXISTS public.hazard_versions (...)`：与旧运行期表 7 列定义一致，另显式创建 `idx_hazard_versions_hazard(hazard_id)` 普通索引。
2. 结构兼容性检查：逐列核对 7 个列名与数据类型；缺少主键或列/类型不匹配时抛 `[011][HAZARD_VERSIONS_SCHEMA_INCOMPATIBLE]` 并中止，不做破坏性修改。
3. 孤儿行前置检查：`hazard_id` 必须存在于 `public.hazards(id)`；存在孤儿行时抛 `[011][HAZARD_VERSIONS_ORPHAN]` 并中止，不删除历史行。
4. 外键：幂等检测并添加 `fk_hazard_versions_hazard FOREIGN KEY (hazard_id) REFERENCES public.hazards(id)`。
5. 重复版本处理：新增 `public.migration_011_hazard_version_remap(row_id, hazard_id, old_version, new_version, remapped_at)`；对每个隐患按 `(created_at, id)` 稳定排序，首次出现的版本保留，重复行分配下一个可用数字版本，并记录旧/新映射；**不删除任何历史行**。
6. 唯一约束：`CREATE UNIQUE INDEX IF NOT EXISTS ux_hazard_versions_hazard_version ON public.hazard_versions(hazard_id, version)`。
7. 迁移后验证：DO 块校验重复组为 0、唯一索引有效且列顺序正确、外键存在；任一失败则整个迁移事务回滚。

## 3. 幂等与回滚

- 迁移由 `server/db/migrations/run-migrations.cjs --up` 在单事务内执行，写入 `public.schema_migrations(011)`。
- 隔离库 `test_hse_fix06_acc01` 上执行 `--down 011` 后再 `--up`：回滚后 90 行历史仍在、唯一索引移除；重新应用后 90 行/90 个唯一 `(hazard_id, version)`、映射 65 行、索引与外键恢复。
- 回滚脚本仅撤销唯一索引 `ux_hazard_versions_hazard_version` 与外键 `fk_hazard_versions_hazard`，保留 `hazard_versions` 数据与重编号映射表，避免破坏历史审计记录；若需移除空表，须 DBA 审批后另行处理。

## 4. 隔离迁移验证结果

### 4.1 旧 Schema 升级（`test_hse_fix06_acc01`）

来源：`test_hse_fix06_iso` 克隆（001–010 旧 Schema + 90 行历史版本），应用 011。

| 指标 | 迁移前 | 迁移后 |
|---|---|---|
| 总行数 | 90 | 90（全部保留） |
| 隐患数 | 25 | 25 |
| 重复组 | 21 | 0 |
| 重复行/重编号行 | 65 | 65 行映射记录 |
| 唯一 `(hazard_id, version)` | 25 | 90 |
| 外键 | 无 | `fk_hazard_versions_hazard` |
| 唯一索引 | 无 | `ux_hazard_versions_hazard_version` |
| 普通索引 | 有 | 有 |
| 孤儿行 | 0 | 0 |

原始证据：`evidence/migration-upgrade-before-after.txt`、`evidence/candidate-schema-inventory.json`、`evidence/hazard-versions-schema-evidence.json`。

### 4.2 缺表新建（`test_hse_fix06_acc01_func`）

从旧库克隆后删除 `hazard_versions`，仅用 011 重建：输出 `EXISTS_EMPTY|0`，表结构、7 列、PK/FK/唯一索引/普通索引齐全，候选 Schema 指纹基于该库生成。

### 4.3 不兼容 Schema 拒绝（`test_hse_fix06_acc01_bad`）

表缺少 `changed_by` 列时执行 `run-migrations.cjs --up`：

- 退出码：`1`
- 错误：`[011][HAZARD_VERSIONS_SCHEMA_INCOMPATIBLE] columns missing or incompatible: changed_by:character varying`
- `public.schema_migrations` 中 `011` 记录数为 0（迁移事务完整回滚）。

原始日志：`logs/migration-011-incompatible.log`。

## 5. 生产边界

- 未在生产数据库执行任何迁移。
- 生产实际是否存在 `hazard_versions`、其列/约束/重复/孤儿情况未知，必须由 DBA 执行 `deliverables/DBA-READONLY-PACK/dba-readonly-extract.sql` 回传后确认。
- 若生产回传 `MISSING`：需按本迁移建表；若 `INCOMPATIBLE` 或 `orphan_rows>0`：禁止直接迁移，先独立审批；若 `duplicate_groups>0`：011 将保留并重编号历史行，需审批确认。
