# WP-D：公开证据包与远端逐文件核验

## 公开位置

- 仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 目录：`HSE-FIX03-ACCEPTANCE-FIX03/`
- 证据提交（上传证据文件后）：见仓库 `REMOTE_VERIFY.json` 中 `commit`/`tree`/`parent` 与证据包外最终回执；上传工具使用 GitHub Git Data API 新建 blob/tree/commit/ref，不覆盖旧 FIX01/FIX02 目录。
- 公开证据目录包含：原始交付 ZIP `HSE-FIX03-ACCEPTANCE-FIX03.zip`、完整解压目录（docs/evidence/logs/source）、`SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`。

## 校验记录规则

- `SHA256SUMS` 覆盖：所有交付 payload 文件（docs/evidence/logs/source）、`FILE_SIZES`、以及 **ZIP 文件本身**；不包含 `SHA256SUMS` 自身与 `REMOTE_VERIFY.json`（避免自引用循环）。
- `FILE_SIZES` 覆盖：所有交付 payload 文件与 **ZIP 文件本身**；不包含 `SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`。
- `REMOTE_VERIFY.json`：上传完成后通过 GitHub API 逐文件读取远端 blob 内容，重新计算远端大小和 SHA256，与本地 ZIP/解压文件逐项比对；记录仓库、目录、commit SHA、tree SHA、parent、verifiedCount、mismatchCount、zipIncludedInVerifiedFiles、每个文件 local/remote size 与 sha256。
- `REMOTE_VERIFY.json` 自身在其余文件核验通过后单独上传，并再次从远端回读核验其自身大小/SHA256；该自核验结果写入仓库外 `F:\hse-preproduction-fix03\evidence\public-evidence-upload-result-fix03.json` 与最终回执，不写入自身内容。
- 如存在无法读取/缺失/不一致文件，必须列入最终回执；本轮核验结果见最终回执第 5 节。

## 先 ZIP 后清单的说明

为同时满足“ZIP 本身纳入 SHA256SUMS/FILE_SIZES”与避免 SHA256 自引用循环：先生成仅含 payload 文件的 ZIP；再基于 ZIP 文件和 payload 生成 SHA256SUMS、FILE_SIZES；解压目录由 ZIP 内容加这三个元文件组成；REMOTE_VERIFY 在上传后由远端实际读取结果生成。ZIP 内容与解压目录的 payload 文件逐字节一致。
