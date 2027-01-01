# WP-D：公开证据包与远端逐文件核验

## 公开位置

- 仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 目录：`HSE-FIX03-ACCEPTANCE-FIX04/`
- 上传工具：GitHub Git Data API 创建 blob/tree/commit/ref，不覆盖既有 FIX01/FIX02/FIX03 目录。
- 公开目录包含：原始交付 ZIP `HSE-FIX03-ACCEPTANCE-FIX04.zip`、完整解压目录（`docs/`、`evidence/`、`logs/`、`source/`）、`SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`。

## 校验记录规则

- `SHA256SUMS`：覆盖所有交付 payload 文件（`docs/`、`evidence/`、`logs/`、`source/`、根目录说明文档）以及 **ZIP 文件本身**；不包含 `SHA256SUMS` 自身与 `REMOTE_VERIFY.json`（避免自引用循环）。每行格式为 `<sha256>  <相对路径>`。
- `FILE_SIZES`：覆盖与 `SHA256SUMS` 相同的文件（含 **ZIP 文件本身**）；不包含 `SHA256SUMS`/`FILE_SIZES`/`REMOTE_VERIFY.json`。
- `REMOTE_VERIFY.json`：上传完成后通过 GitHub API 逐文件读取**远端 blob 内容**，重新计算远端文件大小与 SHA256，再与本地文件逐项比对；记录仓库、目录、commit SHA、tree SHA、parent、verifiedCount、mismatchCount、zipIncludedInVerifiedFiles、每个文件 local/remote size 与 SHA256、是否匹配。
- `REMOTE_VERIFY.json` 自身在其余文件核验通过后单独上传，并再次从远端回读核验其自身大小/SHA256；自核验结果写入仓库外 `evidence/public-evidence-upload-result-fix04.json` 与最终回执，不写入自身内容。
- 不允许仅以本地计算结果冒充远端回读；核验失败/缺失/无法读取文件必须列入最终回执。
- 真实远端 commit/tree、逐文件核验结果见最终回执第 5 节与 `evidence/public-evidence-upload-result-fix04.json`；公开目录内 `REMOTE_VERIFY.json` 记录逐文件明细。

## 先 ZIP 后清单

先生成只含 payload 文件的 ZIP；再基于 ZIP 与 payload 生成 `SHA256SUMS`、`FILE_SIZES`；解压目录包含与 ZIP 逐字节一致的 payload 文件以及根目录元文件；上传并远端逐文件回读后生成 `REMOTE_VERIFY.json` 并二次提交上传自身。ZIP 不包含 `REMOTE_VERIFY.json`（其生成依赖上传后的远端回读），但 ZIP 本身纳入 SHA256SUMS/FILE_SIZES 与远端逐文件回读。
