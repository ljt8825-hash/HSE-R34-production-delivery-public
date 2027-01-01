# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · 第一条业务闭环（正式隐患）

## 1. 选择结论与依据

**选定流程**：正式隐患登记 → 整改提交 → 提交复查 → 复查 → 正式关闭（PC 正式 `public.hazards` 链，`/api/hazards`）。

**为什么不是“检查→隐患→整改→复查→关闭”整条跨系统链？**

1. 权威表已核实为 `public.hazards`：
   - `server/db/migrations/010_r04_mobile_v1_operations.sql:28-54` 在正式迁移中创建/登记 `public.hazards`；
   - `server/db/migrations/schema-contract.json` 将正式隐患实体映射到 `hazards`；
   - `server/services/hazardService.js:919` 等正式写路径只写 `hazards`，四态词表在 `hazardStatusVocab.js:12-17`；
   - 桥接服务 `inspectionHazardBridgeService.js:7-15` 明确“正式隐患由 `hazardService.create` 创建，状态 discovered，后续整改/复核/关闭全部走 `hazardService` 正式四态；`hazard_record` 只建立关联与追溯，不改写其状态机”，方向为 `hazard_record → hazards`。
2. 但完整“检查→整改任务→复查”链路仍存在**业务规则待决**：
   - 旧整改台账 `rectification_task/action/review_record` 仍挂 `hazard_record`（`hazardRectificationService.js:174,256,432,517-521,535,556`）；
   - `hazards.hazard_record_id/inspection_record_id` 关联列迁移位于 `server/sql/pending-approval/20261204_hazard_inspection_link.sql`，未审批执行。
3. 因此按任务要求，**不擅自迁移/合并 `hazard_record` 与 `hazards`**，选择规则已冻结且现有基础最完整的**正式隐患闭环**作为第一条真实闭环；检查中心 `hazard_record` 旧链保留为待决（D-1/D-2），不纳入本轮状态流转、不写成已统一。

**首发范围不变**：最小首发仍为登录/身份认证/角色与数据权限/经确认的只读首页看板；本条隐患闭环是本轮**本地验证**能力，不扩大首发范围，也不代表生产上线批准。

## 2. 实际代码改动

| 层 | 文件 | 改动 |
|---|---|---|
| 后端校验 | `server/schemas/hazards.js` | `createHazardSchema` 新增可选 `clientRequestId`（trim，8-64 位，仅 `A-Za-z0-9._:-`）；空/未传保持旧路径 |
| 后端服务 | `server/services/hazardService.js` | `create()` 读取幂等键（兼容 `clientRequestId`/`client_request_id`），校验长度/字符；PG 插入含 `client_request_id` 并用 `ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`；冲突后按幂等键查已有记录，校验 `canAccessHazard` 后返回同记录，冲突不重复审计/同步/发通知；内存降级模式同样幂等；`formatRow` 回显 `clientRequestId` |
| 前端 API | `安全看板vben/apps/web-naive/src/api/hse/hazard.ts` | `HazardItem`/`HazardFormData` 增加 `clientRequestId` |
| 前端页面 | `安全看板vben/apps/web-naive/src/views/hazards/index.vue` | 每次打开新增弹窗生成 `clientRequestId`（`crypto.randomUUID()`，回退时间戳+随机串）；提交透传；失败重试复用；成功清空；编辑清空幂等键且继续剔除 `rectification`；详情抽屉接入 `HseWorkflowSteps` 与响应式宽度 |
| 统一组件 | `安全看板vben/apps/web-naive/src/components/hse/HseWorkflowSteps.vue` + `index.ts` | 新增统一业务流转进度组件（纯展示、响应式、aria）；隐患与三违详情复用 |
| 三违页面 | `安全看板vben/apps/web-naive/src/views/site/violation/index.vue` | 详情接入统一进度组件与响应式宽度（渐进式改造第二页） |
| 占位清理 | `views/hse/iot/index.vue`、`views/hse/supply-chain/index.vue` | 移除硬编码模拟指标，改为未启用提示 |
| 新增测试 | `server/__tests__/hazard-create-idempotency.unit.test.js`、`server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`、`安全看板vben/apps/web-naive/src/views/hazards/__tests__/business-loop-contract.spec.ts` | 幂等单测 7 tests；真实 Express+PG E2E 3 tests；前端契约 7 tests |

**不涉及**：未新增表/列（复用 010 已建 `hazards.client_request_id` 及唯一部分索引）；未修改 `hazard_record`/`rectification_task`；未修改状态机四态规则；未开启飞书同步/自动考核/D-1~D-6；未改 Vben 核心；未新增依赖。

## 3. 权限与数据范围

- 全局：`server/app.js:253` 对 `/api` 挂载 JWT 鉴权，`req.user` 注入。
- 正式隐患路由权限：`hse:hazard:view/create/update/delete/review/close`（`routes/hazards/main.js:28-30,60-69`）；`review` 与 `close` 权限码独立。
- 行级数据范围：`hazardScope.resolveHazardScope`/`canAccessHazard`/`scopeClause`；`production` 角色按 `responsible_dept_id` 组织子树收敛，归属缺失不可访问。
- 本机 E2E 使用模板合成账号：
  - `qa_admin`（admin，全流程创建/复查/关闭）
  - `qa_hse`（hse_manager，整改/提交复查）
  - `qa_viewer`（viewer，只读：创建、整改、复查、关闭均 403）
- 普通登录密码为模板库合成测试密码；不可用于生产。

## 4. 端到端测试执行（绑定候选代码）

- 测试文件：`server/__tests__/e2e/hazardBusinessLoop.e2e.test.js`
- 运行方式：真实 Express `app`（未 mock 路由/service）→ JWT/权限中间件 → `hazardService` → 本机隔离 PostgreSQL `127.0.0.1:55437` 的全新合成库 `test_bif_01_hazard_e2e_v2`（由 `test_r3_template_01` 克隆，全部测试数据合成）
- 日志：`logs/hazard-e2e-final.log`（交付目录），结果：**1 suite / 3 tests / 3 passed（PASS）**
- 测试覆盖：

| 用例 | 验证内容 | 结果 |
|---|---|---|
| 完整状态机与权限/审计/回显 | admin 创建（`discovered`）；viewer 创建/整改/复查/关闭 403；hse 整改 `discovered→processing`；hse 提交复查 `processing→pending_review`；未复查提前关闭被拒；admin `review pass` 后保持 `pending_review` 待关闭；admin `close` → `closed`；已关闭后重复 rectify/submit-review/review/close 全部被拒；列表 `status=closed&keyword` 可查到最新终态；`hazard_versions` 中 rectify/submit_review/review/close 各 1 条且 `status_change` ≥4；`sys_operation_log` 中 rectify/submit_review/review/close 审计齐全 | PASS |
| 并发重复提交幂等 | 同一 `clientRequestId` 两请求 `Promise.all` 并发创建：返回同一 id；`hazards` 中该幂等键库内仅 1 条；create 审计仅增加 1 条（重复请求不重复记审计） | PASS |
| 并发整改竞态与异常回滚 | 同一隐患两并发 rectify 请求：恰 1 成功、1 被状态机拒绝；`hazard_versions` rectify 履历仅 1 条；对另一隐患传非法日期 `rectifyDate=not-a-date` 触发 DB 异常→事务回滚，状态仍 `discovered`、无新增履历 | PASS |

- 另有专项单元测试 `server/__tests__/hazard-create-idempotency.unit.test.js`：7 tests，覆盖 schema 合法/非法幂等键、service 冲突返回同记录且不重复插入/不写版本、未传幂等键保持原 INSERT 不加 `ON CONFLICT`；纳入本轮 14 个隐患单测套件 **154/154 PASS**。
- 前端契约测试 `src/views/hazards/__tests__/business-loop-contract.spec.ts` + 既有隐患 4 spec：**5 files / 48 tests / 48 passed**；验证新增幂等键生成/复用/清空、编辑不带幂等键、统一进度组件在隐患/三违详情使用、占位页面不再含假指标。
- 前端生产构建：结果见 `TEST_REPORT.md`（构建通过仅代表可编译打包，不等于生产数据/运行态验证）。

## 5. 页面到数据库的真实路径（本轮改造后）

1. 用户在 `/hazards` 打开新增弹窗 → `openCreate()` 生成 `clientRequestId` 并写入 `createRequestId`；
2. 提交 → `createHazard({ ...formModel, clientRequestId })` → `POST /api/hazards`（携带 JWT）→ `requirePermission('hse:hazard:create')` → schema 校验 → `hazardService.create` → `INSERT public.hazards ... ON CONFLICT DO NOTHING`；成功写 `hazard_versions`/审计/同步事件；
3. 列表行操作（发现→整改）→ `PUT /api/hazards/:id/rectify` → 行锁 + 事务 → `status=processing`、rectification 落库、`hazard_versions`/审计同事务；
4. 提交复查 → `PUT /api/hazards/:id/submit-review` → `pending_review`；
5. 复查 → `PUT /api/hazards/:id/review`（`hse:hazard:review`）→ pass 留待关闭/fail 回退；
6. 关闭 → `PUT /api/hazards/:id/close`（`hse:hazard:close`）→ 校验 pass+复查人/日期 → `closed`；
7. 详情/列表重新拉取服务端状态并渲染 `HseWorkflowSteps` 当前步骤；历史与操作记录来自 `hazard_versions` + `sys_operation_log`。

## 6. 未完成/边界说明

1. **未执行真实浏览器点击级 UI E2E**：本轮 E2E 为真实 Express + PostgreSQL HTTP 全链路测试，前端通过源码契约测试 + 生产构建验证；未用浏览器自动化逐按钮点击（本地无 Playwright 浏览器缓存且不擅自安装）。因此“页面可发起真实操作”由代码链路、API 契约、构建与运行时 E2E 共同支撑，但 UI 点击级自动化仍列为后续验证项。
2. 旧 `hazard_record` 检查/整改链未纳入本条闭环，保持 `BUSINESS_RULE_PENDING`；移动端直接 UPDATE `hazards` 路径未在本轮收口。
3. 生产数据/生产账号/真实飞书/COS 未验证；`PRODUCTION_NOT_READY` 不变。
4. 测试数据库为隔离合成库 `test_bif_01_hazard_e2e_v2`，未连接生产库，未读取/写入生产数据；测试后保留该合成库供复核（不自动删除）。
