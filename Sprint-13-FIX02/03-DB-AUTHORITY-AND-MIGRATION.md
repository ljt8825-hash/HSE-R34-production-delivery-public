# 03-DB-AUTHORITY-AND-MIGRATION — WP-C 双数据底座与数据库上线门禁

状态：**DATABASE_AUTHORITY_BLOCKED**；候选迁移：`PENDING APPROVAL`（未写入正式 `schema_migrations` 账本，未在生产执行）。

## 1. 门禁结论

| 权威物 | 本轮核验 | 状态 |
| --- | --- | --- |
| 权威 PostgreSQL DDL（全量基础表、列类型/约束/索引/注释/GRANT/RLS/幂等口径） | 未交付，无法与候选迁移逐列对照 | **EXTERNAL_BLOCKED**（B-01） |
| 正式身份/员工/组织/角色/数据范围表定义（尤其 BASE `public.users`、`public.employee`） | 001 中 10 处外键引用 BASE 表，定义未交付 | **EXTERNAL_BLOCKED**（B-02）；空库 bootstrap 不可验证（B-03） |
| 正式数据库 Schema 指纹 | 未交付冻结指纹（规范化口径、工具/PG 版本、哈希） | **EXTERNAL_BLOCKED**（B-04） |
| 正式迁移账本 | 未交付已执行版本与候选版本入账规则 | **EXTERNAL_BLOCKED**（B-05） |
| 候选版本新增表/字段/索引/约束 | 本机隔离基线模板上 4 段候选迁移已往返验证 | 隔离逻辑 PASS；正式入账 `EXTERNAL_APPROVAL_REQUIRED` |
| 表/字段/约束/索引权威清单 | 未交付 | **EXTERNAL_BLOCKED**（B-06） |
| 事故/隐患/三违业务契约 | 代码与隔离实测可用；正式成文契约 D5/D7 未交付 | **EXTERNAL_BLOCKED** |
| Outbox/飞书同步/附件元数据数据结构 | 代码与 Jest 治理覆盖；正式契约 D6/D8 未交付 | **EXTERNAL_BLOCKED** |
| 历史飞书数据回填与对账方案 | 未执行、未验证真实租户 | **NOT_RUN** |
| 隔离库对正式 PG 的替代 | **不能替代**；本机自建库只验证迁移逻辑 | 正式权威证明仍 blocked |

## 2. 隔离实测（仅逻辑验证）

- 模板：`F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`（166 表，非权威生产 DDL）；
- 隔离 PG17 端口 55433，数据库 `test_hse_fix02_mig_b`；
- 命令：`DB_HOST=127.0.0.1 DB_PORT=55433 DB_USER=postgres DB_NAME=test_hse_fix02_mig_b PSQL_BIN=D:\PostgreSQL\17\bin\psql.exe node deploy/tests/fix01/fix01-migration-verify.cjs --out ...`；
- 结果：exit=0，`ok:true, phase:roundtrip, problems:0`；步骤包含 01/02/13 上滚、二次 up 幂等、13/02/01 逆序 down 幂等、再上滚恢复；补偿 SQL `20261230_fix01_assessment_event_compensation.sql` 在同一轮额外应用 exit=0（见 `logs/apply-pending-to-iso.log`，01/02/13/comp 全部 exit=0）。
- 隔离 API 运行库 `test_hse_fix02_iso` 在应用 4 段候选后：169 表、630 行；备份恢复后逐表 count+md5 完全一致（`evidence/db-compare.json`）。
- 未在 5432 系统 PG、未在腾讯云生产 PG 执行任何写或迁移。

## 3. 候选迁移逐条标注

| 迁移文件 | 内容 | 与隔离基线/候选对照 | 标注 | 生产数据风险 | 责任 |
| --- | --- | --- | --- | --- | --- |
| `server/sql/001_r03_core_tables.sql`（及后续 001 链） | 核心表基线 | 空库不可执行：依赖 BASE `users/employee`；隔离基线已存在大部分对象 | **无法验证（空库 bootstrap） / 需要补充 DDL（BASE）** | 若生产缺对象则外键失败 | DBA+数据架构+后端 |
| `server/sql/pending-approval/20261229_sprint12_schema_drift.sql`（01） | 12 段 Schema 漂移修复（含事件日志、触发器等） | 隔离基线 up exit=0；重复 up 幂等；down 还原一致 | **尚未执行（生产） / 需要 DBA 确认** | 表锁与存量数据兼容需生产规模演练 | DBA+后端 |
| `20261229_sprint12_schema_drift_02_assessment_tables.sql`（02） | 考核相关表/列（`hse_sanwei_score_monthly.photo_defect/info_defect/not_assessed` 等） | up exit=0；日志显示部分列 `already exists, skipping`，已存在且兼容；重复/回滚通过 | **已存在且兼容（隔离基线）/ 正式库尚未确认，需要 DBA 确认** | 存量 NULL 与默认值需统计 | DBA+后端 |
| `20261229_sprint13_assessment_deduction_dedup.sql`（13） | 事件日志重试列 + 两段部分唯一索引 `uq_deduction_event_bizkey`、`uq_deduction_monthly_bizkey` | up exit=0；唯一索引建立前若存在重复生效行会失败；down/up 幂等通过 | **尚未执行（生产） / 有数据风险 / 需要 DBA 确认** | 存量重复扣分行会导致唯一索引创建失败；需先只读查重并出清理方案 | DBA+后端 |
| `20261230_fix01_assessment_event_compensation.sql` | 事件补偿领取列/状态（FIX01 候选补偿） | 隔离 up exit=0；Jest 与 FIX01 并发 4 路仅 1 路领取证据；未入正式账本 | **尚未执行（生产） / 需要 DBA 确认 / 需要入账本** | 低；需与 01/02/13 同批审批 | DBA+后端 |
| `20261230_fix01_assessment_event_compensation_rollback.sql` | 补偿回滚 | 配套回滚；隔离演练通过 | **需要 DBA 确认** | 回滚后自动考核保持关闭 | DBA+后端 |
| 正式 `schema_migrations` 账本 | 已执行迁移版本、校验和 | 隔离模板无权威账本；候选未写入 | **需要补充 DDL/数据（账本） / 无法验证** | 未入账会造成环境漂移 | DBA+发布审批 |

> 标注含义：01/02/13 为 sprint12/13 候选补丁；补偿为 FIX01 新增候选。正式是否已执行必须以 DBA 的 `schema_migrations` 与只读对象查询为准，本报告不推断生产状态。

## 4. 上线门禁（全部满足才可解除 DATABASE_AUTHORITY_BLOCKED）

1. DBA 交付 D1–D6（见 `04-DBA-ONE-TIME-REQUEST.md`）并归档 SHA256；
2. 隔离空库按正式账本链重建通过，且与权威指纹/D4 清单 0 差异；
3. 四段候选迁移在生产只读查重（尤其 13 唯一索引）通过，形成批准的执行窗口、锁评估、回滚点与备份点；
4. 经生产变更审批后由 DBA 在生产执行并写入正式账本，保留执行日志与执行后指纹；
5. 未完成上述步骤前，`PRODUCTION_RELEASE_READY = NO`。