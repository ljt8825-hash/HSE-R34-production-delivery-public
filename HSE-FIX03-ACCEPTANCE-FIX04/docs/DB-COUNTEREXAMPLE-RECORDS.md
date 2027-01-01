# 数据库反例测试前后记录

来源：`evidence/fix04-ownership-proof.json`（由 `scripts/fix04-ownership-proof-tests.cjs` 在隔离库 `test_hse_fix03_safety` 生成）。测试每场景自行创建唯一 runTag 数据并在结束时精确清理测试行；以下为报告记录的反例行「清理前存在 → 恢复后去留」。

## P0-1 巡检

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| 本轮基础巡检（owned，manifest 完整证明） | 存在 | 已删除（`deleted.patrols=1`） | `basePatrolDeleted=true` |
| 历史巡检 ID 71（本轮员工 76，`FIX04-HIST-PATROL-...`） | 存在 | **保留** | `preserved[].kind=patrol,id=71` |
| 不匹配巡检 ID 72（`FIX04-OTHER-TAG-PATROL-...`） | 存在 | **保留** | `preserved[].kind=patrol,id=72` |
| 巡检 Outbox ID 71 | 存在 | **保留** | `counterexampleOutboxId=71` |
| 本轮其他 owned 数据（employee/user/binding/hazard/attachment/outbox/version/audit/login） | 存在 | 精确清理（见 `deleted` 计数） | `deleted` |

## P0-2 附件

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| 本轮基础附件（owned） | 存在 | 已删除（`deleted.attachments=1`） | `baseAttachmentDeleted=true` |
| 附件 ID 74（`hse/test/FIX04-OTHER-RUN-86611dda4a/x.png`） | 存在 | **保留** | `preserved attachment id=74` |
| 附件 ID 75（`hse/test/FIX04-OTHER-FIX03-E2E-1798795228734-ddf4b75c-X/77a0773f1c.png`） | 存在 | **保留** | `preserved attachment id=75` |
| 附件 ID 76（DB uploader/object_key 与 manifest 证明不匹配） | 存在 | **保留** | `preserved attachment id=76` |
| 本轮 user ID 72（被保留附件外键引用） | 存在 | **保留**（FK-safe） | `preserved user id=72`，`deleted.users=0` |
| 本轮 employee ID 77（被保留 user/binding 引用） | 存在 | **保留**（FK-safe） | `preserved employee id=77`，`deleted.employees=0` |
| 对象存储删除操作 | — | 0 次 | `objectStorageDeleteOperations=0` |

## P0-3 login_attempts

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| 本轮 manifest 记录且字段完全匹配的登录记录 | 存在 | 已删除（`deleted.loginAttempts=1`） | `baseRecordedLoginDeleted=true` |
| 同手机号历史未记录登录 ID 73（`10.9.9.1`） | 存在 | **保留** | `preserved loginAttempt id=73` |
| 同手机号、manifest IP 证明不匹配登录 ID 74（DB `10.9.9.2`） | 存在 | **保留** | `preserved loginAttempt id=74` |
| 其他手机号登录 ID 75 | 存在 | **未触碰（保留）** | `otherPhoneLoginId=75`，`otherPhoneUntouched=true` |

## P0-4 员工/用户跨配对

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| 跨配对 employee ID 80（run phone + `CROSS-CODE-...`） | 存在 | **保留** | `preserved employee id=80` |
| 跨配对 user ID 75（`username=13923195571, phone=13923195571, employee_id=80`） | 存在 | **保留** | `preserved user id=75` |
| 正常 base employee/user（精确配对） | 存在 | 已删除（`deleted.employees=1, deleted.users=1`） | `baseOwnedDeleted=true` |

## P0-5 未记录依赖行

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| owned hazard ID 70 | 存在 | **保留**（tainted） | `preserved hazard id=70` |
| 未记录 extra outbox ID 76（`sync_revision=99`） | 存在（故障注入） | **保留** | `preserved outbox id=76` |
| hazard 70 原 outbox ID 75 / version ID 70 / audit ID 72 | 存在 | **全部保留** | `preserved` 列表；`deleted.outbox/versions/hazardAudit/hazards` 均为 0 |
| 无关 owned patrol/attachment/binding/login/user/employee | 存在 | 精确清理（counts 1/1/1/1/1/1） | `deleted` |

## 旧 FIX03（1.1.0）清单

| 记录 | 恢复前 | 恢复后 | 证据字段 |
|---|---|---|---|
| 旧清单下同手机号 login ID 78 | 存在 | **保留** | `preserved loginAttempt id=78` |
| 旧清单下 outbox ID 77 / version ID 71 / hazard ID 71 / audit ID 73 | 存在 | **全部保留** | `preserved`；`rowsPreserved` 全 true |

## 清理与残留

- 每个场景测试后用 `forceDeleteRunRows` 精确清理本轮创建的测试行；测试报告 `allPass=true`，未报告测试夹具清理失败。
- 自动恢复事务内 `residual` 字段在 P0-3 报告为全 0（该场景只有 login 反例被保留，其余 owned 已清）；其他场景保留行均真实存在并由 `preserved` 证据列出，属于**有意保留**而非清理失败。
