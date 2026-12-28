# T1 巡查/三违/主台账 — Service 契约草案与测试设计

状态：`DRAFT`（本轮仅接口契约与测试设计，**无迁移 SQL、无主表冻结**）
前置门禁：C-07（权威表）、C-06（附件槽位）、C-03（审核权限）未确认前，以下标注项不得冻结。

## Service 契约（候选签名）

```ts
// patrolService.ts（草案，复用 T0 activityService 事务/Outbox 模式）
createInspection(input: CreateInspectionInput, ctx: { userId: string; onApprovedInTx?: never }): Promise<GridInspectionRecordDTO>
// 说明：巡查创建不走 onApprovedInTx（无审批语义）；写库与 Outbox 入队必须同一 PG 事务。

linkHazard(inspectionId: string, hazardId: string, ctx: { userId: string }): Promise<InspectionHazardLink>
// C-07 候选：通过关联字段建立关系；hazards.hazard_source + source_record_id 承载来源。

createThreeViolation(input: CreateThreeViolationInput, ctx): Promise<ThreeViolationsRecordDTO>
reviewThreeViolation(id: string, decision: 'approved'|'rejected', ctx): Promise<ThreeViolationsRecordDTO>
// C-03 候选：reviewed 必须由有权限的安环管理人员执行；越权 → 403 FORBIDDEN；不得自审。
```

## Outbox 写入边界
- 仅 `patrol.record.created` / `threeviolations.record.created` / `hazard.linked.to.inspection` 三类事件入 Outbox。
- 飞书同步侧消费；WPS Pull **不得反向写入** PG 权威主表（C-07 候选）。

## 幂等/权限/附件测试设计（本轮设计，未实现自动化）

| 编号 | 场景 | 期望 | 状态 |
|---|---|---|---|
| T1-F01 | 相同 clientRequestId 重复提交巡查 | 返回首次结果，不产生第二条 | 设计 |
| T1-F02 | 越权用户提交他辖区巡查 | 403 | 设计 |
| T1-F03 | 自审三违（提交人=审核人） | 403 | 设计（依赖 C-03 确认） |
| T1-F04 | 未知附件槽位提交 | 422 拒绝（依赖 C-06 确认） | 设计 |
| T1-F05 | 缺必传附件提交 | 422 拒绝（依赖 C-06 确认） | 设计 |
| T1-F06 | 巡查发现隐患 → 关联字段建立 | link 持久化、无第三表 | 设计（依赖 C-07 确认） |
| T1-F07 | Outbox 事务回滚 | Outbox 与主表同滚，无孤儿事件 | 设计 |
| T1-F08 | 飞书 Outbox 消费失败重试 | 重试不重复写飞书（幂等） | 设计 |

## 阻断项
- C-07 未确认：主表形态与迁移 SQL 冻结 BLOCKED。
- C-06 未确认：附件必传规则 BLOCKED。
- C-03 未确认：审核权限实现 BLOCKED。
