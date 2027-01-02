# 03 · 云数据库备份、自动备份、WAL/PITR 核查清单

> 项目：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 · 任务 F · 生产发布准备
> 基线：`a622f43a5c79b543365ce56ffa913827f7ab2fd4`（wt-f / `fix/ac-01-f-readiness`）
> 状态基线：**NOT_RUN / NOT_VERIFIED** —— 未登录腾讯云控制台、未读取备份文件、未执行任何备份/恢复操作。
> 适用范围：腾讯云 PostgreSQL 生产实例的自动备份、WAL 归档、时间点恢复（PITR）、保留期、异地副本、加密与恢复权限。
> 基线脚本参考：`deploy/backup-db.sh`、`deploy/cron-backup.sh`、`server/scripts/backup.sh`、`server/scripts/backup-verify.sh`、`server/scripts/restore.sh`、`server/db/migrations/run-production-migrations.cjs`（变更前备份新鲜度门禁）。

## 1. 只读安全声明

- 本轮不创建/删除备份，不触发手动备份，不下载生产备份，不改保留期/归档策略。
- 核查仅读取策略配置、备份元数据（时间、大小、类型、状态）与权限说明；不留存连接串、密码、访问密钥。
- 状态取值：`PASS / FAIL / NOT_RUN / NOT_VERIFIED / BLOCKED`；本轮生产项默认 `NOT_RUN/NOT_VERIFIED`。

## 2. 基线静态审查要点

- 生产迁移包装器 `run-production-migrations.cjs` 在执行前强制校验「最近备份新鲜度」（`verifyPreviousBackupFreshOrFail`），备份缺失/过期即 fail-closed 中止；属代码门禁，运行态未在生产验证。
- 旧版 `deploy/backup-db.sh` 面向 Docker 容器 `hse-db` 编写；生产目标为腾讯云 PG，**备份方式必须以云平台控制台/授权只读 API 为准**，旧脚本的容器假设不可直接套用生产。
- `backup-verify.sh` 可做备份完整性只读校验（`pg_restore --list` / `gzip -t`）；其在生产备份上的结果待授权执行后回填。

## 3. 备份策略核查表

| 编号 | 检查项 | 期望判据 | 核查方式（只读） | 状态 | 备注/缺口 |
|---|---|---|---|---|---|
| BKP-01 | 自动备份已开启 | 实例级自动备份开启，存在每日备份窗口 | 控制台只读查看 / 授权只读 API | NOT_VERIFIED | 未登录控制台 |
| BKP-02 | 全量备份频率与窗口 | 每日至少 1 次全量；窗口避开业务高峰 | 控制台只读查看 | NOT_VERIFIED | 窗口安排待核对 |
| BKP-03 | 备份保留期 | 满足合规与回滚需要（建议 ≥ 7 天，重要系统 ≥ 14 天） | 控制台只读查看保留天数 | NOT_VERIFIED | 保留策略待确认 |
| BKP-04 | WAL 归档开启（PITR 前提） | WAL 持续归档，支持按时间点恢复；`wal_level` 满足要求 | 只读 `pg_settings`（SQL 01 第 9 节）+ 控制台 | NOT_VERIFIED | 托管归档可能由云平台代管 |
| BKP-05 | PITR 可用区间 | 可恢复窗口覆盖最近完整业务周期；最早可恢复点与 WAL 保留一致 | 控制台只读查看可恢复时间范围 | NOT_VERIFIED | 未做恢复演练 |
| BKP-06 | 备份一致性 | 一致性快照；长事务/大事务不导致备份不可用 | 核对备份状态与失败告警记录 | NOT_VERIFIED | 历史失败记录未调取 |
| BKP-07 | 异地/跨可用区副本 | 备份在另一可用区（或异地）留存，可抵御单可用区故障 | 控制台只读查看副本/异地配置 | NOT_VERIFIED | 是否启用待确认 |
| BKP-08 | 备份加密 | 备份静态加密；密钥由云平台 KMS 或客户侧管理 | 控制台只读查看加密配置 | NOT_VERIFIED | 加密方式未核验 |
| BKP-09 | 备份最小权限 | 仅授权运维/应急角色可发起恢复；应用账号无备份导出权限 | 核对 RAM/角色权限清单 | NOT_VERIFIED | 权限矩阵待补 |
| BKP-10 | 备份完整性监控 | 成功/失败有告警；失败可追溯 | 核对监控告警配置与历史事件 | NOT_VERIFIED | 告警通道未核验 |
| BKP-11 | 变更前快照 | 结构变更/版本升级前存在可回退快照并纳入变更单 | 核对变更记录与快照清单 | NOT_RUN | 流程项待落地 |
| BKP-12 | 备份存储隔离 | 备份与生产库分账号/分权限存放，不被业务写入链路访问 | 核对存储账号与策略 | NOT_VERIFIED | 待云侧权限审计 |

## 4. WAL / PITR 专项核查

| 编号 | 检查项 | 期望判据 | 状态 |
|---|---|---|---|
| PITR-01 | WAL 级别 | `wal_level` 满足归档与复制要求（托管实例以云平台要求为准） | NOT_VERIFIED |
| PITR-02 | 归档命令/状态 | 归档成功计数持续增长，无持续失败；最近归档 WAL 在近期 | NOT_VERIFIED |
| PITR-03 | 复制槽 | 复制槽活跃，无长期保留导致 WAL 堆积 | NOT_VERIFIED |
| PITR-04 | RPO 目标 | 业务可接受数据丢失上限（如 ≤ 5 分钟）已定义，归档频率满足目标 | NOT_RUN（目标值待业务确认） |
| PITR-05 | RTO 目标 | 业务可接受恢复时长上限已定义，恢复流程与工具已记录 | NOT_RUN |
| PITR-06 | 恢复授权边界 | 仅授权角色可发起恢复；恢复目标必须为隔离实例，禁止回写生产 | NOT_VERIFIED |

## 5. 需在控制台/授权只读 API 完成的核查（本轮不执行）

1. 备份开关、备份窗口、保留期、加密方式、异地副本位置。
2. 最近若干次备份的时间、大小、状态（成功/失败）与失败告警记录。
3. WAL 归档保留区间、最早/最新可恢复时间点。
4. 备份与恢复相关角色权限、密钥托管方式。
5. 跨可用区/异地备份落点与保留策略。

> 以上任一项在本轮均为 **NOT_VERIFIED**；取得只读权限并记录实测前，不得在最终报告表述为「备份策略已验证合格」。

## 6. 本轮缺口与未验证项

- 自动备份开关、频率、保留期、加密、异地副本：**NOT_VERIFIED**。
- WAL 归档与 PITR 可恢复区间：**NOT_VERIFIED**。
- RPO/RTO 指标值：业务侧尚未确认，**NOT_RUN**。
- 恢复权限矩阵与告警通道：**NOT_VERIFIED**。
- 未下载、未打开任何生产备份文件；未执行恢复动作（恢复演练见 `04-RESTORE-DRILL-CHECKLIST.md`）。
