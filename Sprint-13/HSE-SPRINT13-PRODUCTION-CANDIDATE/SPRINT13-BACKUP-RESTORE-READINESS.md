# Sprint-13 WP-F「正式发布运行态与恢复能力准备」— PostgreSQL 备份/恢复/PITR 就绪报告

> 配套：`SPRINT13-PRODUCTION-RUNBOOK.md`、`SPRINT13-PRODUCTION-CONFIG-AUDIT.md`
> 基线：`integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`；本分支 `sprint13/wp-f-gates`。
> 提交：`sprint13/wp-f-gates` commit `711686057e9efb1154aee45abe7fe65dec42b699`（仅含 Sprint-13 隔离门禁脚本，未 push、未合并）。
> 证据：`F:\hse-sprint13\evidence\wp-f-gates\`；日志：`F:\hse-sprint13\logs\`。
> 边界：本阶段**无生产访问授权**，未连接腾讯云/5432/生产库；以下生产策略为要求与预案，命令清单仅用于文档评审或隔离演练，**不在生产执行**。

## 1. 现状盘点（仓库内可实证）

### 1.1 现有备份/恢复脚本

| 脚本 | 位置 | 能力（仓库实证） | 缺口 |
| --- | --- | --- | --- |
| 全量备份 | `server/scripts/backup.sh` | `pg_dump` 纯 SQL + gzip，同时输出 custom 格式（`-Fc`）；gzip 完整性、`pg_restore --list` 校验；JSON 结果；保留 7 天（全量）/2 天（增量）；支持 `--dry-run` | 无静态加密；无异地/副本存放；增量为 `--data-only --inserts` 导出，非 WAL 增量；默认库 `safety_dashboard`、端口 5432；无 PITR |
| 恢复 | `server/scripts/restore.sh` | 支持 `.sql.gz/.sql/.dump`；恢复前自动留快照；`--target-db` 隔离恢复；`--verify` 表计数对比；交互式 YES 确认 | 仅表计数粗校验，未做逐表指纹比对；无加密解密步骤；无 PITR 时点恢复流程 |
| Compose 备份 | `deploy/backup-db.sh`、`deploy/cron-backup.sh` | Compose 栈内 `pg_dump` gzip 定时备份，7 天保留 | 同上；绑定 Compose 编排（Compose 运行态 NOT_RUN） |
| PowerShell 备份 | `scripts/backup_pg.ps1` | Windows 侧 PG 备份脚本（历史预案） | 能力/保留/加密需复核 |

### 1.2 现状能力结论

- 已具备：**逻辑全量备份**（SQL gzip + custom dump）、备份完整性自检、隔离恢复到目标库、恢复前快照、逐表指纹比对工具（`deploy/tests/sprint11/db-fingerprint.cjs`、`db-compare.cjs`）。
- 未具备：**备份加密、异地/多副本存放、WAL 归档与 PITR、定期恢复演练闭环、生产在线备份性能实测、备份告警与保留到期审计**。

## 2. 目标备份策略（要求）

### 2.1 全量备份

| 维度 | 要求 | 验收判据 |
| --- | --- | --- |
| 频率 | 每日 1 次全量（业务低峰）；重大发布/迁移前追加一次全量 | 备份台账记录每次时间、库名、文件、大小、校验结果；缺次可追溯 |
| 格式 | 同时保留 custom 格式（`-Fc`，支持并行 `pg_restore`）与必要的 SQL gzip | 两类文件均可 `pg_restore --list` / `gzip -t` 通过 |
| 保留 | 本地保留 ≥ 14 天；异地/对象存储保留 ≥ 30 天；月度快照保留 ≥ 6 个月（具体周期由业务合规确认） | 保留策略可审计，过期清理不误删在用快照 |
| 存放 | 生产库主机本地一份 + 独立异地/对象存储一份（**不与生产库同主机同卷**） | 两份位置可独立列出；异地副本可独立取回 |
| 加密 | 备份落盘前静态加密（对称加密，密钥由秘密管理注入，不与备份同存）；传输走加密通道 | 备份文件密文；密钥与备份分离；解密步骤记录在案 |
| 完整性校验 | 每次备份后校验文件非空、gzip/`pg_restore --list` 通过；记录 SHA256 | 校验失败触发告警并标记备份不可用 |
| 恢复演练 | 每季度至少 1 次隔离恢复演练：从备份恢复到隔离库，逐表指纹比对一致，记录 RTO/RPO 实测值 | 演练报告含备份文件、恢复库、指纹比对、耗时、结论；未演练记缺口 |

### 2.2 备份内容范围

- 业务库全量（含表结构、数据、索引、约束、`schema_migrations`、视图/函数/触发器若有）。
- 附件对象：**COS 对象不在 PG 备份内**；需单独做对象存储版本/快照或异地副本策略，PG 内仅存元数据与业务关联。备份报告与运行手册须明确「库备份 + 对象副本」两条线。
- 配置/秘密：环境变量与秘密不进备份文件；单独由秘密管理系统备份与轮换。

## 3. WAL 归档 / PITR 可行性

### 3.1 可行性结论（当前状态：未配置 / NOT_RUN）

- 仓库内**未见** WAL 归档配置（`archive_mode`/`archive_command`）、时间线保留策略或 PITR 恢复脚本。
- 当前备份路径为逻辑 `pg_dump`，**不支持**精确到事务/时间点的恢复；只能恢复到最近一次全量备份时点。
- 若业务要求 RPO 小于「1 次全量间隔」（即最多丢不到一天数据），需要启用 PG WAL 归档（`archive_mode=on`、`archive_command` 推送到归档存储），并配置 `max_wal_size`、WAL 保留与归档清理。

### 3.2 PITR 落地前置条件（待授权评估）

1. PG 实例为独立可写实例，归档目录/对象存储可写且有保留周期。
2. `postgresql.conf`：`archive_mode=on`、`archive_command` 指向归档推送（带重试与失败告警）。
3. 基础备份（base backup）与 WAL 归档配套：每次基础备份后归档其 WAL。
4. PITR 恢复流程：停库 → 恢复基础备份 → 重建 `pg_wal` → 应用 WAL 到目标 `recovery_target_time` / `recovery_target_xid`。
5. 在隔离环境演练 PITR 并记录恢复精度与耗时；**生产未启用前，RPO 不得按 PITR 口径承诺**。

### 3.3 RTO / RPO 目标（建议值，待业务确认）

| 指标 | 建议目标 | 说明 |
| --- | --- | --- |
| RTO（恢复可用性目标） | ≤ 1 小时（逻辑全量恢复到隔离/备用库并通过校验） | 含恢复、校验、切回；实际值以季度演练实测为准 |
| RPO（数据丢失目标） | 当前逻辑全量：≤ 24 小时；启用 WAL/PITR 后：≤ 15 分钟 | PITR 未启用前，对外不得承诺分钟级 RPO |
| 演练频率 | 每季度 ≥ 1 次隔离恢复演练 | 记录实测 RTO/RPO 与差距 |

## 4. 责任人与验收判据

| 角色 | 备份/恢复职责 | 验收判据 |
| --- | --- | --- |
| DBA / 数据库管理员 | 制定并执行备份策略、WAL 归档（如启用）、恢复演练、备份校验与归档清理 | 备份台账完整；季度演练通过；密钥与备份分离；恢复步骤可重复 |
| 后端运维 | 配合发布前备份、恢复时服务停启、健康检查 | 发布前备份存在且校验通过；恢复后服务健康 |
| 发布决策人 | 批准恢复/回滚方案、PITR 启用决策与例外放行 | 恢复决策留痕；不覆盖未授权生产操作 |
| 安全/合规 | 审查备份加密、存放隔离、密钥分离与脱敏 | 无明文秘密落备份；副本位置合规 |
| 业务代表 | 确认 RTO/RPO 可接受度与恢复窗口 | 指标经业务确认 |

## 5. 可执行命令清单（仅文档/隔离演练，禁止生产执行）

> 下列命令以隔离 PG `127.0.0.1:55432`、库前缀 `test_hse_sprint13_` 为口径；生产命令须在授权后按实际主机/库名/账号调整。命令中出现的 `postgres`/`trust` 仅为隔离环境口径。

### 5.1 隔离备份（custom 格式 + 校验 + 校验和）

```bash
# 自定义格式备份（并行恢复友好）
pg_dump -h 127.0.0.1 -p 55432 -U postgres -d test_hse_sprint13_gate \
  -Fc --no-owner --no-privileges -f backup.dump

# 完整性校验
pg_restore --list backup.dump > restore-list.txt
sha256sum backup.dump
```

### 5.2 隔离恢复（到独立库，不覆盖源库）

```bash
createdb -h 127.0.0.1 -p 55432 -U postgres test_hse_sprint13_restore
pg_restore -h 127.0.0.1 -p 55432 -U postgres \
  --dbname=test_hse_sprint13_restore --no-owner --no-privileges --exit-on-error backup.dump
```

### 5.3 逐表指纹比对（恢复一致性验收）

```bash
# 源库与恢复库分别出指纹
DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint13_gate \
  node deploy/tests/sprint11/db-fingerprint.cjs --out fp-gate.json
DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint13_restore \
  node deploy/tests/sprint11/db-fingerprint.cjs --out fp-restore.json

node deploy/tests/sprint11/db-compare.cjs --source fp-gate.json --target fp-restore.json
# 期望：identical=true，onlyInSource/onlyInTarget/rowDiff/checksumDiff 均为空
```

### 5.4 加密备份（目标方案，待落地；密钥经秘密管理注入）

```bash
# 示意：先 custom 备份，再用对称加密静态加密（密钥不与备份同存、不入 Git）
# 生产落地前需复核加密算法、密钥管理与解密流程；下列为文档示意，不在生产执行
# gpg --symmetric --cipher-algo AES256 --batch --passphrase-file <secret-store> backup.dump -o backup.dump.gpg
```

### 5.5 WAL 归档 / PITR（仅评估配置，未在隔离启用）

```text
# postgresql.conf 示意（启用前需 DBA 评估与演练）
# archive_mode = on
# archive_command = '推送到归档存储的命令（含重试/告警）'
# max_wal_size = 合理阈值
#
# PITR 恢复示意：恢复基础备份 → 配置 recovery_target_time / recovery_target_xid → 重放 WAL
```

## 6. Sprint-13 隔离备份/恢复演练结果

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| 基线库恢复（dump → gate） | PASS：166 表 / 553 行 | `db/fingerprint-gate.json` |
| 全量备份 | PASS：1,053,812 字节；SHA256 `EFB66AA8…220E8`；`pg_restore --list` 可解析 | `db/test_hse_sprint13_gate.dump`、`db/03-pgdump-gate.sha256`、`db/04-pgrestore-list.txt` |
| 恢复到隔离库 restore | PASS：166 表 / 553 行 | `db/fingerprint-restore.json` |
| 逐表比对 | PASS：identical=true | `db/06-compare-gate-restore.json` |
| 指纹自测 | PASS：A/B/C 全过 | `fp/fp-self-test.json` |
| 生产在线 pg_dump / 备份性能 | NOT_RUN：未在生产实例实测 | — |
| WAL 归档 / PITR | NOT_RUN：未配置、未演练 | — |
| 加密 / 异地副本 / 季度演练 | 未落地（缺口） | — |

## 7. Gaps（备份/恢复维度）

1. **备份未静态加密**，密钥与备份分离机制未落地。
2. **无异地/多副本存放**策略与证据；备份可能与生产同主机同卷。
3. **WAL 归档与 PITR 未配置、未演练**；当前 RPO 实际为「最近全量」（≤24h）。
4. **季度隔离恢复演练闭环**未建立；恢复校验目前为表计数 + 隔离指纹，生产流程未走通。
5. **COS 附件对象**的版本/副本/保留策略未纳入备份方案。
6. **生产在线备份性能、锁影响、大表备份耗时**未实测。
7. 现有 `backup.sh/restore.sh` 默认库名/端口与当前正式架构口径需对齐；增量脚本为逻辑导出而非 WAL 增量。

> 备份/恢复就绪状态：**PASS_WITH_GAPS**（隔离逻辑备份恢复链路可用；生产级加密、异地、PITR、演练闭环未就绪）。生产数据底座切换前必须闭环上述 1–4 项。
