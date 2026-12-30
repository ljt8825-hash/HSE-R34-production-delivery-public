# SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX — 双底座权威交付外部责任矩阵（HSE-Sprint-13-FIX01）

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13-FIX01 WP-G「双底座权威交付外部协调与责任矩阵」（只读 + 文档；不修代码、不连库、不起服务、不 push/合并/main/PR#7） |
| 仓库 | `ljt8825-hash/HSE`；本地裸仓库 `F:\hse-sprint07\repo.git` |
| 固定基线 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，parent `e2d4504c2b322100acfeca164844896d2ca6d13e`） |
| 本 WP worktree / 分支 | `F:\hse-sprint13-fix01\worktrees\wp-g-external` / `fix01/wp-g-external`；`git status --porcelain` 为空，无改动、无 commit |
| 执行环境 | Windows + PowerShell 7；未连接 5432 / 55432 / 腾讯云 / 生产库；未触碰运行中 `G:\hse-dashboard` 服务 |
| **总体状态** | **EXTERNAL_BLOCKED**（不计 PASS；窗口复核未发现新增权威交付物，D1–D8 仍全部缺失） |
| 报告日期 | 2026-12-30（UTC+8） |

> 状态口径：`PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED / COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE / READY_FOR_PRODUCTION_RELEASE_APPROVAL / NOT_READY / BLOCKED`。`NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 均不计 PASS。代码通过、单测通过、报告完成、上传成功均 ≠ 生产 READY。
> 责任方以**角色**标注（本轮无人员姓名授权信息）；实际审批人 / 责任人由项目经理与架构负责人在交付台账中落名。截止时间以「首批发布审批申请」为硬约束，具体日历日期由发布审批人回填，本矩阵不编造日历日期。

---

## 1. 结论摘要

1. **窗口复核结论**：自 Sprint-13 收尾 `2026-12-29 14:00:00Z` 之后至今，本地文件系统（F:/D:/E:/G: 根、Downloads/Desktop/Documents、WPS 云盘目录）、HSE 私有仓库（main / 分支 / 标签 / PR / Release）、公开证据仓库（R29–R34 + wp-b 回放证据仓）均**未出现**新增外部权威交付物。证据：`F:\hse-sprint13-fix01\evidence\wp-g-external\`（`search-log.md`、`remote-check.txt`、`recent-files.txt`）。
2. **8 类权威交付物状态沿用 Sprint-13 WP-A 阻断结论**：D1（含 BASE `users/employee`）、D2、D3、D4、D7 为 **P0 阻断**；D5、D6、D8 为 **P1 阻断**。空库正式 bootstrap 仍阻断于 `public.users` 缺失（`ledger=0`）；候选迁移（含 Sprint-13 dedup 与 FIX01 补偿候选）仍 `EXTERNAL_APPROVAL_REQUIRED`，未入正式账本。
3. **外部阻断不停全部技术工作**：本轮其它 WP 继续推进不依赖外部条件项（代码修复、隔离库演练、定向 Jest、类型债收口、权限修复、备份隔离闭环、运行态只读核查准备等）；但在 P0 交付物到位并经独立评审签字前，首批 PC 也只能处于「审批准备」状态，不得宣布生产 READY。

## 2. 双底座权威交付责任矩阵（逐项）

> 证据列引用 Sprint-13 既有报告（`F:\hse-sprint13\deliverables\`）与本轮 FIX01 报告（`F:\hse-sprint13-fix01\deliverables\`）。验收方法统一遵循：归档哈希 → 隔离 `test_` 前缀库 fail-closed 重建 → 指纹 / 清单 / 契约比对 → 独立评审签字。

### 2.1 P0 交付物

| 编号 | 交付物 | 责任方（角色） | 会签 / 复核 | 当前状态 | 缺失内容（具体到表 / 字段 / 文件 / 条款） | 交付截止 | 对首批上线影响 | 验收方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **D1a** | **权威完整 PG DDL（除 BASE 身份表外全量基础表）** | DBA + 数据架构权威方 | 架构负责人会签；安全负责人复核身份 / RLS | **未交付（EXTERNAL_BLOCKED）** | 缺全量基础表可执行 DDL 与确定执行顺序；缺列类型 / 长度 / 精度 / 可空 / 默认值 / CHECK / 唯一 / 外键 / 注释 / GRANT 权限 / RLS 策略；缺幂等口径（`IF NOT EXISTS` 或显式存在性判断）；缺与历史碎片 `server/sql/*.sql`、`sql/*.sql` 的替代 / 保留关系说明。现状：正式迁移 001–010 仅覆盖 R03/R04 局部表；`sql/unified_schema.sql`(48410B)、`server/sql/*.sql`(132+) 为历史碎片，空库不可复现；`tools/ningjin_hse_schema.sql` 为 MySQL 方言。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 1 行；`SPRINT13-SCHEMA-COMPATIBILITY.md` §1.2 N1 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：阻断空库可审计重建；阻断 WP-B 迁移链主路径；阻断 WP-F 备份 / 回滚权威对照基准。首批 PG 底座在 D1 到位前不能作为可审计重建基线 | 归档交付物逐文件 SHA256 登记；隔离 `test_` 库按 D1+D3 账本 fail-closed 从空库重建，无 `relation does not exist`、无半套结构；与 D2 指纹、D4 清单比对一致；独立评审签字 |
| **D1b** | **BASE `public.users` / `public.employee` 身份表定义** | DBA + 数据架构权威方 | 安全负责人复核身份字段 / 唯一约束 / RLS；架构负责人会签 | **未交付（EXTERNAL_BLOCKED）** | 仓库 `*.sql` 正则 `CREATE TABLE public.(users|employee)` **0 命中**。`public.users`：缺 `id` 类型（与 001 外键 `integer` 口径对齐或书面裁定偏差）、主键、唯一约束、非空 / 生成策略、`employee_id` 关联、登录字段、状态字段；`public.employee`：缺 `id` 类型（`bigint` 口径对齐或裁定）、主键、唯一约束、非空 / 生成策略、组织 / 岗位 / 用工关系 / 在职字段；两表权限与 RLS 未冻结。`sql/auth_schema.sql`(3177B) 为早期本地草案：无 schema 前缀、`users.id SERIAL`、含默认 admin bcrypt 种子、**无 `employee` 建表语句**。001 共 10 处外键引用 `public.users(id)` / `public.employee(id)`。禁止在权威 DDL 内内置生产默认口令 / 种子数据；禁止 MySQL 方言。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 1b 行；`SPRINT13-SCHEMA-COMPATIBILITY.md` §1.1 V1 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：空库账本起链阻断点（001 外键目标不存在即事务回滚，`ledger=0`）；身份链 / 权限 / 数据范围验收无基准；WP-C/D/E 涉及身份、权限、跨组织范围的验收不可闭环 | 隔离重建后外键目标齐全；身份表主键 / 唯一 / 非空 / RLS 与 D1a 一并纳入 D4 清单 diff；身份链读写用例（登录 / 绑定 / 员工关联 / 跨组织拒绝）通过；独立评审签字 |
| **D2** | **权威 Schema 指纹**（表 / 列 / 约束 / 索引规模哈希 + 关键对象冻结指纹，可隔离复算） | DBA | 独立评审人 | **未交付（EXTERNAL_BLOCKED）** | 缺冻结的表数量、列 / 约束 / 索引规模计数与关键对象哈希（表名、主键、唯一约束、外键、关键索引）；缺规范化口径（主键稳定序、无主键表行哈希 multiset、jsonb/json 文本规范化、与物理 ctid 解耦）；缺生成工具版本与 PG 版本声明；哈希算法须为 SHA256（或书面说明算法）。现状：公开仓库 `Sprint-12/.../schema-fingerprint-sprint12-candidate.json` 为隔离库 `test_hse_sprint12_mig_v2` 快照（169 表 / 553 行），由历史候选链 + 运行期 `ensureTables` 混合形成，**非权威**。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 2 行 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：阻断 WP-F 回滚后指纹门禁；阻断 WP-B 验收对照；结构漂移不可判定（无基准可比） | 隔离环境复算指纹与 D2 交付哈希逐位一致；任何偏差须有书面裁定说明；指纹生成命令与工具版本随附可复算 |
| **D3** | **权威迁移版本账本**（版本号、文件 SHA256、依赖顺序、回滚语句、基线起点） | DBA + 后端负责人 | 架构负责人 | **未交付（EXTERNAL_BLOCKED）** | 缺账本权威基线起点（是否以 D1 为前置）；缺全量版本登记与文件 SHA256 对账；缺上滚 / 下滚语句与失败回滚口径；缺 MySQL 残留脚本处置口径（转 PG17 / 归档 / 废止）；缺运行期 `ensureTables` 引导表（`file_records`、`violation_records` 等）建表归属裁定。候选链（见 §3）均未入账本。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 3 行；`SPRINT13-SCHEMA-COMPATIBILITY.md` §1.2 N3/N4；`SPRINT13-MIGRATION-CLOSURE.md` | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：迁移顺序 / 幂等 / 回滚验收不可闭环；备份预案缺权威基准；新环境部署不能以可审计账本复现 | 空库按 D3 账本逐版本 fail-closed 上滚至基线；账本版本唯一、SHA256 可校验；全链往返 up→幂等→down→up 0 差异；回滚可逆序、fail-closed；候选链审批留痕后登记入账本 |
| **D4** | **表 / 字段 / 约束 / 索引权威清单**（独立成文对照基准，含废弃 / 保留 / 迁移判定） | DBA | 独立评审人 | **未交付（EXTERNAL_BLOCKED）** | 缺全量表逐列对照：类型 / 长度 / 可空 / 默认 / 约束 / 索引 / 注释；缺废弃 / 保留 / 迁移判定标注；缺与代码引用列的对照；缺差异裁定记录位。现状：仅 `server/db/migrations/schema-contract.json`(15196B) 覆盖 6 张 R03/R04 表；`server/db/audit/t3-schema-compat-audit.json` 为源码静态扫描产物，非清单基准。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 4 行 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：逐表差异判定（COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED）不可做；WP-B 逐表差异、WP-E 隔离范围核对缺基准 | 隔离库目录与 D4 清单逐项 diff；差异对象由 DBA 书面归类并签字；清单可逐表机读比对 |
| **D7** | **错误码与事务边界规范**（错误码表、事务边界、失败回滚口径、跨表 / 跨服务一致性判定标准） | 后端负责人 + 安全负责人 | 架构负责人 | **未交付（EXTERNAL_BLOCKED）** | 缺全量错误码表（码值、HTTP 状态、含义、触发条件、客户端处置）；缺事务边界成文规范（业务行 + 附件 + Outbox 同提交 / 回滚）；缺跨表 / 跨服务一致性判定标准；缺失败回滚与部分失败口径。现状：错误码分散在 `constants/r03Contracts.js` 与各 Service；业务事务在各 Service `BEGIN/COMMIT/ROLLBACK`；扣分写入与对象快照重算当前**非单事务**，存在「扣分已提交、快照未刷新」窗口（补偿重放收敛）。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 7 行；`SPRINT13-ASSESSMENT-CONSISTENCY.md` §4 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P0**：容错判定、扣分一致性、越权 / 回滚口径验收不可闭环；首批三违闭环的事务一致性无可评审标准 | 成文规范与代码枚举逐项对照；越权 / 回滚条款经安全负责人复核；跨表 / 跨服务一致性判定标准可落地为隔离用例 |

### 2.2 P1 交付物

| 编号 | 交付物 | 责任方（角色） | 会签 / 复核 | 当前状态 | 缺失内容（具体到表 / 字段 / 文件 / 条款） | 交付截止 | 对首批上线影响 | 验收方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **D5** | **数据访问接口契约**（Express 统一入口路由清单、入参 / 出参、权限与数据范围、错误码引用 D7） | 后端负责人 | 安全负责人复核权限 / 数据范围 | **未交付（EXTERNAL_BLOCKED）**（仅代码内路由 / 中间件，无成文契约） | 缺 Express 统一入口（`/api/mobile/v1/*`、PC / H5 路由）方法 / 路径 / 入参 / 出参 / 鉴权角色 / 乡镇-部门-员工数据范围；缺小程序不得直连 PG、不得双写、不得旁路写库的成文条款；缺旧 `.bak` 与历史管理路由的挂载 / 禁用口径；状态码须与 D7 错误码表一致。现状：路由挂载散见 `server/app.js` 与各 route 文件（100+，含历史 `.bak`）；`miniprogram/` 无 DB 连接配置（不直连 PG）。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 5 行；`SPRINT13-FIRST-RELEASE-SCOPE.md` §3.1-2 | 不晚于首批发布审批申请；首批 PC 上线前完成隔离用例复核；日历日期由发布审批人回填 | **P1**：接口迁移核对、扣分读写、菜单权限、跨组织判定不可独立验收；首批 API 权限 / 数据范围边界缺成文基准 | 按路由逐项用例核对；权限与数据范围 HTTP+DB 双核验；扫描无小程序直连 PG、无双写、无旁路写库路径 |
| **D6** | **Outbox / Worker 契约**（同事务入队、幂等键、状态机、租约 / 重试 / 死信、`external_record_map` 回写边界） | 后端负责人 | 安全负责人复核反向写边界 | **未交付（EXTERNAL_BLOCKED）**（仅代码内实现与注释） | 缺同事务入队边界成文条款；缺幂等键定义（aggregate_type / aggregate_id / sync_revision / event_type）；缺状态机（pending / processing / retry_wait / done / dead）、租约 / 重试 / 死信规则；缺 `external_record_map` 回写边界；缺禁止飞书反向覆盖 PG 业务表的显式条款；缺 WPS→PG pull 允许写入的表 / 字段 / 幂等键 / 冲突处置与开关口径。代码层现状：Outbox 入队强制事务 client（拒绝 Pool）；Worker 声明 PG→飞书单向、目标白名单；feishu 客户端无 PG 业务写；WPS pull 单向、幂等、双闸 fail-closed。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 6 行、§3.1–3.2 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P1**：同步链验收、异步落库一致性、反向写审计闭环不可独立验收；飞书 / WPS 方向边界缺成文门禁 | 状态流转与失败分支逐条用例核对；反向写 PG 业务表路径扫描无遗留；WPS pull 写入表 / 字段 / 冲突处置与开关口径在契约中固化 |
| **D8** | **文件存储契约**（附件对象存 COS、PG 存元数据与业务关联；签名 / 大小 / 类型 / 生命周期 / 删除一致性口径） | 后端负责人 + 安全负责人 | 架构负责人 | **未交付（EXTERNAL_BLOCKED）**（仅代码内抽象） | 缺对象存 COS、PG 存元数据与业务关联的成文口径；缺对象键规则；缺签名 URL 有效期 / 算法；缺大小 / 类型(MIME)校验口径；缺生命周期 / 孤儿回收规则；缺删除一致性（对象与元数据一致或可对账）；缺桶 / 环境隔离口径。现状：`attachmentStorage.js` 提供 put/get/delete/getSignedUrl（HMAC-SHA1 COS 签名、对象键防穿越）；`attachmentGcService.js` 两阶段孤儿 GC；`biz_attachments` 元数据表在 001。证据：`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 8 行 | 不晚于首批发布审批申请；日历日期由发布审批人回填 | **P1**：附件迁移与备份 / 恢复一致性验收缺基准；首批附件上传闭环须在隔离测试桶完成用例并经安全复核 | 隔离测试桶 put/get/delete/签名用例通过；元数据关联与删除一致性对账；桶最小权限 / 生命周期经安全负责人复核 |

## 3. 本轮（Sprint-13-FIX01）需同步的外部变更请求

> 以下候选对象当前均为 **PENDING APPROVAL / EXTERNAL_APPROVAL_REQUIRED**，未写入 `public.schema_migrations` 正式账本；结构归属 D3 权威迁移账本统一登记，WP 线不自行入账本、不补造 BASE 表。

### 3.1 候选迁移并入有序账本链（D3 覆盖项）

| 序 | Up 文件（基线 worktree `server/sql/pending-approval/`） | 配对 Down 文件（`rollback/`） | 涉及对象 | 状态 / 备注 |
| --- | --- | --- | --- | --- |
| 01 | `20261229_sprint12_schema_drift.sql`（8504B） | `20261229_sprint12_schema_drift_rollback.sql`（3464B） | `menus.is_deleted`；`employee.employment_relation / leave_date`；`hse_assessment_category_limit.target_role` + 复合唯一索引 `(category, target_role)`；`hse_assessment_score.metric_id` 放宽可空；`hse_assessment_event_log` 表 / 唯一约束 / 3 索引 / 禁删触发器 | EXTERNAL_APPROVAL_REQUIRED；Sprint-12 WP-B 漂移补齐；来源对照见 `SPRINT13-SCHEMA-COMPATIBILITY.md` §2.1 |
| 02 | `20261229_sprint12_schema_drift_02_assessment_tables.sql`（6937B） | `20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql`（2126B） | `hse_assessment_metric_rule` 脚手架（4 索引 + updated_at 触发器）；`hse_sanwei_score_monthly` 脚手架（UNIQUE month, town）；category_limit 运行期列 `deduct_target / sort_order / rule_count / rule_names / rule_items` | EXTERNAL_APPROVAL_REQUIRED；见 `SPRINT13-SCHEMA-COMPATIBILITY.md` §2.2 |
| 13 | `20261229_sprint13_assessment_deduction_dedup.sql`（6404B，SHA256 前缀 `6A9E5608AB3AC147`） | `20261229_sprint13_assessment_deduction_dedup_rollback.sql`（1202B） | `hse_assessment_event_log` 列 `retry_count / next_retry_at / last_retry_at`；`hse_assessment_deduction` 两段部分唯一索引 `uq_deduction_event_bizkey`（事件模式）、`uq_deduction_monthly_bizkey`（月度模式）；重复生效行预检 fail-closed | EXTERNAL_APPROVAL_REQUIRED；WP-C 提出，WP-B 并入有序链；隔离库 `test_hse_sprint13_assess` 已实测建约束通过；见 `SPRINT13-ASSESSMENT-CONSISTENCY.md` §3 |
| 补偿 | `20261230_fix01_assessment_event_compensation.sql`（2667B，wp-b-assessment worktree，WP-B commit `57f633c2c622a6ec1d05474481264f1210a04107`） | `20261230_fix01_assessment_event_compensation_rollback.sql`（855B） | `hse_assessment_event_log` 列 `claimed_at TIMESTAMPTZ`；索引 `idx_assessment_event_claim (status, claimed_at)`；事件状态机新增 transient `processing` 取值（状态列 `VARCHAR(20)` 无 CHECK，无需改列类型） | EXTERNAL_APPROVAL_REQUIRED；依赖顺序晚于 01 与 13；与 13 段列 / 索引对象互不重叠；见 `SPRINT13FIX01-MIGRATION-REVIEW.md` §2.1、§3 |

**外部请求**：DBA + 后端负责人将上述候选按依赖顺序并入有序候选链，完成独立审批留痕、隔离往返（up→幂等→down→up）复核后登记入 D3 权威账本；生产历史重复行处置（归档 / 合并后再建唯一索引）须在账本上线前给出书面方案。

### 3.2 经理岗 driver 台账权威定义需求

- **缺失对象**：`driver_three_violation`、`driver_monthly`（另有 `hse_violator_name_resolution`、`hse_sanwei_excel`、`hse_safety_culture_monthly`）等经理岗重算台账权威表 / 字段 / 唯一键 / 重算口径。
- **现状**：基线库不存在上述权威定义；经理岗重算路径 **EXTERNAL_BLOCKED**，WP-C 不代为造表。证据：`SPRINT13-ASSESSMENT-CONSISTENCY.md` §6 C8、§7。
- **外部请求**：由业务代表 + 数据架构权威方确认表结构、字段、唯一键、来源适配器与重算口径，纳入 D1a/D4 清单；若业务决定不建，须出具书面豁免并在代码与契约中冻结相应路径。

### 3.3 其它需在权威交付中联动明确的事项

1. **运行期 `ensureTables` 引导表归属**：`file_records`、`violation_records` 等由运行期引导建表的对象，须在 D3 账本或运行时契约中明确建表归属，避免新环境漏建。
2. **WP-B 补偿改造 / WP-C 回滚修复涉及的候选对象**：随 §3.1 链一并复核，回滚语句可逆序、fail-closed；对象命名与 D4 清单对齐。
3. **历史碎片与 MySQL 残留**：132+15 个碎片 SQL 与 `tools/ningjin_hse_schema.sql`（MySQL 方言）的转换 / 归档 / 废止口径，须在 D3 账本中给出裁定。

## 4. 首批上线外部阻断影响摘要

### 4.1 P0 阻断项（不关闭前不受理生产发布审批）

| 阻断项 | 外部缺失如何影响首批技术条件与生产准入 | 受影响的首批能力 |
| --- | --- | --- |
| D1a / D1b 权威 DDL（含 BASE 身份表） | 空库不能按权威基线可审计重建；新环境只能依赖旧 dump + 运行期 `ensureTables`，不满足可审计账本要求；身份链 / 权限 / 数据范围无基准对照 | PG 权威底座落地；PC 管理端身份与组织权限隔离；隐患 / 事故 / 三违闭环的 DB 回读基准 |
| D2 权威指纹 | 备份 / 回滚后指纹门禁不可用；结构漂移无法判定；WP-F 备份恢复缺权威对照 | 备份恢复与发布回滚准入；首批上线后变更漂移监测 |
| D3 权威账本 | 迁移顺序 / 幂等 / 回滚不可审计；候选链未审批入账本；生产执行无留痕基准 | 迁移链主路径；首批发布回滚预案；环境部署可复现性 |
| D4 权威清单 | 逐表 / 列 / 约束 / 索引差异不可归类；隔离范围与权威基线无法逐项对账 | 全量数据模型对照；权限 / 数据范围边界核对 |
| D7 错误码与事务边界 | 扣分一致性、容错口径、越权 / 回滚判定无可评审标准；扣分 / 快照非单事务窗口缺补偿收敛的成文边界 | 三违自动考核闭环；审计日志与失败回滚口径 |

### 4.2 P1 阻断项（首批相关能力放行前须隔离用例复核 + 安全复核）

| 阻断项 | 外部缺失影响 | 受影响的首批能力 |
| --- | --- | --- |
| D5 接口契约 | API 权限 / 数据范围 / 错误码边界未成文；跨组织读写判定缺独立验收基准 | Express 统一 API 入口；PC 列表 / 详情 / 写闭环；身份与组织权限隔离 |
| D6 Outbox/Worker 契约 | 异步同步方向、幂等键、状态机、死信与反向写禁令未成文；WPS pull 写入边界缺裁定 | PG→飞书单向同步链路；异步落库一致性审计 |
| D8 文件存储契约 | 附件对象 / 元数据关联、签名、生命周期与删除一致性缺基准；生产 COS 最小权限未核查 | 首批附件上传 / 查阅闭环；附件备份恢复一致性 |

### 4.3 非阻断声明（外部阻断不停全部技术工作）

- **本轮其它 WP 继续推进、不依赖外部条件的工作项**：代码修复与补偿收敛、定向 / 全量 Jest、PC 类型债收口、权限缺口修复与隔离复测、备份隔离闭环与回滚演练、运行态只读核查准备、秘密扫描分类、移动端延后清单维护等。
- **不得越级宣布**：在 D1a/D1b/D2/D3/D4/D7（P0）到位并独立评审签字前，首批 PC 仍处于「审批准备」状态；生产环境保持零变更，未连生产库、未部署切流、未改密钥。
- **阶段区分**：代码修复完成 ≠ 本机集成测试完成 ≠ 独立验收通过 ≠ 外部真实环境验证完成 ≠ 生产准入完成 ≠ 用户授权生产发布；各阶段分开报告。

## 5. 证据与对照索引

| 编号 | Sprint-13 / FIX01 证据位置 | 要点 |
| --- | --- | --- |
| D1–D8 现状 | `F:\hse-sprint13\deliverables\SPRINT13-DB-AUTHORITY-STATUS.md` §2 | 8 类交付物逐项缺失状态、命中局部物清单、双底座反向写证据 |
| 兼容性现状 | `F:\hse-sprint13\deliverables\SPRINT13-SCHEMA-COMPATIBILITY.md` §1.2、§2 | 不可验证项 N1–N6；候选 01/02 来源对照；隔离快照非权威声明 |
| 外部请求基线 | `F:\hse-sprint13\deliverables\SPRINT13-EXTERNAL-DELIVERY-REQUEST.md` | D1–D8 格式要求、审批链、验收判据、复验步骤 |
| 首批范围 | `F:\hse-sprint13\deliverables\SPRINT13-FIRST-RELEASE-SCOPE.md` §2–§6 | 首批纳入 / 延后清单；最低关闭清单 |
| 阻断总表 | `F:\hse-sprint13\deliverables\SPRINT13-PRODUCTION-BLOCKERS.md` B-01…B-15 | 阻断级别、现状、责任方、关闭条件 |
| 考核一致性 | `F:\hse-sprint13\deliverables\SPRINT13-ASSESSMENT-CONSISTENCY.md` §3–§7 | dedup 候选对象、事务边界、driver 台账 EXTERNAL_BLOCKED |
| 候选链审查 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-MIGRATION-REVIEW.md` §2–§3 | 01/02/13/补偿候选依赖顺序、对象核对、回滚还原 |
| 本轮远端 / 本地复核 | `F:\hse-sprint13-fix01\evidence\wp-g-external\`（`search-log.md`、`remote-check.txt`、`recent-files.txt`） | 搜索命令、时间戳、gh api 结果摘要、无命中登记 |

## 6. 边界声明

- 本矩阵仅列出缺失交付与验收判据；未自行创造 BASE 表或权威 Schema；未将隔离库表数 / 行数 / 哈希作为权威基准；未连接生产库、未部署切流、未 push / 上传。
- 未改 main、未合并 PR #7、未修改 Sprint-08..13 历史证据；未操作 Cloudflare、Nginx、WPS、飞书、G 盘及 D 盘原始微信小程序。
- 本报告不构成生产部署 / 切流 / 回滚 / 密钥轮换授权；生产准入保持 `NOT_READY / BLOCKED`，终态保持 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`。
