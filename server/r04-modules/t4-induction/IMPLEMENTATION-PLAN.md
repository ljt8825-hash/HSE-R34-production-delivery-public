# T4 入职与三级教育 — 实施计划草案

状态：`DRAFT`；C-05 未确认前不得执行正式迁移和审核回写逻辑。

## 本轮完成
1. 入职查询接口契约（contracts.ts InductionQueryInput）。
2. 三级教育台账数据结构草案（SafetyEducationLedgerDTO，level 三级枚举 + version 递增）。
3. `onApprovedInTx` 调用契约（签名/时机/幂等/失败回滚四要素，见 contracts.ts 注释块）。
4. 幂等与重复审核测试设计（下表）。

## 测试设计
| 编号 | 场景 | 期望 | 状态 |
|---|---|---|---|
| T4-F01 | 同一人第二次入职 | 新独立记录，历史记录不动 | 设计（C-05） |
| T4-F02 | 审核通过同事务回写教育状态 | version+1、状态落库 | 设计（C-05） |
| T4-F03 | onApprovedInTx 重复回调 | 幂等成功、不重复 version+1 | 设计（C-05） |
| T4-F04 | onApprovedInTx 抛错 | 审核事务整体回滚 | 设计 |
| T4-F05 | 台账三级完整性校验 | 三级齐备才允许 approved 终态 | 设计（业务确认字段待 C-05 表决） |

## 阻断项
- C-05 未确认：迁移 SQL 与回写逻辑 BLOCKED。
- T0 `inductionLedgerService` 桩缺失：Service 实体无法挂载 BLOCKED（T0 收尾项，见 T0-CLOSURE-IMPLEMENTATION-PLAN）。
