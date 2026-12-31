# 历史 Schema 升级兼容验证报告（HSE-LOCAL-TEST-ENVIRONMENT-03 / Task D）

## 1. 目标与边界

- 验证候选迁移不仅能初始化空白测试库，还能安全升级代表性历史数据库结构，保留历史业务数据和审计数据。
- 仅在本机隔离 PostgreSQL（`127.0.0.1`，非 5432，`test_*` 库）运行；未连接腾讯云正式库，未执行任何生产 DDL。
- 复现脚本：`server/scripts/run-legacy-schema-upgrade-test.ps1`；夹具：`server/scripts/legacy-schema-upgrade-fixture.sql`。

## 2. 历史夹具设计

在空白初始化基础上构造代表性历史结构/数据，至少包含：

| 历史对象 | 夹具内容 |
|---|---|
| 旧 `sys_operation_log` | 3 行历史审计，旧列为 32 位/旧 `TEXT detail`（无 `user_id` 等新版列） |
| 旧 `employee` | 历史员工 id 90001 |
| 旧 `employee_assignment` | 历史任职 91501/91502（旧结构无 `dept_name`） |
| `hse_org_unit` | 历史组织 91001 |
| 部分 `file_records` | 历史附件 92001（旧列缺 `file_type` 等） |
| 部分 `import_logs` | 历史导入日志 93001（旧列缺多列） |
| 旧 `hazards` | 历史隐患 94001 |
| 旧 `grid_inspection_records` | 历史网格巡查 95001 |
| 业务数据 | 迁移前记录行数与关键字段快照 |

## 3. 修复前失败证据（历史缺陷）

首次在历史夹具上执行候选正式 `sql/unified_schema.sql` 时真实失败，原始日志：

`F:\hse-local-test\logs\r3-legacy-upgrade-before-fix\bootstrap-on-legacy.log`

关键错误：

```
sql/unified_schema.sql:668 ERROR: column "user_id" of relation "sys_operation_log" does not exist
```

根因：
1. 旧 `sys_operation_log` 缺 `user_id`，而统一 Schema 在迁移 006 运行前直接 `COMMENT/INDEX` 新列；
2. 旧 `file_records` 缺 `file_type`；
3. 旧 `import_logs` 缺多列，`CREATE TABLE IF NOT EXISTS` 跳过建表导致后续索引失败。

修复：
- `sql/unified_schema.sql`：对 `sys_operation_log` 先安全 ALTER 补列和类型转换（`DO` 块兼容旧结构），`file_records`/`import_logs` 补全列/回填/NOT NULL 前移，避免 COMMENT/INDEX 先于补列失败；
- 新增正式迁移 `server/db/migrations/013_legacy_schema_upgrade_compat.sql`：在 `DO` 块内幂等补 `file_records/import_logs` 列、回填默认值、补索引；不 DROP 对象、不强加历史外键；
- 严禁用 `DROP TABLE ... CASCADE` 作为修复，未删除历史数据。

## 4. 修复后验证结果（PASS）

执行命令（日志输出目录 `F:\hse-local-test\logs\r3-legacy-upgrade`）：

```
server/scripts/run-legacy-schema-upgrade-test.ps1 -OutputDir F:\hse-local-test\logs\r3-legacy-upgrade
```

实测结果（`F:\hse-local-test\logs\r3-legacy-upgrade\legacy-schema-upgrade-result.json`）：

- `pass=true`，`failures=0`，`elapsed_ms≈47024`；
- 70+ 升级检查步骤全部通过；
- 历史行保留：`sys_operation_log`、`employee(90001)`、`employee_assignment(91501/91502)`、`hse_org_unit(91001)`、`file_records(92001)`、`import_logs(93001)`、`hazards(94001)`、`grid_inspection_records(95001)` 均保留；
- 字段兼容：旧审计文本转 `{legacy_text:...}`，原始 JSON 保留；`username/operator/ip` 回填；`import_logs job_id/default` 回填；`sync_revision=1`；`dept_name` 回填“历史乡镇”；索引/列齐全；
- 重复执行：再次执行 `unified_schema.sql` + `006` + `011` + `012` + `013` + `run-migrations --up` 后，结构与数据/数量不变；重复执行前后 schema 指纹均为 `a4e8b5dfd08e5b8f7f8fb1d1f90b5712`；
- 证据文件：`before-snapshot.json`、`after-snapshot.json`、`after-repeat-snapshot.json`、`columns-indexes.json`、`schema-fingerprint-before.txt`、`schema-fingerprint-after.txt`、`bootstrap-on-legacy.log`、`legacy-schema-upgrade.log`。

## 5. 迁移 014 补充说明

- 本轮首发 E2E 发现 `hse_assessment_rule` 缺阶段0可观测列后，新增 `server/db/migrations/014_rule_engine_observability_columns.sql`（幂等 ADD COLUMN / COMMENT / INDEX）。
- 在全新空白库 `test_r3_template_01` 上验证：`local-test-bootstrap.ps1` 完整执行 20/20 迁移（含 014），重复执行 `run-migrations --up` 两次 `exit=0` 且结构稳定；迁移 014 不改任何业务数据、不激活自动考核。
- 历史升级夹具 PASS 运行在 014 生成之前（覆盖 001–013 与 `unified_schema.sql`/006/011/012/013 幂等）；014 的幂等性由全新模板重复迁移和 `run-migrations --up` 验证。正式生产前仍须按发布流程冻结全部迁移并在备份后演练。

## 6. 结论

- 历史 Schema 升级兼容验证 **PASS**：历史数据保留、旧列类型转换、缺列回填、约束/索引补齐、重复执行不破坏数据。
- 边界：夹具为代表性合成历史数据，不等同于生产全量数据演练；正式上线前仍需在授权备份/预发环境执行正式迁移演练。
