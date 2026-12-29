# SPRINT13-FIRST-RELEASE-SCOPE — 首批上线范围建议（WP-G「首批上线范围与移动端隔离」）

| 项 | 内容 |
| --- | --- |
| 工作线 | Sprint-13 WP-G：首批上线范围与移动端隔离 |
| 候选基线 | `integration/hse-sprint13-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`；继承 Sprint-12 最终） |
| 本 WP worktree | `F:\hse-sprint13\worktrees\wp-g-scope`，分支 `sprint13/wp-g-scope`；本轮未改源码、无新增 commit |
| 证据目录 | `F:\hse-sprint13\evidence\wp-g-scope\` |
| 总体状态 | **PASS_WITH_GAPS（范围建议口径）**；生产准入仍为 **`NOT_READY / BLOCKED`**，本报告不构成生产部署、切流或回滚授权 |

> 状态词表：PASS / PASS_WITH_GAPS / FAIL / NOT_RUN / EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED。`NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED` 不计 PASS。代码通过、单测通过、报告完成、上传成功均 ≠ 生产 READY；代码状态与生产状态分开报告。
> 本轮未连 5432 / 腾讯云 / 生产库；未部署、未切流、未改 Cloudflare/Nginx/生产域名；未写 D 盘小程序；未改 main / PR#7 / Sprint-08..12 证据。

---

## 1. 结论摘要

1. **首批（第一阶段）建议范围**：PC 管理端（`web-naive`）+ Express 统一业务 API + PostgreSQL 权威数据底座 + 已验证的隐患/事故/三违闭环 + 身份与组织权限隔离 + 必需文件存储（COS 对象 + PG 元数据）+ 审计日志；备份恢复与发布回滚在隔离环境已具备条件。
2. **明确延后（不进首批）**：微信小程序、旧 H5、旧 Cloudflare Worker/旧域名链路、WPS/飞书双向自动化补充项、以及权威 Schema/迁移账本/成文契约尚未交付所依赖的生产放行项。移动端未真机/模拟器验证，**不阻塞**符合条件的 PC 首批，但本报告不隐瞒其限制（见 §4、§5 与配套 `SPRINT13-MOBILE-DEFERRED-ITEMS.md`）。
3. **当前仍不能申请生产发布审批**：Sprint-13 WP-A/WP-C 结论为 **EXTERNAL_BLOCKED**（权威 DDL/BASE 身份表/指纹/迁移账本/权威清单/成文契约缺失，空库账本 001 阻断、`ledger=0`）；在 P0 交付物 D1–D4、D7 到位并经独立评审签字前，PC 首批也只能处于「审批准备」状态，不得宣布生产 READY。

## 2. 门禁状态依据（Sprint-11/12 证据 + Sprint-13 各 WP 现状）

| 门禁 / 能力 | 状态 | 依据 |
| --- | --- | --- |
| 权威 Schema 兼容 / 权威交付物 | **EXTERNAL_BLOCKED** | `SPRINT13-DB-AUTHORITY-STATUS.md` §2：8 类权威交付物全部缺失；BASE `users/employee` 建表语句 0 命中；隔离库 166 表 / 553 行快照非权威基线 |
| 正式迁移链 / 账本 | **EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED** | `SPRINT13-SCHEMA-COMPATIBILITY.md` §1.2：空库 001 外键目标不存在即回滚；候选迁移 01/02 位于 `pending-approval/`，未入账本、未独立审批；不可在权威基线上判定往返兼容 |
| 首批业务：隐患闭环 | **PASS**（沿用 Sprint-12） | Sprint-12 PC E2E：新增→整改→提交复查→复核→关闭 + DB 回读 `closed/pass` |
| 首批业务：事故闭环 | **PASS**（沿用 Sprint-12） | Sprint-12 PC E2E：登记→PDF 附件→整改→验证→调查台账→结案 + DB 回读 `已结案` |
| 首批业务：三违闭环 | **PASS**（人工主链）/ **PASS_WITH_GAPS**（自动扣分子链） | Sprint-12：新增→整改→复核关闭 PASS；自动扣分主链隔离库 PASS；经理岗/传导/撤销/并发唯一兜底存在缺口 |
| PC 管理端 | **PASS_WITH_GAPS**（沿用 Sprint-12） | `/api/core/menus` 200、三条写闭环 PASS、权限差异 PASS、刷新持久化 PASS、`build:naive` PASS；`typecheck` 存在历史类型债（exit 2），未清零 |
| 权限（跨组织与员工关联） | **PASS_WITH_GAPS**（沿用 Sprint-12） | HTTP+DB 双证据：跨组织 assign/review 拒绝且 DB 未变；绑定守卫；缺口：状态词表差异、grid 行级正向 fixture、未绑账号读边界 |
| 备份恢复 | **PASS_WITH_GAPS**（隔离闭环） | Sprint-12 自测 A/B/C/D PASS；隔离备份→恢复逐表 identical。Sprint-13 WP-F：`test_hse_sprint13_gate` ↔ restore 166 表 / 553 行，`onlyInSource=[]`、`onlyInTarget=[]`、`rowDiff=[]`、`checksumDiff=[]`、`identical=true`（`evidence/wp-f-gates/db/06-compare-gate-restore.json`）。缺口：空库 bootstrap、PITR/实时 dump 未做 |
| 回滚（迁移 up/down、应用发布回滚） | **PASS_WITH_GAPS**（沿用 Sprint-12） | 候选迁移 01/02 隔离往返 PASS（存在 down 失败条件与不可逆删列）；原生 Node release-a→坏 release-b→回滚 release-a PASS；Compose 回滚、生产模式运行态未测 |
| 安全（秘密注入/配置隔离/日志/COS） | **PASS_WITH_GAPS**（沿用 Sprint-12） | 秘密注入 8 类拒绝 PASS、配置隔离、winston JSON + requestId、COS 探针；线上配置一致性、COS 最小权限、外部 APM 未核查 |
| 小程序 / H5 | **PASS_WITH_GAPS**；真机/模拟器/H5 主机侧 **NOT_RUN** | 详见配套 `SPRINT13-MOBILE-DEFERRED-ITEMS.md`；不进首批，需用户书面批准后独立阶段上线 |

## 3. 首批（第一阶段）建议纳入范围

> 以下为「代码/隔离验证已具备条件、可进入审批准备」的范围；是否实际发布仍以 §2 门禁全部通过 + 独立评审签字为前提。

### 3.1 纳入清单（优先）

| # | 范围项 | 纳入理由 | 已知限制 / 前置 |
| --- | --- | --- | --- |
| 1 | **PC 管理端 `web-naive`** | Sprint-12 登录、关键列表/详情、人员保险导入冲突更新、三违创建身份校验、三条写闭环在浏览器 + DB 回读通过；`build:naive` PASS | 历史类型债未清零（`typecheck` exit 2）；PC 生产模式运行态、Compose 回滚未测；上线前需复核 `web-naive` 生产构建与权限菜单 |
| 2 | **Express 统一业务 API 入口** | PC 与后续移动端共用同一 Express；代码层唯一业务连接池为 `pg` Pool，未发现第二业务主库；小程序/H5 不得直连 PG | 接口/权限/数据范围/错误码成文契约（D5/D7）缺失，属 WP-A 阻断项；上线前需在隔离库按用例复核路由权限与数据范围 |
| 3 | **PostgreSQL 权威数据底座** | 业务数据仅经 PG 访问；Outbox 与 PG 业务行同事务入队，Worker 异步单向同步飞书，飞书仅只读副本；飞书客户端无 PG 业务回写 | **权威 DDL/BASE 身份表/指纹/账本/清单未交付（EXTERNAL_BLOCKED）**；新环境尚不能空库可审计重建；生产 PG 为唯一正式底座的口径需在权威基线到位后固化 |
| 4 | **已验证业务闭环：隐患 / 事故 / 三违** | 三条主链在 Sprint-12 浏览器 E2E + DB 回读通过；隐患主表 `public.hazards` 为唯一权威隐患主表 | 三违自动扣分子链、经理岗/传导/撤销/并发唯一兜底有缺口；隐患状态词表与 grid 归属 fixture 待补；不建议首批开放未验证的自动考核/画像/预测模块 |
| 5 | **身份与组织权限隔离** | 跨组织 assign/review 拒绝且 DB 未变；用户身份、员工快照、角色/权限菜单在后端实时校验；移动端绑定守卫与员工一致性 fail-closed | 未绑账号读边界、grid 行级正向 fixture 待补；权限成文契约 D5 待交付 |
| 6 | **必需文件存储（COS 对象 + PG 元数据）** | 附件经 Express `/api/mobile/v1/attachments` 上传；5MB 上限、魔数+MIME+扩展名校验；staging 仅上传者可读，bound 按业务关系可见；预签名 600s；对象键防穿越、不含原文件名 | 生产 COS 桶/最小权限/生命周期/删除一致性未核查；存储契约 D8 待交付；线上预签名域名需确认 |
| 7 | **审计日志** | 微信登录/绑定/解绑/管理员解绑/刷新员工不一致等写审计；登录失败锁定、openid 仅存 12 位哈希、不落 session_key；PC 侧操作审计随后端中间件 | 审计日志成文规范（D7）与线上留存/检索策略待核；需确认生产审计表与日志采集在线 |
| 8 | **备份恢复与发布回滚（隔离条件）** | 隔离备份→恢复逐表 identical；WP-F restore 指纹一致；原生 Node 应用回滚演练 PASS | 空库 bootstrap、PITR、实时 dump、生产模式运行态、Compose 回滚未测；回滚须以权威账本 D3 为基准 |

### 3.2 首批范围内不建议放开的模块（即便属于 PC 侧）

- 未在 Sprint-12 E2E 闭环中验证的自动考核扣分、员工风险画像、风险预测模型、AI 解释/AI 报告、外部通知/铃铛推送等增强模块；上线前需单独补隔离用例与权限边界核对。
- 历史 `.bak` 路由、旧管理端写口、WPS 反向推送链路；上线前确认未被挂载、旧链路不留开放写口（WP-A §3.2 已列风险面）。

## 4. 明确「不在首批 / 延后」的功能及理由

| # | 延后项 | 延后理由（依据） | 解锁条件 |
| --- | --- | --- | --- |
| D1 | **微信小程序（仓库 v1 收口版）** | 静态 v1 契约审计与隔离 HTTP/附件/身份契约具备条件，但模拟器运行时、真机全流程、真实 `wx.code` 上游、生产边缘 v1 路由 **NOT_RUN**；生产边缘 `/api/mobile/v1/*` 当前 404；详见配套延后清单 | 见 `SPRINT13-MOBILE-DEFERRED-ITEMS.md` §4 小程序独立发布条件 |
| D2 | **旧 H5（`grid1ns.dpdns.org`）** | 前端仍全量调用旧 `/api/mobile/*`（71 处），0 处 v1/wechat-auth；身份为旧 H5 会话（`/api/mobile/auth/login`、`/auth/password`）；H5 主机侧部署状态未实证；生产边缘 v1 404、旧 Worker 401 | 见配套延后清单 §5 H5 独立发布条件；或在小程序/H5 统一迁移到 Express v1 后由用户书面批准 |
| D3 | **旧 Cloudflare Worker / 旧域名链路（飞书副本链路）** | H5 边缘仍反代旧 Worker；旧链路与新 Express v1 并行；在小程序/H5 全量迁移到 v1 前不得关闭旧 Worker/旧域名 | 移动端 v1 全量切流 + 边缘路由放开 + 回退预案验证后，再评估下线旧 Worker |
| D4 | **权威 Schema 重建与生产放行（依赖外部交付）** | D1–D4、D7 缺失，空库账本 001 阻断、`ledger=0`；候选迁移 01/02 未审批入账本；无权威指纹/清单可做差异判定 | WP-A 交付物到位 → 隔离空库按账本重建 → 指纹/清单对账 → 独立评审签字（`SPRINT13-EXTERNAL-DELIVERY-REQUEST.md` §4） |
| D5 | **生产 COS 最小权限与存储一致性** | 线上桶策略、生命周期、孤儿回收、删除一致性未核查；存储契约 D8 未成文 | 隔离测试桶 put/get/delete/签名用例通过 + 安全负责人复核桶权限与生命周期 |
| D6 | **WPS/飞书自动化补充与双向一致性** | WPS→PG pull 单向、幂等、双闸 fail-closed；允许写入的表/字段/幂等键/冲突处置需在 D6 契约界定；飞书→PG 反向写禁令需成文固化 | D6 Outbox/Worker 契约 + 反向写扫描无遗留后，按契约验收 |
| D7 | **PC 历史类型债与未测运行态** | `typecheck` exit 2（229 条基线类型债，沿用 Sprint-12 口径）；生产模式运行态、硬停机/Outbox 在途续传、Compose 回滚未演练 | `typecheck` 清零或书面豁免；生产模式故障/停机/续传演练记录；回滚预案以 D3 账本为基准 |
| D8 | **PITR / 实时备份 / 外部 APM** | Sprint-12 隔离备份恢复闭环，但 PITR、实时 dump、线上配置一致性、外部监控可观测性未做 | 备份策略评审 + 隔离演练通过后纳入生产 SOP |

## 5. 移动端限制披露（不隐瞒）

- 小程序与 H5 未纳入首批；**不因移动端未真机验证而阻塞 PC 符合条件部分的审批准备**，但以下限制必须随首批评审一并记录：
  - 小程序：模拟器运行时 **NOT_RUN**、真机全流程 **NOT_RUN**、真实 `wx.code` 换 token **NOT_RUN**；隔离 `/summary` 在遗留/既有表 schema 下复现缺列 500（见配套清单 §3）；部分写表单未经硬化入口注入幂等键。
  - H5：生产主机侧部署 **NOT_RUN**；前端未迁移 v1；边缘未放开 v1；旧会话模型仍在线。
- 旧 Worker/旧域名在移动端全量迁移前**不得关闭**；首批阶段 PC 流量走 Express，移动端旧链路保持现状但不新增接入。

## 6. 首批申请 READY 前的最低关闭清单（沿用并对齐 Sprint-12 §3 / Sprint-13 WP-A）

| 序 | 关闭项 | 责任方 | 验收方式 |
| --- | --- | --- | --- |
| 1 | D1 权威完整 DDL（含 BASE `users/employee`）、D2 指纹、D3 账本、D4 清单、D7 错误码与事务边界 | 外部 DBA/数据架构/后端/安全负责人 | 归档哈希 → 隔离 `test_` 库 fail-closed 重建 → 指纹/清单/契约比对一致 → 独立评审签字 |
| 2 | 候选迁移 01/02（及其余待审批候选）审批入账本，权威基线往返 up/幂等/down/up 成功 | DBA + 后端 + 发布审批人 | 空库起链成功、账本版本/SHA256 完整、全链往返、指纹与权威一致 |
| 3 | PC `typecheck` 清零或书面豁免；生产模式故障/硬停机/Outbox 在途续传演练；线上只读配置与 COS 最小权限审计；PITR 评估 | PC 前端 + 后端 + 运维 + 安全 | 演练记录 + 只读审计证据 + 豁免留痕 |
| 4 | 移动端（小程序/H5）是否纳入后续批次由用户书面批准；纳入前按配套清单完成真机冒烟、`/summary` 复测、合法域名、v1 边缘路由与生产 COS | 用户决策 + 小程序/运维负责人 | 真机与边缘路由实测证据 |
| 5 | 上述完成后独立验收复核本交付包 | 独立验收方 | 验收结论 |

## 7. 证据索引

| 证据 | 路径 | 内容 |
| --- | --- | --- |
| Sprint-13 契约审计（本轮复跑） | `F:\hse-sprint13\evidence\wp-g-scope\contract-audit-sprint13.json` | 56 条 v1 调用、36 条 Express v1 路由、0 违规/0 告警/0 未解决、`cutover_ready=true` |
| `/summary` 500 复测（只读 SQL） | `F:\hse-sprint13\evidence\wp-g-scope\summary-500-retest.json` | 隔离库复现 `column "is_deleted" does not exist`；schema 事实与未实证项 |
| H5 只读探测 | `F:\hse-sprint13\evidence\wp-g-scope\h5-probe-sprint13.json` | check.html 200 / 旧 Worker 401 / v1 /me 404；前端 71 处旧路径、0 处 v1 |
| 安全边界扫描 | `F:\hse-sprint13\evidence\wp-g-scope\security-boundary-scan.json` | 密钥/域名/调试/认证/绑定/签名 URL/幂等/旧链路隔离结论与残留硬化项 |
| 后端单测日志 | `F:\hse-sprint13\logs\wp-g-jest-unit.log` | 5 套件 78 测试全部 PASS（微信认证/绑定/附件/幂等/环境隔离/契约审计） |
| WP-F 备份恢复指纹 | `F:\hse-sprint13\evidence\wp-f-gates\db\06-compare-gate-restore.json` | 166 表 / 553 行恢复 identical |
| WP-A 权威交付状态 | `F:\hse-sprint13\deliverables\SPRINT13-DB-AUTHORITY-STATUS.md` | 8 类交付物 EXTERNAL_BLOCKED |
| WP-C 兼容性现状 | `F:\hse-sprint13\deliverables\SPRINT13-SCHEMA-COMPATIBILITY.md` | 权威基线缺失，兼容不可判定 |
| 外部交付请求 | `F:\hse-sprint13\deliverables\SPRINT13-EXTERNAL-DELIVERY-REQUEST.md` | D1–D8 交付清单与验收判据 |

## 8. 声明

- 本报告为范围与门禁建议，**不构成生产部署/切流/回滚授权**；生产环境零变更（未连腾讯云正式库/5432、未执行生产 DDL/迁移/写入、未部署/重启/停止生产服务、未改生产密钥、未切流）。
- 首批范围以 §2 门禁全部通过 + 独立评审签字为前提；当前生产准入保持 **`NOT_READY / BLOCKED`**。
- 未在生产库/生产环境执行任何写入；未伪造截图、日志、登录或真机结果。
