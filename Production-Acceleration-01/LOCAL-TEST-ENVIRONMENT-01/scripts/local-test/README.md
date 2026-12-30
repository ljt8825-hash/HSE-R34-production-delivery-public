# HSE 本机隔离测试脚本（Windows PowerShell 7）

- 默认根目录 `F:\hse-local-test`，候选工作树 `F:\hse-production-acceleration-01\worktrees\candidate`，隔离 PG 端口 `55436`、测试库 `test_hse_local_01`、后端端口 `15872`。
- 可使用环境变量覆盖：`HSE_LOCAL_TEST_ROOT`、`HSE_CANDIDATE_WORKTREE`、`HSE_PG_BIN`；脚本硬性拒绝默认 5432 端口和非 `test_*` 数据库。

| 脚本 | 用途 |
| --- | --- |
| `01-bootstrap-postgres.ps1` | 首次初始化隔离 PG（已有 pgdata 则拒绝覆盖） |
| `02-bootstrap-schema.ps1` | 用候选仓库 SQL + 本机兼容 shim 建 schema 并记录迁移台账 |
| `03-start-backend.ps1` | 启动 Express 后端并等待 `/api/health` 200 |
| `04-start-worker.ps1` | 启动真实 Worker 进程（本地文件型飞书桩，零外网） |
| `05-run-tests.ps1` | Jest 全量 + 定向 PG 集成 + Worker PG 运行时专项 + 前端构建 |
| `06-verify-worker.ps1` | Worker 健康检查与 Outbox/映射证据查询 |
| `07-db-outage-recovery.ps1` | 停止/恢复隔离 PG，验证 Worker 存活与自动恢复 |
| `99-stop-apps.ps1` | 停止 pid 文件记录的本机后端/Worker |

注意：`sql/local-bootstrap-shims.sql` 仅用于本机隔离测试补齐仓库缺失/漂移的基础结构（`employee.department`、`sys_operation_log`、`hse_org_unit`、`employee_assignment`），不代表正式生产 schema，也不得直接用于生产库。
