# WP-F Worker + 真实 PostgreSQL + 本地 HTTP 模拟飞书端到端

环境：隔离 PostgreSQL 17.10（127.0.0.1:55432，`test_hse_fix02_outbox`） + 本地 Node HTTP mock server（127.0.0.1 随机端口）；不连接真实飞书、不访问外网、不使用生产 Token/AppID。测试 app/table 使用非生产占位 `app_local_fix02_mock` / `tbl_local_fix02_mock`，envMode=`test`。

脚本：`server/scripts/fix02-outbox-http-e2e.cjs`（可复现，传入 `--report` 输出 JSON）。结果：**16/16 PASS，exit 0**。

## 覆盖与结果
| 验证点 | 结果 |
| --- | --- |
| PG 业务事务提交后 hazard 与 outbox 同时可见 | PASS（1/1） |
| Worker 通过 HTTP search/create 同步成功，outbox=done、map=synced+feishu_record_id | PASS（attempts=1，remote create=1） |
| 同一 outbox 重复消费不再创建远端记录 | PASS（skipped_duplicate，remote 仍 1，create 仍 1） |
| 飞书 HTTP 500 时 PG 业务写入已提交且不回滚 | PASS（hazard/outbox 均 1） |
| 500 退避重试 attempts=1、next_retry_at 未来 | PASS（backoff 约 100ms） |
| HTTP 超时 attempts=2、退避增大 | PASS（backoff 约 200ms） |
| 连接重置达到 maxAttempts=3 → dead | PASS（`超过最大自动尝试次数(3)`） |
| 死信审计写入 `sys_operation_log(outbox_dead)` | PASS（1 条） |
| 修复 mock 后人工重放，审计 `outbox_replay` 并成功同步 | PASS（replay=1，audit=1，outbox=done） |
| Worker 崩溃重启回收过期 processing 租约并完成 | PASS（reclaim_count=1，attempts=2，远端记录 3） |
| 如果 outbox 插入失败，同事务业务插入回滚 | PASS（异常抛出，hazard 剩余 0） |
| 最终行数对账：hazards=3、outbox done=3、map synced=3、distinct remote=3、mock create=3 | PASS |
| HTTP 请求日志：search=3、create=3、update=0、http500=1、timeout=1、reset=1，共 9 请求 | PASS |

结论：PostgreSQL 为正式业务数据源；飞书为异步展示副本，飞书失败不阻塞也不回滚已提交 PG 业务数据；重试/死信/重放/崩溃恢复均有审计与行数对账。

原始证据：`logs/wp-f-outbox-db-migrate.log`、`logs/wp-f-outbox-http-e2e.log`、`evidence/wp-f-outbox-http-e2e-report.json`（含逐步 checks、HTTP 请求列表、对账数据）。
