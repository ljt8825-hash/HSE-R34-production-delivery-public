# 独立代码审查报告（CODE-INDEPENDENT-REVIEW）

- 任务：HSE-GO-LIVE-ACCELERATION-01 工作线 A —— BIF-02 / HANDOFF-01 隐患闭环代码独立审查
- 审查日期：2027-01-01（Asia/Shanghai）
- 审查方式：**只读源码 + 调用链通读**；阅读真实源码及其依赖链路，未只看补丁。未执行测试、未构建、未连库、未改码、未提交、未推送。
- 审查对象：候选 `edfbbcf847a766278a59b90e95be9c3955522c43`（父 `6b16b47f…`，代码基线 `8370f5c5…`）。
- 配套证据：`SOURCE-BASELINE-VERIFICATION.md`、`evidence/source-review.json`、`PATCHES/`、`TEST-LOGS/`。

> 重要：本报告是静态源码审查结论。**测试 NOT_RUN、未做真实环境验证**；下列“现有测试覆盖”指源码中是否存在对应断言，不代表该断言已在本机/真实库通过。不得将本报告解读为生产 PASS。

## 1. 审查范围

### 1.1 已通读的文件与链路

| 层级 | 文件 |
|---|---|
| 路由绑定 | `server/routes/hazards.js`、`server/routes/hazards/main.js` |
| 控制器 | `server/controllers/hazardController.js` |
| 业务服务 | `server/services/hazardService.js`、`server/services/hazardScope.js`、`server/services/hazardRectificationService.js`（核对是否同表写） |
| 认证/权限 | `server/middleware/auth.js`（authMiddleware / requirePermission / 角色权限映射） |
| 请求校验 | `server/schemas/hazards.js`（createHazardSchema） |
| 迁移/索引 | `server/db/migrations/010_r04_mobile_v1_operations.sql`（`client_request_id` 唯一部分索引） |
| 静态审计快照 | `server/db/audit/t3-schema-compat-audit.json` |
| 服务端 E2E | `server/__tests__/e2e/hazardBusinessLoop.e2e.test.js` |
| 前端 API | `安全看板vben/apps/web-naive/src/api/hse/hazard.ts` |
| 前端页面/可见性 | `安全看板vben/apps/web-naive/src/views/hazards/index.vue`、`…/actions.ts` |
| 浏览器 E2E | `安全看板vben/apps/web-naive/e2e/hazard-business-loop.spec.ts` |
| 跨路径核对 | `server/services/mobileV1OpsService.js`（`/api/mobile/v1` 隐患写路径） |

### 1.2 明确未覆盖

- 未通读其余 ~9,183 个跟踪文件；其余业务域（三违、人员、培训、事故、AI 等）不在本轮范围。
- 未运行 Jest / Vitest / Playwright / PG 集成测试；未核对真实库表结构与数据指纹。
- 未做 typecheck、前端构建、打包产物扫描；未核对远端 GitHub 对象。
- `hazard_record` / `rectification_task` / `review_record` 属于另一套遗留整改模块，与 `public.hazards` 非同表，本轮仅标注其存在，不做深入验收。

## 2. 主链路核对结论（PC `/api/hazards`）

### 2.1 认证与权限码

- 全局 `authMiddleware` 在 `app.js` 挂载于 `/api`；公开路径采用精确 method+path 白名单（`middleware/auth.js:103-120`），未使用宽泛前缀。
- 受保护端点未带令牌返回 401；令牌失效/黑名单/禁用/删除/存储异常分别 fail-closed（`authMiddleware` `auth.js:207-268`）。
- 隐患子路由按动作拆分权限码（`routes/hazards/main.js:33-92`）：列表/详情/附件/版本 `hse:hazard:view`；统计/分析 `hse:hazard:statistics:view`；导出 `hse:hazard:export`；创建 `hse:hazard:create`；普通编辑/整改/提交复查 `hse:hazard:update`；复查 `hse:hazard:review`；关闭 `hse:hazard:close`；删除 `hse:hazard:delete`。
- `requirePermission` 对无身份返回 401，未知角色回落空集合 fail-closed（`auth.js:550-578`、`538-542`）；`*` 通配仅 `system_admin` 持有。
- 复查/关闭与普通编辑权限分离，符合最小授权方向。

### 2.2 隐患业务状态机

- 权威状态：`discovered → processing → pending_review → closed`；复查不合格 `pending_review → processing`（`hazardService.js` HAZARD_STATUS）。
- 通用编辑/删除被状态门禁限制：普通编辑仅 `discovered/processing`，删除仅 `discovered`（`hazardService.js:1019、1074-1076、1158-1160、1167-1178`）。
- 创建不得指定状态或复查字段（`hazardService.js:879-882`）；普通编辑不得夹带整改字段或状态字段（`hazardService.js:1029-1036`）。
- 复查/关闭前置校验：关闭必须 `pending_review` 且 `review_result='pass'` 且复查人/复查日期完整（`hazardService.js:1558-1570`）；复查通过后不直接关闭，需独立 close 入口。

### 2.3 重复提交与幂等

- 创建支持 `clientRequestId` 幂等键：长度 8–64、字符集 `[A-Za-z0-9._:-]` 校验（`hazardService.js:861-873`）。
- 唯一约束来自迁移 `010` 的部分唯一索引 `ux_hazards_client_request_id`（`010_r04_mobile_v1_operations.sql:254-255`）；INSERT 使用 `ON CONFLICT (client_request_id) WHERE client_request_id IS NOT NULL DO NOTHING`，冲突后回读既有记录并做归属校验（`hazardService.js:968-989`）。
- 前端在打开新增弹窗时生成幂等键，失败重试复用同一键，成功后清空（`index.vue:346-351、378-384、433-436`）。

### 2.4 事务、并发与错误处理

- 整改/提交复查/复查/关闭均使用单连接事务：`BEGIN → SELECT … FOR UPDATE → 锁后重校验状态/归属 → 同事务 UPDATE + 履历 + 审计 → COMMIT`；任一步失败 `ROLLBACK`（`hazardService.js:1195-1273、1284-1359、1407-1519、1527-1615`）。
- 履历写入 `hazard_versions`、审计写入 `sys_operation_log`，与状态更新同生共死（`hazardService.js:1366-1391`）。
- 普通更新/删除把状态条件与 scope 条件下沉到单条 UPDATE 的 WHERE，缩小“先查后改”并发窗口（`hazardService.js:1105-1117、1165-1171`）。

### 2.5 行级数据范围

- 身份链：`users.employee_id → employee_assignment(is_current=TRUE, status='active', 未删除) → hse_org_unit 子树`，不信任前端部门名/部门 ID（`hazardScope.js:83-141`）。
- `production` / `township_manager` 收敛到本单位组织子树；归属不可解析时 fail-closed；隐患 `responsible_dept_id` 为空对受限角色不可见（`hazardScope.js:158-166`）。
- 局限见 P1-3：除上述两个角色外，其余角色不进入行级收敛。

## 3. 问题清单

分级：**P0** 阻断上线；**P1** 上线前必须裁定或修复；**P2** 建议改进。
“可在当前补丁内修复”表示改动局限于本候选已触及的文件；“现有测试覆盖”表示源码中是否存在对应断言（未运行验证）。

### P0

无。PC 隐患闭环主链路在静态通读范围内未发现可直接导致越权写、状态绕过或数据损坏的 P0。

### P1

| 编号 | 问题 | 位置（文件:行） | 证据 | 影响 | 可在当前补丁修复 | 现有测试覆盖 |
|---|---|---|---|---|---|---|
| P1-1 | 隐患主表存在第二条直接写路径，状态机/审计/词表分叉 | `server/services/mobileV1OpsService.js:645-685`；对照 `server/services/hazardService.js:209-210、1563`；`安全看板vben/.../index.vue:1371-1372` | 移动端 `reviewHazard` 通过时单条 UPDATE 直接置 `CLOSED`（`mobileV1OpsService.js:679`），无独立 close 步骤；不写 `hazard_versions` 履历与 `sys_operation_log`；`review_result` 写入中文 `通过`/`不通过`，PC 权威词表为 `pass`/`fail`；移动端流转无 `FOR UPDATE` 行锁与单事务。前端以 `reviewResult === 'pass'` 判断合格（`index.vue:1371`），中文值会被渲染为不合格。 | 同一张 `public.hazards` 表两端状态口径、审计履历、合格结论不一致；PC close 门控（要求 `review_result='pass'`）可能读不到移动端记录的合格结论，跨端列表/详情状态可能互相矛盾。 | 否（超出 BIF-02 PC 补丁范围，属跨工作线） | 未见 PC 侧跨路径一致性用例 |
| P1-2 | 移动端上报幂等性弱 | `server/services/mobileV1OpsService.js:567-576`（另见 `547` 应用层先查后插） | INSERT 虽带 `client_request_id`，但语句无 `ON CONFLICT … DO NOTHING`；SELECT 与 INSERT 之间存在竞态，重复重试命中唯一索引时抛约束冲突而非幂等返回同一条。 | 移动端弱网重试可能产生 500，幂等语义与 PC create 不一致。 | 否 | 未见对应幂等用例 |
| P1-3 | 行级数据范围仅覆盖部分受限角色 | `server/services/hazardService.js:58-79`；`server/services/hazardScope.js:65-70` | `resolveScopeOrDeny` 仅对 `production`、`township_manager` 走身份链子树收敛；`admin/hse_manager/group_admin/manager` 等 `scope.restricted=false`，不追加行级条件。 | 监督角色可读全量隐患为既有 D-3 待业务裁定项；准入材料必须显式标注，不能表述为“已全量行级收敛”。 | 否（需业务先定口径） | 部分角色有 scope 用例，但未覆盖该裁定缺口 |

### P2

| 编号 | 问题 | 位置（文件:行） | 证据 | 影响 | 可在当前补丁修复 | 现有测试覆盖 |
|---|---|---|---|---|---|---|
| P2-1 | 后端异常细节可能外泄 | `server/controllers/hazardController.js:42-46`；`hazardService.js:1268-1270` | `run()` catch 归一为 `error(-1, err.message)`，把底层 PostgreSQL 错误消息回传前端。 | 可能暴露约束名/列名/类型等内部结构。 | 是 | 否 |
| P2-2 | update 残留整改字段死分支 | `hazardService.js:1033-1036、1054、1062-1063` | 顶部 `RECTIFY_ONLY_FIELDS` 守卫已拦截 `rectification/rectifyDate/correctorId`，但 `setClauses` 仍保留对应写入分支。 | 冗余死分支；后续若绕过顶部守卫可能误写整改字段。 | 是 | 部分（守卫存在断言） |
| P2-3 | 创建审计为事务外 fire-and-forget | `hazardService.js:1002` | `auditLog(...).catch(()=>{})` 未与主插入同事务；E2E 对幂等创建审计计数断言依赖异步落库时序。 | 极端情况下主记录已写而审计缺失；测试存在偶发不稳定可能。 | 是 | 有计数断言（时序相关） |
| P2-4 | 员工关联 ID 无存在性校验 | `hazardService.js:849-854` | `finderId/responsibleId/correctorId/checkerId/fixerId` 直接落库，未校验员工是否存在/在职。 | 可写入孤立员工 ID，关联完整性偏弱。 | 是 | 否 |
| P2-5 | 前端契约测试为静态字符串断言 | `安全看板vben/.../business-loop-contract.spec.ts` | 用 `toContain` 源码字符串验证处理器与字段，不发起真实请求。 | 不能作为接口/字段一致性的独立运行时证据。 | 否 | 本身即该静态用例 |
| P2-6 | 架构审计快照为静态派生 | `server/db/audit/t3-schema-compat-audit.json` | HANDOFF-01 随测试 SQL 刷新快照计数；未对真实 PG 库做只读指纹比对。 | 快照一致 ≠ 数据库结构兼容已验证。 | 否 | 否 |
| P2-7 | E2E 本轮未执行 | `hazardBusinessLoop.e2e.test.js`；`hazard-business-loop.spec.ts` | 测试依赖本机隔离库 `test_bif_02_browser_e2e`、固定端口、模板账号与 `E2E_TEST_PASSWORD`；本轮只读未运行。 | 测试通过/失败状态为 NOT_RUN，不得据源码阅读判为 PASS。 | 否 | 否 |

## 4. 前端 ↔ 后端字段一致性核对

- API 命名采用 camelCase（`api/hse/hazard.ts`），后端 `formatRow` 输出 camelCase（`hazardService.js:360-412`），与 `clientRequestId`、`hazardType`、`riskLevel`、`rectifyDate`、`reviewResult` 等字段对应。
- 前端表单必填校验（描述、措施、检查时间）与后端 `createHazardSchema` 必填项一致（`index.vue:407-422`；`schemas/hazards.js`）。
- 前端操作可见性按“状态 + 权限码”双重判断，缺省 fail-closed（`actions.ts:25-51`）；后端 `requirePermission` 为双保险。
- 待核对：风险等级前端类型枚举为 `重大/一级/二级/三级`，后端通知触发判定含 `重大/一级/high/critical`（`hazardService.js:998`），两侧枚举口径是否完全对齐需在真实数据上复核。

## 5. 测试与证据状态

- 服务端 E2E（`hazardBusinessLoop.e2e.test.js`）覆盖：完整状态机、viewer 写权限 403、幂等创建并发、并发整改一胜一负、非法日期回滚、履历与审计存在性。清理已改为 RUN_ID 作用域账号 + 描述/幂等键精确删除并回读断言残留为 0（`hazardBusinessLoop.e2e.test.js:28-39、147-226`），方向上消除了按共享账号/自增 id 基线误删的风险。
- 浏览器 E2E（`hazard-business-loop.spec.ts`）覆盖真实 UI 登录、闭环、viewer 越权 API 403、重试复用幂等键、连点防重；同样采用 RUN_ID 作用域清理。
- 上述测试本轮 **未运行**；其数据库隔离假设（固定库名/端口/模板账号）是否在当前本机成立，需在可执行测试阶段另行验证。
- 静态契约 spec 与 `t3-schema-compat-audit.json` 属于派生/静态证据，不能替代运行时与数据库核对。

## 6. 总体判定

- **结论：NOT_READY_FOR_PRODUCTION。**
- 静态通读范围内，PC `/api/hazards` 主链路未见 P0；认证/权限码拆分、状态机事务化、行锁、幂等键与行级范围（受限角色）方向成立。
- 但存在 3 项 P1：跨隐患表双写路径一致性（P1-1）、移动端幂等（P1-2）、行级范围角色覆盖缺口（P1-3），上线前必须由业务裁定并在独立工作线修复或明确豁免。
- 本轮不构成代码通过、集成测试通过、独立验收通过或生产就绪的结论；生产放行需以独立验收、真实环境验证和用户授权发布为准。
