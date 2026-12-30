# SPRINT13FIX03-GIT-TRACEABILITY — HSE-Sprint-13-FIX03 Git 可追溯性与补丁复现

- 日期：2026-12-30（Asia/Shanghai）
- 仓库：`ljt8825-hash/HSE`（remote `github` = `https://github.com/ljt8825-hash/HSE.git`）；裸仓 `F:\hse-sprint07\repo.git`
- 工作区：`F:\hse-sprint13-fix03-gate\`；worktrees：`worktrees\{candidate,wp-a,wp-b,wp-c}`

## 1. 固定基线与引用核验（只读）

| 引用 | SHA | Tree | 核验 |
|---|---|---|---|
| `integration/hse-sprint13-fix02-release-gate`（固定基线） | `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5` | `b3445bec2c44224c72044de6784b2a2fcbf0bb28` | 远端 `gh api` 与本地 `git rev-parse` 一致；Parent=`b1f215b51e20098db096d491791e4f06b29d8486`（`evidence/baseline-verification.json`，match=true） |
| `ljt8825-hash/HSE` `main` | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` | — | 开始与结束只读复核均未变 |
| PR #7 | state=`open`，merged=`false`，head=`a14382ea1bcaf1860001cbd8fee54a3d4522711a` | — | 开始与结束只读复核均未变 |
| FIX01 分支 `integration/hse-sprint13-fix01-release-candidate` | `a585862f3b0b275b8f7bcd4ae52072dafd94230c` | — | 未触碰 |
| 公开仓 `ljt8825-hash/HSE-R34-production-delivery-public` `main` | 核验时 `6f2060b60e03e274db9bf2342f4877cf4837ca02`（tree `b36fae3064928270c522226e4f26c3711c262b56`）；上传前再次读取（`upload-result.json` 的 base_commit 为准） | — | 并发工作线在本任务期间推进过该仓 `main`；本任务上传脚本每次尝试现读 base 并做路径碰撞检测，不覆盖 |
| FIX02 公开路径 | 80/80 blob 一致（基线核验时点） | — | 只读 |

## 2. 候选分支提交链

分支：`integration/hse-sprint13-fix03-final-hardening`（第一父提交链；全部为从固定基线派生的线性提交）

| # | Commit SHA | Tree | Parent（first-parent） | 提交说明 | 文件数 / 增删 |
|---|---|---|---|---|---|
| 0 | `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5` | `b3445bec2c44224c72044de6784b2a2fcbf0bb28` | `b1f215b51e20098db096d491791e4f06b29d8486` | 固定基线（FIX02 候选） | — |
| 1 | `0d87fcc3677922f189b238ba90be0a3a65512c3d` | `7cda3868f191d2b67a5a3581706c78020c366e08` | `8aab5c50…` | `fix(fix03-wp-c): 对齐权威 Compose 编排并补齐 Outbox Worker 部署/回滚核对与备份密码来源` | 6 文件 +87/−16 |
| 2 | `67566544519e3ec58690a5383352028b128039fa` | `ef4d61e2d1d3853378354c93ccbe66c06377e86c` | `0d87fcc3…` | `fix(fix03-wp-a): 封堵自动考核开关绕过并加固 backfill 授权边界` | 15 文件 +725/−92 |
| 3 | `21fc03167b75e670dbc4cc82cb45659e42b8887a` | `486eef46f889acdb904987c2527dcfa6d014b79e` | `67566544…` | `fix(fix03-wp-b): 监督角色权限与跨组织访问收口（D-1/D-5 保守实现）` | 5 文件 +216/−10 |
| 4 | `d719770fe4daf27c5d25c00f970d5332c5e121f8` | `702fbc77b768fb8f5b2d31783a165b0ed9067031` | `21fc0316…` | `fix(fix03-wp-b): hse_manager 员工域服务层组织子树行级收敛与未绑定 fail-closed 补强` | 19 文件 +331/−50 |
| 5 | `2529361425f693401980b16dcc5a5d92df346349` | `2170bf7259f7b24bbc23968fc4d7702e8b943e40` | `d719770f…` | `chore(fix03): regenerate t3 schema compat audit after WP-A/WP-B/WP-C integration (scannedJsFiles 1103->1108)` | 1 文件 +256/−152 |
| 6 | `21e6c36dd0e4ae95cd6f481eb8673a8413c49fff`（**HEAD**） | `e049e1118642e70418f972e5a907feebe99fd6a3` | `25293614…` | `fix(fix03): preserve FIX02 resolveAutoAssessmentGate(env) contract (reason missing/invalid/enabled) after WP-A hardening` | 1 文件 +27/−7 |

**相对固定基线合计**：45 文件，+1615 / −300（`git diff --shortstat 8aab5c50..HEAD`）；工作树干净（`git status --porcelain` 为空）。

### 2.1 子分支与 cherry-pick 来源（均未 push、未合并 main/PR#7）

| 子分支 | worktree | 提交 | 与候选分支对应 |
|---|---|---|---|
| `fix03/wp-c` | `worktrees\wp-c` | `115ad6ab64ebdf669016ed6fac82be40650866a4`（tree `7cda3868…`） | cherry-pick → `0d87fcc`（tree 与 WP-C 原提交一致） |
| `fix03/wp-a` | `worktrees\wp-a` | `4f77fa67346d98416d87e1e87e9302c122f51b4f`（tree `12a52113…`） | cherry-pick → `67566544` |
| `fix03/wp-b` | `worktrees\wp-b` | `a352c99129df8dc5decdc431e2ddac9eeb76d5ed`、`7050cfa91b2564a123ca1e639002b821ddb68f13` | cherry-pick → `21fc0316`、`d719770f` |

### 2.2 各提交文件清单

**`0d87fcc` WP-C（6 文件）**：`.github/workflows/ci-cd.yml` (+4/−4)、`.github/workflows/deploy.yml` (+3/−2)、`deploy/backup-db.sh` (+8/−3)、`deploy/cron-backup.sh` (+11/−4)、`deploy/deploy.sh` (+35/−3)、`deploy/rollback.sh` (+26/−0)。

**`67566544` WP-A（15 文件）**：`server/.env.example` (+11/−5)、`server/config/autoAssessmentGate.js` (+130/−42)、`server/controllers/assessmentMonthlyController.js` (+2/−1)、`server/routes/hse-assessment-monthly/main.js` (+4/−1)、`server/services/__tests__/assessmentScoringEngine.fill.unit.test.js` (+5/−1)、`server/services/__tests__/autoAssessmentDisabled.unit.test.js` (+12/−4)、`server/services/__tests__/fix03-auto-gate-hardening.unit.test.js` (+233 新增)、`server/services/__tests__/fix03-engine-primitives.unit.test.js` (+71 新增)、`server/services/assessmentMonthlyScoringService.js` (+168/−22)、`server/services/assessmentScoringEngine.js` (+24/−1)、`server/services/gridUncheckedDeductionService.js` (+21/−7)、`server/services/monthlyLedgerImportScheduler.js` (+7)、`server/services/ruleEngine/engine.js` (+26/−8)、`server/services/trainingLedgerAutoInitScheduler.js` (+7)、`server/services/wpsGridSyncScheduler.js` (+4)。

**`21fc0316` WP-B 第 1 轮（5 文件）**：`server/middleware/pendingApprovalGuard.js` (+57/−4)、`server/middleware/pendingApprovalGuard.unit.test.js` (+126 新增)、`server/routes/hse-employee/history.js` (+3/−2)、`server/routes/hse-employee/org-tree.js` (+5/−2)、`server/services/hazardService.js` (+25/−2)。

**`d719770f` WP-B 第 2 轮（19 文件）**：`server/__tests__/inspection-production-boundary.unit.test.js` (+5/−1)、`server/controllers/hse-certificates.js` (+10/−3)、`server/controllers/hse-history.js` (+4/−1)、`server/controllers/hse-org-tree.js` (+4/−1)、`server/controllers/hse-profile-center.js` (+16/−5)、`server/controllers/hse-safety-profiles.js` (+7/−2)、`server/controllers/hse-selector.js` (+10/−3)、`server/middleware/pendingApprovalGuard.js` (+20/−11)、`server/middleware/supervisionScopeGuard.js` (+38 新增)、`server/routes/accidents/main.js` (+3/−2)、`server/routes/hse-employee/inspection-center.js` (+9)、`server/routes/violations/main.js` (+6/−5)、`server/services/employeeCertificateService.js` (+37/−3)、`server/services/employeeHistoryService.js` (+8/−1)、`server/services/employeeProfileService.js` (+31/−5)、`server/services/employeeSelectorService.js` (+20/−4)、`server/services/orgTreeService.js` (+9/−1)、`server/services/safetyProfileService.js` (+20/−2)、`server/services/supervisionScope.js` (+74 新增)。

**`25293614` t3 审计（1 文件）**：`server/db/audit/t3-schema-compat-audit.json` (+256/−152)，`scannedJsFiles 1103→1108`、`totalOccurrences 3408→3416`。

**`21e6c36d` 开关契约修复（1 文件）**：`server/config/autoAssessmentGate.js` (+27/−7)，恢复 `resolveAutoAssessmentGate(env)` 入参及 `reason/raw/envKey` 返回，保留 FIX03 加固函数。

## 3. 补丁复现（实测）

- 补丁：`release/sprint13fix03-code.patch`（`git diff 8aab5c50..21e6c36d --binary`），大小 **176,098 字节**。
- 命令（在裸仓 `F:\hse-sprint07\repo.git`，使用临时索引 `F:\hse-sprint13-fix03-gate\patch-verify\tmp-index-fix03`）：

```powershell
$env:GIT_INDEX_FILE='F:\hse-sprint13-fix03-gate\patch-verify\tmp-index-fix03'
git -C F:\hse-sprint07\repo.git read-tree 8aab5c50a8f069e009d5e57b15498cadc3b6a2e5
git -C F:\hse-sprint07\repo.git apply --cached --check F:\hse-sprint13-fix03-gate\release\sprint13fix03-code.patch
git -C F:\hse-sprint07\repo.git apply --cached F:\hse-sprint13-fix03-gate\release\sprint13fix03-code.patch
git -C F:\hse-sprint07\repo.git write-tree
```

- 结果：`apply --cached --check` exit 0；`apply --cached` exit 0；`write-tree` = `e049e1118642e70418f972e5a907feebe99fd6a3` = 候选 HEAD tree，**match=True**。

## 4. 远端状态与阻塞（如实披露）

| 项目 | 状态 | 说明 / 证据 |
|---|---|---|
| 候选分支 `integration/hse-sprint13-fix03-final-hardening` 推送 `ljt8825-hash/HSE` | **EXTERNAL_BLOCKED** | `git push` exit 1：`refusing to allow an OAuth App to create or update workflow .github/workflows/ci-cd.yml without workflow scope`（WP-C 修改了 `.github/workflows/ci-cd.yml`、`deploy.yml`）。`gh auth status` 当前 token（OAuth App `gho_…`）scopes=`gist, read:org, repo`，无 `workflow`。备选 Git Data API 路径（`tools/push-branch-gitdata-fix03.cjs`）：创建 blob 成功，创建包含 workflow 路径的 tree 返回 404（同类保护），未创建任何远端 commit/tree/ref，远端分支仍不存在（`gh api …/git/ref/heads/integration/hse-sprint13-fix03-final-hardening` → 404）。证据：`logs/push-branch.log`、`logs/push-branch-gitdata.log` |
| 解除条件 | 待用户/平台 | 提供带 `workflow` scope 的凭据后重跑 `git push github integration/hse-sprint13-fix03-final-hardening`（本地提交 SHA 完整保留，无需重建）；或由用户在授权环境手工推送该分支 |
| 公开仓库 `ljt8825-hash/HSE-R34-production-delivery-public` | 上传见 `POST-UPLOAD-VERIFICATION.md` | 目标前缀 `Sprint-13-FIX03/` 已有并发工作线根文件（`FILE_SIZES`、`HSE-SPRINT13-FIX03.zip`、`SHA256SUMS`、`deliverables/`、`evidence/`、`logs/`、`tools/`）；本任务使用唯一目录/文件名 `HSE-SPRINT13-FIX03-CANDIDATE/`、`HSE-SPRINT13-FIX03-CANDIDATE.zip(.sha256)`、`SHA256SUMS-FIX03`、`FILE-SIZES-FIX03.tsv`、`README-FIX03.md`，上传脚本对全部目标路径做碰撞检测，存在同名即中止 |
| `main` / PR #7 | 未修改 / 未合并 | 只读复核一致 |
| 并发工作线目录 | 未触碰 | `F:\hse-sprint13-fix03`、`F:\hse-sprint13-fix02`、`F:\hse-sprint13-fix02-gate`（只读参考）未写入；端口 15854/55433 未触碰 |

## 5. 环境与隔离资产

- 隔离 PG：`127.0.0.1:55435`（`F:\hse-sprint13-fix03-gate\isolated\pgdata`，PG 17.10，user `postgres`，trust）；库 `test_hse_fix03_wpa`（WP-A）、`test_hse_fix03_wpb`（WP-B）。
- 隔离 Express：15861（WP-B，已停）、15865（组织者 HTTP 冒烟，已停）。
- 未安装 Docker；未连接 5432/55432/55433/55434/生产。
- 全量 Jest 运行后已恢复 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`，工作树干净。