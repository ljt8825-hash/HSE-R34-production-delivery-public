# 07 WP-H 整合后最终回归

环境：Windows 11 本机；Node.js 22.23.2 可用；隔离 PostgreSQL 17.10 运行于 `127.0.0.1:55433`（`test_hse_fix05_*` 独立测试库，非生产）；Express 用隔离环境变量启动于 127.0.0.1 本地端口。

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| 干净候选工作树 | 通过 | `git status --short` 测试后干净；HEAD `551718f...` |
| 依赖安装（云端独立目录 `npm ci --omit=dev`） | 通过 | `logs/cloud-candidate-prep.log`；修复 `zod` 后 `ZOD_OK 4.4.3` |
| Vben 构建 | exit 0 | `logs/vben-build.log/.exit`；429 files / 7,825,276 bytes；index SHA256 `c566ea1b...` |
| 全量 Jest（最终候选） | exit 0；168 suites / 2787 tests 全通过 | `logs/jest-full.log/.exit`；首次运行因 t3 AST 审计 JSON 行号/文件数漂移失败，保留 `logs/jest-full-run1-failed.log/.exit`，刷新审计 JSON 并提交后最终全通过；二次定向复核 67/67 PASS（`logs/jest-fix05-t3-recheck.log`） |
| 移动端真实 PG 回放 | exit 0；21/21 PASS | `logs/mobile-v1-replay.log`、`evidence/mobile-v1-replay.json` |
| 移动端 Outbox 真实 PG 故障回滚 | exit 0；7/7 PASS | `logs/mobile-outbox-pg-failure.log`、`evidence/mobile-outbox-pg-failure.json` |
| Worker Outbox 集成 | exit 0；20/20 PASS（8 场景） | `logs/outbox-integration.log`、`evidence/outbox-integration.json`；历史失败 `evidence/outbox-integration-fatal.json` 保留 |
| DBA 只读 SQL 多 Schema 验证 | 三种 Schema 均 exit 0 | `evidence/dba-extract-*.txt` |
| 备份恢复 | exit 0；173 张表 0 差异 | `pg_dump -Fc test_hse_fix05_iso` → `pg_restore --exit-on-error` 到 `test_hse_fix05_restore` → `tools/db-compare.cjs`；`logs/backup-*.log`、`evidence/backup-recovery-compare.json`；dump 文件仅本地不公开 |
| 候选 Express 独立启动/健康检查（云端 Node22 + 8791） | HTTP 200 | `logs/cloud-candidate-smoke.log` |
| 部署/回滚脚本 | 已准备；本轮仅云端安全准备 | `deploy/deploy-candidate.sh` / `rollback-candidate.sh`；正式 service/Nginx 未执行（待审批） |
| 旧 H5 替代接口联合 | 隔离移动端 21/21；生产真机/旧 H5 切换 NOT_RUN | 见 `04_LEGACY_H5_AND_MOBILE_CUTOVER.md` |
| Docker/Compose | `NOT_RUN` | 本机/云端未启用 Docker，未修改虚拟化设置 |
| 真实微信开发者工具/真机 | `NOT_RUN` | 无真实微信测试条件 |
| 真实飞书同步 | `NOT_RUN` | 测试使用隔离 Worker mock，不写生产飞书 |

全量 Jest 退出码来自 `logs/jest-full.exit` 文件值 `0`，不是仅凭汇总行判定。
