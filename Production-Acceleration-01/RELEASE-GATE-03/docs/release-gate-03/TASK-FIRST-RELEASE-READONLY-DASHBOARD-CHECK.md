# HSE-RELEASE-GATE-03：首发只读首页看板只读性、数据来源与依赖核验

- 对象：`安全看板vben/apps/web-naive/src/views/hse/safety-overview/index.vue`、`安全看板vben/apps/web-naive/src/api/hse/safety-overview.ts`、`server/routes/safety-overview.js`、`server/controllers/safetyOverviewController.js`、`server/services/safetyOverviewService.js`。
- 核验方式：静态代码/路由/权限/服务实现检查，结合本机候选 Jest 主套件（含 `safetyOverview.unit.test.js`）通过结果。核对日期：2026-12-31。

## 1. 路由与权限

- 后端仅注册：`GET /api/hse/safety-overview/summary`（`server/routes/safety-overview.js`，挂载 `server/app.js` `/api/hse/safety-overview`）。
- 路由中间件：`authenticate`（认证）+ `requirePermission('hse:overview:view')`（角色/数据权限）；无 POST/PUT/PATCH/DELETE 路由。
- 前端首页路由：`/overview/safety-overview`（`router/routes/modules/hse.ts`，角色权限映射含 admin/hse_manager/group_admin/township_manager/viewer 等）；前端 API 仅 `api.getSummary(...)`（`api.get('/hse/safety-overview/summary', { params })`），无写请求；快捷入口仅 `router.push` 已存在路由，不提交业务数据。
- 结论：**只读性成立（GET-only，无写接口/无写请求/无前端输入写操作）**。

## 2. 数据来源与依赖表（PG only）

`server/services/safetyOverviewService.js` 使用 `pool.query` 仅执行 `SELECT/SELECT 1/COUNT`，文件头明确“只读：本服务零 INSERT/UPDATE/DDL”。数据全部来自本机/目标 PostgreSQL（经 `server/config/db` 连接池），**没有调用飞书 API、没有读取旧 H5 飞书主台账、没有静态 Mock/演示数据**。

| 看板域 | 数据来源（PostgreSQL 表/服务） | 读取性质 | 依赖未迁移业务表/说明 |
| --- | --- | --- | --- |
| 隐患（旧链） | `hazards`（`hazard_date`/`hazard_level`，`is_deleted=false`） | SELECT 聚合 | 是；必须生产 PG 中已有对应结构与数据 |
| 隐患（新链） | `hazard_record`（status/review_status，`is_deleted=false`） | SELECT 聚合 | 是；与旧链分开统计、不合并 |
| 整改与复查 | `rectification_task`、`review_record` | SELECT 聚合 | 是 |
| 网格巡查检查 | `grid_inspection_records` | SELECT 聚合 | 是；历史表无 `is_deleted` 列，全量历史统计并在 `sourceNote` 声明 |
| 三违 | `violation_records`（活表） | SELECT 聚合 | 是；三违现场写入不在首发范围，但看板读取该表 |
| 培训 | `training_plans`、`training_records` | SELECT 聚合 | 是；培训业务未确认进入首发，仅只读展示已有 PG 数据 |
| 事故 | `accidents` | SELECT 聚合 | 是；事故业务未确认进入首发，仅只读展示已有 PG 数据 |
| 目标职责 | `hse_target_contracts`、`hse_target_contract_indicators`（经 `targetVersionService.getConfirmedTargetsForYear`） | SELECT 只读 | 是；无生效版本返回 `targetStatus=unconfigured`，不伪造完成率/100% |
| 组织 | `hse_org_unit` | SELECT 聚合 | 是 |

补充：`meta.scope='company'` 标注项目公司级口径；服务先执行请求级 `SELECT 1` 探针，DB 整体不可用返回 `reason=DATABASE_UNAVAILABLE`（不返回全 0 正常）；单域缺表 `42P01`/缺列 `42703` 返回 `status:'schema_missing'`（前端显示“暂不可用”）；其他单域异常 `status:'error'` 上浮；目标未配置 `unconfigured` 显示“未配置语义，不以默认值冒充目标”；网络/加载异常前端显示“加载失败，请重试”，不显示为 0。

## 3. 数据源未准备好的展示语义与首发判定

- **代码层面**：无虚构业务数据、无演示/Mock 常量、无“旧飞书数据当 PG 实时数据”；前端对 `schema_missing`/`unconfigured`/加载失败均有明确非零/非正常语义。
- **生产数据层面**：本轮未取得生产 PG 只读基线（P1-1）与旧 H5/飞书历史迁移对账（P0-3），无法确认生产 PG 各业务域表已存在且已承载真实业务数据。因此：
  - 若生产缺表/缺列：接口返回 `schema_missing`，前端显示“暂不可用”（不显示 0 假正常）；
  - 若表存在但尚无 PG 数据：接口按 PG 真实数据返回 0/空；这**只代表 PG 当前真实读数，不代表业务实际为 0**，也不得用旧飞书数据填充冒充；
  - 首发范围内**生产业务数据状态统一标记为：`空白/未启用（生产数据源 NOT_CONFIRMED）`**；仅“新 HSE 登录/身份认证/角色与数据权限/只读看板框架”作为候选，不将未确认业务域数值作为已验收真实业务指标对外承诺。
- 与首发边界一致性：本轮未启用三违现场写入、网格巡查现场写入、旧 H5 附件双写、Outbox→Feishu 同步，也未启用未确认的隐患/事故/培训/检查/附件/告警/通知/工作流/应急业务；未完成迁移的小程序 `/api/mobile/*` 页面与接口仍不进入首发，不擅宣可用。
- 结论：**看板只读性与 PG-only 数据来源本机代码检查 PASS；生产数据源就绪性 NOT_CONFIRMED，按“空白/未启用”处理，不能据此宣称生产真实业务数据可用。** 该项不关闭 P0-3/P1-1。
