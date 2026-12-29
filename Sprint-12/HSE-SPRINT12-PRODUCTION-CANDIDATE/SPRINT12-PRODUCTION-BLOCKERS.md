# SPRINT12-PRODUCTION-BLOCKERS — Sprint-12 生产阻断项清单

| 项 | 值 |
| --- | --- |
| 生成时间 | 2026-12-29（Asia/Shanghai, UTC+8） |
| 候选坐标 | `integration/hse-sprint12-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`） |
| 继承基线 | Sprint-11 tip `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 生产准入判定 | **NOT_READY** |
| 状态口径 | 仅 `PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED`；`NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 均不计 PASS；代码通过 ≠ 生产 READY |

> 本清单只列「阻断生产发布审批 / 生产上线」的事项，按严重级别排列。每条给出：级别、现状与证据、影响、责任方、关闭条件。

---

## 0. 一句话结论

Sprint-12 把「主体代码可修」的阻断项全部推进到闭环（`/api/core/menus` 500、`grid-records` 缺列、三违自动扣分链、PC 三条写业务闭环、PC 权限差异、跨组织 assign/review 双证据、db-fingerprint 稳定性、指纹自测与备份恢复比对、事故/三违浏览器闭环及 2 处前端缺陷修复、全量 Jest 165/2766 PASS）。**但生产发布审批仍不可申请**：双底座权威交付物（权威 DDL / BASE 身份表定义 / 权威指纹 / 权威账本 / 权威清单 / 错误码事务边界）仍未由外部交付，正式迁移账本空库无法起链（001 缺 `public.users` 回滚、ledger=0），候选迁移链需独立审批，PC typecheck 229 条类型债未清，小程序真机与 H5 主机侧未实证。

---

## 1. P0 阻断项（阻断：可申请生产发布审批）

### B-01 双底座权威交付物未交付（WP-A：EXTERNAL_BLOCKED）

| 项 | 内容 |
| --- | --- |
| 状态 | **EXTERNAL_BLOCKED**（不计 PASS） |
| 现状 | 2026-12-29 窗口内本地 F:/G: 盘、用户 Downloads/Desktop/Documents、HSE 私有仓库 674 分支、公开证据仓库全树核对，均未出现权威 Schema 完整 DDL、BASE `users/employee` 定义、权威指纹、权威迁移账本、权威表/字段/约束/索引清单，以及独立成文的接口契约 / Outbox-Worker 契约 / 错误码与事务边界规范 / 文件存储契约（命中物均为局部物：`schema-contract.json` 仅 7 张 R04 表、代码内枚举/中间件、R35 旧线自证“未提供”）。 |
| 证据 | `SPRINT12-DB-AUTHORITY-COMPATIBILITY.md` §2–§5；`evidence/wp-a-authority/01-search-log.md`、`02-recent-files.txt`、`03-remote-check.txt` |
| 缺失 8 类 | ① 权威完整 PG DDL（含 BASE `users/employee`）② 权威 Schema 指纹 ③ 权威迁移版本账本 ④ 表/字段/约束/索引权威清单 ⑤ 数据访问接口契约 ⑥ Outbox/Worker 契约 ⑦ 错误码与事务边界规范 ⑧ 文件存储契约 |
| 影响 | 阻断 WP-B 迁移链主路径（正式账本 `001_r03_core_tables.sql` 空库即因 `relation "public.users" does not exist` 失败、事务回滚、`ledger=0`）；阻断 WP-F 备份/回滚的权威对照指纹；阻断 WP-C/D/E 涉及身份/权限/数据范围/事务一致性的权威对照验收；「双底座权威兼容未确认」属**不能后置**项。 |
| 责任方 | DBA + 数据架构权威方（P0：①–④、⑦）；后端负责人（P1：⑤、⑥、⑧） |
| 关闭条件 | 交付物到位 → 归档哈希 → DBA 在隔离 PG `127.0.0.1:55432` 自建 `test_` 库 fail-closed 重建并复算指纹/清单 → 与交付物逐项一致 → 独立评审签字 → 作为 WP-B/C/D/E/F 对照基准（步骤见 `SPRINT12-DB-AUTHORITY-COMPATIBILITY.md` §6）。 |

### B-02 正式迁移账本空库无法起链（分类 A，外部依赖 B-01）

| 项 | 内容 |
| --- | --- |
| 状态 | **EXTERNAL_BLOCKED** |
| 现状 | `node db\migrations\run-migrations.cjs --up`（空库 `test_hse_sprint12_mig_empty`）exit=1，`relation "public.users" does not exist`，001 整体回滚；回滚后 `tables=1`（仅账本表）、`ledger=0`；005–010 未执行。仓库内无权威 `public.users` / `public.employee` 的冻结 DDL（`sql/auth_schema.sql` 为早期本地草案，类型/约束未冻结，不能作权威 DDL）。 |
| 证据 | `SPRINT12-MIGRATION-CLOSURE.md` §3 a、§4.1、§6.2；`evidence/wp-b-migration/empty-ledger-up.log`、`empty-ledger-status.txt` |
| 影响 | 正式账本无法从空库重建；生产/准生产迁移只能以外部基线库为起点，缺少可复现起链证据。 |
| 责任方 | 外部权威方（BASE DDL）+ DBA |
| 关闭条件 | 取得权威 BASE DDL → 在隔离库按正式账本从空库重建至基线 + 候选链 → 复算指纹一致 → 账本登记完整。 |

### B-03 候选迁移链 01/02 未审批、未入正式账本（EXTERNAL_APPROVAL_REQUIRED）

| 项 | 内容 |
| --- | --- |
| 状态 | **EXTERNAL_APPROVAL_REQUIRED**（隔离库往返实测 PASS，未纳入 `schema_migrations` 账本） |
| 现状 | 候选链 `20261229_sprint12_schema_drift.sql`（01）+ `20261229_sprint12_schema_drift_02_assessment_tables.sql`（02）及配对 rollback 位于 `server/sql/pending-approval/`，在 `test_hse_sprint12_mig_v2` 完成 up01→up02→幂等→down02→down01→up01→up02 往返（ok=true，11 项结构核验一致）。未登记版本号/SHA256 入正式账本，未经独立审批。 |
| 证据 | `SPRINT12-MIGRATION-CLOSURE.md` §4.2、§6.1；`evidence/wp-b-migration/roundtrip-v2-evidence.json`、`roundtrip-v2-run.log` |
| 影响 | 生产执行前必须完成审批留痕；未审批前迁移链只能记为「候选」。 |
| 责任方 | 发布审批人 / 架构负责人（配合 DBA） |
| 关闭条件 | 独立审批 → 登记账本版本号 + SHA256 → 在权威基线到位后的隔离库复跑全链（up/幂等/down/up）→ 评审签字。 |

### B-04 历史碎片迁移链与 MySQL 残留（分类 C）

| 项 | 内容 |
| --- | --- |
| 状态 | **EXTERNAL_BLOCKED** |
| 现状 | `sql/*.sql`（15）、`server/sql/*.sql`（132）、`tools/import_schema.sql`、`tools/ningjin_hse_schema.sql` 彼此前后向引用，空库不可复现；`tools/ningjin_hse_schema.sql` 为 MySQL 方言（`CREATE DATABASE`/`USE`/反引号/`InnoDB`/`TINYINT`/`DATETIME`），PG17 不可执行；`file_records`、`violation_records` 建表由服务端运行时 `ensureTables` 引导、不在账本顺序内；`migrate_rbac.sql` 仍是历史碎片（当前 tip 基线派生库实测 exit=0，未复现 Sprint-09 列数不匹配）。 |
| 证据 | `SPRINT12-MIGRATION-CLOSURE.md` §2 e、§3 e、§4.4 |
| 影响 | 无法用正式账本从空库重建全部业务表；新环境部署依赖“旧 dump + 运行时 ensureTables”，不符合可审计迁移账本要求。 |
| 责任方 | DBA + 后端负责人 |
| 关闭条件 | 权威完整 DDL + 确定顺序纳入账本（含 `file_records`/`violation_records` 建表或明确写入运行时契约）；MySQL 脚本转 PG17 或归档。 |

### B-05 候选迁移 down 的不可逆点与失败条件（需写入发布回滚预案）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS**（已实测并如实记录，属回滚风险项） |
| 现状 | down 01 恢复 `hse_assessment_score.metric_id NOT NULL` 时，若存在 `metric_id IS NULL` 的聚合快照行，该 ALTER 失败并整体回滚（须先归档/清除 NULL 行）；down 删列（`menus.is_deleted`、`employee.employment_relation/leave_date`、`category_limit.target_role` 及运行期列）与删脚手架表（`hse_assessment_event_log`/`hse_assessment_metric_rule`/`hse_sanwei_score_monthly`）为不可逆结构回退，删前必须备份。 |
| 证据 | `SPRINT12-MIGRATION-CLOSURE.md` §5 |
| 影响 | 生产回滚存在数据/结构不可逆风险，需回滚预案与备份前置。 |
| 责任方 | 发布负责人 + DBA |
| 关闭条件 | 发布回滚预案明确包含“回滚前全量备份 + NULL 快照行归档策略 + 不可逆删列/删表确认”。 |

---

## 2. P1 阻断/缺口（不单独阻断“申请审批”，但必须在 READY 前关闭或书面豁免）

### B-06 PC `pnpm run typecheck` 退出码 2（229 条基线类型错误）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS（记录，未修）** |
| 现状 | `pnpm run typecheck` 退出码 2，229 条业务类型错误（TS18048×107 / TS2322×61 / TS6133×14 等，与基线持平）；本轮改动文件 `site/violation/index.vue` 无新增类型错误；未弱化 tsconfig、未改 Vben 核心、未批量改业务代码。`pnpm run build:naive` 11/11 tasks 成功（增量 30.18s）。 |
| 证据 | `SPRINT12-PC-FINAL-E2E.md` §1、§4；`logs/pc-typecheck.log`、`logs/pc-typecheck-r2.log`、`evidence/wp-d-pc/typecheck-summary.json` |
| 影响 | 类型门禁未通过；虽有构建产物，但类型检查不能作为门禁通过。 |
| 责任方 | PC 前端负责人 |
| 关闭条件 | 按模块治理至 typecheck exit 0（或由审批人书面豁免并记录剩余数量与风险）。 |

### B-07 PC 遗留观察项

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS** |
| 现状 | ① 三违 `check_source` 前端选择「公司检查」后 DB 列落库为空（落库映射待核，不影响新增→整改→关闭主流程）；② 滑块验证码 `actionRef` 未在本 Vben 表单集成绑定，鼠标拖动不触发，E2E 经组件 `checkPass()` 绕过客户端滑块门禁后仍走真实 `/api/auth/login`；③ 三违动作行 DOM 顺序与主行反向；④ 测试账号 `sprint10_manager` 口令在隔离库被重置为 `admin123`（正式账号口令由发布流程管理）。 |
| 证据 | `SPRINT12-PC-FINAL-E2E.md` §10 |
| 责任方 | PC 前端负责人 / 后端负责人 |
| 关闭条件 | ② 需决定是否修复滑块集成（安全相关，建议关闭）；①③ 后续核对；④ 仅影响测试夹具。 |

### B-08 三违自动考核链剩余缺口（WP-C）

| 项 | 内容 |
| --- | --- |
| 状态 | 经理岗目标重算 **EXTERNAL_BLOCKED**；管理人员/传导扣分链、扣分复核撤销、类别上限触顶钳制、并发同事件 DB 唯一兜底 **NOT_RUN**；扣分落库与快照刷新**非单事务**（部分提交风险，如实记录） |
| 现状 | 自动扣分主链（登记→规则匹配→自动扣分→持久化→事件日志→快照回读）在隔离库真实跑通：A/B 两案各 1.00 分、合计 2.00、得分 98.00、grade A；非考核对象 0 扣分；重复事件 `duplicate-event` 幂等；重启逐行一致；定向单测 3 suite / 17 tests PASS。经理岗重算中断于缺失表 `driver_three_violation`、`driver_monthly`（仓库无 CREATE 定义，未自行编造）；`hse_assessment_deduction` 无业务去重 DB 唯一约束，防重依赖引擎预检 + 事件唯一键（纵深防御缺口，建议补唯一索引）；规则配置无 `by_violator_position`，隔离库无组织责任链。 |
| 证据 | `SPRINT12-VIOLATION-ASSESSMENT-E2E.md` §1、§7–§9、§13 |
| 责任方 | 后端负责人（+ 外部权威提供 driver 台账表定义） |
| 关闭条件 | 提供 driver 台账权威表定义 / 组织责任链规则配置 → 补齐经理岗与传导链验证；决定是否补 `hse_assessment_deduction` 唯一索引；决定扣分落库与快照是否合并事务。 |

### B-09 跨组织权限与员工关联剩余缺口（WP-E）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS**（未发现 P0 越权；HTTP+DB 双证据通过） |
| 现状 | ✓ 跨组织 assign / review 非特权 403 且 DB 未变，同组织/特权 200 且 DB 更新；✓ 员工绑定 `EMPLOYEE_NOT_BOUND` 403 / `WECHAT_BINDING_REQUIRED` 401；✓ stats 与 DB 聚合对齐；✓ inspector 巡查提交 200。缺口：① 移动 legacy 状态词表（待整改/未完成/待验收）与 PC 规范状态（discovered/processing/pending_review/closed）不一致，PC 新建记录在移动 assign/review 返回 409（正向复测需 staging 状态）；② grid 非特权 own_grid 缺“网格成员-记录归属”fixture，本库 total=0，行级收敛未正向验证（无泄漏证据）；③ 独立 dashboard 聚合接口未展开；④ 未绑员工账号仍可只读进入 grid-records/menus（建议确认是否加员工绑定前置）。 |
| 证据 | `SPRINT12-DATA-ISOLATION.md` §3–§10；`evidence/wp-e-isolation/`（166 文件） |
| 责任方 | 后端负责人（状态词表统一/边界映射、员工绑定前置策略） |
| 关闭条件 | 统一或映射移动/PC 状态词表；补网格归属 fixture 做行级正向收敛验证；确认未绑定账号可读边界。 |

### B-10 备份恢复 / 发布门禁剩余缺口（WP-F）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS**（核心闭环 PASS：指纹修复+自测、隔离备份、隔离恢复逐表 identical、迁移 up/down 含失败关闭、原生 Node release-a→坏 release-b→回滚 release-a + 重启一致、连接失败 fail-closed、秘密注入 8 类拒绝、配置隔离、日志监控、COS 安全探针） |
| 现状缺口 | ① 全新空库 001→010 bootstrap 不支持（依赖 BASE `users`，同 B-02）；clean down→up 与逐版本 down 未演练；② Compose/Docker 运行态回滚 **NOT_RUN / EXTERNAL_BLOCKED**（本机无 Docker；原生 Node 为正式候选）；③ 生产模式（`NODE_ENV=production`）下 DB 故障路由抛错、硬停机恢复、Outbox 在途幂等续传未运行态实测；④ 外部 APM/Sentry/OTel 未挂接，线上 Nginx/Cloudflare/容器环境变量一致性、COS 子账号最小权限与 Bucket 防盗链未核查；⑤ 在线 e2e 库实时 pg_dump、PITR、跨版本恢复未执行；⑥ 指纹自测未专项覆盖数组/vector/uuid/time 边界，JSON null 与 SQL NULL 在指纹层未区分（同库比对不受影响）。 |
| 证据 | `SPRINT12-BACKUP-RESTORE-RELEASE-GATES.md` §8、§9；`evidence/wp-f-gates/`（db/app/fp） |
| 责任方 | 发布/运维负责人 + 安全负责人 |
| 关闭条件 | 权威基线到位后空库起链演练 + 逐版本 down 演练；确定正式发布形态（原生 Node）并补生产模式故障/停机/续传演练；线上配置与 COS 权限只读审计（在授权只读渠道内）；按需接入 APM/PITR。 |

### B-11 小程序与 H5 就绪缺口（WP-G）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS**（静态契约审计 PASS：56 条 v1 调用 0 违规 `cutover_ready=true`；后端 5 套件 78 测试 PASS；隔离 HTTP 契约 401/400/200/201/404 PASS；微信开发者工具 open+preview 成功，包体 320,876 字节，AppID `wx95fb0d2562b4e5a3` 被接受） |
| 现状缺口 | ① 模拟器运行时行为 **NOT_RUN**（webview 未加载、GUI 自动化子代理不可用）；② 真机联调（扫码登录/绑定/附件/业务提交）**NOT_RUN**（无真机、未扫码）；③ 真实 `wx.login` code2Session 上游 **NOT_RUN**（离线不可达）；④ 隔离 `/api/mobile/v1/summary` 500（模板 dump schema 漂移，需最新迁移库复测）；⑤ 提交表单未把前端幂等键注入 `clientRequestId`、页面多走过渡层 `utils/api.ts` 未切硬化入口 `api/client.ts`（硬化项）；⑥ H5 生产主机侧 **NOT_RUN/未实证**（可达 VM 为 agent-infra 沙箱，无 `/opt/h5-mobile`，不得推断生产主机不存在）；外部只读探测：`grid1ns.dpdns.org/check.html` 200（build 2026-12-23.192），旧 Worker `/api/mobile/auth/password` 401，新 v1 `/api/mobile/v1/me` 404（生产边缘尚未放开 v1）；⑦ 合法域名/AppID 归属/证书/边缘路由待用户在微信后台与域名侧确认；D 盘旧版合并回滚需用户显式批准。 |
| 证据 | `SPRINT12-MINIPROGRAM-READINESS.md` §3、§5–§9；`evidence/wp-g-miniprogram/` |
| 责任方 | 小程序前端负责人 + 运维/域名负责人 + 用户（决策点） |
| 关闭条件 | 第一阶段（统一后端 + PC 先行）不依赖小程序；小程序按阶段化方案在明确批准后进入第二阶段灰度：微信后台合法域名、真机全流程冒烟、生产 PG/COS/预签名域名与 v1 边缘路由、`/summary` 复测通过。 |

### B-12 事故/三违写闭环与浏览器 E2E 说明（已通过项中的前提）

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS**（事故登记→附件→整改→验证→调查→结案；三违新增→整改→复核关闭；隐患新增→整改→复核→关闭 均已在真实浏览器 + 隔离后端 + DB 回读） |
| 说明 | 事故结案的前置（调查台账/整改全通过）与三违整改的员工选择器均依赖隔离库合成夹具（`evidence/wp-d-pc/seed/20261229_wp_d_employee_fixture.sql`）；生产上需以正式人员/组织主数据满足同样前置；两处前端缺陷已修复（WP-D commit `c011626…`）。 |
| 证据 | `SPRINT12-PC-FINAL-E2E.md` §5.1–§5.3、§9 |

### B-13 生产秘密/配置线上一致性未核查

| 项 | 内容 |
| --- | --- |
| 状态 | **PASS_WITH_GAPS**（机制侧 PASS：8 类注入场景被拒绝、错误不回显密钥；配置隔离在隔离环境验证） |
| 现状 | 线上 Nginx/Cloudflare/容器环境变量一致性、生产 `.env`/密钥轮换与最小权限、COS 子账号策略未在本轮核查（无生产访问授权）。 |
| 责任方 | 运维/安全负责人 |
| 关闭条件 | 发布前在生产侧做只读配置核查并留痕（不写入生产）。 |

---

## 3. 不能后置项对照（用户红线 → Sprint-12 状态）

| 不能后置项 | Sprint-12 状态 |
| --- | --- |
| 数据完整性 | 部分：迁移链 fail-closed + 备份恢复比对 PASS；但正式账本无法空库起链、候选链待审批（B-01/B-02/B-03） |
| 权限漏洞 | **未发现 P0 越权**（WP-E HTTP+DB 双证据）；残余：未绑账号可读边界、状态词表差异（B-09） |
| 事故模块不可用 | **PASS**（浏览器登记/附件/整改/调查/结案）+ 2 处前端修复；需生产主数据前置（B-12） |
| 隐患闭环失败 | **PASS**（浏览器新增→整改→复查→复核→关闭，DB 回读 closed/pass） |
| 核心业务数据丢失 | 备份恢复隔离闭环 PASS；生产 PITR/实时 pg_dump 未做（B-10） |
| 备份恢复缺失 | 隔离备份/恢复/回滚/重启一致性 PASS；空库 bootstrap 与 Compose 未做（B-02/B-10） |
| 生产秘密泄露风险 | 注入拒绝机制 PASS；线上配置一致性/COS 最小权限未核查（B-13） |
| 双底座权威兼容未确认 | **EXTERNAL_BLOCKED**（B-01） |

## 4. 关闭路径（建议顺序）

1. 外部责任方交付 B-01 八类交付物（P0 先行 ①–④、⑦）→ DBA 在隔离库重建/复算/对照 → 独立评审签字冻结；
2. WP-B 将候选链 01/02 提交独立审批并入 `schema_migrations` 账本 → 权威基线 + 账本空库全链往返复验（关闭 B-02/B-03/B-04）；
3. PC typecheck 类型债治理（或书面豁免）与 B-07 观察项决策；
4. 关闭 B-08/B-09 残余（driver 台账权威定义、状态词表统一、网格归属 fixture、唯一索引决策）；
5. 生产形态（原生 Node）生产模式演练、线上只读配置/COS 审计、PITR 评估（B-10/B-13）；
6. 小程序/H5 由用户决策是否首批纳入；如纳入，按 `SPRINT12-MINIPROGRAM-READINESS.md` §8 第二阶段条件执行（B-11）；
7. 全部 P0 关闭且 P1 关闭/豁免后，方可由发布审批人申请 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`，并进入独立验收。
