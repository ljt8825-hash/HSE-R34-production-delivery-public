# 02 WP-A Outbox 与双数据底座真实事务闭环

## 1. 原因定位

FIX02 隔离 PG API 回放中 `pg_sync_outbox` 计数为 0，根因是候选代码的隐患创建/编辑/删除/状态流转只写 `hazards`，随后异步调用 `hseEventSync.syncHazard`（内部事件尽力同步），没有写入 `pg_sync_outbox`。`syncOutboxService` 与 Worker 基础设施完整存在，但正式隐患写入路径从未调用。

事故、三违同样只写 PG 与尽力内部事件；但当前飞书 Outbox 契约的表/约束/映射不包含事故、三违，故本轮不臆造映射，不生成无效 Outbox 事件。该限制列入 P1。

## 2. 修复方案

- 创建/编辑/删除：单条 SQL 内 `WITH ... UPDATE/INSERT ... , outbox_event AS (INSERT INTO public.pg_sync_outbox ...)`，业务与 Outbox 同一语句原子成功/失败。
- 状态流转（rectify、submit-review、review、close）：沿用 `FOR UPDATE` 事务，在 `COMMIT` 前调用 `enqueueOutboxNextRevision(client, ...)`；版本号在单条 INSERT 中 `COALESCE(MAX(sync_revision),0)+1` 分配；Outbox 异常抛回并 `ROLLBACK`。
- 重复请求：状态机锁后重校验拒绝非法重复；同一聚合成功流转各生成递增 revision；Worker Search-Before-Create + 幂等键保证远端不重复建行。

## 3. 真实 PostgreSQL 17 隔离验证（20/20 断言 PASS）

环境：本机 PostgreSQL 17，独立数据目录/端口 55433/测试库 `test_hse_fix03_iso`，Express 端口 15854（显式真实 DB `testConnection`），模拟外部飞书适配器 `SimFeishu`（仅内存，不发真实网络）。

| 场景 | 结果 | 关键证据 |
|---|---|---|
| 主 API 回放（登录/权限/隐患闭环/事故登记调查整改结案/三违整改复核） | PASS | `evidence/api-replay-fix03.json`，20 检查，`allPass=true`；隐患 id=4 状态 closed；事故 id=4 已结案；三违 id=3；Outbox hazard pending=5，事故/三违 Outbox=0（设计限制） |
| A Worker 消费 5 条隐患事件 | PASS | 5 条 status=done；`external_record_map` hazard 4 `last_synced_sync_revision=5`、synced；远端仅 1 条记录 |
| B Outbox 写入失败业务回滚 | PASS | 隔离库临时触发器令 `state_change` 插入失败，API rectify 返回失败；`hazards.status` 保持 discovered；Outbox 仍仅 1 条 rev1 |
| C 重复请求幂等 | PASS | 第二次 rectify 返回失败，Outbox 不增加（仍 2 条） |
| C2 同聚合批量顺序消费 | PASS | 创建 rev1 + 整改 rev2 在单批顺序消费：done=2，map 最终 rev2，远端 1 行 |
| D 飞书失败重试与 PG 隔离 | PASS | 模拟 `updateRecord ETIMEDOUT`：事件 retry_wait attempts=1，PG 隐患状态保持 pending_review；重置 next_retry_at 后重试 done，attempts=2 |
| E 死信与管理员重放 | PASS | maxAttempts=1 失败进入 dead，PG 记录保留；`replayOutboxEvents(dryRun:false)` 重放 1 条并写 `sys_operation_log(action=outbox_replay)`；Worker 再次消费 done |
| F 并发安全领取 | PASS | 两个 Worker 实例并发 `runOnce` 领取两条新事件；全部 done 且 attempts=1；map 2 条 synced；无重复远端记录 |
| G 进程重启/租约回收 | PASS | 人工构造 15 分钟前过期 processing 租约（locked_by=dead-worker）；新 Worker 实例以 leaseMs=60000 回收并 done，`reclaim_count>=1` |
| 数据库最终快照 | PASS | Outbox done=12；external_record_map synced=6；hazards=9、accidents=4、violations=3 |

完整 JSON：`evidence/outbox-integration.json`；原始日志：`logs/outbox-integration.log`、`logs/api-replay-fix03.log`、`logs/express-iso.out.log`。

## 4. 事务一致性、幂等、重试、死信、审计、对账盘点

- PG 业务写入与 Outbox：隐患路径同一事务/同一语句；隐患由非事务 `pool.query` 写路径改为原子 CTE 或事务内写入。
- Outbox 失败业务回滚：已用真实 PG 故障注入验证。
- 幂等：API 状态机锁后重校验；Worker 幂等键 Search-Before-Create；map 唯一约束；同一聚合事件顺序消费。
- 重试/死信/重放：Worker 递增 attempts、retry_wait 退避、超过 maxAttempts 进入 dead、管理员 `dryRun:false` 重放并审计。
- 并发领取：`FOR UPDATE SKIP LOCKED` + 预领取 + 聚合 advisory lock + 租约心跳/回收。
- 飞书失败隔离：模拟失败不改变 PG 业务数据，事件进入 retry_wait/dead。
- 重启恢复：过期租约由新 Worker 回收；Express 重启后数据与 Outbox/map 状态持久（见 03）。
- 审计：隐患流转写 `sys_operation_log`；死信/重放写审计；未发现绕过 Express 直接写飞书的新 HSE 代码路径（旧 H5 除外，见 07）。

## 5. 未覆盖/限制（如实标记）

- 真实飞书网络调用：NOT_RUN（使用内存模拟适配器）。
- 事故/三违飞书 Outbox：未定义契约，NOT_RUN / P1。
- 附件 Outbox：本轮未将旧附件上传事务加入 Outbox（P2，需确认附件同步表映射）。