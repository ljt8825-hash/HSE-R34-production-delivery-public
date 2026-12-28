# T5 首页与个人中心 — 实施计划草案

状态：`DRAFT`（DTO/mock 实现已完成本轮交付；live 数据源未接）

## 本轮完成（可执行）
- `home-dto.ts`：HomeAggregateDTO / ProfileDTO / StatisticsAdapter 契约草案。
- `home-impl.js`：buildHomeAggregate 实现（纯函数，无外部依赖）。
- `test-t5-mock.cjs`：mock DTO 独立测试 4 项（已执行，见测试报告引用）。

## 关键解耦设计
- **不依赖 T1 统计 Service 签名**：T5 仅依赖本模块 `StatisticsAdapter` 接口；T1 契约冻结后以实现类接入联调，T5 代码零改动。

## 统计数据来源与缓存边界（候选）
| 数据 | 来源 | 缓存策略候选 |
|---|---|---|
| todayStats.patrolCount | T1 grid_inspection_records（C-07 未冻结） | 60s 内存缓存，key=user+date |
| todayStats.hazardOpen | T2 hazards | 60s 内存缓存 |
| todayStats.trainingCompleted | T3 activity_records | 300s 内存缓存 |
| pendingTodos | 各模块 todo 查询（未冻结） | 不缓存 |
| educationStatus | T4 三级教育台账 | 5min 缓存 |

## 个人中心契约要点
- roles 仅由后端 permissions 数组派生（继承 T0A-14 契约，禁止中文角色推断）。
- 只读：T5 无任何写路径、无 Outbox 事件。

## 阻断项
- T1/T2/T3/T4 契约冻结前：live 数据源接入 BLOCKED（当前 mock）。
- T0 mobileV1 域封装未完成：路由挂载 BLOCKED。
