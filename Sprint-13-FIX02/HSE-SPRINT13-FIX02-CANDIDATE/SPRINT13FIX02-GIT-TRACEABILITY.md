# SPRINT13FIX02-GIT-TRACEABILITY — 基线与 Git 可追溯性

## 1. 固定基线前置核验（任务开始前，只读）

| 项 | 值 | 核验方式 |
|---|---|---|
| 固定基线分支 | `integration/hse-sprint13-fix01-release-candidate` | — |
| 固定 HEAD | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` | 本地 bare 仓 + `gh api repos/ljt8825-hash/HSE/git/ref/heads/...` 回读 `a585862f3b0b275b8f7bcd4ae52072dafd94230c` |
| 固定 Tree | `5c5812029ec2bd9b5cfd6be4313460eb714039c4` | `git rev-parse a585862^{tree}` |
| 基线 Parent | `8cfd53aaae317137937c6b639b27dc9e9f538800` | `git rev-parse a585862^` |
| 远端一致性 | **match = true**（remote_head == 固定 HEAD 且 tree == 固定 Tree） | `evidence/baseline-verification.json` |
| 未触碰参照 | `HSE main` = `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`；`PR #7` = open / merged=false / head `a14382ea1bcaf1860001cbd8fee54a3d4522711a` | 同上（开始与交付前均未改） |
| 公开证据仓（开始时） | `ljt8825-hash/HSE-R34-production-delivery-public` main = `37b8cce5c2097aaad7f42da02b7a53adfa3856bf` | 同上 |

## 2. 候选分支与提交链

- 候选分支：`integration/hse-sprint13-fix02-release-gate`（新建独立分支，自固定基线 `a585862` 起）
- 工作树：`F:\hse-sprint13-fix02-gate\worktrees\candidate`（本地 bare `F:\hse-sprint07\repo.git`）
- 集成方式：两个 WP 分支各自基于 `a585862` 独立提交；组织者在候选分支按 WP-C → WP-A → 审计再生 顺序 cherry-pick，三方无冲突、未人工改写代码。
- 最终坐标：**HEAD `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`；Tree `b3445bec2c44224c72044de6784b2a2fcbf0bb28`；first-parent `a585862f3b0b275b8f7bcd4ae52072dafd94230c`**。
- 推送：`git -c http.version=HTTP/1.1 -c http.postBuffer=52428800 push github integration/hse-sprint13-fix02-release-gate`（`logs/push-branch.log`）；推送后 `gh api` 回读远端 HEAD = `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5` = 本地 HEAD（**一致**）。

| # | 提交 SHA | Tree | Parent | 作者 | 说明 |
|---|---|---|---|---|---|
| 1 | `6c9ce01329f8c298a62e9607be27c201d73c67a5` | `e47ac655ccc97fb45357e4ce090fdc2e085b373b` | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` | Wave2 Local Agent | `fix(fix02-wp-c): conservative-close pending-approval cross-org employee reads behind fail-closed gate (G-1/G-2/G-6)`（cherry-pick 自 `fix02/wp-c` `d57c361cc0c5f47c3d733585e570ddabedfec3ad`，8 文件 +162/−27） |
| 2 | `b1f215b51e20098db096d491791e4f06b29d8486` | `1e020b14bfa5bb6b7e44d60d567b39e7d61da521` | `6c9ce01329f8c298a62e9607be27c201d73c67a5` | Wave2 Local Agent | `fix(fix02-wp-a): 自动考核 fail-closed 隔离开关（默认关闭，人工业务不受影响）`（cherry-pick 自 `fix02/wp-a` `96418ae03f8c6ff26992956f7962c17d79e6d32b`，14 文件 +383/−30） |
| 3 | `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5` | `b3445bec2c44224c72044de6784b2a2fcbf0bb28` | `b1f215b51e20098db096d491791e4f06b29d8486` | hse-release | `chore(fix02): regenerate t3 schema compat audit after WP-A/WP-C integration (scannedJsFiles 1102->1103)`（1 文件 +1/−1） |

- 工作树分支（仅本地，未推送，保留可追溯）：`fix02/wp-a` @ `96418ae03f8c6ff26992956f7962c17d79e6d32b`（parent `a585862`）；`fix02/wp-c` @ `d57c361cc0c5f47c3d733585e570ddabedfec3ad`（parent `a585862`）。

## 3. 相对固定基线差异

`git diff --stat a585862..HEAD`：**22 files changed, 545 insertions(+), 57 deletions(-)**（其中 4 个新增文件）。

| 文件 | 变更 |
|---|---|
| `server/.env.example` | +10 |
| `server/config/__tests__/autoAssessmentGate.unit.test.js` | 新增 +71 |
| `server/config/autoAssessmentGate.js` | 新增 +73 |
| `server/db/audit/t3-schema-compat-audit.json` | 10 行（scannedJsFiles 1102→1103） |
| `server/middleware/pendingApprovalGuard.js` | 新增 +112 |
| `server/routes/hse-employee/certificates.js` | 16 行 |
| `server/routes/hse-employee/org-tree.js` | 4 行 |
| `server/routes/hse-employee/position.js` | 3 行 |
| `server/routes/hse-employee/profile-center.js` | 14 行 |
| `server/routes/hse-employee/safety-profiles.js` | 18 行 |
| `server/routes/hse-employee/selector.js` | 10 行 |
| `server/routes/hse-employee/trainings.js` | 12 行 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | +6 |
| `server/services/__tests__/assessmentScheduler.unit.test.js` | +6 |
| `server/services/__tests__/autoAssessmentDisabled.unit.test.js` | 新增 +126 |
| `server/services/assessmentEventService.js` | +14 |
| `server/services/assessmentMonthlyChainService.js` | +6 |
| `server/services/assessmentScheduler.js` | +13 |
| `server/services/gridUncheckedDeductionService.js` | +5 |
| `server/services/importExcelService.js` | 54 行 |
| `server/services/ruleEngine/__tests__/engine.unit.test.js` | +6 |
| `server/services/ruleEngine/engine.js` | +13 |

完整清单见 `patches/sprint13fix02-numstat.txt` / `patches/sprint13fix02-diffstat.txt`；提交说明见 `patches/sprint13fix02-commit-log.txt`。

## 4. 补丁与独立复现

- 补丁：`patches/sprint13fix02-code.patch`（`git diff a585862..8aab5c5 --binary`），**49,435 B**，SHA256 `7976b432ca0660645dd7858925b1ab9aaabfe445bc5dab84970b4feb736dd84`。
- 复现方式（不依赖工作树 checkout）：在 bare 仓 `F:\hse-sprint07\repo.git` 以临时索引 `GIT_INDEX_FILE=patch-verify/tmp-index` 执行：
  1. `git read-tree a585862f3b0b275b8f7bcd4ae52072dafd94230c`
  2. `git apply --cached --check patches/sprint13fix02-code.patch` → **exit 0**
  3. `git apply --cached patches/sprint13fix02-code.patch` → **exit 0**
  4. `git write-tree` → `b3445bec2c44224c72044de6784b2a2fcbf0bb28` = 候选 HEAD tree → **match = true**
- 结论：对固定基线 `a585862` 应用本补丁可逐字节复现候选树 `b3445bec…`（PASS）。
- 复现步骤与输出摘要见 `logs/organizer-patch-verify.log`。

## 5. 公开交付包与公开仓库上传

- 交付包：`HSE-SPRINT13-FIX02-CANDIDATE.zip`（内容目录 `HSE-SPRINT13-FIX02-CANDIDATE/`，含 9 份总装+WP 报告、`patches/`、`scripts/`、`logs/`、`evidence/`（脱敏，见 `REDACTION-NOTES.md`）、`README.md`、`SHA256SUMS`）。
- 公开仓库目录：`ljt8825-hash/HSE-R34-production-delivery-public` → `Sprint-13-FIX02/`（仅新增本目录，不改动 Sprint-08…Sprint-13-FIX01 任何历史证据）。
- 上传清单：`Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip`、`Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE.zip.sha256`、`Sprint-13-FIX02/HSE-SPRINT13-FIX02-CANDIDATE/…`（逐文件大小清单在包内 `FILE-SIZES.tsv`）；逐文件远端回读大小与 SHA256 见本地 `remote-verify.json` 与 `POST-UPLOAD-VERIFICATION.md`（提交 SHA、匹配数量、失败清单以该文件为准）。
- 上传未覆盖/未改写任何历史目录；不含生产数据、真实秘密、Token、私钥、未授权源码。