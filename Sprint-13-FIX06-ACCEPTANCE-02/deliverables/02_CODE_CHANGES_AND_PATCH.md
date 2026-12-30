# 代码变更清单与完整补丁说明

- 基线：`7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`
- 新候选：`e8d3a7ba559744014c5bbf177b50835720be1ed4`
- 分支：`integration/hse-sprint13-fix06-acceptance02-candidate`
- 完整补丁：`code-diff/FIX06-ACCEPTANCE-02.patch`
- Diff 统计：`code-diff/DIFF_STAT.txt`
- 变更文件状态：`code-diff/NAME_STATUS.txt`
- 合计：12 个文件，+954 / -276

## 变更清单

| 文件 | 变更内容 |
|---|---|
| `server/services/hazardVersionStore.js` | 新增 `requireVersionActor` 拒绝空/`unknown`/`system` 操作人；`insertHazardVersion` 强制真实操作人；保持 `(hazard_id, version)` 锁父行递增分配逻辑 |
| `server/services/hazardService.js` | `ensureTables()` 移除 `hazard_versions` 运行期建表与索引；`create/update/remove/rectify/submitReview/review/close` 统一版本分配器；补齐普通 CRUD 版本；`create` 支持在创建事务内写入隐患来源关联列；附件上传/删除删除 `pool.query` 非事务降级，统一事务 Client 与真实操作人；`DB_TRANSACTION_REQUIRED` fail-closed；请求体身份字段不作权威 |
| `server/services/mobileV1OpsService.js` | 新增 `requireHazardAuditActor`（正整数 userId + 真实姓名/账号，拒绝 `unknown/system`）；`submit/assign/rectify/review` 入口校验；`sys_operation_log.username` 与 `hazard_versions.changed_by` 写真实姓名 |
| `server/services/riskControlService.js` | `generateHazard` 仅采信后端认证用户身份；缺事务连接返回 `DB_TRANSACTION_REQUIRED`；风险点存在性检查、隐患插入、风险联动、风险版本、隐患初始版本 `1.0` 全部同一事务，任一步失败回滚 |
| `server/services/inspectionHazardBridgeService.js` | 巡检转正式隐患改为调用 `hazardService.create(payload, req, { hazardRecordId, inspectionRecordId })`，来源关联列与隐患创建同事务；删除提交后事务外 `UPDATE hazards` |
| `server/__tests__/hazard-state-guard.unit.test.js` | 5b 改用事务客户端并断言版本写入 |
| `server/__tests__/fix09-hazard-safe-closure.unit.test.js` | 普通编辑参数化测试改用事务客户端，记录 CTE SQL |
| `server/__tests__/hazardTransitionAudit.unit.test.js` | fake DB 支持 CTE 软删除分支；无登录态拒绝且零写入；软删除写版本、Outbox 并调用 `auditLog` |
| `server/__tests__/w4-inspection-hazard-bridge.unit.test.js` | 断言 `hazardService.create` 第三参数包含来源关联且无事务外 `UPDATE hazards` |
| `server/scripts/fix06-acceptance01-pg-verify.cjs` | 断言操作人改为真实姓名 `ACTOR.employeeName`；并发 probe 操作人同步 |
| `server/scripts/fix06-acceptance02-pg-verify.cjs` | 新增真实隔离 PostgreSQL 专项验证脚本（26 项断言） |
| `server/db/audit/t3-schema-compat-audit.json` | 重新生成静态 Schema 兼容审计快照 |

## 关键实现核对

- 隐患版本表结构只由 `server/db/migrations/011_r04_hazard_versions_audit.sql` 创建和维护；`grep` 确认 `hazardService.ensureTables()` 不再出现 `CREATE TABLE ... hazard_versions` 或 `idx_hazard_versions_hazard`。
- `hazardService.js` 不再存在附件上传/删除的 `pool.query('UPDATE hazard_attachments...')`、`pool.query(insertAttachmentSql...)` 或 `insertHazardVersion(pool, ...)` 非事务写入。
- `hazardService.js` 中 `uploadAttachment`、`deleteAttachment` 与状态流转均通过 `requireTransactionClient()` 获取同一事务 Client；连接缺失/获取失败统一抛 `DB_TRANSACTION_REQUIRED`。
- `mobileV1OpsService.recordHazardAudit` 写入版本时使用真实姓名；`riskControlService.generateHazard` 创建隐患与风险版本、隐患版本同事务；巡检桥接不再事务外补写隐患关联。
- 历史 `admin` 数据未做任何重写；仅保证新写入不再产生固定 `admin`/`unknown`。
