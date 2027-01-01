param(
  [string]$Root = 'F:\hse-production-acceleration-01\deliveries\external-gate-handoff-01',
  [string]$Worktree = 'F:\hse-production-acceleration-01\worktrees\external-gate-handoff-01'
)
$ErrorActionPreference = 'Stop'
$checks = [System.Collections.Generic.List[object]]::new()
function Add-Check([string]$id, [string]$name, [bool]$pass, [string]$detail) {
  $checks.Add([ordered]@{ id = $id; name = $name; pass = $pass; detail = $detail })
}
function Read-Text([string]$rel) { Get-Content -LiteralPath (Join-Path $Root $rel) -Raw -Encoding UTF8 }

# 1. JSON parse
$jsonFiles = @(Get-ChildItem -LiteralPath $Root -Recurse -File -Include '*.json' | Where-Object { $_.FullName -notmatch '\\evidence\\CONSISTENCY-CHECK\.json$' -and $_.FullName -notmatch '\\evidence\\SECURITY_SCAN\.json$' })
foreach ($f in $jsonFiles) {
  try { $null = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json; Add-Check ('JSON:' + $f.FullName.Substring($Root.Length + 1)) 'JSON parse' $true 'parsed' }
  catch { Add-Check ('JSON:' + $f.FullName.Substring($Root.Length + 1)) 'JSON parse' $false $_.Exception.Message }
}

# 2. Corrected register
$regPath = Join-Path $Root 'packages\bif02-corrected\F-PRODUCTION-GO-LIVE-BLOCKER-REGISTER.json'
if (Test-Path -LiteralPath $regPath) {
  $reg = Get-Content -LiteralPath $regPath -Raw -Encoding UTF8 | ConvertFrom-Json
  Add-Check 'REG-COUNT' '修正版登记册 13 项 B-01~B-13' (($reg.blockers.Count -eq 13) -and (($reg.blockers.id -join ',') -eq 'B-01,B-02,B-03,B-04,B-05,B-06,B-07,B-08,B-09,B-10,B-11,B-12,B-13')) ('count=' + $reg.blockers.Count)
  $hard = @($reg.blockers | Where-Object { $_.blocksProductionGoLive }).Count
  $b13 = $reg.blockers | Where-Object { $_.id -eq 'B-13' }
  Add-Check 'REG-HARD' 'B-01~B-12 阻断、B-13 不阻断' (($hard -eq 12) -and (-not $b13.blocksProductionGoLive)) ('hard=' + $hard + ' B13blocks=' + $b13.blocksProductionGoLive)
  Add-Check 'REG-COORD' '登记册固定基线与最终候选坐标正确' (($reg.baseline.fixedCodeBaseline -eq '8370f5c59f39ab80667ddda64691bdde61f75862') -and ($reg.baseline.fixedDocsBaseline -eq '917cd34771dc063c3ff6d00f5cd906252d3fd2ba') -and ($reg.baseline.finalHead -eq '6b16b47fd60f37a439ec71f79b38190dfc1b981e') -and ($reg.baseline.finalTree -eq 'eb101dd687c8b6a92746671901183d98316b359e')) 'baseline fields checked'
  Add-Check 'REG-STATUS' '登记册生产状态 NOT_READY 且不可进入发布审批' (($reg.status.production -eq 'PRODUCTION_NOT_READY') -and (-not $reg.status.eligibleForProductionReleaseApproval)) ('production=' + $reg.status.production + ' eligible=' + $reg.status.eligibleForProductionReleaseApproval)
} else { Add-Check 'REG-MISSING' '修正版登记册存在' $false 'missing' }

# 3. Ledger JSON
$ledgerPath = Join-Path $Root 'analysis\F-UNIQUE-PRODUCTION-GATE-LEDGER.json'
$ledger = Get-Content -LiteralPath $ledgerPath -Raw -Encoding UTF8 | ConvertFrom-Json
$allowed = @('NOT_STARTED','WAITING_FOR_OWNER','EVIDENCE_RECEIVED','INDEPENDENTLY_VERIFIED','CLOSED')
$bids = $ledger.blockers.id -join ','
Add-Check 'LEDGER-BLOCKS' '台账含 B-01~B-13 共 13 项' (($ledger.blockers.Count -eq 13) -and ($bids -eq 'B-01,B-02,B-03,B-04,B-05,B-06,B-07,B-08,B-09,B-10,B-11,B-12,B-13')) ('count=' + $ledger.blockers.Count)
$gids = $ledger.gates.id -join ','
Add-Check 'LEDGER-GATES' '台账含 G-1~G-7 共 7 门禁' (($ledger.gates.Count -eq 7) -and ($gids -eq 'G-1,G-2,G-3,G-4,G-5,G-6,G-7')) ('count=' + $ledger.gates.Count)
$badStates = @($ledger.blockers | Where-Object { $_.currentStatus -notin $allowed }) + @($ledger.gates | Where-Object { $_.currentStatus -notin $allowed })
Add-Check 'LEDGER-STATE-VOCAB' '全部状态在允许五值内' ($badStates.Count -eq 0) ('invalid=' + $badStates.Count)
$closedB = @($ledger.blockers | Where-Object { $_.currentStatus -in @('EVIDENCE_RECEIVED','INDEPENDENTLY_VERIFIED','CLOSED') }).Count
$closedG = @($ledger.gates | Where-Object { $_.currentStatus -in @('EVIDENCE_RECEIVED','INDEPENDENTLY_VERIFIED','CLOSED') }).Count
Add-Check 'LEDGER-NO-FALSE-CLOSURE' '无阻断/门禁被标为已收证/已独立复核/已关闭' (($closedB -eq 0) -and ($closedG -eq 0)) ('blockers=' + $closedB + ' gates=' + $closedG)
$missingFields = @()
foreach ($b in $ledger.blockers) {
  foreach ($k in @('responsibleParties','prerequisites','minimumClosureSteps','acceptanceCriteria','closureEvidenceRequired')) {
    if (-not $b.$k -or @($b.$k).Count -eq 0) { $missingFields += ($b.id + ':' + $k) }
  }
}
foreach ($g in $ledger.gates) {
  foreach ($k in @('responsibleParties','prerequisites','minimumClosureSteps','acceptanceCriteria')) {
    if (-not $g.$k -or @($g.$k).Count -eq 0) { $missingFields += ($g.id + ':' + $k) }
  }
}
Add-Check 'LEDGER-FIELDS' '每项阻断/门禁均有责任方/前置/最小解除步骤/验收标准' ($missingFields.Count -eq 0) ('missing=' + ($missingFields -join ';'))
Add-Check 'LEDGER-SUMMARY' '汇总=13项/12硬阻断/0关闭/7门禁/最小PC 8不可规避/完整12硬门禁' (($ledger.summary.blockersTotal -eq 13) -and ($ledger.summary.hardBlockersFullRelease -eq 12) -and ($ledger.summary.closedBlockers -eq 0) -and ($ledger.summary.gatesTotal -eq 7) -and ($ledger.summary.openGates -eq 7) -and ($ledger.summary.minimalPcFirstRelease.unavoidableHardGateCount -eq 8) -and ($ledger.summary.fullSystemRelease.hardGateCount -eq 12)) 'summary fields checked'
Add-Check 'LEDGER-STATUS' '台账生产状态 PRODUCTION_NOT_READY 且 eligible=false' (($ledger.productionStatus -eq 'PRODUCTION_NOT_READY') -and (-not $ledger.eligibleForProductionReleaseApproval)) ('production=' + $ledger.productionStatus + ' eligible=' + $ledger.eligibleForProductionReleaseApproval)
$minIds = @($ledger.blockers | Where-Object { $_.blocksMinimalPcFirstRelease -eq 'YES' } | ForEach-Object { $_.id }) -join ','
Add-Check 'LEDGER-MIN-PC' '最小 PC 不可规避硬门禁与汇总一致（8项）' ($minIds -eq 'B-01,B-02,B-03,B-04,B-09,B-10,B-11,B-12') ('ids=' + $minIds)

# 4. DBA package
$dbaDir = Join-Path $Root 'packages\dba-readonly-evidence'
$sqlFiles = @(Get-ChildItem -LiteralPath (Join-Path $dbaDir 'sql') -File -Filter '*.sql')
Add-Check 'DBA-SQL-COUNT' 'DBA 7 个 SQL 文件' ($sqlFiles.Count -eq 7) ('count=' + $sqlFiles.Count)
$dbaLog = Get-Content -LiteralPath (Join-Path $dbaDir 'logs\sql-syntax-validation.log') -Raw -Encoding UTF8
$exit0 = ([regex]::Matches($dbaLog, '(?m)^exit=0')).Count
$errNone = ([regex]::Matches($dbaLog, '(?m)^error_lines: none')).Count
Add-Check 'DBA-LOCAL-SYNTAX' 'DBA 本机合成库验证 7/7 exit=0 且 error_lines none' (($exit0 -eq 7) -and ($errNone -eq 7)) ('exit0=' + $exit0 + ' errornone=' + $errNone)
Add-Check 'DBA-NONPROD-DISCLAIMER' 'DBA 日志声明本机验证!=生产证据' ($dbaLog -match 'local syntax validation PASS != production evidence') 'disclaimer present'
$dbaSqlText = ($sqlFiles | ForEach-Object { Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8 }) -join "`n"
$dbaWrite = [regex]::IsMatch($dbaSqlText, '(?i)\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|DROP\s+TABLE|ALTER\s+TABLE|CREATE\s+TABLE|TRUNCATE)\b')
Add-Check 'DBA-READONLY-SQL' 'DBA SQL 无写操作关键字（仅 SELECT/诊断）' (-not $dbaWrite) ('writeKeywordFound=' + $dbaWrite)

# 5. Ops package
$opsDir = Join-Path $Root 'packages\ops-readonly-evidence'
$opsFiles = @(Get-ChildItem -LiteralPath $opsDir -Recurse -File)
Add-Check 'OPS-FILES' '运维包 14 个文件' ($opsFiles.Count -eq 14) ('count=' + $opsFiles.Count)
$opsChecklists = @(Get-ChildItem -LiteralPath (Join-Path $opsDir 'checklists') -File -Filter '*.md')
Add-Check 'OPS-CHECKLISTS' '运维 8 份检查清单存在' ($opsChecklists.Count -eq 8) ('count=' + $opsChecklists.Count)
$opsLog = Get-Content -LiteralPath (Join-Path $opsDir 'logs\static-readonly-check.log') -Raw -Encoding UTF8
Add-Check 'OPS-STATIC-LOG' '运维静态扫描四项 PASS 且 bash -n NOT_RUN 已记录' (($opsLog -match '\[forbidden-commands\] PASS') -and ($opsLog -match '\[hardcoded-ip\] PASS') -and ($opsLog -match '\[secrets\] PASS') -and ($opsLog -match '\[write-boundary\] PASS') -and ($opsLog -match '\[bash -n\] NOT_RUN')) 'static log tokens checked'
$opsScript = Get-Content -LiteralPath (Join-Path $opsDir 'collect-ops-readonly.sh') -Raw -Encoding UTF8
$opsForbidden = [regex]::IsMatch($opsScript, '(?m)\b(systemctl\s+(start|stop|restart|reload|daemon-reload)|nginx\s+-s\s+reload|sed\s+-i|rm\s+-|kill\s|pkill\s|chmod\s|chown\s)')
Add-Check 'OPS-NO-MUTATION' '运维采集脚本无变更类命令' (-not $opsForbidden) ('forbiddenFound=' + $opsForbidden)

# 6. Backup package
$bkDir = Join-Path $Root 'packages\backup-pitr-recovery-drill'
$bkFiles = @(Get-ChildItem -LiteralPath $bkDir -Recurse -File)
Add-Check 'BACKUP-FILES' '备份演练包 8 个文件' ($bkFiles.Count -eq 8) ('count=' + $bkFiles.Count)
$bkLog = Get-Content -LiteralPath (Join-Path $bkDir 'logs\static-readonly-check.log') -Raw -Encoding UTF8
Add-Check 'BACKUP-LOG' '备份静态检查 PASS_WITH_GAPS 且生产 NOT_READY' (($bkLog -match 'PASS_WITH_GAPS') -and ($bkLog -match 'PRODUCTION_NOT_READY') -and ($bkLog -match 'bash')) 'tokens checked'

# 7. Business decision package
$decPath = Join-Path $Root 'packages\business-owner-decisions\DECISION-REGISTER.json'
$dec = Get-Content -LiteralPath $decPath -Raw -Encoding UTF8 | ConvertFrom-Json
$undecided = @($dec.decisions | Where-Object { $_.status -eq 'UNDECIDED' }).Count
$signedCount = @($dec.decisions | Where-Object { $_.signature.businessOwner -or $_.signature.date }).Count
Add-Check 'DEC-COUNT' '业务决策 12 项且全部 UNDECIDED' (($dec.decisions.Count -eq 12) -and ($undecided -eq 12) -and ($signedCount -eq 0)) ('count=' + $dec.decisions.Count + ' undecided=' + $undecided + ' signed=' + $signedCount)

# 8. Technical logs and git
$jestLog = Get-Content -LiteralPath (Join-Path $Root 'logs\final-jest.log') -Raw -Encoding UTF8
Add-Check 'JEST-FINAL' '最终候选全量 Jest 173/173 suites、2857/2857 tests 通过' (($jestLog -match 'Test Suites:\s+173 passed, 173 total') -and ($jestLog -match 'Tests:\s+2857 passed, 2857 total')) 'summary matched'
$t3Log = Get-Content -LiteralPath (Join-Path $Root 'logs\t3-wps-regression.log') -Raw -Encoding UTF8
Add-Check 'T3-WPS' 'T3/WPS 回归 2/2 suites、67/67 tests 通过' (($t3Log -match 'Test Suites:\s+2 passed, 2 total') -and ($t3Log -match 'Tests:\s+67 passed, 67 total')) 'summary matched'
$api1 = Get-Content -LiteralPath (Join-Path $Root 'logs\api-e2e-run1.log') -Raw -Encoding UTF8
$api2 = Get-Content -LiteralPath (Join-Path $Root 'logs\api-e2e-run2.log') -Raw -Encoding UTF8
Add-Check 'API-E2E' 'API E2E 两次顺序运行均 3/3 passed' (($api1 -match 'Tests:\s+3 passed, 3 total') -and ($api2 -match 'Tests:\s+3 passed, 3 total')) 'both runs matched'
$pc = Get-Content -LiteralPath (Join-Path $Root 'logs\parallel-cleanup-proof.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Add-Check 'PARALLEL-PROOF' '并发清理隔离证明 result=PASS、子进程通过、哨兵完整、自身无残留' (($pc.result -eq 'PASS') -and $pc.checks.childrenPass -and $pc.checks.sentinelIntactAfterParallelCleanup -and $pc.checks.noOwnLeftovers -and $pc.checks.sentinelFixtureRemoved -and ($pc.checks.ownRunLeftovers.runUsers -eq 0) -and ($pc.checks.ownRunLeftovers.runHazards -eq 0) -and ($pc.checks.ownRunLeftovers.runAudits -eq 0) -and ($pc.checks.ownRunLeftovers.runLoginAttempts -eq 0)) ('result=' + $pc.result + ' sentinelIntact=' + $pc.checks.sentinelIntactAfterParallelCleanup)
$pwList = Get-Content -LiteralPath (Join-Path $Root 'logs\browser-e2e\playwright-list.log') -Raw -Encoding UTF8
Add-Check 'PW-LIST' '浏览器 spec 编译列出 4 tests（非完整重跑）' ($pwList -match '4 tests') '4 tests listed'
$ts = Get-Content -LiteralPath (Join-Path $Root 'analysis\TS-BASELINE-COMPARISON-REPORT.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Add-Check 'TS-BASELINE' 'TS 对照：基线 229、候选 229、新增 0、历史 229' (($ts.baseline.errorTsLines -eq 229) -and ($ts.candidate.errorTsLines -eq 229) -and ($ts.comparison.classification.introducedThisRound -eq 0) -and ($ts.comparison.classification.historicalExisting -eq 229)) 'counts matched'
$gitHead = (git -C $Worktree rev-parse HEAD).Trim()
$gitTree = (git -C $Worktree rev-parse 'HEAD^{tree}').Trim()
$gitStatus = ((git -C $Worktree status --porcelain) -join "`n").Trim()
Add-Check 'GIT-FINAL' '工作树干净且 HEAD/Tree 与台账一致' (($gitStatus.Length -eq 0) -and ($gitHead -eq $ledger.fixedBaseline.handoffFinalCandidateHead) -and ($gitTree -eq $ledger.fixedBaseline.handoffFinalCandidateTree)) ('head=' + $gitHead + ' tree=' + $gitTree + ' clean=' + ($gitStatus.Length -eq 0))

# 9. Status wording scan (text docs excluding logs and ledger definition lines)
$docFiles = Get-ChildItem -LiteralPath $Root -Recurse -File -Include '*.md','*.json' | Where-Object { $_.FullName -notmatch '\\logs\\' -and $_.FullName -notmatch '\\evidence\\(CONSISTENCY-CHECK|SECURITY_SCAN)\.json$' }
$readyPositive = @()
foreach ($f in $docFiles) {
  $lines = Get-Content -LiteralPath $f.FullName -Encoding UTF8
  $n = 0
  foreach ($line in $lines) {
    $n++
    if ($line -match 'PRODUCTION_READY' -and $line -notmatch 'PRODUCTION_NOT_READY') { $readyPositive += ($f.Name + ':' + $n) }
    if ($line -match 'READY_FOR_PRODUCTION_RELEASE_APPROVAL' -and $line -notmatch '不得|不|否|NOT|eligibleForProductionReleaseApproval') { $readyPositive += ($f.Name + ':' + $n) }
  }
}
Add-Check 'STATUS-WORDING' '无正向 PRODUCTION_READY/READY_FOR_PRODUCTION_RELEASE_APPROVAL 表述' ($readyPositive.Count -eq 0) ('positive=' + ($readyPositive -join ';'))

$passed = @($checks | Where-Object { $_.pass }).Count
$failed = @($checks | Where-Object { -not $_.pass }).Count
$result = [ordered]@{
  task = 'HSE-EXTERNAL-GATE-HANDOFF-01'
  generatedAt = (Get-Date -Format o)
  scope = 'local delivery consistency/static verification; not production evidence'
  result = if ($failed -eq 0) { 'PASS' } else { 'FAIL' }
  checksTotal = $checks.Count
  checksPassed = $passed
  checksFailed = $failed
  productionStatus = 'PRODUCTION_NOT_READY'
  productionEvidenceReceived = 0
  blockersClosed = 0
  gatesClosed = 0
  checks = $checks
}
$evidenceDir = Join-Path $Root 'evidence'
New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null
[System.IO.File]::WriteAllText((Join-Path $evidenceDir 'CONSISTENCY-CHECK.json'), ($result | ConvertTo-Json -Depth 10), [System.Text.UTF8Encoding]::new($false))
$logLines = @('=== HSE-EXTERNAL-GATE-HANDOFF-01 consistency check ===', ('generated: ' + $result.generatedAt), ('result: ' + $result.result + ' passed=' + $passed + ' failed=' + $failed))
foreach ($c in $checks) { $logLines += ('[' + $(if ($c.pass) { 'PASS' } else { 'FAIL' }) + '] ' + $c.id + ' | ' + $c.name + ' | ' + $c.detail) }
[System.IO.File]::WriteAllText((Join-Path $Root 'logs\consistency-scan.log'), (($logLines -join "`n") + "`n"), [System.Text.UTF8Encoding]::new($false))
Write-Output ('CONSISTENCY ' + $result.result + ' total=' + $checks.Count + ' passed=' + $passed + ' failed=' + $failed)
if ($failed -gt 0) { $checks | Where-Object { -not $_.pass } | ForEach-Object { Write-Output ('FAIL ' + $_.id + ' :: ' + $_.detail) }; exit 2 }
