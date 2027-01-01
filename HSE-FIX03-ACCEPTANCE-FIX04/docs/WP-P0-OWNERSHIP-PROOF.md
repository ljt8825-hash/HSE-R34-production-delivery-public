# WP-P0：自动恢复数据归属证明加固

核心文件：`server/scripts/lib/fix03-run-manifest.cjs`。所有自动删除只在同一事务内执行：先按候选范围发现（broad discovery），再逐行按「记录 ID + 记录自身本轮归属字段 + manifest 中本轮精确证明 + 数据库当前行二次核验」分类；无法证明的行写入 `preservedUncertain`，任务进入 `manual_review`，整体 `allOk=false`、CLI exit 3。

## P0-1 巡检记录（grid_inspection_records）

- 发现条件：仅从已证明归属本轮员工（`owned.employee`）的 `submitter_employee_id` 取候选；候选命中 round 员工本身不等于可删。
- 可删证明（全部满足）：
  1. manifest `records.patrol` 记录 `{id, clientRequestId, submitterEmployeeId}`；
  2. `clientRequestId` 非空，且 `client_request_id` 的**完整分隔段**包含当前 `runTag`（`hasDelimitedToken`，不使用子串匹配）；
  3. DB 行 `client_request_id === rec.clientRequestId` 且 `submitter_employee_id === rec.submitterEmployeeId`；
  4. `submitter_employee_id` 属于已证明本轮 `owned.employee`。
- DELETE：`WHERE id=$1 AND client_request_id=$2 AND submitter_employee_id=$3`。
- 未证明：保留巡检记录，且不发现/不删除其 Outbox（Outbox 仅按 manifest 独立记录与父巡检已证明规则分类）；进入 `preservedUncertain` 与 `manual_review`。
- 反例结果（`P0_1_patrol_ownership_counterexamples`）：本轮员工名下的历史巡检（无本轮 runTag，ID 71）、manifest `client_request_id` 不匹配巡检（ID 72）均保留，其 Outbox 保留；本轮基础巡检被删除；exit=3、manualReviewRequired=1。

## P0-2 附件（biz_attachments）

- 发现条件：仅从已证明本轮 `owned.user` 的 `uploader_user_id` 取候选；上传用户属于本轮不等于附件可删。
- 可删证明（全部满足）：
  1. manifest `records.attachment` 记录 `{id, uploaderUserId, objectKey}`；
  2. `object_key` 具有精确路径段 `/runTag/`（`hasRunTagPathSegment`，`FIX04-OTHER-<runTag>-X` 这类包含子串或相似段不匹配）；
  3. DB 行 `uploader_user_id` 与 `object_key` 均等于记录；
  4. `uploader_user_id` 属于已证明本轮 `owned.user`。
- DELETE：`WHERE id=$1 AND uploader_user_id=$2 AND object_key=$3`。
- **代码不调用对象存储删除接口**；报告记录 `objectStorageDeleteOperations=0`，不删除任何不属于本轮的对象存储文件。
- 未证明附件保留；若保留附件仍外键引用已证明本轮 user/employee，执行 FK-safe preservation：一并保留被引用父行并加入 `preservedUncertain`，避免整事务 FK 失败或误删被引用父行进入 `manual_review`。
- 反例结果（`P0_2_attachment_ownership_counterexamples`）：同本轮用户下非本轮 key（74）、包含 runTag 子串但非精确路径段 key（75）、manifest uploader 不匹配 key（76）全部保留；用户与员工因 FK 引用也保留；本轮基础附件被删；exit=3、manual_review=1。

## P0-3 login_attempts

- 查明表字段（来自代码与测试库实际查询）：主键 `id`；本轮证明使用 `username`、`ip_address`、`success`、`attempt_time::text`。该表无本轮 runTag 字段，因此采用「精确记录 ID + 行自身字段证明」。
- 插入时测试/清理子进程 `RETURNING` 本轮创建的登录记录精确字段并 `addRecord` 到 manifest `records.loginAttempt`；E2E 正常路径与 finally 均捕获本轮手机号下创建的登录记录。
- 清理规则：
  - 删除旧 `DELETE ... WHERE username = ANY($1::text[])` 手机号批量删除；
  - 仅对 manifest `records.loginAttempt` 中明确记录的 ID，且 DB 行 `username`、`ip_address IS NOT DISTINCT FROM`、`success`、`attempt_time::text` 全部匹配后才 DELETE；
  - 本轮手机号下发现的**未记录 login_attempts**一律保留并入 `preservedUncertain`，进入 `manual_review`；
  - 其他手机号记录不进入候选。
- DELETE：`WHERE id=$1 AND username=$2 AND ip_address IS NOT DISTINCT FROM $3 AND success=$4 AND attempt_time::text=$5`。
- 兼容性：FIX02（1.0.0）与 FIX03（1.1.0）旧清单可读；旧清单无 `records.loginAttempt`，旧手机号下登录记录全部保留并 `manual_review`，不会崩溃、不会按手机号删除。
- 反例结果（`P0_3_login_attempt_counterexamples`）：同本轮手机号历史未记录记录（73）、manifest IP 证明不匹配记录（74）、其他手机号记录（75）均保留；仅本轮 manifest 有效记录被删；exit=3、manual_review=1。

## P0-4 员工和用户精确身份配对

- manifest schema 1.2.0 新增必填 `identityPairs`：
  - `employees: [{phone, employeeCode}]`（由 `createManifest` 按 `phones[i] + employeeCodes[i]` 平行配对，并在 `addRecord` 时追加）；
  - `users: [{username, phone, employeeId}]`；
  - `bindings: [{appid, openid, userId, employeeId}]`。
- 旧 schema：`identityPairs` 可选；旧清单若缺失，则从旧 `records.employee/user/binding` 推导 trusted pairs，不要求旧清单重写。
- discovery 仍可宽范围（`phone=ANY OR employee_code=ANY`、`username/phone/employee_id` 任一匹配），但分类严格为：
  - employee：`rec.phone+rec.employeeCode` 与 DB 行 `phone+employee_code` 精确相等，且该 pair 存在于 `identityPairs.employees`；DELETE 同时带 `id + phone + employee_code`。
  - user：`rec.username+rec.phone+rec.employeeId` 与 DB 行 `username+phone+employee_id` 精确相等，且 triple 在 `identityPairs.users`；DELETE 同时带 `id + username + phone + employee_id`。
  - binding：`appid+openid+user_id+employee_id` 精确相等且在 `identityPairs.bindings`，且 `user_id`、`employee_id` 均为已证明本轮 owned；DELETE 带全部五字段。
- 跨身份组合不匹配进入 `manual_review`，不自动清理。
- 反例结果（`P0_4_cross_identity_pairing_counterexamples`）：本轮 phone 与非配对 code 跨配 employee（80）、本轮 phone 用户与非配对 employee_id 跨配 user（75）均保留；正常 base employee/user 被清；exit=3、manual_review=1。

## P0-5 其他关联表

对 `pg_sync_outbox`、`hazard_versions`、`sys_operation_log`：

- 不再仅凭父 hazard/patrol 已证明就推断子行可删；三者各自必须作为独立 manifest 记录存在（`outbox` / `version` / `audit`），且带行自身字段 proof 与已证明父记录。
- 在 owned hazard/patrol 下若发现**未记录**的子行（outbox/version/audit），将该父记录标记 tainted：保留未记录子行、保留父记录、保留该父记录下原已记录子行，全部入 `preservedUncertain` / `manual_review`。
- 反例结果（`P0_5_unrecorded_dependent_row_blocks_parent_delete`）：给 owned hazard 插入未记录 extra outbox（sync_revision=99），extra outbox、hazard、原 outbox/version/audit 全部保留；其他无关 owned patrol/attachment 等正常清理；exit=3、manual_review=1。

## 全量关联表结论

逐表审计见 `AUTO-DELETE-PATH-AUDIT.md`。未证明归属的数据全部保留并 `manual_review`；不存在仅凭手机号、上传用户、提交员工或父记录归属的自动删除路径。
