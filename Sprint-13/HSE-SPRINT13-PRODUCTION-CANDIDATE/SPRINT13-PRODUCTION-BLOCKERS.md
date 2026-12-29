# SPRINT13-PRODUCTION-BLOCKERS — Sprint-13 生产阻断清单

| 项 | 值 |
| --- | --- |
| 候选坐标 | `integration/hse-sprint13-production-candidate` @ `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| 基线 | Sprint-12 最终 `eca87301414c00f6e30d76e86b2df281ac950972` |
| 生产准入判定 | **`NOT_READY`**（见 `SPRINT13-RELEASE-READINESS.md`） |
| 状态口径 | `PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED`；后三者不计 PASS |

---

## 1. 阻断总表

| ID | 级别 | 阻断项 | 现状 / 证据（状态） | 责任方 | 关闭条件 / 验收 | 关联报告 |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | **P0** | 权威完整 PG DDL 缺失（含 BASE 表 `users` / `employee`） | 无全量可执行 DDL；碎片 SQL 空库不可复现；`*.sql` 正则 0 命中 BASE 表定义；`auth_schema.sql` 为早期草案无 `employee`。**EXTERNAL_BLOCKED** | 外部 DBA + 数据架构权威方 | 交付 DDL 归档（哈希）→ 隔离库 `test_*` fail-closed 重建 → 与基线对象/指纹比对 → 独立评审签字 | `SPRINT13-DB-AUTHORITY-STATUS.md`、`SPRINT13-EXTERNAL-DELIVERY-REQUEST.md` |
| B-02 | **P0** | 权威 Schema 指纹缺失 | 隔离库 166 表/553 行、169 表等仅为非权威快照，不可作基准。**EXTERNAL_BLOCKED** | 外部 DBA | 交付权威指纹 → 隔离重建一致 | 同上 |
| B-03 | **P0** | 权威迁移版本账本缺失；空库正式账本 001 阻断 | `run-migrations` 空库失败：`relation "public.users" does not exist`（ledger=0）；候选链 01/02 与 Sprint-13 WP-C dedup 候选均 PENDING APPROVAL 未入账本。**EXTERNAL_BLOCKED** | DBA + 后端负责人 + 发布审批人 | 账本可从空库重建至基线 + 候选链审批入账本；账本版本/SHA256 完整；全链往返 0 差异 | `SPRINT13-MIGRATION-CLOSURE.md`、`SPRINT13-MIGRATION-ROLLBACK-AUDIT.md` |
| B-04 | **P0** | 表/字段/约束/索引权威清单缺失 | 仅 6 表 `schema-contract.json` + 代码内枚举；无逐表权威对照文本。**EXTERNAL_BLOCKED** | 外部 DBA + 数据架构 | 交付逐表清单并与重建库逐对象比对 | `SPRINT13-DB-AUTHORITY-STATUS.md` |
| B-05 | **P1** | 成文契约缺失（D5 接口契约、D6 Outbox/Worker 契约、D7 错误码与事务边界、D8 文件存储契约） | 仅代码内路由/中间件/枚举/抽象；无成文边界；运行期仅 pg Pool 单写，未发现现存飞书→PG 业务回写，但 WPS pull 写入边界、旧 `.bak`/管理路由、陈旧 README 需在契约/门禁固化。**EXTERNAL_BLOCKED** | 后端负责人 + 安全复核 | 交付 4 份契约并评审；门禁固化反向写禁令、权限与错误码矩阵 | `SPRINT13-DB-AUTHORITY-STATUS.md`、`SPRINT13-SCHEMA-COMPATIBILITY.md` |
| B-06 | **P1** | 三违：候选迁移未并入账本链；经理岗台账缺失；3 项在线演练 NOT_RUN | 新候选 `20261229_sprint13_assessment_deduction_dedup.sql`+rollback 已落盘 **EXTERNAL_APPROVAL_REQUIRED**，未并入 WP-B 有序候选链；`driver_three_violation/driver_monthly` 权威表缺失 **EXTERNAL_BLOCKED**；进程中断 mid-flight 重启补偿、DB 断连 fail-closed/恢复、扣分/快照单事务合并 **NOT_RUN** | 后端负责人 + 外部权威方 + 审批人 | 并入有序账本链并审批；台账权威定义或书面豁免；3 项隔离库演练通过 | `SPRINT13-ASSESSMENT-CONSISTENCY.md`、`-CONCURRENCY.md`、`-RECOVERY.md` |
| B-07 | **P1** | PC 发布前收口未完成 | `typecheck` 229→229 条（0 条落地，exit 2，35 文件，cockpit/assessment/assessment-rule 占 99）；**浏览器端隐患/事故/三违 新增→流转→刷新持久化闭环 NOT_RUN**（仅 API 列表 + DB 种子 1/1/1）；token 刷新重放/退出登录/附件上传 NOT_RUN；2 个 chunk 含演示口令 `admin123`（F1/F3） | PC 前端负责人 + 审批人 | typecheck 清零或书面豁免；三闭环浏览器 E2E PASS；演示口令移出产物或书面豁免 | `SPRINT13-PC-RELEASE-READINESS.md`、`SPRINT13-PC-TYPECHECK-CLOSURE.md`、`SPRINT13-PC-AUTH-SECURITY.md` |
| B-08 | **P1** | 权限残余缺口 G-1~G-8（无 P0 越权） | G-1 inspector/township_manager 隐患/员工/台账宽读（既有口径，待业务裁定）；G-2 事故/三违特权跨组织无行级隔离；G-3 PC grid-records 对未绑/无组织/离职返回 200 空列表未 fail-closed；G-4 写侧仍持久化 legacy 中文词表（读侧已归一）；G-7 培训端点仍读 `employee.department` 可能 500；G-5 PC grid-records 无详情 GET 路由；G-8 派发任务流空夹具未实测 | 业务代表 + 后端负责人 | 口径裁定并修复/豁免；隔离库 HTTP+DB 双核验复测通过 | `SPRINT13-ORG-ISOLATION-AUDIT.md`、`SPRINT13-RBAC-MATRIX.md` |
| B-09 | **P1** | 备份/恢复/运行态残余缺口 | 隔离库备份→恢复 identical、指纹自测 PASS、原生 Node 发布/回滚/失败关闭 PASS；但：WAL/PITR 未配置未演练（RPO≤24h）；备份未静态加密、无异地/多副本；Compose **NOT_RUN**（本机无 Docker）；线上 APM/日志脱敏/告警未挂接；历史 Windows 守护预案与原生 Node/Compose 关系待裁定 | 发布/运维 + DBA + 安全负责人 | PITR/加密/异地落地并演练；Compose 或替代编排演练；APM/告警挂接实证；守护方案裁定 | `SPRINT13-BACKUP-RESTORE-READINESS.md`、`SPRINT13-PRODUCTION-RUNBOOK.md` |
| B-10 | **P1** | 生产运行态未实证（禁止推断） | 生产主机 OS/规格、实际进程管理器与在线进程、监听端口/绑定、环境变量来源、PG 实例/账号/权限/连接池、线上 Nginx/TLS/上游、Cloudflare Worker/Secret/回源、COS 桶最小权限/防盗链/加密、Outbox 在途续传与硬停机均 **NOT_RUN**（无生产只读授权） | 发布/运维负责人 | 生产只读账号授权 → 只读核查证据入档 | `SPRINT13-PRODUCTION-RUNBOOK.md`、`SPRINT13-PRODUCTION-CONFIG-AUDIT.md` |
| B-11 | **P1** | 安全：仓库秘密扫描 633 条潜在命中待逐条分类 | `deploy` 扫描 exit 1，633 条多为文档/前端弱默认示例引用（admin/password），**非已确认生产秘密**；PC 产物 2 chunk 含 `admin123` 演示口令及弱口令黑名单 | 安全负责人 + 后端负责人 | 逐条分类（真秘密/误报/示例）并清零或豁免；示例口令移出或标注 | `SPRINT13-PRODUCTION-CONFIG-AUDIT.md`、`SPRINT13-PC-AUTH-SECURITY.md` |
| B-12 | **P1** | 移动端（小程序/H5）延后，不进入首批 | v1 契约 24/24 `cutover_ready=true`、后端 5 套件 78 测试 PASS；但：过渡层 `utils/api.ts` 26 处 vs 硬化入口 `api/client.ts` 4 处；`getFormIdempotencyKey` 仅 3 调用点；`/summary` 500 定性为遗留表路径迁移 010 不给 `grid_inspection_records` 补 `is_deleted`（归 WP-A/WP-B 列对齐决策）；H5 前端 71 处旧路径 0 v1；真机/模拟器/H5 主机侧 NOT_RUN | 小程序/运维负责人 + 用户决策 | 按 `SPRINT13-MOBILE-DEFERRED-ITEMS.md` 解锁条件分阶段完成；真实微信域名/证书；真机冒烟；灰度与回退 | `SPRINT13-FIRST-RELEASE-SCOPE.md`、`SPRINT13-MOBILE-DEFERRED-ITEMS.md` |
| B-13 | **P2** | 历史迁移碎片与双底座历史残留 | 历史碎片 SQL/MySQL 脚本转换、`file_records/violation_records` 顺序契约未闭环（WP-A 兼容分析）；候选 01/02 未改写（语义与基线一致） | 后端负责人 + DBA | 权威 DDL 到位后统一收敛/转换 | `SPRINT13-SCHEMA-COMPATIBILITY.md`、`SPRINT13-MIGRATION-CLOSURE.md` |
| B-14 | **P2** | PC 类型债与包体告警 | 229 条 TS 债（TS18048×107、TS2322×61 等）；`build:naive` 部分 chunk >500 kB（仅提示） | PC 前端负责人 | 分阶段治理；按需拆包 | `SPRINT13-PC-TYPECHECK-CLOSURE.md` |
| B-15 | **P2** | 隔离环境资源事件（过程记录） | 2026-12-29 约 22:00–22:12 UTC+8 C: 盘 0 MB 导致部分 WP 与 Organizer shell 短时失败；恢复后 WP-B/WP-F 已补 commit，WP-D 完成报告，结论未变 | Organizer | 已关闭（过程事件，不影响证据完整性） | `logs/organizer-c-disk-incident.md` |

---

## 2. 按责任方汇总（外部请求要点）

- **外部 DBA / 数据架构权威方（P0）**：D1 完整 DDL（含 BASE `users/employee`）、D2 指纹、D3 账本、D4 清单。截止：不晚于 Sprint-13 准入门禁与生产发布审批申请（具体日历日期由发布审批人回填）。
- **后端负责人（P1）**：D5 接口契约、D6 Outbox/Worker 契约、D7 错误码与事务边界、D8 文件存储契约；三违候选迁移并入有序链、台账定义/豁免、3 项在线演练；G-1~G-8 权限缺口；培训端点读路径。
- **PC 前端负责人（P1）**：typecheck 清零/豁免；浏览器三闭环 E2E；演示口令移出产物。
- **发布/运维 + 安全（P1）**：生产只读运行态核查；PITR/备份加密异地；Compose 或替代编排演练；APM/告警；秘密扫描 633 条分类。
- **小程序/运维（P1，延后）**：`/summary` 缺列消除、幂等键全量注入、真机与 H5 主机侧实测、合法域名/证书、v1 边缘路由。
- **独立验收方**：以上完成后复核本交付包。

---

## 3. 门禁关闭顺序（建议）

1. 外部交付 8 类权威物 → 归档哈希 → 隔离库 fail-closed 重建 → 指纹/清单比对一致（关 B-01~B-05、B-13 基础）。
2. 正式账本空库重建至基线 + 候选链（01/02 + Sprint-13 dedup）审批入账本 → 全链往返/回滚报告（关 B-03、B-06 账本部分）。
3. 三违 3 项在线演练 + 经理岗台账定义/豁免（关 B-06）。
4. PC typecheck + 浏览器三闭环 + 演示口令处置（关 B-07）。
5. 权限 G-1~G-8 修复/裁定（关 B-08）。
6. 备份/PITR/加密异地/Compose/APM + 生产只读核查 + 秘密分类（关 B-09~B-11）。
7. 移动端阶段化（关 B-12，非首批必需）。
8. 独立验收（ChatGPT / 审批人）。

---

## 4. 边界声明

- 本清单不构成生产部署/切流/回滚/密钥轮换授权；生产环境零变更。
- 未连 5432/腾讯云/生产库；未执行生产 DDL/迁移/写入；未改 main、未合并 PR#7、未覆盖 Sprint-08..12 证据；未碰 `G:\hse-dashboard`。
- `NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` 不计 PASS；状态保持 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`，生产准入保持 `NOT_READY`。