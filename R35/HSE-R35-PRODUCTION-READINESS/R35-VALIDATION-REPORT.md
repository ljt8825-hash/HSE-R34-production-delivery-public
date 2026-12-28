# R35-VALIDATION-REPORT：完整测试与验证报告

**统一入口：** `scripts/r35/run-r35-validation.sh`（显式退出码 0/1/2/3；失败立即停止后续步骤；不默认生产 env；破坏性本地测试需显式授权且仅 localhost + `test_*` 库）。  
**最终执行：** 2026-12-28（UTC+8 本地），输出目录 `F:/hse-r35/evidence/r35/unified-validation-r35-final3/`，结果 `PASS`，exit 0。

## 已真实执行（最终轮）

| 步骤/检查 | 命令/脚本 | 结果 | 证据 |
| --- | --- | --- | --- |
| R34 已知缺陷回归 + R35 硬化 | `scripts/r35/test-r35-hardening.sh` | **111/111 PASS** | `r34-known-defects-regression.log` |
| 凭据扫描器完整回归（含原 168 项） | `scripts/ci/test-security-scan.sh` | **205/205 PASS** | `credential-security-scan-tests.log` |
| 四脚本环境变量隔离行为（A–G） | `scripts/ci/test-backup-script-env.sh` | **56/56 PASS** | `backup-env-protection-tests.log` |
| 敏感字段 URL 判断 | 硬化测试 A2 子集 | PASS（0 误报/正向均命中且脱敏） | 同硬化日志 |
| 4 个备份/恢复脚本静态检查 | `bash -n` + 密码赋值/回显模式扫描 | PASS | `backup-scripts-static.log` |
| Compose 静态解析 + 静态预检 | `scripts/r35/precheck.sh --mode=static` | PASS（4/4 Compose，Git clean） | `compose-and-precheck-static.log` |
| PG 版本/迁移预检/dry-run（隔离 test 库） | `psql` + `r07-r04-baseline-precheck.cjs` + `db-migrate --dry-run` + `db-check pre/failure` | PASS（17.10/170010，临时库已自动清理） | `pg-compatibility-migration-isolated.log`、`migration-precheck-isolated.json`、`migration-dryrun-isolated.json` |
| 配置/应用版本/部署配置备份归档 + 完整性 | `config-app-backup.sh` + `backup-integrity-check.sh --file` | PASS（157,338 bytes，SHA256 `e4a62b62a3978336bf877dfc49695039c977f1635907575f28051c44f1f1fa3e`，tar/gzip 结构 OK） | `config-app-backup-integrity.log`、`config-app-backup-integrity.json` |
| 本地隔离真实恢复演练 | `scripts/r35/restore-drill.sh` | **PASS**（`pg_dump -Fc` 7599 bytes，SHA256 `27f87d139df9d0edde76d2496e7a6caee1ddb8f7988f88d39421960516164919`，源/目标 checksum `250\|1ecddd2a8b595770d71929b37886abee` 一致，演练库已清理） | `restore-drill/restore-drill-summary.json`、`isolated-restore-drill.log` |
| 部署前门禁 | 硬化测试 deploy preflight 正/反向 | PASS（缺门禁阻断、齐全 mock 放行，不执行部署） | 硬化日志 |
| 回滚条件门禁 | 硬化测试 rollback gate 10 条件 | PASS（10/10 condition JSON 有效；不执行回滚） | 硬化日志 |
| 候选全量凭据扫描 | `node scripts/ci/secret-scan.mjs --workspace .` | **PASS 0 findings**（filesScanned=7059） | `F:/hse-r35/evidence/r35/r35-candidate-scan.json` |
| 提交后静态预检 | `precheck.sh --mode=static` | PASS（git clean=true，head=`21911898...`） | `F:/hse-r35/evidence/r35/precheck-static-postcommit.log` |

## 补充已真实执行（本地隔离迁移专项）

- 空基线预检：`migration-precheck-empty-baseline.json`（ok=false，缺失 `public.users/public.employee`，`mutationPerformed=false`，正确 fail-closed）。
- 最小 BASE 预检：`migration-precheck-min-base.json`（ok=true）。
- 迁移实际执行：`migration-up-test-db.json`（appliedCount=4，failed=[]）。
- 幂等复跑：`migration-up-second-run.json`（appliedCount=0，alreadyAppliedCount=4）。
- 一致性与失败识别：`db-consistency.txt`（4/4 SHA 一致）、`db-failure.txt`（lock=0，invalid indexes=0，failed markers=0）。
- 临时库 `test_r35_migration_20261228` 与所有演练 `test_r35_drill_*` 已清理；未触碰 `safety_dashboard` 等现有库。

## 仅准备完成 / 未执行（不得描述为已执行）

| 项目 | 状态 | 原因/所需授权 |
| --- | --- | --- |
| 生产环境只读预检（阶段 1） | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 禁止连接生产；需用户阶段 1 授权与只读账号 |
| 生产数据库备份与恢复演练（阶段 2） | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 禁止生产备份/恢复；需授权与 DBA |
| 生产 Migration（阶段 4） | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 需 DBA 确认 BASE DDL/角色/窗口/备份，用户授权 |
| 生产部署与业务验证（阶段 5–9） | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 禁止部署/切流/真机验证；需逐阶段授权 |
| Docker/Compose 运行态验证 | NOT_RUN | 当前环境未安装 docker 命令；静态 Compose 4/4 PASS |
| 生产日志监控运行态验证 | NOT_RUN | 依赖阶段 1/7/8 授权 |
| GitHub Actions/Workflow | NOT_RUN | 未修改 workflow、未扩大权限；G13 `EXTERNAL_APPROVAL_REQUIRED` |
| 独立验收 G15 | NOT_RUN | 等待 ChatGPT 独立验收 |

## 失败与修复轨迹（保留诚实记录）

- `unified-validation-final` 首次失败：全量扫描在 R35 收紧占位符后发现 20 项（14 项历史文档/注释中伪代码被旧规则误放行 + R35 测试夹具源码 6 项）；通过精确的整值占位符/文档伪代码表达式处置与测试夹具动态构造，最终候选扫描 0 finding，未扩大文件/目录/Markdown 文件排除范围。
- `unified-validation-r35-final` 失败：配置备份归档路径解析错误（归档位于子目录）；已修复 `run-r35-validation.sh` 为 `find` 查找；`final2` 最后两个摘要 grep 名称不匹配；修复为 `deploy preflight`/`rollback gate` 文本；`final3` 全步骤 PASS。
- 早期恢复演练失败：`pg_dump/pg_restore` 不接受 `-X` 且 cleanup 受只读 `PGOPTIONS` 影响；已修复并最终 PASS。

## 完整性说明

本报告中所有“PASS”均对应真实执行日志；未执行项均如实标记 `NOT_RUN` 或 `EXTERNAL_APPROVAL_REQUIRED`；生产授权状态仍为未授权。