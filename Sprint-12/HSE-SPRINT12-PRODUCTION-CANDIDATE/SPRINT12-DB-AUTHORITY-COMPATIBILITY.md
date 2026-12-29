# SPRINT12-DB-AUTHORITY-COMPATIBILITY — 工作线 A：双底座权威交付物核对

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-12 WP-A（双底座权威交付物核对；只读核对，不修代码、不设计/不创造 Schema） |
| 分支 / worktree | `sprint12/wp-a-authority` @ `F:\hse-sprint12\worktrees\wp-a-authority`（代码无改动，无 commit） |
| 候选基线 | `integration/hse-sprint12-production-candidate` @ `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（= Sprint-11 tip，tree `aff69807edd39e8b39105a4085055752ff08d93f`） |
| 执行环境 | Windows + PowerShell 7；隔离 PG `127.0.0.1:55432`（PG17, trust）；未连接 5432 / 腾讯云 / 生产库；未触碰运行中的 `G:\hse-dashboard` 服务 |
| **最终状态** | **EXTERNAL_BLOCKED** |
| 代码 / SQL 改动 | 无（仅产出本报告与 evidence；未 commit） |
| commit sha | 无（worktree 保持干净，无代码改动可提交） |

> 状态口径：`EXTERNAL_BLOCKED` 不计为 PASS；本报告未把任何隔离库 Schema 宣称为权威 Schema，未自行补造权威表，未把 NOT_RUN/EXTERNAL_BLOCKED 计 PASS。

---

## 1. 结论摘要

1. **Sprint-12 窗口内（2026-12-29）未发现新增的权威交付物**。本地 F 盘、G 盘根目录、用户 Downloads/Desktop/Documents、会话工作区、HSE 私有仓库与公开仓库，均未出现覆盖全量基础表的权威 DDL、BASE 身份表定义、冻结指纹、权威迁移账本、权威清单，或独立成文的访问/Outbox/错误码事务/文件存储契约。
2. 本次命中的 Schema/契约/账本/指纹类路径，全部为 Sprint-11 已记录的局部物：代码内枚举与中间件、R03/R04 域 6~7 张表的 `schema-contract.json`、Sprint-09/10/11 旧线证据、以及其自身结论为“未提供”的 BASE 身份表复核材料。
3. 沿用 Sprint-11 阻断结论：**正式账本在空库于 `001_r03_core_tables.sql` 阻断（缺 `public.users`），fail-closed 回滚，`ledger=0`**；在外部权威基线交付前，WP-B 迁移链、WP-F 备份/回滚缺少可对照基准，WP-C/D/E 涉及身份、权限、数据范围与事务一致性的验收同样不可闭环。
4. 本工作线**未在隔离库做权威重建与逐表对照**（缺基准，不可比）；相关 WP 的验收结论在交付物到位前保持 `EXTERNAL_BLOCKED` / `NOT_RUN`。

## 2. 核对命令与结果（动作 → 结果摘要）

完整命令与原始清单见证据 `01-search-log.md`、`02-recent-files.txt`、`03-remote-check.txt`。

| # | 位置 | 核对动作 | 结果摘要 |
| --- | --- | --- | --- |
| L1 | `F:\` 顶层 | 顶层目录/文件按修改时间倒序列出 | 近期目录均为既有 sprint/fix/r35 旧线；顶层文件仅 2026-08 旧备份与旧日志；无新交付物 |
| L2 | `F:\hse-sprint12\` 根 | 根目录 + `release/upload-tmp/tools/logs/deliverables/evidence` 递归列表 | `deliverables` 0 文件；`release/upload-tmp/tools/logs` 空；`evidence` 仅 git-traceability 与其它 WP 证据；无权威 DDL/契约/指纹 |
| L3 | `F:\hse-sprint11\` 根 | 根目录 + `deliverables` 列表 | 根目录 json 为上传/回读记录；11 份 deliverables 为 Sprint-11 验收报告；`release` 代码候选 zip 非权威交付 |
| L4 | `G:\hse-dashboard\` 根 | 仅根目录 ls（未开日志、未碰 server/服务） | 近期项为 docs 与既有 SP-01/02/03、R04 就绪目录；属 Sprint-11 已扫旧线；无新权威交付文件 |
| L5 | `C:\Users\honey\Downloads` | 按 `LastWriteTime >= 2026-12-29` 递归过滤 | Clash 代理配置/日志（无关）；`HSE-SPRINT09-BUSINESS-ACCEPTANCE.zip`(186388B) 为 Sprint-09 旧线包，已被 Sprint-11 覆盖 |
| L6 | `C:\Users\honey\Desktop` | 同上 | 无新增文件 |
| L7 | `C:\Users\honey\Documents` | 同上 | 命中 `安视界\video\*.h264` 监控视频（无关）；无 Schema/契约/账本文件 |
| L8 | 会话工作区 | 顶层文件按时间过滤；`.sessions` 轨迹不计交付物 | 仅 cleanup/scan 脚本与日志等临时运维文件 |
| R1 | GitHub `ljt8825-hash/HSE` | 元信息 + 674 分支名称过滤 + 候选分支头 + 默认分支提交 + 标签 | `main` 自 2026-12-28 无新提交；无 `sprint12` 分支、无权威 Schema/契约命名新分支/标签；候选头停在 Sprint-11 `14f7a4c6…` / Sprint-10 `32f581b8…` |
| R2 | 公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public` | 元信息 + 根目录 + 近期提交 + 全树名称匹配 | 无 Sprint-12 目录；近期提交为 Sprint-10/11、R35 FIX01~07、Sprint-08/09 证据包；树名命中均为代码内合约/测试/碎片 SQL 与旧线证据 |

### 2.1 判定依据（命中物为何不算权威交付）

1. **覆盖范围不足**：`server/db/migrations/schema-contract.json` 仅 7 张 R04 Outbox/附件表；`r03Contracts.js` 与各模块 `contracts.ts` 仅覆盖 R03/R04 域；均不含全量基础表。
2. **形态不合规**：契约、错误码、事务边界、Outbox 状态机落在代码枚举与中间件内，缺独立成文、可冻结、可复验的交付文档。
3. **基线不可用**：Sprint-10 隔离库指纹 `4a8da9…` 为 `ON_ERROR_STOP=0` 忽略错误后的残缺重建结果，其账本自述“并非生产迁移版本表”，不能作权威对照基准。
4. **外部自证缺口**：R35 收口材料中 BASE `users/employee` 九项核对全部 `NOT_CONFIRMED / EXTERNAL_APPROVAL_REQUIRED`，权威 DDL 未随仓库提供。

## 3. 交付物清单（本次命中物，均非权威交付）

| 现有局部物 | 坐标（公开仓库 main / 本地代码基线内） | 覆盖范围 | 局限 |
| --- | --- | --- | --- |
| Schema 契约 JSON | `server/db/migrations/schema-contract.json` | 7 张 R04 Outbox/附件表 | 不含全量基础表；无冻结权威指纹 |
| 契约常量 / 错误码 | `server/constants/r03Contracts.js`、`server/r04-modules/*/contracts.ts` | R03/R04 域表枚举、状态、错误码 | 代码内枚举，非独立交付契约 |
| Outbox 入队 / 发布 | `server/services/syncOutboxService.js`、`outboxPublishers.js`、`outboxMappingAssembly.js`、`outboxFieldMappingAdapter.js` | 事务 client 校验、幂等入队、映射组装 | 事务边界在代码内，非成文契约 |
| Worker | `server/workers/feishuOutboxWorker.js`、`outboxWorkerRuntime.js` | 领取/处理/重试/死信/租约/回写 | 状态机与边界在代码内，非独立交付 |
| 附件存储抽象 | `server/services/attachmentStorage.js` | put/get/delete/签名 URL、HMAC-SHA1 COS 签名 | 代码内接口，非独立存储契约 |
| 旧线复核材料 | `R35-FINAL-CLOSURE-01/.../BASE-IDENTITY-DDL-REVIEW.md`、`SPRINT10.../SCHEMA-COMPATIBILITY-REPORT.md`、`Sprint-10.../evidence/schema-fingerprint.txt` 等 | 历史验收/残缺重建记录 | 其自身结论为 BASE DDL 未提供、指纹非权威基线 |

## 4. 缺失清单（8 类交付物逐项状态）

> 分类口径：第 1 类“权威完整 DDL”验收项内含 BASE `users/employee` 身份表定义（即任务书第 2 项）；其余 7 类与任务书一一对应。

| # | 交付物 | 状态 | 缺口说明 |
| --- | --- | --- | --- |
| 1 | 权威 Schema 完整 PG DDL（含 BASE `users/employee` 定义） | **缺失** | 无全量基础表可执行 DDL、执行顺序、类型/默认值/约束/索引/注释；BASE 身份表 `id` 类型、主键/唯一约束、非空/生成策略、权限、RLS 未冻结 |
| 2 | 权威 Schema 指纹 | **缺失** | 无可复算的表/列/约束/索引规模哈希与关键对象冻结指纹 |
| 3 | 权威迁移版本账本 | **缺失** | 无版本号、文件 SHA256、依赖顺序、回滚语句、基线起点的权威账本；现有正式账本 7 文件空库即阻断 |
| 4 | 表/字段/约束/索引权威清单 | **缺失** | 无独立成文对照基准，无法做逐表/列/约束/索引差异判定 |
| 5 | 数据访问接口契约 | **缺失** | 无 Express 统一入口路由清单、入参/出参、权限与数据范围、错误码成文契约；小程序直连 PG 禁止口径未落文档 |
| 6 | Outbox/Worker 契约 | **缺失** | 同事务入队、幂等键、状态机、租约/重试/死信、外部映射回写边界、飞书反向写禁止口径未独立成文 |
| 7 | 错误码与事务边界规范 | **缺失** | 错误码表、事务边界、失败回滚口径、跨表/跨服务一致性判定标准未交付 |
| 8 | 文件存储契约 | **缺失** | 附件对象存 COS、PG 存元数据与业务关联的签名/大小/类型/生命周期/删除一致性口径未成文 |

## 5. 外部责任 · 交付物 · 阻断影响矩阵

WP 映射：WP-B 迁移链；WP-C 三违自动扣分；WP-D PC menus；WP-E 跨组织隔离；WP-F 迁移回滚/备份。

| # | 交付物名称与验收标准 | 建议外部责任人 / 角色 | 未交付时阻断的 WP / 门禁 | 拿到后由谁、在哪个隔离环境、如何复验 | 严重级别 |
| --- | --- | --- | --- | --- | --- |
| 1 | **权威完整 DDL**：全量基础表 PG17 可执行 DDL + 确定执行顺序；空库 fail-closed 可重建；含列类型/默认值/约束/索引/注释；附 BASE `users/employee` 的 `id` 类型、主键/唯一约束、非空/生成策略、权限、RLS 定义 | DBA + 数据架构权威方；架构负责人会签 | 阻断 WP-B 迁移链主路径（`001` 缺 `users` 即回滚）；阻断 WP-F 备份/回滚基线；门禁：权威基线接入、隔离库重建对照 | 后端负责人在隔离 PG `127.0.0.1:55432` 自建 `test_` 前缀库，用正式账本执行器逐版本 fail-closed 重建，产出指纹与清单；独立评审人按 DDL 逐表/列/约束/索引复核 | **P0** |
| 2 | **权威 Schema 指纹**：冻结 SHA256（表/列/约束/索引规模 + 关键对象哈希），可在隔离环境复算 | DBA | 阻断 WP-B 验收对照；阻断 WP-F 回滚后指纹门禁 | 复验人在隔离库重算指纹，与交付哈希逐位比对；偏差需有书面说明 | **P0** |
| 3 | **权威迁移版本账本**：版本号、文件 SHA256、依赖顺序、回滚语句、基线起点；纳入 `schema_migrations`；明确 MySQL 残留脚本处置口径 | DBA + 后端负责人 | 阻断 WP-B 迁移链顺序与幂等验收；阻断 WP-F 回滚/备份预案 | 隔离库逐版本上滚/下滚，账本登记、文件哈希、回滚行为与交付清单逐项核对 | **P0** |
| 4 | **表/字段/约束/索引权威清单**：独立成文对照基准，含废弃/保留/迁移判定 | DBA | 阻断 WP-B 逐表差异判定；阻断 WP-E 隔离范围核对 | 与隔离库目录逐项 diff；差异对象由 DBA 书面裁定 | **P0** |
| 5 | **数据访问接口契约**：Express 统一入口（`/api/mobile/v1/*` 及 PC/H5 路由）方法/路径/入参出参/权限/数据范围/错误码；明确小程序不得直连 PG、不得双写 | 后端负责人 | 阻断 WP-B 接口迁移核对；阻断 WP-C 扣分读写链路；阻断 WP-D PC menus 权限核对；阻断 WP-E 跨组织数据范围判定 | 后端负责人在隔离环境起服务，按契约跑路由/入参/权限/数据范围用例；独立验收人核对路由清单与鉴权映射 | P1 |
| 6 | **Outbox/Worker 契约**：同事务入队、幂等键、状态机、租约/重试/死信、`external_record_map` 回写边界；明确禁止飞书反向覆盖 PG 业务表 | 后端负责人 | 阻断 WP-B 同步链验收；阻断 WP-C 扣分异步落库一致性；阻断 WP-F 一致性门禁 | 隔离环境跑并发/重试/死信/租约用例，核对事务 client 校验与反向写路径审计；安全负责人复核边界 | P1 |
| 7 | **错误码与事务边界规范**：错误码表、事务边界、失败回滚口径、跨表/跨服务一致性判定标准 | 后端负责人 + 安全负责人 | 阻断 WP-B 容错判定；阻断 WP-C 扣分一致性；阻断 WP-E 越权错误判定；阻断 WP-F 事务回滚验收 | 隔离环境按规范用例核验错误码与回滚行为；安全负责人复核越权/回滚口径 | **P0** |
| 8 | **文件存储契约**：附件对象存 COS、PG 存元数据与业务关联；签名/大小/类型/生命周期/删除一致性口径 | 后端负责人 + 安全负责人 | 阻断 WP-B 附件迁移；阻断 WP-F 附件备份/恢复 | 隔离环境用测试桶做 put/get/delete/签名用例，核对元数据关联与删除一致性 | P1 |

## 6. 接入所需步骤（仅计划，本轮不执行）

1. **归档与哈希**：外部交付物（DDL、指纹、账本、清单、契约）落到证据目录，逐文件计算 SHA256 并登记版本/来源/责任人；未扫描密钥与个人信息前不得公开。
2. **冻结基线**：DBA 在隔离 PG `127.0.0.1:55432` 空库重建权威 Schema，复算指纹、生成清单，与交付物逐项比对一致后冻结。
3. **契约核对**：后端负责人按访问/Outbox/错误码事务/存储契约，在隔离环境完成路由、权限、事务、异步同步、附件存储用例核对。
4. **独立复核**：独立评审人复核差异与裁定记录；签字后方可作为 WP-B/C/D/E/F 验收对照基准。
5. **门禁保持**：交付物未到位前，相关 WP 结论保持 `EXTERNAL_BLOCKED` / `NOT_RUN`，不计 PASS，不宣布生产 READY；代码状态与生产状态分开报告。

## 7. 边界声明

- **未做**：未修改 `main`、`PR #7`、其它集成分支与旧工作区；未部署、未切流、未改配置；未连接生产/腾讯云/5432；未补造权威表；未把隔离 Schema 宣称为权威 Schema。
- **未执行**：隔离库权威重建与逐表对照（缺基准）；全量 Jest（由 Organizer 统一运行）；未对 `G:\hse-dashboard` 运行日志与 server 源码做深入读取。
- **证据性质**：本报告结论基于本地目录时间/名称/大小清单与 GitHub 远端只读查询；命中的旧线材料仅作坐标引用，不代表其为权威基线。

## 8. 证据索引（`F:\hse-sprint12\evidence\wp-a-authority\`）

| 文件 | 内容 |
| --- | --- |
| `01-search-log.md` | 核对位置、命令 → 结果矩阵、判定依据、未执行项 |
| `02-recent-files.txt` | F 盘/sprint12/sprint11/G 盘根目录、用户目录、工作区近期文件清单（时间/大小/路径） |
| `03-remote-check.txt` | GitHub HSE 与公开仓库元信息、分支/标签/提交、树名匹配原始结果 |

## 9. 回执摘要

- **状态**：`EXTERNAL_BLOCKED`（权威交付物未到位，不计 PASS）。
- **检查动作与结果**：本地 8 项位置 + 远端 2 仓库只读核对；未发现 8 类权威交付物；远端无 Sprint-12 分支/标签/提交新增。
- **外部责任/阻断**：见第 5 节矩阵；P0 四项（完整 DDL、指纹、账本、清单、错误码事务边界）阻断迁移链与回滚备份门禁，P1 四项阻断接口/同步/存储契约验收。
- **报告绝对路径**：`F:\hse-sprint12\deliverables\SPRINT12-DB-AUTHORITY-COMPATIBILITY.md`
- **证据绝对路径**：`F:\hse-sprint12\evidence\wp-a-authority\01-search-log.md`、`02-recent-files.txt`、`03-remote-check.txt`
