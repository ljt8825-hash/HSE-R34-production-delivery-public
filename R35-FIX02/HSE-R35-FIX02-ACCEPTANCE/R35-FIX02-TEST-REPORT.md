# R35-FIX02-TEST-REPORT：新增测试、回归与扫描报告

所有测试均在最终代码树（HEAD `45a46ed49ff5b69d017e24ce863db80189b16550`）真实执行；日志中不输出任何真实凭据明文。

## 1. 新增 FIX02 专项测试

- 脚本：`scripts/r35/test-r35-fix02-scanner.sh`（105 项断言，模式 `100755`）
- 统一入口：`scripts/r35/run-r35-validation.sh` 第 `0b` 步 `r35-fix02-scanner-tests`，仅在 `FAILED=0` 时执行，失败阻断后续
- 结果：**tests: 105, passed: 105, failed: 0**，退出码 **0**（`evidence/fix02-scanner-tests.log`）
- 正向覆盖（全部确认命中且输出脱敏）：
  - 15 个泛型头逐一拼接真实凭据后缀；
  - 任务指定键名 `DB_PASSWORD`、`API_KEY`、`JWT_SECRET` 搭配 `Array<T>`、`Ref<T>`、`Promise<T>`、`Record<T>` 前缀加真实凭据后缀；
  - 泛型前缀后带点号、斜杠、问号、冒号再接模拟凭据；
  - TXT 与 JS 源码文件中的泛型前缀加凭据后缀。
- 反向覆盖（全部确认 `No findings`）：
  - 完整 `Array<T>` 声明；
  - 完整 `Ref<string | null>` 声明；
  - `ref<string | null>(getAccessToken())` 调用；
  - 完整 `Record<string, unknown>`、`Map<string, number>`、`Promise<void>`、`Set<string>` 与嵌套 `Readonly<Record<string, string>>` 类型声明；
  - 普通函数调用与函数调用链；
  - R34 整值占位符、PostgreSQL URI、URL userinfo 原有规则。

## 2. 回归测试

| 检查项 | 命令/步骤 | 结果 | 退出码 | 日志 |
| --- | --- | --- | ---: | --- |
| FIX01 专项 | `bash scripts/r35/test-r35-fix01-scanner.sh` | **73 passed / 0 failed** | 0 | `evidence/fix02-fix01-scanner-tests.log` |
| FIX02 专项 | `bash scripts/r35/test-r35-fix02-scanner.sh` | **105 passed / 0 failed** | 0 | `evidence/fix02-scanner-tests.log` |
| 原扫描器测试 | `bash scripts/ci/test-security-scan.sh` | **205 passed / 0 failed**（coverage_roots=7） | 0 | `evidence/fix02-security-scan-tests.log` |
| R35 硬化 | `bash scripts/r35/test-r35-hardening.sh` | **111 passed / 0 failed** | 0 | `evidence/fix02-r35-hardening-tests.log` |
| 备份环境变量 | `bash scripts/ci/test-backup-script-env.sh` | **56 passed / 0 failed** | 0 | `evidence/fix02-backup-env-tests.log` |

## 3. R35 统一验证入口

- 命令：`bash scripts/r35/run-r35-validation.sh --output-dir=<evidence>/unified-validation`（未启用本地测试数据库；未执行生产检查）
- 最终结果：**result=FAIL，exitCode=1**（真实结果，不掩盖）
- 已完成步骤：
  - `r35-fix01-scanner-tests`：PASS（exit 0）
  - `r35-fix02-scanner-tests`：PASS（exit 0）
  - `r34-known-defects-regression`：PASS（exit 0）
  - `credential-security-scan-tests`：PASS（exit 0）
  - `backup-env-protection-tests`：PASS（exit 0）
  - `url-sensitive-info`：PASS
  - `backup-scripts-static`：PASS
  - `compose-and-precheck-static`：**FAIL（exit 1）**
- 失败原因：静态预检 `secret_scan` 在最终候选树上仅报告 **1 项历史发现** `docs/191副/_index.md:29`（`hardcoded_credential_assignment`，medium，文档所有者确认待办）；无 FIX01/FIX02 新增代码或测试文件命中。其余预检项（compose 静态解析、部署文件哈希、磁盘空间）均 PASS；生产/DB 检查保持 NOT_RUN。
- 摘要：`evidence/fix02-unified-validation-summary.json`，日志：`evidence/fix02-unified-validation.log`

## 4. 候选全量凭据扫描

- 结果：**findings=1**，退出码 **1**
- 范围：`filesConsidered=7065`，`filesScanned=7061`，`bytesScanned=72,636,192`
- 唯一发现：`docs/191副/_index.md:29`（历史遗留，FIX02 未修改，等待文档所有者确认）
- 说明：两项测试夹具注释风险已按 WP-D 清理（仅注释）；本轮新增 FIX02 测试脚本与扫描器代码自身不产生候选命中；扫描结果已脱敏且不输出明文。
- 摘要：`evidence/fix02-candidate-scan-summary.json`

## 5. 公开交付包扫描

| 对象 | filesScanned | findings | 退出码 | 说明 |
| --- | ---: | ---: | ---: | --- |
| R35 原始公开交付目录（只读，保留不动） | 45 | 3 | 1 | 修后扫描器在 `R35-R34-GAP-CLOSURE.md:21` 命中三处文档示例赋值；未覆盖原始 R35 交付 |
| FIX02 公开交付包（最终暂存/上传目录） | 23 | **0** | 0 | 本包文档不含凭据赋值字面量，不含私有业务代码与历史风险文件；脱敏自扫描摘要保存在本地证据 |

自扫描摘要路径：`F:/hse-r35-fix02/evidence/fix02-public-package-scan-summary.json`（不递归嵌入包内）。