# HSE-BUSINESS-INTEGRATION-FRONTEND-01 · CHANGELOG

- 分支：`integration/hse-business-integration-frontend-01`
- 基线：RG03 代码提交 `093b92a183bd9fcb93539f1bd8487f8f407f5db7`
- 范围：全模块盘点、业务联动核查、前端渐进统一改造、第一条正式隐患闭环真实打通与本地测试；不扩大首发范围，不接生产。

## 新增文件

| 文件 | 说明 |
|---|---|
| `server/__tests__/hazard-create-idempotency.unit.test.js` | 正式隐患创建 `clientRequestId` schema 与 service 幂等冲突单元测试（7 tests） |
| `server/__tests__/e2e/hazardBusinessLoop.e2e.test.js` | 第一条业务闭环真实 Express+PG E2E（3 tests：完整状态机/权限/审计、并发幂等、并发竞态与异常回滚） |
| `安全看板vben/apps/web-naive/src/components/hse/HseWorkflowSteps.vue` | 统一业务流转进度组件（纯展示、响应式、aria，无新依赖） |
| `安全看板vben/apps/web-naive/src/views/hazards/__tests__/business-loop-contract.spec.ts` | 前端统一改造与幂等契约测试（7 tests） |
| `docs/business-integration-frontend-01/SYSTEM_MODULE_INVENTORY.md` | 全系统模块盘点（26 业务模块 + 测试适配层） |
| `docs/business-integration-frontend-01/MODULE_IMPLEMENTATION_MATRIX.md` | 模块实现矩阵与状态统计 |
| `docs/business-integration-frontend-01/BUSINESS_FLOW_MAP.md` | 依赖图与 7 条重点业务流程核查 |
| `docs/business-integration-frontend-01/BUSINESS_GAP_REPORT.md` | 业务断点/缺口报告（含本轮已修复项） |
| `docs/business-integration-frontend-01/FRONTEND_REFACTOR_PLAN.md` | 前端统一改造方案与分批实施顺序 |
| `docs/business-integration-frontend-01/FIRST_E2E_WORKFLOW.md` | 第一条业务闭环设计与验证说明 |
| `docs/business-integration-frontend-01/BUSINESS_RULES_PENDING.md` | 待用户决策规则清单（禁止擅自补全） |
| `docs/business-integration-frontend-01/TEST_REPORT.md` | 本轮测试报告（绑定候选 HEAD） |
| `docs/business-integration-frontend-01/CHANGELOG.md` | 本变更日志 |

## 修改文件

| 文件 | 说明 |
|---|---|
| `server/schemas/hazards.js` | `createHazardSchema` 增加可选 `clientRequestId`（trim/8-64 位/字符合法性） |
| `server/services/hazardService.js` | 正式隐患创建幂等：复用 `hazards.client_request_id` + 唯一部分索引；冲突返回同记录并校验数据范围；不重复审计/同步；`formatRow` 回显 `clientRequestId`；未传幂等键保持原 INSERT 路径 |
| `安全看板vben/apps/web-naive/src/api/hse/hazard.ts` | `HazardItem`/`HazardFormData` 增加 `clientRequestId` 类型 |
| `安全看板vben/apps/web-naive/src/components/hse/index.ts` | 导出 `HseWorkflowSteps` |
| `安全看板vben/apps/web-naive/src/views/hazards/index.vue` | 新增弹窗生成/复用/清空 `clientRequestId`；详情接入统一进度组件；抽屉响应式宽度 |
| `安全看板vben/apps/web-naive/src/views/site/violation/index.vue` | 详情接入统一进度组件；抽屉响应式宽度（渐进式第二页） |
| `安全看板vben/apps/web-naive/src/views/hse/iot/index.vue` | 移除硬编码模拟指标，改为“未启用/不展示模拟数据” |
| `安全看板vben/apps/web-naive/src/views/hse/supply-chain/index.vue` | 移除硬编码模拟指标，改为“未启用/不展示模拟数据” |

## 行为变化

1. **隐患新增幂等**：同一新增弹窗网络/校验失败后重试复用同一 `clientRequestId`，后端返回已存在记录，不产生重复隐患/重复审计/重复同步；重新打开弹窗生成新键。
2. **状态闭环展示**：隐患详情展示 4 步进度（发现登记/整改处理/复查验收/正式关闭），复查不合格回退整改时当前步骤高亮异常态；三违详情复用同一组件。
3. **响应式**：隐患/三违详情抽屉在窄屏占满视口。
4. **占位清理**：IoT/供应链页面不再显示硬编码业务指标，避免误认为真实数据。

## 未变更/明确不做的内容

- 未修改 Vben 核心，未新增依赖，未改 `G:\hse-dashboard` 与 `D:\WeChatProjects\miniprogram-1`。
- 未修改 main / PR #7，未推送 HSE 业务代码，未部署/重启/切流。
- 未连接/读取/写入腾讯云生产库，未执行生产 DDL/DML/迁移。
- 未修改 `hazard_record`/`rectification_task` 旧链，未新增/合并表结构，未改变隐患四态规则；未执行 pending-approval DDL。
- 未开启 `FEISHU_SYNC_ENABLED`、自动考核、D-1~D-6；未接入真实飞书/COS。
- 未扩大首发范围；未删除/跳过/弱化既有测试；未把页面存在/构建成功写成业务流程已打通或生产 READY。
- 未执行真实浏览器点击级 UI E2E（已执行真实 Express+PG HTTP 全链路 E2E、前端契约测试与生产构建，详见 `TEST_REPORT.md`）。
