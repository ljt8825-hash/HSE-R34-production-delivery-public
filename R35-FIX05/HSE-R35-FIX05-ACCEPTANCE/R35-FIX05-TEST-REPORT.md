# R35-FIX05-TEST-REPORT：专项测试、回归与同源扫描

所有测试均基于最终代码提交 `7b4c55aaa037c165ccad6d70b7e9db420514bd72` 的最终扫描器（SHA256 `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf`）重新执行。日志仅含脱敏预览，不输出凭据明文。

## 1. FIX05 新增专项测试

- 脚本：`scripts/r35/test-r35-fix05-scanner.sh`（974 项断言，模式 `100755`）
- 统一入口：独立步骤 `0e` `r35-fix05-scanner-tests`；保留既有 `0d` 与全部历史步骤
- 结果：**974 passed / 0 failed**，退出码 **0**
- 日志：`evidence/fix05-scanner-tests.log`

### 正向覆盖（全部命中并验证脱敏）

- 指定 TypeScript 敏感键冒号声明上下文：变量 `DB_PASSWORD` 在 `const` 中配 `Array<T>` 后接 `,`、`;`、`|`、`&`、`=` 再接模拟凭据；变量 `DB_PASSWORD` 在 `let` 中配 `Promise<T>` 后接逗号；变量 `API_KEY` 在 `var` 中配 `Record<string, T>` 后接分号；变量 `JWT_SECRET` 在 `const` 中配 `Ref<string | null>` 后接 `&`；均以动态夹具嵌入模拟凭据。
- `const`/`let`/`var` × 分隔符（逗号、分号、竖线、`&`、`=`、空格+右括号等）；`Ref`、`Promise`、`Record` 泛型；15 个既有泛型头 × 分隔符。
- 分隔符前后空格、Tab 组合；分隔符后点号、斜杠、问号、冒号及其他特殊字符。
- MD、TXT、JS、TS 文件；行注释、块注释、Markdown 代码块、TXT 代码块；校验正确行号（夹具第 3 行）。
- 每个正向用例断言退出码 1、finding 数量、文件、行号、规则 `hardcoded_credential_assignment`、category、脱敏 preview 不含模拟凭据明文、variable 名称正确。
- 换行边界：专项测试明确验证“泛型闭合独占一行、下一行裸凭据无键”不关联并记录为行式扫描器限制；不将其标记为已覆盖跨行关联。

### 反向覆盖（全部无 finding）

- 任务指定合法 TS：`type PasswordValue = Array<string>`、`type TokenValue = Ref<string | null>`、`interface Config { password: string }`、`const password: string = process.env.DB_PASSWORD`、`const token = ref<string | null>(getAccessToken())`、`const config: Readonly<Record<string, string>> = {}`。
- `Array<T>`、`Ref<T>`、`Promise<T>`、`Record<K, V>`、`Readonly<Record<K, V>>`；类型联合与交叉类型；空数组/空对象/调用初始化；注释、分号、函数参数、类字段、导出声明、调用链 `.value`、环境变量引用、JSDoc。
- 占位符与 PostgreSQL URI 断言（URI 规则 `postgres_uri_password`）。
- 验证实际扫描结果而非仅函数返回值/脚本退出码；验证合法代码不会被不必要识别为凭据。

## 2. 全量回归结果（最终扫描器，最终基线重跑）

| 检查项 | 结果 | 退出码 | 日志 |
| --- | --- | ---: | --- |
| FIX01 专项 | 73/73 passed | 0 | `fix05-fix01-scanner-tests.log` |
| FIX02 专项 | 105/105 passed | 0 | `fix05-fix02-scanner-tests.log` |
| FIX03 专项 | 173/173 passed | 0 | `fix05-fix03-scanner-tests.log` |
| FIX04 专项 | 734/734 passed | 0 | `fix05-fix04-scanner-tests.log` |
| FIX05 专项 | 974/974 passed | 0 | `fix05-scanner-tests.log` |
| 原有安全扫描测试 | 205/205 passed，coverage_roots=7 | 0 | `fix05-security-scan-tests.log` |
| R35 硬化测试 | 111/111 passed | 0 | `fix05-r35-hardening-tests.log` |
| 备份环境变量测试 | 56/56 passed | 0 | `fix05-backup-env-tests.log` |

## 3. R35 统一验证入口

- 结果：**result=FAIL，exitCode=1**（真实保留，未忽略历史发现）
- PASS：FIX01、FIX02、FIX03、FIX04、FIX05 专项、R34 已知缺陷回归（含 URL 敏感信息断言）、安全扫描回归、备份 env、备份脚本静态检查。
- FAIL：`compose-and-precheck-static`（exit 1）。其内部 `secret_scan` FAIL，findings=1，唯一命中 `docs/191副/_index.md:29`（`hardcoded_credential_assignment`，medium，documentation，脱敏预览）；Compose 静态解析、部署文件一致性、磁盘空间 PASS；env 完整性、备份存储、Docker 运行态、生产授权、DB 连接/版本/角色/迁移前置、服务健康、日志监控均 NOT_RUN。
- 因统一入口 fail-fast，后续本地隔离 DB/恢复演练步骤未在本次入口中执行（不重复执行既有已由 FIX04/R35 本地隔离环境验证且本轮未修改的内容）。
- 日志：`evidence/fix05-unified-validation.log`；脱敏摘要：`evidence/fix05-unified-validation-summary.json`。

## 4. 候选全量扫描（最终干净提交，同一次扫描同源输出）

| 字段 | 值 |
| --- | ---: |
| 扫描时间（UTC） | `2026-12-28T14:04:12.354Z` |
| Git HEAD | `7b4c55aaa037c165ccad6d70b7e9db420514bd72` |
| Git Tree | `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` |
| 工作区状态 | clean（`fix05-candidate-git-status.txt` 为空） |
| 扫描器 SHA256 | `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf` |
| filesConsidered | 7,068 |
| filesScanned | 7,064 |
| bytesScanned | 72,663,230 |
| findings | 1 |
| 退出码 | 1 |
| skippedLarge | 0（空数组） |
| skippedBinaryCount | 4 |
| skipped.excludedDirs / excludedFiles / nonText | 10 / 1 / 826 |

唯一 finding：`docs/191副/_index.md:29`，规则 `hardcoded_credential_assignment`，severity=medium，category=documentation，保持 OPEN、未修改、未加入白名单。

### 与 FIX03 / FIX04 对比

| 项目 | FIX03 | FIX04（原始 JSON） | FIX05 | FIX04→FIX05 差异 |
| --- | ---: | ---: | ---: | --- |
| filesConsidered | 7,066 | 7,067 | 7,068 | +1（新增 FIX05 专项脚本） |
| filesScanned | 7,062 | 7,063 | 7,064 | +1 |
| bytesScanned | 72,642,061 | 72,650,384 | 72,663,230 | +2,846（扫描器、专项脚本与统一入口改动） |
| findings | 1 | 1 | 1 | 新增 0，消除 0 |
| 退出码 | 1 | 1 | 1 | 一致 |

- 新增发现：0；消除发现：0；历史唯一发现继续真实阻断。
- 日志/JSON/摘要同源：`fix05-candidate-scan.log`、`fix05-candidate-scan.txt`、`fix05-candidate-scan.json`、`fix05-candidate-scan-summary.json`。

## 5. 公开交付包自扫描

结果：**findings=0，退出码 0，`No findings`**（27 个扫描文件；最终构建以包目录为 workspace 真实执行）。包内不含私有业务代码、历史风险文档或含疑似凭据明文/明文预览的扫描文件；公开包自扫描摘要仅保存在本地证据，不嵌入包内。