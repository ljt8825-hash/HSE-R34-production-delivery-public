# 隐患域权限审计（可并入最终交付草稿）

> 对应任务：HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01 任务 C。基线 `a622f43a5c79b543365ce56ffa913827f7ab2fd4`，收口 commit `e3626b761d3afd6818b87a86463397a846d36653`，补充收口 commit `14ade97f6f323e8f4f2fcd55072ab39cf750ee4e`。
> 证据分级：[代码] 本轮静态核对；[单测] 本轮/既有单测通过；[集成] 本轮真实 PG 集成；[NOT_RUN] 本轮未复核。

## 1. 审计范围与边界

- 范围：PC 隐患域 `/api/hazards`、旧整改闭环 `/api/hse/hazard-rectification`、检查中心 hazard-records `/api/hse/employee/inspection-center/hazard-records`。
- 不包含：事故、三违、培训、新网格巡检写入；移动端隐患写入口（前轮已关闭，本轮 NOT_RUN 复核）。
- 全局鉴权：`authMiddleware`（JWT + 令牌黑名单 + `users.is_active`），未登录 401；路由层再做角色/权限码与行级范围校验。

## 2. 权威台账 hazards 路由 / 权限矩阵

| 业务动作 | 方法与路径 | 权限码 | 角色门禁 | 行级范围 | 身份来源 | 证据 |
|---|---|---|---|---|---|---|
| 列表 | `GET /api/hazards/` | `hse:hazard:view` | 登录 | service 行级范围 | — | [代码] routes/hazards/main.js:33；[单测] hazard-ac-contract、hazardOrgAttribution |
| 统计 | `GET /api/hazards/stats` | `hse:hazard:statistics:view` | 登录 | service 行级范围 | — | [代码] main.js:34 |
| 详情 | `GET /api/hazards/:id` | `hse:hazard:view` | 登录 | service 归属校验 | — | [代码] main.js:58 |
| 上报建档 | `POST /api/hazards/` | `hse:hazard:create` | 登录 | 受限角色服务端落定归属单位 | 上报人为申报字段，复查/关闭人不由此定 | [代码] main.js:60；[单测] hazard-create-idempotency |
| 普通编辑 | `PUT /api/hazards/:id` | `hse:hazard:update` | 登录 | service 归属校验 | 编辑操作审计取 actor | [代码] main.js:61；[单测] hazard-edit-delete-boundary |
| 删除 | `DELETE /api/hazards/:id` | `hse:hazard:delete` | 登录 | service 归属校验 | — | [代码] main.js:62；仅 discovered |
| 整改提交 | `PUT /api/hazards/:id/rectify` | `hse:hazard:update` | 登录 | service 归属校验 | actor 取 `req.user` | [代码] main.js:65；[单测] hazard-state-guard |
| 提交复查 | `PUT /api/hazards/:id/submit-review` | `hse:hazard:update` | 登录 | service 归属校验 | actor 取 `req.user` | [代码] main.js:66 |
| 复查 | `PUT /api/hazards/:id/review` | `hse:hazard:review`（独立高危码） | 登录 | service 归属校验 | **复查人取 `req.user`，拒绝 body 冒用** | [代码] main.js:68；[单测] fix09、ac01-c 单测 |
| 关闭 | `PUT /api/hazards/:id/close` | `hse:hazard:close`（独立高危码） | 登录 | service 归属校验 | **关闭人取 `req.user`，无身份 fail-closed** | [代码] main.js:69；[单测] fix09、ac01-c 单测 |
| 导出 | `GET /api/hazards/export` | `hse:hazard:export` | 登录 | service 行级范围 | — | [代码] main.js:55 |
| 附件上传/删除 | `POST/DELETE /:id/attachments...` | create / delete | 登录 | service 归属校验 | 上传人审计取 actor | [代码] main.js:80-81 |
| 版本/提醒/分析/规则 | GET 各只读端点 | view / statistics:view | 登录 | service 行级范围 | — | [代码] main.js:73-92 |

### 2.1 角色 → 关键权限（沿用既有映射，未放宽）
- `admin`：全部隐患权限。
- `hse_manager`：读取、统计、导出、复查、关闭等管理权限。
- `production`：隐患查看/上报/本人整改提交；**不含** `hse:hazard:review`、`hse:hazard:close`、`hse:hazard:delete`。
- `viewer`：仅 view 类只读，无写权限码。

## 3. 旧台账写入口收口矩阵（本轮新增）

| 路由 | 收口前 | 收口后 | 拒绝码 | 零写入保证 |
|---|---|---|---|---|
| `POST /api/hse/hazard-rectification/confirm` | 旧 service 写 hazard_record | 410 关闭 | `LEGACY_HAZARD_WRITE_DISABLED` | 守卫先于 DB/service |
| `POST/PUT/DELETE /api/hse/hazard-rectification/tasks...` | 写 rectification_task | 410 关闭 | 同上 | 同上 |
| `POST/PUT/DELETE /api/hse/hazard-rectification/actions...` | 写 rectification_action | 410 关闭 | 同上 | 同上 |
| `POST/DELETE /api/hse/hazard-rectification/reviews...` | 写 review_record，body 定复查人 | 410 关闭 | 同上 | 同上 |
| `POST /api/hse/employee/inspection-center/hazard-records` | 旧台账自由建档 | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id` | 旧台账改状态 | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id/assign` | 分派 | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id/complete` | 整改提交（旧台账推进闭环） | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id/review` | 复核（body 定复查人） | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id/close` | 独立关闭隐患 | 410 关闭 | 同上 | 同上 |
| `DELETE /hazard-records/:id` | 删除 | 410 关闭 | 同上 | 同上 |
| `PUT /hazard-records/:id/confirm` | 确认状态流转 | 410 关闭 | 同上 | 同上 |
| GET hazard-records 列表/详情/统计/追溯 | 只读 | 保留 200 | — | — |
| `POST /hazard-records/from-inspection` | 受控暂存 | 保留 200 | — | 仅写旧暂存表，正式隐患走桥接 |
| `GET/POST /hazard-records/:id/formal-hazard` | 受控桥接 | 保留 200 | — | 内部走 hazardService.create |
| `POST /api/risk-control/:id/generate-hazard` | 风险点直写 hazards（旧中文状态，绕过状态机） | 410 关闭（补充 commit） | `LEGACY_HAZARD_WRITE_DISABLED` | 鉴权先行；守卫在 controller/service/DB 之前；服务层兜底 410，不触达 pool |

## 4. 身份与越权核查结论

- **复查/关闭身份**：权威链路不接受 body `reviewerId/operatorId/userId` 决定操作人；缺失认证身份 fail-closed；body 身份与登录态不一致拒绝。[单测] ac01-c 单测 3 例 + fix09 全套。
- **跨组织**：service 层行级范围强制，越权读取/操作返回 403，不泄漏其他单位数据。[单测] hazardOrgAttribution、w3-data-scope、lineA 系列。
- **重复关闭 / 非法状态跳转**：已关闭再关闭、未整改直接复查、跳过复查关闭、复查后重复复查等均被状态机拒绝，事务回滚、无部分写入。[单测] fix09、hazard-state-guard、specialHazardStatus。
- **旧台账独立闭环**：原 hazard_record 可绕过权威状态机独立关闭/改状态的路径已在路由层切断；旧 body 复查人字段不再生效。[集成] ac01-c 集成 20 例（含 generate-hazard 旁路快照）。
- **风险→隐患联动旁路**：`generate-hazard` 不再直写 hazards；admin/hse_manager 经鉴权后由收口守卫 410，viewer/未登录/无角色仍 403/401 且不触达业务层；服务层直接调用返回 410 且零 pool 访问，body 操作人字段不生效。[单测] risk-control write-auth 专用用例 + ac01-c 服务层用例；[集成] 业务表零变化快照。

## 5. 测试证据索引

| 证据 | 路径 | 结果 |
|---|---|---|
| 新增专项单测（收口 410 / 身份 fail-closed / 静态结构 / generate-hazard 服务层兜底） | `logs\unit-c-supplement.log`（补充专项）；首版 `unit-full.log`、`unit-hazard-targeted.log` | 补充专项 38 通过；首版收口 24 通过 |
| 新增真实 PG 集成（55437 / `test_ac01_c_01`，业务表零变化） | `logs\integration-ac01-c-supplement.log`；首版 `integration-ac01-c.log` | 补充 20 通过（含 generate-hazard）；首版 19 通过 |
| 隐患域定向回归 | `logs\unit-hazard-targeted-supplement.log` | 16 套件 219 通过 |
| 前端隐患/路由契约（vitest） | `logs\vitest-hazards-supplement.log`、`logs\vitest-edit-delete-cwd.log` | 隐患/路由 77 通过（edit-delete 需 cwd=web-naive） |
| 全量单测（含基线既有失败对照） | `logs\unit-full-supplement.log`；基线对照 `unit-baseline-4.log` | 2948 通过 / 13 失败（2 套件为人事保险域基线既有，无新增失败） |

## 6. 残余风险（与 RESULT 第 5 节一致）

- ~~risk-control `generate-hazard` 直写 hazards 绕过状态机~~ → **已收口**（路由 + 服务层 410，零 DB 写入）。
- demo-data 种子直写 hazards（生产门禁隔离）。
- web-naive 检查中心旧动作按钮已移除；web-antd 风险→隐患生成按钮后端已 410 阻止写入，前端收口列为范围外遗留。
- 移动端隐患写入口本轮 NOT_RUN 复核；空隔离库上的权威闭环真实 PG 端到端 NOT_RUN；web-naive 全量类型检查 NOT_RUN。
