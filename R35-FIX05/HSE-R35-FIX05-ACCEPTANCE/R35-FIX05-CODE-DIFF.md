# R35-FIX05-CODE-DIFF：代码差异与扫描器 SHA256

## 1. Git 坐标

| 项目 | 值 |
| --- | --- |
| 代码分支 | `integration/hse-r35-fix05-acceptance` |
| 代码提交 | `7b4c55aaa037c165ccad6d70b7e9db420514bd72` |
| Parent | `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97`（FIX04 唯一代码基线） |
| Tree | `ea91807738f1cbbc0a9cfdfa5075b49213cb97d2` |
| 基线 Tree | `f9b6e5d9b5b4a0f9c898c0eb3518478a82840fb4` |
| 提交时间 | 2026-12-28 21:30:41 +0800 |

## 2. 文件变更清单与增删行数

| 状态 | 文件 | 新增行 | 删除行 |
| --- | --- | ---: | ---: |
| M | `scripts/ci/secret-scan.mjs` | 41 | 7 |
| M | `scripts/r35/run-r35-validation.sh` | 2 | 0 |
| A | `scripts/r35/test-r35-fix05-scanner.sh`（模式 100755） | 194 | 0 |
| **合计** | **3 个文件** | **237** | **7** |

完整补丁：`patches/fix05-full-code-diff.patch`。

## 3. 扫描器 SHA256

| 版本 | 字节数 | SHA256 |
| --- | ---: | --- |
| FIX04 修复前 | 30,694 | `d71322c1950e6ce902a89bb960de2077175871c73ba973d0371e000ed1015624` |
| FIX05 修复后 | 33,284 | `a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf` |

## 4. 漏检问题修复对照

| 场景 | FIX04 行为 | FIX05 行为 |
| --- | --- | --- |
| 敏感键在 `const`/`let`/`var` 声明中带冒号类型注解，泛型闭合后接分隔符与凭据后缀 | 声明上下文命中 `declarationSite` 后按首个分隔符整体豁免，可能漏检 | 环境变量风格敏感键不享受声明上下文通用豁免；泛型闭合后继续校验剩余内容，发现凭据后缀即命中并脱敏 |
| 敏感键在源码文件中因空格/逗号导致泛型截断（嵌套泛型 token 重建） | 截断重建不完整或未复用后缀校验 | 重建完整泛型 token（支持 `>+` 嵌套闭合）并复用 `hasTrailingCredentialAfterGenericAtAssignment()`，有凭据后缀即不按伪代码豁免 |
| 合法 TS 类型声明、联合/交叉类型、空数组/空对象初始化 | 低误报 | 保持合法声明续写豁免；仅纯结构标点、已知基础类型联合、空值初始化及非敏感键合法声明通过 |
| 泛型函数调用链 | 低误报 | 保持 `ref<string \| null>(getAccessToken()).value` 等调用链豁免 |
| 测试夹具内嵌 TS 片段的 shell 引号尾部 | 可被误认为声明剩余内容 | 仅在声明上下文规范化尾部 shell 引号+可选数字参数；分隔符后的凭据内容仍先被校验并命中 |

## 5. 未修改项

本轮未修改业务模块、数据库 Schema、JWT、登录、权限、历史文档 `docs/191副/_index.md`；未加入白名单、未排除文件、未降低扫描灵敏度。