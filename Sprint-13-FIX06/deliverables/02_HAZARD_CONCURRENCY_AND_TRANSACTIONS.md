# 02 隐患状态机并发一致性与事务/Outbox 闭环

## 1. 修复实现

文件：`server/services/mobileV1OpsService.js`

- `submitHazard`：输入格式校验后，在 `withPgTransaction` 内完成权限上下文、`client_request_id` 幂等预查、员工信息查询、`INSERT hazard`、审计/版本写入、Outbox 入队，并在事务内回查完整记录返回；事务外仅保留捕获 `23505` 后回读已存在记录的幂等处理。
- `assignHazard`：事务内完成权限上下文、解析被指派人、`SELECT * FROM public.hazards WHERE id=$1 AND is_deleted=false FOR UPDATE`、状态校验、条件 `UPDATE` 并校验 `rowCount===1`、写 `sys_operation_log` 与 `hazard_versions`、写 `mobile_assign` Outbox。
- `rectifyHazard`：事务内加行锁，校验当前操作人即被指派员工（`assigned_to_employee_id === actor.employeeId`）、状态可整改、整改照片 token 非空；条件更新并校验影响行数；同事务写审计/版本/Outbox。
- `reviewHazard`：事务内加行锁，重新校验权限与 `pending_review` 状态；通过写入 `closed`，退回写入 `processing`，条件更新校验影响行数；同事务写审计/版本与 Outbox。
- `ASSIGNABLE_CANONICAL` 仅保留 `DISCOVERED`，避免对已指派/整改中/待复核记录重复指派造成状态覆盖。
- 事务不可用继续由 `withPgTransaction` 抛出 `DB_TRANSACTION_REQUIRED`（503），fail-closed，不降级为无 Outbox 写入。
- 新增事务期间 `client.on('error')` 临时监听：数据库连接中断时捕获 Client 错误并在 `finally` 使用 `client.release(clientError)` 销毁坏连接，避免 pg 检出连接移除 idle listener 后出现进程级 unhandled error；正常事务仍普通 `release()`。

## 2. 真实 PostgreSQL 并发专项

脚本：`tools/mobile-concurrency-pg.cjs`
数据库：隔离 PostgreSQL 17.10，`127.0.0.1:55433`，`test_hse_fix06_iso`（克隆自 FIX05 隔离测试库，非生产）
证据：`evidence/concurrency-pg.json`
原始日志/退出码：`logs/mobile-concurrency-pg.log` / `.exit`（exit 0）

结果：**11/11 PASS**

| 编号 | 场景 | 核验点 |
|---|---|---|
| A1 | 两名管理员同时复核同一隐患 | 1 成功 + 1 `INVALID_STATE(409)`；最终 `closed`；Outbox/审计/版本各仅 +1 |
| A2 | 两名管理员同时指派同一隐患给不同员工 | 1 成功 + 1 `409`；最终被指派人与成功方一致；侧效应各 +1 |
| A3 | 整改与复核并发竞争 | 整改成功；复核若先见 `processing` 则 409，若后见 `pending_review` 则可成功；最终状态与侧效应数量严格对应 |
| A4 | 同一 `client_request_id` 重复提交 | 同一隐患 ID；`idempotent` 一个 false 一个 true；业务行/Outbox/审计/版本均仅 1 条 |
| A5 | 已关闭隐患再次 assign/rectify/review | 全部 `409`；状态与所有计数不变 |
| A6 | 无权限人员并发 review/assign/rectify | 403/409 拒绝；无业务、Outbox、审计写入 |
| A7 | Outbox 写入失败（测试触发器真实抛错） | 事务整体回滚，隐患保持 `discovered`，Outbox/审计/版本均为 0；移除故障后重试成功且三类记录各 +1 |
| A8 | COMMIT 提交失败（DEFERRABLE 约束触发器在提交时抛错） | 业务更新、Outbox、审计、版本全部回滚；重试成功 |
| A9 | 数据库连接中断（trigger 阻塞 + `pg_terminate_backend`） | 操作以连接错误拒绝、无进程级 unhandled error；隐患和三类记录全部回滚 |
| A10 | 旧状态重放 / 状态迁移冲突 | `pending_review` 重放 assign/rectify 均 409；关闭后重放 review 409；仅一次有效迁移 |
| A11 | 复核退回后旧 pass 重放 | 退回后状态 `processing`，旧 pass 409，无额外侧效应 |

## 3. HTTP / Outbox / 回归

- 真实 PG + Express 移动端回放：`tools/mobile-v1-replay.cjs`，`evidence/mobile-v1-replay.json`，**21/21 PASS**（健康、401、身份/组织/名单/隐患待办/巡查/汇总/收件箱、培训列表、附件上传/取 URL、隐患 submit→assign→rectify→review 全闭环、Outbox 版本链 1..4、最终 `closed`）。日志 `logs/mobile-v1-replay.log`，exit 0。
- Outbox 失败 HTTP 回滚：`tools/mobile-outbox-pg-failure.cjs`，`evidence/mobile-outbox-pg-failure.json`，**7/7 PASS**（Outbox 失败 HTTP 500 且业务行/Outbox 零残留、移除故障重试成功、重复提交幂等 only rev1）。日志 `logs/mobile-outbox-pg-failure.log`，exit 0。
- 旧单测适配后 focused Jest：2 suites / 22 tests PASS，exit 0（`logs/jest-focused.log`）。
- 全量 Jest：168/168 suites、2787/2787 tests PASS，exit 0（`logs/jest-full.log` / `.exit`）。

## 4. 备份恢复验证

- `pg_dump -Fc test_hse_fix06_http` 备份至私有目录（不公开数据文件）。
- 恢复至新库 `test_hse_fix06_restore`，`tools/db-compare.cjs` 对比：`tableCount=173`、`diffCount=0`（`evidence/backup-restore-compare.json`，日志 `logs/backup-dump.log` / `backup-restore.log` / `backup-compare.log`，退出码均为 0）。
