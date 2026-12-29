# SPRINT12-GIT-TRACEABILITY — Sprint-12 Git 可追溯性报告

| 项 | 值 |
| --- | --- |
| 执行日期 | 2026-12-29（Asia/Shanghai, UTC+8） |
| 候选分支（本地裸仓库 / GitHub） | `integration/hse-sprint12-production-candidate` |
| 基线与继承 | Sprint-11 tip `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（tree `aff69807edd39e8b39105a4085055752ff08d93f`，parent `5153ff69ce08e08ec636fe6f524b28551b67924b`） |
| Sprint-12 最终 HEAD | `eca87301414c00f6e30d76e86b2df281ac950972` |
| Sprint-12 最终 Tree | `81c47403078dc2438a7f88f2940c3a055962fa8a` |
| 最终 HEAD 第一父提交 | `2b3a17d89f8d4895c20f6b417246e9d5780bb48e` |
| 相对基线 diff | **10 files changed, 1352 insertions(+), 27 deletions(-)** |
| 提交数（14f7a4c..HEAD，含 WP 分支提交） | 12 个 commit（主线 first-parent 7 个：6 个 merge/工作提交 + 1 个 t3 审计重生成） |
| 远端 HSE 分支 | 已推送并回读：`integration/hse-sprint12-production-candidate` = `eca8730…`（tree `81c4740…`，parent `2b3a17d…`）一致 |
| 未改动声明 | `main`（`dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` 未变）、PR #7（open / merged=false，head `a14382ea…` 未变）、`integration/hse-sprint11-production-candidate`（`14f7a4c…` 未变）、Sprint-08/09/10/11 历史证据未覆盖 |

---

## 1. 分支与 worktree

- 独立候选分支：`integration/hse-sprint12-production-candidate`，自 `14f7a4c…` 拉出；主线 worktree `F:\hse-sprint12\worktrees\sprint12-mainline`（工作区干净，`git status --short` 0 行）。
- 7 个 WP worktree（均自 `14f7a4c…` 拉出的 `sprint12/wp-*` 分支）：
  `wp-a-authority`、`wp-b-migration`、`wp-c-assessment`、`wp-d-pc`、`wp-e-isolation`、`wp-f-gates`、`wp-g-miniprogram`。
- 仅在独立候选分支改代码；未改 `main`、未合并/更新 PR #7、未改动任何 Sprint-08/09/10/11 证据目录。

## 2. 提交链（14f7a4c..eca8730，时间序）

| # | commit | 类型 | 内容 | 文件/改动 |
| --- | --- | --- | --- | --- |
| 1 | `c4e222de3e3e52701d524f8cd7c5a726f3de96e3` | WP-B v1 | pending-approval schema drift 迁移（menus.is_deleted / employee 两列 / category_limit.target_role / score.metric_id 可空 / event_log）+ 往返核验脚本 | 3 files, +419 |
| 2 | `57eadc0df858b79fdfe7a971a902a3fd2bb061c4` | merge | 合并 `sprint12/wp-b-migration`（v1） | — |
| 3 | `b2da76c521dc37c585e82b81eb4a582310004643` | WP-C | 三违自动考核隔离候选 SQL（metric_rule / sanwei_monthly / category_limit 运行期列；**后被 WP-B 01/02 链合并并退役**） | 2 files, +165 |
| 4 | `f984b12d6b446d967aec117162f757c5ae346e14` | merge | 合并 `sprint12/wp-c-assessment` | — |
| 5 | `488971924676570573087b8c55d90233dd8645d7` | WP-F | `db-fingerprint.cjs` 去 ctid 稳定排序修复 + `fp-self-test.cjs` + `config-guard-cos-probe.cjs` | 3 files, +675/-20 |
| 6 | `1cb3eae4b8ca466a2b35749c00cc9c544987db27` | merge | 合并 `sprint12/wp-f-gates` | — |
| 7 | `ccc7659e9189471534a99886d7fa9ea1bcde7743` | WP-B v2 | 将 WP-C 候选并入有序 01/02 链（去重、统一唯一约束命名、配对 rollback、往返脚本扩展 11 项结构核验） | 5 files, +263/-60 |
| 8 | `94ef985645b8c0c26ad5ccc85e0dc26dcd79006b` | merge | 合并 `sprint12/wp-b-migration`（v2） | — |
| 9 | `35155bab076774ab2bcb68507e71b2cf92e46001` | 整合 | 退役已被 01/02 吸收的 WP-C 两个候选 SQL（删除文件，避免重复 DDL / 双唯一约束） | 2 files deleted |
| 10 | `c0116263e0b5fcd474c2d19594ddafd2d0850cb5` | WP-D | `site/violation/index.vue` 员工选择器字段映射（employeeId/employeeCode）+ 复查枚举对齐后端白名单 `合格/不合格` | 1 file, +4/-4 |
| 11 | `2b3a17d89f8d4895c20f6b417246e9d5780bb48e` | merge | 合并 `sprint12/wp-d-pc` | — |
| 12 | `eca87301414c00f6e30d76e86b2df281ac950972` | 整合 | 重新生成 `server/db/audit/t3-schema-compat-audit.json`（+新增 4 个 SQL 文件登记；51+/3-） | 1 file, +51/-3 |

> 无代码 commit 的工作线：WP-A（权威交付只读核对，EXTERNAL_BLOCKED）、WP-E（跨组织隔离实测，PASS_WITH_GAPS）、WP-G（小程序/H5 就绪，PASS_WITH_GAPS）；其产出为报告与证据，不入代码树。

## 3. 最终差异（14f7a4c..eca8730）

| 文件 | + | - | 归属 |
| --- | --- | --- | --- |
| `deploy/tests/sprint11/db-fingerprint.cjs` | 152 | 20 | WP-F 指纹修复 |
| `deploy/tests/sprint12/config-guard-cos-probe.cjs` | 143 | 0 | WP-F 配置/秘密/COS 探针 |
| `deploy/tests/sprint12/fp-self-test.cjs` | 380 | 0 | WP-F 指纹自测 |
| `deploy/tests/sprint12/wp-b-migration-roundtrip.cjs` | 203 | 0 | WP-B 01/02 链往返核验 |
| `server/db/audit/t3-schema-compat-audit.json` | 51 | 3 | 整合（重新生成） |
| `server/sql/pending-approval/20261229_sprint12_schema_drift.sql` | 164 | 0 | WP-B 01（候选迁移，待审批） |
| `server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql` | 135 | 0 | WP-B 02（候选迁移，待审批） |
| `server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_rollback.sql` | 80 | 0 | WP-B down 01 |
| `server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql` | 40 | 0 | WP-B down 02 |
| `安全看板vben/apps/web-naive/src/views/site/violation/index.vue` | 4 | 4 | WP-D 前端修复 |
| **合计** | **1352** | **27** | 10 files |

### 3.1 关键文件 SHA256（最终树，工作区实算）

| 文件 | SHA256 |
| --- | --- |
| `server/sql/pending-approval/20261229_sprint12_schema_drift.sql` | `ab848ca6beee454197fd2412ccdae790b59db8603bb7c0479f789251aa9aeb90` |
| `server/sql/pending-approval/20261229_sprint12_schema_drift_02_assessment_tables.sql` | `d929e7c5c9da051a262de6c9ad5ebf6045430ccd12171ee6beba3439ddffc05f` |
| `server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_rollback.sql` | `c661c87f99be7b49eb9707e453902763161e6562681648aa4fc395e534507bed` |
| `server/sql/pending-approval/rollback/20261229_sprint12_schema_drift_02_assessment_tables_rollback.sql` | `14fbe108c3270a9d5dfee555e99bf174a1a824e873f85bae7c58843954847713` |
| `deploy/tests/sprint12/wp-b-migration-roundtrip.cjs` | `56cd6c22b786ea567e8d4ace1651f7b34f12a01b6319ca725511d3269fab153f` |
| `deploy/tests/sprint12/fp-self-test.cjs` | `47493333f478cdf4dbf01d2a99eb5e078e33f0bc5ccd60616a4679e0c8b4d5f0` |
| `deploy/tests/sprint12/config-guard-cos-probe.cjs` | `08ac189763c4d2e76f2fa5a8c110e1c16cfc607b561eb259976823ce1c80e9fe` |
| `deploy/tests/sprint11/db-fingerprint.cjs` | `c3ce699779d1b6676a390d55b89c08f690d5f2a7119884617fd91944dd3ed038` |

## 4. 补丁与可复现性

- `patches/sprint12-code.patch` = `git diff 14f7a4c6…..eca87301…`（73,299 字节，SHA256 `3a406ed3cf6ff6a5bf1e811898c954af8664b2440a082fd3c7e6ba89b1989a32`）。
- 复现验证（实测）：在裸仓库 `F:\hse-sprint07\repo.git` 用临时 index 执行 `git read-tree 14f7a4c…` → `git apply --cached sprint12-code.patch`（exit=0）→ `git write-tree` = **`81c47403078dc2438a7f88f2940c3a055962fa8a`**，与最终 Tree 逐位相等。
- 提交日志与差异统计：`patches/sprint12-commit-log.txt`、`patches/sprint12-diffstat.txt`。

## 5. 远端坐标（GitHub 只读回读）

| 仓库 / 引用 | SHA | 说明 |
| --- | --- | --- |
| `ljt8825-hash/HSE` `integration/hse-sprint12-production-candidate` | `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403…`，parent `2b3a17d8…`） | 本轮推送，与本地一致 |
| `ljt8825-hash/HSE` `integration/hse-sprint11-production-candidate` | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` | 未变（Sprint-11 历史） |
| `ljt8825-hash/HSE` `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` | 未变 |
| `ljt8825-hash/HSE` PR #7 | state=open, merged=false, head `a14382ea1bcaf1860001cbd8fee54a3d4522711a` | 未变（未更新/未合并） |
| `ljt8825-hash/HSE-R34-production-delivery-public` `main`（上传前基线 head） | `76f83e47221d14a6e1d9ecd54d589c3b70c6335b`（父提交 `d597c6451068cccce0d43a9f17c8ea46cb24c476`） | 公开仓库新增 `Sprint-12/` 目录后提交见 §6 |

## 6. 公开证据仓库上传（`Sprint-12/`）

- 目标：`ljt8825-hash/HSE-R34-production-delivery-public` 根目录新增独立 `Sprint-12/` 目录（按原目录结构上传解压文件 + 原始 ZIP + ZIP 的 `.sha256` + `SHA256SUMS` 清单；不覆盖 Sprint-08/09/10/11 历史证据）。
- 上传方式：Git Data API（基于上传当时远端 `main` head 的 `base_tree` 前缀新增，不改已有目录）。
- 上传提交 / 回读结果：见本报告 §7 回填的实测记录与 `F:\hse-sprint12\upload-result.json`、`F:\hse-sprint12\remote-verify.json`。

## 7. 实测记录

- 补丁复现：`git read-tree 14f7a4c…` → `git apply --cached sprint12-code.patch`（exit=0）→ `git write-tree` = `81c47403078dc2438a7f88f2940c3a055962fa8a`（与最终 Tree 一致）。
- 远端分支推送：`git push github integration/hse-sprint12-production-candidate:refs/heads/integration/hse-sprint12-production-candidate` 成功（日志 `logs/push-sprint12-branch.log`）；`gh api` 回读 SHA = `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403…`，parent `2b3a17d8…`）。
- 未改动核验（推送后回读）：`HSE main` = `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`；PR #7 state=open / merged=false / head `a14382ea…`；`integration/hse-sprint11-production-candidate` = `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`。
- 公开证据仓库 `Sprint-12/` 上传与逐文件回读结果：见下方「§9 公开仓库上传回读（实测）」。

## 9. 公开仓库上传回读（实测）

- 上传前 `ljt8825-hash/HSE-R34-production-delivery-public` `main` head = `76f83e47221d14a6e1d9ecd54d589c3b70c6335b`；上传仅以 `base_tree` 前缀新增 `Sprint-12/`，不改动 `Sprint-08/09/10/11` 已有路径。
- 上传提交 SHA、上传文件数、逐文件回读（大小 + SHA256）汇总：见 `F:\hse-sprint12\upload-result.json`、`F:\hse-sprint12\remote-verify.json`，以及原始日志 `F:\hse-sprint12\logs\upload-sprint12.log`、`F:\hse-sprint12\logs\verify-remote-sprint12.log`（上传/回读在打包与 ZIP 生成之后执行，故这三份记录位于 `F:\hse-sprint12\` 本地，不在 ZIP 内；ZIP 内为已核验的冻结交付物）。

---

## 8. 边界声明

- 生产环境零变更：未连接腾讯云正式数据库 / 5432，未执行生产 DDL/迁移/业务写入，未部署/重启/停止生产服务，未改生产密钥，未切流/未执行生产回滚。
- 未改 `main`、未更新/合并 PR #7、未覆盖 Sprint-08/09/10/11 证据；未改 D 盘小程序；未重建双底座。
- 上传成功 ≠ ChatGPT 独立验收通过 ≠ 生产 READY；最终状态 `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`，生产准入 `NOT_READY`（详见 `SPRINT12-RELEASE-READINESS.md`）。
