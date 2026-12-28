# R35-FIX03-TEST-REPORT：新增测试、回归与扫描报告

所有测试在最终代码树（HEAD `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`）真实执行；日志不输出任何真实或模拟凭据明文。

## 1. 新增 FIX03 专项测试

- 脚本：`scripts/r35/test-r35-fix03-scanner.sh`（173 项断言，Git 模式 `100755`）
- 统一入口：`scripts/r35/run-r35-validation.sh` 第 `0c` 步 `r35-fix03-scanner-tests`，仅在 `FAILED=0` 时执行，失败阻断后续
- 结果：**tests: 173, passed: 173, failed: 0**，退出码 **0**（`evidence/fix03-scanner-tests.log`）

### 正向覆盖（全部确认命中且输出脱敏）

- 任务指定四个核心键名与值组合（空格分隔）：
  - `DB_PASSWORD` 搭配 `Array<T> RealSecret123`；
  - `DB_PASSWORD` 搭配 `Ref<T> RealSecret123`；
  - `API_KEY` 搭配 `Promise<T> ActualKey123`；
  - `JWT_SECRET` 搭配 `Record<T> RealSecret123`。
- 15 个既有泛型头（`ref`、`shallowRef`、`reactive`、`computed`、`readonly`、`Readonly`、`Ref`、`Array`、`Map`、`Set`、`Promise`、`Record`、`Partial`、`Pick`、`Omit`）逐一覆盖单空格与单 Tab 两种边界。
- 多空格、多个 Tab、空格与 Tab 混合后再接凭据。
- 泛型闭合后空白加前缀标点再接凭据：点号 `.`、斜杠 `/`、问号 `?`、冒号 `:`。
- 文件类型覆盖：Markdown、TXT、JS、TS（含 JS 中 Tab+斜杠后缀、TS 中多空格+问号后缀）。

### 反向覆盖（全部确认 `No findings`）

- `Array<T>` 完整泛型声明（MD、TS）。
- `Ref<string | null>` 完整泛型声明。
- `Readonly<Record<string, string>>` 嵌套完整泛型声明（MD、TS）。
- `ref<string | null>(getAccessToken())` 泛型调用（MD、TS）。
- `config.getApiKey().trim()` 合法函数调用链（MD、TS）。
- TS 完整泛型声明后接赋值、类型联合、行尾注释。
- R34 整值占位符、PostgreSQL URI、URL userinfo 原有规则。

### 换行边界限制

测试脚本头部与代码差异文档明确记录：扫描器逐行处理，泛型 token 与凭据因换行分处两行时，若下一行没有凭据键赋值，则无法按行关联；未将此行为伪造为已检测。

## 2. 回归测试

| 检查项 | 命令 | 结果 | 退出码 | 日志 |
| --- | --- | --- | ---: | --- |
| FIX01 专项 | `bash scripts/r35/test-r35-fix01-scanner.sh` | **73 passed / 0 failed** | 0 | `evidence/fix03-fix01-scanner-tests.log` |
| FIX02 专项 | `bash scripts/r35/test-r35-fix02-scanner.sh` | **105 passed / 0 failed** | 0 | `evidence/fix03-fix02-scanner-tests.log` |
| FIX03 专项 | `bash scripts/r35/test-r35-fix03-scanner.sh` | **173 passed / 0 failed** | 0 | `evidence/fix03-scanner-tests.log` |
| 原有安全扫描测试 | `bash scripts/ci/test-security-scan.sh` | **205 passed / 0 failed**（coverage_roots=7） | 0 | `evidence/fix03-security-scan-tests.log` |
| R35 硬化 | `bash scripts/r35/test-r35-hardening.sh` | **111 passed / 0 failed** | 0 | `evidence/fix03-r35-hardening-tests.log` |
| 备份环境变量 | `bash scripts/ci/test-backup-script-env.sh` | **56 passed / 0 failed** | 0 | `evidence/fix03-backup-env-tests.log` |

## 3. R35 统一验证入口

- 命令：`bash scripts/r35/run-r35-validation.sh --output-dir=<evidence>/unified-validation`（未启用本地测试数据库；未执行生产检查）
- 最终结果：**result=FAIL，exitCode=1**（真实保留，未伪造 PASS）
- 步骤状态：
  - `r35-fix01-scanner-tests`：PASS（exit 0）
  - `r35-fix02-scanner-tests`：PASS（exit 0）
  - `r35-fix03-scanner-tests`：PASS（exit 0，日志 `tests: 173, passed: 173, failed: 0`）
  - `r34-known-defects-regression`：PASS（exit 0）
  - `credential-security-scan-tests`：PASS（exit 0）
  - `backup-env-protection-tests`：PASS（exit 0）
  - `url-sensitive-info`：PASS
  - `backup-scripts-static`：PASS
  - `compose-and-precheck-static`：**FAIL（exit 1）**
- 失败原因：静态预检 `secret_scan` 仅报告 **1 项保留的历史文档发现** `docs/191副/_index.md:29`（`hardcoded_credential_assignment`，medium，按任务要求保持 OPEN）；无 FIX03 新增代码或测试文件命中。其余预检项（compose 静态解析、部署文件哈希、磁盘空间）PASS；生产/DB 检查保持 NOT_RUN。
- 摘要：`evidence/fix03-unified-validation-summary.json`，日志：`evidence/fix03-unified-validation.log`

## 4. 候选全量凭据扫描

- 结果：**findings=1**，退出码 **1**
- 范围：`filesConsidered=7066`，`filesScanned=7062`，`bytesScanned=72,642,061`
- 唯一发现：`docs/191副/_index.md:29`（历史遗留，要求继续保留 OPEN；未修改文档，未输出任何疑似凭据明文）
- FIX03 新增代码与测试脚本自身无命中。
- 摘要：`evidence/fix03-candidate-scan-summary.json`

## 5. FIX03 公开交付包扫描

| 对象 | filesScanned | findings | 退出码 | 说明 |
| --- | ---: | ---: | ---: | --- |
| FIX03 公开交付包（最终暂存/上传目录） | 23 | **0** | 0 | 文档不含凭据赋值字面量，不含私有业务代码与历史风险文件；脱敏自扫描摘要保存在本地证据 |

自扫描摘要路径：`F:/hse-r35-fix03/evidence/fix03-public-package-scan-summary.json`（不递归嵌入包内）。