# R35-FIX03-CODE-DIFF：完整代码差异与扫描器 SHA256

## 坐标

- 修复前基线：`45a46ed49ff5b69d017e24ce863db80189b16550`（FIX02 最终提交）
- 修复后提交：`bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- Tree：`c3192f4f521262836b5653bbb2af9b3f2808e7cb`
- Parent：`45a46ed49ff5b69d017e24ce863db80189b16550`
- diff 统计：3 个文件，+123 / -8

## 修改文件

1. `scripts/ci/secret-scan.mjs`
2. `scripts/r35/run-r35-validation.sh`（新增第 `0c` 步 FIX03 专项测试，失败阻断后续）
3. `scripts/r35/test-r35-fix03-scanner.sh`（新增，模式 `100755`，173 项断言）

未修改：业务服务逻辑、数据库 Schema/migration、JWT、登录、权限、main、PR #7、GitHub workflow、历史文档 `docs/191副/_index.md`。

## 修复前问题

`bareRe` 对无引号值按空白截断。若某凭据键的值形如 `Array<T>` 后接空格或 Tab 再接真实凭据，捕获值仅为 `Array<T>`；FIX02 的完整泛型判断只检查捕获值本身，直接返回真，未检查同一行赋值在泛型闭合后是否还有凭据内容，因此漏检。

## 修复后方案

- 新增 `hasTrailingCredentialAfterGenericAtAssignment(s, safeKey, line)`：
  - 在扫描行内定位该凭据键的赋值起点，取出同一行赋值值；
  - 若完整泛型 token 后剩余内容以空白/行尾结束、合法分隔符（`=`、`;`、`,`、`|`、`&`、`)`、`]`、`}`）、引号或注释（`//`、`#`、`--`）开始，则仍视为合法泛型声明/伪代码；
  - 若剩余内容在泛型闭合后、空白/Tab 之后继续出现任何凭据 token（包括点号、斜杠、问号、冒号后缀），则不豁免，交由原有凭据赋值规则命中并脱敏输出。
- `completeGenericRe` 分支不再无条件返回真，改为调用上述同赋值行边界校验。
- `hasInvalidGenericPrefixValue()` 同步接收 `{ key, line }`，在完整泛型 token 情形复用同一校验，确保 JS/TS 源码标点辅助豁免不会吞掉“泛型 + 空白 + 凭据”字面量。
- 其余 FIX02 完整泛型调用、截断泛型声明/调用、函数调用链、占位符、URL、PostgreSQL URI 规则保持不变。
- 未扩大白名单，未排除文档/源码，未降低任何检测规则灵敏度。

## 行式扫描限制（换行边界）

`secret-scan.mjs` 为逐行扫描器：`scanTextContent` 按行调用 `scanLine`，`bareRe` 与 `isPseudoCodeValue` 仅接收当前行。若泛型 token 与凭据之间使用换行且下一行仅为裸凭据文本（无凭据键赋值），当前扫描器无法跨行关联；本限制明确记录，未通过新增跨行猜测或扩大豁免掩盖。

## 扫描器 SHA256

| 状态 | 文件 | 字节数 | SHA256 |
| --- | --- | ---: | --- |
| 修复前（FIX02） | `scripts/ci/secret-scan.mjs` | 28,220 | `536302b1214eb9e83eb6028486f5eb2f01d7e963aa7f0549138b1bf985af25f2` |
| 修复后（FIX03） | `scripts/ci/secret-scan.mjs` | 29,398 | `66d541a27b7f6bef83befbe6d5069057d59f61b8c5a99c44f78e90723324e489` |

完整 diff 见 `patches/fix03-full-code-diff.patch`（由 `git diff 45a46ed4..bfbe433b` 生成）。