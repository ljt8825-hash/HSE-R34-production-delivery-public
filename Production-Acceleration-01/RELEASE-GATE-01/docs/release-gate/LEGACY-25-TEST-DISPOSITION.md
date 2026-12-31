# 25 项旧测试债务最终处置表（HSE-RELEASE-GATE-01 / 任务 D）

- 基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`
- 主要依据：`docs/local-test/PG-FAILURE-TRIAGE.md`（Task03 逐项分类，`UNRESOLVED=0`）、`docs/local-test/FIRST-RELEASE-BUSINESS-SCOPE.md`、`docs/local-test/FIRST-RELEASE-E2E-REPORT.md`、Task04 当前候选回归报告。
- 处置原则：
  1. 不为了“全绿”机械修改历史测试，也不删除失败用例来粉饰结果；
  2. 只把 **真实首发业务缺陷** 列为“首发前必须修复”，并验证当前候选；
  3. 当前首发前端仍在调用的接口，不得简单标 `legacy` 或“不属于首发”；必须由正式新测试/E2E 覆盖，或修复真实缺陷；
  4. 历史测试债务保留可追溯分类与责任/时机，不混入首发阻断数字。

## 1. 处置汇总

| 最终处置类别 | 数量 | 编号 |
| --- | ---: | --- |
| 首发前必须修复（已修复并验证，可关闭） | 2 | #13、#19 |
| 已由新接口/新契约替代（旧测试作废，保留历史债务） | 6 | #2、#8、#9、#15、#16、#20 |
| 已确认不属于首发范围 | 2 | #18、#21 |
| 仅保留历史测试债务（旧夹具/旧断言/收集问题） | 15 | #1、#3、#4、#5、#6、#7、#10、#11、#12、#14、#17、#22、#23、#24、#25 |
| 仍存在风险不能关闭（就首发核心功能） | 0 | — |

> 说明：`仅保留历史测试债务` 不等于“已修复/已通过”，也不等于首发功能无人验证——其中认证、隐患、事故等核心模块已由 `FIRST-RELEASE-E2E-REPORT.md`、R03 正式专项套件与生产模式探针覆盖。25 项旧测试文件本身在 PG 环境下仍可能失败，按债务留存，不纳入本轮发布通过率。不得将 25 项直接合并计算为“首发通过率”。Task04 未要求、也未进行 25 项批量改绿。

## 2. 25 项逐项最终处置

| # | 测试文件 | Task03 根因分类 | 最终处置 | 依据与复核结论 | 后续动作/时机 |
| ---: | --- | --- | --- | --- | --- |
| 1 | `server/__tests__/accidents.test.js` | 旧 fixture + API contract：事故关闭需走 `/close` 守卫，旧测试按旧接口/旧夹具断言 | **仅保留历史测试债务** | 核心事故模块由正式 `accidentBusinessClosure` 8/8 与首发 E2E C4 覆盖；`/close` 守卫是现行业务安全逻辑，不应为旧测试放宽 | P2：后续将旧测试迁移至现行契约；不阻断首发 |
| 2 | `server/__tests__/alerts.test.js` | 旧 `/api/alerts` 404，已由 `/api/hse/alerts` 替代（DEPRECATED） | **已由新接口/新契约替代** | 旧路由已废弃，当前前端调用 `/api/hse/alerts`；新接口与首发 E2E/专项覆盖 | 保留历史债务；不恢复旧路由；P2 清理或迁移 |
| 3 | `server/__tests__/auth.test.js` | 旧测试在 test 环境期望 401/423 差异、无 token logout 幂等 200；生产锁定行为不同 | **仅保留历史测试债务**（认证核心另有证据） | 生产登录锁定独立探针已 PASS（423）；Task03 明确 test 环境跳过锁定；当前认证正式 E2E/生产模式探针覆盖登录、刷新、登出与锁定；旧断言属测试环境契约不一致 | P2：将生产模式锁定探针纳入常规 CI；不改业务认证守卫 |
| 4 | `server/__tests__/dashboard.test.js` | 旧 setup 内存降级，未接 PG | **仅保留历史测试债务** | 首发 E2E/空白库与真实 PG 环境验证已覆盖首发接口；旧测试基于内存降级路径，生产中禁止内存降级（`NODE_ENV=production` 必须显式失败） | P2：移除旧内存降级依赖或归档；保留首发 PG E2E 证据 |
| 5 | `server/__tests__/e2e/accident-rca-flow.test.js` | 旧 fixture + 旧 API contract | **仅保留历史测试债务** | 事故 RCA/关闭链路由正式事故闭环与首发 E2E C4 覆盖；旧 fixture 不符合现行关闭守卫 | P2：按新契约重写或合并至正式 E2E；不阻断首发 |
| 6 | `server/__tests__/e2e/auth-flow.test.js` | refresh 返回 `data` 字符串契约、锁定测试与 test 环境差异 | **仅保留历史测试债务** | 当前前端认证流程经正式认证 E2E 验证；旧断言未对齐新响应契约/测试环境锁定策略 | P2：按现行 `data` 契约与生产模式探针迁移；不阻断首发 |
| 7 | `server/__tests__/e2e/hazard-alert-flow.test.js` | 旧 payload 缺 `measure/checkDate`；前端已补表单校验 | **仅保留历史测试债务**（隐患核心另有证据） | 当前前端表单已补必填校验；首发 E2E C2、`hazardProductionScope` 15/15、检查闭环 15/15 覆盖隐患报告/整改/复核；旧 payload 不应放宽后端校验 | P2：用现行 payload 重写旧 E2E；不阻断首发 |
| 8 | `server/__tests__/e2e/notification-flow.test.js` | 旧 `/api/notifications` → `/api/hse/notifications` | **已由新接口/新契约替代** | 旧通知路由已被 `/api/hse/notifications` 替代；当前接口由正式路由与首发测试覆盖 | 保留历史债务；不恢复旧路由；P2 迁移 |
| 9 | `server/__tests__/emergency.test.js` | 旧根 CRUD/统计契约；当前前端使用子路由 | **已由新接口/新契约替代** | 当前前端调用应急预案子路由而非旧根 CRUD；旧测试不应驱动放宽当前权限/路由 | 保留历史债务；P2 清理或按子路由补测 |
| 10 | `server/__tests__/hazards.test.js` | 旧 stats 字段与 payload、旧 fixture | **仅保留历史测试债务**（隐患核心另有证据） | 隐患核心由现行正式专项 15/15、检查闭环 15/15、首发 E2E C2 覆盖；旧 stats 字段/旧 payload 不再代表当前契约 | P2：按现行 stats 契约迁移旧测试；不阻断首发 |
| 11 | `server/__tests__/hse-employee.permissions.test.js` | 独立脚本 0/0 收集（已 ignore） | **仅保留历史测试债务** | 独立权限脚本不是首发 Jest 套件有效用例；人员权限/跨组织 D-1~D-6 保持关闭并按正式权限测试验证 | P2：决定迁移为 Jest 用例或归档；保留 D-1~D-6 关闭声明 |
| 12 | `server/__tests__/hse-hazard-rectification.test.js` | 独立脚本 0/0 收集（已 ignore） | **仅保留历史测试债务** | 隐患整改由正式检查闭环/首发 E2E 覆盖；该 0/0 文件无有效断言，不应当作通过或失败计数 | P2：归档或迁移为正式 Jest；不阻断首发 |
| 13 | `server/__tests__/import.test.js` | **真实业务缺陷**：`importQueryService.js` 列歧义 `l.module_type/l.status` | **首发前必须修复（已修复并已验证，可关闭）** | Task03 已修复 `importQueryService.js` 列别名歧义并完成回归；Task04 回归链保持 PASS；属于首发前必须修复项，已闭环 | 无需后续动作；保留修复提交与回归记录 |
| 14 | `server/__tests__/insurance.test.js` | 旧 snake_case payload、batch ids 级联契约 | **仅保留历史测试债务** | 当前保险接口使用现行契约；旧测试夹具/字段命名与现行接口不匹配；首发业务范围与 E2E/R03 覆盖首发路径 | P2：按现行契约重写旧测试；不阻断首发 |
| 15 | `server/__tests__/notifications.test.js` | 旧 `/api/notifications` 已被 `/api/hse/notifications` 替代 | **已由新接口/新契约替代** | 与 #8 同一替代关系；旧路由不恢复 | 保留历史债务；P2 清理 |
| 16 | `server/__tests__/objectives.test.js` | 旧 `/api/objectives/contract` 已由 `/api/objectives/employees/responsibility` 等替代 | **已由新接口/新契约替代** | 当前目标责任接口为 employees/responsibility 等；旧 contract 路由废弃 | 保留历史债务；P2 迁移/删除旧测试 |
| 17 | `server/__tests__/overview.test.js` | 旧 health 字段契约 | **仅保留历史测试债务** | 现行 `/api/health` 字段契约已变化（匿名 liveness + 认证后 DB 状态）；旧 overview 断言不适用；认证健康探针已有验证 | P2：按现行 health 契约更新；并推动就绪探针 P2 改进 |
| 18 | `server/__tests__/site-mgmt.test.js` | `/api/site-mgmt/hazardous-work` 当前前端/后端无正式引用，非首发 | **已确认不属于首发范围** | Task03 前端/后端调用矩阵核对未发现当前首发调用；不将旧接口伪装成首发路径 | 保留为非首发历史债务；若未来纳入业务需先立项补测 |
| 19 | `server/__tests__/training.test.js` | **真实业务缺陷**：`trainingRecordService.js` 空姓名拒绝；其余为旧 fixture/契约 | **首发前必须修复（已修复并已验证，可关闭）** | Task03 修复空姓名校验；空姓名拒绝符合数据质量要求（不降低校验迎合旧测试）；已回归 PASS | 无需后续动作；保留修复与回归记录 |
| 20 | `server/__tests__/workflow.test.js` | 旧 `/api/workflow/*` 已由 `/api/hse/workflow/*` 替代 | **已由新接口/新契约替代** | 旧根路径废弃，现行 `/api/hse/workflow/*` 为正式路由 | 保留历史债务；P2 迁移 |
| 21 | `tests/e2e/accident-rca-flow.test.js` | 旧 cleanup 依赖 `ai_generation_records`（非首发） | **已确认不属于首发范围** | AI 生成记录不在首发范围；事故核心闭环已由正式事故闭环与首发 E2E C4 覆盖，旧测试清理依赖不适用于首发 | 非首发；如未来启用 AI 记录再补端到端测试 |
| 22 | `tests/e2e/auth-flow.test.js` | 锁定逻辑在 test 环境跳过 | **仅保留历史测试债务**（认证核心另有证据） | 与 #6 同源；生产锁定探针已 PASS；test 环境跳过不代表生产缺陷 | P2：迁移到生产模式/独立探针 CI；不阻断首发 |
| 23 | `tests/e2e/hazard-alert-flow.test.js` | 旧 supertest helper `.set` 不兼容 + 旧 `/api/alerts` | **仅保留历史测试债务** | 旧 helper 不兼容 + 旧路由；现行隐患/预警接口与首发 E2E 已覆盖；不恢复旧 `/api/alerts` | P2：归档或改用现行 helper/路由；不阻断首发 |
| 24 | `tests/e2e/import-flow.test.js` | 旧 helper 不兼容 | **仅保留历史测试债务** | 旧 helper 与现行实现不兼容；#13 导入真实缺陷已修复并回归；首发导入路径有现行验证 | P2：用现行 helper 重写；不阻断首发 |
| 25 | `tests/hse-events.test.js` | `.js` 含 TS 类型标注导致解析失败（0/0 fixture） | **仅保留历史测试债务** | 文件本身含不可解析的 TS 类型标注，0/0 非有效测试；不应计入首发失败/通过率 | P2：决定改 `.ts`/补齐构建配置或归档；不阻断首发 |

## 3. 重点核心模块复核结论

### 3.1 认证（#3、#6、#22）

- 当前正式认证路径（登录、刷新、登出、生产锁定）由 Task03 正式认证 E2E 与生产模式锁定探针覆盖；生产模式下账号锁定返回 423 的探针 PASS，证明未降低锁定安全策略。
- 旧测试失败点：test 环境按设计跳过锁定逻辑、旧响应 `data` 契约断言未更新、无 token logout 期望与旧实现差异。**未发现首发认证接口被绕过或未验证的缺口；不将认证标 `legacy`。**
- 残余测试治理：生产模式锁定探针目前不是默认 Jest 全部套件的一部分，列 P2 纳入 CI 门禁（不阻断本轮首发判定，但不得在发布后长期遗忘）。

### 3.2 隐患（#7、#10、#12、#23）

- 当前前端隐患上报表单已补 `measure/checkDate` 必填校验（Task03），旧测试 payload 缺字段属旧契约，**不应放宽后端校验来迎合旧测试**。
- 当前隐患报告/整改/复核由 `hazardProductionScope` 15/15、检查闭环 15/15、首发 E2E C2 覆盖；旧 stats 字段断言属于旧契约。
- #12 是 0/0 收集问题，不是隐患整改通过证据；正式检查闭环测试才是覆盖依据。**未发现首发隐患接口因旧测试而存在未验证核心路径。**

### 3.3 事故（#1、#5、#21）

- 事故关闭必须走 `/close` 守卫是现行安全业务规则；旧测试按旧接口直接关闭属于旧契约，不应绕过守卫。
- 正式 `accidentBusinessClosure` 8/8 与首发 E2E C4 覆盖事故报告-调查-RCA-关闭闭环；#21 仅因旧 cleanup 依赖非首发 `ai_generation_records` 失败，不涉及首发事故路径。**不将事故模块标 `legacy`。**

### 3.4 其他模块

- #13 导入日志列歧义与 #19 培训空姓名是 25 项中仅有的两项**真实首发业务缺陷**，均已修复并回归验证，可关闭。
- 其余通知/预警/工作流/目标/应急旧路由已被现行接口替代；site-mgmt 危险作业与 AI 生成记录确认非首发范围；其余为历史夹具/helper/收集问题，保留债务。

## 4. 风险声明

- **未通过项：** 25 项旧测试文件未批量改绿；其中 15 项仅保留历史测试债务、6 项由新接口替代、2 项非首发，共 23 项仍不会在旧文件中显示 PASS——这是**有意保留的债务分类**，不是本轮隐藏失败；2 项已修复并验证。
- **未执行项：** 本轮 Release Gate 未重跑 25 项旧测试（按“不重复已通过测试/不机械改绿”要求），状态以 Task03 原始分类与 Task04 回归证据为准；如 ChatGPT 要求逐项复跑，可另立任务执行，但不得把旧测试失败直接当首发失败或把旧测试改绿当发布前提。
- **剩余风险：** 旧测试文件长期失败会干扰开发者判断与 CI 信号，需按 P2 计划治理（迁移至新契约或归档）；不构成当前首发核心功能缺口，也不改变生产 `PRODUCTION_NOT_READY` 判定。
