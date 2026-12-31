# HSE-RELEASE-GATE-02 任务 C：腾讯云 PostgreSQL 原生备份恢复方案与验证报告

- 固定代码基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 本机验证环境：Windows + Node `v22.23.2` + 隔离 PostgreSQL 17.10（`127.0.0.1:55437`，本地 trust 通道）；**仅使用合成测试数据，未下载/读取生产备份，未连接腾讯云生产库，未执行云端恢复**。

> 结论：新增的原生 `pg_dump`/`pg_restore` 脚本已在本机合成库完成生成、SHA256、`pg_restore --list` 与隔离 `test_*` 库恢复验证，且默认拒绝非测试目标、拒绝密码命令行参数、拒绝覆盖已有库。真实腾讯云备份策略/PITR/云端恢复演练仍为 `NOT_RUN`（需授权），**不得把本机合成验证写成生产备份恢复可用**。

## 1. 新增脚本

### 1.1 `server/scripts/native-pg-backup.cjs`

- 支持外部连接参数：`--host`、`--port`、`--database`、`--user`、`--output-dir`、`--pg-bin-dir`、`--label`；密码**禁止**通过 `--password`/`--pgpassword`/`--pass`/`-W` 传入且不回显 forbidden 参数值；仅接受 `PGPASSWORD` 或 `PGPASSFILE` 环境变量/受保护凭据文件注入。
- 调用 `pg_dump -Fc --no-owner --no-privileges --no-password`；先写 `.partial`，成功后原子重命名 `pgdump_<db>_<UTC时间戳>_pg<major>.dump`。
- 完成后校验：文件非空、计算 SHA256、执行 `pg_restore --list` 校验可读；输出 `<dump>.meta.json`，包含 `status`、`host`、`database`、`port`、`pgMajorVersion`、`serverVersion`、`sourcePublicTableCount`、`sourceSchemaMigrationsCount`、`dumpSha256`、`size`、`pgRestoreListVerified`、`metaFile` 等；只读访问源库，不改源库数据/结构。
- 不依赖 Docker `hse-db`；面向腾讯云外部 PG（或本机测试库）连接参数注入。

### 1.2 `server/scripts/native-pg-restore-verify.cjs`

- 默认仅允许恢复到本机 `test_*` 数据库：强制目标主机为 loopback、端口非 5432、目标库名匹配 `^test_[A-Za-z0-9_]+$`、目标库不存在才创建。
- 拒绝：非 test 库名、非 loopback 主机、5432 端口、已存在目标库（不覆盖）、密码命令行参数（不回显值）。
- 恢复命令：`pg_restore --no-password --no-owner --no-privileges --exit-on-error --single-transaction`；**绝不执行 `DROP DATABASE`/`DROP SCHEMA`**。
- 恢复后核对：public 表数量、`schema_migrations` 行数、`sys_operation_log` 行数、`pg_restore --list` 中 public 表均存在；输出恢复校验 JSON 报告；发现差异返回非 0。

## 2. 本机合成验证结果

### 2.1 合成源库与备份生成

- 源库：`test_rg2_backup_source_01`（由 `F:\hse-local-test\scripts\release-gate-02\fixtures\backup-source.sql` 创建，含 `schema_migrations` 2 行、`sys_operation_log` 3 行、`rg2_backup_fixture_rows` 2 行）。
- 命令结果：`F:\hse-local-test\logs\release-gate-02\backup-generate.json`，**PASS**。
- 产出 dump：`F:\hse-local-test\backups\release-gate-02\pgdump_test_rg2_backup_source_01_20261231_041730Z_pg17.dump`
  - size：`5411` bytes
  - SHA256：`9ec2501e4cd25627c30885dc5f81696fdcc6dd34442577e4c02eac6709a97a58`
  - `pgRestoreListVerified: true`（13 entries）
  - meta：同目录 `pgdump_..._pg17.dump.meta.json`，`status=PASS`
- 注：命令行中出现的 `PGPASSWORD=local-trust-placeholder` 仅用于本机 trust 通道的占位环境变量，不是真实密钥，也未写入仓库/证据包为可用凭据。

### 2.2 恢复到隔离测试库

- 目标库：`test_rg2_restore_01`（不存在 → 由脚本创建）
- 结果：`F:\hse-local-test\logs\release-gate-02\backup-restore-verify.json`，**PASS**
  - `targetCreated=true`
  - public 表 3 张、`schema_migrations` 2 行、`sys_operation_log` 3 行
  - `pg_restore --list` 中 public 表无缺失
- 源库未被修改（仅只读统计与 `pg_dump`）。

### 2.3 安全门禁拒绝测试

结果：`F:\hse-local-test\logs\release-gate-02\backup-restore-gate-tests.json`，全部按预期 exit 2：

| 用例 | 预期/结果 |
| --- | --- |
| 传 `--password`/`--pgpassword` 等 | 拒绝且不回显密码值 |
| 无密码通道（不提供 PGPASSWORD/PGPASSFILE） | 拒绝 |
| 缺必填参数 | 拒绝 |
| 目标库名非 `test_*` | 拒绝，且未创建该库 |
| 目标主机非 loopback | 拒绝 |
| 目标端口 5432 | 拒绝 |
| 目标库已存在 | 拒绝覆盖；现有库数据保持（2 行测试数据未被破坏） |

## 3. 保留策略、异地加密存储、RPO/RTO 模板

### 3.1 保留策略（建议，需结合腾讯云实例备份能力最终确认）

| 备份类型 | 建议频率 | 建议保留 | 说明 |
| --- | --- | --- | --- |
| 腾讯云自动备份 | 按腾讯云支持的最短周期/每日 | 至少 14–30 天（以业务与合规确认为准） | 由腾讯云控制台配置与监控；不得用本脚本替代云备份策略 |
| 腾讯云 PITR（如实例支持） | 连续 WAL 归档 | 至少 7–14 天 | 需在腾讯云只读核验实际开启状态与可恢复时间点；不得假设已开启 |
| 发布前人工逻辑备份（本脚本） | 每次生产发布/Schema 变更前 | 至少保留最近 3 次有效备份 + 上次季度恢复演练备份 | 与发布单一一对应；meta + SHA256 归档 |
| 异地加密副本 | 每次人工备份后同步一份 | 与本地保留同周期 | 对象存储（COS 等）服务端加密 + 传输 TLS + 最小权限；凭据不落仓库/证据包 |

### 3.2 异地加密与访问控制

- 备份 dump 与 meta 写入独立备份目录；上传至独立加密存储桶/离线介质，开启服务端加密（KMS/SMM 等按腾讯云能力确认），禁用公网匿名访问；上传/下载凭据仅通过受保护凭据文件/环境变量注入，不进入命令行参数/日志/仓库/交付包。
- 备份文件含业务数据，不得作为公开证据上传；公开证据仅上传脱敏的 meta/校验摘要与命令记录。
- 恢复账号与备份账号分离最小权限；恢复仅在隔离测试/预发实例执行，生产恢复需单独审批与维护窗口。

### 3.3 RPO/RTO 记录模板

| 字段 | 生产实测值 | 目标值 | 证据/备注 |
| --- | --- | --- | --- |
| 最近云自动备份时间 | `NOT_CONFIRMED` | 每日至少 1 次 | 需腾讯云控制台只读证据 |
| 最近可恢复时间点（PITR） | `NOT_CONFIRMED` | 建议 ≤ 15 分钟（待业务确认） | 需腾讯云 PITR 状态与保留期只读证据 |
| 人工发布前备份时间 | `NOT_CONFIRMED` | 每次变更前 ≤ 1 小时 | 发布单记录 |
| RPO（数据丢失容忍） | `NOT_CONFIRMED` | 待业务确认 | 不能以本机测试替代 |
| 最近一次恢复演练时间 | `NOT_CONFIRMED` | 建议每季度至少 1 次 | 隔离实例恢复 + 业务校验签字 |
| RTO（恢复耗时目标） | `NOT_CONFIRMED` | 待业务确认 | 由生产克隆/隔离恢复实测后填写 |
| 备份完整性校验结果 | `NOT_CONFIRMED`（生产）；本机合成 PASS | 100% | `pg_restore --list` + SHA256 |

## 4. 腾讯云自动备份/PITR 与自行 `pg_dump` 的区别（禁止互相冒充）

| 维度 | 腾讯云 PostgreSQL 自动备份/PITR | 本脚本 `native-pg-backup.cjs`（自行 `pg_dump`） |
| --- | --- | --- |
| 能力来源 | 云数据库控制面/WAL 归档 | 客户端工具逻辑导出 |
| 恢复粒度 | 云实例时间点恢复（按实例支持能力） | 逻辑 dump 恢复到新库/实例 |
| 本轮状态 | **`NOT_CONFIRMED` / `NOT_RUN`**（未连接腾讯云、未读取控制台、未执行云端恢复） | 本机合成库验证 **PASS** |
| 用途 | 云侧兜底、PITR、实例级恢复 | 变更前快照、独立校验、跨实例/隔离恢复、发布前备份门禁 |
| 结论 | 必须单独取得腾讯云只读证据与恢复演练；**不得用本机 `pg_dump` 验证冒充云备份/PITR 可用** | 不得被写为云自动备份的替代证明 |

## 5. 未完成项及真实原因

1. 真实腾讯云 PG 连接、版本/Bin 匹配、备份权限、云备份策略/PITR 保留期与云端恢复演练：**`NOT_CONFIRMED` / `NOT_RUN`**，本轮无生产只读通道授权，且明确禁止连接生产库/下载生产备份。
2. 生产规模备份耗时、锁影响、存储容量/保留周期、COS 加密与跨地域副本：需在授权窗口/隔离预发实测。
3. 本轮未提供真实生产凭据，所有生产凭据注入与保管方式仅作设计与脚本门禁验证。
