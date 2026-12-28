# R35-FIX04-TEST-REPORT：专项测试、回归与扫描对比

所有测试基于最终代码提交 `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` 真实执行；日志不输出真实或模拟凭据明文。

## 1. FIX04 新增专项

- 脚本：`scripts/r35/test-r35-fix04-scanner.sh`（734 项断言，模式 `100755`）
- 统一入口：第 `0d` 步 `r35-fix04-scanner-tests`，前序失败则阻断
- 结果：**734 passed / 0 failed**，退出码 **0**（`evidence/fix04-scanner-tests.log`）

### 正向检测覆盖（全部命中并验证脱敏）

- 6 个指定分隔符形式：键名 `DB_PASSWORD` 搭配泛型 `Array<T>` 后分别接逗号、分号、竖线、`&`、等号、空格加右括号，再接模拟凭据。
- `Ref<T>`、`Promise<T>`、`Record<T>` 与全部 6 个分隔符组合。
- 15 个既有泛型头逐一与 6 个分隔符组合。
- 分隔符前后空格、Tab、混合空白组合。
- Markdown、TXT、JS、TS 四种文件类型。
- 分隔符后接点号、斜杠、问号、冒号及其他特殊字符。
- 每个正向用例同时断言退出码 1、`FINDINGS_COUNT>=1` 且模拟凭据明文未出现在输出。

### 反向测试覆盖（全部 `No findings`）

- 任务指定：`Array<T>`、`Ref<string | null>`、`Readonly<Record<string, string>>`、泛型 ref 调用 `ref<string | null>(getAccessToken())`、`config.getApiKey().trim()`。
- TS 声明与完整赋值：类型注解后接空数组、空对象、函数调用初始化；类型联合；交叉类型；类型别名联合；导出声明；类字段声明；函数参数泛型；只读 Record 赋值；行尾注释与分号。
- R34 整值占位符与 PostgreSQL URI 规则。

## 2. 回归结果

| 检查项 | 结果 | 退出码 | 日志 |
| --- | --- | ---: | --- |
| FIX01 专项 | 73/73 passed | 0 | `fix04-fix01-scanner-tests.log` |
| FIX02 专项 | 105/105 passed | 0 | `fix04-fix02-scanner-tests.log` |
| FIX03 专项 | 173/173 passed | 0 | `fix04-fix03-scanner-tests.log` |
| FIX04 专项 | 734/734 passed | 0 | `fix04-scanner-tests.log` |
| 原有安全扫描测试 | 205/205 passed，coverage_roots=7 | 0 | `fix04-security-scan-tests.log` |
| R35 硬化 | 111/111 passed | 0 | `fix04-r35-hardening-tests.log` |
| 备份环境变量 | 56/56 passed | 0 | `fix04-backup-env-tests.log` |

## 3. R35 统一验证入口

- 最终结果：**result=FAIL，exitCode=1**（真实保留）
- PASS 步骤：FIX01、FIX02、FIX03、FIX04 专项、R34 已知缺陷回归、安全扫描回归、备份 env、URL 敏感信息、备份脚本静态检查。
- FAIL 步骤：`compose-and-precheck-static`（exit 1），静态预检凭据扫描 findings=1，唯一命中为仍保持 OPEN 的 `docs/191副/_index.md:29`；其余静态项（Compose 解析、部署文件校验、磁盘）PASS；生产/DB 检查 NOT_RUN。
- 日志：`evidence/fix04-unified-validation.log`，脱敏摘要：`evidence/fix04-unified-validation-summary.json`。

## 4. 候选全量扫描与 FIX03 对比

| 项目 | FIX03 | FIX04 | 差异 |
| --- | ---: | ---: | --- |
| filesConsidered | 7,066 | 7,067 | +1 |
| filesScanned | 7,062 | 7,063 | +1（新增 FIX04 测试脚本） |
| bytesScanned | 72,642,061 | 72,650,302 | +8,241（含扫描器/测试/入口改动） |
| findings | 1 | 1 | 新增 0，消除 0 |
| 退出码 | 1 | 1 | 一致 |

- 唯一 finding：`docs/191副/_index.md:29`（`hardcoded_credential_assignment`，medium，documentation），保持未修改、OPEN。
- 未新增任何代码、文档或测试自命中；未消除历史发现（未获文档所有者确认）。
- 脱敏摘要：`evidence/fix04-candidate-scan-summary.json`。

## 5. 公开交付包自扫描

- 结果：退出码 **0**，findings **0**，`No findings`，25 个可扫描文件 / 107,758 字节。
- 脱敏自扫描摘要保存在本地证据 `F:/hse-r35-fix04/evidence/fix04-public-package-scan-summary.json`（不嵌入包内）。
- 包内不包含私有业务代码、历史风险文档、含明文预览的扫描文件。