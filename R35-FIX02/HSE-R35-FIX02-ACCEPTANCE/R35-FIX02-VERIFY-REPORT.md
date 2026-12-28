# R35-FIX02-VERIFY-REPORT：Git 基线与保护性核验

## 1. FIX02 基线正确性

- 目标基线：FIX01 最终代码提交 `d58d312c6b46104921f9baed766480a907c26c94`
- `git merge-base d58d312c... 45a46ed4...` = `d58d312c6b46104921f9baed766480a907c26c94`
- FIX02 `HEAD^` = `d58d312c6b46104921f9baed766480a907c26c94`
- 结论：FIX02 基于正确 FIX01 完整 SHA 创建，非缩略 SHA、非 main、非 PR 分支。

## 2. Git 提交坐标

| 项 | 完整 SHA |
| --- | --- |
| R35 原始代码提交 | `21911898b35eee8e45a079f6744ef06868f3d656` |
| FIX01 最终代码提交 | `d58d312c6b46104921f9baed766480a907c26c94` |
| FIX02 最终代码提交 HEAD | `45a46ed49ff5b69d017e24ce863db80189b16550` |
| FIX02 代码 Tree | `4748a5dda0da811315bb9206a53f7b06644c5f3f` |
| FIX02 代码 Parent | `d58d312c6b46104921f9baed766480a907c26c94` |
| FIX02 文档分支 HEAD | 以本目录所在提交为准（见最终交付报告） |

## 3. 原始提交与原始交付保留

- `git cat-file -t 21911898...` = `commit`（R35 原始提交保留可读）
- `git cat-file -t d58d312c...` = `commit`（FIX01 原始提交保留可读）
- R35 原始公开 ZIP SHA256：`fe047a82b8b22a3433378e9b2575f132f8807d2b145ad1e6b17a56768ede44bb`（未变）
- FIX01 原始公开 ZIP SHA256：`0439f12d7800a404dc4803883e9673a68d4530c941e831c5ea31a880c5ee45c7`（未变）
- 未修改 main、未合并 PR、未修改 PR #7；未修改业务架构、Schema、JWT、登录、权限；未执行任何生产操作。

## 4. 脚本一致性

- 基线 JSON：`evidence/fix02-baseline-consistency.json`
- FIX02 相对 FIX01 变更脚本仅 3 个：`scripts/ci/secret-scan.mjs`、`scripts/r35/run-r35-validation.sh`、新增 `scripts/r35/test-r35-fix02-scanner.sh`。
- 其余 `scripts/r35/*.sh` 与 FIX01 公开交付副本逐文件 SHA256 一致（`unchanged match fix01 public: True`）。
- 扫描器 SHA256 前后对照记录：`evidence/fix02-scanner-sha256.json`。

## 5. 执行入口核验

- `run-r35-validation.sh` 显式包含第 `0b` 步 `r35-fix02-scanner-tests`，调用 `scripts/r35/test-r35-fix02-scanner.sh`，并受 `FAILED=0` 门禁保护。
- 统一验证日志中该步骤状态 PASS、退出码 0，日志内 `tests: 105, passed: 105, failed: 0`。
- 新增测试文件在 Git index 中模式 `100755`。

## 6. 公开仓库交付

公开交付仓库为 `ljt8825-hash/HSE-R34-production-delivery-public`，FIX02 使用独立目录 `R35-FIX02/HSE-R35-FIX02-ACCEPTANCE/`，不覆盖 R35 与 FIX01 目录。最终交付 commit、Tree、Parent、逐文件 SHA256 回读与克隆核验结果见 `HSE-R35-FIX02-GITHUB-DELIVERY.md`（本地交付附件）及最终回复。