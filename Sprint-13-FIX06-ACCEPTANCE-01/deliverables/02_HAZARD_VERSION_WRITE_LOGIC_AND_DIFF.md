# 02. 隐患版本写入逻辑审查与代码差异说明

## 1. `recordHazardAudit()` 原实现审查

原实现位于 `server/services/mobileV1OpsService.js`（原 L561–574）：

- 同一事务内先写 `public.sys_operation_log`，再 `INSERT INTO public.hazard_versions (hazard_id, version, change_type, change_summary, changed_by) VALUES ($1, '1.0', $2, $3, $4)`。
- `submitHazard / assignHazard / rectifyHazard / reviewHazard` 均在同一 `withPgTransaction` 中先写入/锁定 `public.hazards` 行（`FOR UPDATE` 或同事务新插入），再调用 `recordHazardAudit`，随后写 Outbox。
- 若 `actor.userId` 缺失，原实现直接 `return`，会跳过审计写入并继续提交业务，属于静默缺失审计。
- 审计插入异常会向上抛出并触发事务回滚（这一点原实现正确），但版本号固定 `'1.0'` 导致每次变更都产生重复版本；缺表时仅在运行期报错，无正式 Schema 保障。

## 2. 本次修复后的行为

### 2.1 统一版本分配器

新增 `server/services/hazardVersionStore.js`：

- `pickNextHazardVersion()`：读取同一隐患已有版本，按数字主/次版本取最大值并递增 minor；首次为 `1.0`，连续变更为 `1.1`、`1.2`……；使用 `BigInt` 避免大数精度问题；超过 `varchar(32)` 明确抛 `HAZARD_VERSION_OVERFLOW`。
- `allocateHazardVersion()`：默认先执行 `SELECT id FROM public.hazards WHERE id=$1 FOR UPDATE` 锁定父表行，再查询已有版本；状态流转与移动端路径因调用方已在本事务持有父表锁，传 `{lockParent:false}` 避免重复加锁。
- `insertHazardVersion()`：使用统一参数顺序兼容既有单元测试 mock，写入 `hazard_versions`，失败不吞异常。

### 2.2 `recordHazardAudit()`

- `actor.userId` 缺失时改为抛 `HAZARD_AUDIT_ACTOR_REQUIRED`，让业务与 Outbox 整体回滚，禁止无审计提交。
- 继续写 `sys_operation_log`，随后调用 `insertHazardVersion()` 递增版本；缺表（`42P01`）、缺列/类型不兼容（`42703` 等）、唯一冲突或任何写入失败均向上抛出，由 `withPgTransaction` 回滚业务、日志与 Outbox。
- `submit/assign/rectify/review` 调用前均已在同一事务内新建或锁定 `hazards` 行，版本分配无需额外加锁。

### 2.3 `hazardService` 其他活跃写入点

- `writeHazardVersionInTx()` 改为调用统一分配器（状态流转入口已持有父表行锁），不再固定 `'1.0'`。
- `uploadAttachment()` 与 `deleteAttachment()` 改用统一分配器；附件删除与版本写入统一放入同一事务（原先删除为多条非事务 `pool.query`），确保版本写入与附件状态一致。
- `ensureTables()` 保留为历史兼容入口，但正式建表与约束以迁移 011 为准；不再依赖运行期 DDL 作为审计成功前提。

## 3. 版本与并发安全结论

| 检查点 | 结论 | 依据 |
|---|---|---|
| `hazard_id` 正确关联主表 | PASS | 迁移 011 增加 `fk_hazard_versions_hazard` 外键，迁移前检测孤儿行并 fail-closed；隔离升级场景孤儿 0 |
| `version` 唯一约束 | PASS | 迁移 011 创建 `ux_hazard_versions_hazard_version(hazard_id, version)`；历史重复行先稳定重编号并保留映射 |
| 每次提交/指派/整改/复核产生新版本 | PASS | PG 专项测试验证 `1.0 -> 1.1 -> ... -> 1.5` |
| 固定 `'1.0'` 冲突 | 已修复 | 所有活跃写入点统一使用分配器；历史重复由 011 保留并重编号 |
| 并发递增安全 | PASS | 事务内 hazards 行锁串行分配 + 唯一索引；8 并发写入产生 `1.0..1.8` 无重复，2 并发指派仅 1 成功且版本 `1.0/1.1` |
| 审计与业务/Outbox 同事务 | PASS | 审计失败触发测试验证：状态、指派字段、Outbox、`sys_operation_log` 全部回滚，版本未新增 |
| 缺表/结构不兼容 fail-closed | PASS | 隔离缺表库 `42P01`、缺列库 `42703`，业务行均 0 行、未静默丢审计 |
| 吞异常/跳过审计 | 已禁止 | 删除 `return` 跳过，不捕获审计异常；缺表/列不兼容直接失败 |

## 4. 新候选与 FIX06 原候选的差异

- 原候选：`fd516a5022561a4b0ae44e742bb1ec54ffa06d5b` / Tree `c15c5778e3cd22bda795cdd97dbf40b9bf2cf789` / Parent `551718f409c3e8cf4940d6aa966b3592d3c3bf11`。
- 新候选：`7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10` / Tree `e0e491aeade9ffb0131471eb7271313cae0a235e` / Parent `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`。
- 仅新增/修改 8 个文件（详见 `code-diff/DIFF_STAT.txt` 与完整补丁）：
  1. `server/services/hazardVersionStore.js`（新增）；
  2. `server/services/mobileV1OpsService.js`；
  3. `server/services/hazardService.js`；
  4. `server/db/migrations/011_r04_hazard_versions_audit.sql`（新增）；
  5. `server/db/migrations/rollback/011_r04_hazard_versions_audit_down.sql`（新增）；
  6. `server/scripts/fix06-acceptance01-pg-verify.cjs`（新增）；
  7. `server/__tests__/fix06-acceptance01-hazard-version-store.unit.test.js`（新增）；
  8. `server/db/audit/t3-schema-compat-audit.json`（因新增迁移/脚本与行号变化，按仓库确定性规则重新生成）。
- 未修改 FIX05 基线、未修改原候选提交、未修改 main 或 workflow 文件。

**完整补丁**：`code-diff/FIX06-ACCEPTANCE-01.patch`
