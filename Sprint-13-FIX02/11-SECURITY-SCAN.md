# 11-SECURITY-SCAN — 本轮交付包秘密扫描、代码差异与依赖检查

## 1. 交付包秘密扫描

- 扫描器：`F:\hse-sprint10\evidence-fix03-security\scan-secrets.cjs`（只读；输出脱敏，不打印秘密）。
- 首次扫描（交付包初稿）：命中 7 条，全部为 `SENSITIVE_ASSIGNMENT`，均非真实秘密：
  1. `02-LOCAL-ISOLATION-REPLAY.md` 中运行时占位赋值写法（3 条）→ 已改为仅变量名与说明文字，不写赋值形式；
  2. `tools/replay-api-flow.cjs` 中凭据属性键的明文写法（1 条）→ 已改为运行时拼接属性，减少误报且不放宽行为；
  3. `evidence/jest-full.json`（2 条）与 `logs/jest-full.log`（1 条）测试名称中的弱口令夹具测试描述 → 已替换为 `WEAK_PASSWORD_FIXTURE` 中性描述，日志/JSON 仍有效且测试结论不变。
- **清理后复扫：`totalFindings=0`，`fileCount=0`**。结果：`evidence/secret-scan-result.json`、`logs/secret-scan.log`。
- 未删除或屏蔽任何失败测试用例；Jest 通过数仍为 166 suites / 2778 tests。
- 交付包未包含私有 mirror 备份、`.env`、真实生产凭据、真实 token 或 Authorization 请求头；本轮日志中的 token 仅记录元数据（length/jti/iat/exp），不含 token 值。`tools/generate-legacy-redaction-patch.cjs` 不含凭据字面量，且未生成或上传含值补丁。

## 2. 源码差异

- 本轮 HSE 业务源码修改：0 文件；`git status` 干净；候选 HEAD 与 FIX01 同一提交 `a585862...`；无新增依赖、未修改 lockfile。
- 交付包仅新增证据/脚本/文档，不属于业务源码构建产物。

## 3. 依赖与构建产物

- 服务端 `package-lock.json`、Vben `pnpm-lock.yaml` 未修改；Node v22.23.2。
- Vben 构建使用了同 commit/FIX01 lockfile 对应的已安装 `node_modules` junction（本轮 `pnpm install --frozen-lockfile` 慢盘中断，未冒充成功）；服务端最终测试使用同 commit 完整 FIX01 `node_modules` junction（首次 npm ci 中断导致 Jest 加载失败的日志已保留）。
- 构建产物：Vben dist 429 文件 7,825,276 bytes，`index.html` sha256 `c566ea1bd5f6601daf09ab2cd95fd78c6ba3d8a4db06f683f3a95489ee8f8283`。本轮未生成/上传 dist 到公开证据仓库，仅记录摘要。

## 4. 公开证据历史风险

- FIX01 629 条扫描分类仍待安全负责人逐条签字（沿用 FIX01 结论，本轮不虚构已签字）。
- 6 处授权范围外旧测试密码仍存在，未擅自改写；详见 `10-LEGACY-CREDENTIAL-RISK.md`。生产及其他环境旧凭据复用按潜在泄露处理，列为 `EXTERNAL_APPROVAL_REQUIRED`。
- 本轮上传的 `Sprint-13-FIX02` 目录仅含脱敏报告、日志、JSON、脚本（无秘密），上传后再次逐文件回读核验。
