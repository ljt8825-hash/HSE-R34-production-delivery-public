# 隐患双台账架构与数据流（可并入最终交付草稿）

> 对应任务：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 C。基线 `a622f43a5c79b543365ce56ffa913827f7ab2fd4`，收口 commit `e3626b761d3afd6818b87a86463397a846d36653`，补充收口 commit `14ade97f6f323e8f4f2fcd55072ab39cf750ee4e`（Tree `035923bf13624eb8aafae66ba8c419159b964f7f`，Parent=`e3626b76`）。

## 1. 权威台账与旧台账的定位

### 1.1 权威台账 `public.hazards`
- PC 隐患唯一权威台账，承载完整治理闭环：上报 → 整改 → 提交复查 → 复查 → 关闭。
- 业务状态机、事务、行锁、履历/审计、行级组织范围全部在 `server/services/hazardService.js`。
- 路由绑定：`server/routes/hazards/main.js`（路径 → 权限码 → controller），controller 为薄层（`controllers/hazardController.js`）。
- 挂载：`app.js` 全局 JWT 之后，`/api/hazards`。

### 1.2 旧台账 `hazard_record` 系列（历史/暂存，只读）
- 表：`hazard_record`、`rectification_task`、`rectification_action`、`review_record`。
- 定位：历史双轨数据与检查记录暂存镜像。本轮收口后**只读**，历史数据不删除、不批量迁移、不在新流程中写入。
- 旧写入口在路由层被统一关闭守卫拦截，请求不触达旧 service、不触达数据库。

## 2. 权威状态机（hazards）

### 2.1 合法状态与转移
四态词表见 `server/services/hazardStatusVocab.js`：`discovered / processing / pending_review / closed`。

| 转移 | 入口 | 前置校验 | 落库要点 |
|---|---|---|---|
| `discovered → processing`（整改提交） | `rectify` | 行锁后重校 `status === discovered`，否则拒绝 | 整改说明/整改人 actor 取 `req.user` |
| `processing → pending_review`（提交复查） | `submitReview` | 行锁后重校 `status === processing` | 清空上一轮复查记录，操作人取 actor |
| `pending_review → pending_review`（复查合格，待关闭） | `review` | 行锁后重校 `pending_review`；不可重复复查；复查结果必须 pass/fail | `reviewer_id = actor.id`，复查日期/意见落库 |
| `pending_review → processing`（复查不合格，回退整改） | `review` | 同上 | 回退到重新整改 |
| `pending_review → closed`（正式关闭） | `close` | 必须 `pending_review` 且 `review_result='pass'` 且复查人/日期完整 | 关闭操作人取 actor；重复关闭拒绝 |

### 2.2 非法跳跃与越权防护（代码既有，本轮未放宽）
- 建档不得指定状态/复查字段；隐患一律 `discovered` 起步（`create` 拒绝 `status/isResolved/reviewerId/reviewResult/reviewDate`）。
- 通用编辑拒绝状态/复查/整改专属字段；仅 `discovered/processing` 可编辑，`pending_review/closed` 只读。
- 删除仅限 `discovered`。
- 跨组织访问由 service 层行级范围（`hazardScope`）强制，路由权限码不替代行级范围。
- 复查/关闭在独立事务内 `FOR UPDATE` 行锁 + 锁后重校，避免并发与重复状态推进。

## 3. 身份来源（关键收口约束）

- 认证身份只来自服务端登录态 `req.user`（JWT 解析 + users.is_active 校验，`middleware/auth.js`）。
- **复查人、关闭操作人、整改/提交复查操作人**一律由 `resolveHazardActor(req)` 解析：
  - 无认证身份 → fail-closed，拒绝执行，不产生写入。
  - 请求体携带的 `reviewerId/operatorId/userId` 仅用于一致性校验；与登录态不一致即拒绝，禁止冒用他人身份完成复查/关闭。
- 未使用客户端传入的操作人字段落库到权威台账。

## 4. 数据流

### 4.1 PC 权威隐患闭环
```
浏览器（PC）
  → /api/hazards/*（全局 JWT authMiddleware）
  → hazards/main.js（权限码校验）
  → hazardController（薄层）
  → hazardService（状态机 + 事务/行锁 + 行级范围 + 履历/审计）
  → PostgreSQL hazards / hazard_versions / hazard_attachments
```

### 4.2 检查记录 → 正式隐患（受控桥接）
```
检查记录（inspection_record）
  → hazard_record 暂存记录（受控：from-inspection / 记录登记时自动暂存）
  → formal-hazard 桥接（inspectionHazardBridgeService）
  → hazardService.create（权威 hazards 建档，幂等、不重复建档）
  → hazards
```
- 桥接只读旧台账、只写权威台账，不双写。
- 旧 hazard_record 的状态流转（整改提交/复核/关闭/分派/确认/删除/自由建档）不再推进闭环。

### 4.3 已关闭的旧写入口（410）
统一守卫 `server/services/legacyHazardWriteClosure.js`：
- 响应：HTTP `410`，错误码 `LEGACY_HAZARD_WRITE_DISABLED`，确定性文案。
- 时序：守卫位于 controller/service 与数据库之前；鉴权（`requireRole`）先行，未授权仍返回 401/403，不触达收口守卫与业务层；已授权用户在收口守卫处返回 410，不查库、不调用旧 service、不产生部分写入。
- 覆盖：
  - `/api/hse/hazard-rectification/*`：confirm、tasks CRUD、actions CRUD、reviews 写/删。
  - `/api/hse/employee/inspection-center/hazard-records/*`：自由建档、通用改状态、分派、整改提交、复核、关闭、删除、确认。
  - `/api/risk-control/:id/generate-hazard`（风险点→隐患自动生成联动）：原路径在事务内直写 `hazards`（旧中文状态 `未完成`），绕过 hazardService 状态机；补充收口后路由守卫 410，服务层 fail-closed 兜底返回 410，不连 pool、不留半成品。

### 4.4 风险点→隐患联动（已关闭，保留后续迁移方向）
历史路径：风险点 `risk_sources` → 事务内 INSERT `hazards` → `risk_hazard_links` 关联 → `hazard_count++` → 版本记录。该路径隐患建档、关联、计数、版本记录不在同一事务，且状态词表非法。本轮未改走 `hazardService.create`：跨服务复用 create 无法在同一事务内保证关联/计数/版本的一致性，失败可能留下半成品；且该联动不属首发隐患闭环。后续若恢复，必须在同一事务（或带补偿的 saga）内经 `hazardService.create` 建档，身份与组织范围统一走权威链路。

## 5. 旧数据兼容策略

1. **只读保留**：旧台账历史记录在前端列表/详情/统计/追溯接口只读可见，不做删除或不可逆改写。
2. **不双写**：新流程任何一步都不同步写 hazards 与 hazard_record；隐患权威状态只存在于 hazards。
3. **受控映射**：检查场景经 formal-hazard 桥接把旧暂存记录映射为 hazards 正式隐患；映射幂等，重复请求不产生重复隐患。
4. **历史词表隔离**：权威台账写路径只接受标准四态词表；旧中文状态别名不得通过通用接口回写。
5. **后续迁移（不在本轮）**：如需要将历史 hazard_record 记录正式并入 hazards，须走独立迁移任务 + 只读核验 + 回滚方案，不在业务请求链路内临时拼接。

## 6. 残余旁路与后续方向（详见 RESULT 第 5 节）

- ~~`riskControlService.generateHazard` 直写 hazards，绕过状态机~~ → **已收口（补充 commit `14ade97f`）**：路由 + 服务层 410 fail-closed，不直写 hazards。
- `demo-data` 种子直写 hazards：演示/种子数据（`is_demo=true`），生产门禁隔离，非业务闭环写入口。
- 前端检查中心旧动作接口：web-naive `inspection/tasks/detail.vue` 旧整改/复核/关闭按钮与弹窗已移除，隐患闭环引导至 `/hazards`；web-antd 风险→隐患生成按钮后端已 410 阻止写入，前端收口列为范围外遗留。
- 移动端隐患写入口、空隔离库权威闭环端到端：本轮 NOT_RUN 复核。
