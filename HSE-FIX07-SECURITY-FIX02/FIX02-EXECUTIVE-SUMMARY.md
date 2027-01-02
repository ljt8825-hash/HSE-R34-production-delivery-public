# FIX07-SECURITY-FIX02 执行摘要

| 项目 | 结果 |
| --- | --- |
| 代码分支 | `integration/hse-fix07-security-fix02` |
| 远端 Commit / Tree / Parent | `e912b04bcc5e2feb767af83577d74eeb3f6f979d` / `24690aa7f48caaaeceebdd52dea24482f71c2c00` / `532f8ae43379481d3922f254c93a61e8a6f8b6de` |
| 文档分支 / 远端 Commit | `docs/hse-fix07-security-fix02` / `fd0a92cc06b41d58fd71ae97220c6d6ef18bb58f` |
| 固定代码基线 Commit / Tree | `532f8ae43379481d3922f254c93a61e8a6f8b6de` / `f5e032234975401bcacbc5bd38b8061c2603d8d5` |
| 修改文件 | 3 个（1 修改 + 2 新增测试/回归脚本） |
| JSON 带引号属性测试（修复前） | FAIL：pass=15 fail=26，exit=1 |
| JSON 带引号属性测试（修复后） | **41/41 PASS**（26 reject + 15 allow） |
| FIX01 原 34 项扫描器测试 | 34/34 PASS |
| FIX07 原 40 项安全攻击测试 | 40/40 PASS |
| FIX01 57 项路径与凭据安全测试 | 57/57 PASS |
| FIX07 模板 44 项校验 | 44/44 PASS |
| 权限矩阵测试 | PERMISSION_TEST_PASS |
| 真实候选源完整扫描 | 1754/1754 文件、26,920,346 字节、0 unscanned、0 findings、PASS |
| 隔离部署冒烟 | PASS，exit=0（fix07sec02-smoke-20270102） |
| 隔离回滚冒烟 | PASS，exit=0（回滚至 fix07sec01-smoke-20270102） |
| 生产边界 | 未触碰腾讯云生产、未合并 main、未修改生产配置/旧 H5/Cloudflare/D 盘小程序 |

## 修改文件说明
1. `deploy/fix07/release-tree-security.cjs`（修改）：扩展词法状态为 mask+tokenKind，区分注释/普通字符串/代码层带引号字符串；新增 `QUOTED_PROPERTY_RE`、`decodeQuotedPropertyName`、`isQuotedPropertyContext`；带引号敏感属性（含单/双引号、多行、嵌套、大小写、Unicode 转义、跨 1MiB 块）值接受与未加引号属性相同的严格表达式分析；注释、普通字符串、三目/case 字符串与空 env 赋值不误报；findings 脱敏，报告补充 quotedPropertyPolicy/findingsRedaction，scannerVersion=`fix02-json-quoted-property.v1`。
2. `deploy/fix07/test-release-scanner-fix02.sh`（新增）：41 项逐用例测试（26 拒绝 + 15 允许），自动生成机器可读 `json-property-test-report.json`（逐用例 exitCode、scannerReportPassed、文件数/扫描字节/未扫描数、findings 文件/规则/原因，无完整秘密），并校验完整秘密字符串不进入报告。
3. `deploy/fix07/run-fix02-regression.sh`（新增）：隔离 WSL2 回归运行器，依次执行 44 模板校验、40 安全测试、权限矩阵、57 路径/凭据、34 扫描器、41 JSON 属性、真实候选源扫描，并保存每步日志与退出码。
