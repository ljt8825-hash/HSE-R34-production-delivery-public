# HSE-RELEASE-GATE-03 任务 B：原生备份/恢复脚本安全加固

- 候选代码提交：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 修改文件：`server/scripts/native-pg-backup.cjs`、`server/scripts/native-pg-restore-verify.cjs`（均复用 `server/scripts/lib/pg-tls-policy.cjs`）
- 验证结果：`F:\hse-local-test\logs\release-gate-03\rg3-security-tests-result.json`，备份/恢复相关断言全部 PASS（总 72/72 PASS，`candidateHead=093b92a183bd9fcb93539f1bd8487f8f407f5db7`）。
- 本次测试全部为本机隔离 PG `127.0.0.1:55437` 合成 `test_rg3_*` 库/合成数据；**不下载生产备份、不连接腾讯云、不执行云端恢复**；不得把本机 `pg_dump` 结果写成腾讯云自动备份或 PITR 验证。

## 1. TLS 策略统一

- 备份/恢复脚本支持 `--db-ssl-mode`、`--db-ssl-ca-file`（以及 `DB_SSL_MODE`/`DB_SSL_CA_FILE`），与生产迁移包装器共用 `pg-tls-policy.cjs`。
- `pg_dump`/`pg_restore` 子进程通过环境变量 `PGSSLMODE`/`PGSSLROOTCERT` 使用同一策略，不向 CLI 传不被支持或会泄漏的 TLS 参数；Node `pg.Client` 使用 `buildPgClientSsl`（`require` 为 `rejectUnauthorized:false`；`verify-full` 为 `rejectUnauthorized:true + ca + servername`）。
- 备份脚本非 synthetic 模式缺 TLS 策略/传 `disable` 均 fail-closed 拒绝；恢复脚本默认仅允许受限本机 loopback、非 5432、目标 `test_*`，默认受限允许 disable（测试脚本显式指定），恢复目标身份连接后再次核对实际 server addr 为回环、实际端口与目标一致，否则拒绝。
- 测试：`tls:policy-require-node-and-libpq-consistent`、`tls:policy-verify-full-ca-node-libpq-consistent`、`tls:production-missing-mode-fail-closed`、`tls:production-disable-fail-closed`、`tls:synthetic-loopback-disable-allowed`、`tls:verify-full-missing-ca-rejected`、`backup:missing-tls-mode-fail-closed`、`backup:disable-without-synthetic-rejected` PASS。

## 2. 密码与凭据注入

- 禁止命令行密码参数：`--password` 等参数被拒绝且错误输出不回显密码值（`backup:password-arg-forbidden-no-echo`、`restore-gate:forbidden-password-arg`）。
- 支持受保护环境变量（`PGPASSWORD`/`DB_PASSWORD`）与 `PGPASSFILE` 受保护凭据文件；`PGPASSFILE` 由脚本解析供 Node `pg.Client` 使用，不让密码进入命令行；输出/日志/meta 对已知密码值做脱敏。
- 测试：`backup:pgpassfile-channel-works-without-password-leak`、`backup:no-password-or-connection-secret-in-output-or-meta` PASS；测试使用本机 trust 用合成占位字符串，扫描输出与 meta 未出现该字符串，非真实凭据。

## 3. 备份文件与元数据完整性

备份脚本（`native-pg-backup.cjs`）生成：

- 文件名含数据库标识、时间戳、PG 主版本；meta 含 `schemaVersion`、`backupKind='self-managed-pg_dump-custom-format'`、`database`、`host`、`pgMajorVersion`、`startedAt`、`completedAt`、`size`、`dumpSha256`、`pgRestoreListVerified`、`pgRestoreListEntries`、`archiveMagicVerified`、`fileIntegrityReverified`、`tlsMode`/`tlsCaFileUsed`/`tlsHostnameVerification`、`keyTableRowCounts`（显式 `--key-table` 才采集；`schema_migrations` 复用已有 count；否则 null），并明确该产物不等同腾讯云自动备份/PITR。
- 落盘后检查 `PGDMP` 自定义格式魔数、`pg_restore --list` 条目非空、写入后二次复核实际大小/SHA256/魔数；任何失败 `status != PASS` 并退出非 0。
- 元数据写入禁止包含密码/凭据；`sanitize` 覆盖密码类字段及连接串密码。

恢复验证脚本（`native-pg-restore-verify.cjs`）在 `CREATE DATABASE` 之前重新核验：

1. `${backup}.meta.json` 必需字段、`status=PASS`、`backupKind`、数据库名/主机、`pgRestoreListVerified=true`、`dumpSha256` 64hex、`size`、`pgRestoreListEntries`、`completedAt`、`tlsMode` 与当前恢复 TLS 模式一致；
2. 实际备份文件普通文件、大小、SHA256、`PGDMP` 魔数；
3. 实际重新执行 `pg_restore --list` 并比对条目数；
4. 元数据篡改/文件替换/文件截断/归档损坏在创建目标库前拒绝，不残留新库。
测试：`backup:meta-fields-tls-integrity-key-counts`、`backup:filename-contains-db-timestamp-pg-major`、`restore-gate:tampered-backup-archive-corrupt-precheck`、`restore:tampered-precheck-did-not-create-target-db` PASS。

## 4. 恢复目标限制与失败残留

- 目标必须是本机回环（`127.0.0.1`/`::1`/`localhost`（仅本机解析））、非 5432 端口、全新 `test_*` 数据库；非 loopback、端口 5432、非 `test_*` 全部拒绝（`restore-gate:non-loopback-host`、`restore-gate:port-5432`、`restore-gate:non-test-db`）。
- 目标库已存在一律拒绝覆盖，不执行 `DROP DATABASE`/`DROP SCHEMA`（`restore:existing-target-db-refused-no-overwrite`）。
- 恢复前记录目标是否存在；恢复创建后若失败，输出 `residualState`：`targetDb`、`targetCreatedByThisRun`、`autoCleanupPerformed:false`、`cleanupStatus:'RETAINED_FOR_MANUAL_REVIEW'` 及人工清理提示；脚本不自动删除测试库，不隐瞒部分恢复状态。成功也保留测试库（`restore:target-test-db-retained-not-auto-dropped`）。
- 恢复后核验：`public` 表存在且数量、`schema_migrations` 必需列 `version,name,sha256,execution_ms,applied_at`、迁移账本行数、`meta.keyTableRowCounts` 指定表的列结构与精确行数逐表比对；失败时记录已创建库/残留状态（`restore:success-reverifies-backup-structure-ledger-key-row-counts`、`restore:post-restore-postcheck-failure-records-residual-db` PASS）。
- 测试用 `test_rg3_restore_ok_01`/`test_rg3_restore_fail_01` 等合成库；失败残留测试库 `test_rg3_restore_fail_01` 按设计保留待人工清理，未自动删除。

## 5. 与腾讯云自动备份/PITR 的边界

- 本脚本仅为**自管 `pg_dump` 自定义格式备份/恢复验证**；`backupKind` 与报告明确区分腾讯云自动备份、PITR、云端恢复。腾讯云备份策略/PITR 能力/保留期/云端恢复演练仍未取得只读证据或授权，保持 `NOT_CONFIRMED`/`NOT_RUN`（P0-2 未关闭）。
- 保留策略、异地加密存储建议、RPO/RTO 模板沿用 RG02 `TASK-C-TENCENT-POSTGRES-BACKUP-RESTORE.md`，本轮未作生产配置或云端变更。
- 结论：任务 B 本机合成库验证 **PASS**；真实生产备份/云端恢复 **NOT_RUN**。
