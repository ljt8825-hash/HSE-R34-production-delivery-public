# HSE-R30：统一主表锁定、全仓库凭据治理与生产主线最终贯通 — 统一执行报告

> 最终状态：`PASS_WITH_GAPS`  
> 生产准入：`NOT_READY`（未部署生产、未操作 `safety_dashboard`、未执行正式迁移、未修改生产配置/密钥/账户；由 ChatGPT 独立源码审核，MainAgent 不自行宣布生产 READY）  
> 报告原则：只记录本轮实际执行并落盘的结果；缺 GitHub `workflow` scope、Actions 计费、微信真机环境、生产凭据轮换授权等均保留为外部技术依赖/未执行，不伪造。

## 1. 统一代码候选与交付坐标

| 项目 | 值 |
|---|---|
| R29 基线 | 分支 `integration/hse-r29-production-candidate`；HEAD `70995755c884ec878d6bfdde145368c3e014eff3`；Tree `7b6db1d6a12153998e530ca2dc74865d4900e9b8`；Parent `f4d0d0155f7b6c01ecb318b6b9dd8333a669bab1` |
| R30 代码分支 | `integration/hse-r30-production-candidate` |
| R30 HEAD | `f06df07c9b6e2762665f9cf76350ea3ffea42c64` |
| R30 Tree | `0a0ae1613603929582d7e18f0fc9685077572ef8` |
| R30 Parent | `70995755c884ec878d6bfdde145368c3e014eff3`（R29 统一候选） |
| 变更规模 | 182 files changed，1515 insertions(+)，406 deletions(-)；提交后 `git status` 干净 |
| 文档分支 | `docs/hse-r30-closure`（基线 `90f31901dfcfffbf56128c5c054208bae248c56e` / Tree `1b0ddf0cad77048a83569ae058b4aed7ed3b3af2`；R30 文档提交与远端回读坐标不写入自身报告，由提交回执与 `git ls-remote`/GitHub API 记录核对） |
| 独立公开交付仓库 | `https://github.com/ljt8825-hash/HSE-R30-production-delivery-public`（完整源码快照、报告、门禁、原始证据、补丁、MANIFEST、SHA256SUMS；逐文件 Blob SHA/大小/SHA256 与远端回读结果见该仓库 `release/HSE-R30-REMOTE-VERIFICATION.json`） |
| 私有仓库 `ljt8825-hash/HSE` | R30 代码候选推送被 GitHub 拒绝：OAuth token 缺 `workflow` scope（`gist, read:org, repo`）；未强推、未伪造；尝试与回执见 `evidence/r30/ci/r30-private-code-push-attempt.log`。文档分支通过现有权限推送并以远端回读为准 |

### 1.1 变更文件范围

- **WP-A 唯一主表锁定**：`server/services/bizWrite/featureFlags.js`、`server/services/bizWriteService.js`、`server/routes/hseV1AdminRead.js`、`server/routes/mobileV1R04Read.js`、`server/r04-modules/t2-hazard/pgHazardRead.js`、`安全看板vben/apps/web-naive/src/views/hazards/index.vue`、`.env.example`、`deploy/config/production.env.example`、`deploy/production-r07/env.production.template`、`scripts/deploy/check-secrets.cjs` 及 R04/R05 回归脚本；新增 `server/__tests__/r30-hazard-master-table.unit.test.js`、`scripts/r30/e2e-r30-master-table.cjs`、`scripts/r30/e2e-r30-config-failclosed.cjs`。
- **WP-B 全仓库凭据治理**：新增 `scripts/ci/secret-scan.mjs`、`scripts/r30/redact-credential-literals.mjs`；改写 `scripts/ci/security-scan.sh`、`scripts/ci/test-security-scan.sh`；当前树脱敏涉及 154 个历史文档/测试夹具/配置/Dockerfile/启动脚本文件（不重写 Git 历史）。
- **WP-C 三端回归**：小程序构建阻断修复 `miniprogram/miniprogram/api/r05BusinessWrite.ts`、`miniprogram/miniprogram/api/v1PageAdapter.ts`；PC/H5 复核复用 R29 已统一代码与部署副本（H5 `_pages_deploy` 19 文件同步）；未从零重建小程序、未覆盖 D 盘现有项目。
- **WP-D 部署/CI 收口**：修复 `deploy/deploy.sh` 语法错误与默认 Grafana 凭据明文展示；六个 GitHub Actions workflow 与 R26 修复后哈希逐一核对一致，未修改 workflow 内容。

## 2. WP-A：PostgreSQL 隐患唯一主表锁定

### 2.1 最终架构结论

1. **最终权威隐患主表：`public.hazards` 是唯一正式隐患业务主表。** `APPROVED_HAZARD_MASTER_TABLES` 与 `HAZARD_ALLOWED_MASTER_TABLES` 均只允许 `hazards`；统一来源标识为 `hazards_unified_master`。
2. **`public.hazard_record` 的关系**：作为原有独立业务资产保留，不被统一隐患写服务读写，不删除、不迁移、不覆盖；R30 核心 E2E 前后 9 行 digest 均为 `95c6bd5aa0cd036b8bf3ba5e673cc308`，无新增/修改。
3. **`r04_biz_hazard_workflow` 的职责**：仅保存状态机与版本/审计扩展（`master_table=hazards`、`status`、`version` 等），不是第二张业务主表；`r04_hazard_transition_audit` 仅保存状态迁移审计，`biz_attachments` 通过 `biz_type/biz_id` 绑定隐患并保留 ACL/软删除语义。
4. **双写/重复/状态不一致风险**：统一写服务的上报、指派、整改、复核、关闭、编辑、软删除、附件、版本、提醒、详情和列表全部经 `getApprovedHazardTable` 锁定 `hazards`，不存在向 `hazard_record` 写业务记录的代码分支；`hazard_record` 与 workflow 非 `hazards` 行在回归前后均为 0 变化，未发现双写或跨表状态分叉。
5. **飞书定位**：统一隐患写/读服务只使用 PostgreSQL，PG 异常直接 fail-closed，不向飞书写入、不以飞书或内存作为备用底座；旧 `/api/hazards` 写入口保持 410 退役，旧 GET 只读兼容路径仅作历史兼容读取，不作为统一写底座。

配置 fail-closed 语义：`HAZARD_MASTER_TABLE=hazard_record` 或为空/非法时返回 403 `HAZARD_MASTER_NOT_APPROVED`，不发 SQL、不写入；`hazards` 已配置但数据库缺表返回 503；PG 查询失败异常直出不换表。生产模板 `HAZARD_MASTER_TABLE=hazards` 且 `HSE_HAZARD_WRITE_ENABLED=false` 保持关闭。

### 2.2 回归证据

- **Jest 单测**：`server/__tests__/r30-hazard-master-table.unit.test.js` 16/16 通过（含白名单、非法配置、缺表、PG 异常、统一模块不存在 `hazard_record` SQL、唯一写链）。
- **真实 Express + 隔离 PG 主流程**：`scripts/r30/e2e-r30-master-table.cjs`，库 `test_hse_r27_e2e_01`，hazardId=4447、attachmentId=9：列表/详情 `source=hazards_unified_master`；附件匿名 401、worker 403、跨属地 managerB 403、HSE 管理员 200；高风险提醒 `hazards_pg_reminders_high_risk`；指派→整改→复核关闭完成；workflow version=5、audit 5 条、masterStatus=closed；`hazard_record` 前后 9 行 digest 不变，`workflowNonHazardsRows=0`。结果 `evidence/r30/master-table-e2e/r30-master-table-e2e-result.json`。
- **非法配置 fail-closed**：`scripts/r30/e2e-r30-config-failclosed.cjs` 启动隔离子服务端口 5688/5689：`hazard_record` 与空配置均返回 403 `HAZARD_MASTER_NOT_APPROVED`，hazards 写入 0 行、`hazard_record` 不变。结果 `evidence/r30/config-failclosed/r30-config-failclosed-result.json`。
- **断库 fail-closed**：复跑 `scripts/r27/pg-fail-closed.cjs`：断库后读写均 503、写入 0 行，恢复后读 200。结果 `evidence/r30/pg-fail-closed/pg-fail-closed-result.json`。
- **配置回归**：`scripts/r05/test-r05-fix01-env-config.cjs` 74/74 通过（`evidence/r30/logs/r30-r05-env-config.log`）。

## 3. WP-B：全仓库凭据安全治理

### 3.1 扫描范围与结果

扫描器由 `scripts/ci/security-scan.sh` 保留七个必须存在的扫描根目录 fail-closed 检查后调用 Node 全工作树扫描器 `scripts/ci/secret-scan.mjs`。扫描范围覆盖整个当前工作树文本文件（包括 `server`、`安全看板vben`、`grid-mobile-cloudflare`、`miniprogram`、`scripts`、`tools`、`sql`、`deploy`、`performance`、根配置、`docs`、`acceptance`、`tests`/`__tests__` 及 Shell/PowerShell/SQL/YAML/JSON/JS/TS/Vue/WXML 等文本），不跳过 tests/docs/acceptance；仅排除 `.git`、`node_modules`、`dist`、`coverage`、`build`、`miniprogram_npm`、生成副本目录及二进制/锁文件/扫描器自身。扫描报告只输出脱敏预览，不输出凭据明文；保留 exit 0/1/2 语义。

- 脱敏前基线：`evidence/r30/credentials/full-scan-before4.json` 共 324 条高置信度命中（169 hardcoded test_fixture、80 weak doc、34 weak test_fixture、21 assign doc、9 assign source、6 weak source、3 weak_default source、1 private_key test、1 provider_token test）。
- 当前树脱敏：`scripts/r30/redact-credential-literals.mjs` 处理 86 个含旧管理员默认口令文件共 121 处；10 处历史文档凭据字面量替换为 `REDACTED_HISTORICAL_LITERAL_<fp8>`；148 处测试夹具更换为显式假值 `TEST_ONLY_Aa1!<fp16>...`；共 154 文件。人工修复 Dockerfile/legacy JWT/k6/check-secrets 规则命名/飞书文档与 wrangler 注释资源标识符/deploy.sh 语法与默认凭据展示；未重写 Git 历史。
- 扫描结果：`evidence/r30/credentials/full-scan-final.json` 扫描 7048 文件（0 findings，exit 0）；`scripts/ci/security-scan.sh secret-scan` 真实仓库执行结果 `No findings`（`evidence/r30/credentials/secret-scan-shell-results.txt`，`evidence/r30/logs/r30-secret-scan-final.log`）。
- 扫描器测试：`scripts/ci/test-security-scan.sh` **62 passed / 0 failed**（`evidence/r30/logs/r30-secret-scan-tests.log`），覆盖正向检出（provider token/私钥/硬编码赋值）、反向不误报（变量名/注释/环境变量/测试占位词/文档占位符）、七扫描根目录覆盖、扩展文件类型覆盖、缺目录 exit 2、执行失败 exit 2、结果目录/写入失败 exit 2、usage exit 2、输出不回显明文。

### 3.2 凭据分类

证据 `evidence/r30/credentials/r30-credential-classification.json`：

| 分类 | 结论 |
|---|---|
| 当前代码中有效硬编码凭据 | 0（扫描器 0 命中；当前树未发现有效硬编码凭据） |
| 历史遗留字面量（Git 历史） | `NOT_REWRITTEN`：R29 审计显示历史提交仍有 admin_default 36 commits/75 files/243 hits、db_password 20/23/44、cloud_or_generic 1/1/1、provider_token 4/5/13；不重写 Git 历史，作为审计证据保留 |
| 仅用于测试的假值 | 148 处测试夹具已改为 `TEST_ONLY_*` 显式假值；扫描器不跳过测试目录，但识别 TEST_ONLY/PLACEHOLDER 等假值 |
| 环境变量引用 | `process.env`/`__ENV`/`${VAR}`/`$VAR` 等不作为硬编码凭据；不误报；生产模板仍保持 `HSE_HAZARD_WRITE_ENABLED=false` |
| 飞书 base app_token 资源标识符 | `FS_APP_TOKEN` 作为资源标识符分类（非认证密钥），`FS_APP_SECRET` 仍必须经 secret 注入；文档/注释副本已脱敏，worker runtime var 保持不改生产部署配置 |
| 已实际轮换并验证失效的生产凭据 | **`NOT_EXECUTED_EXTERNAL_DEPENDENCY`**：本轮边界禁止修改生产密钥/账户/配置；rotatedCredentials=0，旧凭据失效验证未执行，凭据轮换门禁不得关闭 |

## 4. WP-C：PC / H5 / 微信小程序核心隐患业务回归

### 4.1 PC 端

在 R30 候选代码 + 隔离 Express（端口 5677）+ 隔离 PG `test_hse_r27_e2e_01` 上复跑 R28/R29 真实 HTTP 回归，未重复未受影响的全量测试：

| 回归 | 结果 | 证据 |
|---|---|---|
| PC 统一核心闭环 `scripts/r28/e2e-pc-unified.cjs` | exit 0；hazardId=4448；上报幂等、列表/详情/统计、指派、worker 整改 403、整改、复核关闭；workflow transitions 5 条、version=4、masterStatus=closed | `evidence/r30/pc-unified-e2e/r28-pc-unified-result.json` |
| PC 五项操作 `scripts/r29/e2e-pc-hazard-ops.cjs` | exit 0；hazardId=4449、attachmentId=10：普通编辑/受保护字段 400/worker 与跨属地 403/匿名 401/旧 PUT DELETE 410；新附件上传绑定 ACL 与软删除；旧附件 legacyId=2 只读可读、worker 403、删除 400；版本合并 `hazard_versions` 与 `r04_hazard_transition_audit`；高风险/超期/责任人提醒 PG 直查；隐患软删除保留物理行、二次删除 404、版本记录 delete | `evidence/r30/pc-hazard-ops/r29-pc-hazard-ops-result.json` |
| R27 新增移动只读路由 `scripts/r28/e2e-r27-new-routes.cjs` | exit 0；hazardId=4437；reporter/manager/reviewer/managerB 角色登录；`/api/mobile/v1/hazard/assignable`、`self-list`、`self/4437` 200；跨属地 managerB 403；匿名 401 | `evidence/r30/r27-new-routes/r28-r27-routes-result.json` |

### 4.2 H5 端

- 部署副本同步：`grid-mobile-cloudflare/tools/predeploy-guard.mjs` 33 通过 / 0 失败；frontend 到 `_pages_deploy` 19 文件逐字节一致，版本 `2026-12-25.r05`（`evidence/r30/logs/r30-h5-predeploy-guard.log`）。
- 浏览器真实业务 E2E：`scripts/r28/h5-browser-e2e.cjs`（Playwright，H5 端口 5690 → API 端口 5677），exit 0；hazardId=4451、attachmentId=11、hazardNo=PG-4451：登录、上传附件、上报、列表、详情、指派、整改、复核关闭、附件内容读取（SHA256 与上传一致）全部通过；附件匿名访问 401（`evidence/r30/h5-browser/r28-h5-browser-result.json`）。

### 4.3 微信小程序

- 先只读检查 `D:\WeChatProjects\miniprogram-1`（157 文件，旧版），与仓库 `miniprogram/`（166 文件、独有 9 文件、D 盘独有 0）对比；**未覆盖 D 盘项目、未从零重建**。
- 仓库 `utils/api.ts` 已存在 R27 compat 映射至 `/api/mobile/v1/hazard/*` 与 `/api/mobile/v1/attachments`；`v1PageAdapter.ts` 既有 48 项历史映射/类型问题按阻断等级分类，本轮只修复阻塞构建和核心业务路径的部分，不做无关大规模重构。
- 真实构建：微信开发者工具 CLI 已登录，`open` 项目成功；首次 `preview` 失败于 `api/r05BusinessWrite.ts` 与 `api/v1PageAdapter.ts` 的可选链语法兼容问题（`.?.`），已改为显式 `&&`/条件表达式且不改变语义；修复后仓库 `tsc --noEmit` exit 0（`evidence/r30/logs/r30-miniprogram-tsc-after.log`），`preview` exit 0，包大小 426.5 KB / 436772 Byte（`evidence/r30/logs/r30-wechat-preview.log`、`r30-wechat-preview-info.json`）。
- 首次失败日志已被随后成功 preview 日志覆盖；**真机扫码验证未执行**（无真机验证环境/扫码条件），列为 `EXTERNAL_TECHNICAL_DEPENDENCY`，不宣称真机通过。D 盘项目 `tsc` 仍仅有 typings 相关 1 个 TS2344（记录于 `evidence/r30/logs/r30-miniprogram-D-tsc-before.log`，未修改 D 盘项目）。

### 4.4 权限、附件、AI 边界

- 权限/属地隔离：匿名 401、普通员工/网格巡检 403、跨属地乡镇管理员 403、HSE 管理员 200 均在 PC/H5/主表 E2E 中实际验证。
- 附件：上传绑定 `biz_attachments`、内容 ACL、匿名 401/worker 与跨属地拒绝、软删除后 404 且物理行保留、旧附件只读兼容与禁止删除均已验证。
- AI 边界静态复核：`aiAnalysisTaskController.js`、`aiV2Controller.js` 将 `compliance_status`/`checked_by`/`checked_at`/`manual_remark` 作为双轨字段剥离；`standardEvaluationService.js` 保持 `compliance_status=pending`，仅人工确认后修改；`reportService.js` 只读 `compliance_status != 'pending'` 且不读取 `ai_verdict`；AI 仅输出建议/证据，不代替人工判定。

## 5. WP-D：CI、备份恢复与部署门禁

### 5.1 GitHub Actions / 私有仓库

- 六个 workflow 文件存在且 SHA256 与 R26 修复后值逐一一致（`evidence/r30/ci/r30-workflow-static-check.json`）：`ci-cd.yml` `2a7bdf...`、`ci-quality-gate.yml` `4cd925...`、`ci.yml` `19af5a...`、`deploy.yml` `d0ba72...`、`docker-build.yml` `1949ba...`、`security-scan.yml` `603958...`；`security-scan.yml` 及质量门禁调用 `security-scan.sh`/`test-security-scan.sh` 关系已核对。
- `gh` token scopes 为 `gist, read:org, repo`，缺 `workflow`；R30 实际尝试推送私有候选分支被拒（`refusing to allow an OAuth App to create or update workflow .github/workflows/ci-cd.yml without workflow scope`），远端分支仍不存在，日志 `evidence/r30/ci/r30-private-code-push-attempt.log`；未强推。
- Actions 真实成功运行与故意失败阻断运行**未执行**：外部依赖 `workflow` scope/计费条件未恢复，状态 `EXTERNAL_TECHNICAL_DEPENDENCY`，不伪造 CI 结果。
- 独立公开交付仓库已完成创建与推送（详见第 6 节），提供完整可审查快照与远端回读证据。

### 5.2 PostgreSQL 备份与独立恢复

- 从隔离库 `test_hse_r27_e2e_01` 生成独立备份 `evidence/r30/backup/r30-e2e.dump`：11,369,381 bytes，SHA256 `ca1d7b89b5b1f6c81789f0d7a01b7c1901c31a05fdca5c39ef40ad7e48158778`，`.sha256` 校验匹配。
- 在独立新库 `test_hse_r30_restore_01` 使用 `pg_restore --no-owner --no-privileges --exit-on-error` 恢复成功；`public` 表 389=389；核心表源/恢复完全一致（`allMatched:true`，`evidence/r30/backup/r30-restore-report.json`）：
  - `hazards`：127 行，MD5 `b91055658528f53b7d7db8ea00259d09`
  - `hazard_record`：9 行，MD5 `f77edd9bbc065c67ab9dd0664b17575c`
  - `r04_biz_hazard_workflow`：17 行，MD5 `f78475e6ccfcfe57861bee5c9523f191`
  - `r04_hazard_transition_audit`：58 行，MD5 `cf12edcdc992e8722de595ab19110357`
  - `biz_attachments`：11 行，MD5 `db6a470355caa1be982d31572a3c7e01`
- 备份 dump 按 R29 约定不放入公开仓库（含隔离测试账号口令哈希），公开仓库保留恢复报告、SHA256 与哈希说明。

### 5.3 部署脚本与环境模板

- `deploy/*.sh`、`deploy/scripts/*.sh`、`scripts/ci/security-scan.sh`、`scripts/ci/test-security-scan.sh` 均通过 `bash -n`；`scripts/deploy/*.cjs` 均通过 `node --check`（bad=0）；修复 `deploy/deploy.sh` 缺失 `echo` 的语法错误并移除默认 Grafana 凭据明文展示（`evidence/r30/logs/r30-deploy-bash-n.log`）。
- 生产模板 `.env.example`、`deploy/config/production.env.example`、`deploy/production-r07/env.production.template` 均保持 `HAZARD_MASTER_TABLE=hazards`、`HSE_HAZARD_WRITE_ENABLED=false`。
- 未执行生产部署、未操作 `safety_dashboard`、未执行正式迁移、未修改生产配置/密钥/账户；正式迁移仍需先提交迁移方案、DDL、备份与回滚策略并获项目所有者明确授权。

## 6. 独立公开交付仓库与回读验证

- 仓库：`https://github.com/ljt8825-hash/HSE-R30-production-delivery-public`（public，默认分支 `main`）；最终远端 HEAD/Tree 以该仓库 `git ls-remote`、远端回读回执 `evidence/r30/release/r30-public-remote-verification-final.json` 与 `release/HSE-R30-REMOTE-VERIFICATION.json` 为准。
- 内容：以 R30 代码 HEAD `f06df07c9b6e2762665f9cf76350ea3ffea42c64` 为基线的应用源码完整快照（`server/`、`安全看板vben/`、`grid-mobile-cloudflare/`、`miniprogram/`、`scripts/`、`sql/`、`deploy/`、`tools/`、`performance/`、`security/` 及根配置/启动脚本）；`ci-workflows-reference/.github/` 为 `.github` 内容参考副本（避免缺少 `workflow` scope 无法推送原生 `.github/workflows` 路径）；`reports/`、`release/`、`patches/`、`evidence/r30/`（及引用 R29 基线复核/凭据审计证据）。
- 源码一致性校验：使用远端克隆逐文件比对候选源码 Blob SHA（Git blob SHA-1）、文件大小、SHA256，并逐文件比对公开快照全部交付文件与 SHA256SUMS。最终结果（`evidence/r30/release/r30-public-remote-verification-final.json`）：候选应用源码 **5840/5840 全部匹配**（sourceMismatches=0）；公开快照文件 **5928/5928 与远端一致**（allPublicFilesMatchedRemote=true，extraRemote=0）；SHA256SUMS **5927/5927 行校验通过**（sha256SumsBad=0；SHA256SUMS 文件自身不计入行数，5928 = 5927 个被校验文件 + SHA256SUMS 文件本身）。结果同时记录于公开仓库 `release/HSE-R30-REMOTE-VERIFICATION.json`。【R31 校准：本报告原记载的 5925/5925 为过期统计值，已按 R30 最终远端回读 JSON 修正为 5928 文件 / 5927 行。】
- 公开仓库自身执行同等范围凭据扫描：`evidence/r30/release/r30-public-final-scan.json`，0 findings，exit 0。
- `release/HSE-R30-MANIFEST.json`、`release/HSE-R30-SHA256SUMS.txt`、`README.md` 说明坐标、状态、边界与不公开备份 dump 的原因；补丁 `patches/R30-CODE-vs-R29.diff` 相对 R29 基线生成（仅审查用途，不保证直接 `git apply`）。
- 公开快照提交过程中发现 Windows 换行自动转换导致 1 个候选源文件与 38 个证据/清单文件字节变化，已在公开仓库追加修正提交（`core.autocrlf=false`）并重新远端回读验证全部通过；未重写私有仓库历史、未强推。

## 7. 仍未完成的技术依赖与未关闭项

| 项 | 状态 | 说明 |
|---|---|---|
| 生产凭据实际轮换与旧凭据失效验证 | `NOT_EXECUTED_EXTERNAL_DEPENDENCY` | 边界禁止本轮操作生产密钥/账户/配置；当前树有效硬编码凭据为 0，但历史暴露凭据轮换必须由项目所有者执行并验证旧凭据失效后方可关闭门禁 |
| 私有仓库候选分支推送 | `EXTERNAL_TECHNICAL_DEPENDENCY` | OAuth token 缺 `workflow` scope；已用公开交付仓库提供可读源码与证据，未伪造私有推送成功 |
| Actions 真实成功 + 故意失败阻断 run | `EXTERNAL_TECHNICAL_DEPENDENCY` | workflow scope/计费条件未恢复；仅完成六个 workflow 静态哈希与调用关系核对 |
| 微信真机扫码验证 | `EXTERNAL_TECHNICAL_DEPENDENCY` | 微信开发者工具 `preview` 成功（426.5 KB）；真机扫码未执行，不宣称真机通过；首次失败日志已披露被成功日志覆盖 |
| 微信 `v1PageAdapter.ts` 48 项历史映射/类型问题 | `PASS_WITH_GAPS` / 技术债 | 仅修复阻塞构建与核心业务路径部分；仓库 `tsc --noEmit` 0 错误，其余历史映射问题未扩大重构 |
| `scripts/r05/test-r05-wpc-db-safety.cjs` | 未执行（依赖缺失） | 工作树缺 `server/node_modules/pg`，未改依赖；不将失败日志当作通过证据 |
| 正式生产迁移/部署 | `NOT_READY` / 待所有者授权 | 未操作 `safety_dashboard`、未部署生产；迁移方案、DDL、备份与回滚需另行审批 |

## 8. 最终状态

**`PASS_WITH_GAPS`**：R30 核心主表锁定、全仓库凭据扫描治理、三端核心业务回归、PG 断库 fail-closed、备份独立恢复、部署静态门禁与公开源码交付已完成；生产凭据轮换、私有分支推送/Actions 真实运行、微信真机验证等仍为外部技术依赖，生产准入保持 **`NOT_READY`**，等待 ChatGPT 独立源码审核。不得由 MainAgent 自行宣布生产 READY。