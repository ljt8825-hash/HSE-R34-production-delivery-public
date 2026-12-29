# SPRINT13-GIT-TRACEABILITY — Sprint-13 Git 可追溯性

| 项 | 值 |
| --- | --- |
| 仓库 | `ljt8825-hash/HSE`（本地裸仓库 `F:\hse-sprint07\repo.git`，远端 `github`） |
| 候选分支 | `integration/hse-sprint13-production-candidate` |
| 候选 HEAD | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225` |
| HEAD tree | `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c` |
| HEAD first-parent | `e2d4504c2b322100acfeca164844896d2ca6d13e` |
| 基线（Sprint-12 最终） | `eca87301414c00f6e30d76e86b2df281ac950972`（tree `81c47403078dc2438a7f88f2940c3a055962fa8a`，parent `2b3a17d89f8d4895c20f6b417246e9d5780bb48e`） |
| 继承基线（Sprint-11 tip） | `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919` |
| 差异 | 15 files changed, 2028 insertions(+), 378 deletions(-)（`release/sprint13-diffstat.txt`） |
| 核对时间 | 2026-12-29（UTC+8） |

---

## 1. Sprint-13 提交清单（`eca8730..53933c1`，共 9 个提交）

| # | 提交 SHA | 父提交 | 分支 / 说明 | tree | 变更 |
| --- | --- | --- | --- | --- | --- |
| 1 | `9bef1450ab607f140bbe1e525b06bfca901eb770` | `eca8730…` | `sprint13/wp-b-migration`：`chore(sprint13): add wp-b migration roundtrip structure assertion harness` | `f23152cced259c77e3a6b402f013b8859b7f6fc2` | 1 file, +477（`deploy/tests/sprint13/wp-b-structure-assert.cjs`） |
| 2 | `92c34d7c9cd5c42cee190fe96e1f694d07358432` | `eca8730…` + `9bef145…` | 合并 `sprint13/wp-b-migration` | `f23152cced259c77e3a6b402f013b8859b7f6fc2` | merge（无冲突） |
| 3 | `280776a5147a14096c1cf5599e3fccf122cb25f6` | `eca8730…` | `sprint13/wp-c-assessment`：`Sprint-13 WP-C: 三违自动考核数据一致性（业务唯一约束 + 事件补偿状态机）` | `5627fc56d18c977b2202e1fa9e97297bdc042b82` | 8 files, +573/−80 |
| 4 | `d000399b726b3a8dc95e73186ab62b2dafd797f3` | `92c34d7…` + `280776a…` | 合并 `sprint13/wp-c-assessment` | `9cd3cc2fa161f782bb459ffcf0ec33af2a86cd77` | merge（无冲突） |
| 5 | `b37f99997ae6399b77ee2187ced5547a167337d8` | `eca8730…` | `sprint13/wp-e-isolation`：`Sprint-13 WP-E: isolate read-path dept join, patrol soft-delete guard, canonical status guards` | `6484c342680f377179e1cd9d8a91ad35cffd9b37` | 2 files, +51/−27 |
| 6 | `1d8057b2ee41a0292c765d4b7e6518e0220981b5` | `d000399…` + `b37f999…` | 合并 `sprint13/wp-e-isolation` | `688f67a4e67076d8d853e05b8406c138ca76aa30` | merge（无冲突） |
| 7 | `711686057e9efb1154aee45abe7fe65dec42b699` | `eca8730…` | `sprint13/wp-f-gates`：`Sprint-13 WP-F: add isolated gate scripts (sprint13 DB-prefixed fingerprint self-test, config/COS guard, fingerprint)` | `c41a5e702537d4871c84767aa49b0a64e09d8f85` | 3 files, +774 |
| 8 | `e2d4504c2b322100acfeca164844896d2ca6d13e` | `1d8057b…` + `7116860…` | 合并 `sprint13/wp-f-gates` | `1247502e11c6824a4fe6772d5104ccf305da5be6` | merge（无冲突） |
| 9 | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225` | `e2d4504…` | 主线：`chore(sprint13): regenerate t3 schema compatibility audit after sprint13 candidates and gate scripts` | `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c` | 1 file, +153/−271（`server/db/audit/t3-schema-compat-audit.json`） |

完整提交说明：`release/patches/sprint13-commit-log.txt`；逐提交父子/树坐标：`F:\hse-sprint13\evidence\git-traceability\sprint13-mainline-commits.txt`。

### 未产生提交的 WP

| WP | 分支 | HEAD | 说明 |
| --- | --- | --- | --- |
| WP-A | `sprint13/wp-a-authority` | `eca8730`（干净） | 只读审计 + 外部请求，交付报告与证据，无代码变更 |
| WP-D | `sprint13/wp-d-pc` | `eca8730`（干净） | 本轮无跟踪源码改动（typecheck 229→229，0 条落地；`.env`/`dist`/stub 均 gitignored 未提交） |
| WP-G | `sprint13/wp-g-scope` | `eca8730`（干净） | 只读复核，交付报告与证据 |

---

## 2. 相对基线（`eca8730`）变更文件（15 files）

| 文件 | +/− |
| --- | --- |
| `deploy/tests/sprint13/config-guard-cos-probe.cjs` | +143 |
| `deploy/tests/sprint13/db-fingerprint.cjs` | +251 |
| `deploy/tests/sprint13/fp-self-test.cjs` | +380 |
| `deploy/tests/sprint13/wp-b-structure-assert.cjs` | +477 |
| `server/db/audit/t3-schema-compat-audit.json` | +153/−271 |
| `server/services/__tests__/assessmentEventService.unit.test.js` | +144 |
| `server/services/assessmentEventService.js` | +138/−20 |
| `server/services/assessmentScheduler.js` | +11/−16 |
| `server/services/assessmentScoringEngine.js` | +20/−14 |
| `server/services/hazardStatusVocab.js` | +3 |
| `server/services/mobileV1OpsService.js` | +48/−27 |
| `server/services/ruleEngine/__tests__/deductionWriter.unit.test.js` | +50 |
| `server/services/ruleEngine/deductionWriter.js` | +53/−30 |
| `server/sql/pending-approval/20261229_sprint13_assessment_deduction_dedup.sql` | +128 |
| `server/sql/pending-approval/rollback/20261229_sprint13_assessment_deduction_dedup_rollback.sql` | +29 |

逐文件 SHA256：`F:\hse-sprint13\evidence\git-traceability\changed-files-sha256.txt`；numstat：`sprint13-diff-numstat.txt`。

## 3. 补丁可重现性

- `release/patches/sprint13-code.patch` = `git diff eca8730..53933c1`（140,935 字节）。
- 实测：在 `eca8730` 的独立 worktree 上 `git apply --whitespace=nowarn sprint13-code.patch` → exit 0 → `git add -A` → `git write-tree` = `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`，与候选 HEAD tree 一致。

## 4. 未触碰 / 未改写

| 引用 | 值 | 状态 |
| --- | --- | --- |
| `ljt8825-hash/HSE` `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` | 未修改（推送前后一致） |
| PR #7 | head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`，state open，merged=false | 未修改、未合并 |
| Sprint-08..12 分支/证据 | 历史提交与 `F:\hse-sprint08..12` 目录 | 未改写、未覆盖 |
| `G:\hse-dashboard` | — | 未触碰 |
| 生产环境 | — | 零变更 |

- 未做 `push --force`、未改历史、未 rebase 已推送提交。
- 各 WP 分支均只提交到自己的 `sprint13/*` 分支、未 push、未合并到 main。

## 5. 远端传输与公开回读

- 候选分支推送：`git push github integration/hse-sprint13-production-candidate`（日志 `logs/push-sprint13-branch.log`）→ 远端回读 `refs/heads/integration/hse-sprint13-production-candidate` = `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`。
- 公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`，上传前 `main` = `e28b591ef2f0dddd97ba7dca6814d260de306f4c`；以 `base_tree`（`e28b591e` tree）新增 `Sprint-13/…` 单提交，不改动/不删除 `Sprint-08..12` 及其他目录；上传后逐文件回读见 `POST-UPLOAD-VERIFICATION.md`、`upload-result.json`、`remote-verify.json`。

## 6. 证据文件

| 文件 | 说明 |
| --- | --- |
| `F:\hse-sprint13\evidence\git-traceability\git-coordinates-initial.txt` | 启动时远端核验（Sprint-12 远端坐标、HSE main、PR#7、公开仓库 main、Sprint-13 分支 = eca8730） |
| `F:\hse-sprint13\evidence\git-traceability\sprint13-mainline-commits.txt` | 9 个提交的 SHA/父提交/tree/标题 |
| `F:\hse-sprint13\evidence\git-traceability\sprint13-commit-log.txt` | 完整提交说明（`--format=fuller`） |
| `F:\hse-sprint13\evidence\git-traceability\sprint13-diff-numstat.txt` | 逐文件增删行 |
| `F:\hse-sprint13\evidence\git-traceability\changed-files-sha256.txt` | 15 个变更文件在 HEAD 上的 SHA256 |
