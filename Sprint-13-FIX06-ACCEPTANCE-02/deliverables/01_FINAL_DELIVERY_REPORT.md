# HSE-FIX06-ACCEPTANCE-02 最终交付报告

## 1. 结论与最终状态

| 项目 | 状态 | 依据 |
|---|---|---|
| `HAZARD_VERSION_SCHEMA` | **PASS** | 011 迁移链发现并应用，表结构/主键/唯一索引/外键通过隔离 PG 核验；新库指纹与 ACC-01 一致 |
| `HAZARD_VERSION_COVERAGE` | **PASS** | PC 创建/编辑/软删除、整改/提交复查/复查/关闭、附件上传/删除、移动端 submit/assign/rectify/review、风险点生成隐患、巡检转正式隐患路径全部统一使用 `hazardVersionStore` 版本分配器 |
| `HAZARD_VERSION_INCREMENT` | **PASS** | 隔离 PG 真实连续版本 `1.0→1.12`，多路径并发同一隐患 4 并发全部成功且版本 `1.0..1.4` 不重复、不倒退 |
| `AUDIT_TRANSACTION_ATOMICITY` | **PASS** | 创建/编辑/软删除/移动端指派/风险点生成均实测版本失败时业务、Outbox、审计日志同事务回滚 |
| `ATTACHMENT_TRANSACTION_ATOMICITY` | **PASS** | 上传/删除附件均使用同一事务 Client；版本失败回滚附件行并清理已落盘文件；无事务连接直接 `DB_TRANSACTION_REQUIRED`，不再存在 `pool.query` 非事务降级 |
| `ACTOR_IDENTITY_INTEGRITY` | **PASS** | PC/移动端/附件/风险点缺少有效 actor 全部拒绝；请求体伪造 `changed_by/uploaded_by` 被忽略；新记录无 `admin/unknown/system` 虚假操作人 |
| `MIGRATION_AUTHORITY` | **PASS** | `ensureTables()` 已移除 `hazard_versions` 运行期建表与索引；011 为唯一结构来源；迁移执行器可发现、应用并记录 011；缺表/缺列/孤儿/重复版本均按预期成功或安全失败 |
| `POSTGRESQL_TEST` | **PASS** | PostgreSQL 17.10 隔离实例 `127.0.0.1:55433`，26/26 功能断言通过，迁移/回滚/重复执行退出码符合预期 |
| `GITHUB_ACTIONS_CI` | **BLOCKED** | 3 个真实 Run 已触发但所有可运行 Job 均 `runner_id=0`、`steps=[]`，Annotation 明确为账户计费/额度阻断，不是代码失败 |
| `PRODUCTION_SCHEMA_COMPATIBILITY` | **EXTERNAL_BLOCKED** | 生产数据库无只读连接入口与凭据，DBA 只读核验尚未在生产执行 |
| `PRODUCTION_MIGRATION` | **NOT_RUN** | 未执行任何生产数据库迁移 |
| `PRODUCTION_DEPLOYMENT` | **NOT_RUN** | 未执行生产部署、未重启服务、未修改生产配置 |

**最终执行状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**

未自行宣布生产 READY。CI 平台阻断与生产侧外部阻断仍保留为独立缺口。

---

## 2. 候选身份、推送与远端回读

| 项 | 本地 | 远端回读 |
|---|---|---|
| Branch | `integration/hse-sprint13-fix06-acceptance02-candidate` | 同名远端分支 |
| HEAD | `e8d3a7ba559744014c5bbf177b50835720be1ed4` | `e8d3a7ba559744014c5bbf177b50835720be1ed4` |
| Tree | `fa29a83674f6ddd66a2c97f8f2592f75e5c5f088` | `fa29a83674f6ddd66a2c97f8f2592f75e5c5f088` |
| Parent | `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10` | `7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10` |

- 基线固定值：`7cc9e5371ee77f7c025e1ca76e8fa9951fbbee10`（Tree `e0e491aeade9ffb0131471eb7271313cae0a235e`，Parent `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`）。
- 本地与远端 `git diff --name-only` 为空；Tree 哈希一致；身份三字段完全一致。证据：`evidence/local-remote-consistency.json`、`logs/remote-fetch-readback.log`。
- 推送凭据：`gh` keyring 登录账号 `ljt8825-hash`，Token scope `gist, read:org, repo, workflow`；Token、密码、私钥未写入日志或证据。证据：`evidence/remote-state.json`。
- 未向旧 `integration/hse-sprint13-fix06-release-candidate` 推送新提交，旧分支仍为 `7cc9e537...`。
- `main` 保持 `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` 未变化。
- PR #7：`OPEN / draft / unmerged`，head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`，保持不变。
- PR #8：`OPEN / draft / unmerged`，head 仍为 `7cc9e537...`，base `main`，未修改其 head/base/draft 状态；PR #8 正文仍引用旧候选 `fd516a50...`，按要求单独记录，不作为改变 PR 状态的理由。
- 新建独立草稿 QA PR #9（`OPEN / draft / unmerged`，head `e8d3a7ba...`，base `main`），仅用于让新候选 SHA 触发 `pull_request` CI，不得合并。未改动 PR #7/PR #8，未修改 main。

---

## 3. 本轮代码收口内容

补丁位于 `code-diff/FIX06-ACCEPTANCE-02.patch`，相对 `7cc9e537...` 共 12 个文件、+954/-276。

1. **版本操作人 fail-closed**（`server/services/hazardVersionStore.js`）
   - 新增 `requireVersionActor()`：拒绝空值、`unknown`、`system` 等占位；trim 并截断 64 字符；`insertHazardVersion()` 强制使用真实操作人。
2. **正式迁移唯一化**（`server/services/hazardService.js`）
   - 删除 `ensureTables()` 中 `hazard_versions` 的运行期 `CREATE TABLE` 与运行期索引创建；只保留正式迁移 `011_r04_hazard_versions_audit.sql` 作为唯一结构和约束来源。
   - 启动/请求期可检查/使用既有表；若表缺失或结构不兼容，后续正式写入明确失败并回滚，不再静默创建简化表。
3. **所有正式隐患写入统一版本分配器并同事务**
   - `hazardService.create/update/remove/rectify/submitReview/review/close`；
   - `uploadAttachment/deleteAttachment`；
   - `mobileV1OpsService.submitHazard/assignHazard/rectifyHazard/reviewHazard`；
   - `riskControlService.generateHazard`（风险点存在性检查、隐患插入、风险联动、风险版本、隐患初始版本全部进入同一事务）；
   - `inspectionHazardBridgeService.linkFormalHazard` 改为 `hazardService.create(payload, req, { hazardRecordId, inspectionRecordId })`，来源关联列与隐患创建/版本同事务，移除提交后事务外 `UPDATE hazards`。
4. **取消附件写入非事务降级**
   - `uploadAttachment()`、`deleteAttachment()` 删除所有 `pool.query` 降级写入路径，统一 `requireTransactionClient()`；无事务连接抛 `DB_TRANSACTION_REQUIRED`。
   - 上传连接/事务/版本失败时清理已落盘文件；删除附件通过 `SELECT ... FOR UPDATE`、更新 `is_deleted`、写版本记录同事务。
5. **操作人只取后端认证身份**
   - PC 统一通过 `resolveHazardActor(req)` 取 `req.user.realName || req.user.username`，缺失即拒绝；不回退 `admin/unknown/0`。
   - 移动端 `requireHazardAuditActor(actor)` 要求正整数 `userId` 且 `employeeName || username` 非空且非占位；`changed_by` 写真实姓名。
   - 附件上传/删除不再写固定 `admin`，不使用请求体 `changed_by/uploaded_by` 作为权威身份。
   - 风险点生成隐患仅采信后端 `user.realName || user.username`，不采信 `body.changedBy/createdBy`。
   - 历史数据中的旧记录不做伪造修改。

---

## 4. 验证汇总

### 4.1 定向 Jest（原始日志与退出码）

| 日志 | 套件/用例 | 退出码 |
|---|---|---|
| `logs/jest-targeted-7.log` | 7 suites / 108 tests 全部 PASS | 0 |
| `logs/jest-schema-guards.log` | 6 suites / 146 tests 全部 PASS | 0 |

共 13 个定向套件、254 项测试通过，仅覆盖本问题相关测试，未重跑无关全量测试。同时重新生成 `server/db/audit/t3-schema-compat-audit.json` 并纳入候选提交。

### 4.2 隔离 PostgreSQL（PostgreSQL 17.10，`127.0.0.1:55433`）

- 库均为 `test_hse_fix06_acc02_*` 隔离克隆/新建库；未连接任何生产数据库。
- 功能专项脚本 `server/scripts/fix06-acceptance02-pg-verify.cjs`，原始日志 `logs/pg-func-raw.log`，结构化结果 `evidence/pg-func-results.json`，退出码 0。
- 结果：**26/26 PASS**。覆盖创建、连续编辑、软删除、整改/提交复查/复查通过/复查退回后再次整改通过并关闭、附件上传/删除、移动端四路径、风险点生成隐患、版本写入失败六类回滚、缺操作人拒绝、无事务连接拒绝、3 个 PC 编辑 + 1 个移动端指派并发写同一隐患、无虚假 admin。
- 迁移专项：新库缺表成功应用 011；缺列安全失败；孤儿行安全失败且保留历史行；旧库重复版本保守重编号（90 行数据保留、65 行重映射、21 个重复组清零）；重复执行两次结果不变；`--down 011` 仅撤销唯一索引与外键，90 行版本与 65 行映射全部保留；再次 `--up` 恢复约束且版本/映射摘要不变。详见 `deliverables/05_MIGRATION_AND_ROLLBACK_EVIDENCE.md`。
- 候选 Schema 指纹：`92529322b3ac83481c2c58584b9d13964f18092b3d07a1230416b8b8cb7c572b`（`evidence/candidate-schema-fingerprint.json`）。

### 4.3 GitHub Actions

新候选通过独立草稿 PR #9 触发 3 个真实 PR Run：

| Run ID | Workflow | 结论 | Job 情况 |
|---|---|---|---|
| `52785945366` | CI Quality Gate (`ci-quality-gate.yml`) | completed/failure | 7 Job：4 个失败均 `runner_id=0/steps=0`，3 个 skipped |
| `52785945336` | HSE CI/CD Pipeline (`ci-cd.yml`) | completed/failure | 7 Job：3 个失败均 `runner_id=0/steps=0`，4 个 skipped（含“部署到服务器” skipped） |
| `52785945353` | HSE CI Pipeline (`ci.yml`) | completed/failure | 4 Job：1 个失败 `runner_id=0/steps=0`，3 个 skipped |

所有失败 Job 的 GitHub Annotation 均为：
> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

Job 日志端点全部 HTTP 404 `BlobNotFound`（因 Job 从未启动）。因此 `GITHUB_ACTIONS_CI=BLOCKED`，分类为平台计费阻断，**不得解释为代码测试通过或代码失败**。`deploy.yml` 仅 push `main/master` 触发，本候选未触发；`ci-cd.yml` 的部署 Job 为 skipped，未发生生产部署。详见 `deliverables/06_CI_RUN_JOB_STEP_EVIDENCE.md` 与 `evidence/ci/`。

---

## 5. 生产安全边界与剩余阻断

- 未修改 main；未合并/更新 PR #7、PR #8；未修改 PR #8 head/base/draft；未向旧候选分支推送。
- 未执行任何生产数据库迁移，未连接生产数据库，未修改生产数据库结构或数据。
- 未修改生产 Nginx、systemd、域名、环境变量、凭据；未重启生产服务；未关闭旧 H5；未覆盖或修改 D 盘原有小程序；未触发生产部署。
- 无新增正式迁移文件：011 已在 ACC-01 成为唯一正式迁移，本轮仅保证其为唯一结构来源并验证重复执行/回滚/异常处理。
- 生产侧剩余阻断：
  1. `PRODUCTION_SCHEMA_COMPATIBILITY=EXTERNAL_BLOCKED`：尚无生产库只读连接入口/凭据及 DBA 只读核验结果，不能把隔离库结果冒充生产核验。
  2. `GITHUB_ACTIONS_CI=BLOCKED`：GitHub 账户计费/额度导致 Runner 未分配；需账户侧恢复后才能实际执行 Lint/Jest/构建/安全扫描。
  3. `PRODUCTION_MIGRATION=NOT_RUN`、`PRODUCTION_DEPLOYMENT=NOT_RUN`：需在独立变更方案、备份、风险、验证、回滚与审批完成后执行。

## 6. 交付包说明

- 解压目录与原始 ZIP 均上传公开证据仓库 `ljt8825-hash/HSE-R34-production-delivery-public/Sprint-13-FIX06-ACCEPTANCE-02/`。
- 逐文件远端回读大小与 SHA256 记录在 `REMOTE_VERIFY.json`；`SHA256SUMS`、`FILE_SIZES` 覆盖交付文件，ZIP 原始包单独记录 SHA256。
- ZIP 初始上传共 75 个文件（解压目录 72 个文件 + `SHA256SUMS` + `FILE_SIZES` + 原始 ZIP），逐文件远端回读 75/75 匹配，详见 `REMOTE_VERIFY.json`。
- `REMOTE_VERIFY.json` 按 ACC-01 约定在首次上传回读后生成，并通过单独补传提交上传到同一公开目录；主上传 commit、Tree、Parent 与补传 commit 均记录在交付回执中。
