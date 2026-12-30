# Sprint-13-FIX06-ACCEPTANCE-02 交付索引

- 任务：`HSE-FIX06-ACCEPTANCE-02` — 隐患版本审计全覆盖与事务安全最终收口
- 代码仓库：`ljt8825-hash/HSE`
- 基线候选：`7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`（Tree `e0e491aeade9ffb0131471eb7271313cae0a235e`）
- 新候选：`e8d3a7ba559744014c5bbf177b50835720be1ed4`（Tree `fa29a83674f6ddd66a2c97f8f2592f75e5c5f088`，Parent `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`）
- 新独立分支：`integration/hse-sprint13-fix06-acceptance02-candidate`
- 公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`，目录 `Sprint-13-FIX06-ACCEPTANCE-02/`

## 文档

| 文件 | 内容 |
|---|---|
| `deliverables/01_FINAL_DELIVERY_REPORT.md` | 最终交付报告、范围与变更、测试与阻断汇总 |
| `deliverables/02_CODE_CHANGES_AND_PATCH.md` | 代码变更清单、文件职责、完整补丁位置 |
| `deliverables/03_DATABASE_TEST_AND_ATOMICITY_REPORT.md` | 隔离 PostgreSQL 26 项验证、事务回滚、并发结果 |
| `deliverables/04_ACTOR_IDENTITY_VERIFICATION.md` | 操作人真实身份验证（PC/移动端/附件/风险点） |
| `deliverables/05_MIGRATION_AND_ROLLBACK_EVIDENCE.md` | 011 唯一迁移权威、重复执行、回滚与异常场景 |
| `deliverables/06_CI_RUN_JOB_STEP_EVIDENCE.md` | GitHub Actions 真实 Run/Job/Step/Annotation 与平台阻断证据 |
| `deliverables/07_FINAL_STATUS.md` | 必须单独报告的最终状态清单 |

## 关键证据

- `candidate-identity.json`：候选与远端回读身份、PR 状态、最终状态
- `code-diff/FIX06-ACCEPTANCE-02.patch`：相对基线 `7cc9e537...` 的完整补丁
- `migration/011_r04_hazard_versions_audit.sql`、`..._down.sql`：唯一迁移与保守回滚 SQL
- `evidence/pg-func-results.json`、`logs/pg-func-raw.log`、`logs/pg-func.exit`：真实隔离 PG 原始结果
- `logs/jest-targeted-7.log`、`logs/jest-schema-guards.log`：Jest 原始日志（退出码均为 0）
- `evidence/ci/`、`evidence/ci-summary.json`：Actions 原始 Run/Job/Annotation 与 404 日志响应
- `logs/schema-migration-summary.txt`、`logs/schema-negative-summary.txt`：迁移前后与异常场景真实 SQL 汇总
- `evidence/candidate-schema-fingerprint.json`：候选 Schema 只读指纹
- `SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`：交付包校验与远端逐文件回读结果
