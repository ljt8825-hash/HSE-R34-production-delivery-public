# R35-FIX02-CODE-DIFF：完整代码差异与扫描器 SHA256

## 坐标

- 修复前基线：`d58d312c6b46104921f9baed766480a907c26c94`（R35-FIX01 最终提交）
- 修复后提交：`45a46ed49ff5b69d017e24ce863db80189b16550`
- Tree：`4748a5dda0da811315bb9206a53f7b06644c5f3f`
- Parent：`d58d312c6b46104921f9baed766480a907c26c94`
- diff 统计：5 个文件，+144 / -16

## 修改文件

1. `scripts/ci/secret-scan.mjs`
2. `scripts/r35/run-r35-validation.sh`
3. `scripts/r35/test-r35-fix02-scanner.sh`（新增，模式 `100755`）
4. `grid-mobile-cloudflare/worker/test/seed-feishu-test-account.mjs`（仅注释清理，WP-D）
5. `grid-mobile-cloudflare/worker/test/verify-feishu-tables.mjs`（仅注释清理，WP-D）

未修改：业务服务逻辑、数据库 Schema/migration、JWT、登录、权限、main、PR #7、GitHub workflow。

## 修复前问题

原 `isPseudoCodeValue()` 使用宽松前缀判断：

```js
if (/^(?:ref|shallowRef|...|Omit)<[^<>\n]*>/.test(s)) return true;
```

只要值以任一泛型头加 `<...>` 开头，无论后面是否紧跟真实凭据内容，都会直接返回 `true` 被豁免。例如键名 `DB_PASSWORD` 的值以 `Array<T>` 开头后继续拼接真实口令、泛型闭合后紧跟点号/斜杠/问号/冒号及秘密内容，均会漏检。

## 修复后方案

- 新增 `PSEUDO_GENERIC_HEADS` 与 `PSEUDO_GENERIC_ARGS`，前者精确列出任务指定的 15 个泛型头，支持一层嵌套泛型参数。
- 完整泛型表达式规则改为整值匹配：泛型头加完整参数与闭合 `>` 后必须到达值的末尾；任何后续凭据后缀都不再命中。
- 截断泛型 token 规则收紧：捕获值不得已包含闭合 `>`；必须在该凭据键的赋值处验证 `<...>` 完整闭合，且闭合后只能接空白/结束、合法类型或声明分隔符、引号或完整调用；否则不豁免。
- 对因引号参数被 bare 抓取截断的完整泛型调用（例如带字符串参数的 ref 调用），依据赋值起点验证括号配平、引号配对及调用后缀完整后才豁免。
- 新增 `hasInvalidGenericPrefixValue()`：在应用源码的标点表达式辅助豁免处，明确排除“泛型前缀 + 凭据后缀”的非法字面量，使其在 `.js` 等源码中同样命中。
- 保留完整函数调用链、完整泛型类型声明、占位符、URL userinfo/query、PostgreSQL URI、备份环境变量等既有规则灵敏度不变。
- 未通过扩大白名单解决误报；只收紧泛型前缀豁免并验证完整表达式结构。

## 扫描器 SHA256

| 状态 | 文件 | 字节数 | SHA256 |
| --- | --- | ---: | --- |
| 修复前（FIX01） | `scripts/ci/secret-scan.mjs` | 25,496 | `80ceab151b6cfc532c5a240d12e8b0b9983661a641df77420b0ae21c7d93e5d1` |
| 修复后（FIX02） | `scripts/ci/secret-scan.mjs` | 28,220 | `536302b1214eb9e83eb6028486f5eb2f01d7e963aa7f0549138b1bf985af25f2` |

完整 diff 见 `patches/fix02-full-code-diff.patch`（由 `git diff d58d312c..45a46ed4` 生成）。