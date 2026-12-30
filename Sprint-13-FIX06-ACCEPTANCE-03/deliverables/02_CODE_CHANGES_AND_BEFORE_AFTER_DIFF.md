# ACCEPTANCE-03 代码差异与修复前后说明

基线：`e8d3a7ba559744014c5bbf177b50835720be1ed4`
候选：`c0f23a1810c6e1326b097c6a7ffd2e263e110936`
完整补丁：`code-diff/FIX06-ACCEPTANCE-03.patch`
变更清单：`code-diff/NAME_STATUS.txt`
统计：`code-diff/DIFF_STAT.txt`（4 files, +560/-210）

## 1. hazardService.js 修复前后

修复前（5 个入口均有 `!isConnected()` 内存成功分支）：

- `create`：`memoryRecords.push(record); return ok(..., '创建成功(内存模式)')`
- `update`：修改 `memoryRecords[idx]` 后 `return ok(..., '更新成功(内存模式)')`
- `remove`：`record.is_deleted = true; return ok(null, '删除成功(内存模式)')`
- `uploadAttachment`：写 `memoryHazardAttachments` / `memoryHazardVersions` 后 `return ok(..., '上传成功(内存模式)')`，且未清理临时文件
- `deleteAttachment`：改内存 `is_deleted` 并写内存版本后 `return ok(null, '删除成功(内存模式)')`

修复后：统一新增并调用：

```js
function databaseUnavailable(action) {
  return err(-1, `DB_UNAVAILABLE: 数据库不可用，正式隐患${action}必须使用 PostgreSQL 事务，已拒绝写入（fail-closed）`);
}
```

- 5 个入口在 `!isConnected()` 时均直接返回 `DB_UNAVAILABLE` 错误描述符，不再写任何内存数组，不再返回成功；
- `uploadAttachment` 在返回拒绝对应描述符前执行 `await cleanupUploadedFile()`；
- 已连接路径保持原有 `requireTransactionClient()` + 单事务逻辑；连接缺失/获取失败继续抛 `DB_TRANSACTION_REQUIRED`；
- 查询侧内存兼容逻辑保留，不在本轮扩大修改范围。

## 2. riskControlService.js 修复前后

修复前 `generateHazard` 在 `!isConnected()` 时：
- 查内存 `risk_sources`；
- `await linkRiskHazard(..., fakeHazardId, ...)` 写内存关联；
- 构造 `newHazard` 并返回 `隐患记录已生成`。该路径绕过 PostgreSQL、事务、版本记录。

修复后：
- 提前检查 `!isConnected()` 并返回 `DB_UNAVAILABLE: 数据库不可用，正式隐患生成必须使用 PostgreSQL 事务，已拒绝写入（fail-closed）`；
- 删除内存假隐患/假关联分支；
- 保留已连接路径：同一事务内完成风险点检查、隐患 INSERT、风险关联、风险版本、隐患初始版本并 COMMIT；失败 ROLLBACK；真实认证操作人。

## 3. 其它正式入口核查

- `inspectionHazardBridgeService.linkFormalHazard`：`!isConnected()` 返回 503；取 PostgreSQL advisory lock 后调用 `hazardService.create(..., { hazardRecordId, inspectionRecordId })`；`hazardService.create` 使用真实事务并写版本/Outbox。本轮未改业务规则，真实 PG 断言验证创建版本 `1.0`、操作人真实、二次调用幂等。
- `mobileV1OpsService`：沿用 ACC02 事务/版本/操作人 fail-closed 实现，ACC02 26 项回归与新增检查均通过。
- 全局搜索未发现其它向 `hazards` 直接 INSERT/软删除的正式服务入口。

## 4. 审计快照更新

`server/db/audit/t3-schema-compat-audit.json` 仅因 `hazardService.js` 少 108 行导致既有 SQL 行号变化而按确定性脚本重生成（`node scripts/audit-t3-schema-compat.cjs --out db/audit/t3-schema-compat-audit.json`），无时间戳；`r04-t3-schema-compat-audit` 与 `wps-reverse-write-hard-ban` 套件复跑通过。
