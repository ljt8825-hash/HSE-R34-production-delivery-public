# SPRINT13FIX02-PRODUCTION-APPROVAL-CHECKLIST — HSE-Sprint-13-FIX02 WP-D「生产审批材料与外部阻断收口」唯一生产审批清单

| 项 | 内容 |
| --- | --- |
| 工作线 | HSE-Sprint-13-FIX02 WP-D：生产审批材料与外部阻断收口（只读 + 文档；不修仓库代码、不提交、不 push、不连库、不起服务） |
| 候选基线 | `integration/hse-sprint13-fix01-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`（tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，parent `8cfd53aaae317137937c6b639b27dc9e9f538800`） |
| 只读代码工作树 | `F:\hse-sprint13-fix02-gate\worktrees\candidate`（本轮不修改） |
| 机器可读清单 | `F:\hse-sprint13-fix02-gate\evidence\wp-d\approval-checklist.json`（与本文件同口径、同编号） |
| 报告日期 | 2026-12-30（UTC+8） |
| 执行环境 | Windows + PowerShell 7；未连 5432 / 55432 / 55433 / 55434 / 腾讯云 / 生产；未触碰运行中服务 |
| 生产准入口径 | **NOT_READY**；本清单不构成部署、切流、回滚、密钥轮换或生产发布授权 |

> **状态口径**：`已提供`（候选/隔离证据齐备且可复核）、`部分`（候选侧有脚本/代码/隔离实测，但生产权威交付物或成文基准缺失）、`缺失`（仓库与隔离证据均无对应交付物）、`EXTERNAL_BLOCKED`（依赖外部责任方交付或生产授权，本轮无权限获取，不计 PASS）。
> `NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 均不计 PASS。代码通过、单测通过、报告完成、上传成功均 ≠ 生产 READY。
> **禁止口径**：不得把缺失材料写成「已确认」；不得自行生成权威 Schema / BASE 表 / 权威指纹替代 DBA 交付；隔离库快照（166/169/176 表规模）、历史碎片 SQL、代码内枚举与注释、早期本地草案均**不作为**权威基准。

---

## 1. 清单统计总览

> 影响分级：**阻断** = 该项不关闭前不受理首批生产发布审批；**条件阻断** = 不关闭则首批相关能力不得对外放行/不得作为首批承诺；**非阻断** = 属后置能力，首批不切流、不开放，但须在发布说明与菜单中冻结旧链路。

| 分组 | 编号 | 项 | 当前状态 | 对首批上线影响 |
| --- | --- | --- | --- | --- |
| P0 | P0-1 | 权威 PostgreSQL 完整 DDL（除 BASE 身份表外全量基础表） | EXTERNAL_BLOCKED | 阻断 |
| P0 | P0-2 | BASE `public.users` / `public.employee` 身份表定义 | EXTERNAL_BLOCKED | 阻断 |
| P0 | P0-3 | 权威 Schema 指纹 | EXTERNAL_BLOCKED | 阻断 |
| P0 | P0-4 | 权威迁移版本账本 | EXTERNAL_BLOCKED | 阻断 |
| P0 | P0-5 | 完整表 / 字段 / 约束 / 索引权威清单 | EXTERNAL_BLOCKED | 阻断 |
| P0 | P0-6 | 数据库错误码 / 事务边界 / 幂等契约 | EXTERNAL_BLOCKED | 阻断 |
| P1 | P1-1 | Outbox / Worker 契约 | EXTERNAL_BLOCKED | 条件阻断（同步链对外验收） |
| P1 | P1-2 | 数据访问接口契约 | EXTERNAL_BLOCKED | 条件阻断（API 权限/数据范围验收） |
| P1 | P1-3 | COS 文件及预签名访问契约 | EXTERNAL_BLOCKED | 条件阻断（附件闭环对外放行） |
| P1 | P1-4 | 经理岗三违与月度考核权威台账定义 | EXTERNAL_BLOCKED | 非阻断首批人工闭环；条件阻断自动考核（B4）解锁 |
| DBA/运维 | OPS-1 | 生产只读盘点 | EXTERNAL_BLOCKED | 阻断 |
| DBA/运维 | OPS-2 | 生产备份策略及真实校验 | 部分（生产侧缺失 / EXTERNAL_BLOCKED） | 阻断 |
| DBA/运维 | OPS-3 | RPO / RTO 目标 | 缺失 | 阻断 |
| DBA/运维 | OPS-4 | 迁移失败恢复与应用回滚顺序 | 部分（生产成文基准缺失） | 阻断 |
| DBA/运维 | OPS-5 | Node / PostgreSQL / Git 版本基线 | 部分（生产版本未核查） | 条件阻断（上线前必须核实一致） |
| DBA/运维 | OPS-6 | Express 运行目录、Nginx、HTTPS、systemd/PM2 进程管理 | 部分（生产侧 EXTERNAL_BLOCKED） | 阻断 |
| DBA/运维 | OPS-7 | 日志、监控、磁盘、备份观测 | 部分（监控/磁盘/生产备份 NOT_RUN） | 阻断 |
| DBA/运维 | OPS-8 | 旧 H5 / 旧 Worker 写入路径处置方案 | 部分（后置隔离成文；下线/切流验收待裁定） | 非阻断（首批不切流；旧链路须冻结不关闭） |

**汇总**：P0 6 项全部 EXTERNAL_BLOCKED（阻断 6）；P1 4 项全部 EXTERNAL_BLOCKED（条件阻断 4，其中 P1-4 对首批人工闭环非阻断、仅阻断自动考核解锁）；DBA/运维 8 项中阻断 6、条件阻断 1、非阻断 1。**无一项权威外部交付物在本轮窗口内到位。**

---

## 2. P0 项（首批发布审批申请前必须关闭）

### P0-1 权威 PostgreSQL 完整 DDL（除 BASE 身份表外全量基础表）

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-1（对应外部矩阵 D1a / 阻断 B-01） |
| 责任角色 | DBA + 数据架构权威方；架构负责人会签；安全负责人复核身份 / RLS |
| 必须提供的具体材料 | ① PostgreSQL 17 可执行、UTF-8、无 MySQL 方言的全量基础表 DDL；② 确定的文件号前缀与内部执行顺序；③ 逐表列类型 / 长度 / 精度 / 可空 / 默认值 / CHECK / 唯一 / 外键 / 列与表注释 / GRANT 权限 / RLS 策略；④ 幂等口径（`IF NOT EXISTS` 或显式存在性判断，可重复执行，失败整体回滚不产生半套结构）；⑤ 与历史碎片 `server/sql/*.sql`（163 个文件）、`sql/*.sql`（15 个文件）、`tools/ningjin_hse_schema.sql`（MySQL 方言）的替代 / 保留 / 归档 / 废止关系说明；⑥ 来源说明（哪些表来自既有脚本冻结、哪些为裁定新增）；⑦ 归档逐文件 SHA256 与责任人签字位 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。仓库内无权威全量 DDL；正式迁移 `server/db/migrations/001–010` 仅覆盖 R03/R04 局部表；`sql/unified_schema.sql`(48410B)、`server/sql/*.sql` 为历史碎片，空库不可复现；`tools/ningjin_hse_schema.sql` 为 MySQL 方言。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D1a；`SPRINT13FIX01-PRODUCTION-BLOCKERS.md` B-01；`F:\hse-sprint13-fix01\evidence\wp-g-external\search-log.md` L2、`remote-check.txt` |
| 对首批上线影响 | **阻断**。空库不能按权威基线可审计重建；新环境只能依赖旧 dump + 运行期 `ensureTables`，不满足可审计账本要求；阻断 WP-B 迁移链主路径与 WP-F 备份/回滚权威对照基准。首批 PG 底座在 P0-1 到位前不能作为可审计重建基线 |
| 验收方式（可执行） | 交付物逐文件 SHA256 登记 → 隔离 `test_` 前缀库按 P0-1 + P0-4 账本 fail-closed 从空库重建，无 `relation does not exist`、无半套结构 → 与 P0-3 指纹、P0-5 清单比对一致 → 独立评审签字冻结基准 |
| 最迟完成节点 | 不晚于首批发布审批申请；具体日历日期由发布审批人 / 项目经理回填到交付台账，本清单不编造日期 |

### P0-2 BASE `public.users` / `public.employee` 身份表定义

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-2（对应外部矩阵 D1b / 阻断 B-02、B-03） |
| 责任角色 | DBA + 数据架构权威方；安全负责人复核身份字段 / 唯一约束 / RLS；架构负责人会签 |
| 必须提供的具体材料 | ① `public.users`：`id` 类型（与 001 外键 `integer` 口径对齐或书面裁定偏差）、主键、唯一约束、非空 / 生成策略、`employee_id` 关联、登录字段、状态字段；② `public.employee`：`id` 类型（`bigint` 口径对齐或书面裁定）、主键、唯一约束、非空 / 生成策略、组织 / 岗位 / 用工关系 / 在职字段；③ 两表权限与 RLS 策略冻结；④ 不得内置生产默认口令、种子账号或业务数据；⑤ 归档 SHA256 与签字位 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。仓库 `*.sql` 正则 `CREATE TABLE public.(users|employee)` 0 命中；`sql/auth_schema.sql`(3177B) 为早期本地草案（无 schema 前缀、`users.id SERIAL`、含默认 admin bcrypt 种子、无 `employee` 建表语句）；001 共 10 处外键引用 `public.users(id)` / `public.employee(id)`。空库账本起链阻断点：001 外键目标不存在即事务回滚，`ledger=0`。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D1b；`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 1b 行；`SPRINT13FIX01-MIGRATION-REVIEW.md` §7（空库 bootstrap EXTERNAL_BLOCKED） |
| 对首批上线影响 | **阻断**。身份链 / 权限 / 数据范围验收无基准；涉及身份、权限、跨组织范围的验收不可闭环；正式空库 bootstrap 不可通过（B-03 由本项决定） |
| 验收方式（可执行） | 隔离重建后外键目标齐全；身份表主键 / 唯一 / 非空 / RLS 纳入 P0-5 清单 diff；身份链读写用例（登录 / 绑定 / 员工关联 / 跨组织拒绝）通过；独立评审签字 |
| 最迟完成节点 | 不晚于首批发布审批申请；日历日期由发布审批人回填 |

### P0-3 权威 Schema 指纹

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-3（对应外部矩阵 D2 / 阻断 B-04） |
| 责任角色 | DBA；独立评审人复核 |
| 必须提供的具体材料 | ① 冻结的表数量、列 / 约束 / 索引规模计数；② 关键对象哈希（表名、主键、唯一约束、外键、关键索引）；③ 规范化口径说明（主键稳定序、无主键表行哈希 multiset、jsonb/json 文本规范化、与物理 ctid 解耦）；④ 生成工具版本与 PG 版本声明；⑤ 哈希算法（SHA256，或书面说明其它算法）；⑥ 隔离复算命令与复算结果 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。公开仓库 `Sprint-12/.../schema-fingerprint-sprint12-candidate.json` 为隔离库 `test_hse_sprint12_mig_v2` 快照（169 表 / 553 行），由历史候选链 + 运行期 `ensureTables` 混合形成，**非权威**；隔离自测工具 `deploy/tests/sprint13/db-fingerprint.cjs`、`fp-self-test.cjs` 仅证明指纹工具可用，不构成权威指纹基准。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D2；`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md` §4（指纹自测 A/B/C 4 断言 pass，仅工具有效性证据） |
| 对首批上线影响 | **阻断**。备份 / 回滚后指纹门禁不可用；结构漂移不可判定（无基准可比）；WP-F 备份恢复与发布回滚准入缺权威对照 |
| 验收方式（可执行） | 隔离环境复算指纹与 D2 交付哈希逐位一致；任何偏差须有书面裁定说明；指纹生成命令与工具版本随附可复算 |
| 最迟完成节点 | 不晚于首批发布审批申请；日历日期由发布审批人回填 |

### P0-4 权威迁移版本账本

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-4（对应外部矩阵 D3 / 阻断 B-05） |
| 责任角色 | DBA + 后端负责人；架构负责人复核 |
| 必须提供的具体材料 | ① 账本权威基线起点（是否以 P0-1 DDL 为前置）；② 全量版本登记：版本号、文件名、文件 SHA256、依赖顺序、审批状态与审批人；③ 上滚 / 下滚语句与失败回滚口径；④ MySQL 残留脚本处置口径（转 PG17 / 归档 / 废止）；⑤ 运行期 `ensureTables` 引导表（`file_records`、`violation_records` 等）建表归属裁定（入账本或写入运行时契约）；⑥ 候选链（见 §4.1）审批留痕后登记入账本的位置 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。候选链（01/02/13 + FIX01 补偿）均为 PENDING APPROVAL，未写入 `public.schema_migrations`，状态 `EXTERNAL_APPROVAL_REQUIRED`；`server/db/migrations/007_r04_legacy_migration_ledger.sql` 为历史账本表结构，非权威账本内容。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D3、§3.1；`SPRINT13FIX01-MIGRATION-REVIEW.md` §7；`SPRINT13FIX01-RELEASE-READINESS.md` R-3 |
| 对首批上线影响 | **阻断**。迁移顺序 / 幂等 / 回滚验收不可闭环；备份预案缺权威基准；新环境部署不能以可审计账本复现；候选迁移生产执行无留痕基准 |
| 验收方式（可执行） | 空库按 P0-4 账本逐版本 fail-closed 上滚至基线；账本版本唯一、SHA256 可校验；全链往返 up→幂等→down→up 0 差异；回滚可逆序、fail-closed；候选链审批留痕后登记入账本 |
| 最迟完成节点 | 不晚于首批发布审批申请；日历日期由发布审批人回填 |

### P0-5 完整表 / 字段 / 约束 / 索引权威清单

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-5（对应外部矩阵 D4 / 阻断 B-06） |
| 责任角色 | DBA；独立评审人复核 |
| 必须提供的具体材料 | ① 全量表逐列对照：表名、列名、类型 / 长度 / 可空 / 默认值、约束、索引、注释；② 废弃 / 保留 / 迁移判定标注（COMPATIBLE / NEEDS_MIGRATION / BUSINESS_CONFIRMATION_REQUIRED / BLOCKED）；③ 与代码引用列的对照；④ 差异裁定记录位；⑤ DBA 签字位与独立评审人复核位 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。现有 `server/db/migrations/schema-contract.json`(15196B) 仅覆盖 6 张 R03/R04 表；`server/db/audit/t3-schema-compat-audit.json`(2,334,344B) 为源码静态扫描产物，非清单基准。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D4；`SPRINT13-DB-AUTHORITY-STATUS.md` §2 第 4 行 |
| 对首批上线影响 | **阻断**。逐表差异判定不可做；隔离范围与权威基线无法逐项对账；权限 / 数据范围边界核对缺基准 |
| 验收方式（可执行） | 隔离库目录与 P0-5 清单逐项 diff；差异对象由 DBA 书面归类并签字；清单可逐表机读比对 |
| 最迟完成节点 | 不晚于首批发布审批申请；日历日期由发布审批人回填 |

### P0-6 数据库错误码 / 事务边界 / 幂等契约

| 字段 | 内容 |
| --- | --- |
| 编号 | P0-6（对应外部矩阵 D7 / 阻断 B-07） |
| 责任角色 | 后端负责人 + 安全负责人；架构负责人复核 |
| 必须提供的具体材料 | ① 全量错误码表：码值、HTTP 状态、含义、触发条件、客户端处置；② 事务边界成文规范（业务行 + 附件 + Outbox 同提交 / 回滚）；③ 跨表 / 跨服务一致性判定标准；④ 失败回滚与部分失败口径；⑤ 幂等键与唯一约束兜底口径成文；⑥ 越权 / 回滚条款经安全负责人复核签字位 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。错误码分散在 `constants/r03Contracts.js` 与各 Service；业务事务在各 Service `BEGIN/COMMIT/ROLLBACK`；扣分写入与对象快照重算当前**非单事务**，存在「扣分已提交、快照未刷新」窗口（以幂等 + 两段部分唯一索引 + 事件状态机 + 补偿重放收敛兜底）。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D7；`SPRINT13FIX01-ASSESSMENT-COMPENSATION.md` §8（单事务窗口 NOT_RUN）；`SPRINT13FIX01-RELEASE-READINESS.md` R-4、B-10 |
| 对首批上线影响 | **阻断**。容错判定、扣分一致性、越权 / 回滚口径验收不可闭环；首批三违闭环的事务一致性无可评审标准 |
| 验收方式（可执行） | 成文规范与代码枚举逐项对照；越权 / 回滚条款经安全负责人复核；跨表 / 跨服务一致性判定标准可落地为隔离用例 |
| 最迟完成节点 | 不晚于首批发布审批申请；日历日期由发布审批人回填 |

---

## 3. P1 项（首批相关能力放行前完成隔离复核 + 安全复核）

### P1-1 Outbox / Worker 契约

| 字段 | 内容 |
| --- | --- |
| 编号 | P1-1（对应外部矩阵 D6 / 阻断 B-14 一部分） |
| 责任角色 | 后端负责人；安全负责人复核反向写边界 |
| 必须提供的具体材料 | ① 同事务入队边界成文条款；② 幂等键定义（aggregate_type / aggregate_id / sync_revision / event_type）；③ 状态机（pending / processing / retry_wait / done / dead）、租约 / 重试 / 死信规则；④ `external_record_map` 回写边界；⑤ 禁止飞书反向覆盖 PG 业务表的显式条款；⑥ WPS→PG pull 允许写入的表 / 字段 / 幂等键 / 冲突处置与开关口径 |
| 当前状态 | **EXTERNAL_BLOCKED — 未成文契约**。代码层现状：Outbox 入队强制事务 client（拒绝 Pool）；Worker 声明 PG→飞书单向、目标白名单；feishu 客户端无 PG 业务写；WPS pull 单向、幂等、双闸 fail-closed。代码内实现与注释不替代成文契约。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D6；`SPRINT13-DB-AUTHORITY-STATUS.md` §3.1–3.2 |
| 对首批上线影响 | **条件阻断**。同步链验收、异步落库一致性、反向写审计闭环不可独立验收；飞书 / WPS 方向边界缺成文门禁。在契约成文并复核前，同步链路不作为首批已验收能力对外承诺 |
| 验收方式（可执行） | 状态流转与失败分支逐条用例核对；反向写 PG 业务表路径扫描无遗留；WPS pull 写入表 / 字段 / 冲突处置与开关口径在契约中固化；安全负责人签字 |
| 最迟完成节点 | 不晚于首批发布审批申请；首批相关能力放行前完成隔离用例复核；日历日期由发布审批人回填 |

### P1-2 数据访问接口契约

| 字段 | 内容 |
| --- | --- |
| 编号 | P1-2（对应外部矩阵 D5 / 阻断 B-14 一部分） |
| 责任角色 | 后端负责人；安全负责人复核权限 / 数据范围 |
| 必须提供的具体材料 | ① Express 统一入口路由清单：`/api/mobile/v1/*`、PC / H5 路由的方法 / 路径 / 入参 / 出参 / 鉴权角色 / 乡镇-部门-员工数据范围；② 小程序不得直连 PG、不得双写、不得旁路写库的成文条款；③ 旧 `.bak` 与历史管理路由的挂载 / 禁用口径；④ 状态码与 P0-6 错误码表一致 |
| 当前状态 | **EXTERNAL_BLOCKED — 未成文契约**。路由挂载散见 `server/app.js` 与各 route 文件（100+，含历史 `.bak`）；`miniprogram/` 无 DB 连接配置（不直连 PG）。代码内路由 / 中间件不替代成文契约。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D5；`SPRINT13FIX01-PERMISSIONS-AUDIT.md`（G-1~G-8 余量） |
| 对首批上线影响 | **条件阻断**。接口迁移核对、扣分读写、菜单权限、跨组织判定不可独立验收；首批 API 权限 / 数据范围边界缺成文基准 |
| 验收方式（可执行） | 按路由逐项用例核对；权限与数据范围 HTTP+DB 双核验；扫描无小程序直连 PG、无双写、无旁路写库路径 |
| 最迟完成节点 | 不晚于首批发布审批申请；首批 PC 上线前完成隔离用例复核；日历日期由发布审批人回填 |

### P1-3 COS 文件及预签名访问契约

| 字段 | 内容 |
| --- | --- |
| 编号 | P1-3（对应外部矩阵 D8 / 阻断 B-14 一部分、B-15） |
| 责任角色 | 后端负责人 + 安全负责人；架构负责人复核 |
| 必须提供的具体材料 | ① 对象存 COS、PG 存元数据与业务关联的成文口径；② 对象键规则；③ 签名 URL 有效期 / 算法；④ 大小 / 类型(MIME) / 魔数校验口径；⑤ 生命周期 / 孤儿回收规则；⑥ 删除一致性（对象与元数据一致或可对账）；⑦ 桶 / 环境隔离口径；⑧ 桶最小权限 / 服务端加密 / 防盗链经安全负责人复核 |
| 当前状态 | **EXTERNAL_BLOCKED — 未成文契约；真实 COS NOT_RUN**。代码层现状：`attachmentStorage.js` 提供 put/get/delete/getSignedUrl（HMAC-SHA1 COS 签名、对象键防穿越）；`attachmentGcService.js` 两阶段孤儿 GC；`biz_attachments` 元数据表在 001。隔离运行 `ATTACHMENT_STORAGE=mock`；真实 COS 对象上传 / 下载 / 预签名本轮 NOT_RUN（隔离无凭据）；生产 COS 桶策略未核查。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` D8；`SPRINT13FIX01-RUNTIME-VERIFICATION.md` §5、§9.2；`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md` §2.2、§5 |
| 对首批上线影响 | **条件阻断**。附件迁移与备份 / 恢复一致性验收缺基准；首批附件上传闭环须在隔离测试桶完成用例并经安全复核；在契约与真实桶复核完成前，附件能力按隔离 mock 口径披露，不宣称生产 COS 已验证 |
| 验收方式（可执行） | 隔离测试桶 put/get/delete/签名用例通过；元数据关联与删除一致性对账；桶最小权限 / 生命周期经安全负责人复核 |
| 最迟完成节点 | 不晚于首批发布审批申请；首批附件能力对外放行前完成；日历日期由发布审批人回填 |

### P1-4 经理岗三违与月度考核权威台账定义

| 字段 | 内容 |
| --- | --- |
| 编号 | P1-4（对应外部矩阵 §3.2 / 阻断 B-12、B4 解锁条件） |
| 责任角色 | 业务代表 + 数据架构权威方；后端负责人配合；安全负责人复核 |
| 必须提供的具体材料 | ① `driver_three_violation`、`driver_monthly`（另有 `hse_violator_name_resolution`、`hse_sanwei_excel`、`hse_safety_culture_monthly`）等经理岗重算台账的权威表结构、字段、唯一键；② 来源适配器与重算口径；③ 若业务决定不建，须出具书面豁免并在代码与契约中冻结相应路径 |
| 当前状态 | **EXTERNAL_BLOCKED — 未交付**。基线库不存在上述权威定义；经理岗重算路径保持关闭 / 隔离，WP 线不代为造表、不虚构数据。来源证据：`SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` §3.2；`SPRINT13FIX01-ASSESSMENT-CONSISTENCY.md` §6 C8、§7；`SPRINT13FIX01-FIRST-RELEASE-SCOPE-FREEZE.md` §4（B4 隔离方案） |
| 对首批上线影响 | **对首批人工三违闭环非阻断**（人工考核为首批唯一对外考核通道）；**条件阻断自动考核（B4）解锁**：台账定义到位或书面豁免前，三违自动扣分及自动传导不得对外开放、不得在菜单 / 发布说明中作为已完成能力宣传 |
| 验收方式（可执行） | 台账定义纳入 P0-1/P0-5 清单；重算口径可在隔离库复算对账；或取得书面豁免并核对代码路径已冻结；业务代表与数据架构签字 |
| 最迟完成节点 | 自动考核拟对外放行前必须关闭；不晚于对应能力发布审批申请；日历日期由发布审批人回填 |

---

## 4. DBA / 运维项（生产准入与运行态收口）

### OPS-1 生产只读盘点

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-1（对应阻断 B-09、R-13） |
| 责任角色 | 发布审批人授权；运维负责人 + DBA 执行；安全负责人复核脱敏 |
| 必须提供的具体材料 | 授权后的生产主机只读盘点留档：OS 版本 / 补丁、运行进程、监听端口、进程环境（脱敏）、PG 版本与扩展、Nginx / Cloudflare 版本与配置、COS 桶与 Outbox 在线状态、APM / 日志采集挂接情况；输出与隔离配置对照 |
| 当前状态 | **EXTERNAL_BLOCKED — 无生产只读授权**。未连接生产域名 / 5432 / 腾讯云，未做任何推断；仓库只读核查结论不能替代生产主机盘点。来源证据：`SPRINT13FIX01-RUNTIME-VERIFICATION.md` §9.2；`SPRINT13FIX01-PRODUCTION-BLOCKERS.md` B-09；`SPRINT13FIX01-RELEASE-READINESS.md` R-13 |
| 对首批上线影响 | **阻断**。生产实际拓扑、版本、配置与候选基线是否一致未核实，不具备发布审批前提 |
| 验收方式（可执行） | 授权后执行只读盘点，输出脱敏留档；与隔离配置 / 候选基线逐项对照，偏差项书面归类；运维负责人与安全负责人签字 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-2 生产备份策略及真实校验

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-2（对应阻断 A10 / B-18 一部分） |
| 责任角色 | DBA + 运维负责人；后端负责人配合 |
| 必须提供的具体材料 | ① 生产备份策略成文：全量 / 增量 / WAL 归档频率、保留周期、加密、异地副本、存储位置与最小权限；② 备份工具与命令（候选侧 `deploy/backup-db.sh`、`deploy/cron-backup.sh` 为脚本基础）；③ 生产备份真实校验记录：备份文件大小 / SHA256、恢复到独立库的逐表一致性比对；④ 附件对象（COS）备份 / 异地口径 |
| 当前状态 | **部分 — 生产侧缺失 / EXTERNAL_BLOCKED**。候选侧已有备份脚本与隔离实测：`pg_dump -Fc` 备份 1,053,804 字节，SHA256 `E01CACD9F8A7E2799736BCF1EAFB9B7ABA1DA9816B3F5048AB1A21ABE4001B43`，`pg_restore` 到独立库后 166 表 / 553 行逐表 `identical=true`；指纹自测 A/B/C 4 断言 pass。但生产备份策略文档、生产备份真实执行与恢复校验、PITR / 加密 / 异地副本均 NOT_RUN / EXTERNAL_BLOCKED。来源证据：`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md` §2–§4、§6；`SPRINT13FIX01-RELEASE-READINESS.md` R-14、B-18 |
| 对首批上线影响 | **阻断**。无生产备份与可恢复性证据，首批上线后数据丢失风险不可接受；隔离备份闭环不能替代生产备份校验 |
| 验收方式（可执行） | 生产备份按策略执行并登记 SHA256；恢复演练到独立库 / 独立实例，逐表指纹比对一致；加密与异地副本配置经 DBA 复核；记录命令、退出码、产物哈希与比对结果 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-3 RPO / RTO 目标

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-3（Sprint-13/FIX01 未成文缺口） |
| 责任角色 | 发布审批人 + 业务代表定标；DBA + 运维负责人给出可达性评估 |
| 必须提供的具体材料 | ① 成文 RPO（可容忍数据丢失窗口）与 RTO（故障恢复时间目标）指标；② 与备份策略（OPS-2）、PITR、备用节点、回滚预案对应的可达性说明；③ 指标未达标时的风险接受签字 |
| 当前状态 | **缺失**。候选侧 Runbook 与隔离报告均未给出 RPO/RTO 指标；PITR / WAL 归档 NOT_RUN。来源证据：`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md` §6（PITR NOT_RUN）；`SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` §6 |
| 对首批上线影响 | **阻断**。无 RPO/RTO 目标则备份频率、保留周期、恢复预案与回滚时限无验收基准；故障容忍度未经业务确认 |
| 验收方式（可执行） | 业务代表与发布审批人书面确认 RPO/RTO；DBA/运维对照备份与恢复手段评估可达性；不达标项取得风险接受签字 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-4 迁移失败恢复与应用回滚顺序

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-4（对应阻断 A10 / B-08 一部分） |
| 责任角色 | 后端负责人 + DBA；运维负责人执行；架构负责人复核 |
| 必须提供的具体材料 | ① 生产迁移失败恢复顺序：停止写入与 Worker → 失败事务处置 → 增量迁移回滚（按 P0-4 账本逆向 SQL，人工审批）→ 保留日志；② 应用回滚顺序：停看护 / 自动拉起 → 停当前 release 并确认端口释放 → 回退制品 / 配置 → 拉起上一稳定版本 → 健康复核 → 数据复核 → 记录上报；③ 已提交增量迁移不自动 DROP 的裁定口径；④ 回滚后指纹 / 关键表行数对账基准 |
| 当前状态 | **部分 — 生产成文基准缺失**。候选侧材料：`deploy/rollback.sh`（Compose 回滚包装）、`deploy/PRODUCTION_READINESS_RUNBOOK.md` §6（回滚条件与步骤）、`deploy/deploy.sh`；隔离原生 Node 已实测：坏版本失败关闭 exit 1 未监听 → 回滚 release-a 健康 200 → 重启后指纹与基线 `identical=true`。但 Compose 运行态 NOT_RUN；生产迁移失败恢复与应用回滚顺序未与 P0-4 权威账本对齐成文；生产回滚演练未做。来源证据：`SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md` §5；`SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` §2.2；`SPRINT13FIX01-PRODUCTION-BLOCKERS.md` B-08 |
| 对首批上线影响 | **阻断**。回滚顺序与迁移失败处置未形成生产可执行基准，故障场景下可能扩大数据不一致；隔离回滚演练不能替代生产预案 |
| 验收方式（可执行） | 回滚预案与 P0-4 账本逆向语句逐条对齐；在授权预发 / 隔离 Compose 环境执行回滚演练（健康探针 + 指纹对账）；预案经后端、DBA、运维签字 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-5 Node / PostgreSQL / Git 版本基线

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-5（对应阻断 B-08 版本一致性前置） |
| 责任角色 | 运维负责人 + 后端负责人；DBA 提供 PG 版本 |
| 必须提供的具体材料 | ① 生产与候选一致的 Node 版本（候选 engines `>=22.18.0`，隔离实测 `v22.23.2`）；② 生产 PostgreSQL 主版本 / 小版本 / 扩展清单（隔离为 PG17）；③ 生产构建所用 Git 版本与提交 SHA（须与候选 `a585862f…` 可追溯）；④ 关键依赖锁定版本（express 4.22.2、pg 8.22.0、jsonwebtoken 9.0.3、bcrypt 6.0.0、multer 1.4.5-lts.2、winston 3.19.0、ws 8.21.1 等）与 lockfile 来源核对记录 |
| 当前状态 | **部分 — 生产版本未核查**。候选侧隔离实测：Node `v22.23.2`；lockfile `server/package-lock.json` 616 个 resolved 源仅 `registry.npmjs.org`(79) 与 `registry.npmmirror.com`(537)，无 git / 私有 / 非 registry 源；证据 `app/versions-lockfile-audit.json`。生产 Node / PG / Git 版本无只读核查记录（EXTERNAL_BLOCKED）。来源证据：`SPRINT13FIX01-RUNTIME-VERIFICATION.md` §8、`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md` §4 |
| 对首批上线影响 | **条件阻断**。上线前必须核实生产版本与候选基线一致；版本偏差未裁定前不得部署。版本不一致本身不阻断审批准备工作，但阻断放行 |
| 验收方式（可执行） | 生产只读采集 `node --version`、PG `version()` / 扩展清单、Git 版本与制品 SHA；与候选基线逐项比对；偏差项书面裁定 |
| 最迟完成节点 | 首批制品部署前必须核实；审批申请前形成版本对照表 |

### OPS-6 Express 运行目录、Nginx、HTTPS、systemd / PM2 进程管理

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-6（对应阻断 B-08、编排形态裁定） |
| 责任角色 | 运维负责人 + 后端负责人；安全负责人复核 TLS / 上游 |
| 必须提供的具体材料 | ① Express 生产运行目录、工作目录、非 root 运行用户、环境变量来源与最小权限；② Nginx 站点配置（上游、端口、TLS 证书 / 协议 / 加密套件、HTTPS 跳转）；③ 进程管理器裁定（systemd / PM2 / Compose）及看护 / 自动拉起配置；④ 正式编排形态书面裁定：仓库自声明唯一权威生产编排为 `deploy/docker-compose.production.yml`（frontend nginx:alpine / backend node:24-slim 绑 127.0.0.1:3000 / outbox-worker 独立进程无 HTTP / db postgres:17-alpine / backup profile），PM2 `ecosystem.config.js` 为备用 / 历史；二者口径须在生产只读核查或发布决策会统一 |
| 当前状态 | **部分 — 生产侧 EXTERNAL_BLOCKED**。候选侧存在：`deploy/docker-compose.production.yml`(11,626B)、`deploy/Dockerfile.backend`(非 root uid 1001)、`deploy/Dockerfile.frontend`、`deploy/nginx/hse.conf`、`deploy/nginx.conf`、根与 `server/ecosystem.config.js`（PM2 备用）、`deploy/.env.production.example`。本机无 Docker，Compose 运行态 NOT_RUN；生产主机实际进程管理器、TLS 配置、HTTPS 启用情况无授权只读核查。来源证据：`SPRINT13FIX01-RUNTIME-VERIFICATION.md` §9.1；`SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` §1；`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md` §5 |
| 对首批上线影响 | **阻断**。生产部署形态、TLS 与进程看护未核实成文，不具备发布准入条件；不得为通过隔离测试而把生产改为原生 Node，也不得假定 Compose 已可用 |
| 验收方式（可执行） | 生产只读核查进程管理器 / 上游 / TLS / 证书有效期；与候选编排配置对照；编排形态由发布决策会书面裁定；授权预发环境 Compose 构建与健康检查通过 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-7 日志、监控、磁盘、备份观测

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-7（对应阻断 B-18、R-14） |
| 责任角色 | 运维负责人 + 后端负责人；安全负责人复核日志脱敏 |
| 必须提供的具体材料 | ① 生产日志路径、轮转 / 保留策略、脱敏规则落地确认；② 监控 / APM 挂接：健康探针、错误率、响应时间、Outbox 堆积、Worker 失败告警；③ 磁盘容量 / inode / 附件与日志增长预警；④ 备份任务在线状态与失败告警；⑤ 审计日志（`sys_operation_log`）落库与可检索口径 |
| 当前状态 | **部分 — 监控 / 磁盘 / 生产备份观测 NOT_RUN**。候选侧隔离证据：运行日志为结构化 JSON（`requestId/method/url/statusCode/responseTimeMs/ip` 等），敏感查询参数 `st/token/...` 脱敏，应用与服务日志未发现 DB 密码 / JWT 明文；文件操作审计写 `sys_operation_log`；配置 / 秘密 / COS 守卫 26 断言全过。线上 APM / 告警 / 磁盘预警 / 备份任务在线表现 NOT_RUN，未接入观测链路。来源证据：`SPRINT13FIX01-RUNTIME-VERIFICATION.md` §7；`SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` §4；`SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md` §3、§5 |
| 对首批上线影响 | **阻断**。首批上线后无监控告警与磁盘 / 备份观测，故障与增长风险不能及时发现；日志脱敏代码路径已验证，但生产观测闭环未建立 |
| 验收方式（可执行） | 生产日志脱敏抽样复核；监控指标与告警规则清单落地；磁盘 / 备份预警可用；审计记录可检索；运维负责人签字 |
| 最迟完成节点 | 首批发布审批申请前；日历日期由发布审批人回填 |

### OPS-8 旧 H5 / 旧 Worker 写入路径处置方案

| 字段 | 内容 |
| --- | --- |
| 编号 | OPS-8（对应 B2 / B3 / B-20） |
| 责任角色 | 后端负责人 + 前端负责人；运维负责人；业务代表确认范围 |
| 必须提供的具体材料 | ① 旧 H5 现状清单：前端仍调用旧 `/api/mobile/*`（71 处）、0 处 v1；旧会话模型在线状态；② 旧 Worker（Cloudflare Worker / 旧域名反代）现状与并行关系；③ 处置方案：首批不切流、不关闭旧链路；旧 H5 全量迁移到 Express v1、主机侧部署核实、边缘放开 v1、灰度 / 回退预案；④ 旧 Worker 下线前置条件（移动端 v1 全量切流 + 边缘路由放开 + 回退预案验证）；⑤ 首批发布说明中旧链路保留 / 后置的书面口径 |
| 当前状态 | **部分 — 后置隔离成文；下线 / 切流验收待裁定**。范围冻结已成文：B1 小程序、B2 旧 H5、B3 旧 Worker 不进首批发布清单，代码 / 路由 / 表 / 测试未删改，旧 Worker / 旧域名不得关闭；恢复条件见范围冻结 §3、§4。但旧 H5 迁移工作量与切流计划、旧 Worker 下线时点未在发布决策会上裁定；线上旧 Worker 版本与 Secret 未只读核查（EXTERNAL_BLOCKED）。来源证据：`SPRINT13FIX01-FIRST-RELEASE-SCOPE-FREEZE.md` §3（B1/B2/B3）、§6.2；`SPRINT13FIX01-PRODUCTION-BLOCKERS.md` B-20 |
| 对首批上线影响 | **非阻断**（首批不切流、不开放移动端 v1 边缘路由）；但首批发布必须显式冻结旧链路保留口径，禁止在未完成切流验收前关闭旧 Worker / 旧域名；旧链路下线属独立后置阶段 |
| 验收方式（可执行） | 发布说明与菜单核对无 v1 新开放入口；旧 Worker 鉴权 401 行为不变；后续切流按 v1 全量迁移 + 边缘放开 + 回退预案验证独立阶段审批 |
| 最迟完成节点 | 首批发布说明冻结口径随首批审批材料一并确认；旧链路下线时点由后置阶段审批确定 |

---

## 5. 候选侧已具备材料对照（供审批对照，不构成权威交付）

> 以下为只读工作树 `F:\hse-sprint13-fix02-gate\worktrees\candidate`（@ `a585862f…`）内已存在的候选侧材料；它们可作为审批核对与隔离验收的输入，**不得**替代 §2–§4 所列外部权威交付物。

### 5.1 候选迁移与账本相关

| 候选侧材料 | 位置 | 说明 / 边界 |
| --- | --- | --- |
| 既有正式迁移 001–010 及配对 down | `server/db/migrations/001_…sql`、`*_down.sql` | 覆盖 R03/R04 局部表；非全量权威 DDL |
| 迁移执行器 | `server/db/migrations/run-migrations.cjs` | 账本写入与执行口径实现；权威账本内容待 P0-4 交付 |
| 候选迁移（PENDING APPROVAL） | `server/sql/pending-approval/20261229_sprint12_schema_drift.sql`、`20261229_sprint12_schema_drift_02_assessment_tables.sql`、`20261229_sprint13_assessment_deduction_dedup.sql`、`20261230_fix01_assessment_event_compensation.sql` 及 `rollback/` 配对 | 01/02/13/补偿四段，隔离 up→幂等→down→up 0 差异；均 `EXTERNAL_APPROVAL_REQUIRED`，未入 `schema_migrations` |
| 其它候选 SQL | `20261201_accident_closure_schema.sql`、`20261204_hazard_inspection_link.sql`、`20261229_accident_aux_tables.sql` | 归属其它工作线，WP-C 未复制修改 |
| 局部结构契约 | `server/db/migrations/schema-contract.json`(15,196B) | 仅 6 张 R03/R04 表，非全量清单 |
| t3 源码兼容审计 | `server/db/audit/t3-schema-compat-audit.json`(2,334,344B) | 源码静态扫描产物；occurrences 3408；非权威清单基准 |
| 生产只读核查草稿 | `server/db/audit/sprint07-prod-schema-readonly-check.sql`、`t3-prod-readonly-check-draft.sql` | 草稿 / 历史脚本，非生产盘点记录 |

### 5.2 候选部署 / 编排 / 脚本

| 候选侧材料 | 位置 | 说明 / 边界 |
| --- | --- | --- |
| 权威生产编排（仓库自声明） | `deploy/docker-compose.production.yml`(11,626B) | frontend / backend / outbox-worker / db / backup profile；Compose 运行态 NOT_RUN（本机无 Docker） |
| 后端 / 前端镜像 | `deploy/Dockerfile.backend`(1,999B)、`deploy/Dockerfile.frontend`(1,461B)、`deploy/frontend/Dockerfile` | backend 非 root uid 1001；镜像未在本机构建 |
| 部署 / 回滚脚本 | `deploy/deploy.sh`(8,850B)、`deploy/rollback.sh`(20,279B) | Compose 包装脚本；生产回滚顺序待 OPS-4 成文对齐 |
| Nginx 配置 | `deploy/nginx/hse.conf`(4,781B)、`deploy/nginx.conf`(6,435B) | 生产 TLS / 上游未只读核查 |
| 备份脚本 | `deploy/backup-db.sh`、`deploy/cron-backup.sh` | 定时备份方案（docker exec / compose run）；生产备份未实跑 |
| 环境样例 | `deploy/.env.production.example`(2,091B) | 环境变量清单；生产真实秘密未读取 |
| 运行手册 / 安全清单 | `deploy/PRODUCTION_READINESS_RUNBOOK.md`、`deploy/security-checklist.md`、`deploy/README.md` | R04 历史手册；FIX01 增补见 `SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` |
| 编排备用配置 | 根 `ecosystem.config.js`、`server/ecosystem.config.js` | PM2 备用 / 历史预案，非 Compose 权威入口 |
| 边缘 Worker | `grid-mobile-cloudflare/` | 移动端边缘探测；线上版本与 Secret 未核查 |

### 5.3 候选隔离实测证据（FIX01，`F:\hse-sprint13-fix01\evidence\`）

| 证据 | 位置 / 报告 | 结论边界 |
| --- | --- | --- |
| 备份 → 恢复逐表一致 | `wp-f-runtime/db/06-compare-fgate-restore.json`；`BACKUP-RESTORE-ROLLBACK.md` §2–§3 | 隔离库 166 表 / 553 行 `identical=true`；非生产备份校验 |
| 指纹自测 A/B/C | `wp-f-runtime/fp/fp-self-test.json` | 指纹工具有效性 pass；非权威指纹 |
| 配置 / 秘密 / COS 守卫 | `wp-f-runtime/app/config-secret-cos.json`；26 断言 allPass | 隔离 mock；真实 COS NOT_RUN |
| 迁移链往返 / 失败注入 | `wp-c-migration/roundtrip-evidence.json`；`MIGRATION-REVIEW.md` §7 | 隔离候选链 0 差异；正式空库 bootstrap EXTERNAL_BLOCKED |
| 版本与 lockfile 审计 | `wp-f-runtime/app/versions-lockfile-audit.json` | Node v22.23.2；依赖与源核对；生产版本未核查 |
| 权限 HTTP+DB 双验证 | `wp-d-permissions/`；`PERMISSIONS-VERIFY.md` | G-3/G-5/G-7/G-8 PASS；G-1 NOT_RUN，G-2/G-4/G-6 余量 |
| PC 真实浏览器三闭环 | `wp-e-pc/ui-flow/`；`PC-E2E-CLOSURE.md` | 隔离库 UI 全链 PASS；附件为本地磁盘模式 |
| 全量回归 | `logs/jest-full-sprint13fix01-final.log` | 166 suites / 2778 tests PASS，exit 0 |

### 5.4 范围冻结与后置口径

- 首批 A 类 10 项能力与后置 B 类 5 项清单：`SPRINT13FIX01-FIRST-RELEASE-SCOPE-FREEZE.md` §2–§4。
- 后置不删除、不破坏边界：代码 / 路由 / 表 / 测试未删改；自动考核保持隔离；旧 H5 / 旧 Worker 不关闭。
- 阻断总表：`SPRINT13FIX01-PRODUCTION-BLOCKERS.md` B-01…B-20；就绪判定：`SPRINT13FIX01-RELEASE-READINESS.md` §8。

---

## 6. 外部阻断摘要

1. **P0 六项全部未交付**（P0-1/2/3/4/5/6，EXTERNAL_BLOCKED）：权威 DDL、BASE 身份表、权威指纹、权威账本、权威清单、错误码与事务边界规范。空库正式 bootstrap 阻断于 `public.users/employee` 缺失；候选迁移链未入正式账本。
2. **P1 四项未成文 / 未验证**（P1-1/2/3/4）：Outbox/Worker 契约、接口契约、COS 契约、经理岗台账定义；真实 COS 与自动考核保持 NOT_RUN / 隔离。
3. **生产侧运维项未授权**：生产只读盘点（OPS-1）、生产备份校验（OPS-2）、编排形态与 TLS（OPS-6）、观测链路（OPS-7）均依赖生产授权；RPO/RTO（OPS-3）成文指标缺失；回滚顺序（OPS-4）与版本基线（OPS-5）待对齐核实。
4. **窗口复核**：2026-12-30 05:33–06:20（+08:00）本地文件系统、HSE 私有仓库、公开证据仓库均未发现新增外部权威交付物；证据 `F:\hse-sprint13-fix01\evidence\wp-g-external\search-log.md`、`remote-check.txt`、`recent-files.txt`。

## 7. 边界声明

- 本清单仅列出审批所需材料、状态、影响与验收判据；未自行创造 BASE 表、权威 Schema、权威指纹或权威账本；未将隔离库表数 / 行数 / 哈希作为权威基准。
- 未连接生产库、腾讯云、5432 / 55432 / 55433 / 55434；未部署、重启、停止、切流、回滚或修改生产配置；未改 main、未合并 PR #7、未改 D 盘小程序、未覆盖 Sprint-08..13 历史证据。
- 本清单不构成生产部署 / 切流 / 回滚 / 密钥轮换授权；生产准入保持 **NOT_READY**；终态保持 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`。
