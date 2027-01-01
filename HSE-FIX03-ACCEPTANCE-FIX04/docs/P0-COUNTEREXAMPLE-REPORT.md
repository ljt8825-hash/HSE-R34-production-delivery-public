# P0 反例测试报告（四类 P0 + 依赖行 + 旧清单兼容）

测试命令：

```
cd F:\hse-preproduction-fix03\worktrees\code-fix04\server
node scripts\fix04-ownership-proof-tests.cjs --report F:\hse-preproduction-fix03\evidence\fix04-ownership-proof.json --tmp F:\hse-preproduction-fix03\tmp\fix04-ownership
```

- 实际退出码：`0`（`logs/fix04-ownership-proof.exit.txt`）
- 原始日志：`logs/fix04-ownership-proof.log`
- 机器报告：`evidence/fix04-ownership-proof.json`
- 环境：Windows 11 / Node `v22.23.2` / 隔离库 `test_hse_fix03_safety`（`127.0.0.1:55433`，非生产）
- 结果：`allPass=true`，**6/6 PASS**；6 个场景 CLI 均 `exitCode=3`、`overallStatus=manual_review_required`、`allOk=false`、`manualReviewRequired=1`。

## 场景 1：P0-1 巡检记录归属反例

- runTag：`FIX03-E2E-1798795226952-a6e71d0c`
- 反例数据：本轮员工（submitter=76）名下历史巡检 ID 71（`client_request_id=FIX04-HIST-PATROL-...`，无本轮 runTag，带 Outbox 71）；manifest `client_request_id` 不匹配巡检 ID 72（`client_request_id=FIX04-OTHER-TAG-PATROL-...`）。
- 结果：`counterexamplePatrolIds=[71,72]` 全部保留；`counterexampleOutboxId=71` 保留；本轮基础巡检被删（`basePatrolDeleted=true`，`deleted.patrols=1`）；`preservedPatrol=true`；exit=3、manual_review=1。
- 判定：**PASS** — 员工属于本轮不再成为删除巡检的充分条件，巡检及其 Outbox 进入人工复核。

## 场景 2：P0-2 附件归属反例

- runTag：`FIX03-E2E-1798795228734-ddf4b75c`
- 反例数据（同本轮 uploader=72）：ID 74 `hse/test/FIX04-OTHER-RUN-86611dda4a/x.png`（非本轮 key）；ID 75 `hse/test/FIX04-OTHER-FIX03-E2E-1798795228734-ddf4b75c-X/...png`（包含 runTag 子串但非 `/runTag/` 路径段）；ID 76 manifest uploader 证明不匹配的 key `hse/test/<runTag>/...png`（DB 行实际 uploader/记录不匹配）。
- 结果：`counterexampleAttachmentIds=[74,75,76]` 全部保留；保留了附件后，仍外键引用本轮 user 72 / employee 77 的父行被 FK-safe 一并保留并加入 `preservedUncertain`（`deleted.users=0, deleted.employees=0`）；本轮基础附件被删（`baseAttachmentDeleted=true`，`deleted.attachments=1`）；`objectStorageDeleteOperations=0`；exit=3、manual_review=1。
- 判定：**PASS** — object_key 必须具有精确本轮命名空间；不删除不属于本轮的对象存储文件；FK 冲突未导致整事务失败或误删父行。

## 场景 3：P0-3 login_attempts 反例

- runTag：`FIX03-E2E-1798795230378-853359b9`；本轮手机号 `13923037830`。
- 反例数据：同手机号历史未记录登录 ID 73（IP `10.9.9.1`）；manifest 证明 IP 不匹配登录 ID 74（DB 实际 `10.9.9.2`，记录 IP 不同）；其他手机号登录 ID 75。
- 结果：`historicalLoginIds=[73,74]` 与 `otherPhoneLoginId=75` 全部保留；仅本轮 manifest 中证明完全匹配的登录记录被删（`baseRecordedLoginDeleted=true`，`deleted.loginAttempts=1`）；`historicalPreserved=true`、`otherPhoneUntouched=true`；exit=3、manual_review=1。
- 判定：**PASS** — 已无按手机号批量删除路径，仅精确 ID + 行字段证明可删。

## 场景 4：P0-4 跨身份配对反例

- runTag：`FIX03-E2E-1798795231955-c5abd976`
- 反例数据：跨配对 employee ID 80：run phone `13923195571` + 非配对 `employee_code=CROSS-CODE-...`；跨配对 user ID 75：`username=13923195571`、`phone=13923195571`、`employee_id=80`（非配对）。
- 结果：`preservedEmp=true`（ID 80）、`preservedUser=true`（ID 75）；跨配对记录保留并进入 manual_review；正常 base employee/user 被清（`deleted.employees=1, deleted.users=1`）；exit=3、manual_review=1。
- 判定：**PASS** — 独立数组成员匹配已改为精确 phone+employee_code / username+phone+employee_id 配对。

## 场景 5（P0-5 审计延伸）：未记录依赖行阻止父记录删除

- runTag：`FIX03-E2E-1798795233253-d7e967c0`
- 反例数据：给 owned hazard ID 70 插入未记录的 extra outbox ID 76（`sync_revision=99`）。
- 结果：extra outbox 76 保留；hazard 70 保留；其原 outbox 75、version 70、audit 72 全部保留（`deleted.outbox=0, deleted.versions=0, deleted.hazardAudit=0, deleted.hazards=0`）；无关 owned patrol/attachment 等正常清理（`deleted.patrols=1, deleted.attachments=1, deleted.bindings=1, deleted.loginAttempts=1, deleted.users=1, deleted.employees=1`）；`extraOutboxId=76`；exit=3、manual_review=1。
- 判定：**PASS** — 子表独立证明 + taint 父记录生效，不因父记录归属而误删其他合法子记录。

## 场景 6：旧 FIX03（1.1.0）清单 fail-closed 兼容

- runTag：`FIX03-E2E-1798795234815-48f423ca`
- 数据：将 manifest 降级为 `HSE-FIX03-ACCEPTANCE-FIX03-RUN-MANIFEST-1.1.0`（删除 `identityPairs` 与 FIX04 新增 kind records：loginAttempt/outbox/version/audit）。
- 结果：旧 login ID 78、outbox 77、version 71、hazard 71、audit 73 全部保留；`inputErrors=0`、不崩溃；exit=3、manual_review=1；`legacyPreserved=true`。
- 判定：**PASS** — 旧清单可读、不失去安全恢复能力，无法由旧清单充分证明的 FIX04 新证明维度数据 fail-closed 保留人工复核。
