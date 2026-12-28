# R35-FIX04-CODE-DIFF：代码差异与扫描器 SHA256

## 坐标

- 基线：`bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`（FIX03）
- HEAD：`6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97`
- Tree：`f9b6e5d9b5b4a0f9c898c0eb3518478a82840fb4`
- Parent：`bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- diff 统计：3 个文件，+162 / -8

## 修改文件

1. `scripts/ci/secret-scan.mjs`
2. `scripts/r35/run-r35-validation.sh`（新增第 `0d` 步 FIX04 专项）
3. `scripts/r35/test-r35-fix04-scanner.sh`（新增，模式 `100755`，734 项断言）

未修改业务架构、数据库 Schema、JWT、登录、权限、main、PR #7、历史文档与生产配置。

## 修复前后语义

**修复前**：`hasTrailingCredentialAfterGenericAtAssignment()` 只要看到泛型闭合后的首个字符属于 `= ; , | & ) ] }` 或其空白/注释，就直接允许豁免，未检查分隔符之后是否仍跟随凭据内容。

**修复后**：
- 新增 `isTypeDeclarationPrefix()`：仅当赋值符为冒号且键前存在真实 TypeScript 声明上下文（`const/let/var/type/interface/class/enum/function/namespace` 或 `public/private/protected/readonly/static/abstract` 声明前缀）时，沿用原来的结构化续写豁免。
- 新增 `isLegitimateGenericRemainder()`：非声明上下文下，只有空/注释、纯结构标点与空块、已知类型关键字联合、空数组/空对象/null/undefined 初始化才允许；分隔符后出现任意凭据 token（点号、斜杠、问号、冒号、感叹号、`@`、`%`、`+`、`~`、`*`、`[`、`{` 等）均判定为 trailing credential。
- `hasTrailingCredentialAfterGenericAtAssignment()` 在定位赋值键时捕获操作符，并把键前文本交给声明上下文判定。
- `hasInvalidGenericPrefixValue()` 改为用匹配到的完整泛型前缀回溯赋值行，防止源码文件标点辅助豁免把“泛型 + 分隔符 + 凭据”当作代码表达式跳过。
- 未扩大白名单、未排除 MD/TXT/JS/TS、未跳过长文档或源码、未降低其他检测规则灵敏度。

## 误报边界（如实记录）

- 声明上下文内的合法 TypeScript 类型声明、类型联合、初始化表达式与调用链继续不误报。
- 非声明上下文下若出现非标准或无法安全归类的类型续写（例如自定义类型名联合），优先保证敏感凭据不漏检；测试未伪造此类场景为 PASS。
- 扫描器仍为按行处理，跨行泛型前缀与凭据无法关联的既有架构限制保持记录。

## 扫描器 SHA256

| 状态 | 字节数 | SHA256 |
| --- | ---: | --- |
| 修复前（FIX03） | 29,398 | `66d541a27b7f6bef83befbe6d5069057d59f61b8c5a99c44f78e90723324e489` |
| 修复后（FIX04） | 30,694 | `d71322c1950e6ce902a89bb960de2077175871c73ba973d0371e000ed1015624` |

完整 diff 见 `patches/fix04-full-code-diff.patch`。