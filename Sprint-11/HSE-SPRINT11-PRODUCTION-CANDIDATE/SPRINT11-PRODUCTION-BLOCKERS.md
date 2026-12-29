# Sprint-11 生产阻断项清单（SPRINT11-PRODUCTION-BLOCKERS）

- 生成时间：2026-12-29（Asia/Shanghai）
- 用途：逐条列出当前**尚未关闭**、进入正式生产发布审批前必须解决或取得外部输入的事项
- 状态词表：`PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED`
- 结论：**以下阻断项未全部关闭之前，不得宣称 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`。**

## 0. 阻断项总表

| 编号 | 级别 | 阻断项 | 当前状态 | 证据（报告/文件） | 责任方（建议） | 关闭判据 |
|---|---|---|---|---|---|---|
| B-01 | **P0** | 双底座权威 Schema / 接口契约不存在，无法做权威兼容比对 | **EXTERNAL_BLOCKED** | `SPRINT11-DB-AUTHORITY-COMPATIBILITY.md`；`evidence/wp-b-db-authority/` | 数据架构权威方 / 外部 | 提供可核验的 88 表权威 Schema 指纹、权威 DDL、迁移账本、接口契约，并在隔离库重跑比对 |
| B-02 | **P0** | 事故附属台账迁移仅处于 `pending-approval`，未走生产变更审批、未在生产执行 | **未执行（待审批）** | `SPRINT11-ACCIDENT-E2E.md`；`server/sql/pending-approval/20261229_accident_aux_tables.sql` | 发布负责人 + DBA | 完成生产变更审批留痕；在预发/生产备份后执行并回滚预演；核验 `GET /api/accidents` 不再 503 |
| B-03 | **P0** | 三违自动扣分未产生扣分行（规则引擎适配器未落库） | **NOT_RUN** | `SPRINT11-VIOLATION-E2E.md` §七；`evidence/wp-a-accident-violation/` | 后端考核引擎负责人 | 在对齐后的在役 schema 上复测 `VIOLATION_CREATED`，产出 `hse_assessment_deduction` 行与事件日志；验证扣分幂等 |
| B-04 | **P0** | 迁移账本与在役 Schema 漂移：空库运行正式账本失败、隔离 dump 缺列/缺表 | **FAIL（空库账本） / 漂移已证** | `SPRINT11-DB-AUTHORITY-COMPATIBILITY.md` §3；`evidence/wp-b-db-authority/formal-ledger-*` | 后端数据层 + DBA | 权威迁移账本可在空库按序 `--up` 成功；或在生产基线库上生成可复现的 schema 指纹基线 |
| B-05 | P1 | 小程序端不可达生产：身份模型、附件模型、公共层缺失、硬编码域名；真机/开发者工具未联调 | **NOT_RUN / PASS_WITH_GAPS（静态评估）** | `SPRINT11-MINIPROGRAM-READINESS.md` | 小程序前端 + 后端移动端接口 | 完成 wx.login code→wechat-auth、附件 attachmentId+签名 URL、公共层、域名外置；真机跑通主要页面 |
| B-06 | P1 | H5 移动端运行时未核对（`/opt/h5-mobile` 本机不存在） | **NOT_RUN** | `SPRINT11-MINIPROGRAM-READINESS.md` | 运维 / 移动端 | 在目标主机核对 `/opt/h5-mobile` 产物与后端一致性 |
| B-07 | P1 | Docker Compose 编排的部署与回滚未实测（本机无 Docker） | **NOT_RUN** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §应用回滚 | 运维 | 在具备 Docker 的预发环境执行 compose up/down/rollback 并留证 |
| B-08 | P1 | 迁移回滚 clean `down→up` 未覆盖（空库 `001` 需 `public.users`） | **PASS_WITH_GAPS** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §迁移回滚 | 后端数据层 | 在真实基线库上完成全链 down→up 演练并逐表比对 |
| B-09 | P1 | 跨组织 `assign/review` 路径未补测；`/api/site-mgmt/grid-records` inspector 路径报 `column e.employment_relation does not exist` | **PASS_WITH_GAPS** | `SPRINT11-DATA-ISOLATION.md` §5 | 后端 + 数据层 | 补齐列或修正查询；补测跨组织 assign/review 403/200 与库内回读 |
| B-10 | P2 | PC 端：`typecheck` 未跑；浏览器写操作（事故登记/三违整改）未走 UI；`/api/core/menus` 500；首次路由编译需点“重试” | **PASS_WITH_GAPS** | `SPRINT11-PC-INTEGRATION.md` §5、§10 | 前端 + 后端 | 跑 `pnpm typecheck` 并清零；修复 menus 缺列后复验 `/api/core/menus` 200；浏览器补写操作 E2E |
| B-11 | P2 | 隔离支撑表漂移导致三违扣分/考核引擎无法验证（`hse_assessment_category_limit.target_role`、`hse_assessment_score.metric_id` NOT NULL、`hse_assessment_event_log` 缺失） | **NOT_RUN（根因）** | `SPRINT11-VIOLATION-E2E.md` §七；`SPRINT11-PC-INTEGRATION.md` §6.2 | 后端数据层 | 以权威迁移补齐考核支撑表后重跑 |
| B-12 | P2 | 可观测性无外部 APM；COS 审计无生产凭据（fail-closed 已验）；配置隔离部分项为只读核查 | **PASS_WITH_GAPS** | `SPRINT11-BACKUP-RESTORE-ROLLBACK.md` §日志/监控、COS | 运维 + 安全 | 明确生产 APM/日志汇聚方案；补 COS 真实凭证只读核验（受控环境） |

> 说明：`NOT_RUN` 与 `EXTERNAL_BLOCKED` 一律不计为 PASS；本清单不含已关闭项（A1 事故闭环、Git 可追溯性、PC 前端构建/浏览器读回显、跨组织读写隔离主体、备份恢复等）。

## 1. P0 阻断详述（为什么不能跳过）

### B-01 双底座权威 Schema / 接口契约缺失 — EXTERNAL_BLOCKED

- **已尝试（只读）**：全面检索本地工作区（G 盘主目录、F 盘 Sprint-10/11 工作区、旧 worktree）、HSE 裸仓库与 GitHub 远端各分支、公开证据仓库 `HSE-R34-production-delivery-public`，均**未找到**任务书所指的权威交付物：88 表权威 Schema 指纹、权威 DDL、迁移账本、双底座接口契约。R35 的 `BASE-IDENTITY-DDL-REVIEW.md` 自证 BASE `users/employee` 九项为 `NOT_CONFIRMED / EXTERNAL_APPROVAL_REQUIRED`。
- **现存只是代码内嵌的局部契约**：`server/db/migrations/schema-contract.json`（SHA256 `8da5af846b5190f0a59565a557a5ece850102354f605659d12fd88c8fc63ba46`，仅 7 张 R04 Outbox/附件表）、`server/constants/r03Contracts.js`、`syncOutboxService.js`、`feishuOutboxWorker.js`（只写 outbox/external_record_map/审计日志，未见飞书→业务表反向写，但未成文契约）、`attachmentStorage.js`。
- **为什么不能用隔离 Schema 顶替**：Sprint-10 的 88 表隔离 Schema（指纹 `4a8da9d271ba0ffecc410437c7013b74975cfe95ea87aed26fb6223ce360584d`，88 表/1644 列/519 索引/3001 行）来源于 Sprint-10 的 ignored-error 重建流程（`unified_schema.sql` 引用未建表 `file_records`、`sprint10_violation_records_source_type.sql` 引用不存在的 `violation_records`、`migrate_rbac.sql` 列数不匹配），**不能**宣称权威。
- **需要的输入**：权威方提供 ①88 表权威 Schema 指纹/DDL；②迁移账本（顺序+已应用记录）；③双底座读写契约（Outbox/飞书只读副本/COS 附件元数据边界）；④`users/employee` 等 BASE 表定义确认。取得后按 WP-B 报告的方法在隔离库重建并对比指纹差异。

### B-02 事故附属台账候选迁移（待生产审批）

- **现状**：候选迁移 `20261229_accident_aux_tables.sql` + 回滚脚本仅位于 `server/sql/pending-approval/`；隔离库 `test_hse_sprint11_e2e` 实测 `apply → rollback → apply` 成功，事故 id=2 全链闭环 PASS。
- **风险**：在未应用该迁移的生产库上，事故模块 service 会 fail-closed 返回 `503 SCHEMA_NOT_READY`（缺 `accident_attachments`/`accident_versions`），这是预期保护而非静默降级；但意味着**事故功能在生产不可用**。
- **关闭判据**：生产变更审批（含回滚预案与窗口）→ 生产备份 → 执行迁移 → 冒烟 `GET /api/accidents` 200、上传附件元数据回读、版本/审计落库 → 留痕。

### B-03 三违自动扣分 NOT_RUN

- **实测**：三违业务闭环（登记→待复查→已关闭）PASS；但 `VIOLATION_CREATED` 规则引擎处理被阻断：`hse_assessment_category_limit` 缺 `target_role` 列；`hse_assessment_score.metric_id` NOT NULL 拒绝 `AUTO_TOTAL_SNAPSHOT` 快照行传 NULL；`hse_assessment_event_log` 表缺失。结果 `hse_assessment_deduction` 0 行，**未手工补扣**。
- **代码位置**：`assessmentScoringEngine.js`（类别上限/快照落库）、`ruleEngine/adapters/violationAdapter.js`、`assessmentEventService.js`。
- **关闭判据**：先解决 B-04/B-11 的 schema 对齐，再在隔离库（或预发）重跑三违登记→自动扣分，校验扣分行、规则依据、事件日志幂等与并发。

### B-04 迁移账本与在役 Schema 漂移

- 正式迁移账本 `node db\migrations\run-migrations.cjs --up` 在空库 **exit=1**：`001_r03_core_tables.sql` 报 `relation "public.users" does not exist`（回滚后仅剩 `schema_migrations`，ledger=0）。
- 迁移链盘点：`sql/*.sql`=15、`server/sql/*.sql`=132、`pending-approval`=2、`server/db/migrations/*.sql`=7（唯一入账本）、`tools/ningjin_hse_schema.sql`（MySQL 方言不可执行）。
- 隔离 dump（Sprint-10 模板）存在多处漂移：`menus` 缺 `is_deleted` → `GET /api/core/menus` 500；员工表缺 `employment_relation` → `/api/site-mgmt/grid-records` 报错；`hse_assessment_*` 约束/表缺失。
- **关闭判据**：获得权威迁移账本或在生产基线库取得真实 schema 指纹，生成差异清单并逐项补齐/回滚验证。

## 2. P1 / P2 待办（不阻断“提交独立验收”，阻断“正式发布审批”）

见 §0 表 B-05 ～ B-12。优先顺序建议：B-05（小程序）与 B-07（Compose）/B-08（回滚演练）→ B-09/B-10 → B-12。

## 3. 外部审批 / 外部输入清单

1. 权威 Schema & 契约（B-01）— 外部数据架构权威方；
2. 生产数据库迁移审批（B-02 + 任何 schema 对齐 DDL）；
3. 生产发布窗口与回滚预案签批（运维/发布负责人）；
4. 生产环境 COS / APM / 监控凭据的受控核验（B-12）；
5. 公开仓库交付物的 ChatGPT 独立验收结论（不等于生产准入）。

## 4. 引用

- `F:\hse-sprint11\deliverables\SPRINT11-DB-AUTHORITY-COMPATIBILITY.md`
- `F:\hse-sprint11\deliverables\SPRINT11-ACCIDENT-E2E.md`、`SPRINT11-VIOLATION-E2E.md`
- `F:\hse-sprint11\deliverables\SPRINT11-PC-INTEGRATION.md`
- `F:\hse-sprint11\deliverables\SPRINT11-DATA-ISOLATION.md`、`SPRINT11-MINIPROGRAM-READINESS.md`
- `F:\hse-sprint11\deliverables\SPRINT11-BACKUP-RESTORE-ROLLBACK.md`
- `F:\hse-sprint11\evidence\wp-b-db-authority\MANIFEST.txt`（及该目录内其余证据）
- 全量 Jest：`F:\hse-sprint11\logs\jest-full-sprint11-final.log`（165/2766 PASS）