# HSE-FIX07-SECURITY-FIX02 — JSON 及带引号敏感属性扫描闭环证据包

## 1. 范围与固定基线
- 仓库：`ljt8825-hash/HSE`
- 代码基线 Commit：`532f8ae43379481d3922f254c93a61e8a6f8b6de`
- 代码基线 Tree：`f5e032234975401bcacbc5bd38b8061c2603d8d5`
- 代码基线分支：`integration/hse-fix07-security-fix01`
- 新代码分支：`integration/hse-fix07-security-fix02`
- 新文档分支：`docs/hse-fix07-security-fix02`
- 本轮仅修复 JSON/JavaScript 带引号敏感属性被词法 mask 跳过的扫描绕过，并复核 findings 脱敏与报告字段；未修改业务模块、Vben、小程序、部署脚本或生产配置。

## 2. 远端代码提交
- Remote Commit：`e912b04bcc5e2feb767af83577d74eeb3f6f979d`
- Remote Tree：`24690aa7f48caaaeceebdd52dea24482f71c2c00`
- Remote Parent：`532f8ae43379481d3922f254c93a61e8a6f8b6de`
- Remote Parent Tree：`f5e032234975401bcacbc5bd38b8061c2603d8d5`
- 本地同树 Commit：`541b79197f7231414fac35b9912f5ed94093c964`（Parent `532f8ae43379481d3922f254c93a61e8a6f8b6de`）
- 修改文件数：3
- 修改文件：`deploy/fix07/release-tree-security.cjs`（修改）、`deploy/fix07/test-release-scanner-fix02.sh`（新增）、`deploy/fix07/run-fix02-regression.sh`（新增）

## 2.1 远端文档提交
- Docs Branch：`docs/hse-fix07-security-fix02`
- Docs Remote Commit：`fd0a92cc06b41d58fd71ae97220c6d6ef18bb58f`
- Docs Remote Tree：`a26b0667e3fef9dde313a34aae809ed9b024c779`
- Docs Remote Parent：`532f8ae43379481d3922f254c93a61e8a6f8b6de`
- 文档文件数：21（顶层说明/报告 + REPORTS/，不含原始 evidence/）
- 文档分支远端回读：`evidence/docs-branch-remote-fix02.json`

## 3. 漏洞根因与修复
### 3.1 根因
- 原扫描器中 `SECRET_ASSIGN_RE` 允许带引号的敏感属性名，但 `buildLexicalMask` 将单引号/双引号字符串区域（包括 JSON/JavaScript 对象属性名的引号与键字符）全部标记为 mask=1。
- 扫描命中后直接执行 `if (lexicalMask[am.index] === 1) continue;`，导致 `{"client_secret":"..."}`、`'client_secret': '...'` 等带引号敏感属性被当作普通字符串内容静默跳过；同时多行 JSON 的冒号后换行值也可能被截断为空而漏报。
- 修复前基线实测（41 项测试）：仅 15 项 allow 用例通过，26 项 reject 用例全部失败（25 项带引号属性绕过 + 1 项内容规则 findings 泄露完整 AWS Key 样例）；基线退出码 1，日志见 `evidence/baseline-before-fix/`。

### 3.2 修复（deploy/fix07/release-tree-security.cjs）
- 词法状态从单一 mask 扩展为 `{mask, tokenKind}`：区分代码(0)、注释(1)、字符串/模板内容(2)、单/双引号字符串起始引号(3)、结束引号(4)、模板起始(5)。
- 未加引号赋值继续用 `SECRET_ASSIGN_RE` + mask 跳过注释/普通字符串内部，保持原有表达式分析行为；不再把引号作为可选分隔符，避免与属性解析冲突。
- 新增 `QUOTED_PROPERTY_RE` 扫描带引号字符串后跟冒号的结构：仅当起始引号为 tokenKind=3、向前跳过空白/注释后紧邻 `{` 或 `,`（真正对象属性上下文），才按敏感属性处理；从而排除注释、普通字符串、三目运算 `cond ? "client_secret" : x`、`switch case "client_secret":` 等误报。
- `decodeQuotedPropertyName` 安全解析属性名转义（含 JSON `\uXXXX` / `\xXX` 与引号/反斜杠转义），解码后大小写不敏感匹配敏感键白名单；无法可靠解码不视为可放行属性。
- 对带引号属性值复用同一 `extractRhs` + `analyzeSecretAssignment` 严格分析（字面量、拼接、模板硬编码、字面量与函数调用混合、对象属性字面量均拒绝；占位符、`process.env.*`、`resolveSecret()`、安全包装/模板表达式保持放行）；冒号后换行缩进值先跳过前导空白再分析；无/空白/占位值安全。
- 修复过程中保留并修复一处真实回归：初版放宽未加引号赋值冒号后换行，导致 env 模板空值 `DB_PASSWORD=` 误读下一行；最终未加引号路径恢复原换行边界，带引号属性单独处理换行，真实候选源扫描恢复 0 findings（`evidence/dev/real-candidate-scan-dev.log` 保留首轮误报记录）。
- findings 与报告：内容规则和赋值规则均改为脱敏预览 `前缀(<=4字符)+***+(len=N)`，不输出完整秘密；每条 finding 保留文件 `path`、`rule`、`severity=REJECT`、拒绝原因 `detail`；报告包含 `filesTotalCount`、`filesScannedCount`、`totalBytesScanned`、`unscannedFilesCount`、`unscannedFiles`、`rejectionReasons`，`passed` 要求 findings 为空且 unscanned 为 0。`scannerVersion` 更新为 `fix02-json-quoted-property.v1`。
- 未引入任何第三方依赖，仍仅使用 Node.js 内置 `fs`/`path`。

## 4. 测试与回归结果（隔离 WSL2 hse-fix07 ext4 工具副本）
| 项目 | 结果 | 原始日志/报告 |
| --- | --- | --- |
| FIX02 JSON/带引号属性测试（修复前基线） | FAIL：pass=15 fail=26，exit=1 | `evidence/baseline-before-fix/json-property-test-final-baseline.log`、`REPORTS/baseline-before-fix-41-case-report.json` |
| FIX02 JSON/带引号属性测试（修复后） | **PASS：41/41**（26 reject + 15 allow，0 unscanned，所有 finding 含文件/规则/原因且无完整秘密） | `evidence/regression-final/fix02-json-property-41.log`、`REPORTS/json-property-test-report.json` |
| FIX01 原 34 项扫描器测试 | **PASS：34/34**，`SCANNER_TEST_PASS` | `evidence/regression-final/fix02-fix01-scanner-34.log`、`REPORTS/fix01-scanner-34-report.json` |
| FIX07 原 40 项安全攻击测试 | **PASS：40/40**，`FIX07_SECURITY_TEST_PASS` | `evidence/regression-final/fix02-old40-security.log`、`REPORTS/old-40-security-tests.log` |
| FIX01 57 项路径与凭据安全测试 | **PASS：57/57**，`PATH_SECURITY_TEST_PASS` | `evidence/regression-final/fix02-path-security-57.log`、`REPORTS/path-security-summary.json` |
| FIX07 模板 44 项校验 | **PASS：44/44**，`passed:true` | `evidence/regression-final/fix02-validate44.log`、`REPORTS/validate-deploy-templates-44.log` |
| 权限矩阵测试 | **PASS**，`PERMISSION_TEST_PASS` | `evidence/regression-final/fix02-permission-matrix.log`、`REPORTS/permission-matrix.log` |
| 真实候选源完整扫描 | **PASS：1754/1754 文件，26,920,346 字节，0 unscanned，0 findings** | `evidence/regression-final/real-candidate-scan.json`、`REPORTS/real-candidate-scan.json` |
| 最小隔离部署冒烟 | **PASS，exit=0**：发布 `fix07sec02-smoke-20270102`，健康+管理员 JWT DB 就绪通过 | `evidence/smoke/smoke-deploy-final.log`、`.exitcode` |
| 最小隔离回滚冒烟 | **PASS，exit=0**：回滚至 `fix07sec01-smoke-20270102`，健康+DB 就绪通过 | `evidence/smoke/smoke-rollback-final.log`、`.exitcode` |

### 4.1 首轮/中间失败记录（均已保留，未删除）
- `evidence/baseline-before-fix/json-property-test-attempt1.log`（首轮 37 项：pass=12 fail=25，exit 文件内容 1）。
- `evidence/baseline-before-fix/json-property-test-final-baseline.log`（最终 41 项基线复现：pass=15 fail=26，exit=1，含内容规则泄露完整 AWS Key 样例失败）。
- `evidence/dev/json-property-test-dev1.log` 至 `dev4.log` 及 exitcode（修复开发迭代：dev1 37/37、dev2 39/39、dev3 39/39、dev4 41/41 均通过；开发期间真实候选源首轮误报见下）。
- `evidence/dev/real-candidate-scan-dev.log` / `.exitcode` / `real-candidate-scan-dev.json`（初版未加引号赋值跨行导致 `deploy/fix07/env.production.example` 空值 `DB_PASSWORD=` 误报 1 条，exit=1；已修复并在 dev3/最终回归确认 0 findings）。
- `evidence/smoke/` 仅记录成功部署/回滚最终日志；本轮部署/回滚首次执行即通过，无失败重试日志。

## 5. 实际命令与退出码（摘要）
所有命令在隔离 WSL2 `hse-fix07` 上执行，避免 PowerShell 变量展开通过 `/mnt/f/hse-preproduction-fix07/tools/run-and-record.sh` 记录原始日志与退出码；工具副本位于 `/opt/hse-fix07-security-fix02-tools/deploy/fix07`（root:root）。
- 最终回归：`bash /opt/hse-fix07-security-fix02-tools/deploy/fix07/run-fix02-regression.sh`，退出码 0；各步骤日志与 exitcode 位于 `evidence/regression-final/`，汇总 `regression-summary.tsv`。
- 最小部署：`env HSE_APPLY=YES HSE_RELEASE_ID=fix07sec02-smoke-20270102 HSE_RELEASE_SRC=/opt/hse-fix07-release-src HSE_ENV_FILE=/etc/hse-production.env HSE_READINESS_TOKEN_FILE=/root/hse-fix07-readiness.token HSE_SECURITY_REPORT_DIR=/root/fix02-evidence/smoke/deploy-security-reports bash /opt/hse-fix07-security-fix02-tools/deploy/fix07/deploy-production.sh`，退出码 0（`evidence/smoke/smoke-deploy-final.exitcode`）。部署日志未输出 token/JWT/密码/环境变量完整值。
- 最小回滚：`env HSE_APPLY_ROLLBACK=YES HSE_READINESS_TOKEN_FILE=/root/hse-fix07-readiness.token HSE_NODE_BIN=/opt/hse-node22/current/bin/node bash /opt/hse-fix07-security-fix02-tools/deploy/fix07/rollback-production.sh`，退出码 0（`evidence/smoke/smoke-rollback-final.exitcode`）。
- 基线失败复现：`env HSE_FIX02_TEST_REPORT_DIR=/root/fix02-evidence/baseline-before-fix/scanner-before-final HSE_NODE_BIN=/opt/hse-node22/current/bin/node bash /opt/hse-fix07-security-fix02-baseline-tools/deploy/fix07/test-release-scanner-fix02.sh`，退出码 1。

## 6. 证据目录
- `REPORTS/`：最终 JSON 属性测试报告与日志、修复前基线报告与日志、真实候选源扫描（最终与首轮误报）、FIX01 34 项报告、路径安全摘要、44/40/权限矩阵日志。
- `evidence/regression-final/`：最终回归全部原始日志、退出码、逐用例扫描 JSON/报告（JSON 属性 41 例、FIX01 扫描器 34 例、路径 57 例）与真实候选源扫描 JSON。
- `evidence/baseline-before-fix/`：修复前基线首轮与最终失败日志、退出码、汇总报告。
- `evidence/dev/`：修复迭代日志、退出码、首轮真实候选源误报 JSON。
- `evidence/smoke/`：隔离部署/回滚日志与退出码、部署安全报告。
- `FIX02-JSON-VULNERABILITY-BEFORE-AFTER.md`：JSON 漏洞复现与修复前后逐项对比。
- `FIX02-SOURCE-CHANGES.patch` / `-STAT.txt` / `FIX02-CHANGED-FILES.txt`：代码差异证据。
- `SHA256SUMS`、`FILE_SIZES`：包内文件校验清单（不含 SHA256SUMS/FILE_SIZES/REMOTE_VERIFY.json 与顶层 ZIP）。
- `REMOTE_VERIFY.json`：公开证据仓库上传后逐文件回读核验结果（单独提交并回读自引用文件）。

## 7. 生产安全边界
未连接生产 PostgreSQL 执行写入或 DDL；未部署、重启或切换生产服务；未修改生产 Nginx、TLS、systemd、环境变量、密钥和权限；未修改旧 H5 或 Cloudflare Worker；未合并 main；未覆盖 D 盘小程序；未删除历史 Git 仓库、worktree 或证据。最终状态：**COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE**，不宣布生产 READY。
