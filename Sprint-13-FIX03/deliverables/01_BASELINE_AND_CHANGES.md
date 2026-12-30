# 01 基线核验与代码变更

## 1. 基线核验（执行前与冻结后）

| 对象 | 结果 |
|---|---|
| HSE main | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`（未变） |
| PR #7 | open，head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`，base `33c820a2ccca0a1d738546cfc0ade9da475c7cf3`，merged=false（未改） |
| FIX02 候选分支 | `integration/hse-sprint13-fix02-release-candidate` @ `a585862f3b0b275b8f7bcd4ae52072dafd94230c`，Tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`，Parent `8cfd53aaae317137937c6b639b27dc9e9f538800` |
| FIX03 远端分支 | 远端 `integration/hse-sprint13-fix03-release-candidate` 已指向唯一候选 `81ccabe710d5ede34a52a8caead6ac9464175d6b` |
| 公开证据仓库 main | 当前 `0a7945b3168bc8498dbe49fca4e2cf34e2d688ef`（FIX02 上传提交）；本轮上传后将更新并给出新 SHA/Tree/Parent |
| FIX02 交付与日志 | `F:\hse-sprint13-fix02\deliverables`、`evidence`、`logs`、`release\Sprint-13-FIX02` 51 文件完整；旧测试凭据历史清理止于 FIX02，本轮不扩权 |

## 2. FIX03 唯一候选冻结

- 分支：`integration/hse-sprint13-fix03-release-candidate`
- HEAD：`81ccabe710d5ede34a52a8caead6ac9464175d6b`
- Tree：`7458e095c62c8d1dffb3a65a5f2b3e670b846e17`
- Parent：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`
- 工作树 clean；含 2 个生成证据 JSON 刷新提交（父提交 `719238ea...` 为 3 个代码/测试文件提交）。
- 测试与证据均基于此候选版本；前端源码未改动，Vben `dist` 429 文件 7,825,276 bytes，`index.html` SHA256 与 FIX02 一致（`c566ea1b...8283`）。

## 3. 文件清单与差异摘要

- `server/services/hazardService.js`：+63 / -7（隐患创建/编辑/删除单语句 CTE 写 Outbox；四状态流转事务内 `enqueueOutboxNextRevision`；附件事务保持原样不加 Outbox）。
- `server/services/syncOutboxService.js`：+41（`enqueueOutboxNextRevision` 及导出）。
- `server/__tests__/fix03-hazard-outbox-tx.unit.test.js`：新增 47 行。
- `server/db/audit/t3-schema-compat-audit.json` 与 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`：因 `hazardService.js` 行号变化及新增 1 个测试文件而更新生成快照。
- 完整补丁：`evidence/code-diff.patch`；统计：`evidence/code-diff-stat.txt`。
- 无 DDL 变更；无前端、无部署配置、无小程序、无旧 H5 文件改动。
