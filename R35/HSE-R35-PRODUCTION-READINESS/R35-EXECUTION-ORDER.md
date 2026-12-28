# R35-EXECUTION-ORDER：执行顺序与证据索引

## 实际执行批次

1. **基线与工作树核验：** 确认 R34 候选 `02d7129d...`、R34-FIX01 `0d38235f...`、文档分支、本地 origin 与磁盘空间；创建独立 R35 工作树，保留全部历史分支与证据。
2. **第一批（WP-A/B/C/D 并行准备 + 统一集成）：**
   - WP-A：`scripts/ci/secret-scan.mjs` 修复 A1/A2；复核 A3 四脚本已有保护。
   - WP-B：`scripts/r35/precheck.sh`、`db-check.sh`、`deploy-preflight.sh` 等。
   - WP-C：本地 PG 17.10 隔离库完成空基线预检、最小 BASE 预检、dry-run、实际迁移、幂等、一致性、失败识别；测试库清理。
   - WP-D：备份完整性检查、配置/应用版本归档、真实隔离 `pg_dump/pg_restore` 演练、恢复前后检查和失败二次处置。
   - 自动化：`test-r35-hardening.sh` 111 项、扫描器回归 205 项、备份 env 56 项、统一入口 `run-r35-validation.sh`。
3. **第二批（WP-E）：** 基于实际验证结果编制十阶段受控发布手册、授权矩阵与阶段门禁。
4. **第三批（WP-F）：** 汇总 G01–G15 准入矩阵、风险登记、回滚决策表。
5. **第四批（集成复验与交付）：** 统一验证 `final3` 全 PASS；提交代码 `21911898...` 并推本地 origin；文档提交到 `docs/hse-r35-production-readiness`；制作 ZIP、SHA256SUMS、公开仓库独立 R35 目录上传与逐文件回读；停止并等待 ChatGPT 独立验收。

## 统一验证顺序（脚本内部）

`r34-known-defects-regression` → `credential-security-scan-tests` → `backup-env-protection-tests` → `url-sensitive-info`（复用回归断言）→ `backup-scripts-static` → `compose-and-precheck-static` → `pg-compatibility-migration-isolated`（本地授权时）→ `config-app-backup-integrity` → `isolated-restore-drill`（本地授权时）→ `deploy-preflight` → `rollback-gate`。

- 任一步骤非 0 即 `FAILED=1`，后续步骤不执行，最终 exit 1。
- 未设置 `R35_ALLOW_LOCAL_TEST_DB=YES` 时，本地 PG 步骤标记 `NOT_RUN`，最终 `PASS_WITH_GAPS`（不伪装为全 PASS）。

## 证据索引（F:/hse-r35/evidence/r35/）

| 证据 | 路径 |
| --- | --- |
| 最终统一验证摘要 | `unified-validation-r35-final3/validation-summary.json` |
| 最终硬化 111 项日志 | `unified-validation-r35-final3/r34-known-defects-regression.log` |
| 最终扫描器 205 项日志 | `unified-validation-r35-final3/credential-security-scan-tests.log` |
| 最终备份 env 56 项日志 | `unified-validation-r35-final3/backup-env-protection-tests.log` |
| 最终静态预检日志/摘要 | `unified-validation-r35-final3/compose-and-precheck-static.log`、`precheck-static/precheck-summary.json` |
| 最终隔离迁移检查日志 | `unified-validation-r35-final3/pg-compatibility-migration-isolated.log` |
| 最终配置/应用归档与完整性 | `unified-validation-r35-final3/config-app-backup-integrity.log`、`config-app-backup/` |
| 最终隔离恢复演练 | `unified-validation-r35-final3/restore-drill/restore-drill-summary.json` |
| 最终隔离迁移专项 | `migration-precheck-empty-baseline.json`、`migration-precheck-min-base.json`、`migration-dryrun-min-base.json`、`migration-up-test-db.json`、`migration-up-second-run.json`、`db-consistency.txt`、`db-failure.txt` |
| 候选全量扫描 | `r35-candidate-scan.json`、`r35-candidate-scan.txt` |
| 提交后静态预检 | `precheck-static-postcommit.log`、`precheck-static-postcommit/precheck-summary.json` |
| 历史失败保留记录 | `unified-validation-final/`（20 findings 初版）、`unified-validation-r35-final/`、`unified-validation-r35-final2/`、早期 `restore-drill/pg_dump.err`/`pg_restore.err` |

## 停止点

R35 技术任务完成并停止；不启动 R36，不执行任何生产操作；等待 ChatGPT 独立验收与用户逐阶段授权。
生产准入：`NOT_READY`。