# HSE-R32 统一最终报告

- 最终状态：`PASS_WITH_GAPS`
- 生产准入：`NOT_READY`
- 审核状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`
- 说明：本报告不宣布生产 READY；生产凭据轮换、GitHub Actions 真实运行、小程序真机验证与正式生产迁移仍为真实缺口。

## 1. 基线、候选与保护边界

| 项 | 值 |
|---|---|
| R31 代码基线 | 分支 `integration/hse-r31-production-candidate`，HEAD `9e3da6e02e473542564f390ad0f9522f74310c27`，Tree `6f46a61181353029f74e1ce02596407449a645b1` |
| R32 代码候选 | 分支 `integration/hse-r32-production-candidate`，HEAD `7e543f9cb8865d6759f5d93acb6c2a8db271580a`，Tree `ce18cb5c673d0b729ad293e90de70d0a2fb11376`，Parent `9e3da6e02e473542564f390ad0f9522f74310c27` |
| R31 文档基线 | 分支 `docs/hse-r31-closure`，HEAD `2291f780b21d36802906b131219a61e109b74b6b` |
| R32 文档证据 | 分支 `docs/hse-r32-closure`（远端坐标以该分支远端 HEAD 与 `evidence/r32/ci/` 推送日志为准） |
| 代码差异 | 相对 R31：9 files changed，155 insertions(+)，81 deletions(-) |
| 工作树 | R32 代码与文档工作树干净；未修改 main、未触碰 PR #7、未强推、未重写历史 |

边界遵守：未部署生产、未操作生产数据库 `safety_dashboard`、未执行正式迁移、未修改生产密钥/账号/配置、未新增依赖、未修改 Vben 核心与登录/JWT 架构、未删除或修改六个既有 workflow。

## 2. WP-A 扫描器剩余漏报封闭

修改文件：`scripts/ci/secret-scan.mjs`、`scripts/ci/test-security-scan.sh`。

- 删除 `isPlaceholder()` 中对 `UPPER_CASE_WITH_UNDERSCORES` 的整类豁免；引号包裹的大写下划线格式密钥字面量（API_KEY / DB_PASSWORD / JWT_SECRET 后接非占位大写下划线值）一律进入扫描。
- 环境变量引用只在整值确实为变量引用语法时放行：`${VAR}`、`${VAR:-}`/`${VAR:?}` 等空默认参数展开、`$VAR`、`%VAR%`、`process.env.X`/`config.X` 等明确表达式；不重新增加宽泛占位符豁免。
- 保持注释、Markdown、YAML、Shell、JSON、测试目录与配置模板的全量文本覆盖，报告仅输出脱敏预览。
- 新增 R32 正向测试：大写下划线引号字面量（API_KEY / DB_PASSWORD / JWT_SECRET）、YAML 带引号大写下划线密钥、Markdown 代码块密钥、注释中的大写下划线密钥；均检出且明文不回显。
- 新增 R32 反向测试：`process.env.DB_PASSWORD`、`${DB_PASSWORD}`、`$DB_PASSWORD`、未加引号的源码局部变量引用（password 指向局部变量、对象字段 password 指向 reqValue 变量）、`TEST_ONLY`/`CHANGE_ME`/`REDACTED`/`PLACEHOLDER`、普通字段名；均不误报。
- 扫描器全量测试：**110 / 110 通过，0 失败**，日志 `evidence/r32/logs/r32-secret-scan-tests.log`。
- 修复后当前候选工作树全量扫描：**0 findings，exit 0，7048 文件，72,538,539 bytes**，结果 `evidence/r32/credentials/r32-candidate-scan.json`（扫描对象 `worktrees/r32-mainline`）。
- 漏报封闭后暴露并修复的真实问题（未通过豁免掩盖）：
  - `docker-entrypoint.sh`：移除 `${DB_PASSWORD:-postgres}` 硬编码默认口令回退，改为启动时 `DB_PASSWORD` 未设置即 fail-closed 退出，`PGPASSWORD` 仅使用环境变量 `$DB_PASSWORD`。
  - 测试夹具中的大写下划线假令牌（`scripts/r03/...`、`scripts/r04/...`、`grid-mobile-cloudflare/worker/test/...`）显式改为 `TEST_ONLY_*` 假值；`e2e-account.mjs` 环境变量名拼接调整，不改变语义。
  - `scripts/init-db.sh` 的 `${DB_PASSWORD:-}` 为空默认参数展开，按严格语法识别为环境变量引用，无硬编码口令。
- R32 候选全量扫描与公开交付最终远端扫描均重新执行；R31 的 0 findings 结果不作为 R32 通过证据。

## 3. WP-B 唯一主表与业务主线复核

- `server/services/bizWriteService.js` 保持 `HAZARD_ALLOWED_MASTER_TABLES = Object.freeze(['hazards'])`，`raw !== 'hazards'` 即 fail-closed；`hazard_record` 不在白名单内。
- 三个环境模板（`.env.example`、`deploy/config/production.env.example`、`deploy/production-r07/env.production.template`）均保持 `HAZARD_MASTER_TABLE=hazards`、`HSE_HAZARD_WRITE_ENABLED=false`。
- 本轮未修改统一隐患业务服务、PG 事务/审计、附件、版本、提醒、前端或 H5 写入逻辑；PG 故障 fail-closed、无飞书写入回退、无前端假成功、AI 仅建议且人工 `compliance_status` 为最终结论均保持 R30/R31 状态。
- `server/scripts/verify-w5-runtime.js` 仅更新注释：彻底删除旧默认密钥说明，明确必须由 `D_LINE_JWT_SECRET` 注入且缺失时退出码 2；代码仍从 `process.env.D_LINE_JWT_SECRET` 读取，无硬编码默认密钥，仅允许 `safety_dashboard_closure_*` 或 `test_*` 测试库。
- 真实执行验证：缺少 `D_LINE_JWT_SECRET` 时 exit 2；设置 `DB_NAME=safety_dashboard` 时 exit 2 拒绝非测试库；所有修改脚本 `node --check` 与 `bash -n` 通过。日志 `evidence/r32/logs/r32-syntax-and-w5-runtime.log`，复核记录 `evidence/r32/wp-b/r32-wpb-master-table-and-w5-recheck.json`。
- 未重复 R30/R31 已通过且未受本轮改动影响的完整 E2E 与 47 项定向 Jest；本轮唯一非测试运行时改动是 `docker-entrypoint.sh` 移除默认口令回退（更严格 fail-closed，不改变业务数据路径）。

## 4. WP-C 生产凭据与历史风险

- 当前候选树与公开交付最终远端快照扫描结果：见第 6 节与 `release/HSE-R32-REMOTE-VERIFICATION.json` 的 `publicCredentialScan`。
- Git 历史保留、未重写；历史类别（管理员默认口令、数据库口令字面量、云/通用密钥字面量、供应商令牌/私钥特征）沿用 R29 盘点证据，当前树字面量已脱敏或改为显式 `TEST_ONLY_*`。
- 生产 PostgreSQL、管理员账号、JWT、Worker、飞书、WPS、COS、微信等凭据**未实际轮换**：`status = NOT_EXECUTED_EXTERNAL_DEPENDENCY`，`rotatedCredentials = 0`，旧凭据失效验证=false、新凭据可用验证=false。未擅自操作生产密钥、账号或配置；轮换顺序、验证判据与回滚预案见 `reports/HSE-R32-PRODUCTION-READINESS-AND-CREDENTIAL-ROTATION.md`。

## 5. WP-D 证据统计与一致性校准

### 5.1 测试数 88 / 90 不一致

- R31 真实日志 `evidence/r31/logs/r31-secret-scan-tests.log` 为 `tests: 90, passed: 90, failed: 0`。
- R31 的 `r31-credential-classification.json` 记录 `testsPassed=88` 是过期手工值，与日志不符。R32 不修改 R31 历史文件，而是在 `evidence/r32/credentials/r32-credential-classification.json` 中校准为 90，并记录 R32 实际 110/110；R32 最终报告只引用 110/110 作为当前测试结论。

### 5.2 R31 三份公开扫描记录差异

R31 三份数字来自不同扫描对象/阶段，不能混用或强行改成同一数字：

| 记录 | 扫描对象与阶段 | 文件数 | 字节数 | findings |
|---|---|---|---|---|
| `evidence/r31/credentials/r31-public-scan.json` | R31 构建阶段本地公开 staging 目录（最终快照重建前） | 4448 | 36,808,810 | 0 |
| `evidence/r31/credentials/r31-public-remote-scan.json` | R31 推送后远端克隆（加入验证记录之前，仅提交快照） | 4447 | 36,804,207 | 0 |
| R31 `release/HSE-R31-REMOTE-VERIFICATION.json` 内 `publicCredentialScan` | 同上：远端克隆最终快照扫描的聚合记录 | 4447 | 36,804,207 | 0 |

- R31 `r31-credential-classification.json` 的 `publicDeliveryScan` 写入 4447 / 36,813,333，与上述扫描 JSON 均不一致，属于未绑定具体扫描报告的过期转录值；R32 不再沿用该字段，分类结果改为逐项引用带 `scope`、`generatedAt` 与退出码的扫描报告。
- R32 重新用 R31 扫描器复扫 R31 已提交本地快照（不含验证记录）：4447 / 36,804,207，与 R31 远端克隆扫描一致；包含 R31 推送后验证记录的克隆复扫为 4448 / 36,806,092。这证明 4448 vs 4447 的差异是扫描阶段/后置验证记录造成的对象状态差异，不是同一对象被修改数字。
- 三份持久化记录明细：`evidence/r32/credentials/r32-r31-evidence-reconciliation.json`。

### 5.3 R32 唯一权威公开扫描结论

R32 的公开交付扫描结论**只引用** `release/HSE-R32-REMOTE-VERIFICATION.json` 中的 `publicCredentialScan`，该记录绑定：

- 扫描对象：R32 公开仓库最终远端提交克隆（`scope.workspace`）；
- 时间：`generatedAt`；
- 文件数 / 字节数：`scope.filesScanned` / `scope.bytesScanned`；
- 退出码与结果：`exitCode=0`、`findings=0`；
- 结果文件：`evidence/r32/credentials/r32-public-remote-scan.json`。

R32 本地快照构建阶段扫描另存为 `evidence/r32/credentials/r32-public-local-scan.json`，仅作为构建阶段记录，不替代最终远端扫描结论。扫描器、源文件、ZIP、SHA256SUMS 均不再变化后再执行最终远端扫描。

### 5.4 私有代码分支未推送与公开交付

- R31/R32 私有代码分支向 GitHub 私有仓库推送受 OAuth 缺失 `workflow` scope 阻断；按本轮要求不重复无效推送，不修改/删除六个 workflow，不强推、不伪造推送成功。证据：`evidence/r31/ci/r31-private-code-push-attempt.log`、`evidence/r32/ci/r32-private-scope-check.log`。
- 独立公开交付仓库提供完整可审查源码快照，按目录结构上传解压后的 ZIP 交付包，同时上传原始 ZIP 与 SHA256 清单；逐文件核对候选源码 Blob SHA/大小/SHA256、公开文件、ZIP 解压文件与远端大小/SHA256。
- 公开仓库地址、分支、HEAD、Tree、文件数、匹配数、不匹配数、ZIP 信息与远端回读记录见 `release/HSE-R32-REMOTE-VERIFICATION.json`、`release/HSE-R32-MANIFEST.json` 与 `evidence/r32/release/r32-public-remote-final-readback.json`。公开快照逐文件验证通过不表示私有候选提交已被 ChatGPT 独立验证。

## 6. R32 公开交付最终结果引用

- 最终远端扫描：`release/HSE-R32-REMOTE-VERIFICATION.json > publicCredentialScan`（唯一权威，含 `findings`、`textFiles`、`bytes`、`exitCode`）。
- 逐文件核验：`release/HSE-R32-REMOTE-VERIFICATION.json > candidateSourceFileCount / publicLocalFileCount / publicRemoteFileCount / sourceAllMatched / allPublicFilesMatchedRemote / sha256Sums / zipPackage`。
- 验证记录自排除规则：`release/HSE-R32-REMOTE-VERIFICATION.json` 本身是推送后文件，排除在 `HSE-R32-SHA256SUMS.txt` 与 ZIP 内容校验之外；其记录的 `remoteHead/Tree` 是加入该验证记录前的快照提交，加入后的最终 HEAD/Tree 见 `evidence/r32/release/r32-public-remote-final-readback.json`。
- 推送后追加验证记录提交不会改变已校验快照文件内容；最终远端 HEAD/Tree 以 API 回读与 `git ls-tree` 为准。

## 7. 结束条件逐项结论

| 结束条件 | 结论 | 依据 |
|---|---|---|
| 扫描器剩余漏报是否封闭 | 是 | 大写下划线豁免已删除；110/110 正反向测试；候选全量 0 findings |
| 测试是否全部通过 | 是（本轮扫描器测试 110/110；语法/安全退出检查通过；未重复未受影响 E2E） | `evidence/r32/logs/` |
| 候选与公开交付扫描是否一致且可复核 | 是 | 候选 0 findings；公开最终远端 0 findings（唯一权威 JSON）；扫描阶段差异已解释 |
| 唯一主表是否保持 | 是 | `public.hazards` 唯一白名单，`hazard_record` 未纳入，模板关闭生产写入 |
| 是否存在新增业务运行时风险 | 否（除更严格的启动凭据 fail-closed） | 运行时仅改 `docker-entrypoint.sh` 移除默认口令回退；无业务服务/前端改动 |
| 公开交付是否逐文件核验 | 是 | `release/HSE-R32-REMOTE-VERIFICATION.json` 逐文件 Blob SHA/大小/SHA256 与 ZIP 解压核对 |
| 生产凭据是否实际轮换 | 否 | `NOT_EXECUTED_EXTERNAL_DEPENDENCY`，rotatedCredentials=0 |
| GitHub Actions 是否真实成功并验证故意失败阻断 | 否 | `EXTERNAL_TECHNICAL_DEPENDENCY`，workflow scope/计费条件未恢复；未伪造 |
| 小程序是否完成真机验证 | 否 | 开发者工具预览为既有 R30 证据；真机受登录/设备环境阻断，未伪造 |
| 正式 PG schema/迁移、生产 ACL、部署和回滚是否完成 | 否 | 仅隔离环境与预案；生产准入保持 `NOT_READY` |

## 8. 最终结论

R32 已封闭扫描器大写下划线字面量漏报，真实修复测试夹具与启动脚本默认口令回退，校准测试数和 R31 扫描阶段统计口径，并形成唯一 R32 代码候选、文档证据分支与独立公开交付快照。生产凭据未实际轮换、Actions 真实运行与小程序真机验证仍受外部条件阻断，生产状态保持 **`NOT_READY`**。本轮回执状态：**`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**。