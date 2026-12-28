# T3 培训/周例会/三检 — 实施计划草案

状态：`DRAFT`；C-04 / C-06 未确认前不得冻结批量审核与附件必传规则。

## 复用声明（db431a18 实测）
- 核心 Service：`server/services/activityService.js`（746 行）直接复用，本轮不改。
- 查询：`activityQueryService.js`；Outbox：`syncOutboxService.js` + `workers/feishuOutboxWorker.js`。

## 本轮新增设计（未实现，待 T0 收尾后补 GET/review 路由）
1. GET /api/mobile/v1/activities?kind=&from=&to=&page=（复用 activityQueryService，含分页契约）。
2. POST /api/mobile/v1/activities/batch（items 数组、全有或全无，见 batch-contracts.ts）。
3. POST /api/mobile/v1/activities/:id/review（改判留历史，见 ReviewHistoryEntry）。

## 业务类型边界（对应飞书四张独立表，实测记录数）
| kind | 飞书承载（现状） | 目标 PG 承载 |
|---|---|---|
| daily_training | 培训记录表 tbl8HRLDUoc2cGLH（119 条实测） | activity_records kind=daily_training |
| monthly_training | 同表类别字段区分 | kind=monthly_training |
| weekly_meeting | 独立 base tbl3MFCHnsi1Oe8M（47 条实测） | kind=weekly_meeting（独立业务域） |
| sancha | 三检表 | kind=sancha |

## 测试设计
| 编号 | 场景 | 期望 | 状态 |
|---|---|---|---|
| T3-F01 | 批量 10 条中第 7 条非法 | 全部回滚，0 条落库 | 设计（C-04） |
| T3-F02 | 条目级幂等重放同批次 | 返回首次结果不重复 | 设计 |
| T3-F03 | 已审核记录再改判 | history seq+1，原判定保留 | 设计（C-04） |
| T3-F04 | 未知槽位/缺必传附件 | 422 | 设计（C-06） |
| T3-F05 | 自审 | 403（C-03 通用） | 设计 |

## 阻断项
- C-04 / C-06 未确认：批量事务与附件规则冻结 BLOCKED。
- T0 收尾（mobileV1 域封装 + 路由挂载）未完成：新路由无法挂载 BLOCKED。
