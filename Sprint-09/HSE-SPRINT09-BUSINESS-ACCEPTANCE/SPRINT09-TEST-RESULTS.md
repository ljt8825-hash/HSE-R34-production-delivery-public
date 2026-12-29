# SPRINT09-TEST-RESULTS

## 1. 测试结果汇总

| 测试项 | 结果 | 关键数据 | 证据 |
|---|---|---|---|
| 全量 Jest | PASS | 163 suites / 2750 tests，exit 0，182.08 s | `scripts/logs/jest-full-final.txt` |
| 新增端口隔离保护 | PASS | 12/12，exit 0 | `scripts/logs/jest-isolation-guard.txt` |
| 治理配置测试 | PASS | 60/60，exit 0 | `scripts/logs/jest-governance.txt` |
| T3 静态审计测试 | PASS | 22/22，exit 0 | `scripts/logs/jest-t3-audit.txt` |
| 隔离 PG 构造与连接 | PASS_WITH_GAPS | PostgreSQL 17.10 @55432；建库 39 表/559 列/183 索引；测试后已删除 | `SPRINT09-BASELINE-AND-SCHEMA-REPORT.md` |
| 隔离 Express 启动/健康 | PASS | `/api/health` 200，登录 200 `code=0`，未授权访问/拒绝生效 | `evidence/runtime-server.stdout.log` |
| 隐患列表/人员列表读 | PASS | HTTP 200 `code=0` | 运行日志 |
| 隐患创建 E2E | FAIL | 缺 `hazards.checker_id` | `evidence/runtime-server.stderr.log` |
| 事故管理读写 E2E | FAIL | 503 `SCHEMA_NOT_READY` 缺 2 表 | 运行日志 |
| 三违业务 E2E | FAIL | HTTP 200 `code=-1`，缺 `hse_assessment_rule` | 服务端错误日志 |
| 移动待办 | FAIL | 503 缺 `users.employee_id` | 服务端错误日志 |
| 角色列表 | FAIL | 500 缺 `roles.is_deleted` | 服务端错误日志 |
| 权限拒绝矩阵 | PASS_WITH_GAPS | `hse_manager` 访问 adminOnly `/api/core/users` 403；其他矩阵未跑 | 运行日志 |
| 完整业务 E2E | NOT_RUN / EXTERNAL_BLOCKED | 权威 Schema 缺失 | 本报告 |
| 010 迁移专项 | PASS（沿用） | Sprint-08 13/13 PASS；本轮未改 010 代码 | Sprint-08 证据 |
| Worker 独立运行/故障恢复 | NOT_RUN | 本轮未改 Worker，Docker/原生 Worker 未重跑 | — |
| 生产配置非法值拒绝 | PASS（沿用） | Sprint-08 定向 3 suites/42 tests PASS；本轮全量 Jest 再次覆盖 | 全量日志 |
| 回滚权限失败关闭 | PASS（沿用） | Sprint-08 FIX06 45/45、FIX07 43/43 PASS | Sprint-08 证据 |
| 核心业务流程测试 | FAIL | 被 Schema 阻断 | 本报告 |
| 关键角色/数据权限 E2E | NOT_RUN | 依赖完整 Schema 与角色种子 | — |
| PC 与后端接口联调 | NOT_RUN | 无真实前端会话/浏览器自动化 | PC 报告 |
| 小程序接入验证 | NOT_RUN | 无微信开发者工具/真机，D 盘为旧接口版本 | 小程序报告 |
| 原生 Node + 隔离 PG | PASS_WITH_GAPS | 已启动并完成部分接口；完整业务 E2E 失败/未跑 | 运行日志 |
| Docker Compose 运行态 | NOT_RUN | 本机无 Docker，Linux vm 无 Docker 运行态 | — |
| 数据库连接失败测试 | NOT_RUN | 未构造连接失败场景 | — |
| 外部接口异常测试 | NOT_RUN | 飞书/微信真实外部服务未接入 | — |
| 服务重启/连接恢复 | PASS（部分） | 本轮 Express 启停成功，Sprint-08 已验证重启恢复 | Sprint-08 + 运行日志 |

## 2. 不把环境缺失算作 PASS

- 未运行的业务、三端和 Worker 项均标记 `NOT_RUN` 或 `EXTERNAL_BLOCKED`。
- HTTP 200 不等于业务通过：`/api/violations` 返回 `code=-1` 已判 FAIL。
- 合成账号、临时库、测试占位密码均已清理；不包含真实生产数据。

## 3. 命令摘要

- 全量 Jest：`node node_modules/jest/bin/jest.js --runInBand --ci`（`server/`）。
- 端口保护单测：`node node_modules/jest/bin/jest.js --runInBand --ci __tests__/sprint09-test-db-isolation.unit.test.js`。
- 隔离服务：`NODE_ENV=development PORT=15809 DB_HOST=127.0.0.1 DB_PORT=55432 DB_USER=postgres DB_NAME=test_hse_sprint09 node app.js`。