# SPRINT13FIX01-FIRST-RELEASE-SCOPE-FREEZE — 首批上线范围冻结与后置能力隔离方案（WP-A，Organizer 统筹）

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13-FIX01 WP-A：首批上线范围冻结、后置隔离与集成统筹（Organizer 执行） |
| 固定基线 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，first-parent `e2d4504c2b322100acfeca164844896d2ca6d13e`） |
| 候选分支 | `integration/hse-sprint13-fix01-release-candidate`（worktree `F:\hse-sprint13-fix01\worktrees\fix01-mainline`） |
| 报告定位 | 首批范围**冻结口径**：A=首批必须具备（in-scope）；B=可独立后置（deferred，但不删除、不破坏，需隔离与恢复方案） |
| 本轮技术候选 ≠ 生产授权 | 本报告不构成部署/切流/回滚/生产配置授权；生产环境零变更 |

> 状态词表：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED`。后三者不计 PASS。代码通过 / 单测通过 / 报告完成 / 上传成功均 ≠ 生产 READY。

---

## 1. 冻结原则

1. **只为首批上线服务**：本轮（Sprint-13-FIX01）不全面重做、不重复已通过模块、不追求历史遗留一次性清零；唯一目标是尽快形成"可提交正式生产发布审批"的首批上线候选。
2. **A/B 二分**：A 类为"首批必须具备"，缺任一项则首批不成立；B 类为"可独立后置"，但**后置 ≠ 删除、后置 ≠ 破坏现有功能**，必须同时具备功能隔离、路由隔离、权限隔离与后续恢复方案。
3. **未验证能力不对外**：尚未完成可靠性验证的三违自动扣分及自动传导，不得作为"已完成能力"对外开放；人工考核闭环为首批唯一对外的三违考核通道。
4. **外部阻断不停技术工作**：权威 DDL / BASE 表 / 指纹 / 迁移账本 / 成文契约等外部交付缺失（WP-G 责任矩阵跟踪）不停其他技术工作，但也不得用自建 BASE 表或虚构 Schema 冒充权威底座。
5. **技术条件与生产准入分开**：首批"具备技术条件（技术候选）"仅代表代码与隔离验证到位；生产准入是否 `READY_FOR_PRODUCTION_RELEASE_APPROVAL` 由外部阻断清零 + 独立验收决定。

---

## 2. A 类：首批必须具备（冻结清单）

| # | A 类能力 | 承载组件 / 入口 | 验收口径（本轮/FIX01 回归） | Sprint-13 基线状态 | FIX01 本轮状态 |
| --- | --- | --- | --- | --- | --- |
| A1 | **PC 管理端 web-naive** | `安全看板vben/apps/web-naive`（Vite 构建 `build:naive`；真实浏览器 CDP） | 生产构建 exit 0；真实滑块登录；三业务闭环真实浏览器 E2E + 刷新保持 + DB 回读一致；角色权限差异正确；附件关联；构建产物无演示口令/测试凭据/测试环境地址；typecheck 区分新增/历史 | PASS_WITH_GAPS（构建 PASS、登录 PASS；三闭环 NOT_RUN；typecheck 229 未清零；2 chunk 含 `admin123`） | 见 §6（WP-E） |
| A2 | **Express 统一业务 API** | `server/`（Express；统一入口；`/api/*`、`/api/mobile/v1/*`） | 启动 + 健康检查 200；DB 连接失败 fail-closed；配置/秘密注入守卫；日志脱敏与审计 | PASS_WITH_GAPS（运行态隔离 PASS；线上只读未授权） | 见 §6（WP-F / WP-D） |
| A3 | **PostgreSQL 正式权威数据底座** | 腾讯云 PG（正式，只读口径，**本轮禁止连接/修改**）；隔离 PG `127.0.0.1:55432` 仅作验证 | 权威 DDL / BASE 表 / 指纹 / 账本 / 清单到位并经隔离库 fail-closed 重建比对一致（**外部交付**） | EXTERNAL_BLOCKED（8 类权威交付物全部缺失） | 见 §6（WP-G / WP-C） |
| A4 | **用户 / 员工 / 组织 / 岗位及权限** | `users`、`employees`/`employee_assignment`、`hse_org_unit`、岗位、RBAC 菜单/接口、数据范围 | 角色×资源×动作 HTTP 状态码 + DB 变化双验证；越权拒绝 DB 不得变化；同组织授权操作正常；未绑/离职/无组织 fail-closed；不扩大管理员权限 | PASS_WITH_GAPS（无 P0 越权；缺口 G-1~G-8） | 见 §6（WP-D） |
| A5 | **隐患 登记→整改→复核→关闭** | PC `web-naive` 隐患页 + Express 隐患路由 + `public.hazards`（R30 唯一主表） | 真实浏览器全链路 + 刷新保持 + DB 回读终态一致；越权/跨组织拒绝且 DB 不变 | 隐患主链 Sprint-12 PASS；Sprint-13 浏览器闭环 NOT_RUN | 见 §6（WP-E / WP-D） |
| A6 | **事故 登记→调查→处理→结案（含附件）** | PC 事故页 + Express 事故路由 + `accidentService` + 附件元数据 | 同上（登记→处理→调查→结案；附件关联业务记录；DB 回读一致） | Sprint-12 PASS；Sprint-13 浏览器闭环 NOT_RUN | 见 §6（WP-E / WP-D） |
| A7 | **三违 登记→整改→复核→人工考核闭环** | PC 三违页 + Express 三违路由 + `violationService`；**人工考核**为对外唯一考核通道 | 登记→整改→复核→关闭真实浏览器闭环 + 刷新保持 + DB 回读一致；人工考核结果可查；**自动扣分/自动传导不对外开放**（见 §4 隔离） | 人工主链 PASS；自动扣分子链 PASS_WITH_GAPS | 见 §6（WP-E / WP-B） |
| A8 | **文件上传与 COS / 文件元数据管理** | Express 附件/上传路由 + COS（隔离不可用则本地/模拟模式）+ PG 元数据 | 上传成功并关联正确业务记录，DB 回读元数据与业务关联一致；对象键防穿越、大小/MIME/魔数校验、预签名 TTL 钳制；缺 COS 配置 fail-closed/受控降级 | PASS_WITH_GAPS（附件接口与守卫单测 PASS；线上 COS 最小权限未核查） | 见 §6（WP-E / WP-F） |
| A9 | **审计日志** | 审计中间件 + 审计表/结构化日志（requestId） | 登录/写操作落审计；日志不含口令/token 明文；可检索 | PASS_WITH_GAPS（审计写入路径存在；成文规范缺失） | 见 §6（WP-F） |
| A10 | **备份 / 恢复 / 发布回滚能力** | `deploy/tests/sprint13/*` 门禁 + 发布脚本 + 原生 Node 运行方式 | 隔离库备份→恢复逐表 identical + 指纹自测；原生 Node 发布→失败关闭→回滚→重启指纹一致；正式部署方式按原样验证（不得为测试改架构） | PASS_WITH_GAPS（隔离闭环 PASS；PITR/加密/异地/Compose/线上只读 NOT_RUN） | 见 §6（WP-F） |

> A3 为**外部依赖**：其技术候选的"底座口径"以隔离库验证 + 代码内约束为准；权威 Schema/指纹/账本/清单交付前，首批**不具备**生产发布审批条件（见 §6 与 `SPRINT13FIX01-PRODUCTION-BLOCKERS.md`）。

---

## 3. B 类：可独立后置（冻结清单）

| # | B 类后置项 | 后置原因 | 功能隔离 | 路由隔离 | 权限隔离 | 现有功能是否保留 | 后续恢复/解锁条件 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | **微信小程序真机正式发布** | 真机/模拟器/真实 `wx.code` 上游/生产边缘 v1 路由未验证；`/summary` 缺列等未闭环 | 小程序侧代码与 Express v1 接口保持现状，不进首批发布清单；旧链路不下线 | `/api/mobile/v1/*` 仅保留既有实现，不新增开放入口；生产边缘 v1 路由保持未放开 | 移动端绑定/身份守卫维持现状 fail-closed；无新授权 | 保留（不改 D 盘小程序；不删接口/页面/表） | 真机全流程 + 模拟器 + `/summary` 缺列消除 + 合法域名/证书 + v1 边缘路由 + 灰度/回退预案 + 用户书面批准独立阶段发布（见 Sprint-13 `SPRINT13-MOBILE-DEFERRED-ITEMS.md`） |
| B2 | **旧 H5 全量迁移** | 前端仍全量调用旧 `/api/mobile/*`（71 处），0 处 v1；旧会话模型仍在线；H5 主机侧状态未实证 | H5 前端不纳入首批交付；保持现网旧链路只读运行，不新增接入 | 新 Express v1 不对 H5 做切流；旧 H5 路由保持现状 | 旧 H5 会话模型维持现状，不扩大授权 | 保留 | H5 前端全量迁移到 Express v1 + 主机侧部署核实 + 边缘放开 v1 + 用户书面批准 |
| B3 | **旧 Worker 迁移（Cloudflare Worker / 旧域名链路）** | 旧 Worker 仍在 H5 边缘提供反代；与 Express v1 并行；关闭需先完成移动端 v1 全量切流 | 不进首批；**不得关闭旧 Worker/旧域名**（避免破坏未迁移的移动端） | 旧 Worker 路由保持现状；新链路不依赖旧 Worker | 旧 Worker 鉴权维持现状（401 行为不变） | 保留 | 移动端 v1 全量切流 + 边缘路由放开 + 回退预案验证后，再评估下线/迁移；按 D6 Outbox/Worker 契约验收 |
| B4 | **未完成可靠性验证的三违自动扣分及自动传导** | 经理岗 `driver_three_violation/driver_monthly` 台账未交付（EXTERNAL_BLOCKED）；补偿/并发/恢复等可靠性验证状态见 WP-B 结论；未验证能力不得作为已完成能力对外开放 | 自动扣分事件消费与自动传导不作为首批对外承诺能力；首批三违考核仅走人工考核闭环；详见 §4 | 自动考核相关管理/触发入口不对外开放（不得在首批发布说明/菜单/对外文档中作为可用能力宣传）；既有代码与事件表保留不做删除 | 自动考核相关特权操作不授予首批普通角色；仅后端/隔离测试可见 | 保留（不删代码、不删表、不回退 Sprint-13 修复） | 见 §4 恢复条件：WP-B 修复与隔离实测 PASS + 经理岗台账权威定义到位（或书面豁免）+ 候选迁移审批入账本 + 独立验收签字后，方可评估对外开放 |
| B5 | **不影响首批闭环的历史类型债与体验优化** | 229 条 typecheck 历史类型债（主要在 cockpit/assessment 等非首批主链模块）；chunk 体量提示；体验优化 | 不阻塞首批；只修本轮触及代码造成的新增错误，不为清零大范围改无关模块 | 无 | 无 | 保留 | 分阶段治理或书面豁免（见 WP-E typecheck 清单） |

### 3.1 后置不删除、不破坏现有功能的硬约束（回归边界）

- **不删除**：不改动、不删除 B 类相关源码、路由、数据库表/列、测试用例、既有配置与脚本。
- **不破坏**：全量 Jest 回归必须保持与基线同等或更高通过数（不因本轮修复引入回归）；既有接口契约/响应形态向后兼容。
- **不触碰**：不修改 D 盘微信小程序；不改 `main`；不合并 PR #7；不覆盖 Sprint-08~13 历史证据与交付包；不改写 Sprint-13 已通过模块的语义（只做本轮聚焦修复）。
- **可回退**：所有本轮新增候选迁移均为候选（`pending-approval/`），带 rollback；不写入正式迁移账本。

---

## 4. 未验证自动考核能力（三违自动扣分及自动传导）隔离方案

| 维度 | 隔离措施 |
| --- | --- |
| 对外能力口径 | 首批发布范围说明书、菜单与对外文档中，三违考核**仅声明"人工考核闭环"**；自动扣分/自动传导列为"未验证/后置能力"，不得作为已完成能力对外开放 |
| 功能隔离 | 自动扣分事件（`hse_assessment_event_log` 及其补偿/重试/领取状态机）与自动传导（含经理岗 driver 台账依赖）保持代码与表结构存在，但不作为首批交付承诺；不新增对外开放入口 |
| 路由隔离 | 不新增面向首批用户的自动考核触发/查询/管理路由；既有自动考核相关管理接口不纳入首批验收/发布清单，不在首批菜单中开放 |
| 权限隔离 | 自动考核相关特权操作不授予首批普通角色（尤其不扩大 admin/hse_manager 权限）；人工考核由既有授权角色按现有人工闭环操作 |
| 数据隔离 | 自动扣分不产生对外可见的考核得分变化，除非经人工考核确认；严禁手工 INSERT 扣分记录制造通过 |
| 依赖外部 | 经理岗自动考核依赖 `driver_three_violation/driver_monthly` 台账——**EXTERNAL_BLOCKED**，保持关闭/隔离，不虚构数据 |
| 恢复方案 | 解锁条件全部满足后方可恢复对外：(1) WP-B 修复（失败状态更新/重试次数/下次重试时间/错误记录、并发领取防重、幂等不重复扣分、进程中断重启补偿、DB 短暂断连恢复、撤销/重开/重关一致性）在隔离 PG 真实 SQL 实测 PASS；(2) 扣分记录/快照/事件状态事务边界明确（单事务原子或明确幂等+状态机+补偿并披露剩余风险）；(3) 经理岗权威台账到位或书面豁免自动传导；(4) 候选迁移审批入正式账本；(5) 独立验收签字。恢复时按"功能开关 + 角色授权 + 公告"三步灰度开放 |

---

## 5. 首批上线技术条件判定口径（技术候选层面，非生产授权）

| 判定项 | 通过条件 | FIX01 结论 |
| --- | --- | --- |
| A1~A10 技术候选 | A 类每项均有本轮实测证据（命令+退出码+日志），阻断级缺口清零或明确披露 | 见 §6 / `SPRINT13FIX01-RELEASE-READINESS.md` |
| 全量回归 | 全量 Jest PASS；新增专项（三违并发/补偿、迁移 up/down、权限 HTTP+DB、PC 真实闭环、备份恢复/回滚）PASS 或有据披露 | 见 §6 |
| 外部阻断 | 权威 DDL/BASE/指纹/账本/清单/契约到位（A3） | **未满足（外部阻断）** |
| 生产准入 | 上述全部满足 + 独立验收签字 | 见 `SPRINT13FIX01-RELEASE-READINESS.md` |

---

## 6. FIX01 集成回填（六线合并 + 全量回归后）

| 项 | FIX01 结果 |
| --- | --- |
| 候选坐标 | `integration/hse-sprint13-fix01-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`（tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，parent `8cfd53aaae317137937c6b639b27dc9e9f538800`）；相对基线 15 files / +966 / −259 |
| 全量 Jest | 166 suites / 2778 tests PASS，exit 0，75.08s（`logs/jest-full-sprint13fix01-final.log`） |
| WP-B | **PASS_WITH_GAPS**（`42883` 修复、`FOR UPDATE SKIP LOCKED` 领取、幂等/并发/stale/断连实测；单事务合并、SIGKILL 端到端等 NOT_RUN；经理岗台账 EXTERNAL_BLOCKED） |
| WP-C | **PASS_WITH_GAPS**（迁移链往返/幂等/down/再 up/失败注入/补偿候选链 PASS；rollback 未发现缺陷；空库 bootstrap EXTERNAL_BLOCKED；候选 EXTERNAL_APPROVAL_REQUIRED） |
| WP-D | **PASS_WITH_GAPS**（G-3/G-5/G-7/G-8 PASS；G-2/G-4/G-6/G-7 余量；G-1 NOT_RUN 待业务裁定；聚焦 Jest 8/121） |
| WP-E | **PASS_WITH_GAPS**（构建 exit 0；真实滑块登录；三条真实浏览器 UI 闭环 PASS；角色差异；附件关联本地磁盘；dist 无默认演示口令/隔离地址；typecheck 229→229 历史债；COS NOT_RUN） |
| WP-F | **PASS_WITH_GAPS**（原生 Node 运行态/健康、DB 失败 fail-closed、守卫 26 断言、备份恢复 identical、指纹自测、回滚重启一致、日志脱敏/审计 PASS；Compose 运行态 NOT_RUN（正式编排 `deploy/docker-compose.production.yml`）；生产只读 EXTERNAL_BLOCKED） |
| WP-G | **EXTERNAL_BLOCKED**（窗口内无新权威交付；D1a/D1b/D2/D3/D4/D7 P0 缺失，D5/D6/D8 P1 缺失） |

### 6.1 A1~A10 逐项 FIX01 结论

| # | A 类能力 | FIX01 结论 | 说明 |
| --- | --- | --- | --- |
| A1 | PC 管理端 web-naive | **PASS_WITH_GAPS** | 见 WP-E |
| A2 | Express 统一 API | **PASS_WITH_GAPS** | 隔离运行态/健康/守卫 PASS；生产只读未授权 |
| A3 | PostgreSQL 正式权威数据底座 | **EXTERNAL_BLOCKED** | 外部 D1a/D1b/D2/D3/D4 未交付；空库 bootstrap 阻断；候选迁移未入账本 |
| A4 | 用户/员工/组织/岗位及权限 | **PASS_WITH_GAPS** | G-3/G-5/G-7/G-8 PASS；G-1 待业务裁定；G-2/G-4/G-6 余量 |
| A5 | 隐患闭环 | **PASS**（隔离） | 真实浏览器 UI：新增→整改→提交复查→复核→关闭；`hazards.id=4 closed` |
| A6 | 事故闭环+附件 | **PASS**（隔离） | 真实浏览器 UI：登记→调查→措施→验证通过→结案；`accidents.id=3 已结案`；附件关联（本地磁盘模式） |
| A7 | 三违 人工考核闭环 | **PASS**（隔离，人工通道） | 真实浏览器 UI：登记→整改→复查合格→关闭；`violation_records.id=3 已关闭`；自动考核不对外 |
| A8 | 文件上传与 COS/元数据 | **PASS_WITH_GAPS** | 本地磁盘模式 + 元数据关联 + 权限守卫 PASS；COS 真实对象 NOT_RUN |
| A9 | 审计日志 | **PASS_WITH_GAPS** | 结构化脱敏日志 + `sys_operation_log` 审计写入；D7 成文规范缺（外部） |
| A10 | 备份/恢复/发布回滚 | **PASS_WITH_GAPS** | 隔离备份恢复 identical、回滚重启一致；Compose 运行态 NOT_RUN；PITR/加密/异地 NOT_RUN |

### 6.2 B1~B5 隔离落地确认

- B1 小程序 / B2 旧 H5 / B3 旧 Worker：代码、路由、表、测试均未删改；未做真机/切流/关闭旧 Worker；不进首批发布清单。
- B4 三违自动扣分及自动传导：**未对外作为已完成能力**；经理岗台账 EXTERNAL_BLOCKED 保持隔离；后端隔离实测结论为 PASS_WITH_GAPS（见 WP-B）；对外唯一三违考核通道为人工考核闭环（A7）；解锁条件见 §4。
- B5 历史类型债：229 条保持不变（本轮触及文件 0 新增），未大范围改无关模块。

### 6.3 首批技术条件与生产准入

- **技术判定 `PASS_WITH_GAPS`**：A 类 10 项中 9 项取得隔离实测证据（A5/A6/A7 为 PASS；其余 PASS_WITH_GAPS），A3 外部阻断。
- **生产准入 `NOT_READY`**：外部 P0 交付未到位（B-01~B-07）、正式 Compose 运行态未验证（B-08）、生产只读无授权（B-09）、ChatGPT 独立验收待进行。
- **终态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**。详见 `SPRINT13FIX01-RELEASE-READINESS.md`、`SPRINT13FIX01-PRODUCTION-BLOCKERS.md`、`SPRINT13FIX01-EXECUTIVE-SUMMARY.md`。