# 缺陷修复前后对照（FIX03 → FIX04）

基线：FIX03 `004cf3224c8c3a09915d2995a32c927403a3cd29`；修复：FIX04 `304c544d41fdf8057723e3ab0966da65befb1cdf`（本地 `6721f33c...`，Tree `6e037bc48...`）。修改前后关键源码见 `source/before/`、`source/after/` 与 `source/source-code-diff.patch`。

| # | 缺陷 | FIX03 行为（修复前） | FIX04 行为（修复后） | 反例验证 |
|---|---|---|---|---|
| P0-1 | 巡检记录归属证明不足 | discovery 按本轮员工 ID 查询，再把 DB 自身 `client_request_id` 写入候选，后续校验不能证明属于本轮；员工属于本轮即可成为删除候选；巡检 Outbox 随父处理 | discovery 只从已证明 owned 员工取候选；可删必须 manifest `records.patrol` 的 `clientRequestId` + `submitterEmployeeId` 与 DB 行全等、`client_request_id` 以分隔 token 含当前 runTag、且 submitter 为 owned；不匹配写入 `preservedUncertain`，保留巡检及 Outbox；DELETE 三字段 | P0_1：历史巡检/不匹配巡检及 Outbox 保留，base 删除，exit 3 |
| P0-2 | 附件归属证明循环 | 按本轮 `uploader_user_id` 发现附件，再把 DB 查询的 `object_key` 当候选证明，存在证明循环；不校验本轮对象命名空间 | 可删必须 manifest 记录 `uploaderUserId+objectKey` 与 DB 全等、`object_key` 含精确 `/runTag/` 路径段（非子串）、uploader 为 owned；未证明保留 + manual_review；不调用对象存储删除；FK-safe 保留被引用父行 | P0_2：三反例附件保留、父 user/employee FK-safe 保留，对象存储删除 0，exit 3 |
| P0-3 | login_attempts 按手机号误删 | `DELETE FROM public.login_attempts WHERE username = ANY($1::text[])`，仅凭本轮手机号批量删除，无记录 ID/行证明；历史登录也会被删 | 插入时 RETURNING 精确字段持久化 `records.loginAttempt`；清理仅对 manifest 记录 ID 且 `username/ip_address IS NOT DISTINCT FROM/success/attempt_time::text` 全匹配才 DELETE；同手机号未记录或不匹配记录保留 + manual_review；旧清单无记录则全部保留 | P0_3：历史/不匹配/其他手机号全保留，仅有效记录删除，exit 3 |
| P0-4 | 员工/用户独立数组成员匹配 | employee 用 `phone=ANY` 与 `employee_code=ANY` 分别匹配；users 用 `username=ANY` 与 `phone=ANY` 分别匹配；跨数组成员可组合命中 | 新增 `identityPairs`（员工 phone+employeeCode；用户 username+phone+employeeId；binding 四元组）；分类要求记录字段、DB 行字段、trusted pair 三者精确一致；DELETE 带全部身份字段；旧 FIX02/FIX03 清单兼容（旧 records 推导 trusted pairs） | P0_4：跨配对 employee/user 保留，base 清理，exit 3 |
| P0-5 | 依赖表仅凭父记录归属 | outbox/version/audit 依赖父 hazard/patrol；未要求各自独立 manifest 记录；可能误删父记录下其他合法子行 | 三表均需 FIX04 独立 kind 记录（outbox/version/audit）+ 行自身字段证明 + owned 父记录；owned 父下存在未记录子行时 taint 父记录，保留父与全部子行，manual_review；DELETE 全字段复合条件 | P0_5：extra outbox 76 保留并阻止 hazard 70 及原 outbox/version/audit 删除，exit 3 |
| P1 | 并发锁忙被当作 skipped 成功 | lock busy 作为 skipped，可能被汇总为 `allOk=true` | 锁忙结果 `lockBusy=true, terminal=false, retryable=true, ok=false`；汇总 `overallStatus=lock_busy_retry_required, allOk=false, exitCode=4`；独立于 terminal skipped | 中断 Case 4c：锁忙 exit 4、recovered=0、processed=0、行保留；释放锁重跑 exit 0 |
| P1 | 目录 fsync 能力未在上层明确暴露 | 目录 fsync unsupported 只在底层；上层 write 只返回路径字符串，不体现目录项持久性能力 | `writeManifestAtomic` 返回 durability 对象（supported/synced/reason/errorCode/platform）；`recoverManifestFile`、清理子进程、E2E 清理结果均暴露 `manifestDurability`；Windows 标 unsupported 不宣称持久性；Linux 实测 synced；真实 EIO 仍 fail-closed | 单测 + Windows/Linux 探针报告 |

## 未改变的行为

- FIX03 已修复的 `manual_review` 不再误报成功、CLI 退出码 0/1/2/3、WAL pending_commit、崩溃前后恢复、损坏清单 fail-closed 等保持有效，并由 12/12 恢复测试回归验证。
- 未修改正式 HSE 业务接口/页面逻辑、数据库 DDL、飞书同步逻辑、生产配置。
