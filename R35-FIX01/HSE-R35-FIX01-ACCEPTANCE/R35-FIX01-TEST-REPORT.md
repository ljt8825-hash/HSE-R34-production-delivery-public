# R35-FIX01-TEST-REPORT：专项测试与回归报告

所有日志均在本地 F 盘空间（`TMPDIR=/f/hse-r35-fix01/tmp`）真实执行；不输出真实凭据明文。

## 1. 新增专项测试（进入统一执行入口）

- 测试脚本：`scripts/r35/test-r35-fix01-scanner.sh`
- 执行入口：`scripts/r35/run-r35-validation.sh` 第 0 步 `r35-fix01-scanner-tests`
- 结果：**tests: 73, passed: 73, failed: 0**，退出码 **0**
- 覆盖正向：
  - Markdown 带点号凭据赋值；
  - Markdown 带斜杠凭据赋值；
  - Markdown 带查询参数凭据值、带敏感 query 的 URL；
  - TXT / RST 无引号赋值；
  - Markdown 围栏代码块内凭据赋值；
  - JS / Python / Markdown 注释中的凭据赋值；
  - R34 占位符整值/前缀反向与内嵌词段正向；
  - PostgreSQL URI、URL userinfo、URL 敏感 query 正向。
- 覆盖反向（合法伪代码零误报）：
  - 正常函数调用；
  - 泛型类型声明与 ref 表达式；
  - 属性/变量引用（`pwdEl.value`、`req.body.token`、`userPassword`）；
  - zod 类型 schema；
  - 模板 query 组件；
  - 模板变量 `${ACCESS_TOKEN}`、环境变量 `$APP_TOKEN`、普通 `API_BASE_URL`。
- 所有正向均确认 `FINDINGS_COUNT>=1` 且输出脱敏；反向确认 `No findings`。
- 日志：`evidence/fix01-scanner-tests.log`

## 2. 完整回归

| 测试套件 | 命令 | 结果 | 退出码 | 日志 |
| --- | --- | --- | --- | --- |
| 扫描器完整回归 | `bash scripts/ci/test-security-scan.sh` | **205/205 PASS**（保留 R34 原有 168 项） | 0 | `evidence/fix01-security-scan-tests.log` |
| R35 硬化回归 | `bash scripts/r35/test-r35-hardening.sh` | **111/111 PASS** | 0 | `evidence/fix01-r35-hardening-tests.log` |
| 备份恢复脚本环境变量测试 | `bash scripts/ci/test-backup-script-env.sh` | **56/56 PASS** | 0 | `evidence/fix01-backup-env-tests.log` |

## 3. 候选全量凭据扫描

- 命令：`node scripts/ci/secret-scan.mjs --workspace . --out ... --report ...`
- 范围：**filesScanned=7060**（filesConsidered=7064，bytesScanned=72,631,076）
- 结果：**findings=3**，退出码 1（非 0，如实报告）
- 3 项均为历史文件命中（FIX01 未修改这些文件，未复制明文）：
  1. `docs/191副/_index.md:29`（`hardcoded_credential_assignment`，medium）
  2. `grid-mobile-cloudflare/worker/test/seed-feishu-test-account.mjs:5`（`hardcoded_credential_assignment`，high，测试夹具注释）
  3. `grid-mobile-cloudflare/worker/test/verify-feishu-tables.mjs:3`（`hardcoded_credential_assignment`，high，测试夹具注释）
- 说明：扫描器修复前因文档/注释标点豁免和旧规则跳过这些行；修复后精确扫描将其暴露，证明漏检关闭。新增测试脚本自身的扫描命中已通过动态构造夹具消除，当前 3 项均非 FIX01 新增。
- 报告：`evidence/fix01-candidate-scan-summary.json`（仅含文件/行/规则/计数，无预览明文）；原始脱敏扫描 JSON 保存在本地 `F:/hse-r35-fix01/evidence/fix01-candidate-scan.json`。

## 4. 公开交付包安全扫描

| 对象 | filesScanned | findings | 退出码 | 说明 |
| --- | --- | --- | --- | --- |
| R35 原始公开交付目录（未修改） | 45 | **3** | 1 | 修复后扫描器命中 `R35-R34-GAP-CLOSURE.md:21` 三处文档示例赋值（脱敏输出）；原始公开包按保护要求未覆盖 |
| FIX01 公开交付包（最终暂存/上传目录） | 21（目录内共 29 个文件，按扫描器自身排除规则实际扫描 21 个；字节数以本地自扫描 JSON 为准） | **0** | 0 | FIX01 文档使用非赋值措辞，未包含 R35 该示例文档与私有业务代码；脱敏自扫描摘要保存在本地证据 `F:/hse-r35-fix01/evidence/fix01-public-package-scan-summary.json`（不递归嵌入包内） |

## 5. 日志校验

- 各日志的 `tests: ..., passed: ..., failed: 0` 与命令退出码均保留在证据目录；`README-R35-FIX01.md` 列出文件。
- 未执行生产只读预检、数据库迁移、生产备份或部署。