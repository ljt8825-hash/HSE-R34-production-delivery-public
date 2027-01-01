# HSE-EXTERNAL-GATE-HANDOFF-01 · BIF-02 生产上线阻断清单（修正版 · 只读证据审计）

> 本文件为 HSE-EXTERNAL-GATE-HANDOFF-01 交付包内对 BIF-02（HSE-BUSINESS-INTEGRATION-FRONTEND-02）任务 F 清单的**坐标与阶段口径修正版**。原 BIF-02 交付目录文件未被修改；本修正版仅用于纳入外部门禁交接材料。所有本机/隔离测试与构建 PASS **均不构成生产验证通过**；生产状态保持 **`PRODUCTION_NOT_READY`**。

## 0. 审计口径与基线（修正后坐标）

| 项 | 内容 |
| --- | --- |
| 任务 | HSE-BUSINESS-INTEGRATION-FRONTEND-02 · 任务 F（只读证据审计）；本包为 HSE-EXTERNAL-GATE-HANDOFF-01 修正交付 |
| 仓库 | `ljt8825-hash/HSE` |
| 审计性质 | **只读审计**。未修改代码仓库、未连接生产 DB、未访问生产服务器、未安装软件、未执行生产 DDL/DML/部署/切流/回滚。 |
| BIF-02 候选工作树 | `F:\hse-production-acceleration-01\worktrees\business-integration-frontend-02` |
| BIF-02 候选分支 | `integration/hse-business-integration-frontend-02` |
| BIF-02 最终候选 HEAD | `6b16b47fd60f37a439ec71f79b38190dfc1b981e`（Tree `eb101dd687c8b6a92746671901183d98316b359e`，Parent `af6d8fed7ed95cfaa060b8a1b9938565b3fd70bf`） |
| 固定代码基线 | `8370f5c59f39ab80667ddda64691bdde61f75862`（Tree `393864a39e0ecd09949855c193548c34c0e317dd`） |
| 固定文档基线 | `917cd34771dc063c3ff6d00f5cd906252d3fd2ba`（Tree `404bcefe6136c10232e2903aace7cdc4fea45fd5`） |
| 交接工作树 | `F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01`（分支 `integration/hse-external-gate-handoff-01`，其 HEAD 同为 `6b16b47f`；后续交接任务代码提交可在此分支前进，但 BIF-02 文档坐标固定引用 `6b16b47f`） |
| 提交链（新→旧，历史父链说明） | `6b16b47f`（最终候选 HEAD / Tree `eb101dd6`）→ `af6d8fed`（Tree `f9773d86`，浏览器 E2E 与 API E2E 绑定提交）→ `98e2afbe`（Tree `8d9ba05e`，personnel-insurance 时钟冻结）→ `917cd347`（**固定文档基线**，非本轮 HEAD）→ `8370f5c5`（**固定代码基线**）→ `093b92a1`（RG03 历史代码提交，仅作历史父链记录）→ `c423e1cd`（RG02）→ `69eb16d8`（RG01 文档）→ `84ebfeef978f4463885437c6ce66de6ab7103a31`（更早历史基线，仅作历史父链记录，**不是本轮固定基线**） |
| 前序门禁证据 | RG02/RG03：`worktrees\business-integration-frontend-02\docs\release-gate-02\`、`worktrees\candidate\docs\release-gate-03\`；PA01 台账：`deliverables\PA01-EXTERNAL-APPROVAL-MASTER-LEDGER.md`；本地隔离证据：`F:\hse-local-test\deliverables\upload-staging\RELEASE-GATE-02|03\`、`BUSINESS-INTEGRATION-FRONTEND-02\` |
| 固定状态 | 技术状态 `PASS_WITH_GAPS`；生产状态 **`PRODUCTION_NOT_READY`**；是否具备进入正式生产发布审批条件：**否**；最终交付状态 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`。 |

> **口径护栏（贯穿全清单）**
> 1. 本机 PG、本机合成库、本机 Mock 飞书、Windows 等价进程/静态校验、前端生产构建 PASS、本机真实浏览器 E2E（系统 Chrome+Vite+Express+隔离 PG），**均不得写成生产验证通过**；生产状态只能标注 `PRODUCTION_NOT_READY` / `EXTERNAL_APPROVAL_REQUIRED` / `NOT_CONFIRMED` / `NOT_RUN`。
> 2. 证据位置给出精确文件/提交/报告章节；在候选工作树、上一轮交付、前序门禁证据中均查不到对应生产证据的，明确写 **“未核实 / 无证据”**。
> 3. 本清单不授权任何生产变更，不宣布生产 READY；代码通过、报告完成、隔离实测 PASS、证据上传成功均不等于生产准入或独立验收通过。
> 4. 坐标口径：`917cd347` 为**固定文档基线**，不再作为本轮 HEAD；`8370f5c5` 为**固定代码基线**；`6b16b47f / eb101dd6` 为 BIF-02 最终候选 HEAD/Tree；`093b92a1`、`84ebfeef` 仅保留在历史父链说明中。

## 1. 阻断清单总表（13 个领域逐项收敛）

| 编号 | 领域 | 阻断简述 | 本机可解决 | 需责任方 | 是否阻断正式上线 | 关联前序编号 |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | 生产 PG 实际版本 / Schema / 表结构指纹 | 生产 PG 版本、扩展、权限、Schema 对象与表结构指纹无只读基线；本机 PG17 隔离实例不能替代 | 否（仅本机侧可补只读 SQL 模板） | DBA + 运维（只读账号） | **是（硬门禁）** | RG03 P1-1；PA01 DBA-3/DBA-5；RG02 Task E-1~E-5 |
| B-02 | 生产迁移基线与迁移账本 | 生产库迁移基线起点、账本登记、SHA256、顺序、上下滚与回滚执行记录未核实；未在生产备份克隆库做 001→014 全链演练 | 否（本机合成库迁移演练仅为本机证据） | DBA + 运维（预发环境） | **是（硬门禁）** | RG03 P0-1/P1-2；PA01 DBA-4/DBA-6 |
| B-03 | 正式 DB 备份 / PITR / 恢复演练 | 腾讯云自动备份策略、PITR、保留期、异地加密与隔离恢复演练均 `NOT_CONFIRMED`/`NOT_RUN`；本机 `pg_dump` 不冒充云备份/PITR | 部分（本机备份/恢复脚本与合成库验证已完成） | DBA + 运维（云控制台只读授权 + 隔离恢复实例） | **是（硬门禁）** | RG03 P0-2；PA01 DBA-7/DBA-8/DBA-9；RG02 Task E-6~E-9 |
| B-04 | 生产 TLS 证书链与服务端身份验证 | 生产域名证书链、有效期、监听端口、Nginx upstream 与服务端身份校验未只读核实；代码侧 TLS fail-closed 策略已就位但生产未验证 | 否（代码策略本机可核查；生产证书/主机未核实） | 运维（主机/Nginx/证书） | **是（硬门禁，面向公网服务时）** | RG03 P1-4；RG02 Task E-14~E-17 |
| B-05 | 新旧隐患数据关系及迁移审批 | 三代隐患结构并存；`hazards` 与 B 代 `hazard_record`/整改台账双轨；A↔B 无声明式外键、仅代码层 JOIN；关联列、事故辅助台账 DDL 在 pending-approval 未审批；业务权威口径未定；合成库无 B 代数据，A→B 关联完整性不可评估 | 否（禁止擅自合并/加列/迁移；权威表未裁定） | 业务负责人 + DBA（迁移审批） | **是（隐患/事故多模块首发前）** | BIF01 G-1/G-2/G-5；D-1/D-2/D-3；E 审计 F-1~F-8/S-1~S-5/D-1~D-6/O-1~O-5 |
| B-06 | 旧 H5 直接写 Feishu 路径与切换方案 | 旧 H5 三违/网格巡查现场采集直写飞书主台账，与新 PG 为两个独立写入源；旧入口实际写入表集合未生产只读核对；切换/停写/历史迁移对账方案未签字 | 否（文档边界已收口；生产核对与业务签字缺失） | 业务负责人 + 运维（旧入口只读盘点） | **是（阻断完整首发与切流；最小首发可在排除相关业务后条件性规避）** | RG03 P0-3；RG02 Task D；BIF01 D-13 |
| B-07 | 小程序接口 / 认证 / 数据底座及迁移 | 小程序 `/api/mobile/*` 旧接口未迁完；Express 仅覆盖部分 `/api/mobile/v1/*`；逐页鉴权、数据权限、PG 持久化与页面验收未完成；不得擅宣小程序可用 | 否（迁移代码/验收需后续批次） | 业务负责人 + 研发 + 运维（旧入口只读核对） | **是（阻断小程序切流；最小 PC 首发可排除）** | RG03 P1-6；RG02 Task D 第 38 行；BIF01 D-13 |
| B-08 | PG→Outbox→Feishu 同步开关 / 幂等 / 重试 / 监控 | `FEISHU_SYNC_ENABLED` 默认关闭；真实飞书 API、独立测试凭据、限流/Token/超时/重试/幂等/对账未在真实外部环境验证；多数业务服务未入队 Outbox | 部分（本机 Mock Worker 运行态/并发/单实例已验证） | 双底座负责人 + 运维（飞书应用/凭据）；条件性阻断 | **条件性阻断**：PG-only 首发且业务书面接受飞书副本暂不更新时可条件性不阻断；开启真实飞书同步前必须关闭 | RG03 P1-5；BIF01 G-12；PA01 DB-1~DB-6 |
| B-09 | 正式用户 / 角色 / 权限与数据范围 | `hse-statistics` 等统计路由未见显式 `requireRole`/`requirePermission`；跨组织权限 D-1~D-6 保持关闭；正式账号域、角色映射、行级数据范围未在生产核对 | 否（权限码/角色映射需业务裁定后加固） | 业务负责人 + 安全/独立验收 | **是（权限安全硬门禁）** | BIF01 G-8；D-6；RG03 P0-3 边界 |
| B-10 | 正式生产部署 / 健康检查 / 回滚 / 运维责任 | 原生 Node+systemd 部署候选、readiness 探针、部署/回滚脚本本机静态/等价进程 PASS；Ubuntu systemd 真实启停、崩溃拉起、日志轮转、优雅退出、目标 Node 运行态 `NOT_RUN`；运维责任与主机基线缺失 | 部分（脚本/模板本机完成） | 运维 + 后端实施方（预发/目标主机） | **是（硬门禁）** | RG03 P1-3/P1-4/P1-7；PA01 OPS 组；RG02 Task A/E-10~E-13 |
| B-11 | 生产前后端真实运行态验证 | 真实 Express/PG、前端静态资源、Nginx 反代、健康门禁、业务冒烟、观察期均未在生产/预发真实环境执行；无生产运行态证据 | 否 | 运维 + 后端实施方 + 业务负责人（冒烟验收） | **是（硬门禁）** | RG03 §6/§8；PA01 WP-B 运行态验证 `EXTERNAL_BLOCKED` |
| B-12 | 用户验收 / 业务规则确认 / 正式发布审批 | 外部审批材料 `RECEIVED/VERIFIED=0`；D-1~D-15 业务规则待书面裁定；无业务验收签字、无独立验收回执、无用户正式生产发布批准 | 否 | 业务负责人 + 独立验收人 + 用户（发布总指挥） | **是（硬门禁）** | PA01 台账 2.1 节；BIF01 D-1~D-15；RG03 §4 |
| B-13 | 既有测试债务与看板生产数据就绪性（如实列示，不单独阻断最小首发） | BIF-02 后：人员保险 5 个日期敏感失败已修复（单文件 163/163）、真实浏览器点击级隐患闭环 E2E 已补（4/4）、server 全量 Jest 全绿（173/173 suites、2857/2857 tests）；剩余 25 项旧测试债务、全仓 229 处 typecheck 基线既有 TS 债务、首页只读看板生产数据源 `NOT_CONFIRMED` | 部分（本机可继续治理债务） | 研发（债务治理）；生产数据就绪性仍归 B-01/B-06 | 否（不单独阻断最小首发，但须如实列示，不得谎报全绿/生产可用） | BIF01 TEST_REPORT §4/§7；G-13；LEGACY-25-TEST-DISPOSITION；RG03 E3；BIF-02 任务 A/B/C/D |

## 2. 逐项阻断详情

### B-01 生产 PG 实际版本 / Schema / 表结构指纹

- **具体问题**：生产 PostgreSQL 实际版本（代码要求 PG16+，006 迁移使用 `pg_input_is_valid`）、扩展（`pgcrypto` 等）、连接角色权限、`public` Schema 对象清单、关键表/字段/约束/索引权威指纹均未取得只读基线；本机隔离实例为 PG 17（`127.0.0.1:55437`），不能代表生产版本与结构。
- **证据位置**：
  - 未核实/无证据：生产 `server_version`、`server_version_num`、`pg_extension`、`information_schema` 对象、Schema 指纹（生产只读会话未授权，未连接）。
  - 本机侧证据：`worktrees\business-integration-frontend-02\docs\release-gate-02\TASK-E-PRODUCTION-READ-ONLY-CAPABILITY.md` §2.1 E-1~E-5（最小只读 SQL 模板，状态均 `NOT_CONFIRMED`）；`docs\release-gate-02\TASK-G-PRODUCTION-BLOCKER-MATRIX.md` P1-1；`worktrees\candidate\docs\release-gate-03\TASK-PRODUCTION-BLOCKER-MATRIX.md` P1-1；`deliverables\PA01-EXTERNAL-APPROVAL-MASTER-LEDGER.md` DBA-3（权威 Schema 指纹）、DBA-5（全量表/字段/约束/索引权威清单）。
  - 代码约束：006 迁移 `server\db\migrations\006_r04_dual_deploy_audit_table.sql` 使用 `pg_input_is_valid`（PG16+ 函数）；RG03 迁移包装器可记录 `server_version/server_version_num/in_recovery`（`worktrees\candidate\docs\release-gate-03\TASK-A-PRODUCTION-MIGRATION-HARDENING.md` A5），但未连生产库。
- **是否本机可解决**：否。只读查询模板本机已备；实际版本/指纹采集必须在生产只读会话执行。
- **是否需 DBA/运维/业务负责人**：需 DBA（提供只读账号与 Schema 指纹权威口径）；运维（开放只读网络/会话）。业务负责人不直接参与本项。
- **需谁提供什么**：DBA 提供 PG 只读账号、生产实例标识（库名/主机/端口/实例 ID）、权威 Schema 指纹复算口径与工具；运维开放只读网络通道。
- **最小解除步骤**：① 授权只读会话 → 执行 E-1~E-5 只读查询并脱敏归档；② 核对版本 ≥16、扩展齐全、角色权限符合最小权限；③ 产出生产 Schema 对象清单与指纹，与本机候选结构逐项对照；④ 若版本 <16 或缺扩展，先在等价版本完成兼容补丁与验证（不改生产），再评估是否可纳入首发。
- **是否阻断正式上线**：**是（硬门禁）**。基线未核实前，后续迁移演练、对账、权限与运行态验证均无权威对照。

### B-02 生产迁移基线与迁移账本

- **具体问题**：生产库当前迁移基线起点、正式迁移账本（版本登记/SHA256/依赖顺序）、上下滚策略、正式/预发迁移与回滚执行记录未核实；未在从生产备份克隆的预发库执行 001→014 全链迁移，生产锁窗/耗时/数据保留/异常中断/回滚演练 `NOT_RUN`。
- **证据位置**：
  - 未核实/无证据：生产 `public.schema_migrations` 账本内容、生产迁移版本、迁移后指纹/行数、回滚演练记录。
  - 本机侧证据：`docs\release-gate-02\TASK-B-PRODUCTION-MIGRATION-SAFETY.md`；`worktrees\candidate\docs\release-gate-03\TASK-A-PRODUCTION-MIGRATION-HARDENING.md`（超时/TLS/备份重校验/身份核验）；RG02 矩阵 P0-1/P1-2；RG03 矩阵 P0-1/P1-2；本地隔离证据 `F:\hse-local-test\deliverables\upload-staging\RELEASE-GATE-03\logs\rg3-security-tests-result.json`（72/72 PASS，RG03 历史提交 `093b92a1`，隔离合成库）；PA01 DBA-4（权威迁移版本账本）、DBA-6（迁移与回滚执行记录）。
  - 代码：`server\db\migrations\run-production-migrations.cjs`（正式迁移包装器，默认拒绝、强制生产开关/预期库/host/备份 meta 校验/精确人工确认）。
- **是否本机可解决**：否。本机合成库迁移演练仅证明包装器门禁与本机 SQL 行为；生产克隆全链演练必须在授权预发环境。
- **是否需 DBA/运维/业务负责人**：DBA（迁移执行/账本登记/回滚预案）；运维（提供生产备份克隆的预发库与锁窗）。
- **需谁提供什么**：DBA 提供迁移基线起点、账本权威口径、回滚策略与签字位；运维提供隔离预发数据库与执行窗口。
- **最小解除步骤**：① 以生产备份克隆预发库；② 在预发执行 001→014 全链迁移并记录退出码/指纹/行数；③ 重复执行验证幂等；④ 做锁等待/耗时观测与异常中断/回滚演练；⑤ 历史数据保留与样本对账；⑥ DBA 签字归档迁移与回滚记录。
- **是否阻断正式上线**：**是（硬门禁）**。

### B-03 正式 DB 备份 / PITR / 恢复演练

- **具体问题**：腾讯云 PostgreSQL 自动备份策略、PITR 是否开启、WAL 保留/可恢复时间窗、备份保留期、异地加密存储、最近备份完整性与隔离恢复演练全部 `NOT_CONFIRMED`/`NOT_RUN`；本机 `pg_dump`/`pg_restore` 脚本不能冒充云备份或 PITR。
- **证据位置**：
  - 未核实/无证据：云控制台备份策略、PITR 状态、备份列表、恢复演练记录、COS 备份桶加密/访问策略。
  - 本机侧证据：`docs\release-gate-02\TASK-C-TENCENT-POSTGRES-BACKUP-RESTORE.md`；`worktrees\candidate\docs\release-gate-03\TASK-B-NATIVE-BACKUP-RESTORE-HARDENING.md`；RG02 矩阵 P0-2；RG03 矩阵 P0-2；`docs\release-gate-02\TASK-E-...md` §2.2 E-6~E-9；本地隔离证据 `upload-staging\RELEASE-GATE-03\logs\rg3-restore-success-report.json`、`backup-meta-example.json`；PA01 DBA-7（备份策略成文+恢复演练记录）、DBA-8/DBA-9（PITR/RPO-RTO）。
  - 代码：`server\scripts\native-pg-backup.cjs`、`native-pg-restore-verify.cjs`（TLS 统一、禁命令行密码、落盘二次复核、目标限定 loopback 非 5432 `test_*`、拒绝覆盖、不自动 DROP）。
- **是否本机可解决**：部分。备份/恢复脚本与合成库恢复验证本机已完成；云侧能力确认与隔离云端恢复演练不可在本机闭环。
- **是否需 DBA/运维/业务负责人**：DBA（备份策略/RPO-RTO/恢复演练口径）；运维（云控制台只读授权、隔离恢复实例）。
- **需谁提供什么**：云备份策略成文、PITR 状态与可恢复时间窗、最近备份校验结果、隔离恢复演练记录、异地加密口径。
- **最小解除步骤**：① 授权云控制台只读查看备份/PITR/保留期；② 在隔离实例用最近生产备份完成一次恢复演练并核对结构/账本/关键行数；③ 明确 RPO/RTO 与备份账号/加密策略；④ 归档演练记录与 SHA256。
- **是否阻断正式上线**：**是（硬门禁）**。无可恢复性证据前不进入生产迁移与部署窗口。

### B-04 生产 TLS 证书链及服务端身份验证

- **具体问题**：生产公网域名 TLS 证书链（主体/签发者/有效期/链完整度）、443/80/服务端口监听、Nginx `location`/`proxy_pass` 与上游身份、服务端证书校验策略未只读核实；代码侧已实现统一 TLS fail-closed（require/verify-full/CA 校验、缺 TLS/disable 拒绝），但生产实际配置与主机证书状态无证据。
- **证据位置**：
  - 未核实/无证据：生产证书链、有效期、监听端口、Nginx 脱敏配置、上游身份。
  - 本机侧证据：`docs\release-gate-02\TASK-E-...md` §2.4 E-14~E-17（只读命令模板）；RG02 矩阵 P1-4；RG03 矩阵 P1-4；代码 `server\scripts\lib\pg-tls-policy.cjs`（Node/libpq 统一 TLS 策略，见 RG03 技术报告 §2）。
- **是否本机可解决**：否。代码策略本机可核查；生产证书/主机/Nginx 必须由运维在授权只读窗口核实。
- **是否需 DBA/运维/业务负责人**：运维（证书/Nginx/主机/安全组）。
- **需谁提供什么**：证书主体/签发链/有效期、监听与反代配置（脱敏）、上游服务身份与端口、证书续期责任与到期告警安排。
- **最小解除步骤**：① 授权 SSH/控制台只读；② `openssl s_client`/`ss -ltnp`/脱敏 `nginx -T` 采集；③ 核对证书未过期、链完整、上游可达；④ 核对数据库连接侧 TLS 模式与 CA 配置符合 fail-closed。
- **是否阻断正式上线**：**是（面向公网暴露的服务硬门禁）**；若最小首发仅内网且经业务书面确认，可按实际暴露面重新评估，但当前无证据。

### B-05 新旧隐患数据关系及迁移审批

- **具体问题**：正式隐患写路径为 A 代 `public.hazards`；B 代 `hazard_record + rectification_task/rectification_action/review_record` 仍挂 `/api/hse/employee/hazard-records/*`、`/api/hse/hazard-rectification/*`；C 代 `hse_rectifications/hse_reviews/hse_tasks` 为更早工作流台账。A↔B 之间**无声明式数据库外键**，代码层仅通过 `hazards.hazard_source = 'inspection_record:<id>'` 等软关联/LEFT JOIN；`hazards.hazard_record_id/inspection_record_id` 关联列在 pending-approval 未落地；`accident_investigations` 等事故辅助台账 DDL 未审批（缺表写入口 503 fail-closed）；隐患/事故权威口径与历史数据处置规则未定。
- **E 审计事实引用（`analysis/E-LEGACY-HAZARD-DATA-RELATION-AUDIT.md`，仅核对事实/决策编号）**：
  - 三代结构已证实：A 代 `public.hazards`（正式台账，正式迁移链 010/012 维护，PC `/api/hazards`、移动 `/api/mobile/v1/hazard/*`、告警/看板/核心统计读写）；B 代 `hazard_record + rectification_task/action/review_record`（v64/v65/v66 历史扩展 SQL，不在 `run-migrations.cjs` 正式链）；C 代 `hse_rectifications/hse_reviews/hse_tasks`（历史工作流台账，仅历史链路聚合与趋势）。
  - A↔B 无外键；B 代四表对 employee/任务/隐患亦无 FK，仅代码层 LEFT JOIN；隔离库实测 `hazards` 仅 `fk_hazards_checker_id/fixer_id → employee`。
  - 隔离 PG 实测：点名三库八张表均存在但全空；约 102 个合成库中仅 4 个库 `hazards` 非零（合计 8 行），`hazard_record` 及 B 代闭环表均为 0；**A→B 孤儿/重复/无法映射在合成库上不可评估**（已如实标注）。
  - 统计口径：核心隐患数取 `hazards`；考核画像/风险画像/驾驶舱另读 `hazard_record`；未发现同一指标内 UNION 两代，但跨报表口径不一致风险存在。
  - 审计分类：已证实事实 F-1~F-8、技术建议 S-1~S-5、待业务决策 D-1~D-6、待 DBA/运维确认 O-1~O-5；**未自行裁定权威表、未认定任何旧表可删除**。
- **证据位置**：
  - `worktrees\business-integration-frontend-01\docs\business-integration-frontend-01\BUSINESS_GAP_REPORT.md` G-1（`server\services\hazardRectificationService.js:174,256,432,517-521,535,556`）、G-2（`server\sql\pending-approval\20261204_hazard_inspection_link.sql:4,15-33`；`inspectionHazardBridgeService.js:11-15,216-222,328-335`）、G-5（`server\sql\pending-approval\20261229_accident_aux_tables.sql:70`；`accidentService.js:83`）。
  - `BUSINESS_RULES_PENDING.md` D-1/D-2/D-3（待业务决策）；当前实现保持 `BUSINESS_RULE_PENDING`、不执行 pending DDL。
  - E 审计：`analysis\E-LEGACY-HAZARD-DATA-RELATION-AUDIT.md` 及 `.json`（F-1~F-8/S-1~S-5/D-1~D-6/O-1~O-5）。
  - 未核实/无证据：生产两套台账实际行数与对应关系、历史数据迁移方案与对账结果。
- **是否本机可解决**：否。任务边界禁止擅自合并表结构、加列或迁移数据；须先业务裁定再走正式迁移链。
- **是否需 DBA/运维/业务负责人**：业务负责人（权威表与口径裁定）；DBA（迁移审批/回填/历史数据方案）。
- **需谁提供什么**：业务书面确认隐患唯一权威表、旧台账归档/回挂边界、关联列迁移是否批准、事故辅助台账是否启用；DBA 据此出正式迁移与历史回填方案。
- **最小解除步骤**：① 业务裁定 D-1~D-6 并签字；② DBA 编制/审批正式迁移 SQL（入正式账本，不走 pending-approval 直连）；③ 在预发克隆库回填与对账；④ 补隐患/事故全链 E2E；⑤ 生产窗口执行并核对指纹/行数。
- **是否阻断正式上线**：**是（隐患/事故及依赖它们的统计模块纳入首发前必须关闭）**；最小首发（登录/权限/只读看板框架）可在不开放隐患/事故写入与统计承诺的前提下条件性规避。

### B-06 旧 H5 直接写 Feishu 路径与切换方案

- **具体问题**：旧 H5（grid-mobile-cloudflare）自 2026-09-18 起只写飞书多维表格主台账（base `WX9TbTqJKa7sywsgrU4cVoKdnXb`，表 `tbl5QiCv5Qbal044`，17 列），覆盖三违/网格巡查现场采集；旧 Worker 不连 PG、旧 server 零飞书依赖，两套之间无自动同步。新 PG 若同时开放同一业务将形成双写源；旧入口/旧 Worker 在生产实际写入的表集合未经只读核对；停写/冻结、历史迁移、行数/SHA/抽样对账与回滚方案未签字。
- **证据位置**：
  - `docs\release-gate-02\TASK-D-FIRST-RELEASE-DOUBLE-WRITE-BOUNDARY.md` §1、§2 首发范围表（三违、网格巡查、隐患、事故、培训、附件等逐项标“否（暂不进入首发）”）；§3 最小首发范围。
  - `docs\191副\project_memory.md:207-210`（旧 H5 冻结口径，见 Task D 引用）；RG03 矩阵 P0-3；BIF01 D-13。
  - 未核实/无证据：生产旧 H5 托管方式/版本、旧 Worker 进程与调度、实际写入飞书表集合、历史数据对账结果。
- **是否本机可解决**：否。文档边界已收口；生产只读盘点与业务签字缺失。
- **是否需 DBA/运维/业务负责人**：业务负责人（首发登记口径、旧入口停写/冻结、历史迁移与对账签字）；运维（旧 H5/Worker 控制台与进程只读盘点）。
- **需谁提供什么**：逐业务确认“旧 H5/旧 Worker 无同业务写入 + 历史数据不丢失 + 对账指标 + 重复判定键 + 回退方式 + 负责人签字”；旧入口部署/运行方式只读清单。
- **最小解除步骤**：① 只读盘点旧 H5/旧 Worker 实际写入目标；② 业务逐项签认首发边界；③ 对拟迁移业务编制字段映射/幂等键/导入/对账/回滚预案；④ 预发迁移与对账通过后再定切换窗口；⑤ 不以“旧入口保留”作为技术关闭理由。
- **是否阻断正式上线**：**阻断完整首发与旧入口切流**；最小首发（新 HSE PC 登录/认证/角色数据权限/只读看板框架）在排除三违/网格巡查写入、附件双写、Outbox→飞书后可条件性规避，但看板生产数据就绪性仍受 B-01/B-13 约束。

### B-07 小程序接口 / 认证 / 数据底座及迁移

- **具体问题**：小程序旧 `/api/mobile/*` 页面调用未完成迁移；Express `/api/mobile/v1/*` 仅覆盖 me/menus/activities/attachments 等部分接口；逐页鉴权、项目/乡镇/部门数据权限、PG 持久化、页面功能与业务流程验收未完成；小程序不得宣称可用或停用旧入口。
- **证据位置**：
  - 代码：`server\routes\mobileAuth.js`、`mobileV1.js`、`mobileV1Activities.js`、`mobileV1Attachments.js`、`mobileV1Legacy.js`、`mobileV1Profile.js`；`miniprogram\`（含 `miniprogram\miniprogram`、`spec`、`typings`）。
  - 文档：RG02 Task D 第 38 行（小程序 `/api/mobile/*`、`/api/mobile/v1/*` 页面暂不进入首发）；RG03 矩阵 P1-6；BIF01 D-13；RG02 技术报告 §4（小程序/COS/Cloudflare 联调 `NOT_RUN`）。
  - 未核实/无证据：生产小程序版本、旧接口实际流量、迁移页面验收记录、小程序数据权限生产核对。
- **是否本机可解决**：否。逐页迁移、鉴权/数据权限加固与真机验收属后续批次工作。
- **是否需 DBA/运维/业务负责人**：研发（迁移实现）；业务负责人（移动业务范围与验收口径）；运维（旧入口/域名只读核对）。
- **需谁提供什么**：逐页迁移清单、每页认证与数据权限要求、真机/真实账号验收记录、旧接口下线时间表。
- **最小解除步骤**：① 盘点小程序页面与后端接口映射；② 逐页迁到 Express `/api/mobile/v1/*` 并补鉴权/数据权限/PG 持久化；③ 真机与集成测试验收；④ 生产只读核对旧入口；⑤ 单独小程序切流审批。
- **是否阻断正式上线**：**阻断小程序切流与小程序相关首发**；最小 PC 首发可排除小程序后推进。

### B-08 PG→Outbox→Feishu 同步开关 / 幂等 / 重试 / 监控

- **具体问题**：`FEISHU_SYNC_ENABLED` 默认 `false`，Worker 启动 fail-closed 校验开关/DB/目标白名单/客户端模块；真实飞书 API、独立测试应用与凭据、限流/Token 刷新/超时/重试/幂等重放/死信与对账未在真实外部环境观测；除 `activity`/`induction_ledger` 外多数业务服务未见入队 `pg_sync_outbox`；飞书仅为只读展示副本，PG 为唯一正式权威源。
- **证据位置**：
  - 代码：`server\.env.example:174-178`（`FEISHU_SYNC_ENABLED=false`）；`server\app.js:669-674`（内嵌 Worker 双开关）；`server\workers\feishuOutboxWorker.js:1594-1595,1670`；`server\workers\outboxWorkerRuntime.js:72-73`；`server\scripts\run-outbox-worker.cjs:17,213`；`server\scripts\outbox-worker-healthcheck.cjs`。
  - 本机证据：RG03 Worker runtime 8/8、并发单实例 13/13（本机 Mock 飞书，`upload-staging\RELEASE-GATE-03\logs\worker-runtime-result.json`、`worker-concurrency-result.json`，RG03 历史提交 `093b92a1`）；BIF01 G-12；RG03 矩阵 P1-5；PA01 DB-1~DB-6（双底座权威契约未签字）。
  - 未核实/无证据：真实飞书租户/应用凭据、真实 API 成功率/限流/对账结果、生产 Outbox pending/dead/retry 与最老事件年龄监控。
- **是否本机可解决**：部分。本机 Mock 下的 Worker 心跳、消费、幂等重放、5xx 重试、断连恢复、单实例锁已验证；真实外部联调不可本机闭环。
- **是否需 DBA/运维/业务负责人**：双底座负责人（PG/飞书契约、幂等与对账口径签字）；运维（飞书应用/凭据/网络/监控接入）。
- **需谁提供什么**：独立飞书测试应用与凭据、目标表白名单 `appToken:tableId` 签认、真实 API 联调记录、Outbox 监控阈值与对账入口授权。
- **最小解除步骤**：① 开通独立测试飞书应用；② 在隔离环境跑真实 API 连通/写入/幂等/重试/对账；③ 补齐业务服务 Outbox 入队；④ 生产只读对账入口与监控看板接入；⑤ 业务书面确认飞书副本口径后，按受控开关分批启用。
- **是否阻断正式上线**：**条件性阻断**。PG-only 首发、`FEISHU_SYNC_ENABLED=false` 且业务书面接受飞书副本暂不更新时，本项可条件性不阻断；**一旦开启真实飞书同步，必须先关闭本项**。

### B-09 正式用户 / 角色 / 权限和数据范围

- **具体问题**：`server\routes\hse-statistics.js` 各端点未见显式 `requireRole`/`requirePermission` 中间件（对比 `routes\bi.js:27-31` 有权限码），任意已登录用户可能访问部分统计接口；跨组织权限 D-1~D-6 保持关闭；正式账号域、角色映射、行级数据范围（乡镇/部门/网格）未在生产核对；统计路由应使用的角色/权限码待裁定。
- **证据位置**：
  - 代码核查：`server\routes\hse-statistics.js:38-339`（Grep `requireRole|requirePermission|requireAuth` 命中 0）；`server\routes\bi.js:27-31`（对照）。
  - 文档：BIF01 G-8、D-6；RG03 技术报告 §8（D-1~D-6 保持关闭）；PA01 BIZ 组权限书面裁定项。
  - 未核实/无证据：生产用户/角色/权限清单、行级数据范围生效情况、越权探测结果。
- **是否本机可解决**：否。权限码/角色映射需业务裁定后再统一加固并补测试。
- **是否需 DBA/运维/业务负责人**：业务负责人（角色/权限码与数据范围裁定）；安全/独立验收（越权复核）；研发（加固实现）。
- **需谁提供什么**：各统计/业务端点预期角色与权限码、数据范围规则、正式账号域与角色对照表。
- **最小解除步骤**：① 业务裁定 D-6 及相关权限映射；② 后端补显式权限中间件与行级范围过滤；③ 补 403/越权单测与集成测试；④ 生产只读核对账号/角色/范围；⑤ 独立验收复核权限边界。
- **是否阻断正式上线**：**是（权限安全硬门禁）**。

### B-10 正式生产部署 / 健康检查 / 回滚 / 运维责任

- **具体问题**：原生 Node.js + systemd 部署候选（API/Worker unit、env 模板、readiness 探针、部署/回滚脚本、logrotate、健康 timer）本机静态校验与 Windows 等价进程 PASS；Ubuntu systemd 真实启动/启停/崩溃拉起/timer/日志轮转/SIGTERM 优雅退出、目标 Node 版本运行态 `NOT_RUN`；运维责任分工、主机基线（OS/Node/磁盘/旧进程）、部署回滚责任人未成文核实。
- **证据位置**：
  - 代码/模板：`deploy\native\systemd\hse-api.service`、`hse-outbox-worker.service`、`hse-api-readiness.service/.timer`、`hse-outbox-worker-healthcheck.service/.timer`；`deploy\native\env\*.env.example`；`deploy\native\scripts\deploy-release.sh`、`rollback-release.sh`、`validate-native-deploy.cjs`；`deploy\native\logrotate\hse-native.conf`。
  - 文档：`docs\release-gate-02\TASK-A-NATIVE-NODE-SYSTEMD-DEPLOYMENT.md`；RG03 矩阵 P1-3/P1-4/P1-7；RG03 技术报告 §4（静态 88/88、脚本行为 13/13，非 systemd 运行态；`systemdRuntimeStatus=NOT_RUN_WINDOWS_HOST`）；RG02 Task E-10~E-13；PA01 OPS 组。
  - 未核实/无证据：目标 Ubuntu 版本/内核/Node 版本与路径、systemd 实际状态、磁盘空间、旧 Node/PM2/旧 Worker 进程、回滚演练运行态记录。
- **是否本机可解决**：部分。脚本/模板/静态断言本机完成；主机与运行态验证必须在授权预发/目标主机。
- **是否需 DBA/运维/业务负责人**：运维（主机基线、systemd、部署执行、监控日志）；后端实施方（脚本执行/日志核对/问题定位）。
- **需谁提供什么**：目标主机 OS/Node/路径基线、systemd 与日志轮转运行态、部署/回滚责任人与值班安排、旧进程处置清单。
- **最小解除步骤**：① 授权预发 Ubuntu 22.04 + 目标 Node 版本主机；② 执行原生部署、启停、崩溃拉起、timer/logrotate、readiness 联动验证；③ 演练部署失败回滚与升级失败恢复；④ 明确运维责任与值班；⑤ 归档运行态日志与健康 JSON。
- **是否阻断正式上线**：**是（硬门禁）**。

### B-11 生产前后端真实运行态验证

- **具体问题**：真实 Express 连生产/预发 PG、前端静态资源访问、Nginx 反代、API/Worker 健康门禁、按首发范围的业务冒烟、观察期错误率与 Outbox backlog 均未在真实环境执行；当前所有 PASS 均为本机隔离合成库/Mock/静态/本机浏览器结果，不构成生产运行态证据。
- **证据位置**：
  - RG03 技术报告 §6（未运行项：Docker、Ubuntu systemd、真实腾讯云 PG、真实飞书 API、生产备份/云端恢复）；§8 边界声明；RG02 技术报告 §3 末段（Ubuntu systemd/真实外部服务 `NOT_RUN`/`NOT_CONFIRMED`）；PA01 WP-B 运行态验证 `EXTERNAL_BLOCKED`。
  - 本机证据仅为隔离环境：`upload-staging\RELEASE-GATE-03\logs\e2e\`、`r03\`、`api-readiness-result.json`；BIF-02 本机真实浏览器 E2E（系统 Chrome+Vite+Express+隔离 PG）、API E2E、Vitest、生产构建均属本机隔离证据。
  - 未核实/无证据：生产/预发真实运行态日志、页面访问记录、冒烟验收记录。
- **是否本机可解决**：否。
- **是否需 DBA/运维/业务负责人**：运维（环境与链路）；后端实施方（服务健康确认）；业务负责人（业务冒烟验收）。
- **需谁提供什么**：预发/生产环境访问授权、首发范围冒烟用例与验收人、运行态观测记录归档。
- **最小解除步骤**：① 预发环境完成前后端真实链路验证；② 生产窗口内部署后按首发范围冒烟（登录/权限/只读看板/未授权入口关闭/自动考核关闭探针）；③ 观察期观测错误率、Worker 状态、Outbox backlog；④ 归档全部运行态证据。
- **是否阻断正式上线**：**是（硬门禁）**。

### B-12 用户验收 / 业务规则确认 / 正式发布审批

- **具体问题**：PA01 外部审批材料 `RECEIVED=0 / VERIFIED=0`（19 阻断、9 条件阻断、1 非阻断）；BIF01 D-1~D-15 业务规则（隐患单源、关联迁移、事故台账、统计口径、统计权限、移动写路径、培训/车辆主数据、首发范围、旧系统迁移对账、演示层与 AI 边界等）未获书面裁定；无业务验收签字、无独立验收回执、无用户作为发布总指挥的正式生产发布批准。
- **证据位置**：
  - `deliverables\PA01-EXTERNAL-APPROVAL-MASTER-LEDGER.md` §2 统计（DBA 9/双底座 6/运维 9/业务 5；已提供 0）、§3 逐项台账；`PA01-RELEASE-REVIEW-AND-GO-LIVE-PLAN.md` §3 P0 阻断、§4.2 上线前置门禁；BIF01 `BUSINESS_RULES_PENDING.md` D-1~D-15 与决策顺序；RG03 矩阵 §4；RG03 技术报告 §8。
  - 未核实/无证据：业务签字件、独立验收报告、用户发布批准记录。
- **是否本机可解决**：否。审批与验收只能由对应责任方与用户完成。
- **是否需 DBA/运维/业务负责人**：业务负责人（规则裁定与验收）；独立验收人（证据复核/权限密钥边界核验/准入签字）；用户/发布总指挥（正式发布批准）。
- **需谁提供什么**：逐项业务裁定与签字、首批范围冻结清单、独立验收通过结论、生产发布审批单。
- **最小解除步骤**：① 按 D-1→D-15 顺序完成业务裁定；② 各技术阻断（B-01~B-11）证据闭环；③ 独立验收复核证据链与边界；④ 用户在发布窗口批准；⑤ 批准前不执行任何生产变更。
- **是否阻断正式上线**：**是（硬门禁，最终闸门）**。

### B-13 既有测试债务与看板生产数据就绪性（如实列示，不单独阻断最小首发）

- **BIF-02 后真实状态（本包修正口径）**：
  1. **日期敏感失败已修复**：任务 A 修复前 `server\__tests__\personnel-insurance.unit.test.js` 有 5 个人员保险日期敏感失败（按业务日 2026-08-05 编写，系统日期滚动至 2027-01-01 后失配）；修复方式为在该 describe 的 `beforeEach` 冻结 `Date` 到业务日 2026-08-05、`afterEach` 恢复真实时钟，未改 service/route/SQL/断言。修复后单文件 **163/163** 通过。
  2. **真实浏览器点击级 UI E2E 已补**：任务 B 在系统 Chrome → web-naive Vite → Express → 隔离 PG 链路上完成隐患闭环浏览器 E2E，**4/4 PASS**（约 2.2~2.3 m；含 PC 登录/新增/整改/复查/关闭全链路、viewer 403 越权、网络失败重试防重、连点防重）；截图/网络/console/清理证据齐全，cleanup residual 9 项全 0。该 E2E 绑定提交 `af6d8fed`；其后最终提交 `6b16b47f` 仅增量更新 T3 审计 JSON 快照，不改变前端或浏览器 E2E 代码。
  3. **server 全量 Jest 全绿**：最终 HEAD `6b16b47f` 上全量 Jest **173/173 suites、2857/2857 tests PASS**（123.883 s，0 snapshot）。
  4. **剩余本机债务**：
     - 25 项旧测试债务已分类（2 项已修复闭环、6 项被新接口替代、2 项非首发、15 项历史债务），未批量改绿；旧测试在 PG 环境仍可能失败，不计入首发通过率。
     - 前端 typecheck **FAIL（exit 2，229 处 `error TS`）**，为全仓既有 TypeScript 基线债务（覆盖 company-ai/accidents/analysis/inspection/objectives/training 等），本次修改行未报错；BIF-02 未在本轮扩大范围修复。
     - 旧隔离库 `test_bif_01_hazard_e2e_v2` 历史残留仅记录、未清理。
  5. **看板生产数据源就绪性 `NOT_CONFIRMED`**：首页只读看板读取 `hazards`/`hazard_record`/`rectification_task`/`review_record`/`grid_inspection_records`/`violation_records`/`training_plans`/`training_records`/`accidents`/`hse_target_contracts(+indicators)`/`hse_org_unit` 多表；生产缺表/缺列/空数据的真实业务含义未核实，不得把 0/空当真实业务指标，也不得用旧飞书数据填充冒充。
- **证据位置**：
  - 全量 Jest：`logs/final/jest-full-final.log`（173/173、2857/2857，123.883 s，HEAD `6b16b47f`）。
  - 任务 A：`logs/task-a/personnel-insurance-before.log`、`after-target.log`、`jest-full.log`、`task-a-report.md`（修复前 5 failed/158 passed/163 total；修复后 163/163）。
  - 任务 B 浏览器 E2E：`logs/task-b/playwright-hazards.log`、`logs/task-b/artifacts/`（截图、`cleanup.json`、`network-log.json`、`console-log.json`、`page-errors.json`、`playwright-report.json`、`html-report/`）、`artifacts-run2/`、失败迭代归档 `artifacts-run1/`。
  - 任务 C：`logs/task-c/vitest-hazards.log`（5 files / 51 tests PASS）、`logs/task-c/typecheck.log`（229 处 error TS，exit 2）、`logs/build/web-naive-build.log`（构建 PASS，13.12 s）。
  - 任务 D：`logs/task-d/run1.log`、`run2.log`、`run3.log`、`pre-run-normalization.log`（API E2E 3/3×3，残留全 0）。
  - 看板：`worktrees\candidate\docs\release-gate-03\TASK-FIRST-RELEASE-READONLY-DASHBOARD-CHECK.md` §2/§3；服务 `server\services\safetyOverviewService.js`。
  - 25 项债务：`docs\release-gate\LEGACY-25-TEST-DISPOSITION.md` §1/§2。
- **是否本机可解决**：部分。债务治理（时钟注入/夹具日期更新、旧测试迁移现行契约、typecheck 基线债务批次治理）可在本机后续批次完成；生产数据就绪性仍归 B-01/B-06。
- **是否需 DBA/运维/业务负责人**：研发（债务治理）；无外部责任方前置。
- **最小解除步骤**：① 按现行契约迁移/归档旧测试；② 将 typecheck 既有错误纳入后续基线债务批次治理；③ 生产数据就绪性随 B-01/B-06 闭环后复核看板语义。
- **是否阻断正式上线**：**否（不单独阻断最小首发）**，但必须在准入材料中如实列示；不得谎报全绿、不得把隔离构建/测试 PASS 表述为生产可用。

## 3. 分类收敛

### 3.1 本机可完成（候选侧已闭环或可继续治理，不构成外部阻断）

| 项 | 现状 | 备注 |
| --- | --- | --- |
| 迁移包装器/备份恢复脚本/原生部署候选/readiness 探针/Worker 单实例与并发 | 本机静态、合成库、Mock 等价进程 PASS（RG02/RG03 证据） | 仅本机证据；运行态归 B-10/B-11 |
| 隐患前端闭环：浏览器 E2E 4/4、API E2E 3/3×3、前端 Vitest 51/51、server 全量 Jest 2857/2857、生产构建 PASS | BIF-02 本机隔离链路实测 PASS（最终 HEAD `6b16b47f`；浏览器/API E2E 绑定 `af6d8fed`） | 不代表生产验证 |
| 只读看板 PG-only 只读性与非零/非正常语义 | 代码静态检查 PASS（RG03 看板核验） | 生产数据就绪性仍 `NOT_CONFIRMED`（B-13/B-01） |
| 旧测试债务分类、日期敏感失败定位与修复、25 项处置归档 | 日期敏感失败已修复；25 项已分类未批量改绿 | 后续本机可治理（B-13） |
| 只读 SQL/命令模板、部署/回滚/备份脚本候选 | 已备齐 | 执行须授权 |

### 3.2 需 DBA / 运维（外部环境与基础设施）

| 编号 | 阻断项 | 责任方 |
| --- | --- | --- |
| B-01 | 生产 PG 版本/扩展/权限/Schema/指纹只读基线 | DBA + 运维 |
| B-02 | 生产迁移基线/账本/克隆库全链演练/回滚记录 | DBA + 运维 |
| B-03 | 云备份/PITR/保留期/隔离恢复演练 | DBA + 运维 |
| B-04 | TLS 证书链/Nginx/端口/上游身份 | 运维 |
| B-06 | 旧 H5/旧 Worker 生产只读盘点 | 运维 |
| B-08（条件性） | 飞书应用/凭据/网络/Outbox 监控接入 | 运维 + 双底座负责人 |
| B-10 | 主机基线/systemd 运行态/部署回滚/运维责任 | 运维 + 后端实施方 |
| B-11 | 预发/生产真实链路运行态验证 | 运维 + 后端实施方 |

### 3.3 需业务负责人（规则裁定与验收）

| 编号 | 阻断项 |
| --- | --- |
| B-05 | 隐患/事故权威表与口径、关联列/事故台账迁移裁定 |
| B-06 | 旧 H5 业务停写/冻结、历史迁移对账与首发边界签字 |
| B-07 | 小程序移动业务范围与逐页验收口径 |
| B-08 | 飞书副本口径与 PG-only 首发接受签字（条件性） |
| B-09 | 角色/权限码/行级数据范围裁定 |
| B-12 | 业务规则 D-1~D-15 书面裁定与业务验收 |

### 3.4 需独立验收 / 用户最终审批

| 编号 | 阻断项 |
| --- | --- |
| B-12 | 独立验收人证据复核、权限与密钥边界核验、准入签字；用户（发布总指挥）正式生产发布批准 |

> 收敛结论：**13 项中，无一项可仅凭本机工作关闭生产阻断**；本机侧已完成候选代码、脚本模板与隔离实测证据，生产准入剩余阻断全部依赖外部授权、环境核实、业务裁定与独立审批。当前生产状态维持 **`PRODUCTION_NOT_READY`**，不具备进入正式生产发布审批条件。

## 4. 证据索引（只读引用，未修改）

| 证据 | 路径 / 坐标 |
| --- | --- |
| BIF-02 工作树 | `F:\hse-production-acceleration-01\worktrees\business-integration-frontend-02`（HEAD `6b16b47fd60f37a439ec71f79b38190dfc1b981e` / Tree `eb101dd687c8b6a92746671901183d98316b359e`） |
| 交接工作树 | `F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01`（分支 `integration/hse-external-gate-handoff-01`，HEAD 同为 `6b16b47f`） |
| 固定代码基线 | `8370f5c59f39ab80667ddda64691bdde61f75862`（Tree `393864a39e0ecd09949855c193548c34c0e317dd`） |
| 固定文档基线 | `917cd34771dc063c3ff6d00f5cd906252d3fd2ba`（Tree `404bcefe6136c10232e2903aace7cdc4fea45fd5`） |
| 上一轮业务集成交付 | `F:\hse-production-acceleration-01\worktrees\business-integration-frontend-01\docs\business-integration-frontend-01\` |
| RG02 门禁文档 | `...\worktrees\business-integration-frontend-02\docs\release-gate-02\`（Task A/B/C/D/E/G、技术报告） |
| RG03 门禁文档 | `...\worktrees\candidate\docs\release-gate-03\`（Task A~F、阻断矩阵、技术报告、只读看板核验） |
| PA01 外部审批台账 | `F:\hse-production-acceleration-01\deliverables\PA01-EXTERNAL-APPROVAL-MASTER-LEDGER.md`、`PA01-RELEASE-REVIEW-AND-GO-LIVE-PLAN.md`、`PA01-FIRST-RELEASE-SCOPE-FREEZE.md` |
| 本地隔离证据 | `F:\hse-local-test\deliverables\upload-staging\RELEASE-GATE-02\`、`RELEASE-GATE-03\`、`BUSINESS-INTEGRATION-FRONTEND-02\` |
| BIF-02 最终回归日志 | `deliverables\business-integration-frontend-02\logs\final\jest-full-final.log`、`logs\task-a\`、`logs\task-b\`、`logs\task-c\`、`logs\task-d\`、`logs\build\` |

## 5. 固定状态声明

- 技术状态：**`PASS_WITH_GAPS`**
- 生产状态：**`PRODUCTION_NOT_READY`**
- 是否允许进入正式生产发布审批：**否**
- 最终交付状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- 本清单为只读审计产物；未连接生产 DB、未访问生产服务器、未安装软件、未修改任何代码/配置/数据；本机测试与构建 PASS 不构成生产验证通过，不宣布生产 READY。
- 本修正版不改变 B-01~B-12 的阻断结论；B-13 仅更新 BIF-02 后的真实债务/就绪性口径，不改变其“不单独阻断最小首发”的定性。
