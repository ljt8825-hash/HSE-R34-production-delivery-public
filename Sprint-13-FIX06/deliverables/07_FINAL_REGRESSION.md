# 07 最终回归与测试证据

所有测试均在本机 Windows 11（Node.js v22.23.2）或隔离 PostgreSQL 17.10（`127.0.0.1:55433`，无生产连接）执行；原始日志与退出码保存在 `logs/`。

| 项目 | 命令/脚本 | 数据库/环境 | 结果 | 原始证据 |
|---|---|---|---|---|
| FIX05 基线核验 | `git rev-parse` / `gh api` | 本地裸仓库 + GitHub API | PASS：FIX05 HEAD/Tree 匹配；main `dfb6...`；PR #7 OPEN | `01_BASELINE_AND_CHANGES.md`、`evidence/actions/ref-*.json` |
| 全量 Jest | `node node_modules/jest/bin/jest.js --runInBand --ci --forceExit` | 本地 Node 22.23.2 | PASS：168 suites / 2787 tests，exit 0 | `logs/jest-full.log`、`logs/jest-full.exit` |
| focused Jest | 两个受影响单测文件 | 同上 | PASS：2 suites / 22 tests，exit 0 | `logs/jest-focused.log`、`logs/jest-focused.exit` |
| Vben 构建 | `npm run build:naive` | 同上 | PASS：11/11 tasks，exit 0 | `logs/vben-build.log`、`logs/vben-build.exit` |
| 真实 PG 并发专项 | `node tools/mobile-concurrency-pg.cjs ...` | 隔离 PG `test_hse_fix06_iso` | PASS：11/11，exit 0 | `evidence/concurrency-pg.json`、`logs/mobile-concurrency-pg.log`、`.exit` |
| 真实 PG + Express API 回放 | `node tools/mobile-v1-replay.cjs` | 隔离 PG `test_hse_fix06_http`，Express `127.0.0.1:15875` | PASS：21/21，exit 0 | `evidence/mobile-v1-replay.json`、`logs/mobile-v1-replay.log`、`.exit` |
| Outbox 失败回滚 HTTP | `node tools/mobile-outbox-pg-failure.cjs` | 同上 | PASS：7/7，exit 0 | `evidence/mobile-outbox-pg-failure.json`、`logs/mobile-outbox-pg-failure.log`、`.exit` |
| 备份恢复验证 | `pg_dump -Fc` → `pg_restore` → `db-compare.cjs` | `test_hse_fix06_http` → `test_hse_fix06_restore` | PASS：173 表，0 差异，exit 0 | `evidence/backup-restore-compare.json`、`logs/backup-*.log` |
| DBA 只读 SQL 多 Schema | `psql -f tools/dba-readonly-extract.sql` ×3 | 完整/部分缺失权限不足/基础空库 | PASS：exit 0 ×3；状态区分 MISSING/EMPTY/NONEMPTY/QUERY_FAILED | `evidence/dba-extract-*.txt`、`logs/dba-*.exit` |
| Node 22 候选启动 | 云端隔离 release `fix06-fd516a5`，`npm ci --omit=dev`、`node --check app.js`、`/api/health` | 腾讯云 `/opt/hse-node22/bin/node` v22.23.2，非生产临时环境 | PASS：健康检查 HTTP 200，exit 0；未连接/迁移生产库；旧服务保持 active | `logs/cloud-candidate-smoke-fix06.log` |
| 部署/回滚演练 | 云端隔离启动+停止并核对端口/服务；`deploy-candidate.sh`/`rollback-candidate.sh` PLAN_ONLY | 同上 | PASS（隔离烟测与停止回退）；正式 systemd/Nginx 未安装，NOT_RUN | `logs/cloud-candidate-smoke-fix06.log` |
| GitHub Actions 原始调查 | `gh api actions/runs/{52725205316,52725207051,52725203332}`、jobs、logs、check-runs | GitHub API | FIX05 三个 run 为 workflow 加载失败、无 job/step；FIX06 重跑受 token `workflow` scope 阻断 | `evidence/actions/*` |
| workflow 静态验证 | actionlint v1.7.7 全 workflow | 本地 | PASS：exit 0 | `logs/actionlint.log` |

## 说明

- 本机隔离 PostgreSQL 测试库均以 `test_hse_fix06_*` 命名；未连接腾讯云生产数据库，未执行生产迁移、DDL/DML。
- 早期一次全量 Jest 因 `server/db/audit/t3-schema-compat-audit.json` 行号未更新出现 2 suites/3 tests 失败（`wps-reverse-write-hard-ban.unit.test.js` 与 `r04-t3-schema-compat-audit.unit.test.js`，差异均为 `mobileV1OpsService.js` line 356→366 等静态审计行号）；已通过官方脚本 `server/scripts/audit-t3-schema-compat.cjs --out ...` 重新生成审计 JSON，之后 focused recheck 与全量 Jest 均 exit 0。需如实说明：首次失败运行与最终成功运行使用了相同日志文件名 `jest-full.log`，首次原始日志被后续成功运行覆盖；首次失败事实、失败套件名与差异类型已记录在 `logs/jest-full-initial-failure-note.md`，未隐瞒该过程偏差，最终验证以最后一次 exit 0 日志与退出码为准。
- `FIX03/FIX04/FIX05` 已通过证据仅作为背景参考；整合后代码已重新执行上述必要回归，不直接继承旧分支通过状态。
