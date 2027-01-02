# DB-CLEANUP — 隔离测试数据库与进程清理记录

- **任务**：`HSE-PC-FRONTEND-COMPLETION-01`
- **环境**：本机隔离 PostgreSQL `127.0.0.1:55437`，本轮新建测试库 `test_pcfe_01`（从官方 bootstrap 模板 `test_recheck_d_fresh` 克隆）；生产库未连接。
- **测试库规模（DROP 前实测）**：201 张基表、13 个视图、11 条正式迁移账本（001、005–014）。

## 1. 测试数据清理过程

1. 各 worker 完成模块测试后按 RUN_ID 前缀清理：`PCFEA_20270102`、`PCFEB_20270102`、`PCFEC_20270102`；A/B 报告其目标业务表活动前缀行均为 0（B 最终 `training_plans=0、training_records=0、assessment_records=0、certificates=0、emergency_plans=0、emergency_materials=0、department=1、position=22、employee=5、users=10、roles=3`）。
2. 因本轮写入还会产生软删除业务行、版本快照（`accident_versions`、`risk_versions`）、事件链（`hse_events`）、登录尝试（`login_attempts`）、操作审计（`sys_operation_log`）、测试管理员/登录流水，且部分软删行不能通过业务删除移除，故对全库文本列执行前缀扫描：`scripts/find-residual.cjs` → `evidence/test-data-residual.json`。
3. **DROP 前全库前缀扫描结果**：204 条命中，分布在 `accident_versions`(2)、`hse_event_chain_view`(14)、`hse_events`(7)、`login_attempts`(71)、`regulations`(1 软删行相关 7 列)、`risk_sources`(1 软删行相关 3 列)、`risk_versions`(1)、`sys_operation_log`(98)、`users`(1 测试管理员)。→ 说明仅按业务表“活动行=0”不足以称为全库无残留，必须清理整个本轮新建隔离库。
4. **最终清理**：停止本轮启动的 Express（5800）与 Vite（5299）进程后，对隔离库执行 `DROP DATABASE test_pcfe_01 WITH (FORCE);`（仅本轮新建测试库，未触碰模板库与任何其他库）。
5. **清理验证（DROP 后）**：`test_pcfe_01_exists=false`；模板库 `test_recheck_d_fresh_exists=true`（未改动）。
6. 停止服务后，5800/5299 无监听；`working/services.json` 保留原启动 PID/时间；测试脚本与日志保留于 `working/`、`logs/`。

## 2. 未清理/保留项说明

- 业务仓库固定基线 worktree 未写入任何源码变更（详见 `FINAL-REPORT.md` 基线核验与 `git status` 证据）。
- `logs/express-5800.err.log`、`logs/express-5800.out.log`、`logs/vite-5299d.*.log` 仅为本机日志，保留作证据；不含生产凭据（JWT/数据库密码为本地合成占位）。
- 隔离库已整体 DROP，本轮测试数据在数据库层面无任何残留。

## 3. 证据文件

- `evidence/test-data-residual.json`（DROP 前残留扫描）
- `scripts/find-residual.cjs`、`scripts/seed-pcfe-admin.cjs`
- `logs/`、`working/e2e-{a,b,c}/db/`（各 worker 基线/清理后计数）
