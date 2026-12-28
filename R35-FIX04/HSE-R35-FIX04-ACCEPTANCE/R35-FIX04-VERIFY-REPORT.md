# R35-FIX04-VERIFY-REPORT：Git 基线与保护性核验

## 1. 基线正确性

- 唯一基线：FIX03 完整提交 `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- `git merge-base bfbe433b... 6950cdfa...` = `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- FIX04 `HEAD^` = `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`
- 结论：FIX04 基于正确 FIX03 完整 SHA 的独立分支创建，非 main。

## 2. 提交坐标

| 项 | 完整 SHA |
| --- | --- |
| R35 原始代码提交 | `21911898b35eee8e45a079f6744ef06868f3d656` |
| FIX01 最终代码提交 | `d58d312c6b46104921f9baed766480a907c26c94` |
| FIX02 最终代码提交 | `45a46ed49ff5b69d017e24ce863db80189b16550` |
| FIX03 最终代码提交 | `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70` |
| FIX04 最终代码提交 HEAD | `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` |
| FIX04 代码 Tree | `f9b6e5d9b5b4a0f9c898c0eb3518478a82840fb4` |
| FIX04 代码 Parent | `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70` |
| FIX04 文档 HEAD | 以本目录所在提交为准（见最终回复与公开回读） |

## 3. 保留与保护核验

- R35、FIX01、FIX02、FIX03 原始提交均为 `commit` 且可从本地 origin 读取。
- 历史 ZIP 哈希保持：R35 `fe047a82b8b22a3433378e9b2575f132f8807d2b145ad1e6b17a56768ede44bb`；FIX01 `0439f12d7800a404dc4803883e9673a68d4530c941e831c5ea31a880c5ee45c7`；FIX02 `fb3b114aa322602cdf5b8b926e5afac0bb5349cfcbe31c9339fc9ae0c4c8b60a`；FIX03 `95c0b353fc545666f14e38006d57345252b69429c03b10b379cd92f22b46a609`。
- FIX04 变更脚本仅 3 个；`scripts/r35/*.sh` 相对 FIX03 公开副本仅 `run-r35-validation.sh` 修改与 `test-r35-fix04-scanner.sh` 新增。
- 未修改 main、未合并 PR、未修改 PR #7、未修改业务架构/Schema/JWT/登录/权限、未连接生产数据库、未部署/迁移/切流/轮换生产凭据、未进入 R36。
- 基线 JSON：`evidence/fix04-baseline-consistency.json`。

## 4. 公开交付

- 公开仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 独立目录：`R35-FIX04/HSE-R35-FIX04-ACCEPTANCE/`
- 不覆盖 R35/FIX01/FIX02/FIX03 历史目录；逐文件大小与 SHA256 回读结果见 `evidence/fix04-public-readback.json`。