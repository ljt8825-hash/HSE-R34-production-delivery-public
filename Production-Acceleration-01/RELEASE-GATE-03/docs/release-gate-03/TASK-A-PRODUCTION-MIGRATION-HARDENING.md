# HSE-RELEASE-GATE-03 任务 A：生产迁移包装器安全加固

- 固定基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- RG03 起始 HEAD：`c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`（Parent `69eb16d8694d712f36d18fc03b82e2f058786485`）
- RG03 候选代码提交：`093b92a183bd9fcb93539f1bd8487f8f407f5db7`（Tree `c14163fcb0e7d440322919bc209ce1df27a3fb48`，Parent `c423e1cd8a112aff8cb0a920c737fa6a5a2c595a`）
- 修改文件：`server/db/migrations/run-production-migrations.cjs`、`server/scripts/lib/pg-tls-policy.cjs`（新增共享 TLS 策略）
- 本机验证结果：`F:\hse-local-test\logs\release-gate-03\rg3-security-tests-result.json`，**72/72 PASS**（`candidateHead=093b92a183bd9fcb93539f1bd8487f8f407f5db7`）
- 重要边界：全部测试仅连接本机隔离 PG `127.0.0.1:55437` 的 `test_rg3_*` 合成库与 `test_rg4_worker_template_01` 模板；未连接腾讯云生产库，未执行任何生产 DDL/DML，未执行生产迁移。

## A1 锁等待与语句超时（禁止无限等待）

- 新增生产默认值：`lock_timeout=30000ms`、`statement_timeout=300000ms`；`synthetic` 测试模式默认 `5000ms`/`60000ms`。
- 合法范围：lock timeout `100..300000ms`，statement timeout `100..3600000ms`；显式传入越界/非整数/缺失值被拒绝（`EXIT=2`，审计含 `UNKNOWN_OR_FORBIDDEN_ARG:invalid:...`）。
- 连接后在事务外执行 `set_config('lock_timeout',$1,false)` 与 `set_config('statement_timeout',$2,false)`，随后查询 `current_setting('lock_timeout')::interval` / `current_setting('statement_timeout')::interval` 换算毫秒并逐项比对；不一致抛 `SESSION_TIMEOUT_CONFIRMATION_FAILED`，不继续迁移。
- 每次迁移事务通过 `applyUpCore` 显式传入有限超时；审计记录新增 `lockTimeoutMs`、`statementTimeoutMs`、`sessionSettingsConfirmed=true`。
- 依据 RG02 实际迁移耗时制定默认值：默认为 5 分钟语句超时，不短于 006/009/013 已知本机耗时；合成模式可传更短超时用于真实超时测试。
- 测试（实际用例名见 `rg3-security-tests-result.json`）：`006:lock-conflict-timeout-aborts-rollbacks-no-ledger`（另一会话持 `ACCESS EXCLUSIVE` 锁；`--lock-timeout-ms 200` 触发 55P03，事务回滚、`schema_migrations` 不提前记账；释放锁后 `006:apply-after-lock-released-passes` 成功）；`013:statement-timeout-aborts-rollbacks-no-partial-ddl-or-ledger`（在测试库安装事件触发器仅对含 `file_records` 的 DDL 睡眠 0.6s，`--statement-timeout-ms 100` 触发 57014、回滚、013/file_type 均未写入、无账本行；删除触发器后 `013:apply-after-statement-timeout-fixed-passes` 成功）。测试始终 PASS。
- 未在生产规模/真实生产锁竞争环境执行；仅合成库验证。

## A2 数据库 TLS 策略（fail-closed，Node 与 libpq 一致）

- 共享模块 `server/scripts/lib/pg-tls-policy.cjs`：
  - `VALID_SSL_MODES = require | verify-full | disable`。
  - 生产模式缺 `DB_SSL_MODE` 或 `--db-ssl-mode` -> fail-closed 拒绝（`DB_TLS_MODE_REQUIRED`）；生产禁止 `disable`。
  - `require`：Node `pg.Client` 使用 `{rejectUnauthorized:false}`（加密但不验证 CA；审计明确 `hostnameVerification:false`）。
  - `verify-full`：要求可读、非空 CA 文件（`--db-ssl-ca-file` 或 `DB_SSL_CA_FILE`）；Node 使用 `{rejectUnauthorized:true, ca, servername: host}`。
  - `disable` 仅允许：`--synthetic-test-only` 合成库显式指定；或恢复脚本受限默认（loopback、非 5432、`test_*`）。生产包装器使用 disable 一律拒绝。
  - CA 文件路径与内容不写入公开审计，仅记录 `tls: { mode, caFileUsed, hostnameVerification }`。
- 包装器 `pg.Client` 显式设置 `ssl`；libpq 子进程（备份/恢复的 `pg_dump`/`pg_restore`）使用统一 `PGSSLMODE`/`PGSSLROOTCERT`，避免 Node 预检与 libpq 实际连接策略不一致。
- 测试：TLS 策略单测 require/verify-full/CA/缺模式/disable fail-closed；生产缺 TLS 被拒；生产 disable 被拒；verify-full 缺 CA 被拒；synthetic 显式 disable 可运行；密码字符串不出现在审计文件/结果 JSON/日志（用仅本机 trust 用合成占位字符串扫描验证）。

## A3 备份元数据重新校验（不再信任 JSON 自身 PASS）

在任何目标数据库连接或迁移事务之前，`validateBackupVerification()` 强制重新实算/重新执行：

1. 要求 `status === 'PASS'`；
2. 要求 `backupKind === 'self-managed-pg_dump-custom-format'`（拒绝伪装为腾讯云自动备份/PITR）；
3. `database` 与 `--expected-db` 一致、`host` 与 `--expected-host` 原始声明一致；
4. `pgRestoreListVerified === true`、`dumpSha256` 为 64 位 hex、`backupFile` 非空、`size` 必须正整数、`pgRestoreListEntries` 必须正整数；
5. `completedAt` 合法时间、非未来、未超过允许时限（默认 24h，可参数化）；
6. `metaFile` 若存在必须与传入元数据路径自一致；`tlsMode` 若存在必须与当前包装器 TLS 模式一致；
7. 实际读取备份文件：必须是普通文件、实际大小等于元数据 `size`、实际内容 SHA256 等于 `dumpSha256`、前 5 字节为 `PGDMP` 自定义格式魔数；
8. 实际 `spawnSync(pg_restore, ['--list', backupAbs])` 重新执行，成功且条目数等于元数据 `pgRestoreListEntries`；失败/截断/条目不符全部拒绝。

测试（实际用例名见 `rg3-security-tests-result.json`）：`backup-verify:valid-backup-reverified-pass`、`backup-verify:fake-pass-json-missing-required-fields`、`backup-verify:metadata-database-mismatch`、`backup-verify:metadata-host-mismatch`、`backup-verify:metadata-expired-time`、`backup-verify:metadata-size-tampered`、`backup-verify:metadata-sha-tampered`、`backup-verify:metadata-missing-size`、`backup-verify:file-replaced-or-size-changed`、`backup-verify:file-truncated`、`backup-verify:corrupt-archive-magic-and-list-reverify-fail`、`backup-verify:wrapper-rejects-tampered-before-connecting`，全部 PASS。任何一项失败都在连接目标库前退出 `2`。

## A4 避免生产全表 COUNT 扫描

- `queryOptionalCounts(client, { mode })` 不再对业务表无差别 `count(*)`：
  - `synthetic`：精确行数（`status:'exact'`，`method:'count_star'`，业务表白名单），用于与夹具对比；
  - `production`：仅查询 `pg_class.reltuples` 估算（`status:'estimated'`，`method:'pg_class.reltuples'`）；表不存在/无统计信息/查询异常分别记 `status:'not_collected'` + `reason:'TABLE_NOT_PRESENT'|'NO_STATISTICS'|'QUERY_ERROR'`，查询失败带错误码（如 `CLIENT_ERROR`），不再吞异常伪装为 null 正常。
- 审计顶层记录 `rowCountMode` 与 `rowCountsBefore`/`rowCountsAfter` 每表显式状态，区分 `exact`/`estimated`/`not_collected`。
- 测试：`counts:estimated-mode-never-runs-exact-and-marks-status`、`counts:failure-not-silently-null-marked-not_collected-with-error` PASS。

## A5 数据库目标身份核验

- 连接后实际查询并记录：`current_database()`、`current_user`、`host(inet_server_addr())`、`inet_server_port()`、`server_version`、`server_version_num`、`pg_is_in_recovery()`；并尝试 `pg_control_system()` 记录实例 `systemIdentifier`（失败记录错误码，不伪造）。
- `--expected-host` 支持 IP 或域名：解析预期主机为 IP 集合（`net.isIP` / `dns.promises.lookup(..., {all:true})`），与数据库实际返回 `host(inet_server_addr())` 比对；域名解析匹配保留原始预期主机用于 TLS servername。
- 逐项校验：实际数据库名 == expected-db；实际数据库端口 == 参数/环境端口；实际用户 == 预期用户（若提供）；实际地址 ∈ expected-host 解析集合；`in_recovery` 为 false（不在恢复中）；synthetic 模式额外要求库名 `test_*`。任一不匹配拒绝执行，退出 `2`。
- 审计只记录连接身份与校验结果；生产地址或业务数据不写入公开证据（本轮测试全部为 127.0.0.1 合成地址）。
- 测试：参数门禁/环境变量与 expected 不一致/身份核对失败均被拒绝；`identity checks` 与 `connectedIdentity` 在成功迁移审计中存在。安全 harness 72/72 PASS。

## 参数与安全门禁说明（保留默认拒绝）

- 默认拒绝执行；生产模式必须同时具备：`--execute-production-migrations`（明确生产开关）、`--expected-db`、`--expected-host`、`--from-version`/`--to-version`（明确版本范围）、`--backup-meta-file`（备份完成校验文件）、`--confirm-production-migration=<精确确认串>`、`--db-ssl-mode`（+ verify-full CA）。缺任一项退出 `2` 并输出阻断原因。
- 禁止/不存在 `--force`、`--skip-sha`、`--ignore-backup`、`--ignore-sha`、`--drop`、`--down`、`--password` 等绕过参数；不自动删对象；测试库保护（仅 test_*/本机回环/synthetic）未删除/放宽。
- 复用现有正式账本、SHA256 校验、迁移顺序、事务与 advisory lock（未新增旁路）；包装器不执行 down migration。
- **生产执行前置条件（未满足前不得执行，脚本完成不等于授权）**：生产只读 PG 版本/扩展/权限/Schema 基线（P1-1）；生产备份/克隆库与恢复演练（P0-1/P0-2）；生产主机/执行账号/TLS CA 资料；锁窗审批与业务确认；ChatGPT 独立验收与用户正式发布审批。本轮无生产执行授权。

## 结论

- 任务 A 代码与合成库验证：**PASS（本机合成库）**；生产克隆/生产运行态：**NOT_RUN**，对应 P0-1 保持未关闭。
