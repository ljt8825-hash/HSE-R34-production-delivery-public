# CHANGELOG · HSE-GO-LIVE-ACCEPTANCE-CLOSURE-01

- 基线：Round 03 最终候选 `a622f43a5c79b543365ce56ffa913827f7ab2fd4`（Tree `86ac4ce9fc7daa02ba92c77740d551c8db274f39`，Parent `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d`）
- 最终候选：分支 `integration/hse-go-live-acceleration-03`，HEAD `f1517b8996484d9effd83282116a7981562f5d5e`（Tree `69b27da1382cf8d293670369d9e6658b9858dd98`，Parent `a622f43a5c79b543365ce56ffa913827f7ab2fd4`）
- 相对基线新增 **1** 个提交；**20** 个文件变更（+1776 / -416）；工作树干净。

## 任务 A · 全量 Jest 日期敏感夹具修复

- `server/__tests__/personnel-insurance.unit.test.js`
- `server/__tests__/import-personnel-behavior.unit.test.js`
- 将“当前有效保单”固定止期 `2027-01-01` 改为基于生产 `getBusinessDayStr()` 的动态夹具（起始 -30 天、止期 +180 天、未来起始 +60 天、未来止期 +365 天），并同步精确日期断言；未改生产业务规则，未 skip/only/降断言/删用例。13 个失败全部修复。

## 任务 B · `/api/demo-data` 生产权限安全加固

- `server/routes/demo-data.js`：`NODE_ENV=production` 时在路由入口最前无条件 `403` 拒绝全部方法/路径，不进入业务逻辑、不读请求头/查询参数、无生产绕过开关；非生产仅 `system_admin`/`admin` 通过，未登录 `401`、其他角色 `403`。
- `server/__tests__/demo-data-security.unit.test.js`（新增）：24 项安全矩阵测试，覆盖生产禁用、未登录/普通用户/`hse_manager`、业务表零变化、无头旁路。

## 任务 C · 隐患双台账、审核身份与旁路收口

- `server/services/legacyHazardWriteClosure.js`（新增）：统一 `410 LEGACY_HAZARD_WRITE_DISABLED` 守卫，位于 controller/service/DB 之前；鉴权先行（未授权仍 401/403）。
- `server/routes/hse-hazard-rectification/main.js`：9 个旧整改闭环写端点全部 410 关闭，旧台账只读接口保留。
- `server/routes/hse-employee/inspection-center.js`：8 个 `hazard-records` 状态流转/建档/删除/确认端点全部 410 关闭；只读查询、`from-inspection` 受控暂存、`formal-hazard` 桥接保留（桥接内部走 `hazardService.create`）。
- `server/routes/risk-control/main.js`、`server/services/riskControlService.js`：关闭 `POST /api/risk-control/:id/generate-hazard` 直写 `hazards`（旧中文状态 `未完成`、绕过状态机）的旁路；路由鉴权后 410，服务层移除直写并对直接调用 fail-closed 返回 410、零 DB 访问。
- 权威台账唯一化：PC 闭环只走 `public.hazards` + `hazardService` 状态机；复查人/关闭操作人取服务端认证身份 `req.user`，拒绝请求体 `reviewerId/operatorId/userId` 冒用，无身份 fail-closed；跨组织/重复关闭/非法状态跳转由状态机+行级范围拒绝。
- `安全看板vben/apps/web-naive/src/views/inspection/tasks/detail.vue`：移除旧 `hazard_record` 提交整改/复核/关闭按钮与弹窗，操作列改为只读提示并引导至 `/hazards`；保留检查记录录入、暂存与正式隐患桥接。
- `server/__tests__/ac01-c-legacy-write-closure.unit.test.js`、`server/__tests__/ac01-c-legacy-write-closure.integration.test.js`（新增）；`server/routes/risk-control/main.write-auth.unit.test.js`、`server/__tests__/inspection-production-boundary.unit.test.js`（更新契约断言）。

## 任务 D · `completeTask` 并发一致性

- `server/services/mobileV1OpsService.js`：`completeTask` 改为 `withPgTransaction` 单事务；事务内 `SELECT ... FOR UPDATE` 锁任务行与巡查记录行；`WHERE status='pending'` 条件更新并发兜底；仅 `pending` 可完成，`done` 幂等返回，其他状态 `409 INVALID_STATE`；校验接收人/部门/城镇组织范围（`403 TASK_FORBIDDEN` / `403 ORG_FORBIDDEN`）；任务状态、巡查记录、`sys_operation_log(action=complete_task)` 原子提交/回滚，重复请求不产生重复审计。
- `server/__tests__/gl-closure01-completetask.unit.test.js`、`server/__tests__/gl-closure01-completetask.integration.test.js`（新增）。

## 任务 E · PC 安全总览统计 SQL 修复

- `server/services/safetyOverviewService.js`：`hazards` 域组织归属由不存在的 `org_unit_id` 改为正式迁移 `012_runtime_module_tables.sql` 已定义并建索引的 `responsible_dept_id`（→ `hse_org_unit.id`，与 `hazardScope.js` 同口径）；输出键 `orgAttributed/orgUnattributed` 保持；其余 10 张表引用列核对一致。
- 错误语义：缺表/缺列返回 `schema_missing`（不计为 0）、非连接异常返回 `error`、整体断连返回 `err(-1) DATABASE_UNAVAILABLE`，不返回伪零 payload；区分真实零数据与查询失败。
- `server/__tests__/safetyOverview.unit.test.js`：补充归属字段回归用例。

## 任务 F · 生产发布前风险与部署准备

- 只读审查与本地隔离验证；产出 `PRODUCTION-READINESS.md` 与 `PRODUCTION-READINESS/`（只读 SQL、TLS 配置清单、备份/PITR 清单、恢复演练清单、Linux 只读脚本、Nginx/TLS/进程清单、版本/账本/健康清单、README、evidence manifest）。未执行任何生产操作；生产侧检查项保持 `NOT_RUN` / `NOT_VERIFIED`。

## 审计快照与治理同步

- `server/db/audit/t3-schema-compat-audit.json`：在最终集成树上由 `server/scripts/audit-t3-schema-compat.cjs --out ...` 重新生成，仅反映最终代码/测试文件与行号。
- `server/__tests__/inspection-production-boundary.unit.test.js`、`server/routes/risk-control/main.write-auth.unit.test.js`：随任务 C 契约变更同步更新。

## 说明

- 本轮未新增数据库正式迁移，未修改 `hazards` 表结构，未新增 npm 依赖，未修改 main / PR，未部署或连接生产环境。
- 全部最终回归命令与结果见 `TEST-REPORT.md`；阻断收敛矩阵见 `BLOCKER-CLOSURE-MATRIX.md`。
