# DBA 生产 PostgreSQL 只读证据采集包 · HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B

| 项 | 内容 |
| --- | --- |
| 任务编号 | HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B（生产上线阻断 · 生产 PG 只读证据采集包） |
| 包性质 | **只读模板 / 脚本 / 清单 / 对照模板**；不含任何生产账号、密码、连接串、主机名明文。 |
| 对应阻断 | B-01（PG 版本/扩展/权限/Schema/指纹基线）、B-02（迁移账本基线）、B-05（新旧隐患表结构对照）、B-09（角色权限基线）、B-13（看板数据源就绪性）；矩阵 P1-1 / P1-2；任务 E-1~E-5 |
| 代码只读参考 | `server/db/migrations/run-migrations.cjs`（账本 `public.schema_migrations`：`version/name/sha256/execution_ms/applied_at`）；候选迁移链 `001,005~014` |
| 本地验证环境 | 隔离合成 PG `127.0.0.1:55437` / `test_bif_02_browser_e2e`（trust，本机）；psql `D:\PostgreSQL\17\bin\psql.exe` |

> **边界声明（必须先读）**
> 1. 本包**未连接生产 PostgreSQL**，未执行任何生产 DDL/DML/迁移/回填/备份/恢复/切流；本包内全部 SQL 为只读 `SELECT`。
> 2. 本机隔离合成库上的语法/只读执行通过 **不等于生产证据取得**；在 DBA 授权并在生产只读会话执行前，所有生产结果一律记 **`NOT_CONFIRMED` / `NOT_RUN`**，不得用本机 PG17.10、猜测版本或旧文档代替生产基线。
> 3. 本包不授权任何生产变更，不宣布生产 READY；代码通过、本机测试 PASS、报告完成均不等于生产准入或独立验收通过。

---

## 1. 执行前授权前置（缺一不可）

1. **书面授权**：明确授权范围（库名/实例 ID/只读会话/时间窗）、执行人、证据归档位置；授权件编号记入采集清单。
2. **只读账号**：由 DBA 提供**仅具备 `SELECT`/`USAGE` 权限**的生产只读账号；**禁止使用应用写账号、超级用户账号或迁移执行账号**执行本包查询。
3. **网络通道**：运维开放只读网络通道；连接参数由 DBA/运维经受保护凭据文件（`PGPASSFILE`）或环境变量（`PGPASSWORD`）注入，**不得出现在命令行参数、日志、脚本或证据包中**。
4. **会话只读**：连接后建议先设置会话只读属性（二选一，由 DBA 在其会话执行）：
   ```sql
   SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY;
   -- 或在账号侧设置 default_transaction_read_only = on
   ```
5. **禁止事项**：不得在生产执行 `ANALYZE`、`VACUUM`、`COUNT(*)` 大表扫描、DDL、DML、迁移、回填、备份、恢复；不得读取/导出业务明细与个人数据。

## 2. 只读账号与权限要求

- 账号属性：`rolcanlogin=true`，**非** `rolsuper`、**非** `rolbypassrls`、无 `CREATEDB/CREATEROLE`；仅授予 `public` 及业务 schema 的 `USAGE` 与业务表/视图的 `SELECT`。
- 权限核对以 `sql/05_roles_privileges_connection_security.sql` 输出为准；`PUBLIC` 过宽授权、`public` schema `CREATE` 授予、超级用户/绕过 RLS 角色须列为异常项。
- 本包不修改任何角色与授权；权限是否符合最小权限由业务负责人 / 安全 / 独立验收复核裁定。

## 3. SQL 文件与阻断对应

| 文件 | 用途 | 对应阻断 / 矩阵 | 输出要点 |
| --- | --- | --- | --- |
| `sql/01_instance_identity_version_extensions.sql` | 实例身份、PG 版本、是否备库、时区、扩展清单、关键函数可用性 | B-01 / P1-1 / E-1/E-2/E-4 | `server_version`、`server_version_num`、`in_recovery`、`pgcrypto`、`pg_input_is_valid`（PG16+） |
| `sql/02_schema_object_fingerprint.sql` | Schema/表/列/主键/外键/唯一约束/索引/视图/函数/触发器稳定排序指纹 | B-01 / DBA-3/DBA-5 / E-3/E-4 | 可复算对象清单；按固定列序导出 CSV/文本后计算 SHA256 |
| `sql/03_migration_ledger_candidate_check.sql` | 迁移账本存在性、候选链 `001,005~014` 对照、账本额外版本、关键表/候选列存在性 | B-02 / B-05 / P1-2 / E-3 | 账本缺失时返回可读诊断行，不报错；不假设表一定存在 |
| `sql/04_key_table_counts_and_estimated_size.sql` | 关键表估算行数与磁盘规模；禁止大表全表 count | B-01 / B-05 / B-13 / E-5 | `n_live_tup` 估算 + `pg_total_relation_size`；小表精确 count 模板已注释 |
| `sql/05_roles_privileges_connection_security.sql` | 角色属性、成员关系、表/schema 授权、连接/TLS/长事务/空闲事务汇总 | B-09 / B-01 / E-4 | 连接级统计不输出账号/IP 明文；账号名对外副本按 DBA 策略掩码 |
| `sql/06_key_table_signature_snapshot.sql` | 关键表列签名、索引、外键生产侧快照（隐患三代表/账号/事件/日志） | B-01 / B-05 / O-1/O-2/O-3 | 供与候选结构逐项对照；缺表缺列以实测为准 |
| `sql/07_collection_snapshot_summary.sql` | 快照归档头与对象汇总计数 | B-01 / B-02 | 与采集清单逐项对应；账本缺失时计数为 0 并附说明 |

> 关键表覆盖（03/04/06）：`hazards`、`hazard_versions`、`hazard_attachments`、`risk_hazard_links`、`hazard_record`、`rectification_task`、`rectification_action`、`review_record`、`inspection_record`、`hse_events`、`users`、`employee`、`sys_operation_log`、`file_records`、`import_logs`、`legacy_migration_batches`、`pg_sync_outbox`、`schema_migrations` 等；缺失表由 `to_regclass`/`information_schema` 安全探测，记为缺失对象。

## 4. 采集命令模板（不含口令；密码经环境/凭据文件注入）

```bash
# 示例：psql 只读执行；DB 连接参数由 DBA 经 PGPASSFILE / PGPASSWORD 注入，不写在命令行
# 输出重定向到本包 outputs/ 目录（归档前先脱敏）
psql "$READONLY_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f sql/01_instance_identity_version_extensions.sql \
  -o outputs/01_instance_identity_version_extensions.txt
```

- 建议逐文件执行、逐文件归档；每个文件对应一份输出，记录退出码、执行时间、输出文件与 SHA256。
- 输出格式：`psql -A -F$'\t' -P footer=off` 便于后续 CSV 对照；指纹复算须固定列顺序与分隔符。
- **禁止**在命令行传 `--password`/`-W`/`PGPASSWORD=xxx`；不得回显任何凭据值。

## 5. 脱敏、归档与指纹记录

1. **脱敏字段**：主机名、IP（本包 SQL 已按 `/24` 掩码输出）、账号名（对外副本按 DBA 策略掩码）、连接串、口令、私钥、业务行内容、个人数据（姓名/手机号/证件号/人员明细等）。
2. **输出文件命名**：`<编号>_<sql 文件名>.txt`（或 `.csv`），放入 `outputs/`；文件名不含生产主机/账号信息。
3. **指纹记录**：每份输出归档前计算 SHA256（示例，DBA 在受控环境执行）：
   ```bash
   sha256sum outputs/01_instance_identity_version_extensions.txt
   ```
   将文件大小、SHA256、执行人、时间、脱敏确认记入 `DBA-READONLY-COLLECTION-CHECKLIST.md`。
4. **业务数据保护**：本包不导出业务行；如排查需要样本，须在隔离环境对生产备份只读复核，样本脱敏后单独审批。
5. **归档边界**：含业务数据的 dump/备份不得作为公开证据；公开副本仅保留脱敏元数据、规模与校验摘要。

## 6. 证据交接与签字

- 采集完成后，由执行人逐项勾选清单（`DBA-READONLY-COLLECTION-CHECKLIST.md`），注明异常/差异、缺失对象、权限疑点；DBA 复核并签字。
- 对照结果填入 `CANDIDATE-SCHEMA-COMPARISON-TEMPLATE.md`（或其 JSON 副本）；差异分类：**一致 / 预期差异 / 未解释差异 / 缺失对象 / 权限差异**。
- 交接时须随附：授权件编号、只读账号说明（不含口令）、采集时间窗、本机语法验证日志（`logs/sql-syntax-validation.log`）、输出文件清单与 SHA256、未执行/异常项说明。
- 证据包状态：在生产只读会话实际执行并归档前，生产侧字段保持 **`NOT_CONFIRMED` / `NOT_RUN`**；本机验证日志仅证明 SQL 语法与只读语句可在隔离合成库执行。

## 7. 本机语法验证记录

- 验证库：`127.0.0.1:55437 / test_bif_02_browser_e2e`（本机隔离合成库，trust）。
- 记录文件：`logs/sql-syntax-validation.log`（含命令、退出码、输出摘要）。
- 验证口径：逐文件 `ON_ERROR_STOP=1` 只读执行；未对任何库执行 DDL/DML/迁移/回填/备份/恢复。
- **再次提示：本机语法验证通过 ≠ 生产证据；生产结果在取得授权与实测前 NOT_CONFIRMED/NOT_RUN。**

## 8. 本包未执行的生产项（NOT_RUN / NOT_CONFIRMED）

- 未连接任何生产实例；未取得生产版本、扩展、Schema、权限、账本、规模实测值。
- 未在生产/预发克隆库执行迁移链演练、锁窗/耗时观测、回滚演练（属 B-02 / P1-2，另行授权）。
- 未核对腾讯云备份策略/PITR/保留期/隔离恢复演练（B-03，另行授权只读控制台）。
- 未核对 TLS 证书链/Nginx/上游身份（B-04，运维只读授权）。
- 未核对旧 H5/旧 Worker 生产写入目标（B-06，运维只读授权）。
