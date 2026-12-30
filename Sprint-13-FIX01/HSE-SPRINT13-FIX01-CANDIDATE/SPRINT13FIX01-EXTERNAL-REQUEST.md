# SPRINT13FIX01-EXTERNAL-REQUEST — 双底座权威交付物外部协调请求函

> 本函可直接转发。文中不含任何生产真实口令、连接串、个人手机号 / 身份证、生产域名或内网拓扑；责任方以角色标注，人员姓名由项目经理在交付台账中回填。

| 项 | 内容 |
| --- | --- |
| 致 | DBA / 数据架构权威责任方；后端负责人；安全负责人 |
| 来自 | HSE 安全管理系统 Sprint-13-FIX01 WP-G（外部协调与责任矩阵工作线） |
| 日期 | 2026-12-30（UTC+8） |
| 关联仓库 | `ljt8825-hash/HSE`（私有代码仓库）；公开证据仓库 `HSE-R34-production-delivery-public`（Sprint-13 验收包） |
| 代码候选基线 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，parent `e2d4504c2b322100acfeca164844896d2ca6d13e`） |
| 关联矩阵 | `SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md`（逐项状态、缺失内容、验收方法） |
| 密级 / 边界 | 内部协调材料；本函及交付物归档前须先做密钥 / 个人信息 / 生产数据扫描 |

---

## 1. 背景

HSE 安全管理系统首批（PC 管理端 + Express 统一业务 API + PostgreSQL 权威数据底座 + 已验证隐患 / 事故 / 三违闭环 + 身份与组织权限隔离 + 必需文件存储 + 审计日志）当前处于**审批准备**阶段。经 Sprint-13 及本轮 FIX01 只读复核，双底座权威基线的 8 类交付物（完整 DDL、身份表、指纹、迁移账本、对象清单、接口契约、Outbox/Worker 契约、错误码与事务边界、文件存储契约）尚未由外部责任方交付，空库正式 bootstrap 因缺 `public.users` 阻断，候选迁移未入正式账本。

在权威基线交付并通过独立评审签字前，首批不能申请生产发布审批；本轮内部技术工作（代码修复、隔离演练、单测、权限收口、备份隔离闭环）继续推进，但不替代下述外部交付。

## 2. 固定基线坐标（复核与验收参照）

- 代码候选基线：见抬头坐标（commit / tree / parent 三项）。
- 隔离验收环境：本机隔离 PostgreSQL 实例（`test_` 前缀库），不触碰其它 WP 库；不连接生产库、腾讯云或 5432 端口。
- 非权威声明：现有隔离库快照（166 / 169 表规模）由历史候选链与运行期引导建表混合形成，**不作为**权威基线；权威指纹须由 D1 权威 DDL 在隔离环境复算产出。

## 3. 需要交付的物项清单

> 每项的逐项缺失明细、影响级别与验收方法见 `SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` §2。下列编号与该矩阵一致。

### 3.1 P0 物项（首批发布审批申请前必须关闭）

| 编号 | 物项 | 责任方（角色） | 随附要点 |
| --- | --- | --- | --- |
| D1a | 权威完整 PG DDL（除 BASE 身份表外全量基础表） | DBA + 数据架构权威方 | 可执行 PostgreSQL 17 DDL；确定执行顺序；列类型 / 约束 / 索引 / 注释 / 权限 / RLS 齐全；幂等口径明确；与历史碎片脚本的替代 / 保留关系说明 |
| D1b | BASE `public.users` / `public.employee` 身份表定义 | DBA + 数据架构权威方；安全负责人复核 | `id` 类型与 001 外键口径对齐或书面裁定；主键 / 唯一约束 / 非空 / 生成策略；组织 / 岗位 / 用工关系 / 在职字段；权限与 RLS；不得内置生产默认口令 / 种子数据 |
| D2 | 权威 Schema 指纹 | DBA | 表 / 列 / 约束 / 索引规模计数 + 关键对象哈希；规范化口径；工具与 PG 版本；SHA256（或书面说明算法）；附复算命令 |
| D3 | 权威迁移版本账本 | DBA + 后端负责人 | 版本号 / 文件 SHA256 / 依赖顺序 / 基线起点 / 上滚下滚语句 / 失败回滚口径；MySQL 残留脚本处置口径；运行期引导表归属裁定；候选链（见 §6）登记位 |
| D4 | 表 / 字段 / 约束 / 索引权威清单 | DBA | 全量表逐列对照；废弃 / 保留 / 迁移判定；与代码引用列对照；差异裁定记录位；DBA 签字位 |
| D7 | 错误码与事务边界规范 | 后端负责人 + 安全负责人 | 全量错误码表（码值 / HTTP 状态 / 含义 / 触发条件 / 客户端处置）；事务边界（业务行 + 附件 + Outbox 同提交 / 回滚）；跨表 / 跨服务一致性判定标准；失败回滚与部分失败口径 |

### 3.2 P1 物项（首批相关能力放行前完成隔离复核 + 安全复核）

| 编号 | 物项 | 责任方（角色） | 随附要点 |
| --- | --- | --- | --- |
| D5 | 数据访问接口契约 | 后端负责人；安全负责人复核 | Express 统一入口路由清单（方法 / 路径 / 入参 / 出参 / 鉴权角色 / 乡镇-部门-员工数据范围）；小程序不得直连 PG、不得双写、不得旁路写库；旧 `.bak` / 历史管理路由挂载或禁用口径；错误码引用 D7 |
| D6 | Outbox / Worker 契约 | 后端负责人；安全负责人复核 | 同事务入队边界；幂等键；状态机；租约 / 重试 / 死信；`external_record_map` 回写边界；禁止飞书反向覆盖 PG 业务表显式条款；WPS→PG pull 允许写入表 / 字段 / 幂等键 / 冲突处置与开关口径 |
| D8 | 文件存储契约 | 后端负责人 + 安全负责人；架构负责人 | 附件对象存 COS、PG 存元数据与业务关联；对象键规则；签名 URL 有效期 / 算法；大小 / MIME 校验；生命周期 / 孤儿回收；删除一致性；桶 / 环境隔离 |

## 4. 格式要求

### 4.1 DDL（D1a / D1b）

- 方言：PostgreSQL 17 可执行；UTF-8；不得使用 MySQL 方言（`AUTO_INCREMENT` / 反引号 / `InnoDB` / `TINYINT` / `DATETIME` 等）。
- 结构：文件号前缀 + 内部顺序说明，确定执行顺序；`CREATE TABLE / INDEX`、列类型 / 长度 / 精度 / 可空 / 默认值 / CHECK / 唯一 / 外键 / 注释 / `GRANT` / RLS 策略齐全。
- 幂等：`IF NOT EXISTS` 或显式存在性判断；可重复执行；失败即整体回滚，不产生半套结构。
- 内容边界：不得内置生产默认口令、种子账号或业务数据；随附来源说明（哪些表来自既有脚本冻结、哪些为裁定新增）。

### 4.2 迁移账本（D3）

- 格式：CSV 或 JSON，可被执行器对账；字段含版本号、文件名、文件 SHA256、依赖顺序、基线起点、上滚语句、下滚语句、失败回滚口径、审批状态与审批人。
- 回滚语句可逆序、fail-closed；MySQL 残留脚本须标注转换 / 归档 / 废止裁定。
- 运行期 `ensureTables` 引导表（如 `file_records`、`violation_records`）须明确建表归属（入账本或写入运行时契约）。

### 4.3 对象清单（D4）

- 成文对照表（Markdown 或 CSV），可逐表 diff；维度：表名、列名、类型 / 长度 / 可空 / 默认值、约束、索引、注释、废弃 / 保留 / 迁移判定、与代码引用列对照、差异裁定记录位。
- 权威来源 DBA 签字位；独立评审人复核位。

### 4.4 指纹（D2）

- JSON 机读字段：表数量、列 / 约束 / 索引规模计数、关键对象哈希（表名、主键、唯一约束、外键、关键索引）；规范化口径说明（主键稳定序、无主键表行哈希 multiset、jsonb/json 文本规范化、与物理 ctid 解耦）；生成工具版本与 PG 版本；哈希算法 SHA256（或书面说明）；附隔离复算命令。

### 4.5 契约文档（D5 / D6 / D7 / D8）

- 每份契约须含：适用范围、角色与权限边界、数据范围口径、正常 / 失败分支、状态机或事务边界、反向写禁令条款、与代码枚举 / 表对象的对照索引、安全复核签字位。
- 接口契约状态码与 D7 错误码表一致；Outbox 契约状态流转与失败分支可逐条用例核对；存储契约可在隔离测试桶做 put / get / delete / 签名用例核对。

## 5. 交付方式与验收流程

1. **归档与扫描**：交付物以独立成文文件归档，逐文件计算 SHA256 并登记版本 / 来源 / 责任人；归档前完成密钥、个人信息、生产数据扫描，不含生产真实口令、连接串、手机号 / 身份证。
2. **隔离重建**：在隔离 `test_` 前缀库按 D1 + D3 账本 fail-closed 从空库重建至基线；无 `relation does not exist`、无半套结构；每版本事务完整，账本登记版本与 SHA256。
3. **比对复核**：复算 D2 指纹与交付哈希逐位一致；D4 清单与重建库逐对象 diff，差异对象由 DBA 书面归类（COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED）；D5/D6/D7/D8 在隔离环境按用例核对路由权限、数据范围、事务回滚、Outbox 状态机 / 死信、附件存储一致性；反向写 PG 业务表路径扫描无遗留。
4. **独立评审**：以上一致并由独立评审人签字冻结基准后，方作为后续各 WP 验收对照基准；此前相关结论保持阻断 / 未运行。
5. **版本冻结**：交付后冻结版本号与 SHA256；任何变更须重新走审批并更新指纹 / 账本。

## 6. 本轮需同步入账本的候选对象（D3 覆盖）

下列候选当前为 PENDING APPROVAL，未入 `public.schema_migrations`；需并入有序候选链、审批留痕、隔离往返复核后登记：

| 序 | Up 文件 | 配对 Down | 涉及对象 |
| --- | --- | --- | --- |
| 01 | `20261229_sprint12_schema_drift.sql` | `rollback/20261229_sprint12_schema_drift_rollback.sql` | `menus.is_deleted`；`employee.employment_relation/leave_date`；category_limit `target_role` + 复合唯一索引；`score.metric_id` 放宽可空；`hse_assessment_event_log` 表 / 约束 / 索引 / 触发器 |
| 02 | `20261229_sprint12_schema_drift_02_assessment_tables.sql` | `rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql` | `hse_assessment_metric_rule`、`hse_sanwei_score_monthly` 脚手架；category_limit 运行期列 |
| 13 | `20261229_sprint13_assessment_deduction_dedup.sql` | `rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql` | event_log 列 `retry_count/next_retry_at/last_retry_at`；deduction 两段部分唯一索引 `uq_deduction_event_bizkey` / `uq_deduction_monthly_bizkey` |
| 补偿 | `20261230_fix01_assessment_event_compensation.sql` | `rollback/20261230_fix01_assessment_event_compensation_rollback.sql` | event_log 列 `claimed_at`；索引 `idx_assessment_event_claim(status, claimed_at)`；状态机新增 transient `processing` |

另需裁定：经理岗重算台账 `driver_three_violation / driver_monthly`（及 `hse_violator_name_resolution / hse_sanwei_excel / hse_safety_culture_monthly`）的权威表结构、字段、唯一键与重算口径；若不建设，须出具书面豁免并冻结相应路径。

## 7. 时限与联系回填

| 项 | 内容 |
| --- | --- |
| 硬截止 | 不晚于首批发布审批申请；具体日历日期由发布审批人 / 项目经理回填到交付台账，本函不编造日期 |
| 责任落名 | DBA 责任人 / 数据架构责任人 / 后端负责人 / 安全负责人 / 独立评审人姓名：**由项目经理回填** |
| 反馈方式 | 交付物归档路径、版本号、SHA256、审批记录回填至本函附件台账；复核疑问由 WP-G 对接人汇总 |
| 对接回填 | WP-G 对接人：____________；项目经理：____________；发布审批人：____________ |

## 8. 禁止事项（交付物与验收过程共同遵守）

- 不得以代码内枚举 / 注释 / 历史隔离库快照 / 早期本地草案（如 `sql/auth_schema.sql`）替代权威交付物。
- 不得以自建 BASE 表、推断架构或离线推演 Schema 替代正式底座；权威 DDL 到位前，任何隔离库结构 / 指纹不得宣称为权威基准。
- 不得在权威 DDL / 契约中内置生产默认口令、种子数据、生产连接串或个人敏感信息。
- 不得绕过审批链直接入账本；候选迁移未完成独立审批留痕前，仅为候选。
- 本函不构成生产部署、切流、回滚或密钥轮换授权；生产环境零变更。

## 9. 证据索引

| 文件 | 位置 | 内容 |
| --- | --- | --- |
| 外部交付矩阵 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` | D1–D8 逐项状态、缺失内容、影响级别、验收方法 |
| 复核搜索日志 | `F:\hse-sprint13-fix01\evidence\wp-g-external\search-log.md` | 本地 / 远端只读复核命令、时间戳、无命中登记 |
| 远端原始结果 | `F:\hse-sprint13-fix01\evidence\wp-g-external\remote-check.txt` | HSE 与公开仓库 meta / HEAD / 提交 / 分支 / 标签 / PR / Release / 全树名称匹配 |
| Sprint-13 基线报告 | `F:\hse-sprint13\deliverables\SPRINT13-DB-AUTHORITY-STATUS.md`、`SPRINT13-EXTERNAL-DELIVERY-REQUEST.md`、`SPRINT13-SCHEMA-COMPATIBILITY.md` | 8 类交付物缺失证据、格式要求、兼容性现状 |
