# SPRINT12-RELEASE-READINESS — Sprint-12 发布就绪判定

| 项 | 值 |
| --- | --- |
| 判定时间 | 2026-12-29（Asia/Shanghai, UTC+8） |
| 候选坐标 | `integration/hse-sprint12-production-candidate` @ `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`） |
| 继承基线 | Sprint-11 tip `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 执行终态 | **COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE** |
| 生产准入判定 | **`NOT_READY`** |
| 声明 | 生产环境零变更；代码状态与生产状态分开报告；代码通过 / 全量 Jest 通过 / 报告完成 / 上传成功均 ≠ 生产 READY，亦 ≠ ChatGPT 独立验收通过 |

---

## 1. 生产准入判定

**判定结果：`NOT_READY`**（不满足申请 `READY_FOR_PRODUCTION_RELEASE_APPROVAL` 的必要条件）。

判定规则（任务书）：只有**权威 Schema 兼容、迁移链、首批业务、PC、权限、备份恢复和回滚**等必要门禁**全部通过**才可申请 READY；`NOT_RUN` / `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` 不计 PASS。

| 必要门禁 | 状态 | 判定 | 依据 |
| --- | --- | --- | --- |
| 权威 Schema 兼容（双底座权威交付） | **EXTERNAL_BLOCKED** | ✗ 未通过 | WP-A：8 类权威交付物均缺失（`SPRINT12-DB-AUTHORITY-COMPATIBILITY.md` §4–§5） |
| 正式迁移链（账本可复现、可审计、可回滚） | **EXTERNAL_BLOCKED / EXTERNAL_APPROVAL_REQUIRED**（候选链隔离往返 PASS_WITH_GAPS） | ✗ 未通过 | 空库账本 001 阻断（`public.users` 不存在，ledger=0）；候选链 01/02 待审批未入账本；历史碎片链未整合（`SPRINT12-MIGRATION-CLOSURE.md` §3 a、§4.2、§6.2、§7） |
| 首批业务：隐患闭环 | **PASS** | ✓ | 浏览器 新增→整改→提交复查→复核→关闭 + DB 回读 `closed/pass`（`SPRINT12-PC-FINAL-E2E.md` §5.1） |
| 首批业务：事故闭环 | **PASS** | ✓ | 浏览器 登记→PDF 附件→整改→验证→调查台账→**结案** + DB 回读 `已结案`（同 §5.2） |
| 首批业务：三违闭环 | **PASS**（人工闭环）/ **PASS_WITH_GAPS**（自动扣分） | ✓ 主链 / △ 子链 | 浏览器 新增→整改→复核关闭 PASS；自动扣分主链隔离库 PASS；经理岗/传导/撤销 NOT_RUN 或 EXTERNAL_BLOCKED（`SPRINT12-PC-FINAL-E2E.md` §5.3；`SPRINT12-VIOLATION-ASSESSMENT-E2E.md` §1、§9） |
| PC 管理端 | **PASS_WITH_GAPS** | △ | `/api/core/menus` 200、三条写闭环 PASS、权限差异 PASS、刷新持久化 PASS、`build:naive` PASS；**`typecheck` exit 2（229 条基线类型债）**（`SPRINT12-PC-FINAL-E2E.md` §1、§4） |
| 权限（跨组织与员工关联） | **PASS_WITH_GAPS** | △（未发现 P0 越权） | HTTP+DB 双证据：跨组织 assign/review 拒绝且 DB 未变；绑定守卫；stats 对账；缺口：状态词表差异、grid 行级正向 fixture、未绑账号读边界（`SPRINT12-DATA-ISOLATION.md` §3–§10） |
| 备份恢复 | **PASS_WITH_GAPS**（隔离环境闭环） | △ | 指纹修复（去 ctid）+ 自测 A/B/C/D PASS；隔离备份→恢复逐表 identical；缺口：空库 bootstrap、PITR/实时 dump 未做（`SPRINT12-BACKUP-RESTORE-RELEASE-GATES.md` §8–§9） |
| 回滚（迁移 up/down、应用发布回滚） | **PASS_WITH_GAPS** | △ | 候选迁移 01/02 全链往返 PASS（存在 down 失败条件与不可逆删列）；原生 Node release-a→坏 release-b→回滚 release-a + 重启一致 PASS；Compose 回滚 NOT_RUN（无 Docker）；生产模式运行态未测 |
| 安全（秘密注入/配置隔离/日志监控/COS 安全） | **PASS_WITH_GAPS** | △ | 秘密注入 8 类拒绝 PASS、配置隔离、winston JSON + requestId、COS 探针；线上配置一致性/COS 最小权限/外部 APM 未核查 |
| 小程序 / H5（分阶段，需用户批准） | **PASS_WITH_GAPS** / 真机与主机侧 **NOT_RUN** | △（不进入首批） | 契约审计 PASS、工具编译 PASS；真机/模拟器/H5 主机侧 NOT_RUN（`SPRINT12-MINIPROGRAM-READINESS.md` §3、§9） |

**结论**：必要门禁未全部通过（权威 Schema 兼容与正式迁移链为硬阻断），故生产准入 = **`NOT_READY`**。

## 2. 为什么不是 `READY_FOR_PRODUCTION_RELEASE_APPROVAL`

1. **P0-1 双底座权威交付缺失**（B-01）：权威完整 DDL / BASE `users/employee` 定义 / 权威指纹 / 权威账本 / 权威清单 / 错误码与事务边界均未由外部交付；「双底座权威兼容未确认」是不能后置项。
2. **P0-2 正式迁移账本空库不能起链**（B-02）：`001_r03_core_tables.sql` 空库回滚，ledger=0；候选链 01/02 需独立审批并入账本（B-03）；历史 132+15 碎片与 MySQL 残留未整合（B-04）。
3. **P1** PC `typecheck` 未过（B-06）；三违经理岗/传导/撤销/并发唯一兜底缺口（B-08）；跨组织状态词表与 grid 归属 fixture 缺口（B-09）；备份恢复/发布门禁残余缺口（B-10）；线上配置/COS 最小权限未核查（B-13）。

## 3. 申请 `READY_FOR_PRODUCTION_RELEASE_APPROVAL` 的最低关闭清单

| 序 | 关闭项 | 责任方 | 验收方式 |
| --- | --- | --- | --- |
| 1 | 交付 8 类权威交付物（P0：①完整 DDL+BASE `users/employee` ②指纹 ③账本 ④清单 ⑦错误码与事务边界；P1：⑤接口契约 ⑥Outbox/Worker 契约 ⑧文件存储契约） | 外部 DBA/数据架构/后端/安全负责人 | 归档哈希 → 隔离库 `test_` fail-closed 重建 → 指纹/清单/契约比对一致 → 独立评审签字 |
| 2 | 正式账本从空库可重建至基线 + 01/02 候选链（审批入账本） | DBA + 后端负责人 + 发布审批人 | 空库 `run-migrations` 成功、账本版本/SHA256 完整、全链往返、复算指纹与权威一致 |
| 3 | `hse_assessment_deduction` 去重唯一约束决策 + 扣分/快照事务边界决策；driver 台账权威定义（若含经理岗考核） | 后端负责人 + 外部权威方 | 补迁移并隔离验证；或书面豁免并记录风险 |
| 4 | PC `typecheck` 清零或书面豁免；滑块 `actionRef` 集成决策 | PC 前端负责人 + 审批人 | `pnpm run typecheck` exit 0 或豁免记录 |
| 5 | 移动/PC 隐患状态词表统一或边界映射；grid 归属 fixture 行级正向验证；未绑账号读边界确认 | 后端负责人 | 隔离库复测 + 报告更新 |
| 6 | 原生 Node 生产模式故障/硬停机/Outbox 在途续传运行态演练；线上只读配置与 COS 最小权限审计；PITR 评估 | 发布/运维 + 安全负责人 | 演练记录 + 只读审计证据 |
| 7 | 小程序/H5：由用户决定是否纳入首批；若纳入，按阶段化方案完成真机冒烟、`/summary` 复测、合法域名、v1 边缘路由与生产 COS | 用户决策 + 小程序/运维负责人 | 真机与边缘路由实测证据 |
| 8 | 上述完成后，独立验收（ChatGPT / 审批人）复核本交付包 | 独立验收方 | 验收结论 |

## 4. 首批发布范围建议（当前判定下）

- **可进入“审批准备”的范围（代码/隔离验证已通过但受上述 P0 阻断约束）**：Express 统一后端、PostgreSQL 权威数据底座（待权威 Schema）、PC `web-naive`、隐患闭环、事故闭环、三违闭环（自动扣分主链）、用户身份与组织权限、文件安全、审计日志、备份恢复、发布回滚（原生 Node）。
- **明确分阶段（需用户书面批准）**：微信小程序、旧 H5（生产边缘 `/api/mobile/v1/*` 目前 404，旧链路仍 401）；第一阶段建议统一后端 + PC 先行，旧 Worker/旧域名在小程序全量迁移前不得关闭。

## 5. 状态说明与声明

- 本文件为发布就绪判定，**不构成生产部署/切流/回滚授权**；生产环境零变更（未连腾讯云正式库/5432、未执行生产 DDL/迁移/写入、未部署/重启/停止生产服务、未改生产密钥、未切流）。
- 最终执行终态固定为：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**；上传成功 ≠ 验收通过；非 `READY` 判定不因代码通过、全量 Jest 通过或报告完成而改变。
- 配套阻断清单：`SPRINT12-PRODUCTION-BLOCKERS.md`；执行摘要：`SPRINT12-EXECUTIVE-SUMMARY.md`；各线实测：其余 8 份 `SPRINT12-*.md`。