# R35-FIX01-CODE-DIFF：修复前后代码差异

## 基线

- 基线提交：`21911898b35eee8e45a079f6744ef06868f3d656`
- FIX01 最终提交：`d58d312c6b46104921f9baed766480a907c26c94`
- 修改范围仅 3 个文件：
  - `scripts/ci/secret-scan.mjs`
  - `scripts/r35/run-r35-validation.sh`
  - 新增 `scripts/r35/test-r35-fix01-scanner.sh`
- 未修改：业务服务、路由、JWT、登录、权限、数据库 schema/migration、4 个备份恢复脚本、main/PR #7。

## 修复前问题

`scanLine()` 第 6 部分原逻辑：

```js
const bareDocCodeRe = /\.(?:md|markdown|txt|rst)$/i;
if ((bareSourceCodeRe.test(relFile) || bareDocCodeRe.test(relFile)) && /[()[\]{}.,+?:=&|!<>;\\/@?*^]/.test(value)) continue;
```

- Markdown/TXT/RST 文档中任何含点号、斜杠、问号、冒号、等号等特殊字符的无引号凭据赋值都会被整类跳过，形成漏检。
- 源文件注释行也会因 `bareSourceCodeRe` 的标点判断被跳过。

## 修复后方案

1. 删除 `bareDocCodeRe` 的文档按标点整体豁免；文档文件本身不被排除，Markdown/TXT/RST、注释与代码块均继续扫描。
2. 新增 `isPseudoCodeValue(value, { key, line })` 精确识别非凭据伪代码：
   - 完整函数/方法调用链：`getRefreshToken()`、`z.string().min(8).max(128)`；
   - 类型/ref 泛型声明：`ref<string | null>(...)`、`Array<T>` 等明确泛型前缀；
   - 全模板标签 query 组件：`<APPKEY>&code=<code>`；
   - grep/正则片段：`|^POSTGRES_PASSWORD=`；
   - shell 条件表达式：`1[reason]`；
   - 声明上下文变量/属性引用：`const password = pwdEl.value`、`const password = userPassword`、`const token = req.body.token`。
3. 真实凭据带 `.`、`/`、`?`、`:`、`=` 等字符时不会命中上述结构规则，继续被扫描并脱敏输出。
4. 源文件标点豁免仅限非注释行；注释中的凭据赋值不被豁免。
5. 原有占位符整值/显式前缀规则、URL userinfo/query、PostgreSQL URI 检测保持不变，不恢复宽泛 SAMPLE/FAKE/MOCK/DUMMY/EXAMPLE 豁免。
6. `scripts/r35/run-r35-validation.sh` 新增第 0 步调用专项测试 `test-r35-fix01-scanner.sh`，失败阻断后续步骤。

## 扫描器 SHA256 对照

| 状态 | 文件 | 字节数 | SHA256 |
| --- | --- | --- | --- |
| 修复前（R35 原始） | `scripts/ci/secret-scan.mjs` | 22,734 | `64e6de6089f8f964961d433a534de1876cbe6d87dfc225792b9960c49e27439c` |
| 修复后（FIX01） | `scripts/ci/secret-scan.mjs` | 25,496 | `80ceab151b6cfc532c5a240d12e8b0b9983661a641df77420b0ae21c7d93e5d1` |

完整补丁见 `patches/fix01-full-code-diff.patch`（11,138 字节，仅包含上述 3 个代码/测试脚本文件）。