# 00-BASELINE — 执行前基线与统一候选

核验时间：2026-12-30 10:07（UTC+8）

## 1. 远端真实状态（GitHub API 实测）

| 对象 | 值 |
| --- | --- |
| `ljt8825-hash/HSE` `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| `integration/hse-sprint13-fix01-release-candidate`（远端） | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| `integration/hse-sprint13-fix02-release-candidate`（本轮远端新建） | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| PR #7 | state=open，head=`a14382ea1bcaf1860001cbd8fee54a3d4522711a`，base=`33c820a2ccca0a1d738546cfc0ade9da475c7cf3`；未更新/未合并 |
| `ljt8825-hash/HSE-R34-production-delivery-public` `main` | `37b8cce5c2097aaad7f42da02b7a53adfa3856bf` |

证据：`evidence/remote-baseline.json`、`logs/create-fix02-branch-via-api.log`。

## 2. 本轮冻结候选

- 分支：`integration/hse-sprint13-fix02-release-candidate`（本地 worktree `F:\hse-sprint13-fix02\worktrees\candidate`，远端已创建）
- HEAD：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`
- Tree：`5c5812029ec2bd9b5cfd6be4313460eb714039c4`
- Parent：`8cfd53aaae317137937c6b639b27dc9e9f538800`
- `git status --porcelain`：0 条（干净）；本轮源码修改文件：0
- 与 FIX01 的关系：**同一 commit SHA**。FIX01 分支先到该提交，本轮仅建立 FIX02 独立分支坐标并重新完成本机隔离运行态复现，未把交付报告当作代码进入主分支的证明；HSE `main` 仍在 `dfb6b9c`，不包含该候选。

## 3. 已核实沿用材料

- FIX01 交付目录：`F:\hse-sprint13-fix01\deliverables`（25 份报告、日志、迁移证据）；
- 公开证据仓库仍保留 `SPRINT10-FIX03-SECURITY-CLOSURE`（上一轮已核验 107/107）与 `SPRINT10-FIX03-HISTORY-REMEDIATION`（13/13）；
- 本轮不重复已通过的 FIX03/FIX01 工作；只对本轮实际新跑的隔离部署、API 闭环、迁移往返、全量 Jest、Vben 构建和扫描出具新证据。

## 4. 统一基线纪律

后续 DBA、运维、业务确认、Go/No-Go 判定全部引用唯一候选 `a585862...`，不混用 FIX01 其他实验分支或旧候选提交。