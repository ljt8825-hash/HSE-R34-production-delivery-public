# T2 隐患治理 + AI 识图 — 实施计划草案

状态：`DRAFT`；C-03 / C-07 未确认前不得冻结权限矩阵与数据表迁移。

## 状态机契约
见 `state-machine.ts`。核心硬规则：AI 建议永不直接写正式隐患结论；人工确认才更新状态。

## 旧 API → 新 API 映射（候选）

| 旧（H5 Worker/飞书） | 新（Express /api/mobile/v1） | 说明 |
|---|---|---|
| POST /api/hazards（Worker 飞书直写） | POST /api/mobile/v1/hazards | 写 PG hazards + Outbox |
| GET /api/hazards?status=… | GET /api/mobile/v1/hazards | 分页 + 状态过滤 |
| POST /api/hazards/:id/rectify | POST /api/mobile/v1/hazards/:id/transitions {target:'rectified'} | 状态机统一入口 |
| 复查（Worker 内联） | POST /api/mobile/v1/hazards/:id/transitions {target:'closed'} | C-03 复核权限 |

## 越权与状态流转测试设计

| 编号 | 场景 | 期望 | 状态 |
|---|---|---|---|
| T2-F01 | 非法状态跳转 draft→closed | 409/ILLEGAL_TRANSITION | 设计 |
| T2-F02 | 乡镇角色处理他辖区隐患 | 403（C-03 候选） | 设计 |
| T2-F03 | 提交人自查自审 | 403（C-03 候选） | 设计 |
| T2-F04 | AI suggestion 未确认时尝试写正式状态 | 拒绝 | 设计 |
| T2-F05 | confirmSuggestion 后状态按流转表更新 | 成功且留痕 | 设计 |
| T2-F06 | closed 终态再流转 | 拒绝 | 设计 |

## 阻断项
- C-03 未确认：审核/复核权限矩阵 BLOCKED。
- C-07 未确认：hazards 权威表结构冻结 BLOCKED。
