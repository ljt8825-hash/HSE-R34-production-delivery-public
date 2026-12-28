# HSE-R35-FIX02 — Scanner Boundary Hardening

**任务性质：** 基于 R35-FIX01 最终代码提交 `d58d312c6b46104921f9baed766480a907c26c94`，收紧 `isPseudoCodeValue()` 的泛型前缀匹配，关闭“仅凭泛型前缀即豁免整个凭据值”的漏检。  
**最终状态：** `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`  
**生产状态：** `NOT_READY`（本轮未执行任何生产操作）

## 基线

- 基线 FIX01 完整提交：`d58d312c6b46104921f9baed766480a907c26c94`（Tree `82666a4c55e3cedcfc3dcb2e60a51914886aaef0`）
- FIX02 代码分支：`integration/hse-r35-fix02-acceptance`
- FIX02 代码最终 HEAD：`45a46ed49ff5b69d017e24ce863db80189b16550`
- FIX02 代码 Tree：`4748a5dda0da811315bb9206a53f7b06644c5f3f`
- FIX02 代码 Parent：`d58d312c6b46104921f9baed766480a907c26c94`
- FIX02 文档分支：`docs/hse-r35-fix02-acceptance`（本目录）

## 主要修复

- 泛型头（`ref`、`shallowRef`、`reactive`、`computed`、`readonly`、`Readonly`、`Ref`、`Array`、`Map`、`Set`、`Promise`、`Record`、`Partial`、`Pick`、`Omit`）不再仅凭前缀豁免。
- 仅完整的泛型类型表达式、完整泛型调用/函数调用链、以及已验证闭合与合法后续字符的截断泛型声明/调用可豁免。
- 泛型闭合后直接跟随真实凭据内容（包括带点号、斜杠、问号、冒号等）一律继续扫描并脱敏输出。
- 未扩大白名单，未调整其它凭据检测规则。

## 文档索引

- `R35-FIX02-CODE-DIFF.md`：完整代码差异说明与修复前后扫描器 SHA256
- `R35-FIX02-TEST-REPORT.md`：专项测试、回归、统一入口、候选全量扫描与公开包扫描日志/退出码/文件数
- `R35-FIX02-HISTORICAL-RISK.md`：三项历史风险逐项分类与处置状态（不含明文）
- `R35-FIX02-VERIFY-REPORT.md`：Git 基线、原始提交保留与一致性核验
- `patches/fix02-full-code-diff.patch`：完整代码 diff（5 个文件）
- `scripts/`：修复后自动化脚本副本
- `evidence/`：真实日志、脱敏扫描摘要、SHA256 与基线核验
- `SHA256SUMS`：包内逐文件 SHA256

## 风险处置结论

- `docs/191副/_index.md:29`：疑似历史测试账号口令；因无法确认是否失效且要求文档所有者确认后才能脱敏，本轮未修改，继续 **OPEN**。
- `grid-mobile-cloudflare/worker/test/seed-feishu-test-account.mjs:5`：原因为纯示例环境变量占位注释及测试夹具账号说明；测试夹具注释已清理，实际测试账号轮换独立处理并保持 **OPEN**（未执行飞书操作）。
- `grid-mobile-cloudflare/worker/test/verify-feishu-tables.mjs:3`：原因为纯示例环境变量占位注释；注释已清理，无真实凭据，注释暴露项 **CLOSED**。