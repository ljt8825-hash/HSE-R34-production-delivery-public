# SPRINT13-EXTERNAL-DELIVERY-REQUEST — 双底座权威交付物外部交付请求

| 项 | 内容 |
| --- | --- |
| 来源工作线 | Sprint-13 WP-A（只读审计） |
| 基线坐标 | `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`） |
| 请求状态 | **EXTERNAL_BLOCKED**（交付物未到位前，相关 WP 验收保持 `EXTERNAL_BLOCKED` / `NOT_RUN` / `EXTERNAL_APPROVAL_REQUIRED`，不计 PASS） |
| 适用门禁 | 生产发布审批申请前必须关闭；WP-B 迁移链、WP-F 备份/回滚、WP-C/D/E 身份权限与数据范围验收对照基准 |

> 责任方以**角色**标注（本轮无人员姓名授权信息）；实际审批人/责任人由项目经理与架构负责人在交付台账中落名。截止时间以「Sprint-13 准入门禁 / 生产发布审批申请」为硬约束，具体日历日期由发布审批人回填。

---

## 1. 外部责任矩阵（摘要）

| 级别 | 交付物编号 | 建议外部责任方 | 会签 / 审批人 | 阻断的 WP / 门禁 |
| --- | --- | --- | --- | --- |
| P0 | D1 权威完整 DDL（含 BASE users/employee） | DBA + 数据架构权威方 | 架构负责人会签、安全负责人复核身份/RLS | WP-B 迁移链主路径；WP-F 备份/回滚基线；准入门禁 |
| P0 | D2 权威 Schema 指纹 | DBA | 独立评审人 | WP-B 验收对照；WP-F 回滚指纹门禁 |
| P0 | D3 权威迁移版本账本 | DBA + 后端负责人 | 架构负责人 | WP-B 顺序/幂等/回滚；WP-F 回滚预案 |
| P0 | D4 表/字段/约束/索引权威清单 | DBA | 独立评审人 | WP-B 逐表差异；WP-E 隔离范围 |
| P0 | D7 错误码与事务边界规范 | 后端负责人 + 安全负责人 | 架构负责人 | WP-B 容错；WP-C 一致性；WP-E 越权/回滚 |
| P1 | D5 数据访问接口契约 | 后端负责人 | 安全负责人复核权限/数据范围 | WP-B 接口迁移；WP-C 扣分读写；WP-D 菜单权限；WP-E 跨组织判定 |
| P1 | D6 Outbox/Worker 契约 | 后端负责人 | 安全负责人复核反向写边界 | WP-B 同步链；WP-C 异步一致性；WP-F 一致性门禁 |
| P1 | D8 文件存储契约 | 后端负责人 + 安全负责人 | 架构负责人 | WP-B 附件迁移；WP-F 附件备份/恢复 |

WP 映射：WP-B 迁移链；WP-C 三违自动扣分；WP-D PC menus；WP-E 跨组织隔离；WP-F 迁移回滚/备份。

## 2. 精确交付文件清单与格式要求

> 交付物须为**独立成文、可冻结、可在隔离环境复算**的文件；禁止以代码内枚举/注释/历史隔离库快照替代。所有文件须先做密钥/个人信息/生产数据扫描后归档。

### D1 权威完整 PG DDL（P0）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/ddl/01_base_identity.sql`（BASE 身份表）、`authority/ddl/02_business_tables.sql`（其余全量基础表）、`authority/ddl/03_indexes_constraints.sql`（索引/约束/注释，可选合并） |
| 格式 | PostgreSQL 17 可执行 DDL；UTF-8；含确定执行顺序（文件号前缀 + 内部顺序说明）；`CREATE TABLE/INDEX`、列类型/长度/精度/可空/默认值/CHECK/唯一/外键/注释/权限（GRANT）/RLS 策略齐全；幂等口径明确（`IF NOT EXISTS` 或显式存在性判断） |
| BASE 表必须明确 | `public.users`：`id` 类型（与 001 外键 `integer` 口径对齐或书面裁定偏差）、主键、唯一约束、非空/生成策略、`employee_id` 关联、登录字段、状态字段；`public.employee`：`id` 类型（`bigint` 口径对齐或书面裁定）、主键、唯一约束、非空/生成策略、组织/岗位/用工关系/在职字段；两表权限与 RLS |
| 禁止项 | 不得在权威 DDL 内内置生产默认口令/种子数据；不得引用 MySQL 方言（`AUTO_INCREMENT`/反引号/`InnoDB`/`TINYINT`/`DATETIME`） |
| 随附 | DDL 来源说明（哪些表来自既有脚本冻结、哪些为裁定新增）、与历史碎片 `server/sql/*.sql` / `sql/*.sql` 的替代或保留关系 |

### D2 权威 Schema 指纹（P0）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/fingerprint/schema-fingerprint-authority.json` |
| 内容 | 冻结的表数量、列/约束/索引规模计数 + 关键对象哈希（表名、主键、唯一约束、外键、关键索引）；规范化口径（主键稳定序、无主键表行哈希 multiset、jsonb/json 文本规范化、与物理 ctid 解耦）；生成工具版本与 PG 版本 |
| 格式 | JSON，字段可机读；附复算命令；哈希算法 SHA256（或书面说明算法） |

### D3 权威迁移版本账本（P0）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/ledger/migration-ledger-authority.csv`（或 `.json`）、`authority/ledger/rollback-statements.md` |
| 内容 | 版本号、文件名、文件 SHA256、依赖顺序、基线起点（是否以 D1 为前置）、上滚/下滚语句、失败回滚口径；MySQL 残留脚本处置口径（转 PG17 / 归档 / 废止）；`file_records`、`violation_records` 等由运行期 `ensureTables` 引导的表，须明确建表归属（入账本或写入运行时契约） |
| 格式 | 账本可被执行器对账（版本唯一、SHA256 可校验）；回滚语句可逆序、fail-closed |

### D4 表/字段/约束/索引权威清单（P0）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/inventory/table-column-constraint-index-authority.md`（或 `.csv`） |
| 内容 | 全量表逐列：类型/长度/可空/默认/约束/索引/注释；标注废弃/保留/迁移判定；与代码引用列的对照；差异裁定记录位 |
| 格式 | 成文对照表，可逐表 diff；权威来源 DBA 签字位 |

### D5 数据访问接口契约（P1）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/contracts/api-access-contract.md`（路由清单 + 入参/出参/权限/数据范围/错误码引用 D7） |
| 内容 | Express 统一入口（`/api/mobile/v1/*`、PC/H5 路由）方法/路径/入参出参/鉴权角色/乡镇-部门-员工数据范围；明确小程序不得直连 PG、不得双写、不得旁路写库；旧 `.bak` 与历史管理路由的挂载/禁用口径 |
| 格式 | 可按路由逐项用例核对；状态码与 D7 错误码表一致 |

### D6 Outbox/Worker 契约（P1）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/contracts/outbox-worker-contract.md` |
| 内容 | 同事务入队边界、幂等键（aggregate_type/aggregate_id/sync_revision/event_type）、状态机（pending/processing/retry_wait/done/dead）、租约/重试/死信、`external_record_map` 回写边界；明确禁止飞书反向覆盖 PG 业务表；WPS→PG pull 允许写入的表/字段/幂等键/冲突处置与开关口径 |
| 格式 | 状态流转与失败分支可逐条用例核对；反向写禁令有显式条款 |

### D7 错误码与事务边界规范（P0）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/contracts/error-code-transaction-boundary.md` |
| 内容 | 全量错误码表（码值、HTTP 状态、含义、触发条件、客户端处置）；事务边界（业务行 + 附件 + Outbox 同提交/回滚）；跨表/跨服务一致性判定标准；失败回滚与部分失败口径 |
| 格式 | 成文规范，可与代码枚举逐项对照；安全负责人复核越权/回滚条款 |

### D8 文件存储契约（P1）

| 项 | 要求 |
| --- | --- |
| 文件 | `authority/contracts/attachment-storage-contract.md` |
| 内容 | 附件对象存 COS、PG 存元数据与业务关联的口径；对象键规则、签名 URL 有效期/算法、大小/类型(MIME)校验、生命周期/孤儿回收、删除一致性（对象与元数据一致或可对账）；桶/环境隔离 |
| 格式 | 可在隔离测试桶做 put/get/delete/签名用例核对 |

## 3. 审批与截止要求

| 项 | 要求 |
| --- | --- |
| 交付前置 | 所有交付物经密钥/个人信息/生产数据扫描；不含生产真实口令、连接串、个人手机号/身份证 |
| 审批链 | D1/D2/D3/D4/D7：DBA/后端负责人提交 → 架构负责人会签 → 安全负责人复核身份/RLS/反向写；D5/D6/D8：后端负责人提交 → 安全负责人复核权限与边界 |
| 截止 | **硬约束：不晚于 Sprint-13 准入门禁与生产发布审批申请**；具体日历日期由发布审批人/项目经理回填到本台账。在 D1–D4、D7（P0）到位前，不受理生产发布审批 |
| 版本冻结 | 交付后冻结版本号与 SHA256；任何变更须重新走审批并更新指纹/账本 |

## 4. 验收判据（交付到位后由独立评审人复核）

1. **可复现重建**：在隔离 PG `127.0.0.1:55432` 自建 `test_` 前缀库，按 D1 + D3 账本 fail-closed 从空库重建至基线，无 `relation does not exist`、无半套结构。
2. **指纹一致**：复算 D2 指纹与交付哈希逐位一致；偏差须有书面裁定说明。
3. **清单对账**：D4 清单与隔离库目录逐项 diff，差异对象由 DBA 书面归类（COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED）。
4. **契约可测**：D5/D6/D7/D8 在隔离环境按用例跑路由/权限/数据范围/事务/异步同步/附件存储；反向写路径扫描无遗留 PG 业务写。
5. **基准生效**：以上一致并独立评审签字后，方作为 WP-B/C/D/E/F 验收对照基准；此前相关结论保持阻断/未运行。

## 5. 阻断影响清单（未交付时）

| 阻断项 | 现状 | 影响 |
| --- | --- | --- |
| 空库账本无法起链 | `001` 外键目标 `public.users`/`public.employee` 不存在，事务回滚，`ledger=0`；005–010 未执行 | 迁移链主路径不可在新环境复现；生产/准生产只能以外部基线库为起点 |
| 无权威对照基准 | 缺 D2/D4 指纹与清单 | 无法判定结构漂移；备份/回滚后指纹门禁不可用 |
| 契约未成文 | D5/D6/D7/D8 散落代码内 | 接口权限、事务一致性、反向写边界、附件一致性不可独立验收 |
| 候选链未审批 | 01/02 位于 `pending-approval/`，未入账本、未独立审批 | 生产执行前须补审批留痕；未审批前仅为候选 |
| 历史碎片/MySQL 残留 | 132+15 个碎片 SQL 前后向引用、空库不可复现；`tools/ningjin_hse_schema.sql` 为 MySQL 方言 | 新环境部署依赖旧 dump + 运行期 ensureTables，不符合可审计账本要求 |

## 6. 复验步骤（交付物到位后，WP-A 复核）

1. 归档交付物到证据目录，逐文件计算 SHA256 并登记版本/来源/责任人；确认扫描无密钥与个人信息。
2. 隔离 PG 55432 新建 `test_` 库（不触碰其他 WP 库），按 D3 账本执行器逐版本 fail-closed 上滚；记录空库起点、每版本结果、账本登记。
3. 复算表/列/约束/索引规模与关键对象哈希，与 D2 指纹比对；生成隔离库清单与 D4 逐项 diff。
4. 按 D5/D6/D7/D8 用例核对路由权限、事务回滚、Outbox 状态机/死信、附件存储一致性；扫描反向写 PG 业务表路径。
5. 输出复验报告：一致项、偏差项及裁定、仍阻断项；独立评审签字后更新门禁状态。

## 7. 边界声明

本请求仅列出缺失交付与验收判据；未自行创造 BASE 表或权威 Schema；未将隔离库 169 表/553 行指纹作为权威基准；未连接生产库、未部署切流、未 push/上传。
