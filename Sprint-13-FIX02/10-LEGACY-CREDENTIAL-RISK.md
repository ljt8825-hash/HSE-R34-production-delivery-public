# 10-LEGACY-CREDENTIAL-RISK — WP-F 公开证据历史凭据风险（授权范围外）

状态：**未改写这些文件的历史、未强制推送、未扩大此前历史清理授权**。此前已授权的 `SPRINT10-FIX03` 历史清理结果保持原状。

## 1. 精确定位（不输出任何秘密值）

对当前公开仓库 `main@37b8cce5c2097aaad7f42da02b7a53adfa3856bf` 六个指定路径只读抓取并脱敏扫描；结果文件 `evidence/legacy-paths-redacted.json`（行内所有引号字面量均替换为长度+截断 SHA256，不含原值）。所有命中为**旧隔离测试账号/口令及测试环境信息**，不是生产凭据：

| # | 文件路径 | 命中位置（行） | 类型 | 真实可用性判断 | 首次进入历史的提交 |
| --- | --- | --- | --- | --- | --- |
| 1 | `SPRINT10-FIX01/evidence/browser/browser-login-test.cjs` | 11 | 硬编码登录口令/账号 | 曾是 FIX01 隔离测试可用凭据；此前 FIX03 已在隔离环境轮换，隔离旧口令 bcrypt 已失效 | `b7d21d2d98709cfd4cd53f1f89d968c3c0c07a12`（2026-12-29） |
| 2 | `SPRINT10-FIX01/evidence/browser/browser-manager-test.cjs` | 25 | manager 账号+口令登录参数 | 隔离测试夹具；不能证明生产/其他环境未复用 | 同上 |
| 3 | `SPRINT10-FIX01/evidence/browser/browser-routes-test.cjs` | 24 | admin 账号+口令登录参数 | 同上 | 同上 |
| 4 | `SPRINT10-FIX02/PC-BROWSER-E2E-REPORT.md` | 24（同段上下文） | 报告明文列出 admin/manager 测试登录账号与口令 | 文档披露，同旧测试口令 | `76f83e47221d14a6e1d9ecd54d589c3b70c6335b`（2026-12-29） |
| 5 | `SPRINT10-FIX02/evidence/browser-e2e.cjs` | 72、232（243 为包含判断） | 两处 `login(page, 账号, 口令)` 硬编码；243 行断言响应不含口令值 | 隔离测试脚本中的真实可用夹具值（公开）；生产复用未知 | 同上 |
| 6 | `Sprint-12/HSE-SPRINT12-PRODUCTION-CANDIDATE/SPRINT12-PC-FINAL-E2E.md` | 24、86、114、150、174、190、191、195、204、213、237、269、279 等 | 报告正文披露测试账号/口令；191、279 明确包含旧 8 位常见测试口令及 manager 重置说明 | 历史测试凭据明文；属真实曾用可猜测/可用测试口令 | `e5e3117f84925855206410c8afe673d4afdea7f4`（2026-12-29） |

### 额外重复暴露路径（同 blob，提示但不属于用户列出的 6 个）

GitHub tree 显示 FIX01 同内容还复制在以下 3 个路径，blob 与表中 1–3 完全相同：
- `SPRINT10-FIX01/evidence/logs/browser-login-test.cjs`
- `SPRINT10-FIX01/evidence/logs/browser-manager-test.cjs`
- `SPRINT10-FIX01/evidence/logs/browser-routes-test.cjs`

如后续授权清理，应一并覆盖这些路径及对应 `.log` 的上下文检查。历史提交清单见 `evidence/legacy-path-commit-history.json`。

## 2. 风险判断

- **真实可用性**：这些是 FIX01/FIX02 隔离环境测试账号和口令，曾实际用于浏览器 E2E；不是示例占位符。此前 FIX03 历史清理只报告隔离环境已轮换、隔离旧口令 bcrypt 失效；**不等于生产或其他环境安全**。
- **生产复用未证明**：本轮未访问生产/其他环境，按潜在泄露处理；需 DBA/运维提供生产用户表/环境配置中不存在旧测试账号与旧口令、或已完成撤销/轮换的只读核验结论（不输出秘密）。
- **Git 历史可达**：这些文件仍在当前 `main` 公开树；对应首次提交及后续历史仍可访问。仅新增脱敏提交不能清除历史泄露；GitHub 缓存/旧提交精确 SHA 访问仍可能存在。
- 公开仓库之外的其他克隆、fork、镜像、搜索引擎缓存无法由仓库所有者直接清除，不得宣称全球副本已删除。

## 3. 脱敏补丁方案（本轮不执行）

已提供**本地生成式**补丁脚本：`tools/generate-legacy-redaction-patch.cjs`。它不含任何口令字面量，读取 6 个文件后将登录参数/报告凭据替换为运行时环境变量名或 `<TEST_CREDENTIAL_REDACTED>`，并在本地生成 `git diff`。**生成的 .patch 的删除行可能包含原始值，必须保存在私有位置，禁止上传公开仓库；本轮未运行生成、未生成或上传含值补丁。**

建议授权后的执行顺序（另需用户单独授权）：
1. 在一个独立的公开证据仓库克隆/worktree 上运行脚本，私有保存 patch；先对补丁自身做扫描，不放入公开 ZIP；
2. 复核 diff 只替换凭据/测试环境信息，不破坏报告语义；对报告补充脱敏说明；
3. 轮换/撤销所有可能在别的环境复用的旧凭据（先轮换，再清理历史）；
4. 使用 `git-filter-repo --replace-text` 或路径 blob 替换清理相关历史；用带预期旧 SHA 的 `--force-with-lease` 仅更新已核实引用；保留所有无关交付目录；
5. 新提交与新树全量复扫、匿名旧路径验证、远端逐文件 SHA256 核验；无法清除的 GitHub 缓存/fork 单列风险。

## 4. 历史改写影响评估

- 涉及 3 个历史提交（`b7d21d2`、`76f83e47`、`e5e3117f` 及其后续可达 commit），改写会改变其之后所有提交 SHA（含本轮 FIX02 证据上传提交）；
- 需重新生成 `SHA256SUMS/FILE_SIZES`、重新上传公开证据交付包并逐文件核验；
- 若保留所有无关目录，须再次完整 mirror 备份、私有保存 refs 对照、全可达对象扫描；
- 因授权范围仅此前 `SPRINT10-FIX03`，本轮**不得擅自执行**。

## 5. 单独授权申请（请用户另行确认）

> 申请人：HSE-Sprint-13-FIX02；申请对 `ljt8825-hash/HSE-R34-production-delivery-public` 授权：（1）先在私有位置生成并审查上述 6 个路径及 3 个重复路径的脱敏提交/补丁；（2）经确认后对公开证据仓库历史执行再次改写并带 lease 强制推送，目标为从全部可达引用中移除/替换上述凭据明文，同时保留 `SPRINT10-FIX03-SECURITY-CLOSURE`、`SPRINT10-FIX03-HISTORY-REMEDIATION` 及当前 `Sprint-13-FIX02` 等无关交付；（3）授权前先完成生产及其他环境旧凭据撤销/轮换核实。授权范围仅限该公开证据仓库，不涉及 HSE 业务源码仓库。
