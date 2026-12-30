# 05 移动端 Outbox 事务与事故/三违后续

## 移动端 Outbox 事务（已修复并验证）

代码：`server/services/mobileV1OpsService.js`

- `withPgTransaction(db, fn)` 在 `db` 无 `connect()` 或连接客户端不具备 `query/release` 时抛出 `DB_TRANSACTION_REQUIRED`，不静默退回只写业务表。
- `submitHazard`、`assignHazard`、`rectifyHazard`、`reviewHazard` 全部在真实事务内完成业务表写入与 Outbox 入队；Outbox 入队失败触发 `ROLLBACK`。
- 唯一冲突 `23505` 在事务回滚后查询已有 `client_request_id`，返回 `idempotent:true`，不产生重复 Outbox。
- 其他 server 服务中可选 `connect` 路径检索：仅上传静态鉴权只读引用与附件 GC 能力判断，不是业务写降级。

## 验证证据

- 单元测试：`server/__tests__/fix05-mobile-outbox-fail-closed.unit.test.js`；FIX05 相关 2 suite / 22 tests PASS（`logs/jest-fix05-focused.log` exit 0）。
- 真实隔离 PG：`logs/mobile-v1-replay.log` exit 0，21/21 PASS；`logs/mobile-outbox-pg-failure.log` exit 0，7/7 PASS（临时 trigger 强制 Outbox 失败，验证 HTTP 500、hazards 0 行、Outbox 0 行，去掉 trigger 重试 200 且重复提交 idempotent）。
- Worker Outbox 集成：`logs/outbox-integration.log` exit 0，20/20 PASS；覆盖 A 消费主流程、B Outbox 失败回滚、C 幂等、C2 同聚合批量、D 飞书失败重试、E 死信重放、F 并发认领、G 重启恢复。历史失败证据保留在 `evidence/outbox-integration-fatal.json`（前次测试调用未显式传 `FIX03_BASE` 指向错误端口，非候选代码缺陷；修正测试环境后 20/20 通过）。

## 事故、三违 Outbox 后续契约

- 本轮保持事故、三违以 PG 正式表存储为权威，不新增飞书表映射，不改变业务字段映射。
- 候选 Worker 现有 Outbox 消费框架基于 `aggregate_type`、`aggregate_id`、`sync_revision`、`event_type`、`payload`、状态与重试字段，可扩展事故/三违事件类型；在缺少真实飞书事故/三违字段契约前，不盲目写入 `external_record_map` 或错误映射业务字段。
- 事故/三违同步失败不得影响 PG 正式业务：后续扩展需沿用事务内业务写入 + Outbox 入队、Worker 异步重试/死信、失败不回滚已提交业务数据的约定。
- 状态：事故/三违飞书同步 `P1_DEFERRED`；PG 正式存储与审计已保留。
