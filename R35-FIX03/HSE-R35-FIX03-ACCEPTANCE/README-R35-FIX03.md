# HSE-R35-FIX03 — Generic Whitespace Boundary Closure

**任务性质：** 基于 FIX02 完整提交 `45a46ed49ff5b69d017e24ce863db80189b16550`，修复 `secret-scan.mjs` 中 `bareRe` 对无引号凭据赋值按空白截断后，把完整泛型前缀误认为完整伪代码表达式的漏检。  
**最终状态：** `COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`  
**生产状态：** `NOT_READY`（未执行任何生产操作）

## 基线

- 基线 FIX02 完整提交：`45a46ed49ff5b69d017e24ce863db80189b16550`
- FIX03 代码分支：`integration/hse-r35-fix03-acceptance`
- FIX03 代码最终 HEAD：`bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- FIX03 代码 Tree：`c3192f4f521262836b5653bbb2af9b3f2808e7cb`
- FIX03 代码 Parent：`45a46ed49ff5b69d017e24ce863db80189b16550`
- FIX03 文档分支：`docs/hse-r35-fix03-acceptance`（本目录）

## 核心修复

- 修复前：`DB_PASSWORD` 等键的无引号值若以完整泛型 token 开头，然后以空格或 Tab 再接真实凭据，`bareRe` 只捕获到第一个空白前的 `Array<T>` 等完整泛型 token，`isPseudoCodeValue()` 直接按完整泛型表达式豁免，导致真实凭据漏检。
- 修复后：新增 `hasTrailingCredentialAfterGenericAtAssignment()`，对每个完整泛型前缀回溯同一行的凭据键赋值，只有泛型闭合后的剩余部分为行尾、合法声明/类型/语句分隔符、引号或注释时才豁免；任何空格/Tab 后继续出现凭据内容均判定为真实值并扫描、脱敏输出。
- 应用源码标点豁免同步使用该判断，保证 JS/TS 等源码中的同类字面量不被吞掉。
- 未扩大白名单、未排除 Markdown/TXT、未跳过源码、未降低其他检测规则灵敏度。
- 换行边界说明：扫描器按行处理（`scanLine` 逐行执行，`bareRe` 不跨行关联）；若泛型 token 与凭据分处两行且第二行没有凭据键赋值，则当前行式扫描器无法关联该跨行值；此架构限制已明确记录，未以扩大豁免或伪造检测掩盖。

## 文档索引

- `R35-FIX03-CODE-DIFF.md`：完整代码差异与扫描器 SHA256
- `R35-FIX03-TEST-REPORT.md`：FIX01/FIX02/FIX03 专项、原有回归、统一入口、候选全量扫描、公开包扫描日志/退出码/文件数
- `R35-FIX03-HISTORICAL-RISK.md`：历史风险保留与分类管理（不含明文）
- `R35-FIX03-VERIFY-REPORT.md`：Git 基线、原始提交保留与一致性核验
- `patches/fix03-full-code-diff.patch`：完整代码 diff（3 个文件）
- `scripts/`：修复后自动化脚本副本
- `evidence/`：真实日志、脱敏扫描摘要、SHA256 与基线核验
- `SHA256SUMS`：包内逐文件 SHA256