# 迁移权威性、重复执行与回滚证据

## 1. 正式迁移唯一化

- 正式迁移文件：`server/db/migrations/011_r04_hazard_versions_audit.sql`
  - SHA256：`abd80c46fad7c9b7ed266bfe90a1086eff813fa4c010f6fe5831ef227b3d9756`（与 ACC-01 一致，本轮未修改）
  - 发现规则：`run-migrations.cjs` 按 `^\d{3}_[a-z0-9_]+\.sql$` 自动发现；要求显式 `MIGRATION_DB_NAME`/`DB_NAME` 为 `test_*` 或 `*_test` 且端口不得为 5432。
  - 创建内容：`public.hazard_versions` 7 列、主键、`idx_hazard_versions_hazard`、外键 `fk_hazard_versions_hazard`、唯一索引 `ux_hazard_versions_hazard_version`、重映射表 `migration_011_hazard_version_remap`。
- `server/services/hazardService.js` 的 `ensureTables()` 已移除 `hazard_versions` 的运行期 `CREATE TABLE` 与索引创建，仅保留正式迁移为该表唯一结构来源。
- 本轮未新增迁移文件：011 已覆盖表结构；新增代码只确保所有正式路径由统一版本分配器写入。

## 2. 场景矩阵（真实隔离 PostgreSQL）

原始日志：`logs/migrate-*.log`、`logs/schema-migration-summary.txt`、`logs/schema-negative-summary.txt`；退出码见 `logs/migrate-*.exit`。

| 场景 | 初始状态 | 操作 | 退出码 | 结果 |
|---|---|---|---|---|
| 缺表新建 | `test_hse_fix06_acc02_missing`：ledger 001-010，无 `hazard_versions` | `run-migrations.cjs --up` | 0 | 记录 ledger=011，创建表（0 行），唯一索引/外键建立 |
| 缺列不兼容 | `_bad`：ledger 001-010，旧表缺 `changed_by` | `--up` | 1（预期） | 报 `[011][HAZARD_VERSIONS_SCHEMA_INCOMPATIBLE] columns missing or incompatible: changed_by:character varying`；ledger 无 011，未写数据 |
| 孤儿行 | `_orphan`：ledger 001-010，旧 7 列表含 1 条 `hazard_id=999999999` 孤儿 | `--up` | 1（预期） | 报 `[011][HAZARD_VERSIONS_ORPHAN] 1 hazard_versions rows reference missing hazards; abort without deleting history`；ledger 无 011；孤儿行保留 1 条，未删除历史 |
| 旧库重复版本升级 | `_upgrade`：来自旧候选 001-010 库（33 隐患、90 版本行、21 个重复组、无外键/唯一索引） | `--up` | 0 | ledger=011；90 行全部保留；重复组 0；65 行重映射写入 remap 表；外键 `fk_hazard_versions_hazard` 与唯一索引 `ux_hazard_versions_hazard_version` 建立 |
| 迁移重复执行 | 已完成 011 的 `_upgrade` | 单事务 `psql -1 -f 011.sql` 连续执行 2 次 | 0 / 0 | 90 行、65 重映射、重复组 0、外键/唯一索引均在；`versions_md5=d56ff2bf4d9039bd3d0fee169e28e854`、`remap_md5=ba8abda4f52768acff8ebb5e0c874661` 两次不变 |
| 回滚演练 | 已完成 011 的 `_upgrade` | `run-migrations.cjs --down 011` | 0 | ledger 011 移除；唯一索引与外键撤销；`hazard_versions` 90 行与 remap 65 行完整保留，两个 md5 不变 |
| 回滚后重新应用 | 上述回滚后 | `--up` | 0 | ledger=011 恢复；90 行/65 重映射完整；重复组 0；外键/唯一索引恢复；两个 md5 仍不变 |

### 升级前后摘要（`logs/schema-migration-summary.txt`）

```text
===== BEFORE_011 (legacy clone, 001-010, no 011) =====
ledger=001,005,006,007,008,009,010
hazards=33
versions=90
duplicate_groups=21
remap_table=(absent)
fk=(none)
unique_idx=(none)
===== AFTER_011_APPLIED =====
ledger=011
hazards=33
versions=90
duplicate_groups=0
remap_rows=65
fk=fk_hazard_versions_hazard
unique_idx=ux_hazard_versions_hazard_version
versions_md5=d56ff2bf4d9039bd3d0fee169e28e854
remap_md5=ba8abda4f52768acff8ebb5e0c874661
===== AFTER_011_REPEAT_TWICE =====
（同上，md5 完全一致）
===== AFTER_011_ROLLBACK =====
ledger=(011_absent)
versions=90
remap_rows=65
fk=(none)
unique_idx=(none)
versions_md5=d56ff2bf4d9039bd3d0fee169e28e854
remap_md5=ba8abda4f52768acff8ebb5e0c874661
===== AFTER_011_REAPPLIED =====
（同 AFTER_011_APPLIED，md5 完全一致）
```

## 3. 候选 Schema 指纹与 DDL 证据

- 只读指纹库：`test_hse_fix06_acc02_fingerprint`（从 `test_hse_fix06_acc01_func` 克隆的 001-011 Schema）。
- `schemaFingerprint=92529322b3ac83481c2c58584b9d13964f18092b3d07a1230416b8b8cb7c572b`，与 ACC-01 相同（本轮未改变表结构）。
- 原始结果：`evidence/candidate-schema-fingerprint.json`、`evidence/hazard_versions-schema.txt`、`logs/schema-fingerprint.log`（退出码 0）。

## 4. 生产限制

- 未在生产数据库执行迁移，未修改生产库结构或数据。
- 生产 Schema 兼容性仍为 `EXTERNAL_BLOCKED`（缺少生产只读连接入口/凭据与 DBA 执行结果），不能将隔离库结果当作生产核验；`PRODUCTION_MIGRATION=NOT_RUN`。
