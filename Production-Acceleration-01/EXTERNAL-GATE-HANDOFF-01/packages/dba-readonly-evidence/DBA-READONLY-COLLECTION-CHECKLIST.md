# DBA 只读证据采集勾选清单 · HSE-EXTERNAL-GATE-HANDOFF-01 · 任务 B

> **状态声明**：本清单为采集模板。生产只读会话**尚未授权、尚未执行**，生产实测字段在采集归档前一律记 **`NOT_CONFIRMED` / `NOT_RUN`**。
> 本机隔离合成库语法验证（`logs/sql-syntax-validation.log`）仅证明 SQL 只读语句可在隔离库执行，**不构成生产证据**。

## 0. 授权与会话前置（执行人先勾选）

| 编号 | 前置项 | 确认 | 备注 / 授权件编号 |
| --- | --- | --- | --- |
| P-0 | 书面授权已取得（库名/实例 ID/时间窗/执行人） | ☐ 是 / ☐ 否 | 授权件编号：________ |
| P-1 | 使用只读账号（非应用写账号 / 非超级用户 / 非迁移账号） | ☐ 是 / ☐ 否 | 账号标识（不含口令）：________ |
| P-2 | 会话只读（`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY` 或账号 `default_transaction_read_only=on`） | ☐ 是 / ☐ 否 | |
| P-3 | 连接参数经 `PGPASSFILE`/环境变量注入，未出现在命令行/日志/证据包 | ☐ 是 / ☐ 否 | |
| P-4 | 未执行 DDL/DML/迁移/回填/备份/恢复/`ANALYZE`/大表全表 count | ☐ 是 / ☐ 否 | |
| P-5 | 输出已脱敏（主机名/IP/账号/连接串/个人数据/业务明细） | ☐ 是 / ☐ 否 | |
| P-6 | 采集时间窗：从 ________ 到 ________（Asia/Shanghai）；库名：________ | ☐ 是 / ☐ 否 | 实例标识：________ |

## 1. 逐文件采集清单

> 填写说明：每份输出单独记录文件名、大小、SHA256；脱敏确认填「已脱敏 / 不适用（仅元数据）」；异常/差异注明缺失对象、权限疑点、报错与处置；DBA 签字栏由复核人签署。

| 编号 | SQL 文件 | 用途 / 对应阻断 | 执行人 | 执行时间 | 输出文件 | 文件大小(bytes) | SHA256 | 脱敏确认 | 异常 / 差异 / 缺失对象 | DBA 签字 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C-01 | `sql/01_instance_identity_version_extensions.sql` | 版本/备库/时区/扩展/关键函数；B-01、P1-1、E-1/E-2/E-4 | | | `outputs/01_instance_identity_version_extensions.txt` | | | | | |
| C-02 | `sql/02_schema_object_fingerprint.sql` | Schema/表/列/主键/外键/唯一/索引/视图/函数/触发器指纹；B-01、DBA-3/DBA-5 | | | `outputs/02_schema_object_fingerprint.txt` | | | | | |
| C-03 | `sql/03_migration_ledger_candidate_check.sql` | 账本存在性、候选链对照、额外版本、关键表/列存在性；B-02、B-05、P1-2 | | | `outputs/03_migration_ledger_candidate_check.txt` | | | | | |
| C-04 | `sql/04_key_table_counts_and_estimated_size.sql` | 关键表估算行数与规模；B-01、B-05、B-13、E-5 | | | `outputs/04_key_table_counts_and_estimated_size.txt` | | | | | |
| C-05 | `sql/05_roles_privileges_connection_security.sql` | 角色/成员/授权/连接/TLS/长事务/空闲事务；B-09、B-01、E-4 | | | `outputs/05_roles_privileges_connection_security.txt` | | | | | |
| C-06 | `sql/06_key_table_signature_snapshot.sql` | 关键表列签名/索引/外键快照；B-01、B-05、O-1/O-2/O-3 | | | `outputs/06_key_table_signature_snapshot.txt` | | | | | |
| C-07 | `sql/07_collection_snapshot_summary.sql` | 归档头与对象汇总计数；B-01、B-02 | | | `outputs/07_collection_snapshot_summary.txt` | | | | | |

## 2. 采集后核对项

| 编号 | 核对项 | 结果 | 备注 |
| --- | --- | --- | --- |
| V-1 | 生产 `server_version_num ≥ 160000`（006 迁移使用 `pg_input_is_valid`，PG16+） | ☐ 符合 / ☐ 不符合 / ☐ 未采集 | 实测值：________ |
| V-2 | `pgcrypto` 扩展已安装（如业务依赖） | ☐ 是 / ☐ 否 / ☐ 未采集 | 版本：________ |
| V-3 | 账本 `public.schema_migrations` 存在，候选链 `001,005~014` 入账情况与 SHA 已对照 | ☐ 是 / ☐ 否 / ☐ 未采集 | 差异见对照模板 |
| V-4 | 关键表缺失清单已记录（hazards / hazard_record / rectification_task / rectification_action / review_record / hse_events / users / employee / sys_operation_log 等） | ☐ 是 / ☐ 否 | 缺失对象：________ |
| V-5 | 超级用户 / 绕过 RLS / `PUBLIC` 过宽授权 / `public` schema `CREATE` 授予已列为疑点 | ☐ 是 / ☐ 否 / ☐ 未采集 | 疑点：________ |
| V-6 | 长事务 / 空闲事务 / TLS 连接状态已汇总记录 | ☐ 是 / ☐ 否 / ☐ 未采集 | |
| V-7 | 全部输出文件 SHA256 已计算并与清单一致 | ☐ 是 / ☐ 否 | |

## 3. 异常与未执行项登记

| 编号 | 类型（报错 / 缺失对象 / 权限不足 / 未执行） | 说明 | 处置 / 后续责任方 |
| --- | --- | --- | --- |
| X-01 | 未执行 | 生产只读会话尚未授权；B-01/B-02/B-05/B-09 生产实测值均 NOT_CONFIRMED/NOT_RUN | 待 DBA/运维授权 |
| X-02 | 未执行 | 腾讯云备份/PITR/保留期/隔离恢复演练（B-03）未在本包范围 | 另授权只读控制台 |
| X-03 | 未执行 | TLS 证书链/Nginx/上游身份（B-04）未在本包范围 | 另授权运维只读 |
| X-04 | | | |
| X-05 | | | |

## 4. 交接签字

| 角色 | 姓名 | 签字 | 日期 |
| --- | --- | --- | --- |
| 采集执行人 | | | |
| DBA 复核人 | | | |
| 业务/安全复核（如涉及权限） | | | |

> 本清单与输出文件、对照模板、本机验证日志一并归档；未取得生产实测前，不得在任何交付材料中填写生产基线结论。
