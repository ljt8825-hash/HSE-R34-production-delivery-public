$ErrorActionPreference = 'Stop'
$repo = 'F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01'
$delivery = 'F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01'
$root = 'F:\hse-local-test'
$stageRoot = Join-Path $root 'deliverables\upload-staging'
$stage = Join-Path $stageRoot 'EXTERNAL-GATE-HANDOFF-01'
$branchExpected = 'integration/hse-external-gate-handoff-01'
$fixedCode = '8370f5c59f39ab80667ddda64691bdde61f75862'
$fixedDocs = '917cd34771dc063c3ff6d00f5cd906252d3fd2ba'
$bif02Head = '6b16b47fd60f37a439ec71f79b38190dfc1b981e'
$headExpected = 'edfbbcf847a766278a59b90e95be9c3955522c43'
$treeExpected = '0ab7979f0b197a3a62d0dd86da96a52eb6d4f5b9'

$branch = (git -C $repo branch --show-current).Trim()
$head = (git -C $repo rev-parse HEAD).Trim()
$tree = (git -C $repo rev-parse 'HEAD^{tree}').Trim()
$parent = (git -C $repo rev-parse 'HEAD^').Trim()
$statusShort = ((git -C $repo status --short) -join "`n").Trim()
if ($branch -ne $branchExpected) { throw "Unexpected branch: $branch" }
if ($statusShort.Length -ne 0) { throw "Working tree not clean: $statusShort" }
if ($head -ne $headExpected) { throw "Unexpected HEAD: $head" }
if ($tree -ne $treeExpected) { throw "Unexpected tree: $tree" }
if ($parent -ne $bif02Head) { throw "Unexpected parent: $parent" }

# Generate environment/scope metadata into delivery evidence
$envJson = [ordered]@{
  task = 'HSE-EXTERNAL-GATE-HANDOFF-01'
  generatedAt = (Get-Date -Format o)
  repository = 'ljt8825-hash/HSE'
  publicEvidenceRepository = 'ljt8825-hash/HSE-R34-production-delivery-public'
  publicUploadPrefix = 'Production-Acceleration-01/EXTERNAL-GATE-HANDOFF-01'
  branch = $branch
  worktree = $repo
  worktreeStatus = 'clean'
  pushedToHseRemote = $false
  baselines = [ordered]@{
    fixedCodeBaseline = $fixedCode
    fixedCodeTree = '393864a39e0ecd09949855c193548c34c0e317dd'
    fixedDocsBaseline = $fixedDocs
    fixedDocsTree = '404bcefe6136c10232e2903aace7cdc4fea45fd5'
    bif02FinalHead = $bif02Head
    bif02FinalTree = 'eb101dd687c8b6a92746671901183d98316b359e'
    bif02FinalParent = 'af6d8fed7ed95cfaa060b8a1b9938565b3fd70bf'
  }
  finalCoordinates = [ordered]@{ head = $head; tree = $tree; parent = $parent; subject = 'fix(e2e): isolate BIF-02 cleanup with run-scoped accounts' }
  diff = [ordered]@{
    handoffDelta = [ordered]@{ range = "$bif02Head..$head"; filesChanged = 3; insertions = 179; deletions = 181; files = @('M server/__tests__/e2e/hazardBusinessLoop.e2e.test.js', 'M server/db/audit/t3-schema-compat-audit.json', 'M 安全看板vben/apps/web-naive/e2e/hazard-business-loop.spec.ts') }
    cumulativeFromFixedCode = [ordered]@{ range = "$fixedCode..$head"; filesChanged = 9; insertions = 1346; deletions = 39; note = 'includes fixed docs baseline 917cd347 file docs/business-integration-frontend-01/TEST_REPORT.md, BIF-02 changes and handoff commit delta' }
  }
  status = [ordered]@{ execution = 'COMPLETED'; finalStatusDetail = 'COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE'; technical = 'PASS_WITH_GAPS'; production = 'PRODUCTION_NOT_READY'; releaseApprovalEligible = $false; productionChanges = 'none'; evidenceReceivedCount = 0; blockersClosed = 0; gatesClosed = 0 }
  host = 'Windows 11 local; Node v22.23.2; pnpm; isolated PostgreSQL 17.10 at 127.0.0.1:55437 synthetic test_* DB; local Express 127.0.0.1:5800 (browser full rerun not executed); no production access'
  tests = [ordered]@{
    serverFullJest = [ordered]@{ result = 'PASS'; suites = 173; tests = 2857; passed = 2857; failed = 0; snapshots = 0; time = '248.439 s'; testedHead = $head; log = 'logs/final-jest.log' }
    t3WpsRegression = [ordered]@{ result = 'PASS'; suites = 2; tests = 67; passed = 67; failed = 0; time = '27.634 s'; log = 'logs/t3-wps-regression.log' }
    apiE2eSequential = [ordered]@{ result = 'PASS'; runs = 2; testsPerRun = 3; passedPerRun = 3; residualAllZero = $true; logs = @('logs/api-e2e-run1.log', 'logs/api-e2e-run2.log') }
    parallelCleanupProof = [ordered]@{ result = 'PASS'; childrenPass = $true; sentinelIntact = $true; ownRunLeftoversAllZero = $true; sentinelFixtureRemoved = $true; evidence = 'logs/parallel-cleanup-proof.json' }
    browserE2e = [ordered]@{ listCompile = 'PASS 1 file / 4 tests'; log = 'logs/browser-e2e/playwright-list.log'; fullRerunOnFinalCandidate = 'NOT_RUN'; reason = 'Vite dev server did not listen on 5174; background task stopped'; historicalBif02Result = '4/4 PASS bound to af6d8fed (not final candidate rerun)' }
    frontendTypecheck = [ordered]@{ result = 'FAIL'; baselineExitCode = 2; baselineErrors = 229; candidateExitCode = 2; candidateErrors = 229; classification = 'historicalExisting=229, introducedThisRound=0, undetermined=0, errorsInModifiedFiles=0'; report = 'analysis/TS-BASELINE-COMPARISON-REPORT.md' }
    dbaSqlLocalSyntheticValidation = [ordered]@{ result = 'PASS'; exitZeroFiles = 7; totalFiles = 7; database = '127.0.0.1:55437/test_bif_02_browser_e2e'; log = 'packages/dba-readonly-evidence/logs/sql-syntax-validation.log'; note = 'local synthetic DB only; NOT production evidence' }
    opsStaticReadonlyScan = [ordered]@{ result = 'PASS'; bashSyntaxCheck = 'NOT_RUN'; reason = 'Windows bundled bash.exe is WSL stub without installed distro'; log = 'packages/ops-readonly-evidence/logs/static-readonly-check.log' }
    backupDrillStaticScan = [ordered]@{ result = 'PASS_WITH_GAPS'; bashSyntaxCheck = 'NOT_RUN'; log = 'packages/backup-pitr-recovery-drill/logs/static-readonly-check.log' }
    consistencyCheck = [ordered]@{ result = 'PASS'; evidence = 'evidence/CONSISTENCY-CHECK.json'; log = 'logs/consistency-scan.log' }
  }
  productionGates = [ordered]@{
    blockersTotal = 13
    hardBlockers = 12
    hardBlockerIds = @('B-01','B-02','B-03','B-04','B-05','B-06','B-07','B-08','B-09','B-10','B-11','B-12')
    openHardBlockers = 12
    nonBlockingDisclosure = @('B-13')
    gatesTotal = 7
    gatesOpen = 7
    closedBlockers = 0
    closedGates = 0
    minimumPcFirstRelease = [ordered]@{ unavoidableHardGateCount = 8; unavoidableHardGateIds = @('B-01','B-02','B-03','B-04','B-09','B-10','B-11','B-12'); conditionalIds = @('B-05','B-06','B-07','B-08'); conditionalWaiversSigned = 0 }
    fullSystemRelease = [ordered]@{ hardGateCount = 12; openHardGateCount = 12; conditionallyAvoidable = 0 }
  }
  businessDecisions = [ordered]@{ total = 12; undecided = 12; signed = 0; signatureFieldsBlank = $true; register = 'packages/business-owner-decisions/DECISION-REGISTER.json' }
  notExecuted = @(
    'production PostgreSQL connection/read/DDL/DML/migration/backfill/backup-restore drill',
    'production server or cloud console access; certificate/nginx/process/port/old-entry collection',
    'production deploy/restart/traffic switch/rollback/nginx/cloudflare/certificate/env/worker/cron changes',
    'cloud backup/PITR/retention confirmation and isolated restore drill',
    'full browser E2E rerun on final candidate (spec list compile 4 tests only; historical BIF-02 4/4 bound af6d8fed)',
    'legacy 25 test debt remediation; 229 typecheck baseline debt fix; test_bif_01_hazard_e2e_v2 residue cleanup',
    'business decision signatures (12/12 UNDECIDED); independent acceptance report; user release approval',
    'pushing HSE business code/branch; modifying main/PR #7/G:\hse-dashboard/D:\WeChatProjects\miniprogram-1; installing Docker/WSL/new dependencies'
  )
  protectedBoundaries = @(
    'main and PR #7 not modified',
    'HSE business code/branch not pushed to remote',
    'G:\hse-dashboard and D:\WeChatProjects\miniprogram-1 not modified',
    'no production DB connection/read/write/DDL/DML/backfill',
    'no production deploy/restart/traffic switch/rollback/config change',
    'no new dependencies/Docker/WSL installed',
    'all DB evidence from isolated test_* synthetic DBs on 127.0.0.1:55437',
    'materials prepared are not production evidence; no blocker/gate marked received/verified/closed',
    'public upload security-scanned; synthetic fixtures documented separately'
  )
}
$envPath = Join-Path $delivery 'evidence\ENVIRONMENT-AND-SCOPE.json'
New-Item -ItemType Directory -Force -Path (Join-Path $delivery 'evidence') | Out-Null
[System.IO.File]::WriteAllText($envPath, ($envJson | ConvertTo-Json -Depth 16), [System.Text.UTF8Encoding]::new($false))

# Re-run consistency check after final evidence docs are present
& (Join-Path $delivery 'scripts\verify-consistency.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Consistency check failed' }

# Build staging directory
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage, (Join-Path $stage 'analysis'), (Join-Path $stage 'evidence'), (Join-Path $stage 'logs'), (Join-Path $stage 'packages'), (Join-Path $stage 'scripts'), (Join-Path $stage 'git'), (Join-Path $stage 'patches') | Out-Null

Copy-Item -LiteralPath (Join-Path $delivery 'FINAL-INTEGRATION-REPORT.md') -Destination (Join-Path $stage 'FINAL-INTEGRATION-REPORT.md') -Force
Copy-Item -LiteralPath (Join-Path $delivery 'README.md') -Destination (Join-Path $stage 'README.md') -Force
Copy-Item -Path (Join-Path $delivery 'analysis\*') -Destination (Join-Path $stage 'analysis') -Recurse -Force
Copy-Item -Path (Join-Path $delivery 'evidence\*') -Destination (Join-Path $stage 'evidence') -Recurse -Force
Copy-Item -Path (Join-Path $delivery 'logs\*') -Destination (Join-Path $stage 'logs') -Recurse -Force
Copy-Item -Path (Join-Path $delivery 'packages\*') -Destination (Join-Path $stage 'packages') -Recurse -Force
Copy-Item -Path (Join-Path $delivery 'scripts\*') -Destination (Join-Path $stage 'scripts') -Recurse -Force

# Git coordinates and patches
$gitDir = Join-Path $stage 'git'
$coords = @(
  'Task: HSE-EXTERNAL-GATE-HANDOFF-01',
  "GeneratedAt: $(Get-Date -Format o)",
  'Repository: ljt8825-hash/HSE',
  "Branch: $branch",
  "FixedCodeBaseline: $fixedCode",
  'FixedCodeBaselineTree: 393864a39e0ecd09949855c193548c34c0e317dd',
  "FixedDocsBaseline: $fixedDocs",
  'FixedDocsBaselineTree: 404bcefe6136c10232e2903aace7cdc4fea45fd5',
  "Bif02FinalHead: $bif02Head",
  'Bif02FinalTree: eb101dd687c8b6a92746671901183d98316b359e',
  'Bif02FinalParent: af6d8fed7ed95cfaa060b8a1b9938565b3fd70bf',
  "FinalHead: $head",
  "FinalTree: $tree",
  "FinalParent: $parent",
  'FinalSubject: fix(e2e): isolate BIF-02 cleanup with run-scoped accounts',
  'WorkingTreeStatusAtPacking: clean',
  'PushedToHseRemote: no',
  'ProductionChanges: none',
  'ProductionStatus: PRODUCTION_NOT_READY',
  'UploadPrefix: Production-Acceleration-01/EXTERNAL-GATE-HANDOFF-01',
  '',
  'Handoff delta 6b16b47f..HEAD diff stat:',
  (git -C $repo diff --stat "$bif02Head..$head"),
  '',
  'Handoff delta name-status:',
  (git -C $repo diff --name-status "$bif02Head..$head"),
  '',
  'Cumulative 8370f5c5..HEAD diff stat:',
  (git -C $repo diff --stat "$fixedCode..$head"),
  '',
  'Cumulative name-status:',
  (git -C $repo diff --name-status "$fixedCode..$head"),
  '',
  'Commit log 8370f5c5..HEAD (newest first):',
  (git -C $repo log --format='%H|%T|%P|%s' "$fixedCode..$head")
)
[System.IO.File]::WriteAllText((Join-Path $gitDir 'GIT_COORDINATES.txt'), (($coords -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
foreach ($pair in @(
  @('GIT_LOG.txt', (git -C $repo log --format='%H|%T|%P|%s' "$fixedCode..$head")),
  @('GIT_DIFF_STAT.txt', (git -C $repo diff --stat "$bif02Head..$head")),
  @('GIT_CHANGED_FILES.txt', (git -C $repo diff --name-status "$bif02Head..$head")),
  @('GIT_CUMULATIVE_DIFF_STAT.txt', (git -C $repo diff --stat "$fixedCode..$head")),
  @('GIT_CUMULATIVE_CHANGED_FILES.txt', (git -C $repo diff --name-status "$fixedCode..$head"))
)) {
  [System.IO.File]::WriteAllText((Join-Path $gitDir $pair[0]), (($pair[1] -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
}
[System.IO.File]::WriteAllText((Join-Path $gitDir 'COMMIT_HANDOFF.txt'), (((git -C $repo show --stat --format='%H|%T|%P|%s' $head) -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText((Join-Path $stage 'patches\01-HANDOFF-E2E-ISOLATION.patch'), (((git -C $repo diff "$bif02Head..$head" --binary) -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText((Join-Path $stage 'patches\ALL-FROM-FIXED-CODE-BASELINE.patch'), (((git -C $repo diff "$fixedCode..$head" --binary) -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))

$all = Get-ChildItem -LiteralPath $stage -Recurse -File
Write-Output "STAGED files=$($all.Count) bytes=$(($all | Measure-Object Length -Sum).Sum)"
Write-Output "COORDINATES HEAD=$head TREE=$tree BRANCH=$branch"
