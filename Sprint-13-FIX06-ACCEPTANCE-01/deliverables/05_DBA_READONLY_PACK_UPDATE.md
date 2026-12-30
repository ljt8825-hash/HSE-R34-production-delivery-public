# 05. DBA 生产只读核验包更新说明

## 1. 更新内容

材料包位置：`deliverables/DBA-READONLY-PACK/`

- `dba-readonly-extract.sql`：在 FIX06-CLOSURE 只读脚本基础上新增：
  - SECTION 09 核心对象存在性加入 `hazard_versions`、`hazard_attachments`、`migration_011_hazard_version_remap`；
  - SECTION 09B 表状态清单加入上述三表；
  - SECTION 10 预检新增 `hazard_versions(hazard_id, version)` 重复组与孤儿 `hazard_id` 统计；
  - SECTION 11 行数清单加入 `hazard_versions`、`hazard_attachments`、`migration_011_hazard_version_remap`；
  - 新增 SECTION 13 `HAZARD_VERSIONS AUDIT STRUCTURE`：逐列输出列名/类型/长度/可空/默认值，校验 7 列兼容性、主键、外键 `hazard_id -> hazards(id)`、唯一索引 `(hazard_id, version)`、普通索引 `idx_hazard_versions_hazard`，输出总行数、重复组/重复行、非数字版本行、孤儿行及 011 重映射行数。
- `README-DBA-PRODUCTION.md`：更新为 FIX06-ACCEPTANCE-01 版本，增加第 0 节重点核验对象、第 7 节生产回传判定口径；保留一次性执行命令、最小权限说明、输出段说明与四场景验证结论。
- `verification/`：四场景隔离执行输出（含 `dba-extract-migrated_upgrade.txt`、`dba-extract-fresh_created.txt`、`dba-extract-table_missing.txt`、`dba-extract-schema_incompatible.txt`、`dba-extract-least-privilege-role.txt`）。

## 2. 只读与最小权限核验

- 连接后执行 `SET default_transaction_read_only = on;` + `BEGIN READ ONLY;`。
- 全部为 `SELECT`、`\copy (SELECT ...) TO STDOUT` 与只读 `DO` 块内动态 `SELECT` / `RAISE NOTICE`。
- 静态扫描（去注释后、排除只读 `\copy ... TO STDOUT` 元命令）：`INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/TRUNCATE/GRANT/REVOKE/LOCK/VACUUM/ANALYZE/COPY` 匹配 **0**，结果 `PASS_READ_ONLY_STATIC_SCAN`；见 `evidence/dba-readonly-static-scan.json`。
- 使用仅具备 `CONNECT`、`USAGE (schema public)`、`SELECT (ALL TABLES)` 的角色 `acc01_ro` 在隔离库执行成功，退出码 `0`；不需要超级用户或写权限（`verification/dba-extract-least-privilege-role.txt`）。

## 3. 四场景隔离执行结果（均 exit 0）

| 场景 | 数据库 | 关键输出 |
|---|---|---|
| 旧表升级后 | `test_hse_fix06_acc01` | `HAZARD_VERSIONS|PRESENT`；`HV_SCHEMA_COMPAT|OK`；`HV_CONSTRAINTS|primary_key=t|fk_hazard_id=t|unique_hazard_version=t|idx_hazard_id=t`；`HV_DATA|total_rows=90|duplicate_groups=0`；`HV_ORPHAN|orphan_rows=0`；`HV_REMAP|EXISTS|remapped_rows=65` |
| 新建表空表 | `test_hse_fix06_acc01_func` | `TABLE_STATUS|hazard_versions|EXISTS_EMPTY|0`；结构/约束齐全 |
| 缺表 | `test_hse_fix06_acc01_missing` | `TABLE_STATUS|hazard_versions|MISSING`；`HAZARD_VERSIONS|MISSING`；`HAZARD_VERSIONS|NEEDS_MIGRATION|011_r04_hazard_versions_audit.sql`；其他段继续输出不中断 |
| 结构不兼容 | `test_hse_fix06_acc01_bad` | `HV_SCHEMA_COMPAT|INCOMPATIBLE|missing_or_type_mismatch=changed_by:character varying`；`HV_CONSTRAINTS` 外键/唯一/普通索引均为 f |

## 4. 交 DBA 的一次性执行方式（无需用户编写 SQL）

DBA 只需在具备生产只读入口的运维机执行：

```bash
psql -h <生产PG主机> -p <端口> -U <只读账号> -d <生产库名> \
  -X -v ON_ERROR_STOP=1 \
  -f dba-readonly-extract.sql \
  > dba-readonly-extract-production.txt 2>&1
echo "EXIT=$?"
```

回传 `dba-readonly-extract-production.txt` 原文件、退出码、执行时间/时区、生产库名、只读账号名即可；不需要回传任何口令/Token/私钥/密码哈希。

## 5. 生产侧当前事实

- 当前无可用的生产 PostgreSQL 只读连接入口与凭据，无法在本机取得生产输出。
- 因此 `PRODUCTION_SCHEMA_COMPATIBILITY=EXTERNAL_BLOCKED`、`PRODUCTION_MIGRATION=NOT_RUN`、`PRODUCTION_DB_AUTHORITY=EXTERNAL_BLOCKED`。
- 隔离数据库结果仅用于验证材料包和迁移逻辑，**不得当作生产数据库结果**；生产结论必须以 DBA 回传文件为准并由 ChatGPT 独立验收。
