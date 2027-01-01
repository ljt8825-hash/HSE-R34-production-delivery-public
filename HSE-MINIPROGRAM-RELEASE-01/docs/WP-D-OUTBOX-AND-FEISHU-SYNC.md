# WP-D Outbox / Worker / 飞书同步验证报告

## 1. 结论与证据等级

| 层级 | 状态 | 说明 |
|---|---|---|
| PostgreSQL 业务 + Outbox 同事务 | PASS（本地真实 PG） | E2E 35/35；故障注入 Outbox 插入失败时业务回滚 |
| Worker 消费 / 幂等 / 重试 / 死信 / 重放 | PASS（本地 HTTP Mock） | `fix02-outbox-http-e2e.cjs` 16/16 PASS，exit 0 |
| 真实飞书测试租户联调 | EXTERNAL_BLOCKED | 未获授权测试飞书环境/凭证，未执行 |
| 生产飞书运行状态 | 未验证 / 不在本轮操作范围 | 未连接、未写入、未改权限 |

**严禁把本地 HTTP Mock 结果表述为真实飞书联调通过。**

## 2. 本地 Worker 验证（真实 PG + 本地 HTTP Mock 飞书）

- 数据库：`test_hse_fix03_outbox`（一次性 PG17 集群，端口 55433）；执行 000+001+005–011 迁移。
- 脚本：`server/scripts/fix02-outbox-http-e2e.cjs`；日志 `logs/fix03-outbox-http-e2e.log`；报告 `evidence/fix03-outbox-http-e2e-report.json`。
- 结果：**16/16 PASS，exit 0**。

覆盖并证明：

1. PG 业务记录与 Outbox 同事务原子写入；
2. 本地 HTTP Mock 成功同步，更新 Outbox 状态与外部映射；
3. 重复消费返回 `skipped_duplicate`（幂等）；
4. HTTP 500、超时、连接 reset 时指数退避，`attempts` 正确递增，不丢任务；
5. 达到阈值进入死信并写审计；
6. 人工重放死信并写审计；
7. 过期租约回收后任务可恢复；
8. Outbox 插入失败时业务事务整体回滚，不出现“业务成功但 Outbox 缺失”；
9. 最终对账：3 条 hazard、3 条 outbox done、3 条外部映射、3 条远程记录、共 9 次请求。

## 3. 飞书失败不影响正式业务数据

- E2E 及 Worker 故障注入证明：Worker 异步失败只更新 Outbox 重试/死信状态，PG 业务记录保持有效；业务提交在 PG+Outbox 提交成功时返回成功，不因后续飞书同步失败回滚或重复写入。
- 但飞书真实 API 的字段映射、权限、限流、附件 token 行为仍需在授权测试租户验证（`EXTERNAL_BLOCKED`）。
